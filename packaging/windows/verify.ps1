param([Parameter(Mandatory)][string]$Archive)
$ErrorActionPreference = 'Stop'
$expected = (Get-Content "$Archive.sha256" -Raw).Split(' ')[0]
if ((Get-FileHash $Archive -Algorithm SHA256).Hash -ne $expected) { throw 'Unexpected archive hash' }
$dir = Join-Path ([IO.Path]::GetTempPath()) ("aislop distribution " + [guid]::NewGuid())
$project = Join-Path $dir 'sample'
$previous = $env:AISLOP_NO_TELEMETRY
try {
    $env:AISLOP_NO_TELEMETRY = '1'
    Expand-Archive -LiteralPath $Archive -DestinationPath $dir
    $cli = Join-Path $dir 'aislop.exe'
    $version = & $cli --version
    if ($LASTEXITCODE -ne 0 -or $version -ne (& (Join-Path $dir 'aislop.cmd') --version)) { throw 'Launcher version mismatch' }
    if (!(Test-Path (Join-Path $dir 'aislop-mcp.exe'))) { throw 'Missing MCP executable' }
    New-Item -Path $project -ItemType Directory | Out-Null
    $file = Join-Path $project 'demo.py'
    Set-Content -Path $file -Value "import os`nanswer = 42" -Encoding ascii
    $before = & $cli scan $project --json
    if ($LASTEXITCODE -ne 1 -or ($before | ConvertFrom-Json).diagnostics.rule -notcontains 'ruff/F401') { throw 'Missing unused import' }
    & $cli fix $project --json
    if ($LASTEXITCODE -ne 0) { throw 'Fix failed' }
    $after = & $cli scan $project --json
    if ($LASTEXITCODE -ne 0 -or ($after | ConvertFrom-Json).score -ne 100) { throw 'Rescan failed' }
    if ((Get-Content $file -Raw).Trim() -ne 'answer = 42') { throw 'Unexpected edit' }
} finally {
    $env:AISLOP_NO_TELEMETRY = $previous
    if (Test-Path $dir) { Remove-Item -LiteralPath $dir -Recurse -Force }
}
