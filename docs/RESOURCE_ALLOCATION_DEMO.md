# Cấp phát tài nguyên thực tế

## Phạm vi đã chốt

- Sidebar có một mục Quản lý tài nguyên. Hai tab nằm trên tiêu đề. Cấp phát theo công văn đứng đầu và là tab mặc định khi bấm sidebar.
- Luồng chọn cấp quản lý Địa phương/Bộ ngành, tìm và chọn một đơn vị, rồi chọn một công văn đang hoạt động được đăng ký bởi tài nguyên của đơn vị. Đối chiếu bằng ID công văn. Bản ghi thiếu cấp quản lý nằm ngoài hai danh sách.
- Ba bảng xếp dọc cùng bộ tìm kiếm, lọc hệ thống và thao tác thêm. Từng hàng chung hoặc riêng của công văn xuất hiện ở cả ba bảng, lặp tên cơ quan và hệ thống. Thêm hàng qua thao tác hàng chung hoặc hàng riêng của bảng tổng hợp.
- Hai tab dùng chung schema cột và cùng các ô nguồn ở bảng Tài nguyên hệ thống cấp phát theo công văn. Sửa ô nguồn ở một tab cập nhật tab kia. Số cấp phát thực tế được lưu riêng. Ô chữ còn lại lấy mặc định từ ô nguồn và có thể ghi đè riêng, kể cả bằng chuỗi rỗng.
- Ô số còn lại bằng gốc trừ cấp phát thực tế. Tỷ lệ sử dụng màu xanh dưới 90%, màu đỏ từ 90%. Cho phép vượt mức và hiện số còn lại âm. Thiếu dữ liệu hiện dấu gạch. Gốc bằng 0 hiện dấu gạch ở tỷ lệ và nhãn Vượt hạn mức nếu đã cấp. Ô chữ còn lại chỉnh được.
- Dùng quyền sửa tài nguyên hiện hành. Kiểm phiên bản khi ghi, giữ nội dung nhập nếu xung đột. Ghi transaction và phát resource.updated qua outbox sau commit.
- Dùng surface và token LIGHT/DARK hiện có. Hai card chọn cao bằng card ba bảng trên desktop, danh sách cuộn trong card. Màn nhỏ xếp dọc và cuộn ngang trong bảng.

## Cách chạy và dữ liệu

- Chạy lại stack theo [DEPLOYMENT.md](DEPLOYMENT.md) để backend mới áp dụng migration 007. Migration tạo bảng cấp phát theo cặp tài nguyên–công văn và metadata kiểu số cho schema cột chung.
- Dùng tài nguyên có cấp quản lý, tên đơn vị, cơ quan, hệ thống và ít nhất một Công văn đăng ký đang hoạt động. Số theo công văn dùng phụ lục hiện hành. Có thể thêm vCPU vào nhóm chưa có cột đó bằng Thêm cột.
- Hàng nhập trong demo cũ không có định danh hàng nguồn đáng tin cậy. Dữ liệu gốc, số thực tế và ghi chú được giữ trong mục Dữ liệu demo chưa ghép hàng để đối chiếu. Thao tác lưu mới vẫn giữ các bản ghi đó trong MySQL.
- Tab thực tế giữ bộ lọc riêng trong phiên hiển thị. Ba bảng phản ánh cùng tập hàng. Xử lý xung đột cho ô sửa hiển thị giá trị mới nhất trước khi người dùng quyết định lưu lại.

Kết quả kiểm thử xem tại [testing-status.md](testing-status.md).
