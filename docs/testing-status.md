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

## B. Các chức năng, kịch bản chưa kiểm thử hoặc cần kiểm thử lại

| Mã ca | Chức năng hoặc file | Trạng thái | Bằng chứng và bước kiểm tra tiếp |
|---|---|---|---|
| LINKS-02 | Giao diện và đồng bộ Lưu trữ link | SKIP | Kiểm tra sidebar, tìm kiếm, mở URL, drawer và hai tab trình duyệt cùng origin, gồm giữ nội dung khi xung đột. |
| UI-13 | Điều hướng sidebar trong ma trận LIGHT/DARK tại 1280, 768 và 390 px | FAIL | `c12-e2e-074d8fbdd7ed`. Đổi viewport, kiểm tra trạng thái thu gọn/mở và bấm Trang chính. Chạy lại ma trận sau khi xử lý [P6-UI-002](bug-log.md). |
| UI-14 | Kiểm tra tràn ngang trên Trang chính, Thống kê, Công việc, Tài nguyên, Danh mục, Kiến thức, Sơ đồ tổ và Nhân sự ở mọi tổ hợp đã định | SKIP | UI-13 chặn việc đi hết ma trận. Chạy lại đủ tám view, ba chiều rộng và hai theme. |
| UI-15 | Kiểm tra tài khoản thường bị từ chối API quản trị trong kịch bản trình duyệt mở rộng | SKIP | Lượt `c12-e2e-074d8fbdd7ed` dừng trước bước này. Chạy lại và xác nhận response 403. Quyền API trong suite MySQL đã có phạm vi PASS riêng. |
| UI-16 | Sửa nhóm và nhân sự bằng form | SKIP | UI-02 đã kiểm tạo. Kiểm tra sửa, chuyển nhóm và xác nhận dữ liệu nạp lại đúng. |
| UI-17 | Báo lỗi UI khi gián đoạn MySQL thật giữa thao tác | SKIP | Readiness backend đã kiểm với fixture DB lỗi và trình duyệt đã nhận 503 mô phỏng. Dùng stack QA để kiểm `scope`, mã lỗi, request ID và dữ liệu sau thao tác. |
| LEG-01 | Bước chuẩn bị `tests/v5-latest-verify.cjs` | FAIL | `ENOENT` khi đọc `docs/CHANGE_REQUIREMENTS.md` đã gộp vào SPEC. Giữ file để đối chiếu và thay các kiểm tra cũ bằng kịch bản hiện hành. |
| LEG-02 | 13 nhóm assertion prototype trong `tests/v5-latest-verify.cjs` | SKIP | Bước LEG-01 dừng trước assertions. Đối chiếu đăng nhập, Trang chính, Kanban/Table, Thống kê, tìm tài nguyên, form Task, sidebar/overlay, Kiến thức, account menu, theme và tài liệu với hành vi hiện hành. |
| OPS-03 | Rollback khi copy/swap tệp bị gián đoạn giữa chừng | SKIP | Kịch bản OPS-02 mồi lỗi sau khi thay tệp. Diễn tập riêng trên project QA. |
| OPS-04 | TLS với chứng thư và domain triển khai | SKIP | Kiểm tra qua proxy ngoài khi có domain và chứng thư mục tiêu. |
| ALLOC-04 | Sửa ô chữ ở bảng còn lại và xử lý xung đột khi hai người sửa cùng ô | SKIP | Mở cùng ô trong hai phiên có quyền sửa. Kiểm tra phiên thứ hai giữ ô nhập, nhận 409 và xem được giá trị mới nhất trước khi lưu lại. |
| ALLOC-05 | Ma trận riêng của màn cấp phát trên LIGHT/DARK, desktop và thiết bị hẹp | SKIP | Kiểm tra luồng chọn đơn vị/công văn, cuộn khi có nhiều cột và độ tương phản của nhãn phần trăm. |
