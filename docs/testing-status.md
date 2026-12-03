# Trạng thái kiểm thử

Cập nhật 30/11/2026. Kết quả áp dụng cho phiên bản mã đã chạy trên dữ liệu QA. **PASS** là ca đã chạy và đạt kỳ vọng. **FAIL** là ca đã chạy và sai kỳ vọng, hoặc lỗi xảy ra ngay ở bước thiết lập của ca. **SKIP** là ca chưa chạy, bị bỏ qua hoặc chưa tới do bước trước dừng. Kết quả của cả file có thể khác với kết quả của từng chức năng trong file đó.

Khi chạy lại, ghi mã ca, lệnh hoặc file, mã lượt chạy, môi trường, kết quả và bằng chứng. Cập nhật trạng thái hiện tại của ca và giữ kết quả cũ ở phần lịch sử. Nếu bước thiết lập lỗi, ghi FAIL cho bước thiết lập và SKIP cho các assertion chưa thực thi. Dùng cơ sở dữ liệu và volume QA biệt lập.

**Quy trình bắt buộc sau mỗi lượt kiểm thử**

1. Ghi kết quả cho từng mã ca, gồm ngày, phiên bản hoặc mã lượt, môi trường, file/lệnh test, kết quả mong đợi, kết quả thực tế và trạng thái PASS, FAIL hoặc SKIP.
2. Đưa ca PASS vào phần A với phạm vi đã xác nhận. Đưa ca FAIL/SKIP vào phần B với lý do và bước cần chạy tiếp. Với lỗi phần mềm, liên kết Bug ID trong [bug-log.md](bug-log.md).
3. Khi chạy lại, ghi thêm bằng chứng lượt mới, cập nhật trạng thái hiện tại và giữ lịch sử lượt trước. Khi ca đạt, chuyển mục theo dõi sang phần A.
4. Có thể xóa file test sau khi mọi ca trong file đều PASS và đã có bằng chứng trong phần A. Ghi tên file cũ và việc đã xóa. Giữ file còn ca FAIL/SKIP hoặc đang phục vụ ca chưa nghiệm thu.
5. Khi xóa, rà soát scripts, cấu hình test, CI và các ca dùng chung helper/fixture. Cập nhật tham chiếu bị ảnh hưởng và kiểm tra lệnh chạy còn lại. Nếu runner tìm thấy 0 ca, ghi rõ số ca đã chạy là 0.

## A. Các chức năng đã kiểm thử và xác nhận hoàn thiện trong phạm vi ghi nhận

Lệnh `npm run test:e2e:mysql-integration` trên project Docker `c12-e2e-it-7a753c4ef3` chạy **25 PASS, 0 FAIL, 0 SKIP** với MySQL 8.4. Số ca dưới đây là số ca Node báo cáo, trong đó ca tích hợp MySQL là một kịch bản có nhiều bước kiểm tra.

Bảy file backend trong bảng đã được xóa sau khi ghi nhận. `npm --prefix backend test` tiếp tục tự tìm file test được thêm sau này. Runner MySQL báo rõ khi chưa có file integration để chạy, trước khi khởi tạo Docker.

| File test cũ | Chức năng và phạm vi đã xác nhận | Kết quả |
|---|---|---|
| `backend/src/app.test.js` | 5 ca API middleware. Liveness, readiness khi DB lỗi kèm scope và request ID, URL sai, JSON sai định dạng, HTTP 401 khi thiếu access token. | VALIDATED (PASS) |
| `backend/src/openapi.test.js` | 7 ca contract. Danh sách route/method so với inventory, schema thành công/lỗi, tham chiếu DTO, policy quyền, query filter, giới hạn bảng động, cookie/file/XLSX và allowlist hồ sơ cá nhân. Phạm vi kiểm tra là cấu trúc tài liệu OpenAPI. | VALIDATED (PASS) |
| `backend/src/db/migrations.test.js` | 2 ca unit cấu hình backend. Từ chối mật khẩu DB rỗng và điền giá trị mặc định khi có mật khẩu. | VALIDATED (PASS) |
| `backend/src/modules/auth/tokens.test.js` | 1 ca unit ký và xác minh JWT access, ID người dùng và thời hạn. | VALIDATED (PASS) |
| `backend/src/realtime/api-client-save.test.js` | 4 ca unit frontend client. Refresh sau lần mở trang thiếu cookie và gộp refresh đồng thời. Adapter báo số lần ghi thành công hoặc kết quả chưa chắc chắn, giữ draft. Cập nhật hồ sơ cá nhân đồng bộ baseline để lần lưu sau không gọi route admin. | VALIDATED (PASS) |
| `backend/src/realtime/event-gate.test.js` | 5 ca unit frontend realtime. Bỏ event ID trùng trong bộ nhớ giới hạn, hoãn refresh khi modal mở, bỏ snapshot về muộn, flush sau khi đóng hoặc lưu, dùng chung đường đóng form task. | VALIDATED (PASS) |
| `backend/src/db/migrations.integration.test.js` | 1 ca tích hợp MySQL, REST API, Socket.IO và XLSX. Bootstrap một admin, hash mật khẩu, migration chạy lại giữ dữ liệu. Login/đổi mật khẩu, refresh/CSRF, đăng ký và quyền theo vai trò. Nhân sự lưu cùng chuyển nhóm, rollback nếu nhóm sai, đổi mã task đủ điều kiện và lưu lịch sử. Kiểm tra task/resource/document/knowledge, archive/restore, thông báo và liên kết tệp. Quick document + Resource + optional Task rollback cùng nhau, tái sử dụng số văn bản. Batch cột riêng có kiểm tra quyền và phiên bản, xung đột không ghi dở. Định danh hàng riêng, phiên bản schema/hàng, xóa cột, bộ lọc và cấu trúc workbook XLSX. Socket từ chối phiên chưa xác thực, commit/rollback, phân phối theo quyền, retry, lease và dead letter. | VALIDATED (PASS) |

### Bước nghiệp vụ đã xác nhận trên MySQL

Các dòng sau cùng thuộc ca tích hợp `backend/src/db/migrations.integration.test.js` trong lượt `c12-e2e-it-7a753c4ef3`. Chúng là các bước bên trong ca đó, nên không cộng lần nữa vào tổng 25 ca Node.

| Mã ca | Phạm vi | Trạng thái |
|---|---|---|
| DB-01 | Bootstrap đúng một admin, lưu hash mật khẩu và chạy migration lại giữ dữ liệu | PASS |
| DB-02 | Đăng nhập, đổi mật khẩu, refresh/CSRF và quyền API theo vai trò | PASS |
| DB-03 | Nhân sự và nhóm, rollback khi nhóm sai, đổi mã task đủ điều kiện và ghi lịch sử | PASS |
| DB-04 | API task, tài nguyên, văn bản và kiến thức, archive/restore, thông báo, liên kết tệp | PASS |
| DB-05 | Lưu tài nguyên cùng văn bản cấp tài nguyên tạo nhanh và task tùy chọn, rollback đồng thời và tái sử dụng văn bản trùng số | PASS |
| DB-06 | Quyền, phiên bản và tính toàn vẹn khi thêm cột riêng hàng loạt, phân biệt phiên bản schema và hàng, xóa cột | PASS |
| DB-07 | Lọc và xuất Excel, đối chiếu thứ tự dòng, mã task và giá trị cột phụ lục | PASS |
| DB-08 | Socket.IO và outbox, xác thực, phân phối theo quyền, phát sau commit, rollback không phát, retry/lease/dead letter | PASS |

### Kiểm thử model prototype

| File test cũ | Chức năng và phạm vi đã xác nhận | Kết quả |
|---|---|---|
| `tests/change-model-review.cjs` | `node tests/change-model-review.cjs` đạt 12/12 sau khi bổ sung loại/số văn bản và thời điểm cố định cho fixture. Unit model xác nhận biên tiến độ, người nhận thông báo, validation lịch và quyền hạn, tầm nhìn theo nhóm, chuyển nhóm/lịch sử, giữ liên kết và hành vi projection cũ cho các bản ghi mẫu. Phạm vi projection là model prototype, tách khỏi kiểm thử bảng Resource qua API. Đã dọn file. | VALIDATED (PASS) |

### Kết quả theo bước trên trình duyệt

Lệnh `npm run test:e2e:qa` chạy `tests/e2e/application.spec.js` trên stack QA Docker. Mã ca dưới đây dùng để tra cứu khi chạy lại. Cột bằng chứng ghi rõ lượt nào đã kiểm chứng ca đó.

| Mã ca | Chức năng và điều kiện kiểm tra | Trạng thái | Bằng chứng |
|---|---|---|---|
| UI-01 | Admin khởi tạo, đăng nhập, đổi mật khẩu bắt buộc, tải lại vẫn có phiên | PASS | `c12-e2e-72a5933dcec1` |
| UI-02 | Tạo nhóm và nhân sự qua giao diện, chọn nhóm cho nhân sự và đọc lại từ API | PASS | `c12-e2e-074d8fbdd7ed`, hoàn tất trước khi dừng tại ma trận responsive |
| UI-03 | Tạo văn bản qua form và kiểm tra trùng số trong cùng loại | PASS | `c12-e2e-72a5933dcec1` |
| UI-04 | Tạo và sửa công việc qua form, kiểm tra thông báo và lịch sử | PASS | `c12-e2e-72a5933dcec1` |
| UI-05 | Tạo tài nguyên độc lập và tạo tài nguyên kèm công việc, xác nhận liên kết và lịch sử | PASS | `c12-e2e-72a5933dcec1` |
| UI-06 | Tạo nhanh văn bản cấp tài nguyên, rollback khi lưu tổ hợp thất bại, lưu lại thành công | PASS | `c12-e2e-72a5933dcec1` |
| UI-07 | Thêm/xóa cột, hàng động và kiểm tra batch cột riêng gặp phiên bản cũ | PASS | `c12-e2e-72a5933dcec1` |
| UI-08 | Form Task và Resource nhận HTTP 409 thật, giữ draft khi có Socket.IO và cập nhật sau khi đóng | PASS | `c12-e2e-72a5933dcec1` |
| UI-09 | Drawer chi tiết tài nguyên hiển thị lịch sử task liên kết và khóa cuộn trang nền | PASS | `c12-e2e-72a5933dcec1` |
| UI-10 | Ba form Văn bản, Task, Tài nguyên giữ draft nếu POST lỗi mạng | PASS | `c12-e2e-72a5933dcec1` |
| UI-11 | Lưu thành công nhưng tải lại workspace lỗi, giữ ID đã lưu và chặn submit trùng | PASS | `c12-e2e-72a5933dcec1` |
| UI-12 | Thu hồi phiên thật khi form Văn bản mở, hiển thị `AUTH_REQUIRED` và giữ draft | PASS | `c12-e2e-72a5933dcec1` |
| ALLOC-01 | Tính còn lại và tỷ lệ tại 89%, 90%, 110%, gốc bằng 0 và ô thiếu | PASS | 6 ca kiểm tra bằng Node trên `actualAllocationBalance`, 30/11/2026. Gốc 100 và cấp 110 cho kết quả −10, tỷ lệ 110% và trạng thái vượt ngưỡng. |
| ALLOC-02 | Thêm hàng tài nguyên gốc, sửa cấp phát thực tế qua form và quan sát phiên thứ hai cập nhật qua Socket.IO. Đối chiếu số đăng ký vẫn giữ nguyên | PASS | `c12-e2e-b8eb20dac621` qua bước cấp phát thực tế; bước tiếp theo trong suite dừng tại lỗi sidebar đã ghi ở UI-13. |
| ALLOC-03 | Thêm hàng cho ba bảng và thêm cột số theo công văn từ tab thực tế | PASS | `c12-e2e-eb17d15afd89`. Phiên thứ hai nhận hàng và cột mới, tab theo công văn hiện cột chung, API trả metadata kiểu số và số đăng ký giữ nguyên. |
| ALLOC-06 | Chiếu hàng chung/riêng từ phụ lục sang ba bảng, giữ riêng dữ liệu demo cũ, mặc định sao chép ô chữ và tôn trọng ghi đè rỗng | PASS | 01/12/2026, kiểm tra Node với dữ liệu giả lập trên `allocationSourceRows`, `allocationDisplayedValue` và `actualAllocationBalance`. Xác minh ghép đúng loại và vị trí, xử lý số dạng chuỗi, dấu phẩy thập phân và tỷ lệ 110%. |
| ALLOC-07 | Mở tab thực tế từ Quản lý tài nguyên và sửa cùng ô nguồn phụ lục, giữ số thực tế riêng, thêm hàng chung và cột dùng chung | PASS | 01/12/2026, `npm run test:e2e:qa`, stack MySQL/Socket.IO `c12-e2e-a3f98017598e`. Phiên thứ hai thấy số nguồn 100 và tỷ lệ 110%, số nguồn giữ nguyên sau khi ghi 110 thực tế, thêm hàng/cột hiển thị đồng bộ. Toàn suite dừng ở lỗi sidebar UI-13. |

### Vận hành Docker và Nginx

Hai file `backend/scripts/qa-backup-restore.mjs` và `backend/scripts/qa-lifecycle.mjs` đã được xóa sau khi toàn bộ các ca liên quan (`OPS-01`, `OPS-02`, `REL-DB-01`, `REL-DB-02`, `REL-API-01`, `REL-API-02`, `SESSION-120-01`, `REL-OPS-01`, `REL-XLSX-01`) đều PASS và có bằng chứng bên dưới.

| Mã ca | Chức năng và điều kiện kiểm tra | Trạng thái | Bằng chứng |
|---|---|---|---|
| OPS-01 | Nâng migration 001–005 lên 006, restart/recreate giữ DB và tệp, Socket.IO kết nối lại qua Nginx | PASS | `npm run test:e2e:lifecycle`, `c12-e2e-2c6d9203e1d1` |
| OPS-02 | Khôi phục SQL và tệp qua PowerShell, rollback khi hậu kiểm lỗi, đối chiếu dữ liệu và SHA-256 | PASS | `npm run test:e2e:backup-restore`, `c12-e2e-600ca3c715e6` |

### Lịch sử các lượt Playwright

| Lượt chạy | Chức năng | Trạng thái |
|---|---|---|
| `c12-e2e-db4b3fc40729` | Giữ Task editor và draft khi nhấn Escape giữa lúc chờ PATCH | FAIL. Handler Escape cũ đóng form. |
| `c12-e2e-73a9fd16fd80` | Task và Resource 409 thật, kiểm tra form bận, draft và Socket.IO thật khi editor mở, refresh sau đóng | PASS. Lượt này đã đi qua ca Escape sau bản sửa. |
| `c12-e2e-73a9fd16fd80` | Tạo nhanh văn bản cùng Resource/Task, rollback rồi lưu lại, thêm/xóa cột/hàng, batch cột riêng gặp 409 rồi lưu thành công | PASS. |
| `c12-e2e-73a9fd16fd80` | Bootstrap và đổi mật khẩu, refresh, tạo/sửa Văn bản và Task, thông báo, lịch sử, khóa scroll, LIGHT/DARK, viewport hẹp, draft lỗi mạng và chặn submit trùng sau khi ghi thành công nhưng reload lỗi | PASS trong các bước đã chạy. |
| `c12-e2e-73a9fd16fd80` | Thu hồi phiên khi form Văn bản đang mở | FAIL ở bước dựng fixture. Hai tài khoản dùng cùng một Person ID và API từ chối với 409. Assertion thu hồi phiên là SKIP trong lượt này. |
| `c12-e2e-72a5933dcec1` | Toàn bộ `tests/e2e/application.spec.js` tại thời điểm chạy | PASS 1/1. Tách Person cho hai fixture, thu hồi tài khoản thật xác nhận `AUTH_REQUIRED`, form vẫn giữ draft. Docker dọn xong project. |
| `c12-e2e-074d8fbdd7ed` | Bản mở rộng có form tổ chức và ma trận LIGHT/DARK tại 1280, 768 và 390 px | PASS bước tạo nhóm/nhân sự. FAIL ma trận vì mục Trang chính trong sidebar không hiển thị để click. SKIP các bước sau điểm dừng trong lượt này. Docker đã dọn project và volume QA. |
| `c12-e2e-b8eb20dac621` | Demo Cấp phát thực tế trên stack QA với migration 007 | PASS bước ALLOC-02. FAIL suite ở UI-13. Các bước sau điểm dừng trong lượt này là SKIP. |
| `c12-e2e-eb17d15afd89` | Kiểm thử mở rộng thêm hàng và cột dùng chung trên hai phiên | PASS ALLOC-02 và ALLOC-03. FAIL suite ở UI-13. Các bước sau điểm dừng là SKIP. Project và volume QA đã được dọn. |

### Lưu trữ link

| Mã ca | Phạm vi | Trạng thái | Bằng chứng |
|---|---|---|---|
| LINKS-01 | Chuẩn hóa URL nội bộ, từ chối giao thức không phù hợp, phát hiện URL trùng, chặn ghi của tài khoản khác, phát hiện phiên bản cũ và lưu trữ mềm | PASS | Kiểm tra Node với localStorage giả lập, 01/12/2026. |
| REL-DB-01 | Nâng cấp MySQL QA từ 007 và chạy lại migration, giữ fingerprint admin, vị trí hàng chung/riêng và số liệu demo chưa ghép | PASS | `npm run test:e2e:lifecycle`, project `c12-e2e-07aad578cefc`. Assertion nâng cấp đã đạt. Lượt `c12-e2e-d051c3d69efe` trước đó FAIL tại fixture ánh xạ Công văn; lượt sau dùng bytes UTF-8 tường minh. |
| REL-DB-02 | Khởi tạo MySQL trống qua 009, một admin, bảng nghiệp vụ rỗng; URL trùng còn hoạt động bị chặn, path khác hoa/thường và thêm lại sau archive được phép | PASS | `npm run test:e2e:lifecycle`, project `c12-e2e-ed91fc307d05` exit 0. Cùng lượt kiểm chứng restart/recreate giữ volume và WebSocket reconnect. |
| REL-API-01 | API Link qua Nginx/MySQL, JWT, chủ sở hữu/admin, 409 trùng và stale, archive, Socket.IO sau commit và rollback không ghi thêm outbox | PASS | `npm run test:e2e:lifecycle`, project `c12-e2e-a0f9888494d6` exit 0. Trình duyệt và reconnect cho sự kiện Link sẽ kiểm bằng ca riêng. |
| REL-API-02 | API cấp phát trả UUID, GET ánh xạ UUID đúng hàng và từ chối UUID sai, giữ số liệu nguồn | PASS | `npm run test:e2e:lifecycle`, project `c12-e2e-1dfcf2b500ff` exit 0. |
| SESSION-120-01 | Hạn 120 phút giữ nguyên qua refresh, access bị cắt đúng mốc, logout thu hồi token trước và sau rotation | PASS | 02/12/2026, lifecycle QA `c12-e2e-efd3e8c36ada` exit 0 và kiểm tra JWT bằng đồng hồ giả lập Node. |
| SESSION-120-02 | Cảnh báo trước 5 phút, hết hạn dọn bản nháp/khóa local cũ của C12 ở hai tab, giữ màu chữ và dữ liệu ngoài ứng dụng. Phiên bị thu hồi trở về đăng nhập | PASS | 02/12/2026, Playwright `c12-e2e-98654c514539` PASS 1/1, thời gian hết hạn trình duyệt được mô phỏng. Chính sách dọn bản nháp thay thế hành vi cũ ghi trong UI-12. |
| REL-FE-01 | Tài nguyên và Lưu trữ link gọi API, cập nhật hai phiên không reload, giữ draft và nhận bản mới khi gặp 409 | PASS | `npm run test:e2e:qa`, project `c12-e2e-568d4581b3fc` qua hai ca tính năng; suite FAIL ở lỗi sidebar UI-13 và dọn project QA. |
| REL-OPS-01 | Diễn tập backup/restore SQL và uploads, kiểm ledger, SHA-256 và rollback sau lỗi hậu kiểm | PASS | `npm run test:e2e:backup-restore`, project `c12-e2e-3544f952b9c5` exit 0. |
| REL-ERR-01 | Lỗi 503 có scope Database, request ID và không lộ nội dung lỗi gốc. Form Link giữ draft lúc nhận 503 | PASS | 02/12/2026, kiểm tra error handler bằng Node và Playwright với response 503 mô phỏng, project `c12-e2e-103215dcbea3` qua bước Shared link. Chưa diễn tập ngắt DB thật giữa thao tác form. |
| REL-ALLOC-01 | Ô chữ mặc định từ công văn, ghi đè và giữ draft khi 409. Ô số còn lại chỉ đọc. Thêm hàng chung/riêng và cột hiển thị hai phiên | PASS | Playwright `c12-e2e-103215dcbea3` qua bước cấp phát trước khi dừng ở responsive. |
| REL-XLSX-01 | Xuất XLSX theo từ khóa và công văn, giữ số theo công văn và loại số cấp phát thực tế khỏi kết quả | PASS | `npm run test:e2e:lifecycle`, `c12-e2e-e2a5798f9d24` exit 0. ExcelJS mở workbook và đối chiếu tên hệ thống, 100 nguồn, không có 110 thực tế hoặc dòng ngoài bộ lọc. |
| UI-13, UI-14, REL-UI-02 | Điều hướng, chuyển tab tài nguyên và kiểm tràn ngang ở LIGHT/DARK, 1280/768/390 px | PASS | `npm run test:e2e:qa`, project `c12-e2e-2a087fffba4e`, toàn suite 1/1. Các lượt trước FAIL tại sidebar bị ẩn hoặc che nội dung (`c12-e2e-074d8fbdd7ed`, `c12-e2e-103215dcbea3`). |

### Calendar Phase 2 · 02/12/2026

Lệnh `npm run test:e2e:mysql-integration`, file `backend/src/modules/tasks/calendar.integration.test.js`, MySQL 8.4 QA riêng. Lượt 5da3a342a8 đạt 5/5 ca nghiệp vụ.

| Ca | Phạm vi đã kiểm chứng | Kết quả |
|---|---|---|
| CAL-WRITE | Tạo resource kèm task có hai revision. Đổi tên task, lưu lại cùng giá trị rồi gửi lại version cũ chỉ có một revision cập nhật và một outbox tương ứng. | PASS |
| CAL-ROLLBACK | Chủ động làm ghi outbox thất bại sau khi ghi revision. Kiểm lại tên task, version và số revision từ MySQL. | PASS |
| CAL-RELAY | Hai lượt relay trên outbox đã commit, phòng admin nhận một lần gọi emit cho cập nhật task với eventId. | PASS |
| CAL-HISTORY | Thêm cột riêng, đọc tiêu đề timeline, archive task và kiểm tra snapshot cùng quyền tại thời điểm xóa. | PASS |
| CAL-RESOURCE | Liên kết hai loại văn bản và tệp, sửa schema, hàng phụ lục, vGPU thực tế, lưu lặp và archive tài nguyên. | PASS |

Lịch sử chạy: 8dca4c7ae0 FAIL khi ghi outbox sai số tham số. 6407ae6804 FAIL ở setup trigger bằng prepared statement. b63352e5aa PASS bốn ca đầu sau sửa. Kiểm thử trình duyệt và Socket.IO hai phiên thuộc Phase 5.

### CAL-READ · PASS · 02/12/2026

Lượt a1903faa4a, `npm run test:e2e:mysql-integration` trên MySQL 8.4 QA, file `calendar.integration.test.js`. Hai mốc cùng timestamp đi qua hai trang đúng thứ tự ID. Mốc trước nửa đêm thuộc ngày trước. Tìm kiếm tiếng Việt không dấu khớp tiêu đề task. User ngoài phạm vi thấy danh sách rỗng và chi tiết 404. Admin đọc snapshot lúc xóa. Ngày hoặc cursor sai trả 422, thiếu xác thực trả 401. Cả 6 ca nghiệp vụ trong suite đều PASS.

### CAL-UI-04 · PASS · 02/12/2026

Node kiểm tra cú pháp workspace, dialogs, drawers và rework-v7. Mô phỏng API trong Node VM xác nhận ngày có định dạng ISO, nhận ngày nhuận, render phản hồi mới nhất và bỏ kết quả về muộn của truy vấn trước. Rà soát mã phục hồi focus và scroll khi quay lại Activity. Phạm vi kiểm chứng là logic frontend và cú pháp.

### CAL-UI-E2E · PASS · 02/12/2026

`npm run test:e2e:qa`, stack cô lập 50a78446ba83, 1/1 Playwright PASS. Hai tab cùng phiên xác nhận chọn hôm nay, đổi tháng, tìm theo tên hệ thống, nhận cập nhật Socket.IO, mở dữ liệu hiện tại, mở snapshot đã xóa và quay lại với từ khóa đã nhập. Các bước hồi quy trong cùng suite kiểm tra viewport LIGHT/DARK, sửa bảng và giữ draft khi cập nhật đồng thời.

### CAL-READ regression · PASS · 02/12/2026

`npm run test:e2e:mysql-integration`, MySQL QA d2a5e5aee5, 6/6 ca nghiệp vụ PASS, gồm ranh giới nửa đêm, cursor tại timestamp trùng, quyền xem, snapshot, rollback và outbox.

### MINIO-P1 · PASS · 03/12/2026

AIStor Free Tier trên Ubuntu WSL2, bucket riêng chưa chứa dữ liệu ứng dụng. Backend Docker gọi readiness cổng 19000 được HTTP 200. Tài khoản bucket ghi/đọc/xóa object mẫu và không gọi được admin API. GET ẩn danh trả 403. Đọc lại đúng nội dung sau restart. Console đóng khi kiểm tra từ Docker. MinIO enabled trong systemd và tác vụ giữ WSL chạy ở trạng thái Running khi kích hoạt thủ công. Chưa thử đăng xuất hoặc reboot Windows.

### MINIO-P2 · PASS · 03/12/2026

`npm run test:e2e:mysql-integration` trên MySQL QA 4f64d2acc7 (filesystem) và e885e264bd (bucket AIStor riêng). Cả hai lượt có 7 ca nghiệp vụ PASS. MINIO-P2 kiểm giới hạn 60.000.000 byte, từ chối vượt một byte với Content-Length và chunked, so SHA-256 sau tải về, 404 khi user ngoài quyền truy cập và đọc tệp filesystem cũ. Lượt 65e04fb779 FAIL do HTTP client cố gửi toàn bộ body trước khi đọc phản hồi từ chối. Phép thử hiện xác nhận phản hồi sớm bằng header và kiểm tra chunked riêng. Cấu hình proxy vượt qua nginx -t. Kiểm thử ngắt multipart, lỗi DB khi upload và vận hành qua proxy đầy đủ thuộc Phase 4.

### MINIO-P3 · PASS · 03/12/2026

Stack c12-internalapp. Dry-run, apply, apply lặp và verify sau recreate cùng đối chiếu 4 tệp, 454.532 byte và SHA-256. Volume có 4 bản gốc. Backend healthy, proxy HTTP 200 ở health và HTTP 401 ở upload thiếu phiên. Bản sao và manifest ở thư mục minio-cutover-20261203-003020 trên ổ D. Lượt apply đầu FAIL do Compose che endpoint từ env_file. Lượt kế tiếp FAIL do WSL chưa chạy. Cả hai dừng trước khi đổi provider hàng. Lượt cuối PASS sau khi sửa Compose và bật tác vụ WSL.

### MINIO-P4 · PASS · 03/12/2026

`npm run test:e2e:qa` với `QA_FILE_STORAGE_PROVIDER=minio`, stack QA a5efbf86023f, bucket và IAM QA riêng. Playwright gọi API qua Nginx. Xác minh đúng 60.000.000 byte, vượt một byte, tên tiếng Việt, SHA-256, session, archive/restore, liên kết, ngắt client, rollback MySQL và không có object thừa. Diễn tập tệp mới xuất hiện sau dry-run, lỗi nguồn, apply lặp, khôi phục SQL và object, restart backend QA, kiểm lại SHA và liên kết. MinIO restart đã kiểm tại MINIO-P1. Stack và bucket QA đã dọn.

Lịch sử. 0e77586157ac FAIL ở bước nạp spec do import.meta trong môi trường Playwright CommonJS. 9677df7acf78 FAIL HTTP 503 khi WSL tự dừng. a5efbf86023f PASS sau khi giữ WSL chạy xuyên suốt QA.

### Lưu kết quả Calendar và MinIO sau khi dọn file · 03/12/2026

- Đã xóa `backend/src/modules/tasks/calendar.integration.test.js`. Các ca CAL-WRITE, CAL-ROLLBACK, CAL-RELAY, CAL-HISTORY, CAL-RESOURCE, CAL-READ và MINIO-P2 đã PASS theo các lượt ghi trên. Runner MySQL có thể báo chưa có file tích hợp đang hoạt động.
- Đã xóa `tests/e2e/minio.spec.js` sau MINIO-P4 PASS trên stack a5efbf86023f. Đã gỡ nhánh chạy riêng khỏi runner QA.
- Đã gỡ bước Calendar hai tab đã PASS trong `tests/e2e/application.spec.js`. File vẫn chứa các ca hồi quy chung. Các ca SKIP ở phần B được giữ để thiết kế kiểm thử tiếp.
- Đã bỏ hai plan đã hoàn thành. Bằng chứng chạy và lịch sử lỗi nằm trong tài liệu này và bug-log.md. Nghiệp vụ và cách triển khai nằm trong SPEC, API_CONTRACT và DEPLOYMENT.

### RESOURCE-SOURCE-DEMO-01 · PASS · 03/12/2026

Chrome headless với module demo và CSS frontend trên fixture cô lập. Kiểm 8 biểu đồ, nhập số dấu phẩy, lọc công văn, drawer chi tiết, header Disk nhiều tầng, 2 bảng thực tế, tỷ lệ 52,04%, trường hợp gốc 0, schema công văn mới có License và khung 390px khi bật DARK. Node VM kiểm tổng đúng phạm vi, 89%/90%, dữ liệu thiếu và cấu hình chỉ có Object Storage. Chờ người dùng kiểm trên ứng dụng. API/MySQL/realtime của tài nguyên nguồn thuộc các phase sau.

### RESOURCE-SOURCE-DEMO-02 · PASS · 03/12/2026

Chrome headless với module demo và CSS frontend. Ở 1440px, xác nhận 5 cột và legend bên phải donut. Lọc Công văn 4651 và Cần Thơ đồng bộ bảng, tổng đã sử dụng 175 và drawer. Kiểm kết hợp phạm vi và xóa lọc. Ở 390px, lưới 1 cột và trang không tràn ngang. Lượt đầu dừng do bộ chọn kiểm thử khớp cả donut lẫn legend. Lượt sau dùng bộ chọn đúng trong legend và PASS.

### RESOURCE-SOURCE-DEMO-03 · PASS

Node VM xác nhận bảng tổng hợp duy nhất, hệ thống xuất hiện một lần, header Disk và lọc chỉ nhóm 952. Kiểm CSS xác nhận lưới mặc định 4 cột. Chưa chạy lại trực quan trong trình duyệt.

### RESOURCE-SOURCE-UI-01 · PASS · 03/12/2026

Kiểm tra tĩnh Phase 1. `node --check` trên workspace, rework-v7, actual-allocations, resource-source-demo và spec E2E đã cập nhật. `git diff --check` sạch. Đối chiếu mã render xác nhận một bảng tổng hợp thật, điều khiển lọc dùng chung, card nguồn mở trực tiếp và dòng Đã dùng ở bảng thực tế. Các lượt DEMO-01 đến DEMO-03 ở trên là kết quả của giao diện demo cũ.

### RESOURCE-SOURCE-P2 · PASS · 03/12/2026

`npm run test:e2e:mysql-integration` trên MySQL 8.4 QA `c12-e2e-it-7995548ade`. Suite `source-configuration.integration.test.js` đạt **2 PASS, 0 FAIL, 0 SKIP**. Kiểm JWT và đổi mật khẩu khởi tạo, user thường cập nhật cấu hình, input sai và xung đột version, revision và relay qua outbox, cột mặc định từ danh mục và task, giữ schema công văn cũ, cộng hai công văn đúng phạm vi, bỏ cột mơ hồ và hàng thực tế mất liên kết, giữ số âm và ghi chú cũ khi chạy lại migration. Ca relay dùng bộ nhận sự kiện giả tại biên Socket.IO để kiểm envelope và phòng nhận. Kiểm trình duyệt và hai phiên thật thuộc Phase 4.

Lượt `c12-e2e-it-2a251b2ed7` FAIL lúc tạo công văn từ task do tham chiếu `activeUserIds` chưa định nghĩa. Luồng task dùng lại hàm tạo văn bản từ danh mục. Lượt sau PASS.

### RESOURCE-SOURCE-P3 · PASS · 03/12/2026

- MySQL 8.4 QA `c12-e2e-it-e166e00900`, `npm run test:e2e:mysql-integration`, 2 PASS. Kiểm schema danh mục và workbook thật qua ExcelJS. File lọc đúng một công văn, đóng băng 4 hàng, giữ cột và dữ liệu theo schema. Kiểm tĩnh bốn cấu hình header gồm đủ SSD/HDD, legacy, chỉ Object Storage và nhóm trống; không có ô chồng lấn.
- Docker Playwright `c12-e2e-4c8f8f307137`, 1 PASS. Chạy riêng bằng `powershell -NoProfile -ExecutionPolicy Bypass -File tests/e2e/run-qa.ps1 -SpecFilter resource-source.spec.js`. Hai phiên xác nhận validation, bản nháp qua realtime/xung đột/lỗi mạng, lọc đúng công văn, cập nhật drawer đang mở, chỉnh số đăng ký từ cả hai tab, chỉnh giá trị thực tế, tỷ lệ 112,50% và số còn lại âm.
- Lượt `c12-e2e-ffa87089d0aa`. Suite ứng dụng hiện có PASS. Ca Phase 3 ban đầu FAIL vì test chờ màn đăng nhập sau bước đổi mật khẩu, trong khi ứng dụng đã tự vào Trang chính. Đã sửa điều kiện chờ và chạy lại thành công trên stack riêng. Runner chạy riêng từng spec có bootstrap tài khoản để phân lập database.

### RESOURCE-SOURCE-P4-MYSQL · PASS · 03/12/2026

`npm run test:e2e:mysql-integration` trên volume QA `c12-e2e-it-b12f102953`, 2 PASS, 0 FAIL, 0 SKIP. Kiểm migration và chạy lại, schema cũ/mới từ danh mục và task, quyền, stale version, số thập phân và thiếu dữ liệu, tổng nhiều công văn, lọc và cấu trúc XLSX. Ca rollback chèn lỗi lúc ghi outbox, xác nhận API trả phạm vi Database, cấu hình và revision vẫn giữ bản đã commit, relay không nhận sự kiện của giao dịch thất bại. Log `ER_SIGNAL_EXCEPTION` xuất phát từ điểm chèn lỗi trong QA.

### RESOURCE-SOURCE-P4-BROWSER · lịch sử lượt chạy · 03/12/2026

- FAIL `c12-e2e-f635855d2273`. Kịch bản đã đi qua hai phiên, đổi bộ lọc, tải XLSX, khung hẹp DARK và cuộn drawer. Bước chuyển lại LIGHT hết hạn do nút theme ở header được ẩn tại 390px theo CSS hiện hành. Điều chỉnh kịch bản để đổi theme ở desktop rồi kiểm tra kết quả khi thu khung.

- PASS `c12-e2e-3080052d9339`, 1 PASS, 0 FAIL, 0 SKIP. Playwright chạy frontend, API, Socket.IO và MySQL qua Nginx trong stack QA. Hai phiên xác nhận sửa nguồn, conflict và lỗi mạng giữ draft, tạo Công văn qua giao diện, sửa cả ba bảng, đổi công văn lọc, cập nhật drawer đang mở và tải XLSX. LIGHT và DARK hiển thị ở 390 × 560, trang không tràn ngang, bảng cuộn ngang nội bộ, drawer cuộn được và khóa/mở cuộn nền đúng lúc. Stack QA và volume đã dọn.
- `RESOURCE-SOURCE-UI-BROWSER` từng SKIP trước khi tích hợp. Các thao tác tương ứng hiện PASS ở lượt QA Phase 4 trên giao diện đã nối API.

## B. Các chức năng, kịch bản chưa kiểm thử hoặc cần kiểm thử lại


- MINIO-P4-HOST · SKIP. Chưa reboot Windows để kiểm trigger tự khởi động. Chưa ngắt riêng TCP backend–S3 giữa part multipart. Ca ngắt client–Nginx đã PASS.


- CAL-UI-E2E trước Phase 5 có trạng thái SKIP. Lượt 50a78446ba83 đã PASS trong phạm vi ghi ở phần A.
- CAL-UI-SCROLL · SKIP. Chưa có assertion trình duyệt riêng cho Tải thêm và khôi phục chính xác scrollTop của danh sách dài. Phân trang cursor đã PASS qua API.


| Mã ca | Chức năng hoặc file | Trạng thái | Bằng chứng và bước kiểm tra tiếp |
|---|---|---|---|
| LINKS-02 | Giao diện và đồng bộ Lưu trữ link | SKIP | Kiểm tra sidebar, tìm kiếm, mở URL, drawer và hai tab trình duyệt cùng origin, gồm giữ nội dung khi xung đột. |
| UI-15 | Kiểm tra tài khoản thường bị từ chối API quản trị trong kịch bản trình duyệt mở rộng | SKIP | Lượt `c12-e2e-074d8fbdd7ed` dừng trước bước này. Chạy lại và xác nhận response 403. Quyền API trong suite MySQL đã có phạm vi PASS riêng. |
| UI-16 | Sửa nhóm và nhân sự bằng form | SKIP | UI-02 đã kiểm tạo. Kiểm tra sửa, chuyển nhóm và xác nhận dữ liệu nạp lại đúng. |
| UI-17 | Báo lỗi UI khi gián đoạn MySQL thật giữa thao tác | SKIP | Readiness backend đã kiểm với fixture DB lỗi và trình duyệt đã nhận 503 mô phỏng. Dùng stack QA để kiểm `scope`, mã lỗi, request ID và dữ liệu sau thao tác. |
| LEG-01 | Bước chuẩn bị `tests/v5-latest-verify.cjs` | FAIL | `ENOENT` khi đọc `docs/CHANGE_REQUIREMENTS.md` đã gộp vào SPEC. Giữ file để đối chiếu và thay các kiểm tra cũ bằng kịch bản hiện hành. |
| LEG-02 | 13 nhóm assertion prototype trong `tests/v5-latest-verify.cjs` | SKIP | Bước LEG-01 dừng trước assertions. Đối chiếu đăng nhập, Trang chính, Kanban/Table, Thống kê, tìm tài nguyên, form Task, sidebar/overlay, Kiến thức, account menu, theme và tài liệu với hành vi hiện hành. |
| OPS-03 | Rollback khi copy/swap tệp bị gián đoạn giữa chừng | SKIP | Kịch bản OPS-02 mồi lỗi sau khi thay tệp. Diễn tập riêng trên project QA. |
| OPS-04 | TLS với chứng thư và domain triển khai | SKIP | Kiểm tra qua proxy ngoài khi có domain và chứng thư mục tiêu. |
| ALLOC-04 | Sửa ô chữ ở bảng còn lại và xử lý xung đột khi hai người sửa cùng ô | SKIP | Mở cùng ô trong hai phiên có quyền sửa. Kiểm tra phiên thứ hai giữ ô nhập, nhận 409 và xem được giá trị mới nhất trước khi lưu lại. |
| ALLOC-05 | Ma trận riêng của màn cấp phát trên LIGHT/DARK, desktop và thiết bị hẹp | SKIP | Kiểm tra luồng chọn đơn vị/công văn, cuộn khi có nhiều cột và độ tương phản của nhãn phần trăm. |

### CAL-DB-01 · PASS · 02/12/2026
MySQL 8.4 trong container QA dùng tmpfs. Áp dụng 011_calendar_activity.sql lên bảng entity_revisions theo schema 001 với một mốc updated cũ. Số mốc 1 → 1, tên actor và phạm vi xóa lịch sử đều NULL như dự kiến. Phạm vi là migration riêng lẻ.
