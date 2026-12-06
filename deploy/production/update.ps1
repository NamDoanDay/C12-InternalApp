. "$PSScriptRoot/release.ps1"
$lock = [Threading.Mutex]::new($false, 'Local\C12-Production-Update')
try {
    if (!$lock.WaitOne(0)) { exit 0 }
    try {
        if (!(K get deployment c12-backend --ignore-not-found -o name)) { throw 'Run initk8s.ps1 first.' }
        Deploy-Release
    } finally { $lock.ReleaseMutex() }
} finally { $lock.Dispose() }
