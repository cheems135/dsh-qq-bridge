param([string]$q = '3769580144')

$ErrorActionPreference = 'Stop'
$exe = $env:DSH_QQ_CLIENT_EXE
if ([string]::IsNullOrWhiteSpace($exe)) { $exe = Join-Path $PSScriptRoot 'qq-client\QQ.exe' }
if (!(Test-Path -LiteralPath $exe)) {
  throw "找不到桥接 QQ 客户端：$exe"
}
$work = $PSScriptRoot
$data = $env:DSH_QQ_CLIENT_DATA
$argLine = '--enable-logging -q ' + $q
if (![string]::IsNullOrWhiteSpace($data)) {
  New-Item -ItemType Directory -Force -Path $data | Out-Null
  $argLine = '--user-data-dir="' + $data + '" ' + $argLine
}
Start-Process -FilePath $exe -ArgumentList $argLine -WorkingDirectory $work
