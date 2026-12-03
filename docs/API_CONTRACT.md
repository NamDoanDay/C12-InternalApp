# Hợp đồng Frontend – Backend

Trạng thái code hiện tại cần đối chiếu với checklist `docs/IMPLEMENTATION_PLAN.md`: auth/account, task, document, resource, group/person, knowledge, file, notification APIs, Swagger UI và Socket.IO outbox relay đã có code; frontend API client và Socket.IO integration cũng đã có. OpenAPI có DTO/query/policy/error metadata và structural tests; kiểm thử chưa đối chiếu từng field với mọi runtime serializer. Relay dùng durable lease/claim, retry backoff, dead-letter và admin diagnostics; frontend có eventId dedupe và refresh sau connect/reconnect. Root chạy backend integration suite trên MySQL 8.4 tmpfs-only biệt lập đạt 23/23; Phase 3 và Phase 4 đã nghiệm thu theo phạm vi checklist. Ma trận kiểm thử âm riêng cho pending/inactive account trên từng loại event còn là hardening bổ sung, không chặn nghiệm thu. Nghiệp vụ xem [SPEC.md](SPEC.md), phân quyền xem [PERMISSIONS.md](PERMISSIONS.md).

## 1. Quy ước chung

- Base path: `/api/v1`; JSON UTF-8; thời gian UTC ISO-8601; ID opaque UUID/ULID ổn định, không dùng số dòng làm ID.
- List trả `{ data: [], page: { limit, offset, total } }`; mặc định 50, tối đa 200. Filter/sort phải nằm trong allowlist.
- Thành công: `{ data, meta?: { requestId, version } }`. Tạo trả `201`; cập nhật `200`; archive/restore trả `200`; không dùng HTTP `DELETE` cho entity nghiệp vụ vì phải bảo toàn liên kết.
- Mọi ghi nhận `actorId` từ access JWT, không từ body. Body update gửi `version` hiện biết; version cũ nhận `409 CONFLICT`.
- Upload hiện nhận body `application/octet-stream` tối đa 60 MB (60.000.000 byte); tên qua `x-file-name`, MIME cho phép qua `x-file-media-type`. API trả metadata, không trả base64 trong task/resource. GET nội dung chọn provider theo từng bản ghi. Giới hạn trả FILE_TOO_LARGE (413), nội dung thiếu trả FILE_MISSING (404), lỗi truy cập kho trả FILE_STORAGE_UNAVAILABLE (503).
- Swagger UI nội bộ tại `/api/docs`, OpenAPI JSON tại `/api/openapi.json`. OpenAPI mô tả route inventory, success DTO refs, binary response, request schemas, query names, auth/policy metadata và common error refs. Structural tests không xác minh field-by-field giữa mọi DTO và runtime serializer hoặc đầy đủ mọi query constraint; đây là giới hạn coverage không chặn nghiệm thu Phase 3. Production hiện giới hạn docs admin-only.

## 2. Thành công, lỗi và mã HTTP

Lỗi chuẩn:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Dữ liệu gửi lên chưa hợp lệ.",
    "scope": "Backend",
    "details": [{ "field": "dueAt", "code": "BEFORE_START", "message": "Ngày kết thúc phải sau ngày bắt đầu." }],
    "requestId": "req_..."
  }
}
```

`scope` trong API chỉ là `Backend` hoặc `Database`; lỗi JavaScript phía client được frontend phân loại riêng là `Frontend` và không giả làm lỗi API. `details` không chứa query, stack trace, password/token hoặc dữ liệu không thuộc caller.

| HTTP | `code` mẫu | Dùng khi |
|---|---|---|
| 400 | `BAD_REQUEST` | JSON/parameter sai cấu trúc |
| 401 | `AUTH_REQUIRED`, `INVALID_CREDENTIALS`, `TOKEN_EXPIRED` | Chưa xác thực hoặc token sai/hết hạn |
| 403 | `FORBIDDEN` | Đã đăng nhập nhưng thiếu quyền |
| 404 | `NOT_FOUND` | Không tồn tại hoặc không được phép tiết lộ tồn tại |
| 409 | `CONFLICT`, `STALE_VERSION`, `DUPLICATE_DOCUMENT` | Trùng key, trạng thái xung đột hoặc version cũ |
| 413 | `FILE_TOO_LARGE`, `PAYLOAD_TOO_LARGE` | Vượt giới hạn upload/body |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | MIME/loại file không hỗ trợ |
| 422 | `VALIDATION_ERROR` | Trường/quan hệ nghiệp vụ không hợp lệ |
| 429 | `RATE_LIMITED` | Quá giới hạn request |
| 500 | `INTERNAL_ERROR` | Lỗi backend không dự kiến |
| 503 | `DATABASE_UNAVAILABLE` | DB không sẵn sàng; `scope: Database` |

DB constraint/transaction errors được ánh xạ sang code an toàn (`DATABASE_CONSTRAINT`, `DATABASE_TRANSACTION_FAILED`) và scope `Database`; chi tiết kỹ thuật chỉ nằm trong log gắn `requestId`.

## 3. Xác thực và phiên

Login và refresh trả `sessionId` và `sessionExpiresAt` (UTC). Phiên hết hạn cố định sau 120 phút tính từ đăng nhập; rotation giữ nguyên ID và deadline. Access JWT tối đa 15 phút và không vượt deadline. Đăng xuất thu hồi cả chuỗi refresh của phiên. Phiên tạo trước migration 010 cần đăng nhập lại.

| Method | Route | Ý nghĩa/quyền |
|---|---|---|
| POST | `/auth/login` | Username/email + password; chỉ active/approved account |
| POST | `/auth/refresh` | Rotate refresh cookie; CSRF protection |
| POST | `/auth/logout` | Thu hồi refresh token hiện tại |
| GET | `/auth/me` | User/Person/role hiện tại và `mustChangePassword` |
| PUT | `/auth/password` | Đổi mật khẩu; bắt buộc nếu `mustChangePassword=true` |
| POST | `/registrations` | Đăng ký public → pending; chỉ trả thông tin tối thiểu |
| PATCH | `/users/me` | Người dùng hiện tại sửa tên hiển thị/email của chính mình; role/person link không nhận từ client |
| GET | `/admin/registrations` | Admin xem pending |
| POST | `/admin/registrations/{id}/approve` | Admin duyệt và liên kết/tạo Person |
| POST | `/admin/registrations/{id}/reject` | Admin từ chối, giữ lịch sử |

Access token truyền qua `Authorization: Bearer ...` cho REST và Socket.IO handshake `auth`; refresh token chỉ ở cookie `HttpOnly`. CSRF token cookie đọc được từ trình duyệt và phải gửi lại trong `X-CSRF-Token` cho refresh/logout. Frontend không ghi access/refresh/session vào `localStorage`.

## 4. Các miền API

Các request/response chính mang `{ version }`; chi tiết field bắt buộc lấy từ SPEC/domain schema và khai báo đầy đủ trong OpenAPI.

### User, Person, Group

| Method | Route | Quyền/hành vi |
|---|---|---|
| GET/POST | `/users`, `/users` | Admin; tạo user, password hash server-side |
| PATCH | `/users/{id}` | Admin sửa role/status/person link; audit |
| POST | `/users/{id}/archive`, `/users/{id}/restore` | Admin; ngừng/khôi phục login, giữ links |
| POST | `/users/{id}/reset-password` | Admin đặt password tạm, bắt đổi lần sau |
| GET | `/organization/people` | User đọc danh sách nhân sự, hỗ trợ `q`. Trả thêm `history` gồm 100 lần chuyển nhóm gần nhất. Chỉ admin nhận chi tiết mã task đã đổi. |
| POST/PATCH | `/organization/people`, `/organization/people/{id}` | Admin tạo/sửa Person. Gửi thêm `groupId` để lưu hồ sơ và điều chuyển nhóm trong cùng transaction. `null` bỏ nhóm. |
| POST | `/organization/people/{id}/archive`, `/organization/people/{id}/restore` | Admin lưu trữ/khôi phục Person, giữ lịch sử. Thao tác “Xóa nhân sự” gửi `unlinkAccount: true` khi archive để đồng thời gỡ liên kết tài khoản và giữ User/task. |
| POST | `/organization/people/{id}/group` | Admin chuyển Person sang nhóm/không nhóm, có thể gửi `version` để kiểm tra xung đột. Transaction giữ assignee, ghi lịch sử và cấp lại mã cho task đang hoạt động có một người nhận và thuộc nhóm quản lý khác. Task thường và task nhiều người nhận giữ mã. |
| GET | `/organization/groups` | User đọc nhóm và quân số |
| POST/PATCH | `/organization/groups`, `/organization/groups/{id}` | Admin tạo/sửa group/name/code/lead |
| POST | `/organization/groups/{id}/archive`, `/organization/groups/{id}/restore` | Admin; archive kết thúc membership hiện tại, lịch sử giữ nguyên |

### Tasks

| Method | Route | Ý nghĩa |
|---|---|---|
| GET | `/tasks` | Chỉ task caller được xem; filter theo `q`, `aggregateStatus`, `workflowStatus`, `managementGroupId`, `documentId`, `taskType`, ngày và paging |
| POST | `/tasks` | Tạo Task thường/Xử lý văn bản/Quản lý tài nguyên; validation và authorization |
| GET/PATCH | `/tasks/{id}` | Chi tiết/update có quyền, version check |
| POST | `/tasks/{id}/archive`, `/tasks/{id}/restore` | Creator/admin archive; giữ nguyên toàn bộ relationships |
| GET | `/tasks/{id}/history` | Revision, comments và lịch sử theo quyền task |
| POST | `/tasks/{id}/comments` | Người có quyền cập nhật task được bình luận |
| GET | `/tasks/summary` | Aggregate counts/donut theo chính phạm vi/filter mà list dùng |
| GET | `/tasks/group-summary` | Thống kê theo nhóm quản lý và quyền xem |

`POST /tasks` cho loại Xử lý văn bản nhận `document` hoặc `documentId`; khi type+number trùng thì liên kết record có sẵn, nếu không thì tạo Document và Task trong cùng transaction. Với Task Quản lý tài nguyên nhận `resource`/`resourceId`, task một resource duy nhất. Assignees, lịch, bảng tùy chỉnh và file references được validate cùng thao tác.

### Resources, dynamic appendix và Excel

Cấp phát thực tế dùng `PATCH /resources/{id}/actual-allocations/{documentId}` với `version`, `schemaVersion`, và `rows` gồm `sourceKey` dạng `shared:<index>` hoặc `private:<index>`, `rowId` nếu đã có, `actual` và `remaining`. API trả UUID trong mỗi dòng đã ghi và công bố ánh xạ vị trí sang UUID ở `appendices[documentId].rowIds`. Khi ghi UUID sai vị trí hoặc sai phạm vi, API trả 409. Hàng thêm mới theo luồng hiện hành nối cuối tập, UUID được tạo khi ghi cấp phát lần đầu nếu chưa có. GET giữ dòng demo chưa ghép. Ghi số thực tế không đổi phụ lục nguồn. Thay đổi thành công phát `resource.updated` qua outbox.

| Method | Route | Ý nghĩa |
|---|---|---|
| GET/POST | `/resources` | List có quyền view, filter `q`, `documentId`, `assignedToMe`, paging; tạo Resource; có thể nhận `createTask` atomically |
| GET/PATCH | `/resources/{id}` | Chi tiết/cập nhật hệ thống, liên kết, trường tùy chỉnh, tệp và phụ lục. PATCH kiểm tra `version`, hỗ trợ `createTask: true` cùng `task` trong một transaction và trả `taskId` của công việc vừa tạo hoặc `null`. |
| POST | `/resources/private-columns` | Thêm một cột riêng vào danh sách `resources: [{id, version}]` trong cùng transaction. Kiểm tra quyền và phiên bản từng tài nguyên rồi trả `updatedCount`. |
| POST | `/resources/{id}/archive`, `/resources/{id}/restore` | Ngừng/khôi phục; giữ resource-task/document links |
| GET | `/resources/{id}/history` | Revision Resource và Task liên kết mà caller được xem |
| PATCH | `/resources/{id}/appendices/{documentId}` | Cập nhật hàng chung/riêng cho đúng Công văn và Resource |
| PATCH | `/resources/{id}/appendices/{documentId}/schema` | Thay cấu trúc cột động, kiểm tra resource `version` và schema `schemaVersion` |
| GET | `/resources/appendix-defaults/{documentId}` | Lấy schema mặc định của Công văn |
| GET | `/resources/export.xlsx` | XLSX theo bộ lọc và quyền của bảng; header hai tầng theo Công văn và hàng chung/riêng, gộp ô định danh/liên kết, trả tệp tải xuống |

POST và PATCH Resource nhận `quickAssetDocument` tùy chọn. API ấn định loại Văn bản cấp tài nguyên, tái sử dụng văn bản còn hoạt động nếu trùng số đã chuẩn hóa và trả các ID liên kết tại `assetDocumentIds`. Quyền tạo văn bản và thay đổi tệp tuân theo quyền danh mục. Catalog, liên kết và tài nguyên được ghi trong cùng transaction. Tệp upload có thể được chuẩn bị trước khi lưu.

Appendix payload có `columns`, `sharedRows`, `privateRows`; schema giới hạn 100 cột/500 hàng. Resource trả riêng `appendices[*].version` cho dữ liệu hàng và `appendices[*].schemaVersion` cho cấu trúc cột. 952/4651 dùng cấu trúc hiện hành; Công văn khác mặc định 6 cột `vGPU`, `RAM (GB)`, các Disk Block/File/Object và `License`. Công văn tạo mới hoặc liên kết Resource được tự khởi tạo schema. Xóa cột khỏi schema không xóa dữ liệu cũ trong JSON. Bỏ liên kết kết thúc bằng `ended_at`, không hard-delete.

### Documents, Knowledge, files, notifications

| Method | Route | Ý nghĩa/quyền |
|---|---|---|
| GET/POST | `/documents` | List/filter theo loại, số/ngày/trích yếu; đọc user, ghi admin |
| GET/PATCH | `/documents/{id}` | Chi tiết/cập nhật admin; version check |
| POST | `/documents/{id}/archive`, `/documents/{id}/restore` | Admin; giữ links task/resource và appendix |
| GET/POST | `/knowledge` | Filter cấp/cơ quan/loại; đọc user, ghi admin |
| GET/PATCH | `/knowledge/{id}` | Chi tiết/update admin |
| POST | `/knowledge/{id}/archive`, `/knowledge/{id}/restore` | Giữ tài liệu và lịch sử |
| POST | `/files` | Upload binary tối đa 60 MB (60.000.000 byte) qua provider theo cấu hình; metadata response |
| GET | `/files/{id}/content` | Download sau authorization theo entity/file relation |
| POST | `/files/{id}/archive`, `/files/{id}/restore` | Ẩn/khôi phục file; giữ references, không xóa bytes trong phiên bản đầu |
| GET | `/notifications` | Thông báo của user hiện tại; `unread=true`, `limit`, `offset`; trả `unreadCount` |
| POST | `/notifications/read` | Đánh dấu `notificationIds` hoặc toàn bộ thông báo hiện tại (`all: true`) đã đọc |

Tạo Resource có thể nhận `createTask: true` cùng payload task; Resource, Task, link tài liệu/file, revision, thông báo assignee và outbox được ghi trong một transaction. Khi false hoặc thiếu, task không được tạo. File chưa gắn vào entity chỉ tải được bởi uploader/admin; file đã liên kết được tải theo quyền của entity.

### Lưu trữ link

- `GET /shared-links?q=&limit=&offset=` trả `{data, page}`, link đang hoạt động theo thời điểm tạo giảm dần.
- `POST /shared-links` nhận title, URL HTTP(S) và description tùy chọn. `PATCH /shared-links/{id}` nhận thêm version; `POST /shared-links/{id}/archive` nhận version. URL được chuẩn hóa, phân biệt hoa thường ở path/query. Trùng URL đang hoạt động trả `409 DUPLICATE_URL`; phiên bản cũ trả `409 STALE_VERSION`, kèm bản hiện tại.
- Mọi tài khoản đang hoạt động hoàn thành đổi mật khẩu có quyền đọc/thêm. Chủ sở hữu hoặc admin có quyền sửa/archive. Sau commit outbox phát `shared-link.created`, `shared-link.updated`, `shared-link.archived`; payload chỉ có ID, envelope chứa event ID và version. Client tải lại danh sách qua API khi nhận sự kiện hoặc reconnect.

### Search và export

- Route global search `/search` hiện chỉ là hợp đồng mục tiêu, chưa được mount trong backend; frontend dùng các bộ lọc list task/văn bản/tài nguyên đã có. Chỉ thêm route này sau khi cập nhật plan và triển khai.
- `GET /resources/export.xlsx` nhận đúng filter của bảng (query, Công văn/Văn bản, phạm vi assigned-to-me); không chỉ export page hiện tại. Server tạo XLSX hợp lệ và đặt `Content-Disposition` UTF-8.
- Không có export task nếu chưa có yêu cầu nghiệp vụ mới. Task appendix import vẫn preview ở frontend; chuẩn hóa payload, upload file và persist bằng task/resource API.

## 5. Hợp đồng lỗi Frontend

- API error hiển thị code/message/scope đã sanitize, requestId để hỗ trợ tra log.
- Lỗi parse/render/runtime do client được ghi `Frontend` trong toast/log UI; không gọi nó là Backend/Database.
- Network offline/timeout phân loại `NETWORK`/`TIMEOUT`, không tự kết luận database lỗi khi không có response server.
- Field validation gắn đúng control; lỗi form không xóa dữ liệu đang nhập. Conflict yêu cầu tải phiên bản mới hoặc cho người dùng đối chiếu, không âm thầm ghi đè.

## 6. Socket.IO contract

Handshake: access JWT trong `auth.token`; server xác minh account active, version/token expiry. Client không tự tham gia room tùy ý. Server tự gán room `user:{id}`; entity visibility được resolve từ permission service. Room/event payload không thay thế API authorization.

Envelope event:

```json
{
  "eventId": "evt_...",
  "type": "resource.updated",
  "entity": { "type": "resource", "id": "...", "version": 8 },
  "occurredAt": "2026-11-28T09:00:00.000Z",
  "requestId": "req_..."
}
```

Các event phiên bản đầu:

| Event | Audience | Client action |
|---|---|---|
| `task.created`, `task.updated`, `task.archived`, `task.restored` | user được phép xem task theo ACL tại lúc ghi | Refetch/upsert list nếu filter còn khớp; giữ form đang mở |
| `task.comment.created` | người được xem task | Refetch comments/history và unread indicator |
| `resource.created`, `resource.updated`, `resource.archived`, `resource.restored` | user được phép xem Resource (hiện toàn role) | Refetch row/detail/export counts |
| `document.created`, `document.updated`, `document.archived`, `document.restored` | mọi user active, chưa archive; không chứa dữ liệu nhạy cảm | Refetch catalog và appendix group schema |
| `knowledge.*`, `person.*`, `group.*` | mọi tài khoản đang hoạt động; các API đọc tương ứng hiện cho mọi user đã xác thực đọc danh mục/kiến thức/nhóm/nhân sự | Refetch phần UI có quyền; payload chỉ mang ID, không chứa dữ liệu hồ sơ |
| `user.registered`, `user.created`, `user.updated`, `user.approved`, `user.rejected`, `user.archived`, `user.restored`, `user.password.reset`, `user.password.changed` | admin đang hoạt động và tài khoản bị ảnh hưởng; payload chỉ có ID | Refetch danh sách tài khoản/đăng ký có quyền; không phát thông tin mật khẩu |
| `notification.created`, `notification.read` | chủ notification | Cập nhật badge/drawer |
| `file.uploaded`, `file.archived`, `file.restored` | uploader/admin khi file chưa liên kết; người có quyền với entity khi đã liên kết | Refetch file links/attachments; không phát bytes hoặc nội dung nhạy cảm |

Audience cho danh mục văn bản, kiến thức, nhóm và nhân sự theo quyền đọc hiện tại: các GET tương ứng không yêu cầu admin, nên event phát tới mọi tài khoản active, chưa archive để danh sách đã tải có thể refetch. Recipient queries loại pending/rejected/inactive; Socket handshake cũng từ chối user phải đổi mật khẩu trước khi vào app. Task và tệp chỉ liên kết với task vẫn bị giới hạn theo task scope; file gắn Resource/Văn bản/Knowledge theo quyền đọc của entity đó. Integration suite MySQL 8.4 tmpfs-only mới nhất đạt 23/23: kiểm tra recipient active regular/outsider cho document/knowledge/group/person, outsider task detail/list/summary không nhận dữ liệu, file theo quyền entity/task và file được giữ/tải xuống sau resource restore. Có negative assertion rejected-user cho document; negative cases pending/inactive trên từng event family chưa được lặp riêng vì các route dùng cùng predicate active/non-archived. Đây là hardening coverage không chặn Phase 4.

Yêu cầu kiến trúc: outbox và audience được ghi cùng transaction nghiệp vụ; claim/attempt/lease được commit trước khi relay phát; client dedupe bằng `eventId`, refetch API sau reconnect; UI không ghi đè draft đang mở. **Semantics hiện tại:** delivery là at-least-once từ relay tới Socket.IO room của recipient đang kết nối; process chết sau emit nhưng trước ACK DB có thể khiến event phát lại với cùng `eventId`. Client dedupe bounded trong phiên và reconnect refetch để hội tụ state; không cam kết exactly-once hoặc giao event trực tiếp cho client đang offline. Retry dùng backoff có giới hạn; event vượt max attempts vào dead-letter. Admin `GET /admin/ops/outbox` xem counts và dead letters gần đây. Integration suite mới nhất đạt 23/23 trên MySQL 8.4 tmpfs-only; Phase 4 đã hoàn tất theo phạm vi đã chốt. Kiểm thử negative cho pending/inactive trên từng họ event là hardening coverage còn thiếu, trong khi predicate recipient active/non-archived và negative rejected-document đã được kiểm tra.

## 7. Swagger/OpenAPI

Code OpenAPI nằm ở `backend/src/openapi.js`. Bản hiện tại mô tả chính xác method/path inventory, concrete success DTO refs, binary XLSX/file responses, request schemas cho luồng ghi, query names, global/public auth, `x-auth`/`x-policy` và common error responses. OpenAPI unit tests đạt 6/6; backend integration suite mới nhất đạt 23/23 trên MySQL 8.4 tmpfs-only biệt lập. Coverage tests kiểm tra cấu trúc schema/metadata và tham chiếu hợp đồng, chưa so khớp mọi field với tất cả runtime serializers hoặc kiểm mọi giá trị query constraint; đây là giới hạn non-blocking được ghi nhận trong Phase 3. Swagger UI hiện giới hạn cho admin trong production.

## Calendar và Activity

GET /api/v1/activity nhận date theo ngày Việt Nam (bỏ trống để xem tất cả), q, limit 1–100 (mặc định 30) và cursor từ trang trước. Trả data.items và data.nextCursor theo thời gian, ID giảm dần. Mỗi mục gồm id, entityType, entityId, title, actorName, createdAt và deleted. GET /api/v1/activity/{id} bổ sung changes và snapshot nhận diện đối tượng. Với bản ghi đã xóa, snapshot lấy thông tin nhận diện từ mốc xóa nếu có. Drawer của bản ghi đang hoạt động tải chi tiết qua endpoint task hoặc tài nguyên tương ứng. Cả hai endpoint dùng quyền hiện tại cho bản ghi còn hoạt động và danh sách người xem tại lần xóa gần nhất cho bản ghi đã lưu trữ. Chi tiết ngoài phạm vi trả 404. Tham số sai trả 422.

## Tài nguyên nguồn

Các đường dẫn bên dưới dùng tiền tố `/api/v1`. Mọi vai trò có phiên JWT hoạt động và đã đổi mật khẩu khởi tạo đều có quyền dùng API.

| Endpoint | Hành vi |
| --- | --- |
| `GET /resources/source/configuration` | Trả `data.version`, `updatedAt` và tám loại `{ key, column, unit, enabled, limit }`. Version 0 là chưa lưu cấu hình. |
| `PUT /resources/source/configuration` | Gửi `{ version, types: [{ key, enabled, limit? }] }` với đủ tám loại, mỗi loại một lần. `limit` là số không âm hoặc null. Bỏ tick hoặc bỏ trường limit giữ giá trị đã lưu. Đặt null khi đang bật để xóa hạn mức. |
| `GET /resources/source/summary` | Trả `data.version` và `totals` theo loại, gồm đăng ký, đã sử dụng, còn lại theo công văn và còn lại tại nguồn. |
| `GET /resources/source/details/{type}` | Trả thêm `rows` cho loại được chọn, có ID tài nguyên, công văn, hàng, thông tin đơn vị/hệ thống và ba số theo công văn. |

- Hai API báo cáo nhận `q`, `documentId` (UUID công văn, lặp tham số hoặc phân cách dấu phẩy) và `assignedToMe`. Báo cáo chỉ lấy liên kết đăng ký còn hiệu lực với công văn đang hoạt động, theo quyền đọc tài nguyên. Giá trị chữ remaining và dữ liệu thực tế đã mất liên kết hàng nguồn không tham gia tổng hợp.
- Còn lại theo công văn bằng đăng ký trừ thực tế. Còn lại tại nguồn bằng hạn mức chung trừ thực tế trong phạm vi lọc. Hạn mức chưa nhập trả null. Số âm được giữ.
- Lỗi chuẩn gồm `401 AUTH_REQUIRED`, `403 PASSWORD_CHANGE_REQUIRED`, `409 STALE_VERSION`, `422 VALIDATION_ERROR` và lỗi MySQL có phạm vi Database.
- `resource.source.updated` dùng envelope Socket.IO hiện hành, entity type `resource_source`, ID cấu hình cố định và version mới. Revision, thay đổi cấu hình và outbox commit cùng nhau. Payload chứa ID để client tải lại qua REST. Thay đổi số theo bảng nghiệp vụ tiếp tục dùng `resource.created`, `resource.updated`, `resource.archived` và `resource.restored`.

Danh sách `GET /documents` trả `appendixColumns` cho Công văn theo schema riêng đã lưu, kể cả khi chưa có tài nguyên liên kết. Frontend và XLSX dùng chung mô hình header. XLSX giữ các nhóm Công văn trong phạm vi lọc và đóng băng đủ số hàng header.

Nghiệm thu Phase 4 xác nhận rollback cấu hình và revision nếu ghi outbox thất bại, event phát sau commit đến hai phiên thật, và workbook giữ nhóm cột trong bộ lọc. Xem [bằng chứng QA](testing-status.md#resource-source-p4-mysql--pass--03122026).
