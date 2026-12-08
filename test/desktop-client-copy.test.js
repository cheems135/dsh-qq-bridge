import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {clearDesktopAutoLogin,createDesktopNapCat,desktopLaunchPlan,prepareBridgeQQClient} from '../desktop-napcat.js';

function write(file,value='x'){
 fs.mkdirSync(path.dirname(file),{recursive:true});
 fs.writeFileSync(file,value);
}

test('copies the desktop client into the bridge folder and installs NapCat injection separately',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'qq-bridge-client-'));
 const bridge=path.join(root,'napcat');
 const desktop=path.join(root,'desktop-qq');
 try{
  write(path.join(bridge,'winmm.dll'),'inject');
  write(path.join(bridge,'snowcat-boot.js'),'boot');
  write(path.join(bridge,'napcat.mjs'),'napcat');
  write(path.join(bridge,'snowcat-launch.bat'),'launcher');
  write(path.join(desktop,'QQ.exe'),'desktop-exe');
  write(path.join(desktop,'versions','config.json'),JSON.stringify({curVersion:'9.9.37-54395'}));
  write(path.join(desktop,'versions','9.9.37-54395','QQNT.dll'),'core');

  const result=await prepareBridgeQQClient({
   dir:bridge,
   options:{getQQPath:()=>path.join(desktop,'QQ.exe')},
   run:()=>({status:1,stdout:''}),
  });

  assert.equal(result.path,path.join(bridge,'qq-client','QQ.exe'));
  assert.equal(result.copied,true);
  assert.equal(fs.readFileSync(result.path,'utf8'),'desktop-exe');
  assert.equal(fs.readFileSync(path.join(bridge,'qq-client','winmm.dll'),'utf8'),'inject');
  assert.equal(fs.readFileSync(path.join(bridge,'qq-client','snowcat-boot.js'),'utf8'),'boot');
  assert.equal(fs.existsSync(path.join(bridge,'qq-client','napcat.mjs')),false);
  assert.equal(fs.existsSync(path.join(bridge,'qq-client','cache')),false);
 } finally {
  fs.rmSync(root,{recursive:true,force:true});
 }
});

test('does not recopy an already current bridge client',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'qq-bridge-client-current-'));
 const bridge=path.join(root,'napcat');
 const desktop=path.join(root,'desktop-qq');
 try{
  write(path.join(bridge,'winmm.dll'),'inject');
  write(path.join(bridge,'snowcat-boot.js'),'boot');
  write(path.join(desktop,'QQ.exe'),'desktop-exe');
  write(path.join(desktop,'versions','config.json'),JSON.stringify({curVersion:'9.9.37-54395'}));
  const options={getQQPath:()=>path.join(desktop,'QQ.exe')};
  const run=()=>({status:1,stdout:''});

  const first=await prepareBridgeQQClient({dir:bridge,options,run});
  const second=await prepareBridgeQQClient({dir:bridge,options,run});

  assert.equal(first.copied,true);
  assert.equal(second.copied,false);
  assert.equal(fs.readFileSync(second.path,'utf8'),'desktop-exe');
 } finally {
  fs.rmSync(root,{recursive:true,force:true});
 }
});

test('passes the copied client and its private data directory to the launcher',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'qq-bridge-plan-'));
 try{
  write(path.join(dir,'snowcat-launch.bat'),'launcher');
  const qqPath=path.join(dir,'qq-client','QQ.exe');
  const qqDataDir=path.join(dir,'qq-client-data');
  const plan=desktopLaunchPlan({dir,qq:'12345678',qqPath,qqDataDir},file=>fs.existsSync(file));
  assert.equal(plan.file,'cmd.exe');
  assert.match(plan.args.at(-1),/ -q 12345678 /);
  assert.equal(plan.options.env.DSH_QQ_CLIENT_EXE,qqPath);
  assert.equal(plan.options.env.DSH_QQ_CLIENT_DATA,qqDataDir);
 } finally {
  fs.rmSync(dir,{recursive:true,force:true});
 }
});

test('QR-only launch omits the account and removes inherited quick login from both bundled launchers',()=>{
 const dir=path.join('fixture','napcat');
 const qqPath=path.join(dir,'qq-client','QQ.exe');
 const native=path.join(dir,'NapCatWinBootMain.exe');
 const hook=path.join(dir,'NapCatWinBootHook.dll');
 const snowcat=path.join(dir,'snowcat-launch.bat');
 const powershell=path.join(dir,'launch-qq.ps1');
 const env={NAPCAT_QUICK_ACCOUNT:'12345678',NAPCAT_QUICK_PASSWORD:'fixture',napcat_quick_password_md5:'fixture',TEST_UNRELATED:'keep'};
 const options={dir,qq:'',qqPath,env,qrOnly:true};
 const exists=file=>[native,hook,qqPath,snowcat,powershell].includes(file);

 const nativePlan=desktopLaunchPlan(options,exists);
 assert.equal(nativePlan.file,native);
 assert.deepEqual(nativePlan.args,[qqPath,hook]);
 const defaultFallback=desktopLaunchPlan(options,file=>file!==native&&exists(file));
 const explicitSnowcat=desktopLaunchPlan({...options,custom:path.resolve(snowcat)},exists);
 for(const plan of [defaultFallback,explicitSnowcat]){
  assert.equal(plan.file,'powershell.exe');
  assert.deepEqual(plan.args.slice(-2),['-File',powershell]);
 }
 for(const plan of [nativePlan,defaultFallback,explicitSnowcat]){
  assert.equal(plan.options.env.DSH_QQ_SCAN_ONLY,'1');
  assert.equal(plan.options.env.TEST_UNRELATED,'keep');
  assert.equal(Object.keys(plan.options.env).some(key=>/^NAPCAT_QUICK_/i.test(key)),false);
 }
});

test('QR-only startup clears only the saved automatic login account',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'qq-bridge-webui-'));
 try{
  const file=path.join(dir,'config','webui.json');
  write(file,JSON.stringify({port:6099,token:'fixture',autoLoginAccount:'12345678',other:true}));
  assert.equal(clearDesktopAutoLogin(dir),true);
  assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),{port:6099,token:'fixture',autoLoginAccount:'',other:true});
  assert.equal(clearDesktopAutoLogin(dir),false);
  write(file,'invalid');
  assert.throws(()=>clearDesktopAutoLogin(dir),/扫码登录尚未启动/);
  assert.equal(fs.readFileSync(file,'utf8'),'invalid');
 }finally{
  fs.rmSync(dir,{recursive:true,force:true});
 }
});

test('scanning again does not stop any process if bridge ownership or QQ identity changed',async()=>{
 const commands=[];
 const napcat=createDesktopNapCat({getDir:()=>path.join('fixture','napcat'),getDataDir:()=>path.join('fixture','data'),
  execFileImpl:(file,args,options,callback)=>{
   commands.push(options.env.DSH_QQ_SWITCH_PROOF);
   callback(null,'123:456:789:1011');
  },
 });
 await assert.rejects(napcat.scanAgain({port:6099,confirmCurrent:async()=>{throw Error('identity changed');},check:()=>{}}),/identity changed/);
 assert.deepEqual(commands,['']);
});
