# Bối cảnh dự án và thuật ngữ

Cập nhật 28/11/2026. Đây là workspace quản trị nội bộ C12/P4-T1. Source hiện tại gồm SPA frontend đã kết nối API cho đăng nhập, tải workspace và nhiều mutation nghiệp vụ, Node.js/Express, MySQL 8.4 và Socket.IO; cấu hình Docker/Nginx cũng có trong repo. Một số luồng legacy vẫn đi qua adapter tuần tự, nên chưa coi chuyển đổi/API/realtime là hoàn tất. Theo dõi bằng chứng và khoảng thiếu tại [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) và [bug-log.md](bug-log.md); tài liệu kiến trúc đích không thay bằng chứng nghiệm thu.

## Thuật ngữ

| Thuật ngữ | Nghĩa trong dự án |
|---|---|
| User / Person | Tài khoản đăng nhập / hồ sơ nhân sự; có thể liên kết nhưng là hai thực thể |
| Group | Nhóm chuyên môn, ví dụ HT, HTM, DN, MC, HPCAI, QLVB |
| Nhóm quản lý task | Nhóm phân loại/quản lý task và mã; tách khỏi nhóm dùng để lọc assignee |
| Assignee | Thành viên được giao task cụ thể; nhóm không nhận task tự động |
| Workflow status | Giá trị trạng thái do người dùng chọn/cập nhật |
| Aggregate status | Đang xử lý/Đã hoàn thành/Chậm muộn, tính theo workflow + due time |
| Văn bản | Danh mục đơn nhất có loại; Công văn là một loại văn bản |
| Công văn đăng ký / Văn bản cấp tài nguyên | Hai liên kết Resource riêng: Công văn có phụ lục nhóm cột; Văn bản cấp tài nguyên là loại catalog riêng, không tạo nhóm appendix |
| Resource | Bản ghi tài nguyên độc lập trong phân hệ Quản lý tài nguyên hiện tại |
| Surface | Khối UI gom nhóm thành phần cùng chức năng |
| Revision | Bản chụp thay đổi/lịch sử của bản ghi theo mô hình tương ứng |

## Quy tắc đọc mâu thuẫn

`SPEC.md` là chuẩn nghiệp vụ đã xác nhận; code là bằng chứng hiện trạng. Khi lệch nhau, tài liệu nêu cả yêu cầu lẫn trạng thái thực tế. Tài liệu đề xuất không tự trở thành quyết định. Các quyết định cũ bị thay thế được ghi chú ở SPEC, không dùng làm yêu cầu hiện hành.

Các quyết định quan trọng nhất: ba loại task (xử lý văn bản, quản lý tài nguyên, task thường); danh mục văn bản thống nhất; Resource có collection riêng nhưng có thể liên kết với task; graph có nhánh nhóm; phân quyền admin/user; Floating Glassmorphism tối giản. Chi tiết ở [SPEC.md](SPEC.md).

## Giới hạn triển khai hiện tại

- `frontend/index.html` nạp API client; auth và workspace load qua API. Các luồng mutation đã chuyển đổi gọi API trực tiếp hoặc dùng adapter legacy trong `frontend/js/core/api-client.js`.
- `localStorage` hiện giữ tùy chọn giao diện như theme/palette; không dùng workspace/session demo làm nguồn nghiệp vụ hiện hành. `frontend/js/data/demo-workspace.js` và các migration/seed local là hành vi legacy của prototype.
- Backend có auth/JWT, CRUD nghiệp vụ một phần, MySQL, lịch sử, file, XLSX và outbox Socket.IO với lease/retry/DLQ/admin diagnostics. OpenAPI có DTO/query/policy/error metadata; test structural chưa so từng field với serializer/query runtime. Adapter atomicity, một số kiểm thử audience/draft realtime và E2E còn thiếu; xem checklist phase để biết ranh giới đã nghiệm thu.
- Chưa có nghiệm thu tự động đầy đủ cho E2E, LIGHT/DARK responsive, lỗi mạng/DB, session expiry và vòng đời Compose/persistence. Xem phase checklist và bug log.
- Tìm kiếm header hiện chỉ truy vấn task; các entity như resource/catalog/person/knowledge được tìm qua từng view. Activity và lịch ở Thống kê là fixture tháng 11/2026.
- Các dữ liệu seed/demo và fixture phải được phân biệt với dữ liệu live.
- Không giả định các thư viện CDN luôn sẵn có; luồng phụ thuộc thư viện cần báo lỗi có thể xử lý được.

## Kiến trúc đích đã xác nhận

- Node LTS/Express + MySQL 8.4/mysql2 + Socket.IO, Docker Compose/Nginx; hợp đồng tại [API_CONTRACT.md](API_CONTRACT.md), rule tại [BACKEND_RULES.md](BACKEND_RULES.md).
- Khởi tạo DB chỉ có admin; không có mock domain data; dữ liệu localStorage không import. `.env` chứa runtime secrets, mật khẩu bootstrap đi qua Docker secret file và được hash; admin buộc đổi password lần đầu.
- Migration/versioning mục tiêu bảo toàn dữ liệu sau cài đặt; thao tác dọn một lần chỉ nhắm schema `c12_internalapp` theo quyết định không backup, không chạy cùng startup thường.
- Archive thay hard delete, giữ nguyên mọi relationship, revision và history; account inactive không đăng nhập/nhận việc mới.
- Plan có checklist nghiệm thu theo phase; không dùng tài liệu đích để tuyên bố chức năng đã xong.

## Tham chiếu

Ảnh/mockup dùng để định hướng bố cục, không là nguồn dữ liệu nghiệp vụ. Workbook trong `reference/` dùng cho cấu trúc cột tài nguyên; nếu dữ liệu mẫu bất nhất, không suy đoán dữ liệu thật.
