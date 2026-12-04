# Chạy local và Docker Compose

## Trạng thái hiện tại

Compose đóng gói MySQL 8.4, backend Node.js và Nginx phục vụ frontend cùng reverse proxy API/Socket.IO. Frontend có API client cho auth/workspace và các luồng nghiệp vụ chính; localStorage còn dành cho tùy chọn giao diện. QA-only rehearsal đã xác nhận cold start, migration upgrade 001–005 lên 006 trên cùng volume, MySQL restart, backend/frontend recreate, Socket.IO reconnect và persistence trên named volumes riêng. PowerShell QA rehearsal cũng đã chạy SQL dump/restore, uploaded-files backup/restore và rollback sau bước kiểm tra giả lập. Các rehearsal này không dùng dữ liệu production; nhánh lỗi giữa lúc copy/swap upload và restore production chưa được kiểm chứng. Xem bằng chứng/giới hạn trong [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

## Chuẩn bị lần đầu trên máy mới

1. Cài Docker Desktop và khởi động Docker Engine.
2. Tạo root `.env` từ `.env.example`, rồi thay các placeholder bằng giá trị riêng của máy. Không commit `.env`.
3. Tạo `secrets/admin_password` (một dòng) với mật khẩu bootstrap admin đã được tổ chức phê duyệt. File này được mount dạng Docker secret; không đưa mật khẩu admin vào biến môi trường hay image.
4. Cấu hình này chạy HTTP local; khi đặt sau HTTPS proxy, bật `COOKIE_SECURE=true` và cấu hình trust proxy phù hợp.

## Khởi động

Chạy từ thư mục root repository:

```powershell
docker compose --env-file .env -f deploy/docker-compose.yml up -d --build
```

Nginx mở tại `http://localhost:8080`; MySQL được publish tại `127.0.0.1:3307` cho MySQL Workbench. Backend chỉ publish trong mạng Compose, Nginx proxy `/api/` và `/socket.io/`. Backend tự áp dụng migration versioned khi start; migration chỉ thêm/cập nhật schema và bootstrap một admin lần đầu. Không tự seed dữ liệu mock.

```powershell
docker compose --env-file .env -f deploy/docker-compose.yml ps
docker compose --env-file .env -f deploy/docker-compose.yml logs -f backend
```

## Dừng và dữ liệu

```powershell
docker compose --env-file .env -f deploy/docker-compose.yml stop
docker compose --env-file .env -f deploy/docker-compose.yml start
```

MySQL nằm trong volume `mysql-data`; file upload nằm trong volume `uploaded-files`. `stop`, `start`, build lại hoặc cập nhật image không xóa các volume. Không dùng `down -v` nếu không chủ động muốn xóa vĩnh viễn DB và tệp tải lên. Tên volume theo project Compose `c12-internalapp`.

Health endpoint của backend chỉ có trong mạng Compose; Nginx không proxy `/health/live` hoặc `/health/ready` từ host (host route `/health/nginx` chỉ xác nhận Nginx đang phục vụ). Kiểm tra readiness DB qua backend container:

```powershell
docker compose --env-file .env -f deploy/docker-compose.yml exec -T backend node -e "Promise.all(['live','ready'].map(async n=>{const r=await fetch('http://127.0.0.1:3000/health/'+n); console.log(n, r.status, await r.text()); if(!r.ok) process.exitCode=1;}))"
Invoke-WebRequest http://localhost:8080/health/nginx
```

`GET http://localhost:8080/api/v1/tasks` trả `401 Unauthorized` khi chưa đăng nhập chỉ xác nhận Nginx đã chuyển request tới API; đó **không** phải bằng chứng database đã sẵn sàng. MySQL Workbench kết nối `127.0.0.1:3307` với user/password DB trong `.env`; DB `c12_internalapp` chỉ xuất hiện trên MySQL do Compose này tạo. Không đưa credential DB vào frontend.

## Cập nhật phiên bản

Migration 010 bổ sung định danh phiên đăng nhập. Sau bản cập nhật này, người dùng đăng nhập lại một lần. Phiên mới có giới hạn cố định 120 phút. Tài khoản, mật khẩu và dữ liệu MySQL được giữ.

### Bản Quản lý tài nguyên và Lưu trữ link

- Trước khi nâng cấp, xác nhận đúng database/volume của môi trường đích và kiểm chứng bản sao lưu trên QA. Ghi phiên bản đang chạy và thời điểm dự kiến mở lại ghi dữ liệu.
- Migration 008 chuẩn bị registry UUID hàng phụ lục và bảng link. Migration 009 đối chiếu và bổ sung UUID cho dòng cấp phát cũ có nguồn xác định. Hai migration giữ nguyên tài khoản admin và password hash hiện tại. Dòng không ghép được giữ để đối chiếu. Dữ liệu link trong trình duyệt không tự nhập lên máy chủ.
- Dùng lệnh cập nhật Compose bên dưới để nâng cấp frontend và backend cùng phiên bản. Giữ volume hiện có. Xác nhận health, ledger 008/009, đăng nhập bằng tài khoản hiện tại, hai tab Tài nguyên, danh sách Link và sự kiện Socket.IO qua Nginx.
- Nếu kiểm tra nâng cấp thất bại, dừng ghi và giữ volume để chẩn đoán. Nếu đã có ghi theo phiên bản mới, đánh giá tương thích trước khi chạy lại image cũ. Phục hồi từ snapshot đã xác minh khi cần rollback dữ liệu, theo quy trình bên dưới. Không khởi tạo lại admin hoặc xóa volume để thử lại.

Chạy từ root repository, giữ nguyên named volumes:

```powershell
docker compose --env-file .env -f deploy/docker-compose.yml config --quiet
docker compose --env-file .env -f deploy/docker-compose.yml up -d --build
docker compose --env-file .env -f deploy/docker-compose.yml ps
docker compose --env-file .env -f deploy/docker-compose.yml logs --since 10m backend frontend mysql
```

Backend áp dụng migration version mới khi start. Không xóa volume để “làm sạch” migration; nếu migration thất bại thì giữ container/volume, lưu log và sửa nguyên nhân trước khi thử lại. Với nâng cấp có thay đổi schema, xem SQL migration và kế hoạch tương thích trước khi rollout.

## Sao lưu và khôi phục

Tạo thư mục backup ngoài Git, ví dụ `backups/`, rồi dump nhất quán InnoDB từ MySQL container. Các file dump chứa dữ liệu nhạy cảm; giới hạn quyền truy cập và lưu bản sao ở vị trí an toàn.

```powershell
# Native stdout redirection must preserve bytes; use PowerShell 7.4+.
if ($PSVersionTable.PSVersion -lt [version]'7.4') { throw 'Use PowerShell 7.4+ for native binary redirection; Windows PowerShell 5.1 can transcode mysqldump output.' }
New-Item -ItemType Directory -Force backups | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
docker compose --env-file .env -f deploy/docker-compose.yml exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysqldump -uroot --single-transaction --routines --triggers "$MYSQL_DATABASE"' > "backups/c12-$stamp.sql"
if ($LASTEXITCODE -ne 0) { throw 'Sao lưu MySQL thất bại' }
```

Sao lưu tệp tải lên riêng khỏi volume `uploaded-files`. Lệnh dưới tìm chính xác volume Compose theo project và logical volume label, rồi đóng gói toàn bộ file trong volume. Dump SQL không chứa bytes của file. Lưu DB dump và file backup cùng mốc thời gian.

```powershell
$project = 'c12-internalapp'
$uploadVolume = @(docker volume ls -q --filter "label=com.docker.compose.project=$project" --filter 'label=com.docker.compose.volume=uploaded-files')
if ($LASTEXITCODE -ne 0 -or $uploadVolume.Count -ne 1) { throw "Không tìm thấy duy nhất volume uploaded-files của project $project" }
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
docker run --rm -v "$($uploadVolume[0]):/data:ro" -v "${PWD}\backups:/backup" alpine:3.20 tar -czf "/backup/uploads-$stamp.tar.gz" -C /data .
if ($LASTEXITCODE -ne 0) { throw 'Sao lưu uploaded-files thất bại' }
```

Khôi phục ghi đè các bản ghi trong database đích. Trước tiên dừng backend để ngăn ghi mới, xác minh đúng project/schema và chỉ restore vào môi trường đã chọn. Nên diễn tập restore vào stack kiểm thử riêng trước khi khôi phục production.

```powershell
if ($PSVersionTable.PSVersion -lt [version]'7.4') { throw 'Use PowerShell 7.4+ to preserve UTF-8 SQL while piping to docker.' }
docker compose --env-file .env -f deploy/docker-compose.yml stop backend
Get-Content -Raw -Encoding UTF8 'backups/c12-YYYYMMDD-HHMMSS.sql' | docker compose --env-file .env -f deploy/docker-compose.yml exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot "$MYSQL_DATABASE"'
if ($LASTEXITCODE -ne 0) { throw 'Khôi phục MySQL thất bại; giữ backend dừng và kiểm tra log.' }
docker compose --env-file .env -f deploy/docker-compose.yml ps
```

Không dùng Windows PowerShell 5.1 với các lệnh `>`/pipeline native ở trên: nó có thể chuyển mã byte của `mysqldump` thành văn bản UTF-16/ANSI. Nếu phải chạy bằng 5.1, dùng runner `tests/e2e/run-backup-restore-qa.ps1` làm mẫu cho cách truyền SQL qua `Process.StandardOutput.BaseStream` và `StandardInput.BaseStream` mà không giải mã/re-encode.

Khôi phục file uploads vào đúng volume Compose. **Bước thay thế nội dung volume đích có tính phá hủy**: xác nhận project/volume và tạo một archive pre-restore bằng lệnh backup ở trên trước khi bắt đầu. Kiểm tra tên/độ lớn archive trước; lệnh đầu giải nén đầy đủ vào staging khi backend còn chạy, còn bước thay thế chỉ chạy sau khi backend dừng.

```powershell
$project = 'c12-internalapp'
$uploadVolume = @(docker volume ls -q --filter "label=com.docker.compose.project=$project" --filter 'label=com.docker.compose.volume=uploaded-files')
if ($LASTEXITCODE -ne 0 -or $uploadVolume.Count -ne 1) { throw "Không tìm thấy duy nhất volume uploaded-files của project $project" }
$archive = 'uploads-YYYYMMDD-HHMMSS.tar.gz' # Đặt đúng tên archive đã kiểm tra trong backups/
$backupDir = (Resolve-Path 'backups').Path
if (-not (Test-Path (Join-Path $backupDir $archive) -PathType Leaf)) { throw "Không tìm thấy archive $archive; chưa thay đổi volume" }
if ((Get-Item (Join-Path $backupDir $archive)).Length -eq 0) { throw 'Archive rỗng; chưa thay đổi volume' }
$restoreId = [guid]::NewGuid().ToString('N')
$stage = ".restore-staging-$restoreId"
$previous = ".restore-previous-$restoreId"
# Chặn retry/trùng tên trước khi tạo bất kỳ thư mục nào.
docker run --rm -v "$($uploadVolume[0]):/data:ro" alpine:3.20 sh -c "test ! -e '/data/$stage' && test ! -e '/data/$previous'"
if ($LASTEXITCODE -ne 0) { throw 'Tên staging/previous đã tồn tại hoặc không đọc được volume; chưa restore' }
# Giải nén đầy đủ vào thư mục staging nằm trong volume trước; nếu archive hỏng, dữ liệu gốc vẫn nguyên.
docker run --rm -v "$($uploadVolume[0]):/data" -v "${backupDir}:/backup:ro" alpine:3.20 sh -c "mkdir -p '/data/$stage' && tar -xzf '/backup/$archive' -C '/data/$stage'"
if ($LASTEXITCODE -ne 0) { throw 'Archive không đọc/giải nén được; backend vẫn chạy và dữ liệu gốc chưa bị thay. Dọn thư mục staging dang dở sau khi kiểm tra.' }
docker compose --env-file .env -f deploy/docker-compose.yml stop backend
$swapScript = @'
mkdir -p /data/__PREVIOUS__
for item in /data/* /data/.[!.]* /data/..?*; do
  [ -e "$item" ] || continue
  case "$item" in /data/__STAGE__|/data/__PREVIOUS__) continue ;; esac
  mv "$item" /data/__PREVIOUS__/ || {
    for saved in /data/__PREVIOUS__/* /data/__PREVIOUS__/.[!.]* /data/__PREVIOUS__/..?*; do
      [ -e "$saved" ] || continue
      mv "$saved" /data/ || exit 22
    done
    exit 21
  }
done
cp -a /data/__STAGE__/. /data/
'@
$swapScript = $swapScript.Replace('__STAGE__', $stage).Replace('__PREVIOUS__', $previous)
docker run --rm -v "$($uploadVolume[0]):/data" alpine:3.20 sh -c $swapScript
if ($LASTEXITCODE -ne 0) { throw "Không hoàn tất thay thế file; backend vẫn dừng; dữ liệu cũ được giữ ở $previous và archive ở backups. Khôi phục dữ liệu cũ trước khi start backend." }
# Giữ stage và previous cho đến khi xác minh ứng dụng đọc được file. Chỉ xóa hai thư mục này sau khi xác minh thành công.
docker compose --env-file .env -f deploy/docker-compose.yml start backend
docker compose --env-file .env -f deploy/docker-compose.yml ps
```

Nếu kiểm tra sau restore thất bại, giữ backend dừng và chạy rollback từ thư mục previous còn trong volume. Lệnh này thay file restore hiện tại bằng bộ file cũ đã chuyển sang previous; sau đó chỉ start backend khi rollback thành công.

```powershell
docker compose --env-file .env -f deploy/docker-compose.yml stop backend
$rollbackScript = @'
find /data -mindepth 1 -maxdepth 1 ! -name __STAGE__ ! -name __PREVIOUS__ -exec rm -rf {} +
for item in /data/__PREVIOUS__/* /data/__PREVIOUS__/.[!.]* /data/__PREVIOUS__/..?*; do
  [ -e "$item" ] || continue
  mv "$item" /data/ || exit 22
done
'@
$rollbackScript = $rollbackScript.Replace('__STAGE__', $stage).Replace('__PREVIOUS__', $previous)
docker run --rm -v "$($uploadVolume[0]):/data" alpine:3.20 sh -c $rollbackScript
if ($LASTEXITCODE -ne 0) { throw 'Rollback upload không hoàn tất; backend vẫn dừng, kiểm tra volume và archive trước khi tiếp tục' }
docker compose --env-file .env -f deploy/docker-compose.yml start backend
```

Thử cả backup, restore lẫn rollback trên project/volume kiểm thử biệt lập trước. Runner `npm run test:e2e:backup-restore` chạy bằng Windows PowerShell 5.1 trên project QA riêng, truyền SQL theo byte stream để tránh đổi mã: dump/restore SQL, tạo và khôi phục archive upload, xác minh sentinel UTF-8 bằng byte hex, file hash và migration ledger, rồi cố ý chạy rollback sau một bước xác minh giả lập thất bại. Nhánh này đã được thực thi thành công trên QA, nhưng lỗi phát sinh giữa lúc `cp` đang thay thế file chưa được chèn cố ý để kiểm tra phục hồi từng phần. Chưa có bằng chứng diễn tập restore production; không coi rehearsal QA là bằng chứng cho dữ liệu production. Sau khi xác minh một restore thành công, dọn staging/previous chỉ bằng lệnh nhắm đúng volume/project đã kiểm tra.

### Rehearsal QA biệt lập

Các runner dưới đây tự sinh project `c12-e2e-*`, port, secret và named volumes dùng riêng; chúng không đọc root `.env`, không kết nối project mặc định và tự dọn đúng project sau khi chạy:

```powershell
npm run test:e2e:lifecycle
npm run test:e2e:backup-restore
npm run test:e2e:mysql-integration
```

Nếu cleanup Docker thất bại, runner giữ thư mục env/secret trong `tests/e2e/.qa/` và in project ID để cleanup có thể tiếp tục; không xóa thủ công nếu chưa xác định đúng project label.

## TLS reverse proxy bên ngoài

Compose hiện phục vụ HTTP nội bộ/local, chưa cấp certificate TLS. Khi đưa ra mạng, kết thúc TLS ở reverse proxy/load balancer tin cậy, chuyển tiếp `Host`, `X-Forwarded-For` và `X-Forwarded-Proto: https`; đặt `COOKIE_SECURE=true` và chỉ bật `TRUST_PROXY=true` khi backend thực sự đứng sau proxy tin cậy. Giới hạn cổng backend/MySQL khỏi Internet; chỉ publish cổng Nginx cần thiết. Không bật trust proxy rộng cho client có thể tự gửi forwarded headers.

## Kiểm tra sức khỏe và xử lý sự cố

```powershell
docker compose --env-file .env -f deploy/docker-compose.yml ps
docker compose --env-file .env -f deploy/docker-compose.yml logs --tail 200 mysql backend frontend
docker compose --env-file .env -f deploy/docker-compose.yml exec -T backend node -e "Promise.all(['live','ready'].map(async n=>{const r=await fetch('http://127.0.0.1:3000/health/'+n); console.log(n, r.status, await r.text()); if(!r.ok) process.exitCode=1;}))"
Invoke-WebRequest http://localhost:8080/health/nginx
```

- **Backend unhealthy / dependency failed:** xem log `backend` trước; kiểm tra MySQL healthy, `MYSQL_HOST=mysql` trong mạng Compose, schema/user/password và Docker secret bootstrap. Không đổi mật khẩu volume đã khởi tạo chỉ bằng cách sửa env.
- **Frontend hiện lỗi API:** kiểm tra Nginx log và `/api/v1/auth/...`; frontend gọi same-origin, không kết nối trực tiếp cổng MySQL.
- **Socket.IO không realtime:** kiểm tra Nginx có proxy `/socket.io/`, WebSocket upgrade và fallback polling; kiểm tra token/session và log backend. Có thể đăng nhập lại để cấp token mới.
- **Không gian đĩa:** kiểm tra dung lượng Docker volumes và file uploads. Không chạy prune/down với `-v` như bước xử lý thường lệ.
- **Lưu migration lỗi:** giữ volume nguyên trạng, lấy log đầy đủ cùng phiên bản migration; không tự drop schema hoặc xóa ledger.

PowerShell QA rehearsal cho backup/restore và rollback sau kiểm tra giả lập đã chạy thành công trên volume biệt lập; restore production và rollback khi `cp` thất bại giữa chừng chưa được kiểm chứng. TLS chỉ được ghi thành hướng dẫn cấu hình cho proxy ngoài, chưa được kiểm chứng với chứng thư/domain triển khai thực tế.

## Lưu trữ và chuyển dữ liệu sang MinIO

Sau cutover, sao lưu object MinIO cùng dump MySQL. Quy trình backup volume áp dụng cho bản sao cũ và bản ghi filesystem còn tồn tại.

AIStor Phase 1 đã chạy trên Ubuntu WSL2 tại cổng 19000. Backend Docker dùng host.docker.internal:19000. Máy hiện tại đã cutover Phase 3. Volume cũ giữ làm bản sao. Ảnh đĩa ext4 đang dùng nằm tại `D:\C12-InternalApp\minio-data\c12-storage.ext4`. Bản sao trước cutover nằm tại `D:\C12-InternalApp\backups\minio-cutover-20261203-003020`.

Phase 2 thêm adapter S3 và migration 012 cho provider từng tệp. `FILE_STORAGE_PROVIDER=filesystem` là giá trị mặc định. Khi chuẩn bị cutover Phase 3, cấu hình `MINIO_ENDPOINT`, `MINIO_BUCKET`, `MINIO_ACCESS_KEY` và `MINIO_SECRET_KEY` trong .env khi backend cần truy cập MinIO. Tính dung lượng ổ tạm theo số upload đồng thời, mỗi request có thể dùng tới 60 MB trong tmpdir. Log FILE_STORAGE_RECONCILIATION_REQUIRED và FILE_MULTIPART_RECONCILIATION_REQUIRED chỉ ra khóa cần đối soát khi dọn thất bại.

### Di chuyển tệp sang MinIO

Dừng luồng ghi trong lúc chốt manifest và đổi provider. Tạo bản sao MySQL và tar của volume theo cùng mốc, ghi SHA-256 của cả hai và kiểm tra đọc được tar. Giữ frontend trong cửa sổ bảo trì trong khi backend áp dụng migration 012.

Chạy từ root repo khi backend đã có cấu hình MinIO.

```powershell
docker compose -f deploy/docker-compose.yml exec -T backend node src/modules/files/migrate-to-minio.js --dry-run
docker compose -f deploy/docker-compose.yml exec -T backend node src/modules/files/migrate-to-minio.js --apply
docker compose -f deploy/docker-compose.yml exec -T backend node src/modules/files/migrate-to-minio.js --verify
```

Dry-run đọc và kiểm SHA-256 theo metadata MySQL, gồm cả tệp archive. Apply kiểm tra tệp nguồn, giữ khóa gốc và xác minh object trước khi đổi provider trên từng hàng. Nếu chạy lại sau lỗi, object đã tồn tại phải có checksum đúng. Verify yêu cầu mọi hàng đọc được qua MinIO. Khi cả ba bước đạt, đặt FILE_STORAGE_PROVIDER=minio và recreate backend. Sau đó mở lại frontend.

Rollback luồng ghi bằng FILE_STORAGE_PROVIDER=filesystem và recreate backend, đồng thời giữ MINIO_ENDPOINT, credential và MinIO đang chạy để tiếp tục đọc hàng đã chuyển. Nếu phải ngừng MinIO, trước tiên sao chép ngược và xác minh tất cả object theo manifest, rồi mới đổi provider từng hàng. Giữ volume gốc trong suốt giai đoạn nghiệm thu.

### Vận hành MinIO sau cutover

- Trên máy Windows hiện tại, chạy Ubuntu WSL2 trước khi khởi động stack. Tác vụ C12-MinIO-WSL giữ distro chạy sau đăng nhập. Kiểm tra dịch vụ bằng wsl -d Ubuntu -- systemctl status minio và mount bằng wsl -d Ubuntu -- findmnt /srv/c12-minio. Khi chuyển máy, cài AIStor bản phù hợp, kích hoạt bằng giấy phép riêng tư và chuẩn bị filesystem Linux trên ổ dữ liệu.
- Bucket c12-attachments dùng tài khoản ứng dụng giới hạn theo bucket. Quản trị bucket qua mc với alias quản trị cấu hình cục bộ. Console web trên máy này đã tắt sau khi kiểm tra Docker Desktop có thể truy cập cổng loopback. Xem và tải tệp hằng ngày qua ứng dụng, nơi kiểm tra quyền và hiển thị tên gốc.
- Theo dõi dung lượng bằng df -h /srv/c12-minio trong Ubuntu, dung lượng trống ổ D trên Windows và mc du ALIAS/c12-attachments với alias quản trị. Theo dõi lỗi upload, thời gian chờ S3 và log đối soát object. Lập dung lượng dự phòng cho thư mục upload tạm của backend.
- Sao lưu sau cutover cần MySQL, object MinIO và volume cũ nếu còn hàng filesystem. Tạm dừng ghi. Xuất dump, chạy manifest xác minh và sao chép object theo khóa vào kho backup riêng với mc mirror từ bucket tới thư mục backup trống. Giữ checksum và manifest cùng mốc thời gian. Khi phục hồi, nạp object vào bucket staging và dump vào MySQL staging, kiểm tra checksum, quyền, tên và liên kết trước khi trỏ ứng dụng vào cặp dữ liệu đó.
- Giữ nguồn backup và bản trước phục hồi cho đến khi nghiệm thu. Khi quay lại filesystem, giữ MinIO hoạt động cho hàng lưu ở MinIO. Xem mục di chuyển để làm rollback luồng ghi.

Nếu upload báo FILE_STORAGE_UNAVAILABLE, kiểm tra trạng thái Ubuntu và chạy Start-ScheduledTask -TaskName C12-MinIO-WSL nếu tác vụ đang dừng. Xác minh lại readiness của MinIO từ backend trước khi tiếp tục. Trạng thái healthy của backend hiện kiểm MySQL, vì vậy cần kiểm endpoint MinIO riêng.


### Calendar và Activity khi nâng cấp

Backend áp dụng migration 011 lên lịch sử hiện có. Triển khai frontend cùng backend để widget, drawer và hai timeline dùng API hiện hành. Kiểm ngày theo Asia/Ho_Chi_Minh và xác nhận kết nối Socket.IO khi widget chưa phản ánh thay đổi. Xem [kết quả nghiệm thu](testing-status.md).

## Triển khai Tài nguyên nguồn

Đóng gói backend từ root repository bằng `backend/Dockerfile`. Image chứa migration `013_resource_source_configuration.sql` và mô hình header dùng chung từ `frontend/js/core/resource-header.js`. Phát hành frontend cùng bản backend để giao diện dùng đúng API cấu hình, tổng hợp, chi tiết và sự kiện `resource.source.updated`.

```powershell
docker compose --env-file .env -f deploy/docker-compose.yml up -d --build
docker compose --env-file .env -f deploy/docker-compose.yml ps
docker compose --env-file .env -f deploy/docker-compose.yml logs --tail 80 backend
```

Giữ volume MySQL, dữ liệu nghiệp vụ và tài khoản quản trị hiện tại. Migration 013 chỉ bổ sung bảng cấu hình và dòng kỹ thuật version 0. Công văn, schema phụ lục và ghi chú cấp phát cũ được giữ. Version 0 tiếp tục sinh schema mặc định hiện hành cho công văn mới. Cấu hình đầu tiên được nhập từ nút bánh răng **Tài nguyên nguồn** sau khi đã đăng nhập.

Kiểm backend healthy, sau đó mở **Quản lý tài nguyên** và xác nhận card tải được, bộ lọc công văn đồng bộ với Excel và Nginx chuyển tiếp kết nối `/socket.io/`. Nếu card trả `NOT_FOUND` sau cập nhật frontend, kiểm image backend đã được build và service đã chạy với image mới. Nếu backend báo lỗi migration, giữ volume và kiểm log trước khi chạy lại. [Hợp đồng API](API_CONTRACT.md#tài-nguyên-nguồn) và [kết quả QA](testing-status.md).

Xem [chuyển máy bằng Docker Hub và thực hành Kubernetes](DOCKER_HUB_AND_KUBERNETES.md).
