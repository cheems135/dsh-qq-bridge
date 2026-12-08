import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('complete fresh plugin apply reaches console/status routes and preserves sticker meanings while seeding',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bridge-full-startup-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const child=spawnSync(process.execPath,[fileURLToPath(new URL('./fixtures/full-startup.mjs',import.meta.url)),dir],{encoding:'utf8',timeout:20000,windowsHide:true});
 assert.equal(child.status,0,child.stderr+'\n'+child.stdout);
 const result=JSON.parse(child.stdout.split(/\r?\n/).find(line=>line.startsWith('STARTUP_RESULT ')).slice(15));
 assert.equal(result.status,200);assert.equal(result.html,true);assert.ok(result.routes.includes('/im-bridge/status'));
 assert.equal(result.stickerNotes,'A user-provided meaning');assert.ok(result.seeded>0);assert.equal(result.initializationError,false);
 // A rebound DNS name and a browser-declared cross-site fetch must never reach the console.
 assert.equal(result.reboundStatus,403);assert.equal(result.crossSiteStatus,403);
});
