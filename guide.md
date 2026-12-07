# Triển khai C12 chính thức trên Windows

## 1. Cài công cụ và khởi động Minikube

Chép nguyên thư mục `deploy/production/` từ repo GitHub vào máy đích. Mở PowerShell tại thư mục đó và chạy:

```powershell
powershell.exe -NoProfile -File .\setup.ps1
```

Nếu có Git Bash, lệnh tương đương là `bash setup.bash`. PowerShell là lựa chọn cho máy trắng. Script dùng WinGet để cài Docker Desktop nếu chưa có. Nếu Docker yêu cầu bật ảo hóa, khởi động lại Windows hoặc hoàn tất thiết lập, mở Docker Desktop và chạy lại script. Không cần cài distro Ubuntu riêng.

Script kiểm Docker Linux AMD64, cài Minikube v1.39.0, thêm thư mục Minikube vào PATH người dùng, xác minh SHA256 và cài kubectl v1.37.0 song song trong `%LOCALAPPDATA%\Programs\Kubernetes\kubectl-1.37.0\kubectl.exe`. Nó khởi tạo profile `minikube` bằng Docker driver, chờ node Ready, rồi pull và nạp MySQL 8.4 và AIStor. [Minikube Docker driver](https://minikube.sigs.k8s.io/docs/drivers/docker/) · [kubectl trên Windows](https://kubernetes.io/docs/tasks/tools/install-kubectl-windows/)

## 2. Điền .env và chuẩn bị hai tệp riêng

- Điền `.env` được chép từ `.env.example`. Dùng một dòng `KEY=value` cho mỗi biến. Dùng mật khẩu ngẫu nhiên riêng cho MySQL root, MySQL ứng dụng, quản trị AIStor và tài khoản ứng dụng AIStor. JWT secret tối thiểu 32 ký tự. Giữ `FILE_STORAGE_PROVIDER=minio` và `MINIO_ENDPOINT=http://minio:9000`. Chọn bucket trước lần cài đầu.
- Đặt giấy phép AIStor hợp lệ tại `secrets/minio.license` và mật khẩu bootstrap tại `secrets/admin_password`. Mật khẩu bootstrap dùng khi database mới. Giữ password hash hiện tại khi chuyển database cũ.
- Giữ `COOKIE_SECURE=true` cho HTTPS chính thức. Chỉ đặt `false` trước khi triển khai bản thử HTTP loopback riêng.
- Đăng nhập bằng Docker Hub token **chỉ đọc** trên chính tài khoản Windows sẽ chạy tác vụ cập nhật.

```powershell
docker login --username dtntq1
```

## 3. Khởi tạo Kubernetes và mở ứng dụng

Từ thư mục `production` trên máy đích, chạy lệnh dưới đây sau khi đăng nhập Docker Hub. Script gọi `release.ps1` để tự kéo tag `frontend-production` và tìm hai image cùng mã phát hành. Để kiểm tra tag riêng trước khi cài, có thể chạy `docker buildx imagetools inspect docker.io/dtntq1/c12-internalapp-release:frontend-production`.

```powershell
powershell.exe -NoProfile -File .\initk8s.ps1
```

Hoặc chạy `bash initk8s.bash`. Script tạo ConfigMap và Secret từ dữ liệu tại máy đích, chờ MySQL và AIStor, tạo bucket với quyền giới hạn, rồi pull và nạp cặp image của bản phát hành. Lệnh chỉ in provider, endpoint và bucket, cùng trạng thái Kubernetes.

Để kiểm tra kết nối tại máy triển khai, giữ cửa sổ PowerShell chạy:

```powershell
$kubectl = Join-Path $env:LOCALAPPDATA 'Programs/Kubernetes/kubectl-1.37.0/kubectl.exe'
& $kubectl --context=minikube -n c12 port-forward service/frontend 8082:80 --address=127.0.0.1
```

Điểm truy cập chính thức cần tên miền hoặc hostname nội bộ, HTTPS và reverse proxy/Nginx hỗ trợ WebSocket cho `/socket.io/` trỏ tới frontend. Nếu dùng port-forward làm upstream, cần vận hành nó như tiến trình được giám sát cùng với Docker Desktop và Minikube. MySQL và AIStor để nội bộ cluster. Minikube là cụm một máy, cần sao lưu MySQL và object MinIO ra ổ/máy khác. [Sao lưu và khôi phục C12](docs/DEPLOYMENT.md#sao-lưu-và-khôi-phục)

## 4. Bật CI/CD

1. Trong GitHub repo, thêm environment `production-publish` với secrets `DOCKERHUB_USERNAME` và `DOCKERHUB_TOKEN`. Token cần quyền push vào repository riêng tư `dtntq1/c12-internalapp-release`.
2. Commit rồi push vào `main`. GitHub Actions build Linux AMD64, kiểm npm audit và Nginx, push hai image theo SHA commit và mã lượt build rồi cập nhật tag `frontend-production`. Đợi lần chạy đầu tiên xanh trước khi khởi tạo ở bước 3.
3. Sau khi khởi tạo lần đầu thành công, bật lịch cập nhật bằng tài khoản Windows đang vận hành Docker.

Nếu Docker báo thiếu `frontend-production`, kiểm tra bước **Publish release pair** trong GitHub Actions. Lỗi `username is empty` nghĩa là workflow chưa nhận `DOCKERHUB_USERNAME`. Điền cả hai secret vào đúng environment và chạy lại workflow. Tag `frontend-v1.0.0` thuộc quy trình Compose cũ và không chứa metadata chỉ tới cặp image production.

```powershell
powershell.exe -NoProfile -File .\enable-updates.ps1
```

Task `C12-Production-Update` kiểm bản mới mỗi 5 phút trong phiên Windows đang đăng nhập. Để chạy ngay hoặc xem kết quả lần chạy:

```powershell
powershell.exe -NoProfile -File .\update.ps1
Get-ScheduledTaskInfo -TaskName C12-Production-Update
```

Để tạm dừng tự cập nhật trong lúc bảo trì, chạy `Disable-ScheduledTask -TaskName C12-Production-Update`. Bật lại bằng `Enable-ScheduledTask -TaskName C12-Production-Update`.

Updater nạp đủ hai image cùng mã phát hành, đợi backend Ready rồi mới cập nhật frontend. Trong lúc rollout, frontend cũ vẫn có thể gọi backend mới. Thay đổi API hoặc schema cần tương thích với bản trước, hoặc phải triển khai trong cửa sổ bảo trì. Khi backend mới chạy migration lỗi, dừng lịch cập nhật, xem rollout và log backend. Chỉ quay lại app image cũ nếu schema còn tương thích với phiên bản đó. PVC và tài khoản admin vẫn đi theo dữ liệu đã lưu. Để cập nhật manifest hoặc MySQL/AIStor, lên lịch bảo trì và sao lưu trước, sau đó áp dụng bộ cấu hình đã kiểm thử riêng.

## 5. Kiểm tra trước khi mở cho người dùng

1. Kiểm bốn workload Ready và hai PVC Bound.
2. Qua HTTPS, đăng nhập, tạo bản ghi thử, xác nhận cập nhật giữa hai phiên và tải lên/tải xuống một tệp. Kiểm object có trong đúng bucket.
3. Thử restart trong cửa sổ bảo trì, xác nhận dữ liệu còn trên PVC và bản ghi/tệp vẫn đọc được.
4. Nếu chuyển database hoặc bucket cũ, lên lịch dừng ghi và khôi phục cặp SQL/object cùng mốc trước khi cho người dùng nhập dữ liệu mới. Tệp filesystem cũ cần chuyển bằng quy trình migration của dự án. Giữ bản nguồn tới khi nghiệm thu.
