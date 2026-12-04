# Kế hoạch đóng gói và chuyển C12 sang máy mới

Trạng thái **Chờ duyệt**. Sau khi người dùng duyệt, thực hiện theo thứ tự và ghi kết quả từng mục. Đích Docker Hub dự kiến là repository riêng tư mới `dtntq1/c12-internalapp-release`. Compose là đường triển khai chính. Kubernetes dùng cho lab riêng.

## Phase 1 — Sao lưu, build sạch và kiểm Compose

- [ ] Kiểm kê volume MySQL, volume uploads và bucket MinIO đang được sử dụng. Ghi phiên bản MySQL nguồn, chế độ lưu tệp và kiến trúc máy đích.
- [ ] Sao lưu SQL kèm migration ledger và bản sao tệp theo cùng thời điểm. Kiểm checksum và diễn tập restore trên volume QA theo [hướng dẫn sao lưu](DEPLOYMENT.md#sao-lưu-và-khôi-phục). Giữ tài khoản, password hash và volume nguồn.
- [ ] Kiểm Docker build context để loại secret, backup và dữ liệu vận hành. Build frontend/Nginx và backend/Socket.IO từ các Dockerfile hiện có.
- [ ] Dùng `deploy/compose.release.yml` với project, cổng và volume QA riêng. Kiểm frontend, health, đăng nhập, API, realtime và tải tệp. Ghi bằng chứng và kiến trúc image.

```powershell
docker build --pull --no-cache -f backend/Dockerfile -t c12-backend:release .
docker build --pull --no-cache -f deploy/frontend.Dockerfile -t c12-frontend:release .
docker compose --env-file <env-qa> -p c12-release-qa -f deploy/compose.release.yml up -d --wait
```

## Phase 2 — Phát hành riêng tư và chuyển máy

- [ ] Tạo repository Private mới và xác minh quyền truy cập. Dùng hai tag cùng phiên bản, kiểm kiến trúc và lưu digest sau khi push.
- [ ] Rà soát `.env.example` và bộ triển khai. Trên máy đích đặt `.env` cạnh `.env.example` tại thư mục gốc, đặt tệp bootstrap tại `secrets/admin_password` và cấu hình bí mật tại máy đích.
- [ ] Cài Docker Desktop và Compose trên máy đích. Pull image bằng tài khoản có quyền đọc. Với chuyển dữ liệu, khởi động riêng MySQL, khôi phục SQL và tệp trước khi chạy backend. Với cài trắng, bootstrap chỉ thực thi trên database mới.
- [ ] Nghiệm thu đăng nhập, API, realtime, tệp và dữ liệu sau restart. Giữ máy nguồn cho tới khi xác nhận bản đích.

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
