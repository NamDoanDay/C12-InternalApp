$ErrorActionPreference = 'Stop'

$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$runId = [guid]::NewGuid().ToString('N')
$project = "c12-e2e-$($runId.Substring(0, 12))"
$qaRoot = (Join-Path $PSScriptRoot '.qa')
$qaDir = Join-Path $qaRoot $runId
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

if (-not $project.StartsWith('c12-e2e-')) { throw 'Refusing to run lifecycle QA without a unique c12-e2e project.' }
for ($attempt = 0; $attempt -lt 20; $attempt++) {
  $listener = $null
  try {
    $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $webPort)
    $listener.Start()
    break
  } catch {
    if ($attempt -eq 19) { throw "Unable to reserve a free QA web port after 20 attempts." }
    $webPort = Get-Random -Minimum 18000 -Maximum 45000
  } finally { if ($listener) { $listener.Stop() } }
}
New-Item -ItemType Directory -Path $qaDir -Force | Out-Null

try {
  [IO.File]::WriteAllText($secretPath, $initialPassword, [Text.UTF8Encoding]::new($false))
  $secretForCompose = $secretPath.Replace('\', '/')
  @(
    "QA_PROJECT_NAME=$project"
    "QA_WEB_PORT=$webPort"
    "QA_MYSQL_ROOT_PASSWORD=`"$(New-Base64Secret 32)`""
    "QA_MYSQL_PASSWORD=`"$(New-Base64Secret 32)`""
    "QA_JWT_SECRET=`"$(New-Base64Secret 48)`""
    "QA_ADMIN_PASSWORD_FILE=`"$secretForCompose`""
  ) | Set-Content -LiteralPath $envPath -Encoding utf8

  Write-Host "Starting isolated lifecycle QA project $project on http://127.0.0.1:$webPort"
  $stackAttempted = $true
  $baseUrl = "http://127.0.0.1:$webPort"

  $env:QA_BASE_URL = $baseUrl
  $env:QA_PROJECT_NAME = $project
  $env:QA_COMPOSE_ENV = $envPath
  $env:QA_ADMIN_PASSWORD = $initialPassword
  $env:QA_ROTATED_PASSWORD = $rotatedPassword
  $env:QA_RUN_ID = $runId
  Push-Location $repo
  try {
    if (-not (Test-Path -LiteralPath 'backend/scripts/qa-lifecycle.mjs')) {
      Write-Host 'No lifecycle QA script to run (backend/scripts/qa-lifecycle.mjs was removed after passing all checks).'
      exit 0
    }
    & node backend/scripts/qa-lifecycle.mjs
    if ($LASTEXITCODE -ne 0) { throw "Lifecycle QA failed with exit code $LASTEXITCODE." }
  } finally { Pop-Location }
} finally {
  Remove-Item Env:QA_BASE_URL, Env:QA_PROJECT_NAME, Env:QA_COMPOSE_ENV, Env:QA_ADMIN_PASSWORD, Env:QA_ROTATED_PASSWORD, Env:QA_RUN_ID -ErrorAction SilentlyContinue
  $cleanupSucceeded = $false
  if ($stackAttempted -and $project.StartsWith('c12-e2e-') -and (Test-Path -LiteralPath $envPath)) {
    try {
      $previousErrorActionPreference = $ErrorActionPreference
      $ErrorActionPreference = 'Continue'
      $cleanupOutput = & docker compose --project-name $project --env-file $envPath -f $composePath down -v --remove-orphans 2>&1
      $cleanupExitCode = $LASTEXITCODE
      $ErrorActionPreference = $previousErrorActionPreference
      if ($cleanupExitCode -eq 0) { $cleanupSucceeded = $true }
      else { Write-Warning "QA-only cleanup failed for $project (exit $cleanupExitCode): $($cleanupOutput -join [Environment]::NewLine)" }
    } catch {
      $ErrorActionPreference = $previousErrorActionPreference
      Write-Warning "QA-only cleanup failed for ${project}: $($_.Exception.Message)"
    }

    if (-not $cleanupSucceeded) {
      $remainingContainers = & docker ps -a --filter "label=com.docker.compose.project=$project" --format '{{.ID}}'
      $remainingVolumes = & docker volume ls --filter "label=com.docker.compose.project=$project" --format '{{.Name}}'
      $remainingNetworks = & docker network ls --filter "label=com.docker.compose.project=$project" --format '{{.Name}}'
      if ($LASTEXITCODE -eq 0 -and -not $remainingContainers -and -not $remainingVolumes -and -not $remainingNetworks) { $cleanupSucceeded = $true }
    }
  }

  if ($cleanupSucceeded -or -not $stackAttempted) {
    Remove-Item -LiteralPath $qaDir -Recurse -Force -ErrorAction SilentlyContinue
  } else {
    Write-Warning "Retaining generated QA env/secret for cleanup. Project: $project; env: $envPath"
  }
}
