# Kế hoạch cập nhật tài nguyên nguồn

Đánh dấu từng đầu việc khi đã triển khai và ghi bằng chứng tương ứng. Phase 1 giới hạn ở giao diện. Người dùng đã xác nhận Phase 1 và yêu cầu triển khai Phase 2.

## Phase 1 — Giao diện tài nguyên nguồn trong màn hiện hữu

- [x] Hiển thị trực tiếp tiêu đề và nút Tạo tài nguyên, thanh lọc gọn, card Tài nguyên nguồn và bảng Tài nguyên cấp phát theo công văn theo thứ tự này.
- [x] Giữ bảng `data-table resource-v7-table` và các thao tác hiện hữu. Bảng và biểu đồ dùng cùng phạm vi lọc theo công văn và bản ghi.
- [x] Dựng lưới bốn cột, donut với huy hiệu Tổng, bốn dòng legend, bảng chi tiết và drawer cài đặt nguồn. Lưu hạn mức trong bộ nhớ của trang.
- [x] Đọc số đăng ký và thực tế từ workspace hiện hữu, giữ dấu phép trừ và tách các loại đã định danh. Hai bảng hiển thị đăng ký dùng chung dữ liệu.
- [x] Tab Cấp phát thực tế hiển thị hai bảng. Dòng Đã dùng hiển thị trong ô số của bảng Tài nguyên thực tế đã sử dụng. Dữ liệu remaining cũ tiếp tục được giữ.
- [x] Kiểm cú pháp JS, kiểm diff và so khớp cấu trúc giao diện trong mã nguồn. Ghi trạng thái kiểm tra tại [testing-status.md](testing-status.md).

Các bước nối cấu hình nguồn vào giao diện và kiểm thử trình duyệt được theo dõi tại các phase dưới.

## Phase 2 — MySQL, API và realtime

- [x] Thiết kế migration append-only cho cấu hình nguồn dùng chung, khóa loại tài nguyên, đơn vị, hạn mức, version và lịch sử. Giữ schema và dữ liệu công văn cũ, gồm giá trị chữ remaining.
- [x] Đặc tả API cấu hình, tổng hợp và chi tiết. Kiểm JWT cho mọi lượt ghi, kiểm quyền xem dữ liệu chi tiết và xử lý ghi đồng thời bằng version. Công bố Swagger, validation và mã lỗi.
- [x] Chuẩn hóa ánh xạ cột đã biết. Tách vCPU và GPU (GB). Cột Disk cũ chưa xác định SSD/HDD và vGPU cũ được giữ theo nhãn gốc và loại khỏi tổng không tương thích.
- [x] Gắn schema công văn mới theo cấu hình hiện hành và tự thêm License trong cùng transaction. Trước lần lưu cấu hình đầu tiên dùng bộ mặc định hiện hành. Kiểm cả tạo Công văn từ danh mục và qua task.
- [x] Tính tổng đăng ký và thực tế theo phạm vi công văn và quyền, một lần cho mỗi hàng hợp lệ. Ghi lịch sử và outbox trong transaction, phát Socket.IO sau commit.

Nghiệm thu Phase 2 ngày 03/12/2026. MySQL 8.4 QA `c12-e2e-it-7995548ade` đạt 2/2. Xem [RESOURCE-SOURCE-P2](testing-status.md#resource-source-p2--pass--03122026) và [hợp đồng API](API_CONTRACT.md#tài-nguyên-nguồn). Migration chạy lại giữ cấu hình và ghi chú cũ. Phần tích hợp UI được nghiệm thu riêng ở Phase 3.

## Phase 3 — Đồng bộ cấu hình nguồn trên UI

- [x] Nối cấu hình nguồn và dữ liệu tổng hợp với API, duy trì bộ lọc và draft khi nhận realtime. Hiển thị loading, empty, lỗi phân tầng và xung đột phiên bản.
- [x] Dùng cùng mô hình header cho bảng và xuất Excel theo nghiệp vụ hiện hành. Kiểm colspan, rowspan và tương thích cột cũ.
- [x] Giữ thiết kế resource-v7-table hiện tại. Nối cả hai bảng Đăng ký vào cùng dữ liệu phụ lục và bảng Tài nguyên thực tế đã sử dụng vào số Đã sử dụng. Sau khi lưu từ bất kỳ bảng nào, cập nhật tỷ lệ, donut và drawer theo phạm vi lọc. Giữ dữ liệu lịch sử chữ của bảng còn lại cũ.

Nghiệm thu Phase 3 ngày 03/12/2026. MySQL/XLSX QA `c12-e2e-it-e166e00900` đạt 2/2. Playwright `c12-e2e-4c8f8f307137` đạt 1/1 với hai phiên, lưu hạn mức, giữ bản nháp khi xung đột/mất mạng, lọc, cập nhật drawer và chỉnh sửa cả ba bảng. Xem [kết quả kiểm thử](testing-status.md#resource-source-p3--pass--03122026).

## Phase 4 — Nghiệm thu và cập nhật tài liệu

- [x] Integration MySQL riêng cho migration, schema mới/cũ, tổng hợp nhiều công văn, dữ liệu thiếu, số thập phân, quyền, conflict, rollback và realtime. Lượt `c12-e2e-it-b12f102953` đạt 2/2.
- [x] E2E hai phiên kiểm nhập nguồn, tạo công văn từ giao diện, sửa ô hai tab, cập nhật drawer, chuyển bộ lọc, nhận realtime và giữ bản nháp. Kiểm LIGHT/DARK tại 390px, cuộn bảng/drawer, khóa cuộn nền và tải XLSX. Lượt `c12-e2e-3080052d9339` đạt 1/1.
- [x] Ghi trạng thái và lịch sử lượt chạy trong [testing-status.md](testing-status.md), nguyên nhân và tái kiểm trong [bug-log.md](bug-log.md). Cập nhật [SPEC](SPEC.md#tài-nguyên-nguồn-và-tổng-hợp-cấp-phát), [API contract](API_CONTRACT.md#tài-nguyên-nguồn) và [hướng dẫn triển khai](DEPLOYMENT.md#triển-khai-tài-nguyên-nguồn).

Ngày nghiệm thu QA 03/12/2026. Hoàn tất Phase 1–4. Stack và volume QA đã được dọn sau khi kiểm. Bản chạy đang sử dụng tiếp tục được quản lý qua quy trình triển khai riêng.
