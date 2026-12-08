# Trạng thái kiểm thử

Cập nhật 04/12/2026. Kết quả áp dụng cho phiên bản mã đã chạy trên dữ liệu QA. **PASS** là ca đã chạy và đạt kỳ vọng. **FAIL** là ca đã chạy và sai kỳ vọng, hoặc lỗi xảy ra ngay ở bước thiết lập của ca. **SKIP** là ca chưa chạy, bị bỏ qua hoặc chưa tới do bước trước dừng. Kết quả của cả file có thể khác với kết quả của từng chức năng trong file đó.

Khi chạy lại, ghi mã ca, lệnh hoặc file, mã lượt chạy, môi trường, kết quả và bằng chứng. Cập nhật trạng thái hiện tại của ca. Sau khi nghiệm thu và dọn danh sách chi tiết, giữ tóm tắt theo bộ kiểm thử và mã lượt xác nhận. Nếu bước thiết lập lỗi, ghi FAIL cho bước thiết lập và SKIP cho các assertion chưa thực thi. Dùng cơ sở dữ liệu và volume QA biệt lập.

**Quy trình bắt buộc sau mỗi lượt kiểm thử**

1. Ghi kết quả cho từng mã ca, gồm ngày, phiên bản hoặc mã lượt, môi trường, file/lệnh test, kết quả mong đợi, kết quả thực tế và trạng thái PASS, FAIL hoặc SKIP.
2. Gộp kết quả PASS theo bộ kiểm thử trong phần A với phạm vi đã xác nhận. Đưa ca FAIL/SKIP vào phần B với lý do và bước cần chạy tiếp. Với lỗi phần mềm, liên kết Bug ID trong [bug-log.md](bug-log.md).
3. Khi chạy lại, ghi thêm bằng chứng lượt mới và cập nhật trạng thái hiện tại. Khi ca đạt, chuyển mục theo dõi sang phần A.
4. Có thể xóa file test sau khi mọi ca trong file đều PASS và đã có bằng chứng trong phần A. Ghi tên file cũ và việc đã xóa. Giữ file còn ca FAIL/SKIP hoặc đang phục vụ ca chưa nghiệm thu.
5. Khi xóa, rà soát scripts, cấu hình test, CI và các ca dùng chung helper/fixture. Cập nhật tham chiếu bị ảnh hưởng và kiểm tra lệnh chạy còn lại. Nếu runner tìm thấy 0 ca, ghi rõ số ca đã chạy là 0.

## A. Tóm tắt các bộ kiểm thử đã nghiệm thu

**INIT-MINIO-IDENTITY · PASS.** Ca PowerShell xác nhận `initk8s.ps1` báo đúng tên hai biến khi tài khoản MinIO quản trị và tài khoản ứng dụng trùng nhau, rồi cho cấu hình đi tiếp khi tách hai tên. Trên máy c17, cấu hình đã vượt qua bước kiểm tra và tạo namespace, Secret, ConfigMap cùng các StatefulSet sau khi tách tài khoản.

**SETUP-PS51-NATIVE-STDERR · PASS · 08/12/2026.** Chạy ca hồi quy bằng `powershell.exe` với `$ErrorActionPreference = 'Stop'`. Lệnh dò giả lập phát cả stdout và stderr rồi thoát mã 1. Hàm dò mới không dừng script và bỏ stdout của lệnh lỗi. Lệnh thoát mã 0 trả lại kiến trúc Engine như mong đợi.

**SETUP-DOCKER-START · PASS phần khởi động Engine.** Docker Desktop ban đầu dừng và pipe Linux Engine chưa tồn tại. Lệnh `docker desktop start --timeout 60` đã khởi động Engine thực tế, sau đó `docker info` trả `linux/x86_64`. Ca PowerShell giả lập kiểm tra bản `setup.ps1` mới gọi khởi động đúng một lần rồi kiểm lại Engine trước khi tiếp tục.

**SETUP-WINDOWS-BLANK · PASS mô phỏng.** Ca PowerShell giả lập máy thiếu cả Docker và WSL kiểm đúng thứ tự `wsl --install --no-distribution`, WinGet cài Docker Desktop, khởi động Docker và chờ Engine. Chưa chạy cài đặt WinGet/WSL trên máy Windows trắng thực tế.

**SETUP-C15 · PASS.** Setup trên máy đã cài Docker Desktop kết thúc mã 0. Node Minikube v1.37.0 ở trạng thái Ready, `mysql:8.4` và `quay.io/minio/aistor/minio:latest` đã nạp vào cụm, và `.env` tồn tại. Phạm vi dừng ở chuẩn bị môi trường, chưa chạy `initk8s.ps1` cho c15.

**C12-PUBLISH-FIRST · PASS · 07/12/2026.** GitHub Actions run `47765917749` phát hành commit `bc1660b41d6fd8c65170b5b62080a6a7dc309040`. Xác nhận registry có cả hai tag theo commit và digest frontend trùng `frontend-production`. Test Bash giả lập tag đã tồn tại xác nhận script thoát thành công mà không build, push hoặc đổi pointer.

**C14-HUB-INSTALL · PASS · 07/12/2026.** Chạy `setup.ps1` và `initk8s.ps1` từ thư mục c14 trên profile Minikube mới. Bốn pod Ready, hai PVC Bound và bộ cài kéo đúng bản từ Docker Hub. Port-forward loopback 8084. Smoke qua Nginx đạt frontend, đăng nhập/đổi mật khẩu, tạo và đọc công văn qua MySQL, nhận sự kiện Socket.IO WebSocket ở phiên thứ hai, Swagger/OpenAPI có xác thực và upload/download qua MinIO. Assertion lần đầu dùng sai đường dẫn OpenAPI chứa tiền tố API, đã sửa ca và chạy lại đạt. `update.ps1` chạy đạt khi bản cài đã trùng bản mới nhất.

**C14-ROLLING-NEXT · SKIP · 07/12/2026.** Chưa mô phỏng nâng sang commit khác khi đang có người dùng và chưa nghiệm thu triển khai trên máy Windows trắng hoặc qua HTTPS. Giữ nguyên c14 để người dùng tự thử.

**PROD-MINIKUBE-MANIFEST · PASS · 06/12/2026.** PowerShell Parser, Git Bash `bash -n` và `nginx -t` đạt. Minikube v1.39.0 chạy với Docker driver và Kubernetes v1.37.0, node Ready. Server dry-run đạt cho namespace, ConfigMap, MySQL và AIStor StatefulSet/Service, Job khởi tạo và hai Deployment/Service ứng dụng. Hai PVC đang dùng ở namespace `c12` vẫn Bound. Lượt đầu phát hiện template Job cũ là bất biến, đã đặt tên phiên bản Job mới và kiểm lại đạt.

**PROD-IMAGE-BUILD · PASS · 06/12/2026.** Hai image ứng viên build bằng `docker build --no-cache --platform linux/amd64`. Backend `sha256:8c5d10b24a1fcde7401f4f8192062c3f86705d64110b1c4ecbb68215a05aec80`, frontend `sha256:47f22e2ea864dbdef30a6e3e7adfd922cb1edfa381cd119c2fb2804654739107`. Sau khi nâng `cross-spawn` lên 7.1.1, audit runtime không còn high/critical, còn 6 moderate trong cây ExcelJS. Kiểm tra tạo và đọc XLSX trong image backend đạt.

**PROD-MINIKUBE-RUNTIME · PASS phần smoke · 06/12/2026.** Namespace riêng `c12-prod-qa-43756843` chạy MySQL, AIStor và Job cấp quyền. Sau khi sửa placeholder bị thiếu ở manifest và áp dụng đúng hai image `production-candidate`, cả hai Deployment rollout thành công, Nginx phục vụ trang, backend readiness phản hồi và tài khoản ứng dụng ghi/đọc/xóa được object thử. Lệnh liệt kê cuối của script thử thất bại vì PowerShell tách đối số `pods,pvc`; đã sửa cách truyền đối số tương ứng trong script bàn giao. Namespace QA đã được xóa. Luồng tự cài toàn bộ trên máy trắng và auto-update từ Hub còn chờ nghiệm thu.

**PROD-CI-TARGET · SKIP · 06/12/2026.** Còn cần chạy GitHub Actions với secret của environment phát hành và kiểm đường truyền GitHub → Docker Hub → scheduler trên máy đích. Cần nghiệm thu ứng dụng qua HTTPS, Socket.IO và đọc lại dữ liệu sau restart trên máy đó.

**DOCKER-RELEASE-P2-QA · PASS · 04/12/2026.** Lượt `c12-release-phase2-qa` dùng `docker compose --env-file .env.example -p c12-release-phase2-qa -f deploy/compose.release.yml` với secret tạm và volume riêng. Các bước `pull`, `up -d --wait`, smoke test Node qua Nginx và `restart` đã chạy. Đã xác nhận đăng nhập/đổi mật khẩu bootstrap, API tạo văn bản, nhận `document.created` qua WebSocket ở phiên thứ hai, tải lên/tải xuống tệp, đăng nhập bằng mật khẩu đã đổi và đọc lại văn bản/tệp sau restart. Đã dọn project QA. Chạy bằng script tạm truyền vào Node, không tạo file test trong repo.

**DOCKER-RELEASE-P2-TARGET · SKIP · 04/12/2026.** Chưa có quyền truy cập máy đích. Cần xác nhận kiến trúc và kiểm pull/restore, đăng nhập, WebSocket, đọc dữ liệu MySQL và tệp MinIO thực tế sau restart theo [kế hoạch phát hành](DOCKER_RELEASE_IMPLEMENTATION_PLAN.md#phase-2--phát-hành-riêng-tư-và-chuyển-máy).

| Phạm vi | Trạng thái và bằng chứng | File |
|---|---|---|
| Tài nguyên nguồn, REST, MySQL, rollback/outbox, schema công văn và Excel | PASS 2/2, không FAIL/SKIP. MySQL 8.4 QA, `npm run test:e2e:mysql-integration`, lượt `c12-e2e-it-b12f102953` ngày 03/12/2026. | Gỡ `backend/src/modules/resources/source-configuration.integration.test.js`. |
| Tài nguyên nguồn trên trình duyệt, hai phiên Socket.IO, draft, LIGHT/DARK ở 390 px và tải XLSX | PASS 1/1, không FAIL/SKIP. Docker Playwright QA, lượt `c12-e2e-3080052d9339` ngày 03/12/2026. | Gỡ `tests/e2e/resource-source.spec.js`. |
| Backend full-stack và model prototype | PASS 25/25 trên MySQL QA `c12-e2e-it-7a753c4ef3`. Model prototype PASS 12/12 trên Node. | Các file backend tương ứng và `tests/change-model-review.cjs` đã gỡ trước đây. |
| Hồi quy trình duyệt và phiên đăng nhập | PASS trên `c12-e2e-ffa87089d0aa`, `c12-e2e-2a087fffba4e` và `c12-e2e-98654c514539` theo từng phạm vi. | Giữ `tests/e2e/application.spec.js` để chạy hồi quy và phục vụ các mục trình duyệt còn mở. |
| Calendar/Activity và MinIO | PASS theo phạm vi QA MySQL `d2a5e5aee5` và Playwright `50a78446ba83` cho Calendar, QA tích hợp `e885e264bd` và Playwright `a5efbf86023f` cho MinIO. | `calendar.integration.test.js` và `minio.spec.js` đã gỡ trước đây. |
| Docker/Nginx, migration cấp phát, API Link và backup/restore | PASS trên các lượt QA `c12-e2e-2c6d9203e1d1`, `c12-e2e-07aad578cefc`, `c12-e2e-a0f9888494d6` và `c12-e2e-600ca3c715e6` theo từng phạm vi. | Các script kiểm thử riêng đã gỡ trước đây. |

Kiểm tra sau khi dọn ngày 04/12/2026. Runner MySQL tìm thấy 0 ca và không chạy test. Playwright `--list` tìm thấy 1 ca trong `application.spec.js` và không thực thi ca đó.

Mục ALLOC-04 của bảng Còn lại cũ đã đóng vì giao diện hiện hành không còn bảng đó. Phạm vi trình duyệt còn mở nằm ở phần B.

### DOCKER-RELEASE-P1 · PASS · 04/12/2026

- Backup đọc từ volume nguồn và MinIO. Lượt đầu sai alias cổng 9000 và lỗi khi tính checksum trên chính file manifest đang mở. Sau khi dùng cổng AIStor 19000 và loại manifest khỏi tập đầu vào, xác minh cả 7 file đầu vào.
- Stack `c12-release-qa-9e52385976` chạy từ hai image Linux AMD64 build sạch. Frontend/Nginx, auth/API, sự kiện tài liệu qua hai phiên WebSocket và tệp tải lên/tải xuống đều PASS.
- Restore biệt lập giữ đủ 13 migration. Bốn object khớp SHA-256 trong SQL, archive uploads giải nén và đối chiếu thành công. Hai volume nguồn được giữ nguyên. Chưa restore sang máy đích hoặc nạp object vào MinIO đích.

### DOCKER-RELEASE-DEPS · PASS · 04/12/2026

- `npm --prefix backend audit` và `npm --prefix backend audit --omit=dev` báo 0 mục sau khi cập nhật `cross-spawn`, decoder, `stream-json` và `ws`. Phạm vi là dependency npm của backend.
- Lượt `c12-e2e-060f51c944b7` FAIL khởi động vì MinIO 8.0.7 dùng đường dẫn parser cũ trên Linux. Hook `backend/scripts/patch-minio.mjs` điều chỉnh import, factory và tương thích decoder ESM. Docker build thành công và lượt Playwright `c12-e2e-978759854105` đạt 1/1.
- Adapter MinIO qua Node trên Windows đạt upload multipart 19 MiB, ba phần, tải lại khớp SHA-256, xóa tệp và kiểm lỗi tệp thiếu trên bucket AIStor QA riêng. Docker đã kiểm nạp adapter trên Linux. Đường Docker → AIStor qua `host.docker.internal:19000` từ chối kết nối trong lượt này, nên phần trao đổi S3 được xác minh qua Windows localhost.

## B. Các chức năng, kịch bản chưa kiểm thử hoặc cần kiểm thử lại

- MINIO-P4-HOST · SKIP. Chưa reboot Windows để kiểm trigger tự khởi động. Chưa ngắt riêng TCP backend–S3 giữa part multipart. Ca ngắt client–Nginx đã PASS.

- CAL-UI-SCROLL · SKIP. Chưa có assertion trình duyệt riêng cho Tải thêm và khôi phục chính xác scrollTop của danh sách dài. Phân trang cursor đã PASS qua API.

| Mã ca | Chức năng hoặc file | Trạng thái | Bằng chứng và bước kiểm tra tiếp |
|---|---|---|---|
| LINKS-02 | Giao diện và đồng bộ Lưu trữ link | SKIP | Kiểm tra sidebar, tìm kiếm, mở URL, drawer và hai tab trình duyệt cùng origin, gồm giữ nội dung khi xung đột. |
| UI-15 | Kiểm tra tài khoản thường bị từ chối API quản trị trong kịch bản trình duyệt mở rộng | SKIP | Lượt `c12-e2e-074d8fbdd7ed` dừng trước bước này. Chạy lại và xác nhận response 403. Quyền API trong suite MySQL đã có phạm vi PASS riêng. |
| UI-16 | Sửa nhóm và nhân sự bằng form | SKIP | UI-02 đã kiểm tạo. Kiểm tra sửa, chuyển nhóm và xác nhận dữ liệu nạp lại đúng. |
| UI-17 | Báo lỗi UI khi gián đoạn MySQL thật giữa thao tác | SKIP | Readiness backend đã kiểm với fixture DB lỗi và trình duyệt đã nhận 503 mô phỏng. Dùng stack QA để kiểm `scope`, mã lỗi, request ID và dữ liệu sau thao tác. |
| LEG-01 | Bước chuẩn bị `tests/v5-latest-verify.cjs` | FAIL | `ENOENT` khi đọc `docs/CHANGE_REQUIREMENTS.md` đã gộp vào SPEC. Giữ file để đối chiếu và thay các kiểm tra cũ bằng kịch bản hiện hành. |
| LEG-02 | 13 nhóm assertion prototype trong `tests/v5-latest-verify.cjs` | SKIP | Bước LEG-01 dừng trước assertions. Đối chiếu đăng nhập, Trang chính, Kanban/Table, Thống kê, tìm tài nguyên, form Task, sidebar/overlay, Kiến thức, account menu, theme và tài liệu với hành vi hiện hành. |
| OPS-03 | Rollback khi copy/swap tệp bị gián đoạn giữa chừng | SKIP | Kịch bản OPS-02 mồi lỗi sau khi thay tệp. Diễn tập riêng trên project QA. |
| OPS-04 | TLS với chứng thư và domain triển khai | SKIP | Kiểm tra qua proxy ngoài khi có domain và chứng thư mục tiêu. |
| ALLOC-05 | Ma trận riêng của màn cấp phát trên LIGHT/DARK, desktop và thiết bị hẹp | SKIP | Kiểm tra luồng chọn đơn vị/công văn, cuộn khi có nhiều cột và độ tương phản của nhãn phần trăm. |
