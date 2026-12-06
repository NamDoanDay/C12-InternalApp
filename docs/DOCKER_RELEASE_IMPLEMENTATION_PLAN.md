# Kế hoạch đóng gói và chuyển C12 sang máy mới

## Bổ sung ngày 06/12/2026 — Máy chính thức Windows và Minikube

- [x] Dùng bộ manifest riêng tại `deploy/production/k8s/` với MySQL, AIStor, PVC và Job tạo bucket giới hạn quyền. Tái sử dụng tên Service nội bộ của C12.
- [x] Tạo script cài đặt, khởi tạo và cập nhật theo cặp image phát hành. Thêm workflow GitHub Actions và [hướng dẫn Windows](../guide.md).
- [x] Kiểm cú pháp PowerShell, Bash, Nginx và server dry-run trên Minikube v1.37.0. Dọn ba container thử C12 đã dừng và xác nhận PVC MySQL/AIStor đang dùng vẫn Bound.
- [x] Build sạch hai image ứng viên Linux AMD64. Xác minh checksum SHA256 kubectl v1.37.0 và xác nhận MySQL/AIStor đã nạp vào Minikube. Audit runtime đạt ngưỡng high, còn 6 cảnh báo moderate từ chuỗi phụ thuộc ExcelJS. Kiểm tra ghi/đọc XLSX đã đạt.
- [ ] Chạy workflow phát hành bằng GitHub Environment `production-publish`, xác nhận Docker Hub cập nhật tag trỏ tới cặp image và máy đích nhận bản mới.
- [ ] Xác nhận HTTPS/WebSocket, sao lưu ngoài máy và nghiệm thu restart trên máy chính thức trước khi chuyển người dùng.

Trạng thái **Phase 2 đã phát hành v1.0.0, đang chờ nghiệm thu máy đích**. Thực hiện theo thứ tự và ghi kết quả từng mục. Repository Docker Hub riêng tư là `dtntq1/c12-internalapp-release`. Compose là đường triển khai chính. Kubernetes dùng cho lab riêng.

## Phase 1 — Sao lưu, build sạch và kiểm Compose

- [x] Kiểm kê volume MySQL, volume uploads và bucket MinIO đang được sử dụng. Ghi phiên bản MySQL nguồn, chế độ lưu tệp và kiến trúc bản build. Kiến trúc máy đích xác nhận trước khi push ở Phase 2.
- [x] Sao lưu SQL kèm migration ledger và bản sao tệp theo cùng thời điểm. Kiểm checksum và diễn tập restore trên volume QA theo [hướng dẫn sao lưu](DEPLOYMENT.md#sao-lưu-và-khôi-phục). Giữ tài khoản, password hash và volume nguồn.
- [x] Kiểm Docker build context để loại secret, backup và dữ liệu vận hành. Build frontend/Nginx và backend/Socket.IO từ các Dockerfile hiện có.
- [x] Dùng `deploy/compose.release.yml` với project, cổng và volume QA riêng. Kiểm frontend, health, đăng nhập, API, realtime và tải tệp. Ghi bằng chứng và kiến trúc image.

```powershell
docker build --pull --no-cache -f backend/Dockerfile -t c12-backend:release .
docker build --pull --no-cache -f deploy/frontend.Dockerfile -t c12-frontend:release .
docker compose --env-file <env-qa> -p c12-release-qa -f deploy/compose.release.yml up -d --wait
```

Kết quả 04/12/2026. MySQL nguồn 8.4.13. Bộ backup nội bộ tại `backups/phase1-20261204-091206/` gồm dump SQL, archive hai volume, bản sao bucket và SHA-256. Clone chỉ đọc volume nguồn khi tạo archive. Restore QA xác nhận 13 migration, SHA-256 của bốn object khớp với SQL và giải nén/đối chiếu archive uploads. Chưa nạp object vào bucket MinIO trên máy đích. Bản sao lưu nằm trong đường dẫn đã bỏ qua bởi Git và Docker build context.

Compose QA `c12-release-qa-9e52385976` PASS frontend/Nginx, JWT, API, WebSocket Socket.IO giữa hai phiên và vòng tải lên/tải xuống tệp. Hai image `c12-backend:release` và `c12-frontend:release` là Linux AMD64. Volume nguồn vẫn còn và stack QA đã dọn. Bản build đầu báo 5 mục audit, gồm 1 critical. Đã vá, build lại backend và xác minh npm audit hiện báo 0 cho cả cây backend đầy đủ lẫn bộ runtime. Hồi quy Docker và multipart AIStor QA đã qua. Xem [kết quả kiểm thử](testing-status.md).

## Phase 2 — Phát hành riêng tư và chuyển máy

- [x] Chạy lại npm audit runtime (0 lỗ hổng). Tạo repository Private mới, push và pull hai tag v1.0.0. Image phát hành dùng Linux AMD64.
- [x] Cập nhật `.env.example` và rà soát bộ triển khai. Hướng dẫn đặt `.env` cạnh `.env.example` tại thư mục gốc, tạo tệp bootstrap tại `secrets/admin_password` và thiết lập bí mật trên máy đích.
- [ ] Xác nhận máy đích dùng Docker Engine Linux AMD64. Nếu là ARM64, cần phát hành image tương ứng trước khi chạy trên máy đó.
- [ ] Cài Docker Desktop và Compose trên máy đích. Pull image bằng tài khoản có quyền đọc. Với chuyển dữ liệu, khởi động riêng MySQL, khôi phục SQL và tệp trước khi chạy backend. Với cài trắng, bootstrap chỉ thực thi trên database mới.
- [x] Nghiệm thu bản kéo từ Hub trên Compose QA riêng `c12-release-phase2-qa`. Frontend/Nginx, MySQL, API, đăng nhập/đổi mật khẩu bootstrap, nhận sự kiện Socket.IO giữa hai phiên và tải lên/tải xuống đều PASS. Sau restart, mật khẩu đã đổi vẫn dùng được, văn bản còn trong MySQL và tệp tải xuống khớp nội dung. Stack và volume QA đã được dọn.
- [ ] Nghiệm thu đăng nhập, API, realtime, tệp và dữ liệu sau restart. Giữ máy nguồn cho tới khi xác nhận bản đích.

| Tag trong repository riêng tư | Digest do Docker Hub trả về |
|---|---|
| `backend-v1.0.0` | `sha256:18ac6c6ba20e41863482c375d348c7749158dc89b58666c604b91b4066724326` |
| `frontend-v1.0.0` | `sha256:621f1bcd087ebf0708602f18ebd156c0c489f4b9ced4ea63e943234e305d2b1c` |

```powershell
docker login
docker tag c12-backend:release dtntq1/c12-internalapp-release:backend-v1.0.0
docker tag c12-frontend:release dtntq1/c12-internalapp-release:frontend-v1.0.0
docker push dtntq1/c12-internalapp-release:backend-v1.0.0
docker push dtntq1/c12-internalapp-release:frontend-v1.0.0
docker compose --env-file .env -f deploy/compose.release.yml pull
docker compose --env-file .env -f deploy/compose.release.yml up -d --wait
```

## Phase 3 — Tài liệu thực hành Docker và Kubernetes

- [ ] Rà soát tài liệu hiện có từ góc nhìn người mới. Giải thích Pod, Deployment, Service, ConfigMap, Secret, PVC và Ingress qua kiến trúc C12.
- [ ] Bổ sung bài tập từ build/pull image đến đọc log, kiểm sự kiện và cập nhật phiên bản. Làm rõ cách dùng registry riêng tư và cách giữ dữ liệu.
- [ ] Cập nhật [tài liệu chuyển máy và Kubernetes](DOCKER_HUB_AND_KUBERNETES.md) bằng lệnh đã kiểm chứng và các lỗi thường gặp.

## Phase 4 — Nghiệm thu manifest Kubernetes trên lab

- [ ] Rà soát `k8s/` và chọn kind hoặc Docker Desktop Kubernetes. Dùng namespace riêng, PVC riêng, Secret tạo tại chỗ và image cùng phiên bản đã nghiệm thu.
- [ ] Kiểm render manifest, deploy, readiness, lưu dữ liệu qua recreate Pod và truy cập API/Socket.IO qua Nginx. Dùng port-forward. Kiểm Ingress riêng nếu lab có controller và DNS/TLS phù hợp.
- [ ] Ghi PASS/FAIL/SKIP, lệnh và mã lượt. Bàn giao image/tag/digest, tài liệu chuyển máy, manifest và các điểm còn mở.

```powershell
kubectl kustomize k8s
kubectl apply -k k8s
kubectl -n c12-lab get pods,pvc,svc
kubectl -n c12-lab port-forward service/frontend 8081:80
```
