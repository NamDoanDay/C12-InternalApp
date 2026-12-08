$ErrorActionPreference = 'Stop'
$productionDir = $PSScriptRoot
$kubectl = Join-Path $env:LOCALAPPDATA 'Programs/Kubernetes/kubectl-1.37.0/kubectl.exe'
$minikube = Join-Path $env:LOCALAPPDATA 'Programs/Kubernetes/Minikube/minikube.exe'
$env:Path += ";$env:ProgramFiles\Docker\Docker\resources\bin;$env:LOCALAPPDATA\Programs\DockerDesktop\resources\bin"
$repository = 'docker.io/dtntq1/c12-internalapp-release'
function Run($exe, [string[]]$arguments) {
    & $exe @arguments
    if ($LASTEXITCODE) { throw "$exe failed ($LASTEXITCODE)." }
}
function K {
    Run $kubectl (@('--context=minikube','-n','c12') + $args)
}
function Apply-Manifest($manifest) {
    $manifest | & $kubectl --context=minikube -n c12 apply -f -
    if ($LASTEXITCODE) { throw 'Manifest apply failed.' }
}
function Deploy-Release {
    $pointer = "${repository}:frontend-production"
    try {
        Run docker @('pull','--platform','linux/amd64',$pointer)
    } catch {
        throw "Cannot pull $pointer. Verify Docker Hub login and read access, then check that Publish C12 production completed successfully. $($_.Exception.Message)"
    }
    $pointerInfo = (Run docker @('image','inspect',$pointer) | Out-String | ConvertFrom-Json)
    $release = $pointerInfo[0].Config.Labels.'io.c12.release'
    if ($release -notmatch '^[0-9a-f]{40}-[0-9]+-[0-9]+$') { throw 'Invalid production release ID.' }
    $backend = "${repository}:backend-$release"
    $frontend = "${repository}:frontend-$release"
    $deployments = K get deployments -l 'app.kubernetes.io/part-of=c12-internalapp' -o json | Out-String | ConvertFrom-Json
    $images = @($deployments.items | ForEach-Object { $_.spec.template.spec.containers[0].image })
    if ($images -contains $backend -and $images -contains $frontend) {
        K rollout status deployment/c12-backend --timeout=300s
        K rollout status deployment/c12-frontend --timeout=300s
        return
    }
    foreach ($image in $backend,$frontend) {
        Run docker @('pull','--platform','linux/amd64',$image)
        $metadata = (Run docker @('image','inspect',$image) | Out-String | ConvertFrom-Json)[0]
        if ($metadata.Os -ne 'linux' -or $metadata.Architecture -ne 'amd64' -or $metadata.Config.Labels.'io.c12.release' -ne $release) { throw 'Unexpected architecture or release ID.' }
        Run $minikube @('image','load','--overwrite=true','-p','minikube',$image)
    }
    $manifest = Get-Content -Raw (Join-Path $productionDir 'k8s/apps.yaml')
    Set-AppImage 'backend' $backend $manifest
    K rollout status deployment/c12-backend --timeout=300s
    Set-AppImage 'frontend' $frontend $manifest
    K rollout status deployment/c12-frontend --timeout=300s
}
function Set-AppImage($component, $image, $manifest) {
    $documents = $manifest -split '(?m)^---\s*$'
    $selected = $documents | Where-Object { $_ -match "(?m)^  name: (c12-)?$component\s*$" }
    $placeholder = "C12_$($component.ToUpperInvariant())_IMAGE"
    $content = $selected -join "`n---`n"
    if ($selected.Count -ne 2 -or !$content.Contains($placeholder)) { throw "Invalid $component deployment template." }
    Apply-Manifest ($content.Replace($placeholder, $image))
}
