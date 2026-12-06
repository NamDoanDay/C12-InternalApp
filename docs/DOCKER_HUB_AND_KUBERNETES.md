# Chuyển C12 sang máy mới và thực hành Kubernetes

Compose là đường chạy chính cho một máy. Kubernetes là bài lab riêng. Image chỉ chứa mã chạy, Nginx và migrations. Dữ liệu MySQL, file đính kèm, cấu hình và secret theo máy.

## 1. Kiểm kê, sao lưu và build

Chạy PowerShell tại thư mục gốc có `backend/`, `frontend/` và `deploy/`.

```powershell
docker ps -a
docker image ls
docker volume ls
docker inspect TEN_CONTAINER --format '{{json .Mounts}}'
```

Dừng ghi trong thời gian chốt bản sao. Làm theo [backup và restore](DEPLOYMENT.md#sao-lưu-và-khôi-phục) để xuất SQL gồm ledger migration, tar volume upload và kiểm SHA-256. Với MinIO, sao lưu bucket theo cùng thời điểm với SQL, gồm nội dung object và các khóa đang được metadata tham chiếu. Diễn tập khôi phục bản sao trên môi trường riêng trước khi chuyển máy.

Gỡ bằng tên hoặc ID cụ thể sau khi đối chiếu container đã dừng, thuộc dự án và không còn cần. Dùng `docker rm TEN_CONTAINER` và `docker image rm IMAGE:TAG`. Giữ tag rollback còn dùng và mọi volume dữ liệu. Các lệnh `docker system prune --volumes`, `docker volume prune` và `docker compose down -v` có thể xóa volume khi bị dùng nhầm trên môi trường thật.

```powershell
docker build --pull --no-cache -f backend/Dockerfile -t c12-backend:release .
docker build --pull --no-cache -f deploy/frontend.Dockerfile -t c12-frontend:release .
```

Backend gồm Express, Socket.IO, runtime và migrations. Frontend nhúng HTML/CSS/JS và Nginx reverse proxy. Image dùng kiến trúc máy build. Với máy đích ARM64, build/push bản đa kiến trúc bằng Docker Buildx hoặc build riêng đúng kiến trúc trước. Chạy Compose release trên project và volume QA khác trước khi phát hành. Kiểm ứng dụng, đăng nhập, tài nguyên, tải tệp và realtime.

## 2. Docker Hub và máy Windows mới

Tạo repository **Private** cho ứng dụng nội bộ. Ví dụ dùng cùng repository với hai tag theo phiên bản. Dùng tài khoản có quyền ghi và nhập Docker Hub access token qua prompt đăng nhập. [Hướng dẫn Docker Hub](https://docs.docker.com/docker-hub/repos/manage/hub-images/push/)

```powershell
$repository = 'dtntq1/c12-internalapp-release'
$version = 'v1.0.0'
docker login
docker tag c12-backend:release "${repository}:backend-${version}"
docker tag c12-frontend:release "${repository}:frontend-${version}"
docker push "${repository}:backend-${version}"
docker push "${repository}:frontend-${version}"
```

Giữ cặp tag đã xác nhận hoặc ghi digest `sha256:…` để máy đích lấy đúng bản. Cài Docker Desktop theo yêu cầu Windows, bật WSL 2 và chạy chế độ Linux containers. Mở Docker Desktop, chờ Engine chạy. Máy chạy Compose chỉ cần Docker Desktop, Compose và PowerShell. [Cài Docker Desktop trên Windows](https://docs.docker.com/desktop/setup/install/windows-install/)

```powershell
docker version
docker compose version
docker info --format '{{.OSType}}/{{.Architecture}}'
```

Chép `.env.example` và `deploy/compose.release.yml` để có cây sau. Bản v1.0.0 dùng Linux AMD64 (`x86_64` trong Docker Engine). Với bản chuyển dữ liệu, chuyển riêng bản backup và secret qua kênh bảo mật.

```text
C:\C12-InternalApp\
  .env.example
  .env
  deploy\compose.release.yml
  secrets\admin_password
```

```powershell
cd C:\C12-InternalApp
Copy-Item .env.example .env
notepad .env
New-Item -ItemType Directory -Force secrets | Out-Null
notepad secrets/admin_password
```

Trong `.env`, đặt `C12_BACKEND_IMAGE` và `C12_FRONTEND_IMAGE` theo đúng tag đã push. Chọn hai mật khẩu MySQL riêng. `MYSQL_ROOT_PASSWORD` dành cho quản trị/khôi phục, `MYSQL_PASSWORD` dành cho ứng dụng. Hai mật khẩu này được MySQL dùng để khởi tạo volume mới. Với volume hiện có, dùng thông tin của volume hoặc thay mật khẩu có chủ đích trong MySQL. Tạo JWT secret dài ngẫu nhiên, ví dụ bằng PowerShell 7:

```powershell
[Convert]::ToBase64String([System.Security.Cryptography.RandomNumberGenerator]::GetBytes(48))
```

Dán vào `JWT_SECRET`. Đặt `WEB_PORT=8080`, `WEB_BIND_HOST=127.0.0.1` và `COOKIE_SECURE=false` cho HTTP trên máy cá nhân. Docker Compose tự tạo mạng nội bộ và dùng hostname `mysql` và `backend`. Cổng MySQL chỉ dùng trong mạng Compose. Chọn `FILE_STORAGE_PROVIDER=filesystem` cho bản cài trắng hoặc cấu hình endpoint, bucket và khóa MinIO của máy đích khi cần dùng tệp MinIO. Endpoint phải truy cập được từ container. Tại Windows với MinIO trên host, dùng hostname host phù hợp, ví dụ `host.docker.internal` khi listener và firewall cho phép. Không để endpoint chỉ nghe loopback bên trong container.

Tệp `secrets/admin_password` chứa một dòng mật khẩu bootstrap do bạn chọn. Ở database mới, tài khoản `admin` dùng mật khẩu đó và đổi ở lần đầu. Với database đã restore kèm ledger, tiếp tục dùng tài khoản và mật khẩu đã lưu. Giữ `.env` và tệp secret ngoài Git và Docker Hub.

```powershell
docker login --username dtntq1
docker compose --env-file .env -f deploy/compose.release.yml pull
docker compose --env-file .env -f deploy/compose.release.yml up -d --wait
docker compose --env-file .env -f deploy/compose.release.yml ps
docker compose --env-file .env -f deploy/compose.release.yml logs --tail 80 backend
```

Mở `http://localhost:8080`. Với bản chuyển dữ liệu, ở bước trên chỉ chạy `up -d --wait mysql` trước. Import SQL đầy đủ vào database đích và khôi phục dữ liệu đính kèm trước khi chạy toàn bộ stack để backend đọc ledger đã chuyển. Dùng cùng thủ tục trong DEPLOYMENT, thay `-f deploy/docker-compose.yml` bằng `-f deploy/compose.release.yml` và lấy volume từ container/service đích. Đối chiếu một bản ghi cũ, đăng nhập admin cũ, tải một file từ mỗi provider đang dùng rồi mới chuyển người dùng sang máy mới. Khi dùng MinIO, khôi phục đúng object key và kiểm quyền truy cập bucket. Nếu thay `JWT_SECRET`, người dùng đăng nhập lại.

Có thể chuyển offline bằng `docker save -o c12-images.tar c12-backend:release c12-frontend:release mysql:8.4` sau khi pull MySQL, rồi `docker load -i c12-images.tar` và đặt hai biến image theo tag cục bộ. Tệp tar image và bộ backup dữ liệu là hai thứ cần chuyển riêng.

## 3. Docker Compose tương ứng gì trong Kubernetes

| Kubernetes | Vai trò trong C12 |
|---|---|
| Pod | Đơn vị chạy container. Một Pod chạy MySQL, backend hoặc Nginx. |
| Deployment | Duy trì Pod theo phiên bản image. MySQL và backend của lab dùng một replica và Recreate. |
| Service | Tên mạng ổn định để Nginx gọi `backend:3000` và API gọi `mysql:3306`. |
| ConfigMap và Secret | Cấu hình thường và dữ liệu nhạy cảm. Tạo Secret từ file tại máy đích. Giới hạn quyền đọc Secret bằng RBAC. |
| PVC | Yêu cầu lưu trữ cho MySQL và uploads. Cần StorageClass cấp volume. |
| Ingress | Định tuyến HTTP từ ngoài cluster tới Service frontend khi có Ingress controller, DNS và TLS. Lab dùng port-forward. |

Compose tạo container trực tiếp trên một Docker Engine. Kubernetes nhận manifest bằng `kubectl`, rồi runtime của từng node pull image từ Docker Hub. Cluster kind có kho image riêng và cần `kind load` nếu dùng image cục bộ. [Kubernetes Objects](https://kubernetes.io/docs/concepts/overview/working-with-objects/) · [kind Quick Start](https://kind.sigs.k8s.io/docs/user/quick-start/)

## 4. Chạy lab Kubernetes

Dùng **một** lựa chọn. Bật Kubernetes trong Docker Desktop hoặc cài `kind` và `kubectl` theo hướng dẫn kind rồi chạy các lệnh dưới đây. Manifest dùng PVC động, vì vậy xác nhận có StorageClass mặc định.

```powershell
kind create cluster --name c12-lab
kubectl config current-context
kubectl get nodes
kubectl get storageclass
kind load docker-image c12-backend:release c12-frontend:release --name c12-lab
kubectl create namespace c12-lab
Copy-Item k8s/secrets.env.example k8s/.env.k8s
notepad k8s/.env.k8s
kubectl -n c12-lab create secret generic c12-secrets --from-env-file=k8s/.env.k8s
kubectl -n c12-lab create secret generic c12-admin-bootstrap --from-file=admin_password=secrets/admin_password
kubectl kustomize k8s
kubectl apply -k k8s
kubectl -n c12-lab rollout status deployment/backend --timeout=240s
kubectl -n c12-lab rollout status deployment/frontend --timeout=240s
kubectl -n c12-lab port-forward service/frontend 8081:80
```

Với Docker Desktop Kubernetes, dùng context Docker Desktop và pull image từ Hub theo cách bên dưới. Với k3s hoặc minikube, kiểm StorageClass và cách nạp image riêng của cluster. Đặt secret lab mới, khác môi trường thật. Mở `http://localhost:8081`. Nginx tiếp tục proxy API và Socket.IO. Xem lỗi bằng `kubectl -n c12-lab get pods,pvc,svc`, `kubectl -n c12-lab describe pod TEN_POD` và `kubectl -n c12-lab logs deploy/backend`. `Pending` ở PVC thường cần kiểm StorageClass, còn `ImagePullBackOff` cần kiểm tag và quyền pull.

Để pull từ Hub, tạo Secret `docker-registry` bằng tài khoản/token có quyền chỉ đọc và gắn `imagePullSecrets` vào service account `default` của namespace **trước khi tạo Pod**. Thực hiện trên terminal riêng vì token dùng làm đối số có thể xuất hiện trong lịch sử hoặc danh sách tiến trình. Có thể dùng Docker config file riêng đã login và chứa auth thực tế, rồi import file bằng `kubectl create secret generic --type=kubernetes.io/dockerconfigjson`. Docker Desktop có thể lưu token trong credential helper, khi đó file mặc định chỉ chứa tham chiếu và không phù hợp.

```powershell
kubectl -n c12-lab create secret generic c12-hub --type=kubernetes.io/dockerconfigjson --from-file=.dockerconfigjson=secrets/docker-pull.json
kubectl -n c12-lab patch serviceaccount default --type merge --patch-file pull-secret-patch.json
kubectl apply -k k8s
kubectl -n c12-lab set image deployment/backend backend=docker.io/your-dockerhub-namespace/internalapp:backend-v1.0.0
kubectl -n c12-lab set image deployment/frontend frontend=docker.io/your-dockerhub-namespace/internalapp:frontend-v1.0.0
```

`secrets/docker-pull.json` là Docker config riêng chứa auth cho Docker Hub. Nội dung `pull-secret-patch.json` là `{"imagePullSecrets":[{"name":"c12-hub"}]}`. Tạo Secret pull tên `c12-hub` trong cùng namespace. Với repo công khai đã được duyệt, bỏ bước Secret. Để lần `apply -k` sau giữ tag Hub, ghi hai tag vào trường `images` trong bản overlay Kustomize của bạn.

Lab dùng MySQL và upload PVC riêng. Để tạm dừng, scale deployment xuống 0 rồi scale lên khi cần. Xóa namespace hoặc cluster có thể mất PVC và dữ liệu lab. Trước khi dùng Ingress cho môi trường thật, cấu hình controller hỗ trợ WebSocket, hostname/TLS, cookie secure, giới hạn và timeout upload. Giữ một backend replica đến khi thiết kế lưu trữ chia sẻ và Socket.IO adapter đa replica.
