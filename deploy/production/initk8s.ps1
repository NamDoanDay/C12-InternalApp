. "$PSScriptRoot/release.ps1"
Set-Location $PSScriptRoot
$pointer = "${repository}:frontend-production"
Write-Host 'Checking the published release before changing Kubernetes resources.'
Run docker @('buildx','imagetools','inspect',$pointer) | Out-Null
$config = @{}
foreach ($line in Get-Content -LiteralPath '.env') {
    if ($line -match '^\s*(#|$)') { continue }
    if ($line -notmatch '^([A-Z_][A-Z0-9_]*)=(.*)$' -or $config.ContainsKey($Matches[1])) { throw 'Use one plain KEY=value per line in .env.' }
    $config[$Matches[1]] = $Matches[2]
}
$secretKeys = 'MYSQL_PASSWORD','MYSQL_ROOT_PASSWORD','JWT_SECRET','MINIO_ROOT_USER','MINIO_ROOT_PASSWORD','MINIO_ACCESS_KEY','MINIO_SECRET_KEY'
foreach ($key in $secretKeys) {
    if ($config[$key] -notmatch '^\S+$') { throw "Set $key in .env." }
}
if ($config.JWT_SECRET.Length -lt 32) { throw 'JWT_SECRET must have at least 32 characters in .env.' }
foreach ($key in 'MINIO_ROOT_PASSWORD','MINIO_SECRET_KEY') {
    if ($config[$key].Length -lt 8) { throw "$key must have at least 8 characters in .env." }
}
if ($config.MINIO_ROOT_USER -eq $config.MINIO_ACCESS_KEY) { throw 'MINIO_ACCESS_KEY must be different from MINIO_ROOT_USER in .env.' }
if ($config.FILE_STORAGE_PROVIDER -ne 'minio' -or $config.MINIO_ENDPOINT -ne 'http://minio:9000') { throw 'Use MinIO through the internal service.' }
if ($config.MINIO_BUCKET -notmatch '^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$') { throw 'Invalid bucket name.' }
foreach ($key in 'MYSQL_DATABASE','MYSQL_USER') {
    if ($config[$key] -notmatch '^[a-zA-Z0-9_]+$') { throw "Invalid $key." }
}
if ($config.COOKIE_SECURE -cnotmatch '^(true|false)$') { throw 'Set COOKIE_SECURE=true for HTTPS or false for the local HTTP test.' }
foreach ($file in 'admin_password','minio.license') {
    if (!(Test-Path -LiteralPath "secrets/$file" -PathType Leaf) -or (Get-Item "secrets/$file").Length -eq 0) { throw "Missing secrets/$file." }
}
K wait --for=condition=Ready node/minikube --timeout=60s
K apply -f k8s/namespace.yaml
function Create-Secret($name, $pairs) {
    $values = @{}
    foreach ($pair in $pairs.GetEnumerator()) {
        $values[$pair.Key] = [Convert]::ToBase64String($pair.Value)
    }
    $template = @{ apiVersion='v1'; kind='Secret'; metadata=@{name=$name}; type='Opaque'; data=$values } | ConvertTo-Json -Depth 5 -Compress
    $existing = K get secret $name --ignore-not-found -o json
    if ($existing) {
        $stored = $existing | ConvertFrom-Json
        foreach ($key in $values.Keys) {
            if ($stored.data.$key -cne $values[$key]) { throw "Existing $name differs. Use a coordinated rotation for this deployment." }
        }
        return
    }
    $template | & $kubectl --context=minikube -n c12 create -f -
    if ($LASTEXITCODE) { throw "Could not create $name." }
}
$runtime = @{}
foreach ($key in $secretKeys) { $runtime[$key] = [Text.Encoding]::UTF8.GetBytes($config[$key]) }
Create-Secret 'c12-runtime-secrets' $runtime
Create-Secret 'c12-admin-secret' @{admin_password=[IO.File]::ReadAllBytes((Resolve-Path 'secrets/admin_password').Path)}
Create-Secret 'c12-minio-license' @{'minio.license'=[IO.File]::ReadAllBytes((Resolve-Path 'secrets/minio.license').Path)}

$manifest = Get-Content -Raw k8s/configmap.yaml
foreach ($key in 'MYSQL_DATABASE','MYSQL_USER','MINIO_BUCKET','COOKIE_SECURE') {
    $manifest = $manifest -replace "(?m)^  ${key}: .*$", ('  {0}: "{1}"' -f $key,$config[$key])
}
$existing = K get configmap c12-app-config --ignore-not-found -o json
if ($existing) {
    $current = ($existing | ConvertFrom-Json).data
    foreach ($key in 'MYSQL_DATABASE','MYSQL_USER','MINIO_BUCKET','COOKIE_SECURE') {
        if ($current.$key -cne $config[$key]) { throw "Existing $key differs. Change this deployment setting during maintenance." }
    }
}
Apply-Manifest $manifest
K apply -f k8s/data.yaml
K rollout status statefulset/c12-mysql --timeout=300s
K rollout status statefulset/c12-minio --timeout=300s
K apply -f k8s/minio-bootstrap.yaml
K wait --for=condition=complete job/c12-minio-bootstrap-v1 --timeout=240s
Deploy-Release
K exec deployment/c12-backend '--' node --input-type=module -e "import { Client } from 'minio'; const url = new URL(process.env.MINIO_ENDPOINT); const s3 = new Client({endPoint:url.hostname,port:Number(url.port),useSSL:false,region:'us-east-1',accessKey:process.env.MINIO_ACCESS_KEY,secretKey:process.env.MINIO_SECRET_KEY}); try { if (!await s3.bucketExists(process.env.MINIO_BUCKET)) process.exit(1); } catch { process.exit(1); }"
K get 'pods,services,pvc'
Write-Host "Storage: $($config.FILE_STORAGE_PROVIDER) $($config.MINIO_ENDPOINT) $($config.MINIO_BUCKET)"
