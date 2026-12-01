import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {loadMediaRuntime} from '../media-runtime-config.js';

test('runtime expands Windows paths after JSON parsing and keeps local overrides',t=>{
  const dir=fs.mkdtempSync(path.join(process.cwd(),'runtime-config-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'media-runtime-desktop.json');
  fs.writeFileSync(file,JSON.stringify({ffmpegPath:'${QQ_BRIDGE_PROJECTS}/bin/ffmpeg.exe',fontPath:'${QQ_BRIDGE_ROOT}/font.ttf',maxFrames:8}));
  const errors=[];
  let loaded=loadMediaRuntime(file,{projectsRoot:'D:\\自定义\\media',pluginRoot:'D:\\bridge',onError:(...e)=>errors.push(e)});
  assert.equal(loaded.ffmpegPath,'D:\\自定义\\media/bin/ffmpeg.exe');assert.equal(loaded.fontPath,'D:\\bridge/font.ttf');
  fs.writeFileSync(path.join(dir,'media-runtime-local.json'),JSON.stringify({ffmpegPath:'E:/existing tools/ffmpeg.exe'}));
  loaded=loadMediaRuntime(file);assert.equal(loaded.ffmpegPath,'E:/existing tools/ffmpeg.exe');assert.equal(loaded.maxFrames,8);
  fs.writeFileSync(path.join(dir,'media-runtime-local.json'),'{broken');
  loaded=loadMediaRuntime(file,{onError:(...e)=>errors.push(e)});assert.equal(loaded.maxFrames,8);assert.equal(errors.length,1);
});

test('distributed desktop defaults do not contain developer drive paths',()=>{
  const file=new URL('../tools/media-runtime-desktop.json',import.meta.url),raw=fs.readFileSync(file,'utf8');
  assert.doesNotMatch(raw,/[A-Z]:[\\/]/i);assert.equal(JSON.parse(raw).ffmpegPath,'ffmpeg');
});
