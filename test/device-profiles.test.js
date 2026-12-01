import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createDeviceProfiles,profileDefaults} from '../device-profiles.js';

function fixture(t,overrides={}){
 const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'bridge-device-profile-'));
 t.after(()=>fs.rmSync(dataDir,{recursive:true,force:true}));
 let current={wsUrl:'ws://127.0.0.1:3001',accessToken:'local-fixture-token',napcatDir:'D:\\NapCat'};
 return {dataDir,options:{dataDir,device:'desktop',home:'C:\\Users\\fixture',current:()=>current,apply:value=>{current={...value};},...overrides}};
}

test('fresh Windows startup does not derive a phone path from the Windows home',t=>{
 const f=fixture(t),profiles=createDeviceProfiles(f.options),view=profiles.snapshot();
 assert.equal(view.profiles.phone.configured,false);
 assert.equal(view.profiles.phone.napcatDir,'');
 assert.equal(view.profiles.desktop.napcatDir,'D:\\NapCat');
 assert.equal(fs.existsSync(path.join(f.dataDir,'device-sync/profiles/runtime-phone.json')),false);
 assert.equal(JSON.stringify(view).includes('local-fixture-token'),false);
 profiles.reload();
 assert.equal(profiles.snapshot().profiles.phone.configured,false);
});

test('relative native paths shipped in the bundle resolve before device validation',t=>{
 const f=fixture(t,{cwd:'D:\\DSH\\profile',current:()=>({wsUrl:'ws://127.0.0.1:3001',napcatDir:'./napcat'})});
 const profiles=createDeviceProfiles(f.options);
 assert.equal(profiles.snapshot().profiles.desktop.napcatDir,'D:\\DSH\\profile\\napcat');
});

test('phone native defaults remain POSIX and foreign desktop remains a portable placeholder',()=>{
 assert.equal(profileDefaults('phone',{home:'/root',nativeDevice:'phone',projects:''}).napcatDir,'/root/projects/napcat/squashfs-root');
 assert.equal(profileDefaults('desktop',{home:'/root',nativeDevice:'phone',projects:''}).napcatDir,'%USERPROFILE%\\NapCat');
 assert.equal(profileDefaults('phone',{home:'C:\\Users\\fixture',nativeDevice:'desktop',projects:'C:/projects'}).napcatDir,'');
 assert.equal(profileDefaults('phone',{home:'C:\\Users\\fixture',nativeDevice:'desktop',projects:'/srv/projects'}).napcatDir,'/srv/projects/napcat/squashfs-root');
});

test('existing paired phone config and token survive desktop initialization and reload',t=>{
 const f=fixture(t),file=path.join(f.dataDir,'device-sync/profiles/runtime-phone.json');
 const saved={wsUrl:'ws://127.0.0.1:3001',napcatDir:'/root/projects/napcat/squashfs-root',accessToken:'phone-fixture-token',configured:true,tokenConfigured:true};
 fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,JSON.stringify(saved));
 const before=fs.readFileSync(file,'utf8'),profiles=createDeviceProfiles(f.options);
 profiles.reload();
 assert.equal(fs.readFileSync(file,'utf8'),before);
 assert.equal(profiles.snapshot().profiles.phone.hasAccessToken,true);
 assert.equal(profiles.exportData().profiles.phone.accessToken,'phone-fixture-token');
});

test('saving a phone still rejects an empty or Windows path and accepts a real POSIX path',t=>{
 const f=fixture(t),profiles=createDeviceProfiles(f.options);
 assert.throws(()=>profiles.save('phone',{napcatDir:''}),/设备路径/);
 assert.throws(()=>profiles.save('phone',{napcatDir:'C:\\NapCat'}),/应以/);
 const saved=profiles.save('phone',{napcatDir:'/root/projects/napcat/squashfs-root'});
 assert.equal(saved.applied,false);assert.equal(saved.profiles.phone.configured,true);
});
