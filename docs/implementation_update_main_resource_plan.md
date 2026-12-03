# Kế hoạch cập nhật tài nguyên nguồn

Đánh dấu từng đầu việc khi đã triển khai và ghi bằng chứng tương ứng. Phase 1 giới hạn ở giao diện. Chờ duyệt trước khi bắt đầu Phase 2.

## Phase 1 — Giao diện tài nguyên nguồn trong màn hiện hữu

- [x] Hiển thị trực tiếp tiêu đề và nút Tạo tài nguyên, thanh lọc gọn, card Tài nguyên nguồn và bảng Tài nguyên cấp phát theo công văn theo thứ tự này.
- [x] Giữ bảng `data-table resource-v7-table` và các thao tác hiện hữu. Bảng và biểu đồ dùng cùng phạm vi lọc theo công văn và bản ghi.
- [x] Dựng lưới bốn cột, donut với huy hiệu Tổng, bốn dòng legend, bảng chi tiết và drawer cài đặt nguồn. Lưu hạn mức trong bộ nhớ của trang.
- [x] Đọc số đăng ký và thực tế từ workspace hiện hữu, giữ dấu phép trừ và tách các loại đã định danh. Hai bảng hiển thị đăng ký dùng chung dữ liệu.
- [x] Tab Cấp phát thực tế hiển thị hai bảng. Dòng Đã dùng hiển thị trong ô số của bảng Tài nguyên thực tế đã sử dụng. Dữ liệu remaining cũ tiếp tục được giữ.
- [x] Kiểm cú pháp JS, kiểm diff và so khớp cấu trúc giao diện trong mã nguồn. Ghi trạng thái kiểm tra tại [testing-status.md](testing-status.md).

Các bước tích hợp cấu hình nguồn dùng chung, áp schema mặc định khi tạo công văn mới và kiểm thử trình duyệt được theo dõi tại các phase dưới.

## Phase 2 — MySQL, API và realtime

- [ ] Thiết kế migration append-only cho cấu hình nguồn dùng chung, khóa loại tài nguyên, đơn vị, hạn mức, version và lịch sử. Giữ schema và dữ liệu công văn cũ, gồm giá trị chữ remaining.
- [ ] Đặc tả API cấu hình, tổng hợp và chi tiết. Kiểm JWT cho mọi lượt ghi, kiểm quyền xem dữ liệu chi tiết và xử lý ghi đồng thời bằng version. Công bố Swagger, validation và mã lỗi.
- [ ] Chuẩn hóa ánh xạ cột đã biết. Tách vCPU và GPU (GB). Cột Disk cũ chưa xác định SSD/HDD và vGPU cũ được giữ theo nhãn gốc và loại khỏi tổng không tương thích.
- [ ] Gắn schema công văn mới theo cấu hình hiện hành và tự thêm License trong cùng transaction. Trước lần lưu cấu hình đầu tiên dùng bộ mặc định hiện hành. Kiểm cả tạo Công văn từ danh mục và qua task.
- [ ] Tính tổng đăng ký và thực tế theo phạm vi công văn và quyền, một lần cho mỗi hàng hợp lệ. Ghi lịch sử và outbox trong transaction, phát Socket.IO sau commit.

## Phase 3 — Đồng bộ cấu hình nguồn trên UI

- [ ] Nối cấu hình nguồn và dữ liệu tổng hợp với API, duy trì bộ lọc và draft khi nhận realtime. Hiển thị loading, empty, lỗi phân tầng và xung đột phiên bản.
- [ ] Dùng cùng mô hình header cho bảng và xuất Excel theo nghiệp vụ hiện hành. Kiểm colspan, rowspan và tương thích cột cũ.
- [ ] Giữ thiết kế resource-v7-table hiện tại. Nối cả hai bảng Đăng ký vào cùng dữ liệu phụ lục và bảng Tài nguyên thực tế đã sử dụng vào số Đã sử dụng. Sau khi lưu từ bất kỳ bảng nào, cập nhật tỷ lệ, donut và drawer theo phạm vi lọc. Giữ dữ liệu lịch sử chữ của bảng còn lại cũ.

## Phase 4 — Nghiệm thu và cập nhật tài liệu

- [ ] Integration MySQL riêng cho migration, schema mới/cũ, tổng hợp theo nhiều công văn, dữ liệu thiếu, số thập phân, quyền, conflict, rollback và realtime.
- [ ] E2E hai phiên kiểm nhập nguồn, tạo công văn, sửa ô hai tab, mở chi tiết, chuyển bộ lọc, nhận cập nhật và giữ bản nháp. Kiểm LIGHT/DARK, responsive, cuộn và XLSX.
- [ ] Ghi PASS/FAIL/SKIP và mã lượt vào testing-status.md, lỗi vào bug-log.md. Cập nhật SPEC, API contract và hướng dẫn triển khai theo hành vi đã nghiệm thu.

Giao diện demo cập nhật theo phản hồi. Tổng nguồn hiển thị dưới tên loại bằng badge-count. Bảng tổng hợp giữ khung resource-v7-table và có phóng to, thêm cột theo công văn, thêm hàng demo. Nút tạo công văn demo đã được gỡ khỏi màn tài nguyên. Công văn nghiệp vụ được tạo ở Danh mục văn bản. Sửa ô số hợp lệ cập nhật ngay biểu đồ tương ứng theo phạm vi lọc.
