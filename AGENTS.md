# Hướng dẫn cho AI/IDE

Đọc [docs/INDEX.md](docs/INDEX.md) trước. Nguồn nghiệp vụ là [SPEC.md](docs/SPEC.md); quyền là [PERMISSIONS.md](docs/PERMISSIONS.md); thiết kế là [FRONTEND_RULES.md](docs/FRONTEND_RULES.md); mục tiêu backend/API là [BACKEND_RULES.md](docs/BACKEND_RULES.md) và [API_CONTRACT.md](docs/API_CONTRACT.md); tiến độ và nghiệm thu theo [IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md). Đọc `TECH_ARCHITECTURE.md` để phân biệt trạng thái thực tế và kiến trúc đích.

Luôn ghi rõ đâu là hành vi code hiện tại, đâu là mục tiêu đã được chốt. Không mô tả tính năng trong plan như đã triển khai. Sau mỗi phase, cập nhật checklist và bằng chứng trong plan. Giữ UI tiếng Việt và phong cách Floating Glassmorphism tối giản.

Đọc [docs/testing-status.md](docs/testing-status.md) trước khi kiểm thử. Tra cứu ca theo mã và trạng thái PASS/FAIL/SKIP, ghi bằng chứng lượt mới và giữ lịch sử khi chạy lại.
Sau mỗi lượt, thực hiện quy trình trong tài liệu đó trước khi dọn file test. Chỉ xóa file khi mọi ca trong file đã PASS, đã ghi bằng chứng và đã kiểm tra các tham chiếu liên quan.

Người dùng đã yêu cầu chuyển sang Node.js/Express + MySQL 8.4 + Socket.IO + Docker/Nginx. Phase tài liệu được thực hiện trước; chỉ bắt đầu code theo phase sau khi plan ghi nhận phase đó đủ điều kiện. Trong lần chuyển frontend, không dùng/import `c12-workspace-v7` hoặc `c12-local-session` làm nguồn nghiệp vụ/phiên; giữ tùy chọn giao diện cục bộ đã chốt và không xóa các key ngoài ứng dụng.

Chỉ chạy test/build thuộc phase đang làm và dùng database/volume test tách biệt. Mọi lần cập nhật, restart hoặc redeploy phải giữ nguyên tài khoản admin, password hash hiện tại và dữ liệu đã lưu ở mọi bảng. Bootstrap chỉ dùng khi khởi tạo database mới. Dùng migration bảo toàn dữ liệu và giữ volume hiện có; không tạo lại admin, đổi mật khẩu, reseed, reset hoặc dọn dữ liệu khi nâng cấp.

## Trạng thái source hiện tại

- C12-App là vai trò development của repository. Các máy đích dùng image từ Docker Hub và bộ `deploy/production/`. Xem [guide.md](guide.md) để phát hành, cài mới và đồng bộ phiên bản. Mật khẩu, token và khóa ký chỉ lấy từ cấu hình bí mật của môi trường. Giữ PVC khi cập nhật.

- Lưu trữ link ghi qua API/MySQL và nhận sự kiện Socket.IO. Khóa cũ `c12-shared-links-v1` chỉ dùng để tra cứu; không tự import hoặc xóa.

- `frontend/index.html` là entry SPA HTML/CSS/JavaScript thuần. Root `index.html` là preview tài liệu.
- Frontend đã tải `frontend/js/core/api-client.js` từ `frontend/index.html`; đăng nhập và tải workspace qua API trong `frontend/js/features/drawers.js`; các luồng ghi gọi API từ adapter `persistWorkspace` và các module task/resource/document. Socket.IO client kết nối qua API client và các view trì hoãn refresh khi có modal/draft đang mở. localStorage còn dùng cho theme, màu chữ và tùy chọn giao diện; không dùng workspace/session cũ làm nguồn nghiệp vụ.
- Backend có MySQL migrations/bootstrap, auth/account lifecycle, REST, XLSX và Socket.IO outbox. Các luồng nghiệp vụ đang dùng trên SPA V7 ghi qua API chuyên biệt. Kết quả OpenAPI, MySQL, Playwright, Docker lifecycle và PowerShell restore được theo dõi trong [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md) và [docs/testing-status.md](docs/testing-status.md).
- Kiến trúc đang dùng được ghi trong [TECH_ARCHITECTURE.md](docs/TECH_ARCHITECTURE.md). Đối chiếu phạm vi nghiệm thu với tài liệu kiểm thử.
- `frontend/js/data/demo-workspace.js` là dữ liệu demo còn trong source; API mode không dùng file này làm nguồn nghiệp vụ hoặc ghi mock business rows vào database.
