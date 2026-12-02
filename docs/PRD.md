# PRD — C12 / P4 - T1 Internal App

Cập nhật 28/11/2026. Đây là tóm tắt mục tiêu sản phẩm. Nghiệp vụ chi tiết tại [SPEC.md](SPEC.md), quyền tại [PERMISSIONS.md](PERMISSIONS.md), runtime tại [TECH_ARCHITECTURE.md](TECH_ARCHITECTURE.md), giao diện tại [FRONTEND_RULES.md](FRONTEND_RULES.md), stack/API/plan full-stack tại [BACKEND_RULES.md](BACKEND_RULES.md), [API_CONTRACT.md](API_CONTRACT.md), [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

## Mục tiêu

Workspace nội bộ tiếng Việt để theo dõi công việc, danh mục văn bản, dữ liệu tài nguyên, kiến thức chuyên môn và nhân sự tổ. Source hiện tại là SPA frontend dùng API cho auth/workspace và nhiều thao tác nghiệp vụ, với Node.js/Express, MySQL và Socket.IO outbox; localStorage giữ tùy chọn giao diện. Một số adapter legacy, event-delivery reliability, E2E và lifecycle Docker chưa nghiệm thu. Trạng thái theo từng phase và bằng chứng trong `IMPLEMENTATION_PLAN.md` và `bug-log.md`.

## Phân hệ

- **Trang chính:** thông tin nội bộ tổ, quân số/nhóm, quick access, văn bản gần đây và công việc cần theo dõi.
- **Quản lý công việc:** task Xử lý văn bản, Quản lý tài nguyên và Task thường; workflow, phân công, lịch, tìm kiếm/lọc; bốn tab aggregate; Kanban ba cột hoặc Table; donut theo phạm vi lọc.
- **Quản lý tài nguyên:** Resource độc lập, có thể liên kết nhiều task; task Quản lý tài nguyên gắn đúng một resource. Form resource hỗ trợ tạo task kèm trong cùng lần lưu. Resource và task dùng chung attachments/custom fields; bảng tổng hợp nhóm theo đơn vị/cơ quan/hệ thống và nhóm appendix theo Công văn đăng ký.
- **Danh mục văn bản:** một catalog duy nhất gồm Công văn, Thông tư, Nghị định, Quyết định, Luật, Nghị quyết, Báo cáo, Văn bản cấp tài nguyên, Các loại văn bản khác. Task xử lý văn bản liên kết văn bản chính bằng ID; Resource liên kết riêng Công văn đăng ký và Văn bản cấp tài nguyên bằng ID.
- **Kiến thức tổ:** bài viết/tài liệu có metadata cấp ban hành, cơ quan, loại văn bản và bộ lọc.
- **Cây sơ đồ tổ:** graph theo nhánh nhóm; kéo thả thành viên cập nhật nhóm hiện tại.
- **Quản lý nhân sự:** Person, liên kết User, tài khoản và duyệt đăng ký.
- **Thống kê:** tổng hợp task theo phạm vi người dùng; Calendar và Activity hiển thị lịch sử task và tài nguyên theo ngày và quyền xem.
- **Đăng nhập/tài khoản:** hiện frontend dùng auth API/JWT và quy trình account lifecycle backend. Mô tả đăng nhập User demo, đăng ký cục bộ và chuyển role trong prototype trước đây chỉ là lịch sử, không phải hành vi hiện hành.
- **Tìm kiếm/thông báo:** tìm kiếm toàn cục hiện chỉ tìm task theo title/mã/mô tả/aliases; các màn hình khác có filter/search riêng. Notification được sinh chủ yếu khi tạo task hoặc thêm assignee, có trạng thái đã đọc/chưa đọc và mở task liên quan.
- **Chủ đề cá nhân:** đổi LIGHT/DARK, preset/màu chữ, accent, gradient/ảnh nền; tùy chọn lưu cục bộ theo trình duyệt và user demo.
- **Nhập phụ lục task:** DOCX/XLSX có bước trích xuất, preview/chỉnh sửa và xác nhận; kết quả chỉ được ghi khi lưu task. Resource V7 không dùng luồng import cũ làm thao tác nhập resource độc lập.

## Nguyên tắc sản phẩm

1. Quyền truy cập task áp dụng trước tìm kiếm, bộ đếm, biểu đồ, bảng và drawer.
2. Aggregate status: Đã hoàn thành ưu tiên; task chưa hoàn thành quá due time là Chậm muộn; còn lại là Đang xử lý.
3. Tab trạng thái và summary card dùng chung bộ lọc; Kanban luôn giữ ba cột aggregate.
4. Công văn là một loại văn bản trong catalog chung. Loại + số dùng để liên kết bản ghi sẵn hoặc tạo văn bản mới theo luồng đã chốt.
5. Resource và Task được liên kết rõ bằng ID; không suy luận dữ liệu resource như bản chiếu từ task.
6. Một Công văn mới trong catalog tạo nhóm cột appendix mặc định trong bảng tài nguyên ở lần render tiếp theo, nhưng không tự tạo resource hay gán Công văn vào resource. “Văn bản cấp tài nguyên” không tạo nhóm appendix Công văn.
7. Floating Glassmorphism tối giản phải cân bằng độ trong, độ tương phản và phân tầng surface trên LIGHT/DARK.
8. Không mô tả yêu cầu chuẩn như tính năng đã triển khai nếu code chưa thể hiện; liệt kê khoảng lệch tại [SPEC.md](SPEC.md).

## Giới hạn hiện tại

Workspace hiện được tải từ API/MySQL và phân quyền qua backend; theme/palette lưu cục bộ. XLSX/Mammoth/font còn phụ thuộc CDN. Resource export hiện dựng XLSX từ tập filter, nhưng chưa được đối chiếu trực quan để khẳng định giống tuyệt đối workbook tham chiếu.

Database bootstrap không import localStorage cũ và không seed mock domain data; admin là tài khoản khởi tạo duy nhất, các domain rows do người dùng tạo sau. Backend hiện có JWT, transaction và outbox, nhưng reliability/coverage chưa hoàn tất theo checklist phase. Các đoạn mô tả local login/session ở tài liệu prototype được giữ chỉ làm lịch sử.

Tệp đính kèm tối đa 60 MB/tệp. Máy đã chuyển kho lưu nội dung tệp sang MinIO riêng tư và giữ metadata, quyền, liên kết trong ứng dụng.
