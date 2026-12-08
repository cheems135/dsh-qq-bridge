import fs from 'node:fs';
import path from 'node:path';
import {execFile,spawn,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {createDesktopStartupHealth} from './desktop-startup-health.js';
import {ensureLegacySilkDuration} from './napcat-audio-compat.js';

const qqBuildPattern=/^\d{1,4}(?:\.\d{1,5}){2}[.-]\d{1,9}$/;
const qqClientFolder='qq-client';
const qqClientDataFolder='qq-client-data';
const qqClientInjectionFiles=Object.freeze(['winmm.dll','snowcat-boot.js']);

function winRelative(parent,child){
 try{
  const value=path.win32.relative(parent,child);
  return value && !value.startsWith('..') && !path.win32.isAbsolute(value) ? value : '';
 }catch{return '';}
}

function isBridgePath(dir,file){
 return !!winRelative(dir,file);
}

function versionParts(value){
 const match=String(value||'').match(/(\d+)\.(\d+)\.(\d+)(?:[.-](\d+))?/);
 return match ? match.slice(1).map(Number) : [];
}

function compareBuilds(a,b){
 const left=versionParts(a),right=versionParts(b);
 for(let i=0;i<Math.max(left.length,right.length);i++){
  const delta=(left[i]||0)-(right[i]||0);
  if(delta)return delta;
 }
 return 0;
}

function readClientBuild(root,io=fs){
 try{
  const config=JSON.parse(String(io.readFileSync(path.join(root,'versions','config.json'),'utf8')).replace(/^\uFEFF/,''));
  return qqBuildPattern.test(config?.curVersion) ? config.curVersion : '';
 }catch{return '';}
}

function hasClientInjection(root,io=fs){
 return io.existsSync(path.join(root,'winmm.dll')) && io.existsSync(path.join(root,'napcat.mjs'));
}

function readRunningQQPaths(run=spawnSync){
 const script=String.raw`
  [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
  Get-CimInstance Win32_Process -Filter "Name='QQ.exe'" |
    Where-Object { $_.ExecutablePath } |
    Select-Object -ExpandProperty ExecutablePath -Unique |
    ConvertTo-Json -Compress
 `;
 const result=run('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-Command',script],{
  windowsHide:true,encoding:'utf8',timeout:5000,
 });
 if(result.status!==0)return [];
 try{
  const value=JSON.parse(String(result.stdout||'[]').trim()||'[]');
  return (Array.isArray(value)?value:[value]).map(String).filter(Boolean);
 }catch{return [];}
}

function readDesktopShortcutQQPaths(run=spawnSync){
 if(process.platform!=='win32')return [];
 const script=String.raw`
  [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
  $ws=New-Object -ComObject WScript.Shell
  $out=@()
  foreach($dir in @([Environment]::GetFolderPath('Desktop'),[Environment]::GetFolderPath('CommonDesktopDirectory'))){
    if(!(Test-Path -LiteralPath $dir)){continue}
    Get-ChildItem -LiteralPath $dir -Filter *.lnk -ErrorAction SilentlyContinue | ForEach-Object {
      try{
        $link=$ws.CreateShortcut($_.FullName)
        if($link.TargetPath -and $link.TargetPath -match '(?i)QQ\.exe$'){$out+=$link.TargetPath}
      }catch{}
    }
  }
  @($out)|ConvertTo-Json -Compress
 `;
 const result=run('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-Command',script],{
  windowsHide:true,encoding:'utf8',timeout:8000,
 });
 if(result.status!==0)return [];
 try{
  const value=JSON.parse(String(result.stdout||'[]').trim()||'[]');
  return (Array.isArray(value)?value:[value]).map(String).filter(Boolean);
 }catch{return [];}
}

function desktopQQCandidates(options={},dir='',run=spawnSync,exists=fs.existsSync){
 const values=[];
 const add=value=>{ if(typeof value==='string'&&value.trim())values.push(value.trim()); };
 for(const file of readRunningQQPaths(run))add(file);
 try{ add(options.getQQPath?.()); }catch{}
 add(readRegisteredQQPath(run,exists));
 for(const file of readDesktopShortcutQQPaths(run))add(file);
 const programFiles=process.env.ProgramFiles||'C:\\Program Files';
 const programFilesX86=process.env['ProgramFiles(x86)']||'C:\\Program Files (x86)';
 const localPrograms=path.win32.join(process.env.LOCALAPPDATA||'', 'Programs','Tencent','QQ');
 add(path.win32.join(programFiles,'Tencent','QQNT','QQ.exe'));
 add(path.win32.join(programFilesX86,'Tencent','QQNT','QQ.exe'));
 add(path.win32.join(localPrograms,'QQ.exe'));
 return [...new Set(values)].filter(file=>{
  if(!path.win32.isAbsolute(file)||path.win32.basename(file).toLowerCase()!=='qq.exe'||!exists(file))return false;
  return !isBridgePath(dir,file);
 });
}

export function selectDesktopQQClient({options={},dir='',run=spawnSync,exists=fs.existsSync,io=fs}={}){
 const running=new Set(readRunningQQPaths(run).map(file=>path.win32.normalize(file)));
 const candidates=desktopQQCandidates(options,dir,run,exists).map(file=>{
  const build=readClientBuild(path.win32.dirname(file),io);
  return {file,build,injected:hasClientInjection(path.win32.dirname(file),io),running:running.has(path.win32.normalize(file))};
 });
 const usable=candidates.filter(item=>!item.injected||!candidates.some(other=>!other.injected));
 let best=null;
 for(const item of usable){
  if(!best)best=item;
  else{
   const buildDelta=compareBuilds(item.build,best.build);
   const rank=Number(item.injected)-Number(best.injected);
   const runningRank=Number(item.running)-Number(best.running);
   if(buildDelta>0||(buildDelta===0&&(rank<0||(rank===0&&runningRank>0))))best=item;
  }
 }
 return best?.file||'';
}

function copyQQClientFilter(source){
 const skippedDirs=new Set(['cache','logs','data',qqClientDataFolder]);
 const skippedFiles=new Set(['winmm.dll','napcat.mjs','snowcat-boot.js','launch-qq.ps1','snowcat-launch.bat','launcher.bat','launcher-user.bat','qq-run.log','nc-boot.log','debug.log','beacon_report.log','guild1.db','guild1.db-shm','guild1.db-wal']);
 return file=>{
  const name=path.win32.basename(file).toLowerCase();
  if(skippedFiles.has(name)||skippedDirs.has(name))return false;
  try{
   if(fs.statSync(file).isDirectory()&&skippedDirs.has(name))return false;
  }catch{}
  return true;
 };
}

function installQQClientInjection(dir,target,io=fs){
 for(const name of qqClientInjectionFiles){
  const from=path.join(dir,name),to=path.join(target,name);
  if(!io.existsSync(from))throw Error('桥接缺少 NapCat 注入文件：'+name);
  if(io.existsSync(to)){
   try{
    const source=io.readFileSync(from),current=io.readFileSync(to);
    if(source.length===current.length&&source.equals(current))continue;
   }catch{}
  }
  io.mkdirSync(path.dirname(to),{recursive:true});
  io.writeFileSync(to,io.readFileSync(from));
 }
}

function isLowIntegrity(target,run=spawnSync){
 if(process.platform!=='win32')return false;
 const inspect=run('icacls',[target],{windowsHide:true,encoding:'utf8',timeout:5000});
 if(inspect.status!==0)return false;
 return /Low Mandatory Level|低.*强制|低.*完整/i.test(String(inspect.stdout||''));
}

function ensureClientIntegrity(target,run=spawnSync){
 if(!isLowIntegrity(target,run))return;
 const set=run('icacls',[target,'/setintegritylevel','(OI)(CI)M'],{windowsHide:true,encoding:'utf8',timeout:15000});
 if(set.status!==0)throw Error('设置桥接客户端完整性级别失败：'+String(set.stderr||set.stdout||'').trim());
}

async function copyQQClient({source,target,dir,io=fs,copyImpl=fs.promises.cp,run=spawnSync}){
 const sourceRoot=path.win32.dirname(source);
 try{
  io.rmSync(target,{recursive:true,force:true});
  io.mkdirSync(target,{recursive:true});
  ensureClientIntegrity(target,run);
  await copyImpl(sourceRoot,target,{recursive:true,force:true,filter:copyQQClientFilter(sourceRoot)});
  installQQClientInjection(dir,target,io);
 }catch(error){
  throw Error('复制桌面QQ客户端失败：'+(error?.message||error));
 }
}

export async function prepareBridgeQQClient({dir,options={},io=fs,run=spawnSync,exists=fs.existsSync,copyImpl=fs.promises.cp}={}){
 if(!dir)throw Error('缺少 QQ 桥接保存目录');
 const targetRoot=path.join(dir,qqClientFolder),targetExe=path.join(targetRoot,'QQ.exe');
 const fallback=()=>{try{return options.getQQPath?.()||'';}catch{return '';}};
 const source=selectDesktopQQClient({options,dir,run,exists,io});
 if(!source){
  return {path:fallback(),source:'',target:targetRoot,copied:false,reason:'no-desktop-client'};
 }
 if(isBridgePath(dir,source)){
  const bundled=path.join(dir,'QQ.exe');
  return {path:exists(bundled)?bundled:targetExe,source,target:targetRoot,copied:false,reason:'bundled-client'};
 }
 const sourceBuild=readClientBuild(path.win32.dirname(source),io),targetBuild=readClientBuild(targetRoot,io);
 const needsCopy=!exists(targetExe)||!sourceBuild||!targetBuild||compareBuilds(sourceBuild,targetBuild)>0||isLowIntegrity(targetRoot,run);
 if(needsCopy)await copyQQClient({source,target:targetRoot,dir,io,copyImpl,run});
 else installQQClientInjection(dir,targetRoot,io);
 return {path:targetExe,source,target:targetRoot,copied:needsCopy,reason:needsCopy?'copied':'current'};
}

function loopbackAddress(address) {
 const normalized=String(address||'').toLowerCase().replace(/^::ffff:/,'');
 return normalized==='127.0.0.1'||normalized==='::1' ? normalized : '';
}

function inspectQQProcess(lines, env) {
 const script=["$ErrorActionPreference='Stop'","[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)",...lines,
  "if($owner.ProcessName -ine 'QQ'){return}",
  "$start=$owner.StartTime; $exe=$owner.Path",
  "$cores=@($owner.Modules | Where-Object { $_.ModuleName -ieq 'QQNT.dll' } | Select-Object -ExpandProperty FileName -Unique)",
  "if($cores.Count -ne 1 -or !$exe -or (Get-Process -Id $owner.Id).StartTime -ne $start){return}",
  "[pscustomobject]@{exe=$exe;module=$cores[0];startedAt=([DateTimeOffset]$start).ToUnixTimeMilliseconds()} | ConvertTo-Json -Compress",
 ].join('\n');
 return new Promise(resolve=>execFile('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-Command',script],{
  windowsHide:true,timeout:6000,encoding:'utf8',env:{...process.env,...env},
 },(error,output)=>{
  try{resolve(error||!output.trim()?null:JSON.parse(output));}catch{resolve(null);}
 }));
}

function readEstablishedQQProcess({clientPort,serverPort,clientAddress,serverAddress}) {
 return inspectQQProcess([
  "function Address([string]$value) { $ip=[Net.IPAddress]::Parse($value); if($ip.IsIPv4MappedToIPv6){$ip=$ip.MapToIPv4()}; $ip.ToString() }",
  "$peers=@(Get-NetTCPConnection -LocalPort ([uint16]$env:DSH_QQ_SERVER_PORT) -RemotePort ([uint16]$env:DSH_QQ_CLIENT_PORT) -State Established | Where-Object { (Address $_.LocalAddress) -eq $env:DSH_QQ_SERVER_ADDRESS -and (Address $_.RemoteAddress) -eq $env:DSH_QQ_CLIENT_ADDRESS })",
  "if($peers.Count -ne 1){return}",
  "$owner=Get-Process -Id $peers[0].OwningProcess",
 ],{DSH_QQ_CLIENT_PORT:String(clientPort),DSH_QQ_SERVER_PORT:String(serverPort),
  DSH_QQ_CLIENT_ADDRESS:clientAddress,DSH_QQ_SERVER_ADDRESS:serverAddress});
}

function parseQQRuntime(observation) {
 const {exe,module,startedAt}=observation||{};
 if(typeof exe!=='string'||typeof module!=='string'||!path.win32.isAbsolute(exe)||!path.win32.isAbsolute(module)||
    path.win32.basename(exe).toLowerCase()!=='qq.exe'||
    !Number.isSafeInteger(startedAt)||startedAt<=0)return null;
 const versions=path.win32.join(path.win32.dirname(exe),'versions');
 const [coreVersion,file,...rest]=path.win32.relative(versions,module).split(path.win32.sep);
 if(!qqBuildPattern.test(coreVersion)||file?.toLowerCase()!=='qqnt.dll'||rest.length)return null;
 return {coreVersion,startedAt};
}

export async function readQQConnectionRuntime(socket, connectedAt, inspect=readEstablishedQQProcess) {
 const clientAddress=loopbackAddress(socket?.localAddress),serverAddress=loopbackAddress(socket?.remoteAddress);
 const clientPort=socket?.localPort,serverPort=socket?.remotePort;
 if(!clientAddress||!serverAddress||!Number.isSafeInteger(connectedAt)||connectedAt<=0||
    ![clientPort,serverPort].every(port=>Number.isInteger(port)&&port>0&&port<=65535))return null;
 const runtime=parseQQRuntime(await inspect({clientPort,serverPort,clientAddress,serverAddress}));
 return runtime&&runtime.startedAt<=connectedAt?runtime:null;
}

function readOwnedQQProcess(record) {
 return inspectQQProcess([
  "$pidValue=[uint32]$env:DSH_QQ_ATTEMPT_PID",
  "$meta=Get-CimInstance Win32_Process -Filter ('ProcessId='+$pidValue)",
  "if(!$meta -or $meta.Name -ine 'QQ.exe' -or $meta.ExecutablePath -ine $env:DSH_QQ_ATTEMPT_EXE -or $meta.CreationDate.ToUniversalTime().Ticks.ToString() -ne $env:DSH_QQ_ATTEMPT_TICKS){return}",
  "$owner=Get-Process -Id $pidValue",
  "if([Math]::Abs(($owner.StartTime - $meta.CreationDate).TotalMilliseconds) -gt 2){return}",
 ],{DSH_QQ_ATTEMPT_PID:String(record.pid),DSH_QQ_ATTEMPT_TICKS:record.createdTicks,DSH_QQ_ATTEMPT_EXE:record.exe});
}

export function createQQStartupRuntimeReader(readRecord, currentProfile, currentAccount, currentSetupKey, inspect=readOwnedQQProcess, onObserved) {
 let cached;
 function accountInScope(){
  try{return currentAccount();}catch{return '';}
 }
 return async function readStartupRuntime() {
  const record=readRecord(),profile=currentProfile(),account=accountInScope();
  if(!record||!account||record.qq!==account||!Number.isSafeInteger(record.pid)||record.pid<=0||
     !/^\d{10,22}$/.test(record.createdTicks||'')||typeof record.exe!=='string')return null;
  if(record.profileId===undefined ? !record.setupKey||record.setupKey!==await currentSetupKey() : record.profileId!==profile)return null;
  const key=JSON.stringify([profile,account,record.pid,record.createdTicks,record.exe]);
  if(!cached||cached.key!==key||(!cached.runtime&&Date.now()-cached.at>=12000)){
   const entry={key,at:Date.now(),runtime:null};
   entry.pending=Promise.resolve().then(()=>inspect(record)).then(parseQQRuntime).catch(()=>null).then(runtime=>entry.runtime=runtime);
   cached=entry;
  }
  const entry=cached,result=await entry.pending,newRecord=readRecord();
  if(currentProfile()!==profile||accountInScope()!==account||newRecord?.pid!==record.pid||newRecord.createdTicks!==record.createdTicks)return null;
  if(result&&!entry.logged){entry.logged=true;onObserved?.(result);}
  return result;
 };
}

export function desktopLaunchPlan({dir,qq,custom='',qqPath,qqDataDir='',env=process.env,qrOnly=false},exists=fs.existsSync){
 if(!qrOnly&&!/^\d{5,12}$/.test(String(qq)))throw Error('请先配置本机QQ账号');
 const native=path.join(dir,'NapCatWinBootMain.exe'),hook=path.join(dir,'NapCatWinBootHook.dll'),snowcat=path.join(dir,'snowcat-launch.bat');
 const qrLauncher=path.join(dir,'launch-qq.ps1');
 const userLauncher=path.join(dir,'launcher-user.bat'),legacyLauncher=path.join(dir,'launcher.bat');
 const isSnowcat=custom&&path.resolve(dir,custom).toLowerCase()===path.resolve(snowcat).toLowerCase();
 let file=custom;
 if(qrOnly&&isSnowcat)file=qrLauncher;
 if(!file){
  if(exists(native))file=native;
  else if(qrOnly)file=qrLauncher;
  else if(exists(userLauncher))file=userLauncher;
  else file=exists(snowcat)?snowcat:legacyLauncher;
 }
 if(!exists(file))throw Error('没有找到电脑NapCat启动器');
 const clientEnv={};
 if(typeof qqPath==='string'&&qqPath)clientEnv.DSH_QQ_CLIENT_EXE=qqPath;
 if(typeof qqDataDir==='string'&&qqDataDir)clientEnv.DSH_QQ_CLIENT_DATA=qqDataDir;
 const common={cwd:dir,windowsHide:true,detached:false,env:{...env,...clientEnv,NAPCAT_PATCH_PACKAGE:path.join(dir,'qqnt.json'),NAPCAT_LOAD_PATH:path.join(dir,'loadNapCat.js'),NAPCAT_INJECT_PATH:hook,NAPCAT_LAUNCHER_PATH:native,NAPCAT_MAIN_PATH:path.join(dir,'napcat.mjs')}};
 if(qrOnly){
  for(const name of Object.keys(common.env)){
   if(/^NAPCAT_QUICK_(?:ACCOUNT|PASSWORD|PASSWORD_MD5)$/i.test(name))delete common.env[name];
  }
  common.env.DSH_QQ_SCAN_ONLY='1';
 }
 const loginArgs=qrOnly?[]:['-q',String(qq)];
 if(path.basename(file).toLowerCase()==='napcatwinbootmain.exe'){
  if(!qqPath||!exists(qqPath)||!exists(hook))throw Error('没有找到本机QQ程序或NapCat注入组件');
  return{file,args:[qqPath,hook,...loginArgs],options:common};
 }
 if(/\.(?:bat|cmd)$/i.test(file))return{file:'cmd.exe',args:['/d','/s','/c','""'+file+'" '+loginArgs.join(' ')+' < nul"'],options:{...common,windowsVerbatimArguments:true}};
 if(/\.ps1$/i.test(file)){
  const flags=['-NoLogo','-NoProfile','-NonInteractive','-WindowStyle','Hidden'];
  if(qrOnly&&file===qrLauncher)flags.push('-ExecutionPolicy','Bypass');
  return{file:'powershell.exe',args:[...flags,'-File',file,...loginArgs],options:common};
 }
 return{file,args:loginArgs,options:common};
}

function executableVersion(file) {
 const script = "(Get-Item -LiteralPath $env:DSH_QQ_VERSION_FILE -ErrorAction Stop).VersionInfo.FileVersion";
 return new Promise(resolve => execFile('powershell.exe', ['-NoLogo','-NoProfile','-NonInteractive','-Command',script], {
  windowsHide:true, timeout:4000, encoding:'utf8', env:{...process.env,DSH_QQ_VERSION_FILE:file},
 }, (error, output) => resolve(error ? '' : output.trim())));
}

export function createQQInstallationReader(getExe, io=fs, fileVersion=executableVersion) {
 let cached=null;
 const validBuild=value=>typeof value==='string' && qqBuildPattern.test(value);
 return async function readInstallation() {
  let exe,stat;
  try { exe=getExe(); stat=io.statSync(exe); } catch { return null; }
  const key=[exe,stat.size,stat.mtimeMs,stat.ctimeMs].join('|');
  if (!cached || cached.key!==key || (cached.retryAt && Date.now()>=cached.retryAt)) {
   const current={key,retryAt:0};
   current.pending=Promise.resolve().then(()=>fileVersion(exe)).catch(()=>'').then(value=>{
    if(validBuild(value))return value;
    current.retryAt=Date.now()+60000;
    return '';
   });
   cached=current;
  }
  const entryVersion=await cached.pending;
  const versions=path.join(path.dirname(exe),'versions');
  let selected='';
  try { selected=JSON.parse(io.readFileSync(path.join(versions,'config.json'),'utf8').replace(/^\uFEFF/, '')).curVersion; } catch { /* Entry-only or updating. */ }
  if(!validBuild(selected))return {entryVersion,coreVersion:'',corePresent:null};
  return {entryVersion,coreVersion:selected,corePresent:io.existsSync(path.join(versions,selected,'QQNT.dll'))};
 };
}

export function readRegisteredQQPath(run=spawnSync, exists=fs.existsSync) {
 const script=String.raw`
  [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
  $roots=@('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\QQ',
    'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\QQ',
    'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\QQ',
    'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\QQNT',
    'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\QQNT',
    'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\QQNT')
  foreach($root in $roots){
    $value=Get-ItemPropertyValue -LiteralPath $root -Name UninstallString -ErrorAction SilentlyContinue
    if(!$value){$value=Get-ItemPropertyValue -LiteralPath $root -Name DisplayIcon -ErrorAction SilentlyContinue}
    if($value){$value}
  }
 `;
 const result=run('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-Command',script],{
  windowsHide:true,encoding:'utf8',timeout:5000,
 });
 if(result.status!==0)return '';
 for(const value of String(result.stdout||'').split(/\r?\n/)){
  const cleaned=value.trim().replace(/,\d+$/,'');
  const match=cleaned.match(/^"([^"]+\.exe)"|^(.+?\.exe)(?:\s|$)/i);
  const uninstall=match&&(match[1]||match[2]);
  if(!uninstall||!/^[a-z]:[\\/]/i.test(uninstall))continue;
  const candidate=path.win32.join(path.win32.dirname(uninstall),'QQ.exe');
  if(exists(candidate))return candidate;
 }
 return '';
}

export function ensureDesktopWebuiConfig(dir,io=fs,token=randomBytes(16).toString('hex')){
 const file=path.join(dir,'config','webui.json');
 if(io.existsSync(file))return false;
 io.mkdirSync(path.dirname(file),{recursive:true});
 io.writeFileSync(file,JSON.stringify({token}),{flag:'wx',mode:0o600});
 return true;
}

export function rememberDesktopAutoLogin(dir,qq,io=fs){
 const account=String(qq||'');
 if(!/^\d{5,12}$/.test(account))return false;
 return writeDesktopAutoLogin(dir,account,io);
}

export function clearDesktopAutoLogin(dir,io=fs){
 return writeDesktopAutoLogin(dir,'',io,true);
}

function writeDesktopAutoLogin(dir,account,io,required=false){
 const file=path.join(dir,'config','webui.json');
 let config={};
 try{
  const raw=io.readFileSync(file,'utf8');
  config=raw.trim()?JSON.parse(raw):{};
  if(!config||typeof config!=='object'||Array.isArray(config))throw Error('Invalid NapCat configuration');
 }catch{
  if(required)throw Error('无法读取 NapCat 登录设置，扫码登录尚未启动。');
  return false;
 }
 if(String(config.autoLoginAccount||'')===account)return false;
 config.autoLoginAccount=account;
 const temp=file+'.'+randomBytes(8).toString('hex')+'.tmp';
 try{
  io.writeFileSync(temp,JSON.stringify(config),{flag:'wx',mode:0o600});
  io.renameSync(temp,file);
 }catch(error){
  try{io.unlinkSync(temp);}catch{}
  throw error;
 }
 return true;
}

// The WebUI listener can live in a child of the bridge's dedicated QQ process.
const switchProcessScript=String.raw`
$ErrorActionPreference='Stop'
$port=[int]$env:DSH_QQ_SWITCH_PORT
$qqPath=$env:DSH_QQ_SWITCH_EXE
$bootPath=$env:DSH_QQ_SWITCH_BOOT
$pattern='^\s*TCP\s+(?:127\.0\.0\.1|0\.0\.0\.0|\[::1\]|\[::\]):'+$port+'\s+\S+\s+LISTENING\s+(\d+)\s*$'
$owners=@(netstat.exe -ano -p TCP | ForEach-Object {if($_ -match $pattern){[int]$Matches[1]}} | Select-Object -Unique)
if($owners.Count -ne 1){throw 'No unique WebUI listener'}
$processes=@(Get-CimInstance Win32_Process -Filter "Name='QQ.exe' OR Name='NapCatWinBootMain.exe'")
$owner=$processes | Where-Object ProcessId -eq $owners[0]
if(!$owner -or $owner.ExecutablePath -ne $qqPath){throw 'WebUI is not running in this bridge installation'}
$root=$owner
while($true){
 $parent=$processes | Where-Object ProcessId -eq $root.ParentProcessId
 if(!$parent -or $parent.CreationDate -ge $root.CreationDate -or $parent.ExecutablePath -ne $qqPath){break}
 $root=$parent
}
$boot=$processes | Where-Object { $_.ProcessId -eq $root.ParentProcessId -and $_.ExecutablePath -eq $bootPath -and $_.CreationDate -lt $root.CreationDate }
$selected=@($root)
do {
 $added=@($processes | Where-Object {
  $child=$_
  $parent=$selected | Where-Object ProcessId -eq $child.ParentProcessId
  $child.ExecutablePath -eq $qqPath -and $child.ProcessId -notin $selected.ProcessId -and $parent -and $child.CreationDate -gt $parent.CreationDate
 })
 $selected+=$added
} while($added.Count)
if($owner.ProcessId -notin $selected.ProcessId){throw 'Cannot verify WebUI process ownership'}
$proof="$($owner.ProcessId):$($owner.CreationDate.ToUniversalTime().Ticks):$($root.ProcessId):$($root.CreationDate.ToUniversalTime().Ticks)"
if(!$env:DSH_QQ_SWITCH_PROOF){$proof;exit}
if($proof -ne $env:DSH_QQ_SWITCH_PROOF){throw 'WebUI process changed'}
$order=@()
if($boot){$order+=@($boot)}
$order+=$selected
$handles=@(foreach($entry in $order){
 $p=Get-Process -Id $entry.ProcessId -ErrorAction Stop
 if($p.Path -ne $entry.ExecutablePath -or [Math]::Abs($p.StartTime.ToUniversalTime().Ticks-$entry.CreationDate.ToUniversalTime().Ticks) -ge 10){throw 'Process identity changed'}
 $null=$p.Handle
 $p
})
foreach($p in $handles){if(!$p.HasExited){try{$p.Kill()}catch{if(!$p.HasExited){throw}}}}
foreach($p in $handles){if(!$p.WaitForExit(1800)){throw 'Old QQ process still running'}}
`;

export function createDesktopNapCat(options){
 const io=options.fs||fs,launch=options.spawnImpl||spawn,run=options.spawnSyncImpl||spawnSync;
 const recordFile=path.join(options.getDataDir(),'desktop-qq-process.json');
 let starting=null, lastLaunch=null, registeredPath='', checkedRegistryAt=0;
 const account=()=>{const qq=String(options.getAccount()||'');if(!/^\d{5,12}$/.test(qq))throw Error('无法确定当前机器人账号');return qq;};
 const launcher=()=>{const custom=options.getLauncher?.();if(custom)return custom;const dir=options.getDir(),native=path.join(dir,'NapCatWinBootMain.exe');return io.existsSync(native)?native:io.existsSync(path.join(dir,'launcher-user.bat'))?path.join(dir,'launcher-user.bat'):io.existsSync(path.join(dir,'snowcat-launch.bat'))?path.join(dir,'snowcat-launch.bat'):path.join(dir,'launcher.bat');};
 const clientRoot=()=>path.join(options.getDir(),qqClientFolder);
 const clientData=()=>path.join(options.getDataDir(),qqClientDataFolder);
 function configuredQQPath(){
  const configured=options.getQQPath?.();
  if(configured&&io.existsSync(configured))return configured;
  const now=Date.now();
  if(now-checkedRegistryAt>=10000){
   registeredPath=readRegisteredQQPath(run,p=>io.existsSync(p));
   checkedRegistryAt=now;
  }
  const candidates=[registeredPath,path.join(process.env.ProgramFiles||'C:/Program Files','Tencent','QQNT','QQ.exe'),
   path.join(process.env['ProgramFiles(x86)']||'C:/Program Files (x86)','Tencent','QQNT','QQ.exe')].filter(Boolean);
  for(const p of candidates)if(io.existsSync(p))return p;
  return '';
 }
 function qqPath(){
  const copied=path.join(clientRoot(),'QQ.exe');
  if(io.existsSync(copied))return copied;
  const configured=configuredQQPath();
  if(configured)return configured;
  throw Error('没有找到本机QQ安装路径');
 }
 const installation=createQQInstallationReader(qqPath,io,options.readFileVersion);
 async function prepareClient(){
  const result=await prepareBridgeQQClient({dir:options.getDir(),options:{getQQPath:configuredQQPath},io,run,exists:p=>io.existsSync(p)});
  if(!result.path)throw Error('没有找到桌面QQ客户端，也没有可用的桥接QQ客户端');
  return result;
 }
 const health=createDesktopStartupHealth({dataDir:options.getDataDir(),installation,getExe:qqPath,getLauncher:launcher,
  getDir:options.getDir,getAccount:options.getAccount,getProfile:()=>options.getAccountId?.()||'',io,probe:options.probeStartupDialog});
 const readStartupRuntime=createQQStartupRuntimeReader(()=>{
  try{return JSON.parse(io.readFileSync(recordFile,'utf8'));}catch{return null;}
 },()=>options.getAccountId?.()||'',()=>String(options.getAccount()||''),health.key,undefined,options.onStartupRuntime);
 function startupPhase(){
  if(!lastLaunch || lastLaunch.profile!==(options.getAccountId?.()||'') || lastLaunch.dir!==options.getDir())return '';
  return Date.now()-lastLaunch.at<60000 ? 'starting' : 'startup_unconfirmed';
 }
 async function startOnce(requestScope,qrOnly){
  const profileAtLaunch=options.getAccountId?.()||'';
  const dir=options.getDir(),qq=qrOnly?'':account();
  const build=installation(),setupKey=health.key();
  const plan=desktopLaunchPlan({dir,qq,custom:options.getLauncher?.()||'',qqPath:qqPath(),qqDataDir:clientData(),qrOnly},p=>io.existsSync(p));
  ensureLegacySilkDuration({dir,backupDir:path.join(options.getCacheDir?.()||options.getDataDir(),'napcat-compat-backups'),io});
  const workDir=qrOnly?plan.options.env.NAPCAT_WORKDIR||dir:dir;
  ensureDesktopWebuiConfig(workDir,io);
  if(qrOnly)clearDesktopAutoLogin(workDir,io);
  else rememberDesktopAutoLogin(dir,qq,io);
  const log=path.join(options.getCacheDir?.()||options.getDataDir(),'napcat-desktop.log');io.mkdirSync(path.dirname(log),{recursive:true});
  const fd=io.openSync(log,'a',0o600);let child;try{child=launch(plan.file,plan.args,{...plan.options,stdio:['ignore',fd,fd]});}finally{io.closeSync(fd);}
  await new Promise((resolve,reject)=>{let timer=null,done=false;const finish=error=>{if(done)return;done=true;if(timer)clearTimeout(timer);error?reject(error):resolve();};child.once('error',()=>finish(Error('电脑QQ启动请求失败，请检查本机启动日志')));child.once('exit',code=>finish(code===0?null:Error('电脑QQ启动器提前退出，请在连接页检查状态')));child.once('spawn',()=>{timer=setTimeout(()=>finish(),1800);});});
  child.unref();
  const attempt={at:Date.now(),profile:profileAtLaunch,dir,scope:requestScope};
  lastLaunch=attempt;
  if(rememberProcess(child.pid,qq,await setupKey,profileAtLaunch))observeStartup(attempt);
  if(!qrOnly)void hideConsoles().catch(()=>{});
  return {scheduled:true,started:false,via:'windows-hidden-native',qqInstallation:await build,message:'本机启动请求已提交，正在等待 QQ 服务确认。'};
 }
 function start({manualVerification=false,qrOnly=false}={}){
  if(starting)return starting;
  const requestScope=options.getLaunchScope?.();
  starting=(async()=>{
   await prepareClient();
   const fault=await health.check({manual:manualVerification});
   if(options.getLaunchScope?.()!==requestScope)throw Error('账号或连接状态已改变，本次启动已取消');
   if(fault)throw Object.assign(Error('桥接启动的 QQ 报告文件已损坏。请核对当前 QQ 与连接组件版本。'),{code:fault});
   if(startupPhase()==='starting')return {scheduled:true,started:false,message:'已提交本次启动请求，正在等待 QQ 服务确认。'};
   return startOnce(requestScope,qrOnly);
  })().finally(()=>{starting=null;});
  return starting;
 }
 function observeStartup(attempt) {
  const probe=async()=>{
   if(lastLaunch!==attempt||attempt.scope!==options.getLaunchScope?.())return '';
   void readStartupRuntime().catch(()=>{});
   return health.check();
  };
  void probe().then(fault=>{
   if(fault||lastLaunch!==attempt)return;
   const timer=setTimeout(()=>{void probe().catch(()=>{});},13000);
   timer.unref();
  }).catch(()=>{});
 }
 function rememberProcess(parent,qq,setupKey,profileId){
  if(!Number.isSafeInteger(parent)||parent<=0)return false;
  const script=`[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); Get-CimInstance Win32_Process -Filter "Name='QQ.exe'" | Where-Object { $_.ParentProcessId -eq ${parent} } | ForEach-Object { [pscustomobject]@{pid=$_.ProcessId;createdTicks=$_.CreationDate.ToUniversalTime().Ticks.ToString();exe=$_.ExecutablePath} } | ConvertTo-Json -Compress`;
  try {
   const result=run('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,encoding:'utf8',timeout:10000});
   const value=JSON.parse(result.stdout||'[]');
   const rows=Array.isArray(value)?value:[value];
   const root=rows.find(p=>p.pid&&p.exe&&path.basename(p.exe).toLowerCase()==='qq.exe');
   if(!root)return false;
   io.mkdirSync(path.dirname(recordFile),{recursive:true});
   io.writeFileSync(recordFile,JSON.stringify({...root,qq,setupKey,profileId}),{mode:0o600});
   return true;
  } catch { return false; }
 }
 function stop(){
  const qq=account(),pattern=String.raw`(?:^|\s)(?:-q|--qq)\s+"?${qq}"?(?=\s|$)`;
  const recordPath=recordFile.replaceAll("'","''");
  const script=["$ErrorActionPreference='Stop'",`$bridgeRecord=$null;if(Test-Path -LiteralPath '${recordPath}'){$bridgeRecord=Get-Content -LiteralPath '${recordPath}' -Raw | ConvertFrom-Json}`,`$bridgeBots=@(Get-CimInstance Win32_Process -Filter "Name='QQ.exe'" | Where-Object { ($_.CommandLine -match '${pattern}') -or ($bridgeRecord -and $bridgeRecord.qq -eq '${qq}' -and $_.ProcessId -eq $bridgeRecord.pid -and $_.ExecutablePath -eq $bridgeRecord.exe -and $_.CreationDate.ToUniversalTime().Ticks.ToString() -eq $bridgeRecord.createdTicks) })`,'$bridgeParents=@($bridgeBots | ForEach-Object { $_.ParentProcessId })',`$bridgeBoots=@(Get-CimInstance Win32_Process -Filter "Name='NapCatWinBootMain.exe'" | Where-Object { ($_.ProcessId -in $bridgeParents) -or ($_.CommandLine -match '${pattern}') })`,'$bridgeBots | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop }','$bridgeBoots | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop }','Write-Output ($bridgeBots.Count+$bridgeBoots.Count)'].join('\r\n');
  const r=run('powershell.exe',['-NoLogo','-NonInteractive','-NoProfile','-Command',script],{windowsHide:true,encoding:'utf8',timeout:15000});if(r.error||r.status!==0)throw Error('未能停止当前QQ账号进程，请在NapCat检查');lastLaunch=null;return Number(String(r.stdout).trim())||0;
 }
 async function restartOwned({port,confirmCurrent,check},qrOnly){
  if(!Number.isInteger(port)||port<1||port>65535)throw Error('无法确认 NapCat 本机登录端口。');
  const dir=options.getDir();
  const runSwitch=proof=>new Promise((resolve,reject)=>{
   const shell=options.execFileImpl||execFile;
   shell('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-Command',switchProcessScript],{
    windowsHide:true,timeout:12000,encoding:'utf8',
    env:{...process.env,DSH_QQ_SWITCH_PORT:String(port),DSH_QQ_SWITCH_EXE:path.resolve(dir,qqClientFolder,'QQ.exe'),
     DSH_QQ_SWITCH_BOOT:path.resolve(dir,'NapCatWinBootMain.exe'),DSH_QQ_SWITCH_PROOF:proof},
   },(error,output)=>error?reject(Error('无法确认或停止桥接专用 QQ。请在桥接使用的 QQ 客户端切换账号。')):resolve(output.trim()));
  });
  if(starting)throw Error('本机 QQ 正在启动，请稍后再切换。');
  const proof=await runSwitch('');
  if(!/^\d+:\d+:\d+:\d+$/.test(proof))throw Error('无法核对当前桥接 QQ 进程。');
  await confirmCurrent();check();
  await runSwitch(proof);
  lastLaunch=null;check();
  return start({manualVerification:true,qrOnly});
 }
 const switchAccount=options=>restartOwned(options,false);
 const scanAgain=options=>restartOwned(options,true);
 function stats(){
  const script="Get-CimInstance Win32_Process -ErrorAction Stop -Filter \"Name='QQ.exe' OR Name='NapCatWinBootMain.exe'\" | Select-Object Name | ConvertTo-Json -Compress";
  return new Promise(resolve=>{
   (options.execFileImpl||execFile)('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-Command',script],
    {windowsHide:true,encoding:'utf8',timeout:5000},(error,stdout)=>{
     if(error){resolve({inspected:false});return;}
     try{
      const result=JSON.parse(stdout.trim()||'[]'),list=Array.isArray(result)?result:[result];
      resolve({qqProcesses:list.filter(p=>p.Name==='QQ.exe').length,napcatProcesses:list.filter(p=>p.Name==='NapCatWinBootMain.exe').length});
     }catch{resolve({inspected:false});}
    });
  });
 }
 function windowCommand(mode,args=[]){
  return new Promise((resolve,reject)=>{
   const shell=options.execFileImpl||execFile;
   shell('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-WindowStyle','Hidden','-ExecutionPolicy','Bypass','-File',
    fileURLToPath(new URL('./tools/hide-napcat-console.ps1',import.meta.url)),'-NapcatDir',options.getDir(),'-Mode',mode,...args],
    {windowsHide:true,encoding:'utf8',timeout:10000},(error,stdout)=>{
     if(error){reject(Error('无法操作桥接专用 QQ 窗口。'));return;}
     try{resolve(JSON.parse(stdout));}catch{reject(Error('未收到 QQ 窗口状态。'));}
    });
  });
 }
 function hideConsoles(){return windowCommand('Console',['-Account',account(),'-LaunchRecord',recordFile]);}
 function setQQWindowVisible(show){return windowCommand(show?'Show':'Hide');}
 return{launcher,start,stop,switchAccount,scanAgain,stats,hideConsoles,setQQWindowVisible,installation,readConnectionRuntime:readQQConnectionRuntime,readStartupRuntime,startupPhase,startupFailure:health.check,
  acknowledgeStartup:verified=>{if(verified){lastLaunch=null;return health.acknowledge();}}};
}
