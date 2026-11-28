# 手动按 NapCat 的方式注入启动 QQ（用于验证 hook 是否能工作）
# 不改任何 QQ 文件，只是以注入参数启动 launcher。
#
# 使用前设置环境变量：
#   NAPCAT_DIR        NapCat 安装目录
#   NAPCAT_QQ         机器人 QQ 号（仅本地运行，不写入仓库）
#   NAPCAT_QQ_ROOT    QQNT 安装目录（可选；不填则从常见位置查找）
#   NAPCAT_QQ_VERSION QQNT 内核目录名（默认 9.9.36-53644）
param(
  [string]$NapCatDir = $env:NAPCAT_DIR,
  [string]$QQAccount = $env:NAPCAT_QQ,
  [string]$QQRoot = $env:NAPCAT_QQ_ROOT,
  [string]$QQVersion = '9.9.36-53644'
)
$ErrorActionPreference = 'Stop'
if (-not $NapCatDir) { throw '请设置 NAPCAT_DIR 指向 NapCat 安装目录' }
if ($QQAccount -notmatch '^\d{5,12}$') { throw '请设置 NAPCAT_QQ 为 5-12 位机器人 QQ 号' }

$env:NAPCAT_PATCH_PACKAGE = Join-Path $NapCatDir 'qqnt.json'
$env:NAPCAT_LOAD_PATH     = Join-Path $NapCatDir 'loadNapCat.js'
$env:NAPCAT_INJECT_PATH   = Join-Path $NapCatDir 'NapCatWinBootHook.dll'
$env:NAPCAT_LAUNCHER_PATH = Join-Path $NapCatDir 'NapCatWinBootMain.exe'
$env:NAPCAT_MAIN_PATH     = Join-Path $NapCatDir 'napcat.mjs'

$roots = @()
if ($QQRoot) { $roots += $QQRoot }
$roots += @(
  'C:\Program Files\Tencent\QQNT',
  'C:\Program Files (x86)\Tencent\QQNT',
  'D:\QQNT'
)
$qq = $null
foreach ($root in $roots) {
  if (-not (Test-Path -LiteralPath $root)) { continue }
  $candidate = Get-ChildItem -LiteralPath $root -Directory -ErrorAction SilentlyContinue |
    Where-Object { Test-Path (Join-Path $_.FullName "versions\$QQVersion\QQNT.dll") } |
    Select-Object -First 1
  if ($candidate) { $qq = $candidate; break }
}
if (-not $qq) { throw "没有找到带 $QQVersion 内核的 QQ 目录；请设置 NAPCAT_QQ_ROOT" }

$qqExe = Join-Path $qq.FullName 'QQ.exe'
$core  = Join-Path $qq.FullName "versions\$QQVersion\QQNT.dll"
Write-Output ("QQ_EXE=" + $qqExe)
Write-Output ("CORE=" + $core)

Start-Process -FilePath (Join-Path $NapCatDir 'NapCatWinBootMain.exe') `
  -ArgumentList @($qqExe, (Join-Path $NapCatDir 'NapCatWinBootHook.dll'), '-q', $QQAccount) `
  -WorkingDirectory $NapCatDir
Write-Output 'LAUNCHED'
