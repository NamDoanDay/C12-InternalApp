# Kiến trúc kỹ thuật

Cập nhật 29/11/2026. SPA vanilla đọc và ghi dữ liệu nghiệp vụ chính qua API. Phase 3–4 đã nghiệm thu. Phase 7 đã qua kiểm chứng triển khai trên QA biệt lập. Theo dõi các mục còn mở của frontend và E2E tại [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). Nghiệp vụ chuẩn tại [SPEC.md](SPEC.md), quyền tại [PERMISSIONS.md](PERMISSIONS.md), API và event tại [API_CONTRACT.md](API_CONTRACT.md).

## Cấu trúc runtime

- `frontend/index.html` là SPA entry; Nginx phục vụ nguyên cây `frontend/` để giữ đường dẫn tương đối. `frontend/js/core/api-client.js` là client same-origin cho `/api/v1`, JWT access trong memory, refresh cookie/CSRF, upload/download, xuất XLSX và Socket.IO.
- `frontend/js/core/foundation.js` khởi tạo state rỗng. Workspace và phiên nghiệp vụ lấy từ API. LocalStorage lưu tùy chọn giao diện như theme/palette. Các helper của prototype còn trong source để tương thích.
- `backend/src/` là Node.js/Express modular monolith. Modules hiện có: auth, users/registrations, organization, documents, tasks, resources, knowledge, files và notifications. API prefix `/api/v1`; health endpoints, Swagger `/api/docs`, OpenAPI `/api/openapi.json`.
- `database/migrations/` là migration có ledger; `database/seeds/` chỉ tạo admin bootstrap một lần, không seed dữ liệu nghiệp vụ mẫu. Các lần khởi động sau không xóa dữ liệu.
- `deploy/docker-compose.yml` chạy MySQL, backend, Nginx frontend. Nginx proxy `/api/` và `/socket.io/`; MySQL và tệp filesystem cũ có named volumes. MinIO chạy ngoài Compose trên máy đã cutover. `.env` và secret bootstrap không được commit.
- Root `index.html` là preview tài liệu, không phải app entry.

## State, auth và API sync

**Lưu trữ link** dùng REST/MySQL và Socket.IO outbox. Khóa localStorage cũ `c12-shared-links-v1` được giữ để tra cứu. Workspace nhận danh sách link khi tải hoặc refresh từ sự kiện.

- Cơ sở dữ liệu là nguồn dữ liệu nghiệp vụ; frontend không nhập dữ liệu localStorage cũ. `loadWorkspace()` lấy dữ liệu qua API sau đăng nhập. Ghi trực tiếp dùng endpoint domain; các màn legacy gọi save adapter so sánh state và gửi CRUD/archive qua API. Adapter hiện chưa thay thế được endpoint chuyên biệt cho mọi quan hệ và tệp.
- Access JWT chỉ giữ trong memory; refresh cookie HttpOnly có CSRF token. Không đưa token hay dữ liệu nghiệp vụ vào localStorage. Theme settings vẫn cục bộ.
- Lỗi API hiển thị scope, mã lỗi, message và request ID; lỗi runtime phía client được phân loại Frontend. Không hiển thị stack trace cho người dùng.
- Socket.IO xác thực bằng JWT; server gán user room. Backend ghi outbox cùng transaction và relay sau commit. Frontend tải lại workspace khi nhận event; nếu modal đang mở thì trì hoãn refresh đến khi đóng để tránh ghi đè form.
- Các luồng đã nối gồm auth, task, resource, document, people/group, knowledge, archive, bình luận, thông báo, XLSX và lịch sử. Backend ghi Resource cùng văn bản tạo nhanh và task tùy chọn trong một transaction. Phase 5 đã kiểm chứng xung đột phiên bản và realtime khi editor đang mở. Xem [testing-status.md](testing-status.md) cho các ca theo từng phạm vi.

## MySQL và bảo toàn dữ liệu

- MySQL 8.4 lưu thực thể quan hệ; dữ liệu bảng động/field linh hoạt được validate rồi lưu JSON có version.
- Mọi input SQL dùng tham số. Ghi nhiều bước dùng transaction; history/audit và outbox được ghi cùng transaction; Socket.IO chỉ phát sau commit.
- Archive là cách xóa mặc định; foreign keys dùng RESTRICT và liên kết/history được giữ. Không chạy reset/truncate khi ứng dụng khởi động.
- Database mới chỉ có một tài khoản admin bootstrap đã hash và bắt đổi mật khẩu; các bảng nghiệp vụ rỗng. Không dùng mock data và không nhập workspace localStorage cũ.
- File bytes nằm ở filesystem hoặc MinIO theo `stored_files.storage_provider`. MySQL giữ metadata và liên kết. Backend mặc định ghi filesystem khi thiếu cấu hình provider. Máy đã cutover Phase 3 đặt `FILE_STORAGE_PROVIDER=minio` trong .env. Upload được lưu tạm trên đĩa để đếm byte và tính SHA-256 trước khi ghi kho. Download được stream qua API đã kiểm quyền.

## Khởi chạy và kiểm chứng

Từ root repo, tạo `.env` từ `.env.example`, chuẩn bị `secrets/admin_password`, rồi dùng Docker Compose theo [DEPLOYMENT.md](DEPLOYMENT.md). Không dùng `python -m http.server` làm cách chạy full-stack vì static server không cấp API/Socket.IO.

MySQL QA gần nhất đạt 25/25, gồm transaction tạo task khi sửa resource, phụ lục riêng, XLSX theo nhóm Công văn, phân quyền, liên kết tệp và outbox. Lifecycle QA xác nhận nâng cấp 001–005 lên 006 trên cùng volume, restart MySQL, recreate ứng dụng và Socket.IO qua Nginx. PowerShell QA xác nhận khôi phục SQL, tệp và rollback sau lỗi hậu kiểm mô phỏng. Phạm vi E2E và giới hạn của rollback/TLS được ghi theo từng lượt chạy tại [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

## Quy tắc mở rộng

Thêm module backend trong `backend/src/modules/<domain>/`, dùng schema validation, service/route theo convention, quyền trong API, prepared statements và transaction cho writes. Ghi revision + outbox trước commit; relay event chỉ sau commit. Thêm migration append-only trong `database/migrations/`; không chỉnh migration đã chạy và không seed business mock. Frontend gọi API qua `C12Api`, giữ token trong memory, hiển thị lỗi có scope/request ID và không ghi business state vào localStorage. Cập nhật API contract, SPEC/permissions nếu nghiệp vụ thay đổi và plan bằng bằng chứng kiểm chứng.

## Lưu trữ tệp trên máy đã cutover

Adapter `backend/src/modules/files/storage.js` dùng SDK MinIO. Migration 012 thêm `stored_files.storage_provider`. `FILE_STORAGE_DIR` phục vụ bản ghi filesystem và nguồn di chuyển. AIStor chạy trong Ubuntu WSL2, dữ liệu ext4 trên ổ D. Xem [hướng dẫn triển khai](DEPLOYMENT.md#lưu-trữ-và-chuyển-dữ-liệu-sang-minio).


## Calendar và Activity

Frontend Thống kê gọi API Activity theo ngày Việt Nam. Drawer dùng cùng API để tìm và phân trang, rồi mở chi tiết đối tượng đang hoạt động hoặc snapshot nhận diện đã xóa. Module `backend/src/modules/activity/` đọc `entity_revisions`. Migration 011 bổ sung tên người thực hiện, phạm vi người xem lúc xóa và chỉ mục thời gian/ID. Socket.IO outbox báo thay đổi sau commit để frontend truy vấn lại theo quyền. Xem [API contract](API_CONTRACT.md#calendar-và-activity).

### Kiến trúc tài nguyên nguồn dự kiến

Cấu hình nguồn dùng chung lưu ở MySQL. API tổng hợp theo loại và phạm vi lọc, tái sử dụng định danh hàng cấp phát. Schema mới được cố định vào thời điểm tạo công văn. Xem [hướng dẫn triển khai](DEPLOYMENT.md#triển-khai-tài-nguyên-nguồn).

### Tài nguyên nguồn Phase 2

Migration `013_resource_source_configuration.sql` bổ sung cấu hình dùng chung có version và người cập nhật. Hạn mức theo khóa loại trong JSON do API kiểm tra. Chỉ khởi tạo dòng kỹ thuật version 0. REST đặt trong module resources. Tạo công văn từ danh mục hay task đọc cấu hình trong transaction tạo văn bản và chốt schema cột riêng cho công văn mới. Lịch sử dùng entity_revisions và realtime dùng outbox hiện hữu. Phase 3 nối frontend với API cấu hình/báo cáo và `resource.source.updated`. Báo cáo cập nhật vùng biểu đồ và drawer chỉ đọc. Workspace xử lý sự kiện nghiệp vụ theo cơ chế trì hoãn render khi drawer đang mở. `frontend/js/core/resource-header.js` cung cấp mô hình header chung cho bảng và workbook phía backend.
