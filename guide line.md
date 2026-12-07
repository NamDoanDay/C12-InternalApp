# C12-App — Phát triển, phát hành và cài đặt

`C12-App` là vai trò development của source trong repository này. `c14` và các máy khác là máy đích chạy image từ Docker Hub bằng Minikube. Docker Compose dùng cho development, kiểm thử và tra cứu các bản cài cũ. Máy đích mới dùng bộ `deploy/production/`.

## 1. Phát hành từ source

Thêm `DOCKERHUB_USERNAME` và token có quyền ghi `DOCKERHUB_TOKEN` vào GitHub Environment `production-publish`. Commit thay đổi rồi chạy `git push origin main`.

Workflow gọi `deploy/production/publish.bash`. Mỗi commit có cặp tag `backend-<sha>-0-1` và `frontend-<sha>-0-1`. Script kiểm tra Docker Hub trước mỗi lần build và bỏ qua image đã có. Nếu chỉ một image đã được publish ở lượt trước, script tiếp tục phần còn thiếu. Tag điều hướng `frontend-production` chỉ đổi sau khi cả hai image sẵn có và commit vẫn là đầu nhánh `main`. Có thể chạy cùng script bằng Git Bash với hai biến môi trường nạp từ kho bí mật.

## 2. Cài trên máy Windows mới

1. Chép `deploy/production/` sang thư mục đích. Chạy `powershell.exe -NoProfile -File .\setup.ps1` để chuẩn bị Docker Desktop, Minikube, kubectl và tạo `.env`. Mở Docker Desktop, hoàn tất yêu cầu khởi động lại Windows nếu có, rồi chạy lại.
2. Điền `.env` từ thông tin bí mật riêng của máy đích. Đặt `secrets/admin_password` và `secrets/minio.license`. Đăng nhập Docker Hub với quyền đọc repo riêng tư. Với bản chính thức giữ `COOKIE_SECURE=true` và thiết lập HTTPS.
3. Chạy `powershell.exe -NoProfile -File .\initk8s.ps1`. Trên máy đã sẵn sàng, có thể chạy `install.ps1` hoặc `bash install.bash` để gộp bước kiểm tra công cụ và khởi tạo. Các script đọc cấu hình của máy đích và giữ dữ liệu qua các lần chạy lại.

Xem cách cấu hình biến, truy cập qua port-forward/HTTPS, quản lý license và sao lưu trong [hướng dẫn Windows](guide.md).

## 3. Đồng bộ bản mới

Chạy `powershell.exe -NoProfile -File .\update.ps1` hoặc bật lịch bằng `enable-updates.ps1`. Updater chỉ đổi hai Deployment ứng dụng và đợi rollout. Các thay đổi API/schema phải tương thích với bản trước để người dùng tiếp tục làm việc trong lúc rollout. Hai PVC MySQL và MinIO được giữ lại.
