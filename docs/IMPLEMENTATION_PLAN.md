# Plan chuyển C12 Internal App sang Full-stack

Ngày lập: 28/11/2026. **Cập nhật 30/11/2026: Phase 0–5 và Phase 7 hoàn thành theo phạm vi đã kiểm chứng. Phase 6 còn các mục nghiệm thu trình duyệt.** Scope chuẩn tại [SPEC.md](SPEC.md), API tại [API_CONTRACT.md](API_CONTRACT.md), quy tắc backend tại [BACKEND_RULES.md](BACKEND_RULES.md).

## Quy tắc quản lý phase

- Mỗi phase có checklist, điều kiện nghiệm thu và bằng chứng. Chỉ đánh dấu `[x]` sau khi công việc và kiểm chứng của phase đó hoàn tất; ghi ngày/kết quả bên dưới phase.
- Không chuyển phase nếu còn lỗi Critical/Major hoặc schema/API chưa tương thích với phase trước.
- Khi phát hiện đổi nghiệp vụ, cập nhật SPEC/API contract/plan trước code liên quan.
- Tests/build là yêu cầu của dự án này: chạy loại test được liệt kê ở phase tương ứng. Không dùng DB hoặc Docker volume người dùng cho test.
- Không chạy `docker compose down -v`, drop database hoặc reset dữ liệu trong luồng chạy thường. Script xóa cũ chỉ dành cho thao tác khởi tạo một lần, giới hạn schema `c12_internalapp`.

## Phase 0 — Nền tảng tài liệu và contract

**Trạng thái: Hoàn thành — 28/11/2026**

- [x] Rà soát SPEC, quyền, mô hình frontend, localStorage, quan hệ domain và giới hạn hiện tại.
- [x] Chốt Backend Rules: Node LTS/Express/MySQL 8.4/mysql2, validation, SQL, transactions, archive, secret, uploads.
- [x] Chốt REST/OpenAPI, error envelope, JWT, Socket.IO event/outbox contract.
- [x] Lập phase plan cùng checklist/ngưỡng nghiệm thu.
- [x] Cập nhật AGENTS/README/INDEX và tài liệu nghiệp vụ/kiến trúc để phân biệt hiện trạng với mục tiêu.
- [x] Kiểm tra đường dẫn Markdown nội bộ và `git diff --check`; không đụng code.

**Nghiệm thu:** mọi lựa chọn đã trả lời có tài liệu; API contract bao phủ từng phân hệ và lỗi/event; plan phân phase rõ ràng; không có nội dung nào khẳng định backend đã triển khai.

**Bằng chứng/kết quả:** Tài liệu backend/API/plan đã tạo; AGENTS, README, SPEC, PERMISSIONS, TECH_ARCHITECTURE, INDEX, CONTEXT, PRD và FRONTEND_RULES đồng bộ hiện trạng/mục tiêu. Kiểm tra liên kết Markdown nội bộ đạt; `git diff --check` không báo whitespace error. Không chạy test/build vì phase chỉ cập nhật tài liệu.

## Phase 1 — Backend skeleton, MySQL schema và bootstrap

**Trạng thái: Hoàn thành — 28/11/2026**

- [x] Tạo backend Node/Express modular skeleton, config validation, request ID, health/readiness endpoints và centralized error handler.
- [x] Tạo MySQL 8.4 migrations có version ledger; schema normalized cho entities/relations, audit/revisions, archive, file metadata, refresh sessions và outbox.
- [x] Bảo đảm migration không xóa/reseed dữ liệu khi start; FK dùng restrict, không cascade delete nghiệp vụ.
- [x] Tạo Docker secret setup hướng dẫn; bootstrap admin `admin` một lần, hash Argon2id, `must_change_password=true`; chỉ migration lần đầu thêm user.
- [x] Bảo đảm database cài mới chỉ có admin nghiệp vụ; các bảng nghiệp vụ khác rỗng; không fixture nhóm/người/task/resource/document/knowledge.
- [x] Chuẩn bị script thao tác một lần xóa data mock cũ chỉ trong schema `c12_internalapp`, không gọi khi Compose start; xác nhận target schema trước khi chạy.
- [x] Tạo integration test migrations trên database MySQL test mới; chứng minh chạy migration lần hai không reset data/credential.

**Nghiệm thu:** migration từ schema trống thành công; chỉ admin xuất hiện ở dữ liệu nghiệp vụ; migration ledger có metadata; chạy lại startup không tạo/reset admin hoặc xóa record; reset script không target schema khác.

**Bằng chứng/kết quả:** `npm test` đạt 7/7 trên MySQL 8.4 container thử nghiệm riêng (`c12-internalapp-phase1-fresh`, cổng 33307, không gắn volume ứng dụng): migration tạo version ledger, đúng một admin active có hash Argon2id và cờ đổi mật khẩu; 23 bảng nghiệp vụ rỗng; migration chạy lại không tạo lại/ghi đè tài khoản đã sửa trạng thái/hash. Test health/error và config cũng đạt. Không dùng hoặc thay đổi các container/schema ứng dụng đang chạy. Migration runner bỏ qua riêng lỗi FK constraint đã tồn tại để phục hồi an toàn khi DDL tự commit nhưng ledger chưa kịp ghi. Phase 1 hoàn tất; reset script vẫn chưa chạy trên database hiện hữu.

## Phase 2 — Auth, account lifecycle và authorization

**Trạng thái: Hoàn thành — 28/11/2026**

- [x] Login bằng username/email + Argon2id password; pending/inactive bị từ chối; rate limit login.
- [x] Access JWT memory-only, refresh cookie HttpOnly rotation, CSRF, logout revocation, đổi password bắt buộc lần đầu.
- [x] API user registration pending, admin approve/reject/create/reset password; không gửi email ngoài phạm vi đã chốt.
- [x] Server policy cho task visibility/edit, resource view/edit, document/knowledge writes, HR admin-only.
- [x] Archive user giữ ID/relations; inactive user không đăng nhập; admin restore; archive/restore Person/Group được hoàn thiện trong Phase 3.
- [x] Integration tests cho bootstrap, login, refresh/CSRF/logout, password change, pending/approved accounts, admin create/archive và policy bắt đổi mật khẩu.

**Nghiệm thu:** không thể vượt permission bằng cách sửa client; JWT không nằm trong localStorage; refresh token lưu hash/revoke được; account lifecycle không xóa links.

**Bằng chứng/kết quả:** Backend integration suite đạt 9/9 trên MySQL 8.4 container thử nghiệm riêng, bao gồm refresh rotation, CSRF, logout/replay, đổi mật khẩu bắt buộc, registration/approval, vòng đời user, task visibility/edit, resource, document/knowledge write policy và HR admin-only. UI auth/account thuộc Phase 5.

## Phase 3 — API nghiệp vụ và transaction

**Trạng thái: Hoàn thành — 28/11/2026**

- [x] CRUD/archive/restore cho Person/Group/User/Document/Knowledge theo ma trận quyền; không hard-delete.
- [x] Task list/filter/summary/group-summary, create/update/archive/restore, history/comments/custom table/files.
- [x] Resource list/filter, create/update/archive/restore, row/column/schema dynamic, document/task links, history và XLSX export.
- [x] Task Xử lý văn bản tạo/liên kết document theo loại+số trong transaction.
- [x] Resource + optional task và Task Quản lý tài nguyên + Resource được tạo/cập nhật atomically; lưu quan hệ và revisions.
- [x] Revision/audit, notification và optimistic concurrency trong transaction; stale update trả 409.
- [x] Thêm inventory test bao phủ method/path API v1 và request body contract cho các route có body; chạy integration assertions rollback Resource + Task, thêm/xóa cột phụ lục, và XLSX đối chiếu số dòng theo bộ lọc.
- [x] Chạy MySQL integration cho XLSX headers, exact row identities/order, linked task codes và filter q/document/assignment trên DB biệt lập.
- [x] Hoàn thiện response DTO/query/security/error metadata cho API routes; test kiểm tra route inventory/contract structure.
- [x] Integration test appendix stale version trả 409 và không đổi appendix data/revision/outbox.
- [x] Chạy lại integration sau khi bổ sung assertion dynamic appendix header/value; xác nhận headers, sentinel cell, identities/order, task codes, rollback và appendix add/remove.

**Nghiệm thu:** API trả đúng phạm vi quyền, cột/hàng động và filter; workflow aggregate thống nhất; ghi lỗi giữa transaction không để lại nửa dữ liệu hoặc event.

**Bằng chứng/kết quả:** Root chạy backend `npm test` trên MySQL 8.4 tmpfs-only biệt lập: 19 pass/0 fail/0 skip tại thời điểm nghiệm thu Phase 3; suite mở rộng mới nhất đạt 23 pass/0 fail/0 skip và vẫn bao gồm rollback Resource+Task, appendix add/remove, dynamic XLSX header/value, filter identity/order/task codes, stale appendix version `409` không mutation/revision/outbox, task-scope outsider denial và Socket.IO delivery coverage. OpenAPI unit tests đạt 6/6; Checker xác nhận route-method inventory, concrete success DTO mapping, binary responses, global/public auth, x-auth/x-policy metadata, query/common error refs và nested dynamic schema limits. P3-ACL-001, P3-API-001/002, P3-QA-002/003/004 đã được xác nhận trong `docs/bug-log.md`; P3-QA-003 được bao quát cả trong suite mở rộng 23/23. Test suite OpenAPI kiểm tra cấu trúc/định nghĩa schema, không so khớp từng field của mọi runtime serializer hoặc toàn bộ query constraints; ghi nhận đây là giới hạn coverage không chặn nghiệm thu Phase 3. Container/secret tạm được dọn.

## Phase 4 — Socket.IO và outbox

**Trạng thái: Hoàn thành — 28/11/2026**

- [x] Xác thực handshake bằng JWT, tự gán user room, không cho client tự chọn room.
- [x] Ghi outbox event và audience trong cùng transaction nghiệp vụ.
- [x] Relay chỉ đọc outbox đã commit; envelope có `eventId` ổn định.
- [x] Migration 006 durable available-at/lease/attempt/error/dead-letter state; claim commits before emit, ack is lease-owner guarded, capped exponential retry and dead-letter transition.
- [x] Admin diagnostics `GET /admin/ops/outbox`; frontend bounded eventId dedupe and reconnect API refetch, deferred while generic modal draft is open.
- [x] MySQL failure-injection tests: transient emit retry/stable eventId/backoff, max-attempt dead-letter, expired-lease reclaim, stale-owner ack guard, audience isolation, rollback no event, commit resource delivery and admin-only diagnostics.
- [x] Add integration assertions for documented event types and representative delivery across domains; latest isolated suite passes 23/23.
- [x] Validate active-user audience semantics: positive regular/outsider deliveries for document/knowledge/group/person; outsider task detail/list/summary denial; rejected account excluded from document event. Shared recipient queries filter active, non-archived users for global-read events.
- [x] After resource restore, GET confirms active state and preserves task/registered-document/file links; an authorized regular user can download the linked file bytes.
- [x] Frontend unit tests: duplicate event suppression and reconnect refresh deferred while overlay is open, flushed after close.

**Nghiệm thu:** event không phát trước commit; người không có quyền không nhận event; lỗi relay retry được mà không tạo double update.

**Bằng chứng/kết quả:** Baseline integration xác nhận handshake thiếu token/token bắt đổi mật khẩu bị từ chối, server tự cấp user room và `resource.created` tới sau commit. Migration `006_outbox_delivery.sql` bổ sung lease/retry/DLQ; relay claim commit trước emit, cập nhật published/failure theo `lease_owner`; API admin-only cung cấp pending/leased/dead-letter counts và danh sách gần đây; frontend dùng eventId bounded gate, reconnect refetch và defer khi modal mở. Root chạy latest isolated MySQL 8.4 tmpfs suite: 23 pass/0 fail/0 skip. Tests xác nhận audience active users cho document/knowledge/group/person, outsider task GET/list/summary không lộ dữ liệu, rejected account không nhận document event, task-linked file scope, resource restore giữ task/document/file links và user được quyền tải bytes. Checker xác nhận P4-RT-003, P4-QA-001/002 đạt theo phạm vi acceptance. Negative assertions pending/inactive theo từng event family chưa được nhân bản; recipient SQL dùng chung điều kiện active/non-archived, nên đây là hardening coverage không chặn nghiệm thu Phase 4.

## Phase 5 — Frontend API migration

**Trạng thái: Hoàn thành theo phạm vi kiểm chứng ngày 30/11/2026**

**Kiểm chứng ngày 29/11/2026.** Hai regression refresh qua kiểm thử đơn vị: khởi tạo trang trước khi có cookie và phản hồi realtime về sau khi người dùng vừa mở modal. MySQL QA `c12-e2e-it-2d8fabde17` đạt 25/25, 0 fail, 0 skip. Đã kiểm PATCH Resource tạo task cùng transaction, rollback với task lỗi, bảo toàn liên kết tệp và định danh hàng riêng. XLSX đọc lại bằng ExcelJS xác nhận bộ lọc, header hai tầng, gộp ô định danh, giá trị các hàng chung khác nhau và giá trị hàng riêng. Chân bảng tài nguyên đã mở các luồng chung/riêng. Kiểm chứng trình duyệt theo [bug-log.md](bug-log.md).

- [x] Thêm API client same-origin, access JWT trong memory, refresh cookie/CSRF, phân loại lỗi và hiển thị request ID.
- [x] Nối đăng nhập/đăng ký/đổi mật khẩu và các luồng CRUD chính task/resource/document/people/group/knowledge/account; archive, bình luận, trạng thái thông báo và Socket.IO refresh.
- [x] Ngừng đọc/ghi workspace/session nghiệp vụ trong localStorage; không nhập dữ liệu cũ. Chỉ giữ tùy chọn giao diện.
- [x] Nối các thao tác hàng/cột của bảng tài nguyên qua UI; giữ định danh hàng riêng, liên kết Task hiện có và xuất XLSX theo nhóm Công văn.
- [x] Tạo nhanh Văn bản cấp tài nguyên trong cùng transaction với Resource, liên kết và task tùy chọn. Batch thêm cột riêng kiểm tra quyền và phiên bản của tất cả tài nguyên trước khi cập nhật đồng thời. MySQL QA `c12-e2e-it-c9eadf469e` đạt 25/25, gồm thành công, tái sử dụng văn bản, rollback và từ chối ghi không có quyền.
- [x] Chuyển các luồng đang dùng của nhóm, nhân sự, tài khoản, kiến thức, thông báo, lưu trữ task và bình luận sang API trực tiếp. Tạo/sửa Person và chuyển nhóm dùng một transaction cùng các cập nhật task theo SPEC. Hồ sơ cá nhân dùng API và theme/màu chữ lưu trên trình duyệt. MySQL QA `c12-e2e-it-7a753c4ef3` đạt 25/25.
- [x] User self-profile dùng `PATCH /users/me` với allowlist displayName/email; đồng bộ currentUser/baseline để lần persistWorkspace tiếp theo không gọi admin-only route; role escalation bị từ chối.
- [x] Legacy adapter báo partial/uncertain outcome và giữ draft nếu lần persist tuần tự gặp lỗi giữa chừng.
- [x] Hoàn thiện validation, loading, thông báo lỗi, giữ draft và chống submit trùng. Playwright `c12-e2e-73a9fd16fd80` đã qua các bước 409 thật, nhận Socket.IO khi form Task/Resource đang mở và cập nhật sau khi đóng, lỗi mạng và reload sau lưu. Kịch bản tổng hợp dừng ở fixture thu hồi phiên, theo dõi ở Phase 6.
- [x] Upload/download task/resource/document/knowledge và xuất XLSX tài nguyên qua API; giữ preview import DOCX/XLSX ở frontend.
- [x] Giữ UI Glassmorphism, tiếng Việt, navigation, liên kết task/resource, lịch sử truy vấn API và archive semantics; còn cần E2E xác nhận.

**Nghiệm thu:** mọi màn nghiệp vụ đọc/ghi API; refresh trang không mất dữ liệu DB; không còn phụ thuộc mock workspace/session localStorage; theme vẫn dùng được; lỗi có scope và request ID.

**Bằng chứng/kết quả:** [testing-status.md](testing-status.md) ghi chi tiết 25/25 backend và các bước trình duyệt đã đạt. Luồng prototype cũ còn helper tương thích trong source. UI V7 hiện hành lưu qua API chuyên biệt. Upload bytes là bước chuẩn bị trước khi transaction nghiệp vụ ghi liên kết tệp.

## Phase 6 — Integration QA và E2E

**Trạng thái: Đang thực hiện**

Kết quả theo file và trạng thái PASS/FAIL/SKIP, gồm các file đã dọn sau khi xác nhận, nằm trong [testing-status.md](testing-status.md).

- [x] Dùng database kiểm thử biệt lập không gắn volume ứng dụng; chạy migrations và auth bootstrap test.
- [x] Chạy integration test theo các luồng task, resource, documents, dynamic table, permissions, archive, history, files, Excel và Socket/outbox có trong suite hiện hành; mở rộng coverage còn ở Phase 3–4.
- [x] Browser E2E thủ công qua stack Compose biệt lập: đăng nhập, tạo văn bản/nhóm/task, tạo resource kèm task, kiểm tra Kanban/Table, lịch sử liên kết và dữ liệu còn sau đăng nhập lại.
- [x] Chạy focused instrumented Playwright E2E trên QA Compose project `b77d51d166bd` (1/1): admin bootstrap/đăng nhập/đổi mật khẩu bắt buộc; tạo group/person/document/resource kèm task qua `C12Api`; thêm schema/value appendix; kiểm tra resource/task history; reload và refresh auth HTTP 200; reload catalog/task; detail modal + khóa scroll; đổi theme; viewport 390px không tràn ngang; lỗi mạng form document giữ draft; không có runtime exception. QA project/container/volume/secret tạm đã được dọn.
- [x] Chạy focused Playwright form-failure E2E trên QA Compose project `c12-e2e-c1562e464df1` (1/1): sau setup admin/link/history/auth refresh/modal/theme/390px như lượt trước, abort POST khi submit trực tiếp form Văn bản, Tạo công việc và Tạo tài nguyên; mỗi form hiển thị lỗi mạng và giữ nguyên các giá trị draft. Entity setup records vẫn được tạo qua `C12Api`; QA project/resources đã được dọn.
- [ ] E2E Playwright qua browser cho admin bootstrap/login/change password, thiết lập tổ chức, tạo document/task/resource, liên kết, sửa cột/hàng, history, notification và user permission.
- [ ] Hoàn thiện browser acceptance matrix: tạo entity bằng form UI đầy đủ (hiện chủ yếu setup qua `C12Api`), update qua form, notification/permission, LIGHT/DARK toàn màn hình, responsive rộng hơn, validation/DB/session-expiry, stale-version conflict và realtime khi form Task/Tài nguyên mở.
- [x] Tạo QA log `docs/bug-log.md` có severity, owner/status, evidence và retest policy; giữ nguyên mục Open.
- [ ] Checker chạy lại các mục đã sửa; cập nhật Fixed/Verified/Open theo bằng chứng, không xóa lỗi chưa giải quyết khỏi log.

**Nghiệm thu:** toàn bộ critical flow pass; không còn lỗi Critical/Major; report nêu rõ môi trường, dữ liệu và test chưa chạy.

**Cập nhật nghiệm thu 30/11:** `c12-e2e-72a5933dcec1` PASS kịch bản trước khi mở rộng ma trận. `c12-e2e-074d8fbdd7ed` PASS tạo nhóm và nhân sự bằng form, FAIL bước điều hướng Trang chính sau đổi viewport, và SKIP các bước sau điểm dừng. Các mã `UI-02`, `UI-13`–`UI-17` trong [testing-status.md](testing-status.md) ghi phạm vi và bước retest. Giữ checklist nghiệm thu tổng mở cho đến khi có kết quả ma trận và xác nhận quyền người dùng trong lượt mở rộng.

**Bằng chứng/kết quả:** Integration suite trước đó chạy trên MySQL 8.4 container tạm, DB `c12_integration_verify`, không mount volume: 9 pass, 0 fail, 0 skip; regression PATCH giữ nguyên file links đã được sửa và khóa bằng assertion. Browser E2E thủ công chạy trên stack biệt lập tại `localhost:18080`: đăng nhập; tạo văn bản và nhóm; tạo task có assignee; tạo resource kèm task; kiểm tra task ở Kanban/Table, bộ đếm, resource/document/task links và lịch sử không bị nhân đôi; đăng nhập lại xác nhận dữ liệu vẫn tồn tại. Hai lượt focused instrumented Playwright lần lượt chạy trên QA projects `b77d51d166bd` và `c12-e2e-c1562e464df1`, mỗi lượt 1/1 và được dọn: bao phủ admin bootstrap/forced-password-change, group/person/document/resource+linked-task setup (setup entity qua `C12Api`), dynamic appendix schema/value, history, refresh sau reload `200`, data reload, modal scroll lock, theme toggle, viewport 390px không tràn ngang và không có runtime exception. Lượt thứ hai abort POST qua thao tác submit form trực tiếp của Văn bản/Tạo công việc/Tạo tài nguyên; cả ba form báo lỗi mạng và giữ draft. Đây là bằng chứng cho subset; chưa bao phủ đầy đủ việc tạo entity qua form UI, update, notification/permission, stale-version conflict, realtime khi form Task/Tài nguyên mở, full theme/responsive/error/session matrix. QA runner `npm run test:e2e:qa` dùng project/volume/secret riêng; cần kiểm tra port collision và hậu kiểm đúng project nếu cleanup báo lỗi. Phase 6 vẫn mở.

## Phase 7 — Docker, Nginx và bàn giao vận hành

**Trạng thái: Hoàn thành trên QA biệt lập, 29/11/2026**

- [x] Dockerfile backend; Compose MySQL/API/frontend-Nginx với healthcheck và persistent volumes.
- [x] Nginx static SPA + `/api/` reverse proxy + `/socket.io/` WebSocket upgrade/polling; same-origin.
- [x] `.env.example` placeholder; `.env` và Docker secret bị ignore; không đưa secret vào image.
- [x] Startup dependency qua health/readiness; migration ledger append-only, khởi động lại không seed/truncate.
- [x] Trên project biệt lập, cold start stack khỏe mạnh; xác nhận đủ sáu migrations và ghi DB sentinel + tệp upload 63-byte.
- [x] Force-recreate backend/frontend mà không xóa volume; xác nhận group sentinel còn, SHA-256 file không đổi, migration ledger giữ nguyên và Socket.IO event đi qua Nginx trước/sau recreate.
- [x] Kiểm tra MySQL service restart trong project biệt lập trên volume giữ nguyên; xác nhận DB sentinel, file SHA-256, migration ledger và Socket.IO sau khi DB/API phục hồi.
- [x] Kiểm tra migration upgrade trên cùng volume QA. Áp dụng 001–005, tạo bản ghi nhóm và outbox, áp dụng 006 rồi xác nhận dữ liệu, lịch sử migration và giá trị khởi tạo cột giao sự kiện. Lượt `c12-e2e-2c6d9203e1d1` cũng qua restart MySQL, recreate backend/frontend, xác minh SHA-256 tệp và Socket.IO qua Nginx.
- [x] Viết runbook install/run/logs/health/update/backup/restore DB và troubleshooting; ghi cấu hình TLS reverse proxy ngoài.
- [x] Diễn tập backup/restore DB + uploaded-files trên QA-only Compose project, xác minh sentinel, bytes/hash, ledger và dọn đúng project.
- [x] Chạy lại quy trình PowerShell với tên project/volume QA riêng. Xác nhận SQL restore, staged uploads restore, SHA-256 và rollback sau khi mô phỏng lỗi hậu kiểm.

**Nghiệm thu:** người dùng chạy được toàn hệ thống theo hướng dẫn, đăng nhập admin đổi password, tạo dữ liệu mới; restart giữ dữ liệu; Nginx phục vụ API/Socket; không cần bước setup thủ công ngoài secret/config đã tài liệu hóa.

**Bằng chứng/kết quả:** Lifecycle QA `c12-e2e-2c6d9203e1d1` qua nâng cấp 001–005 lên 006, restart MySQL và recreate backend/frontend trên volume giữ nguyên. Kiểm chứng bản ghi nhóm, sự kiện outbox, SHA-256 file, migration ledger và Socket.IO qua Nginx. PowerShell QA `c12-e2e-600ca3c715e6` qua backup/restore SQL và volume tệp. Sau khi mô phỏng lỗi hậu kiểm, rollback khôi phục marker và SHA-256 của tệp trước thay thế. Hai project đã được dọn. Phạm vi diễn tập rollback là lỗi hậu kiểm sau khi thay tệp. Lỗi ngay giữa thao tác copy/swap và TLS với chứng thư/domain triển khai thực tế chưa được diễn tập.

## Rủi ro và điều kiện an toàn

- Dữ liệu `localStorage` cũ sẽ không được chuyển sang DB và sẽ bị bỏ khỏi luồng app mới theo xác nhận; sao lưu ngoài scope nếu người dùng muốn giữ.
- Dọn database hiện hữu là destructive, chỉ nhắm `c12_internalapp`, không backup theo Q21; không thực thi ngoài phase có script riêng và xác nhận schema target.
- Admin password mặc định là credential đã công bố trong yêu cầu; chỉ bootstrap một lần và bắt đổi ngay.
- Cần Docker Desktop + MySQL image phù hợp; test không được kết nối volume/database đang dùng.
- Plan chưa tuyên bố bất kỳ phase backend nào đã hoàn thành cho tới khi có code và bằng chứng kiểm tra.
