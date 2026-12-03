param([string]$SpecFilter = 'application.spec.js')

$ErrorActionPreference = 'Stop'

$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$runId = [guid]::NewGuid().ToString('N')
$project = "c12-e2e-$($runId.Substring(0, 12))"
$qaDir = Join-Path $PSScriptRoot ".qa\$runId"
$secretPath = Join-Path $qaDir 'admin_password'
$envPath = Join-Path $qaDir 'compose.env'
$composePath = Join-Path $repo 'deploy\qa.compose.yml'
$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
try {
  $listener.Start()
  $webPort = $listener.LocalEndpoint.Port
} finally { $listener.Stop() }
$initialPassword = "QaBootstrap-$($runId.Substring(0, 12))!"
$rotatedPassword = "QaRotated-$($runId.Substring(0, 12))!"
function New-Base64Secret([int]$length) {
  $bytes = New-Object byte[] $length
  $generator = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $generator.GetBytes($bytes); return [Convert]::ToBase64String($bytes) }
  finally { $generator.Dispose() }
}
$rootPassword = New-Base64Secret 32
$appPassword = New-Base64Secret 32
$jwtSecret = New-Base64Secret 48

if (-not $project.StartsWith('c12-e2e-')) { throw 'Refusing to run Compose without a unique QA project prefix.' }
New-Item -ItemType Directory -Path $qaDir -Force | Out-Null
try {
  [IO.File]::WriteAllText($secretPath, $initialPassword, [Text.UTF8Encoding]::new($false))
  $secretForCompose = $secretPath.Replace('\', '/')
  @(
    "QA_PROJECT_NAME=$project"
    "QA_WEB_PORT=$webPort"
    "QA_MYSQL_ROOT_PASSWORD=`"$rootPassword`""
    "QA_MYSQL_PASSWORD=`"$appPassword`""
    "QA_JWT_SECRET=`"$jwtSecret`""
    "QA_ADMIN_PASSWORD_FILE=`"$secretForCompose`""
  ) | Set-Content -LiteralPath $envPath -Encoding utf8

  Write-Host "Starting isolated QA stack $project on http://127.0.0.1:$webPort"
  & docker compose --project-name $project --env-file $envPath -f $composePath up -d --build
  if ($LASTEXITCODE -ne 0) { throw 'QA Compose stack failed to start.' }

  $baseUrl = "http://127.0.0.1:$webPort"
  $ready = $false
  for ($attempt = 0; $attempt -lt 90; $attempt++) {
    try {
      $response = Invoke-WebRequest -Uri "$baseUrl/api/v1/tasks" -Method Get -TimeoutSec 2 -UseBasicParsing
      if ($response.StatusCode -eq 401) { $ready = $true; break }
    } catch {
      if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 401) { $ready = $true; break }
    }
    Start-Sleep -Seconds 2
  }
  if (-not $ready) { & docker compose --project-name $project --env-file $envPath -f $composePath ps; throw 'QA API did not become ready within 3 minutes.' }

  $env:QA_BASE_URL = $baseUrl
  $env:QA_ADMIN_PASSWORD = $initialPassword
  $env:QA_ROTATED_PASSWORD = $rotatedPassword
  $env:QA_RUN_ID = $runId
  $chrome = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
  if (Test-Path -LiteralPath $chrome) { $env:PLAYWRIGHT_CHROME_PATH = $chrome }
  Push-Location $repo
  try {
    $playwrightArgs = @('playwright', 'test', '--config', 'tests/e2e/playwright.config.js')
    if ($SpecFilter) { $playwrightArgs += $SpecFilter }
    & npx @playwrightArgs
    if ($LASTEXITCODE -ne 0) { throw "Playwright E2E failed with exit code $LASTEXITCODE." }
  } finally { Pop-Location }
} finally {
  $cleanupSucceeded = -not (Test-Path -LiteralPath $envPath)
  if (-not $cleanupSucceeded -and $project -match '^c12-e2e-[a-f0-9]{12}$') {
    $previousPreference = $ErrorActionPreference
    try {
      $ErrorActionPreference = 'Continue'
      & docker compose --project-name $project --env-file $envPath -f $composePath down -v --remove-orphans
      $cleanupSucceeded = $LASTEXITCODE -eq 0
    } catch { Write-Warning "QA-only cleanup failed: $($_.Exception.Message)" }
    finally { $ErrorActionPreference = $previousPreference }
  }
  Remove-Item Env:QA_BASE_URL, Env:QA_ADMIN_PASSWORD, Env:QA_ROTATED_PASSWORD, Env:QA_RUN_ID, Env:PLAYWRIGHT_CHROME_PATH -ErrorAction SilentlyContinue
  if ($cleanupSucceeded) {
    $resolvedDir = (Resolve-Path -LiteralPath $qaDir).Path
    $resolvedRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '.qa')).Path
    if ($resolvedDir -eq (Join-Path $resolvedRoot $runId)) {
      Remove-Item -LiteralPath $resolvedDir -Recurse -Force
    }
  } else {
    throw "QA cleanup failed for $project. Generated environment retained at $envPath."
  }
}
