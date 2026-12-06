$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
function Run($exe, [string[]]$arguments) {
    & $exe @arguments
    if ($LASTEXITCODE) { throw "$exe failed ($LASTEXITCODE)." }
}
if (!(Get-Command docker -ErrorAction SilentlyContinue) -and !(Test-Path "$env:ProgramFiles/Docker/Docker/resources/bin/docker.exe")) {
    Run winget @('install','--exact','--id','Docker.DockerDesktop','--accept-source-agreements','--accept-package-agreements')
    throw 'Open Docker Desktop, complete initialization or reboot, then rerun setup.ps1.'
}
$env:Path += ";$env:ProgramFiles\Docker\Docker\resources\bin"
if ((docker info --format '{{.OSType}}/{{.Architecture}}') -ne 'linux/x86_64') {
    throw 'Start Docker Desktop in Linux/AMD64 mode, then rerun setup.ps1.'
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
$env:Path = "$miniDir;$env:Path"
if (!(Test-Path '.env')) { Copy-Item .env.example .env }
Run $minikube @('start','-p','minikube','--driver=docker','--kubernetes-version=v1.37.0')
Run $kubectl @('--context=minikube','wait','--for=condition=Ready','node/minikube','--timeout=300s')
$loaded = Run $minikube @('image','ls','-p','minikube')
foreach ($image in 'mysql:8.4','quay.io/minio/aistor/minio:latest') {
    if ($loaded -contains $image -or $loaded -contains "docker.io/library/$image") { continue }
    Run docker @('pull','--platform','linux/amd64',$image)
    Run $minikube @('image','load','-p','minikube',$image)
}
