# Trạng thái kiểm thử

Cập nhật 04/12/2026. Kết quả áp dụng cho phiên bản mã đã chạy trên dữ liệu QA. **PASS** là ca đã chạy và đạt kỳ vọng. **FAIL** là ca đã chạy và sai kỳ vọng, hoặc lỗi xảy ra ngay ở bước thiết lập của ca. **SKIP** là ca chưa chạy, bị bỏ qua hoặc chưa tới do bước trước dừng. Kết quả của cả file có thể khác với kết quả của từng chức năng trong file đó.

Khi chạy lại, ghi mã ca, lệnh hoặc file, mã lượt chạy, môi trường, kết quả và bằng chứng. Cập nhật trạng thái hiện tại của ca. Sau khi nghiệm thu và dọn danh sách chi tiết, giữ tóm tắt theo bộ kiểm thử và mã lượt xác nhận. Nếu bước thiết lập lỗi, ghi FAIL cho bước thiết lập và SKIP cho các assertion chưa thực thi. Dùng cơ sở dữ liệu và volume QA biệt lập.

**Quy trình bắt buộc sau mỗi lượt kiểm thử**

1. Ghi kết quả cho từng mã ca, gồm ngày, phiên bản hoặc mã lượt, môi trường, file/lệnh test, kết quả mong đợi, kết quả thực tế và trạng thái PASS, FAIL hoặc SKIP.
2. Gộp kết quả PASS theo bộ kiểm thử trong phần A với phạm vi đã xác nhận. Đưa ca FAIL/SKIP vào phần B với lý do và bước cần chạy tiếp. Với lỗi phần mềm, liên kết Bug ID trong [bug-log.md](bug-log.md).
3. Khi chạy lại, ghi thêm bằng chứng lượt mới và cập nhật trạng thái hiện tại. Khi ca đạt, chuyển mục theo dõi sang phần A.
4. Có thể xóa file test sau khi mọi ca trong file đều PASS và đã có bằng chứng trong phần A. Ghi tên file cũ và việc đã xóa. Giữ file còn ca FAIL/SKIP hoặc đang phục vụ ca chưa nghiệm thu.
5. Khi xóa, rà soát scripts, cấu hình test, CI và các ca dùng chung helper/fixture. Cập nhật tham chiếu bị ảnh hưởng và kiểm tra lệnh chạy còn lại. Nếu runner tìm thấy 0 ca, ghi rõ số ca đã chạy là 0.

## A. Tóm tắt các bộ kiểm thử đã nghiệm thu

| Phạm vi | Trạng thái và bằng chứng | File |
|---|---|---|
| Tài nguyên nguồn, REST, MySQL, rollback/outbox, schema công văn và Excel | PASS 2/2, không FAIL/SKIP. MySQL 8.4 QA, `npm run test:e2e:mysql-integration`, lượt `c12-e2e-it-b12f102953` ngày 03/12/2026. | Gỡ `backend/src/modules/resources/source-configuration.integration.test.js`. |
| Tài nguyên nguồn trên trình duyệt, hai phiên Socket.IO, draft, LIGHT/DARK ở 390 px và tải XLSX | PASS 1/1, không FAIL/SKIP. Docker Playwright QA, lượt `c12-e2e-3080052d9339` ngày 03/12/2026. | Gỡ `tests/e2e/resource-source.spec.js`. |
| Backend full-stack và model prototype | PASS 25/25 trên MySQL QA `c12-e2e-it-7a753c4ef3`. Model prototype PASS 12/12 trên Node. | Các file backend tương ứng và `tests/change-model-review.cjs` đã gỡ trước đây. |
| Hồi quy trình duyệt và phiên đăng nhập | PASS trên `c12-e2e-ffa87089d0aa`, `c12-e2e-2a087fffba4e` và `c12-e2e-98654c514539` theo từng phạm vi. | Giữ `tests/e2e/application.spec.js` để chạy hồi quy và phục vụ các mục trình duyệt còn mở. |
| Calendar/Activity và MinIO | PASS theo phạm vi QA MySQL `d2a5e5aee5` và Playwright `50a78446ba83` cho Calendar, QA tích hợp `e885e264bd` và Playwright `a5efbf86023f` cho MinIO. | `calendar.integration.test.js` và `minio.spec.js` đã gỡ trước đây. |
| Docker/Nginx, migration cấp phát, API Link và backup/restore | PASS trên các lượt QA `c12-e2e-2c6d9203e1d1`, `c12-e2e-07aad578cefc`, `c12-e2e-a0f9888494d6` và `c12-e2e-600ca3c715e6` theo từng phạm vi. | Các script kiểm thử riêng đã gỡ trước đây. |

Kiểm tra sau khi dọn ngày 04/12/2026. Runner MySQL tìm thấy 0 ca và không chạy test. Playwright `--list` tìm thấy 1 ca trong `application.spec.js` và không thực thi ca đó.

Mục ALLOC-04 của bảng Còn lại cũ đã đóng vì giao diện hiện hành không còn bảng đó. Phạm vi trình duyệt còn mở nằm ở phần B.

## B. Các chức năng, kịch bản chưa kiểm thử hoặc cần kiểm thử lại

- MINIO-P4-HOST · SKIP. Chưa reboot Windows để kiểm trigger tự khởi động. Chưa ngắt riêng TCP backend–S3 giữa part multipart. Ca ngắt client–Nginx đã PASS.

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
| ALLOC-05 | Ma trận riêng của màn cấp phát trên LIGHT/DARK, desktop và thiết bị hẹp | SKIP | Kiểm tra luồng chọn đơn vị/công văn, cuộn khi có nhiều cột và độ tương phản của nhãn phần trăm. |
