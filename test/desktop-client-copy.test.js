import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {desktopLaunchPlan,prepareBridgeQQClient} from '../desktop-napcat.js';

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
  assert.equal(plan.options.env.DSH_QQ_CLIENT_EXE,qqPath);
  assert.equal(plan.options.env.DSH_QQ_CLIENT_DATA,qqDataDir);
 } finally {
  fs.rmSync(dir,{recursive:true,force:true});
 }
});
