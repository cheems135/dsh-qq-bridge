param([string]$Account,[Parameter(Mandatory=$true)][string]$NapcatDir,[string]$LaunchRecord='', [ValidateSet('Console','Hide','Show')][string]$Mode='Console')
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class NapcatConsoleWindows {
 public delegate bool WindowCallback(IntPtr h, IntPtr p);
 [DllImport("user32.dll")] public static extern bool EnumWindows(WindowCallback callback, IntPtr p);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder name, int count);
 [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int state);
 [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextLength(IntPtr h);
}
'@
if($Mode -ne 'Console'){
 $bridgeExe=[IO.Path]::GetFullPath((Join-Path $NapcatDir 'qq-client\QQ.exe'))
 $bridgeProcesses=@(Get-Process -Name 'QQ' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $bridgeExe })
 $bridgeByPid=@{}
 foreach($p in $bridgeProcesses){$bridgeByPid[[uint32]$p.Id]=$p}
 $script:bridgeWindows=[Collections.Generic.List[IntPtr]]::new()
 $windowCallback=[NapcatConsoleWindows+WindowCallback]{param($window,$unused)
  [uint32]$pidAtScan=0;[void][NapcatConsoleWindows]::GetWindowThreadProcessId($window,[ref]$pidAtScan)
  if(!$bridgeByPid.ContainsKey($pidAtScan)){return $true}
  $winClass=[Text.StringBuilder]::new(128);[void][NapcatConsoleWindows]::GetClassName($window,$winClass,128)
  if($winClass.ToString() -ne 'Chrome_WidgetWin_1' -or [NapcatConsoleWindows]::GetWindow($window,4) -ne [IntPtr]::Zero){return $true}
  if($Mode -eq 'Show' -and [NapcatConsoleWindows]::GetWindowTextLength($window) -eq 0){return $true}
  if($bridgeByPid[$pidAtScan].HasExited){return $true}
  $script:bridgeWindows.Add($window)
  if([NapcatConsoleWindows]::IsWindowVisible($window) -ne ($Mode -eq 'Show')){
   [void][NapcatConsoleWindows]::ShowWindowAsync($window,$(if($Mode -eq 'Show'){4}else{0}))
  }
  return $true
 }
 [void][NapcatConsoleWindows]::EnumWindows($windowCallback,[IntPtr]::Zero)
 if($script:bridgeWindows.Count){Start-Sleep -Milliseconds 200}
 $visible=@($script:bridgeWindows | Where-Object { [NapcatConsoleWindows]::IsWindowVisible($_) }).Count
 @{matchedProcesses=$bridgeByPid.Count;windows=$script:bridgeWindows.Count;visible=$visible}|ConvertTo-Json -Compress
 return
}
if($Account -notmatch '^\d{5,12}$'){throw 'Invalid QQ account for console lookup'}
$napcatAll=@(Get-CimInstance Win32_Process)
$napcatPattern='(?:^|\s)(?:-q|--qq)\s+"?'+$Account+'"?(?=\s|$)'
$napcatRoots=@($napcatAll | Where-Object { $_.Name -in @('cmd.exe','powershell.exe','NapCatWinBootMain.exe') -and $_.CommandLine -match $napcatPattern -and $_.CommandLine.IndexOf($NapcatDir,[StringComparison]::OrdinalIgnoreCase) -ge 0 })
$napcatIds=[Collections.Generic.HashSet[uint32]]::new()
foreach($napcatProcess in $napcatRoots){[void]$napcatIds.Add($napcatProcess.ProcessId)}
if($LaunchRecord -and (Test-Path -LiteralPath $LaunchRecord)){
 $napcatRecord=Get-Content -LiteralPath $LaunchRecord -Raw | ConvertFrom-Json
 foreach($napcatProcess in $napcatAll){if($napcatRecord.qq -eq $Account -and $napcatProcess.Name -eq 'QQ.exe' -and $napcatProcess.ProcessId -eq $napcatRecord.pid -and $napcatProcess.ExecutablePath -eq $napcatRecord.exe -and $napcatProcess.CreationDate.ToUniversalTime().Ticks.ToString() -eq $napcatRecord.createdTicks){[void]$napcatIds.Add($napcatProcess.ProcessId)}}
}
do {$napcatChanged=$false;foreach($napcatProcess in $napcatAll){if($napcatIds.Contains($napcatProcess.ParentProcessId) -and $napcatIds.Add($napcatProcess.ProcessId)){$napcatChanged=$true}}} while($napcatChanged)
$script:napcatHidden=0
$script:napcatRemaining=0
$napcatCallback=[NapcatConsoleWindows+WindowCallback]{param($window,$unused)
 [uint32]$windowProcess=0;[void][NapcatConsoleWindows]::GetWindowThreadProcessId($window,[ref]$windowProcess)
 if($napcatIds.Contains($windowProcess) -and [NapcatConsoleWindows]::IsWindowVisible($window)){
  $windowClass=[Text.StringBuilder]::new(128);[void][NapcatConsoleWindows]::GetClassName($window,$windowClass,128)
  if($windowClass.ToString() -eq 'ConsoleWindowClass'){[void][NapcatConsoleWindows]::ShowWindowAsync($window,0);$script:napcatHidden++;if([NapcatConsoleWindows]::IsWindowVisible($window)){$script:napcatRemaining++}}
 }
 return $true
}
[void][NapcatConsoleWindows]::EnumWindows($napcatCallback,[IntPtr]::Zero)
@{hidden=$script:napcatHidden;visibleAfterHide=$script:napcatRemaining;matchedProcesses=$napcatIds.Count}|ConvertTo-Json -Compress
