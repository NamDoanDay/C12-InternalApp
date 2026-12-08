$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
function Run($exe, [string[]]$arguments) {
    & $exe @arguments
    if ($LASTEXITCODE) { throw "$exe failed ($LASTEXITCODE)." }
}
function Read-Probe($exe, [string[]]$arguments) {
    # Windows PowerShell 5.1 can turn redirected native stderr into a terminating error.
    $ErrorActionPreference = 'Continue'
    $output = & $exe @arguments 2>$null
    if ($LASTEXITCODE -eq 0) { $output }
}
$dockerDirs = @(
    (Join-Path $env:ProgramFiles 'Docker/Docker/resources/bin'),
    (Join-Path $env:LOCALAPPDATA 'Programs/DockerDesktop/resources/bin')
)
$env:Path += ';' + ($dockerDirs -join ';')
if (!(Get-Command docker.exe -ErrorAction SilentlyContinue)) {
    if (!(Get-Command winget.exe -ErrorAction SilentlyContinue)) {
        throw 'WinGet is missing. Install or update Microsoft App Installer, then rerun this setup.'
    }
    if (!(Read-Probe 'wsl.exe' @('--version'))) {
        Write-Host 'Preparing WSL 2 for Docker Desktop...'
        wsl.exe --install --no-distribution
        if ($LASTEXITCODE -eq 3010) {
            throw 'Windows requires a reboot after enabling WSL 2. Reboot and rerun setup.ps1.'
        }
        if ($LASTEXITCODE) { throw 'WSL 2 installation failed. Run setup as Administrator and check Windows virtualization settings.' }
    }
    Run winget @('install','--exact','--id','Docker.DockerDesktop','--accept-source-agreements','--accept-package-agreements')
    if (!(Get-Command docker.exe -ErrorAction SilentlyContinue)) {
        throw 'Docker Desktop installation finished but docker.exe is unavailable. Reboot if requested, then rerun setup.ps1.'
    }
}
$engineArgs = @('info','--format','{{.OSType}}/{{.Architecture}}')
$engine = Read-Probe 'docker.exe' $engineArgs
if (!$engine) {
    Write-Host 'Starting Docker Desktop and waiting for Docker Engine...'
    Run docker @('desktop','start','--timeout','120')
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        $engine = Read-Probe 'docker.exe' $engineArgs
        if ($engine) { break }
        Start-Sleep -Seconds 2
    }
    if (!$engine) {
        throw 'Docker Desktop started but Docker Engine did not respond. Check Docker Desktop for a first-run prompt, pending reboot, or WSL/virtualization error.'
    }
}
if ($engine -notin @('linux/x86_64','linux/amd64')) {
    throw "Docker Engine reported $engine. C12 requires the Linux AMD64 engine."
}
$miniDir = Join-Path $env:LOCALAPPDATA 'Programs/Kubernetes/Minikube'
$kubeDir = Join-Path $env:LOCALAPPDATA 'Programs/Kubernetes/kubectl-1.37.0'
New-Item -ItemType Directory -Force $miniDir,$kubeDir,'secrets' | Out-Null
function Install-Checked($url, $path, $checksumUrl) {
    $expected = ((Invoke-RestMethod $checksumUrl).Trim() -split '\s+')[0]
    if ($expected -notmatch '^[a-fA-F0-9]{64}$') { throw 'Invalid upstream checksum.' }
    if ((Test-Path $path) -and (Get-FileHash $path).Hash -eq $expected) { return }
    try {
        Invoke-WebRequest -UseBasicParsing $url -OutFile "$path.download"
        if ((Get-FileHash "$path.download").Hash -ne $expected) { throw "Checksum mismatch for $path" }
        Move-Item -LiteralPath "$path.download" -Destination $path -Force
    } finally {
        if (Test-Path "$path.download") { Remove-Item -LiteralPath "$path.download" }
    }
}
$minikube = Join-Path $miniDir 'minikube.exe'
$kubectl = Join-Path $kubeDir 'kubectl.exe'
$miniUrl = 'https://github.com/kubernetes/minikube/releases/download/v1.39.0/minikube-windows-amd64.exe'
$kubeUrl = 'https://dl.k8s.io/release/v1.37.0/bin/windows/amd64/kubectl.exe'
Install-Checked $miniUrl $minikube "$miniUrl.sha256"
Install-Checked $kubeUrl $kubectl "$kubeUrl.sha256"
$userPath = [Environment]::GetEnvironmentVariable('Path','User')
if (($userPath -split ';') -notcontains $miniDir) {
    [Environment]::SetEnvironmentVariable('Path', "$miniDir;$userPath", 'User')
}
$env:Path = "$miniDir;$kubeDir;$env:Path"
if (!(Test-Path '.env')) { Copy-Item .env.example .env }
Run $minikube @('start','-p','minikube','--driver=docker','--kubernetes-version=v1.37.0')
Run $kubectl @('--context=minikube','wait','--for=condition=Ready','node/minikube','--timeout=300s')
$loaded = Run $minikube @('image','ls','-p','minikube')
foreach ($image in 'mysql:8.4','quay.io/minio/aistor/minio:latest') {
    if ($loaded -contains $image -or $loaded -contains "docker.io/library/$image") { continue }
    Run docker @('pull','--platform','linux/amd64',$image)
    Run $minikube @('image','load','-p','minikube',$image)
}
