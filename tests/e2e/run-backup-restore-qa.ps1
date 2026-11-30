$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$runId = [guid]::NewGuid().ToString('N')
$project = "c12-e2e-$($runId.Substring(0, 12))"
$qaRoot = Join-Path $PSScriptRoot '.qa'
$qaDir = Join-Path $qaRoot $runId
$backupDir = Join-Path $qaDir 'backups'
$secretPath = Join-Path $qaDir 'admin_password'
$envPath = Join-Path $qaDir 'compose.env'
$composePath = Join-Path $repo 'deploy\qa.compose.yml'
$webPort = Get-Random -Minimum 18000 -Maximum 45000
$initialPassword = "QaBootstrap-$($runId.Substring(0, 12))!"
$rotatedPassword = "QaRotated-$($runId.Substring(0, 12))!"
$stackAttempted = $false

function New-Base64Secret([int]$length) {
  $bytes = New-Object byte[] $length
  $generator = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $generator.GetBytes($bytes); return [Convert]::ToBase64String($bytes) }
  finally { $generator.Dispose() }
}
function Find-FreePort {
  for ($attempt = 0; $attempt -lt 20; $attempt++) {
    $port = Get-Random -Minimum 18000 -Maximum 45000
    $listener = $null
    try { $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $port); $listener.Start(); return $port }
    catch { if ($attempt -eq 19) { throw 'Unable to reserve a free QA web port.' } }
    finally { if ($listener) { $listener.Stop() } }
  }
}
function Invoke-Compose([string[]]$Arguments) {
  & docker compose --project-name $project --env-file $envPath -f $composePath @Arguments
  if ($LASTEXITCODE -ne 0) { throw "docker compose $($Arguments -join ' ') failed ($LASTEXITCODE)." }
}
function ConvertTo-WindowsArgument([string]$Value) {
  $builder = [Text.StringBuilder]::new()
  [void]$builder.Append('"')
  $slashes = 0
  foreach ($character in $Value.ToCharArray()) {
    if ($character -eq [char]'\') { $slashes++; continue }
    if ($character -eq [char]'"') {
      [void]$builder.Append(('\' * (2 * $slashes + 1)))
      [void]$builder.Append('"')
      $slashes = 0
      continue
    }
    if ($slashes) { [void]$builder.Append(('\' * $slashes)); $slashes = 0 }
    [void]$builder.Append($character)
  }
  if ($slashes) { [void]$builder.Append(('\' * (2 * $slashes))) }
  [void]$builder.Append('"')
  return $builder.ToString()
}
function New-DockerProcess([string[]]$DockerArguments) {
  $dockerPath = (Get-Command docker -ErrorAction Stop).Source
  $start = [Diagnostics.ProcessStartInfo]::new()
  $start.FileName = $dockerPath
  $start.Arguments = (($DockerArguments | ForEach-Object { ConvertTo-WindowsArgument ([string]$_) }) -join ' ')
  $start.WorkingDirectory = $repo
  $start.UseShellExecute = $false
  $start.CreateNoWindow = $true
  $start.RedirectStandardInput = $true
  $start.RedirectStandardOutput = $true
  $start.RedirectStandardError = $true
  return [Diagnostics.Process]::Start($start)
}
function Export-DockerBinary([string[]]$DockerArguments, [string]$Path) {
  $process = New-DockerProcess $DockerArguments
  $stderr = $process.StandardError.ReadToEndAsync()
  $stream = [IO.File]::Create($Path)
  try { $process.StandardOutput.BaseStream.CopyTo($stream) } finally { $stream.Dispose() }
  $process.WaitForExit()
  if ($process.ExitCode -ne 0) { throw "Docker binary export failed ($($process.ExitCode)): $($stderr.Result)" }
}
function Import-DockerBinary([string[]]$DockerArguments, [string]$Path) {
  $process = New-DockerProcess $DockerArguments
  $stderr = $process.StandardError.ReadToEndAsync()
  $stdout = $process.StandardOutput.ReadToEndAsync()
  $input = [IO.File]::OpenRead($Path)
  try { $input.CopyTo($process.StandardInput.BaseStream) } finally { $input.Dispose(); $process.StandardInput.Close() }
  $process.WaitForExit()
  if ($process.ExitCode -ne 0) { throw "Docker binary import failed ($($process.ExitCode)): $($stderr.Result) $($stdout.Result)" }
}
function Invoke-Api([string]$Path, [string]$Method = 'GET', [hashtable]$Headers = @{}, $Body = $null, [string]$ContentType = 'application/json; charset=utf-8') {
  $params = @{ Uri = "$baseUrl/api/v1$Path"; Method = $Method; Headers = $Headers; TimeoutSec = 30; UseBasicParsing = $true }
  if ($null -ne $Body) { $params.Body = $Body; $params.ContentType = $ContentType }
  $response = Invoke-WebRequest @params
  if ($response.Headers['Content-Type'] -like 'application/json*') { return ($response.Content | ConvertFrom-Json) }
  return $response
}
function Wait-ApiProxy {
  for ($attempt = 0; $attempt -lt 90; $attempt++) {
    try {
      $response = Invoke-WebRequest -Uri "$baseUrl/api/v1/tasks" -Method Get -TimeoutSec 2 -UseBasicParsing
      if ($response.StatusCode -eq 401) { return }
    } catch {
      if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 401) { return }
    }
    Start-Sleep -Seconds 1
  }
  throw 'API proxy did not become reachable after backend start.'
}
function Get-GroupNameHex([string]$Id) {
  $idCodes = [string]::Join(',', ([int[]][char[]]$Id))
  $queryCommand = "MYSQL_PWD=`"`$MYSQL_ROOT_PASSWORD`" exec mysql -uroot -N -B -e 'SELECT HEX(name) FROM c12_e2e.org_groups WHERE id = CHAR($idCodes)'"
  return ((Invoke-Compose @('exec', '-T', 'mysql', 'sh', '-c', $queryCommand)) | Out-String).Trim()
}
if (-not $project.StartsWith('c12-e2e-')) { throw 'Unsafe Compose project name.' }
$webPort = Find-FreePort
New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
try {
  [IO.File]::WriteAllText($secretPath, $initialPassword, [Text.UTF8Encoding]::new($false))
  $secretForCompose = $secretPath.Replace('\', '/')
  $envLines = @(
    "QA_PROJECT_NAME=$project"
    "QA_WEB_PORT=$webPort"
    "QA_MYSQL_ROOT_PASSWORD=$(New-Base64Secret 32)"
    "QA_MYSQL_PASSWORD=$(New-Base64Secret 32)"
    "QA_JWT_SECRET=$(New-Base64Secret 48)"
    "QA_ADMIN_PASSWORD_FILE=`"$secretForCompose`""
  )
  [IO.File]::WriteAllLines($envPath, $envLines, [Text.UTF8Encoding]::new($false))

  Write-Host "Starting isolated backup/restore QA project $project on port $webPort"
  $stackAttempted = $true
  & docker compose --project-name $project --env-file $envPath -f $composePath up -d --build
  if ($LASTEXITCODE -ne 0) {
    & docker compose --project-name $project --env-file $envPath -f $composePath logs --tail 120 mysql backend
    throw 'QA Compose stack failed to start; see the scoped service logs above.'
  }
  $baseUrl = "http://127.0.0.1:$webPort"
  $ready = $false
  for ($attempt = 0; $attempt -lt 90; $attempt++) {
    try {
      $response = Invoke-WebRequest -Uri "$baseUrl/api/v1/tasks" -Method Get -TimeoutSec 2 -UseBasicParsing
      if ($response.StatusCode -eq 401) { $ready = $true; break }
    } catch { if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 401) { $ready = $true; break } }
    Start-Sleep -Seconds 2
  }
  if (-not $ready) { throw 'QA API did not become ready within 3 minutes.' }

  # Bootstrap and create QA-only DB/file sentinels through the actual API.
  $login = (Invoke-Api '/auth/login' 'POST' @{} (@{ identifier = 'admin'; password = $initialPassword } | ConvertTo-Json -Compress)).data
  if (-not $login.user.mustChangePassword) { throw 'Fresh QA admin did not require password rotation.' }
  $token = $login.accessToken
  $csrf = $login.csrfToken
  $authHeaders = @{ Authorization = "Bearer $token"; 'X-CSRF-Token' = $csrf }
  [void](Invoke-Api '/auth/password' 'PUT' $authHeaders (@{ currentPassword = $initialPassword; newPassword = $rotatedPassword } | ConvertTo-Json -Compress))
  $login = (Invoke-Api '/auth/login' 'POST' @{} (@{ identifier = 'admin'; password = $rotatedPassword } | ConvertTo-Json -Compress)).data
  $authHeaders = @{ Authorization = "Bearer $($login.accessToken)"; 'X-CSRF-Token' = $login.csrfToken }
  # Build Vietnamese text from code points so this script also parses correctly in Windows PowerShell 5.1.
  $groupName = [string]::Concat('Ki', [char]0x1EC3, 'm th', [char]0x1EED, ' kh', [char]0x00F4, 'i ph', [char]0x1EE5, 'c ', $runId)
  $groupJson = [string]::Format('{{"name":"Ki\u1EC3m th\u1EED kh\u00F4i ph\u1EE5c {0}","code":"PS{1}","groupType":"specialty"}}', $runId, $runId.Substring(0, 8))
  $group = Invoke-Api '/organization/groups' 'POST' $authHeaders $groupJson
  $expectedGroupHex = [BitConverter]::ToString([Text.Encoding]::UTF8.GetBytes($groupName)).Replace('-', '')
  if ((Get-GroupNameHex $group.data.id) -ne $expectedGroupHex) { throw 'QA DB did not store the expected UTF-8 group name before backup.' }
  $payload = [Text.Encoding]::UTF8.GetBytes("runbook-restore-sentinel:$runId`n")
  $uploadPath = Join-Path $qaDir "sentinel-$runId.txt"
  [IO.File]::WriteAllBytes($uploadPath, $payload)
  $uploadHeaders = $authHeaders.Clone()
  $uploadHeaders['X-File-Name'] = "sentinel-$runId.txt"
  $uploadHeaders['X-File-Media-Type'] = 'text/plain'
  $file = Invoke-RestMethod -Uri "$baseUrl/api/v1/files" -Method Post -Headers $uploadHeaders -InFile $uploadPath -ContentType 'application/octet-stream' -TimeoutSec 30
  $sha = [Security.Cryptography.SHA256]::Create()
  try { $expectedHash = [BitConverter]::ToString($sha.ComputeHash($payload)).Replace('-', '').ToLowerInvariant() } finally { $sha.Dispose() }
  if ($file.data.sha256 -and $file.data.sha256 -ne $expectedHash) { throw 'API stored-file hash differs from uploaded bytes.' }
  $fileId = if ($file.data.id) { $file.data.id } else { $file.id }
  if (-not $fileId) { throw 'Upload response did not contain a file ID.' }

  $volumes = @(& docker volume ls -q --filter "label=com.docker.compose.project=$project" --filter 'label=com.docker.compose.volume=qa-uploaded-files')
  if ($LASTEXITCODE -ne 0 -or $volumes.Count -ne 1 -or -not $volumes[0].StartsWith("${project}_")) { throw "Expected exactly one isolated upload volume for $project." }
  $uploadVolume = $volumes[0]
  $sqlPath = Join-Path $backupDir 'database.sql'
  $archive = 'uploads.tar.gz'

  # Capture the documented mysqldump stdout as bytes; PowerShell text redirection
  # can transcode UTF-8 SQL and corrupt Vietnamese data on Windows PowerShell 5.1.
  $composePrefix = @('compose', '--project-name', $project, '--env-file', $envPath, '-f', $composePath)
  $dumpArguments = @($composePrefix + @('exec', '-T', 'mysql', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysqldump -uroot --single-transaction --routines --triggers "$MYSQL_DATABASE"'))
  Export-DockerBinary $dumpArguments $sqlPath
  if ((Get-Item -LiteralPath $sqlPath).Length -lt 100) { throw 'SQL dump is unexpectedly small.' }
  $backupMount = $backupDir.Replace('\', '/')
  & docker run --rm -v "${uploadVolume}:/data:ro" -v "${backupMount}:/backup" alpine:3.20 tar -czf "/backup/$archive" -C /data .
  if ($LASTEXITCODE -ne 0) { throw 'Runbook uploaded-files backup failed.' }
  $archiveListing = & docker run --rm -v "${backupMount}:/backup:ro" alpine:3.20 tar -tzf "/backup/$archive"
  if ($LASTEXITCODE -ne 0 -or -not ($archiveListing | Where-Object { $_.TrimStart('./') -eq "$fileId.bin" })) { throw 'Uploaded-files archive does not contain the API file sentinel.' }

  # Add an after-backup marker: successful restore should remove it, while rollback
  # should restore it from the preserved pre-restore directory.
  & docker run --rm -v "${uploadVolume}:/data" alpine:3.20 sh -c 'printf rollback-marker > /data/after-backup-rollback-sentinel.txt'
  if ($LASTEXITCODE -ne 0) { throw 'Unable to create QA rollback marker.' }
  $ledgerCommand = "MYSQL_PWD=`"`$MYSQL_ROOT_PASSWORD`" exec mysql -uroot -N -B -e 'SELECT GROUP_CONCAT(version ORDER BY version) FROM c12_e2e.schema_migrations'"
  $ledgerBefore = ((Invoke-Compose @('exec', '-T', 'mysql', 'sh', '-c', $ledgerCommand)) | Out-String).Trim()

  # Literal DB restore runbook sequence, scoped only to the generated QA Compose project.
  Invoke-Compose @('stop', 'backend')
  $dbName = 'c12_e2e'
  $resetSql = "DROP DATABASE ``$dbName``; CREATE DATABASE ``$dbName`` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci; GRANT ALL PRIVILEGES ON ``$dbName``.* TO 'c12_e2e'@'%';"
  $resetSql | & docker compose --project-name $project --env-file $envPath -f $composePath exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot'
  if ($LASTEXITCODE -ne 0) { throw 'QA-only database reset failed.' }
  $restoreArguments = @($composePrefix + @('exec', '-T', 'mysql', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot "$MYSQL_DATABASE"'))
  Import-DockerBinary $restoreArguments $sqlPath

  # Use the documented staged swap logic verbatim in shape, with the generated
  # QA project and volume. No default/user project is addressed by this script.
  $restoreId = [guid]::NewGuid().ToString('N')
  $stage = ".restore-staging-$restoreId"
  $previous = ".restore-previous-$restoreId"
  & docker run --rm -v "${uploadVolume}:/data:ro" alpine:3.20 sh -c "test ! -e '/data/$stage' && test ! -e '/data/$previous'"
  if ($LASTEXITCODE -ne 0) { throw 'QA restore stage/previous path collision.' }
  & docker run --rm -v "${uploadVolume}:/data" -v "${backupMount}:/backup:ro" alpine:3.20 sh -c "mkdir -p '/data/$stage' && tar -xzf '/backup/$archive' -C '/data/$stage'"
  if ($LASTEXITCODE -ne 0) { throw 'PowerShell runbook staging extraction failed.' }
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
  & docker run --rm -v "${uploadVolume}:/data" alpine:3.20 sh -c $swapScript
  if ($LASTEXITCODE -ne 0) { throw 'PowerShell upload-volume swap failed; QA backend remains stopped and previous files are preserved.' }
  Invoke-Compose @('start', 'backend')
  Wait-ApiProxy

  $login = (Invoke-Api '/auth/login' 'POST' @{} (@{ identifier = 'admin'; password = $rotatedPassword } | ConvertTo-Json -Compress)).data
  $authHeaders = @{ Authorization = "Bearer $($login.accessToken)" }
  $groups = Invoke-Api '/organization/groups' 'GET' $authHeaders
  $restoredGroup = $groups.data | Where-Object { $_.id -eq $group.data.id }
  if (-not $restoredGroup -or (Get-GroupNameHex $group.data.id) -ne $expectedGroupHex) { throw 'SQL restore lost or corrupted the UTF-8 QA group sentinel.' }
  $restoredResponse = Invoke-WebRequest -Uri "$baseUrl/api/v1/files/$fileId/content" -Headers $authHeaders -TimeoutSec 30 -UseBasicParsing
  if ($restoredResponse.StatusCode -ne 200) { throw 'Restored upload is not downloadable through the API.' }
  $volumeHash = (& docker run --rm -v "${uploadVolume}:/data:ro" alpine:3.20 sha256sum "/data/$fileId.bin").Split(' ')[0]
  if ($volumeHash -ne $expectedHash) { throw "Restored file hash mismatch: $volumeHash" }
  $markerAfterRestore = & docker run --rm -v "${uploadVolume}:/data:ro" alpine:3.20 sh -c 'test -e /data/after-backup-rollback-sentinel.txt'
  if ($LASTEXITCODE -eq 0) { throw 'After-backup marker should not be present after successful restore.' }
  $ledgerAfter = ((Invoke-Compose @('exec', '-T', 'mysql', 'sh', '-c', $ledgerCommand)) | Out-String).Trim()
  if ($ledgerAfter -ne $ledgerBefore) { throw "Migration ledger changed during restore ($ledgerBefore -> $ledgerAfter)." }

  # Induce a post-restore verification failure deliberately, then run the documented
  # rollback command to prove the previous volume state can be recovered.
  Invoke-Compose @('stop', 'backend')
  $rollbackScript = @'
find /data -mindepth 1 -maxdepth 1 ! -name __STAGE__ ! -name __PREVIOUS__ -exec rm -rf {} +
for item in /data/__PREVIOUS__/* /data/__PREVIOUS__/.[!.]* /data/__PREVIOUS__/..?*; do
  [ -e "$item" ] || continue
  mv "$item" /data/ || exit 22
done
'@
  $rollbackScript = $rollbackScript.Replace('__STAGE__', $stage).Replace('__PREVIOUS__', $previous)
  & docker run --rm -v "${uploadVolume}:/data" alpine:3.20 sh -c $rollbackScript
  if ($LASTEXITCODE -ne 0) { throw 'Documented rollback block failed.' }
  Invoke-Compose @('start', 'backend')
  Wait-ApiProxy
  $rollbackMarker = & docker run --rm -v "${uploadVolume}:/data:ro" alpine:3.20 sh -c 'test -s /data/after-backup-rollback-sentinel.txt'
  if ($LASTEXITCODE -ne 0) { throw 'Rollback did not restore the pre-restore marker.' }
  $rollbackHash = (& docker run --rm -v "${uploadVolume}:/data:ro" alpine:3.20 sha256sum "/data/$fileId.bin").Split(' ')[0]
  if ($rollbackHash -ne $expectedHash) { throw 'Rollback did not preserve the original uploaded file.' }
  & docker run --rm -v "${uploadVolume}:/data" alpine:3.20 rm -rf "/data/$stage" "/data/$previous" /data/after-backup-rollback-sentinel.txt
  if ($LASTEXITCODE -ne 0) { throw 'QA staging cleanup failed.' }
  Write-Host (ConvertTo-Json -Compress @{ status = 'passed'; project = $project; groupId = $group.data.id; fileId = $fileId; sqlRestore = $true; uploadsRestoreSha256 = $volumeHash; migrationLedgerPreserved = $true; inducedRollback = $true; rollbackSha256 = $rollbackHash })
} finally {
  Remove-Item Env:QA_PROJECT_NAME, Env:QA_COMPOSE_ENV, Env:QA_BASE_URL, Env:QA_BACKUP_DIR, Env:QA_RUN_ID, Env:QA_ADMIN_PASSWORD, Env:QA_ROTATED_PASSWORD -ErrorAction SilentlyContinue
  $cleanupSucceeded = $false
  if ($stackAttempted -and $project.StartsWith('c12-e2e-') -and (Test-Path -LiteralPath $envPath)) {
    $previousPreference = $ErrorActionPreference
    try {
      $ErrorActionPreference = 'Continue'
      $cleanupOutput = & docker compose --project-name $project --env-file $envPath -f $composePath down -v --remove-orphans 2>&1
      $cleanupCode = $LASTEXITCODE
      if ($cleanupCode -eq 0) { $cleanupSucceeded = $true }
      else { Write-Warning "Project cleanup failed for $project (exit $cleanupCode): $($cleanupOutput -join [Environment]::NewLine)" }
    } finally { $ErrorActionPreference = $previousPreference }
    if (-not $cleanupSucceeded) {
      $containers = & docker ps -a --filter "label=com.docker.compose.project=$project" --format '{{.ID}}'
      $volumes = & docker volume ls --filter "label=com.docker.compose.project=$project" --format '{{.Name}}'
      $networks = & docker network ls --filter "label=com.docker.compose.project=$project" --format '{{.Name}}'
      if ($LASTEXITCODE -eq 0 -and -not $containers -and -not $volumes -and -not $networks) { $cleanupSucceeded = $true }
    }
  }
  if ($cleanupSucceeded -or -not $stackAttempted) { Remove-Item -LiteralPath $qaDir -Recurse -Force -ErrorAction SilentlyContinue }
  else { Write-Warning "Retaining backup, env, and QA secret for cleanup. Project: $project; env: $envPath" }
}
