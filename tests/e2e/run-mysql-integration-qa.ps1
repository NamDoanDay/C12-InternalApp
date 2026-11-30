$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$integrationTest = Get-ChildItem -LiteralPath (Join-Path $repo 'backend\src') -Recurse -File -Filter '*.integration.test.js' | Select-Object -First 1
if (-not $integrationTest) {
  Write-Host 'No active MySQL integration test files. See docs/testing-status.md for archived results.'
  exit 0
}
$runId = [guid]::NewGuid().ToString('N')
$project = "c12-e2e-it-$($runId.Substring(0, 10))"
$qaRoot = Join-Path $PSScriptRoot '.qa'
$qaDir = Join-Path $qaRoot $runId
$secretPath = Join-Path $qaDir 'admin_password'
$envPath = Join-Path $qaDir 'mysql.env'
$composePath = Join-Path $PSScriptRoot 'mysql-integration.compose.yml'
$stackAttempted = $false

function New-Base64Secret([int]$length) {
  $bytes = New-Object byte[] $length
  $generator = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $generator.GetBytes($bytes); return [Convert]::ToBase64String($bytes) }
  finally { $generator.Dispose() }
}
function Find-FreePort {
  for ($attempt = 0; $attempt -lt 30; $attempt++) {
    $port = Get-Random -Minimum 18000 -Maximum 45000
    $listener = $null
    try { $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $port); $listener.Start(); return $port }
    catch { if ($attempt -eq 29) { throw 'Unable to reserve a free disposable MySQL port.' } }
    finally { if ($listener) { $listener.Stop() } }
  }
}
if (-not $project.StartsWith('c12-e2e-it-')) { throw 'Unsafe integration Compose project name.' }
$mysqlPort = Find-FreePort
New-Item -ItemType Directory -Path $qaDir -Force | Out-Null
try {
  $rootPassword = New-Base64Secret 32
  $testAdminPassword = "QaIntegration-$($runId.Substring(0, 12))!"
  [IO.File]::WriteAllText($secretPath, $testAdminPassword, [Text.UTF8Encoding]::new($false))
  $envLines = @("QA_PROJECT_NAME=$project", "QA_MYSQL_PORT=$mysqlPort", "QA_MYSQL_ROOT_PASSWORD=$rootPassword")
  [IO.File]::WriteAllLines($envPath, $envLines, [Text.UTF8Encoding]::new($false))

  Write-Host "Starting fresh isolated MySQL integration project $project on port $mysqlPort"
  $stackAttempted = $true
  & docker compose --project-name $project --env-file $envPath -f $composePath up -d
  if ($LASTEXITCODE -ne 0) { throw 'Disposable MySQL Compose service failed to start.' }
  $ready = $false
  for ($attempt = 0; $attempt -lt 90; $attempt++) {
    $health = & docker inspect --format '{{.State.Health.Status}}' "$project-mysql-1" 2>$null
    if ($LASTEXITCODE -eq 0 -and $health -eq 'healthy') { $ready = $true; break }
    Start-Sleep -Seconds 2
  }
  if (-not $ready) { throw 'Disposable MySQL did not become ready within 3 minutes.' }

  $env:MYSQL_TEST_HOST = '127.0.0.1'
  $env:MYSQL_TEST_PORT = "$mysqlPort"
  $env:MYSQL_TEST_DATABASE = 'c12_integration_test'
  $env:MYSQL_TEST_USER = 'root'
  $env:MYSQL_TEST_PASSWORD = $rootPassword
  $env:ADMIN_PASSWORD_FILE = $secretPath
  Push-Location (Join-Path $repo 'backend')
  try {
    & npm test
    if ($LASTEXITCODE -ne 0) { throw "Backend integration suite failed with exit code $LASTEXITCODE." }
  } finally { Pop-Location }
} finally {
  Remove-Item Env:MYSQL_TEST_HOST, Env:MYSQL_TEST_PORT, Env:MYSQL_TEST_DATABASE, Env:MYSQL_TEST_USER, Env:MYSQL_TEST_PASSWORD, Env:ADMIN_PASSWORD_FILE -ErrorAction SilentlyContinue
  $cleanupSucceeded = $false
  if ($stackAttempted -and $project.StartsWith('c12-e2e-it-') -and (Test-Path -LiteralPath $envPath)) {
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
  else { Write-Warning "Retaining generated QA env/secret for cleanup. Project: $project; env: $envPath" }
}
