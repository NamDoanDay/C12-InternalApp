# Kế hoạch hoàn thiện Quản lý tài nguyên và Lưu trữ link

02/12/2026 · Đã duyệt. Phase 1–3 hoàn tất. Phase 4 hoàn tất với QA và rollout backend tại localhost:8080. Kế hoạch theo phạm vi tính năng, bổ sung cho [kế hoạch full-stack](IMPLEMENTATION_PLAN.md). Mỗi phase chỉ mở khi đầu ra phase trước được xác nhận. Tick từng mục sau khi lưu bằng chứng và ghi PASS/FAIL/SKIP theo [quy trình kiểm thử](testing-status.md).

## Hiện trạng và phần cần hoàn thiện

| Phạm vi | Đã có trong mã nguồn | Phần cần hoàn thiện |
|---|---|---|
| Tài nguyên theo công văn | API/MySQL, phụ lục động, liên kết công văn đăng ký/văn bản cấp tài nguyên/task, lịch sử, phân quyền và XLSX | Rà soát hợp đồng ghi schema/hàng/ô, phân quyền và hồi quy Excel; bảo toàn dữ liệu khi nâng cấp |
| Cấp phát thực tế | Migration 007, dữ liệu riêng theo cặp tài nguyên–công văn; hai tab đọc chung phụ lục; `shared:<index>`/`private:<index>`; giữ dòng demo chưa ghép | Bảo đảm định danh hàng qua thay đổi cấu trúc, nghiệm thu xung đột, lịch sử và tải lại realtime |
| Lưu trữ link | Frontend, quyền thao tác cục bộ, `c12-shared-links-v1` và sự kiện storage | Tạo nguồn dữ liệu MySQL, quyền phía server, chuyển frontend sang API, đồng bộ nhiều phiên |
| Hạ tầng dùng chung | Express, JWT, hash mật khẩu, outbox Socket.IO, OpenAPI, Nginx/Compose và bootstrap qua `ADMIN_PASSWORD_FILE` | Bổ sung theo hai phân hệ, kiểm chứng bản nâng cấp và chuẩn hóa runbook |

Nguồn chuẩn: [SPEC](SPEC.md), [Cấp phát tài nguyên](RESOURCE_ALLOCATION_DEMO.md), [Phân quyền](PERMISSIONS.md), [Quy tắc frontend](FRONTEND_RULES.md), [Quy tắc backend và tech stack](BACKEND_RULES.md), [Kiến trúc](TECH_ARCHITECTURE.md), [API](API_CONTRACT.md), [Triển khai](DEPLOYMENT.md), [Nhật ký lỗi](bug-log.md). Mã cần đối chiếu gồm `rework-v7.js`, `actual-allocations.js`, `shared-links.js`, `api-client.js`, module Resources/Documents/Tasks/Auth, migrations và outbox hiện có.

## Phase 1 — Dữ liệu, migration và bootstrap (Completed)

- [x] ERD và ánh xạ bảng ở phần thiết kế Phase 1 dưới đây.
- [x] Chốt định danh UUID theo tài nguyên, công văn và loại hàng. 009 đối chiếu khóa vị trí hợp lệ và duy nhất, giữ riêng bản ghi không ghép chắc chắn.
- [x] Chốt kiểu/đơn vị cột, giá trị rỗng và quy tắc lưu. Bảng theo công văn là nguồn chung cho hai tab. Cấp phát thực tế lưu riêng, số còn lại và tỷ lệ được suy ra; ô chữ còn lại có override riêng, kể cả chuỗi rỗng.
- [x] Thiết kế bảng link có ID, URL chuẩn hóa, title, description, creator FK, timestamps, version và archived_at. 008 bổ sung khóa URL hoạt động theo SHA-256 của URL chuẩn hóa, index danh sách và creator.
- [x] Viết migrations 008/009 và đối chiếu trên MySQL QA. Lượt `c12-e2e-07aad578cefc` nâng từ 007, ghi hai định danh của một phụ lục và bảo toàn hai dòng cấp phát gồm dòng chưa ghép. Đường phục hồi mô tả trong thiết kế Phase 1.
- [x] Hồi quy nâng cấp và chạy lại migrations trên QA có admin và dữ liệu. Lượt `c12-e2e-07aad578cefc` giữ fingerprint ID/hash/trạng thái admin, dữ liệu mẫu và volume sau restart/recreate. Giữ bootstrap hiện có.
- [x] Cài mới trên schema QA rỗng và xác nhận URL phân biệt hoa/thường, khóa trùng khi hoạt động và cho phép thêm lại sau archive. Lượt `c12-e2e-ed91fc307d05` đã qua các assertion này.
- [x] Chốt transaction và thứ tự lock ở phần thiết kế Phase 1.

### Thiết kế dữ liệu Phase 1

```mermaid
erDiagram
  app_users ||--o{ resources : creates
  app_users ||--o{ shared_links : owns
  resources ||--o{ task_resource_links : links
  tasks ||--o{ task_resource_links : links
  resources ||--o{ resource_document_links : registers
  documents ||--o{ resource_document_links : references
  documents ||--o| resource_appendix_schemas : defines
  resources ||--o{ resource_appendices : stores
  documents ||--o{ resource_appendices : groups
  resources ||--o{ resource_appendix_row_ids : identifies
  documents ||--o{ resource_appendix_row_ids : scopes
  resources ||--o{ resource_actual_allocations : stores
  documents ||--o{ resource_actual_allocations : scopes
  app_users ||--o{ entity_revisions : acts
  outbox_events ||--o{ outbox_recipients : delivers
```

| Thành phần | Nguồn và quy tắc |
|---|---|
| Resource, task, văn bản | Giữ các FK và bảng liên kết hiện hành. Chỉ link registration thuộc Công văn đang hoạt động tạo nhóm cột. |
| Schema và ô nguồn | `resource_appendix_schemas` giữ tên/đơn vị trong nhãn và metadata cột số. Hai tab đọc chung `resource_appendices`. Null hoặc thiếu giữ nghĩa chưa có dữ liệu, 0 là giá trị hợp lệ. |
| Định danh hàng | Registry `resource_appendix_row_ids` giữ UUID và vị trí hiện tại. Khi thêm cấp UUID mới, đổi thứ tự chỉ đổi vị trí, khi bỏ hàng đánh dấu vị trí NULL. API sẽ giữ thứ tự ghi và kiểm version trước thay đổi. |
| Cấp phát và lịch sử | Giữ `resource_actual_allocations.rows_json`. Backfill thêm `rowId` cho sourceKey tồn tại và duy nhất trong đúng cặp, giữ sourceKey để đối chiếu. Bản ghi không đủ căn cứ được giữ nguyên. Revision/outbox dùng cơ chế hiện có. |
| Link | URL phân biệt hoa thường trong path/query, canonicalize ở API. Khóa duy nhất dựa trên bytes của URL đang hoạt động. Link archive vẫn giữ creator và giá trị cũ. |

Lock theo thứ tự resource (nếu thao tác nhiều resource thì theo ID), schema công văn (theo ID), rồi registry/phụ lục/cấp phát. Link dùng lock của bản ghi và unique index. Version được kiểm dưới lock; dữ liệu, revision, outbox ghi cùng transaction bằng prepared statements. Giai đoạn nâng cấp 008 là DDL có thể chạy lại; 009 là backfill transactional. Khi diễn tập thất bại giữ nguyên volume, giữ ledger đã commit và dùng snapshot QA để phục hồi. Không chạy thao tác phá hủy dữ liệu trên đích thực.

**Điều kiện qua phase:** ERD, bảng ánh xạ và migration được review; cold init và upgrade trên MySQL QA chứng minh giữ quan hệ và dữ liệu.

## Phase 2 — REST, phân quyền, Socket.IO và Swagger (Completed)

- [x] Chốt contract của Resource cho danh sách/bộ lọc, đọc/ghi ô nguồn, cấp phát theo hàng, thay đổi schema, lịch sử và XLSX. Ghi rõ payload, pagination, version/schemaVersion, ô tính tự động và kiểu lỗi.
- [x] Hoàn thiện validation tài nguyên theo ID Công văn đăng ký đang hoạt động, quyền trên resource/task liên kết, kiểu cột và định danh hàng. Giữ tương thích danh mục văn bản, task links, quan hệ tài liệu và xuất Excel hiện hành.
- [x] Thêm module Link có GET danh sách, POST tạo, PATCH sửa và POST archive. Áp dụng chuẩn hóa URL HTTP(S), validation giới hạn field, chống trùng kể cả ghi đồng thời, kiểm version và audit. Bản ghi archive giữ creator và lịch sử.
- [x] Dùng JWT và middleware hiện có. User hoạt động được đọc/thêm link; chủ sở hữu hoặc admin được sửa/archive. Kiểm auth, role, quyền resource và quyền schema ở server. Tái sử dụng cơ chế hash/rotation mật khẩu, cấu hình header/CORS/rate limit đang có.
- [x] Chuẩn hóa envelope lỗi `code`, `message`, `scope` Backend/Database, `requestId` và field errors nếu có. Bao phủ 400/401/403/404/409/422/503 theo contract. Giữ SQL, stack trace và secret trong phạm vi nội bộ đã lọc.
- [x] Dùng `resource.updated` và thêm bộ sự kiện Link cho create/update/archive. Ghi outbox với thay đổi trước commit; relay Socket.IO chỉ phát sau commit. Contract định nghĩa audience theo quyền đọc, event ID, aggregate ID, version, retry/dedupe và refresh khi reconnect; payload sự kiện chỉ chứa metadata cần thiết.
- [x] Bổ sung Swagger/OpenAPI ở cơ chế phục vụ hiện có: schema request/response/error, auth/policy, ví dụ khai báo giá trị rỗng/409 và cập nhật [API_CONTRACT](API_CONTRACT.md). Đối chiếu route inventory và payload thực tế.

**Điều kiện qua phase:** contract và auth review đạt; integration xác nhận rollback không phát sự kiện, commit phát đúng audience và quyền ghi được thực thi tại API.

Bằng chứng Phase 2: QA c12-e2e-1dfcf2b500ff exit 0, API link, quyền JWT, rollback/outbox, và UUID hàng nguồn. Swagger import/route inventory kiểm tra tĩnh.

## Phase 3 — Ghép frontend với API và realtime (Completed)

- [x] Giữ cấu trúc hai tab, mặc định tab theo công văn, luồng chọn đơn vị → công văn và ba bảng. Dùng định danh hàng nguồn từ API cho cả hàng chung/riêng. Sửa ô nguồn hiện ở cả hai tab; số thực tế giữ riêng; đồng bộ hàng/cột, lọc và lịch sử.
- [x] Giữ công thức số còn lại và tỷ lệ: dưới 90% xanh, từ 90% đỏ, cho vượt mức, xử lý thiếu dữ liệu/hạn mức 0. Ô số chỉ đọc, ô chữ lấy nguồn khi chưa có override. Giữ quy tắc Excel theo phạm vi bộ lọc hiện hành.
- [x] Chuyển màn Lưu trữ link sang C12Api. Giữ tìm kiếm, mở tab mới, drawer thêm/sửa/xác nhận xóa, trạng thái rỗng và các nút theo quyền. Xử lý dữ liệu localStorage theo quyết định cutover; không âm thầm import hoặc xóa.
- [x] Tích hợp sự kiện resource/link vào luồng refresh và dedupe hiện có. Giữ lựa chọn, bộ lọc, cuộn khi phù hợp; giữ draft khi modal mở. Với 409, hiển thị phiên bản mới và cho người dùng xác nhận lại. Khi reconnect, tải lại dữ liệu đã bỏ lỡ.
- [x] Đồng bộ loading, chống submit lặp, phân biệt lỗi ghi với lỗi tải lại sau ghi, xử lý phiên hết hạn, offline và 403. Hiển thị lỗi JS scope Frontend và lỗi API Backend/Database theo envelope, giữ request ID. Kiểm tra theme LIGHT/DARK, keyboard, khóa cuộn nền và bảng rộng cuộn trong khung.

**Điều kiện qua phase:** UI dùng cùng nguồn API hóa cho từng tính năng; không có đường ghi link kép; thao tác cập nhật giữa hai phiên và bảo toàn draft có bằng chứng.

Bằng chứng Phase 3: QA c12-e2e-568d4581b3fc qua ca Tài nguyên và Lưu trữ link. Suite dừng ở UI-13; chạy lại ở Phase 4.

## Phase 4 — Kiểm thử, đóng gói và triển khai (Completed)

- [x] Integration Express + MySQL QA: clean boot, upgrade 007, unique, ghép hàng, phiên bản ghi, quyền, archive, rollback/outbox và XLSX có bộ lọc (`c12-e2e-e2a5798f9d24`). Ca lỗi 503/409 trong error handler ghi ở REL-ERR-01.
- [x] Socket QA qua Nginx: commit phát còn ghi lỗi không thêm outbox, reconnect trên proxy/lifecycle; ca hai phiên giữ draft và đọc lại ở `c12-e2e-568d4581b3fc`. Dùng chung event gate và outbox retry đã có kiểm thử nền.
- [x] Playwright tài nguyên: hàng chung/riêng, schema, sửa nguồn và cấp phát, override chữ/409, cột tính chỉ đọc, hai phiên và task/document. Ca tỷ lệ 89/90/110% có bằng chứng ALLOC-01; Excel theo bộ lọc có REL-XLSX-01. E2E đầy đủ qua `c12-e2e-2a087fffba4e`.
- [x] Playwright Link sau cutover: tìm, URL/tab mới, tạo/sửa/archive, người khác chỉ đọc, hai phiên và draft khi 409/503 mô phỏng (`c12-e2e-103215dcbea3`). Trùng URL và owner/admin kiểm qua API; lỗi mạng và hết phiên chạy ở hồi quy chung. Giữ LINKS-01/02 làm bằng chứng theo phiên bản.
- [x] Ghi riêng bước tính năng và bước responsive khi test dừng. Sửa `UI-13/P6-UI-002`; kiểm lại ma trận LIGHT/DARK tại 1280/768/390 px trong `c12-e2e-2a087fffba4e` PASS 1/1 toàn suite.
- [x] Build Compose/Nginx và diễn tập QA: MySQL upgrade, API/Socket.IO qua proxy, recreate giữ volume/reconnect (`c12-e2e-1dfcf2b500ff`), backup/restore và rollback hậu kiểm (`c12-e2e-3544f952b9c5`). Runbook cập nhật tại [DEPLOYMENT](DEPLOYMENT.md).
- [x] Nâng cấp backend tại localhost:8080 để khôi phục route lưu cấp phát thực tế. Backend healthy, OpenAPI công bố PATCH cấp phát, ledger có 008/009. Chỉ recreate backend, MySQL và Nginx tiếp tục chạy trên các volume hiện có. Chưa ghi thử lên ô dữ liệu thật.

**Điều kiện qua phase:** hai phân hệ đạt smoke, tích hợp/realtime và quyền qua stack QA; ghi rõ lỗi còn mở và các ca bị chặn trước khi triển khai môi trường đích.

## Phase 5 — Nghiệm thu tài liệu và bàn giao

- [ ] Tick từng mục đã nghiệm thu kèm ngày, lệnh, mã lượt, môi trường và kết quả. Đồng bộ trạng thái với kế hoạch full-stack.
- [ ] Ghi PASS/FAIL/SKIP theo từng ca vào testing-status và cập nhật Bug ID trong bug-log. Giữ lịch sử, file test cần dùng lại và các ca chưa nghiệm thu theo AGENTS.
- [ ] Đồng bộ SPEC, permissions, API/Swagger, kiến trúc, quy tắc frontend, hướng dẫn migration/deploy và quy trình chuyển dữ liệu link trên trình duyệt.
- [ ] Bàn giao tóm tắt kết quả từng phase, URL/phiên bản triển khai, bảo toàn dữ liệu, các mục chưa đạt, hướng chạy lại và rollback.

## Quyết định cần chốt trước Phase 1

**Đã chốt:** bootstrap admin đã hoàn thiện và chỉ dùng cho database mới. Nâng cấp giữ password hash admin, database/volume và toàn bộ dữ liệu hiện có.
1. **Link localStorage.** Cutover giữ bản cục bộ để tra cứu. Không tự nhập hoặc xóa khóa.
2. **Dữ liệu cấp phát cũ.** Giữ riêng dòng không thể xác minh. Tự backfill khi khóa nguồn xác định được, giữ các dòng còn lại để tra cứu.
3. **Môi trường rollout.** QA dùng Docker biệt lập. Chốt staging/đích triển khai và thời điểm chạy migration trước checklist rollout.
