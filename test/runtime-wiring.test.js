import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import {basename,join} from 'node:path';
import {syncBuiltinESMExports} from 'node:module';
import {setImmediate as nextTurn} from 'node:timers/promises';
import {createCoverLibrary,isRenderedCoverFilename} from '../cover-library.js';
import {createRunningHubAudioPreviews} from '../runninghub-audio.js';
import {normalizeVoiceEngine,voiceExtras,cleanVoiceError} from '../voice-studio.js';

const host=fs.readFileSync(new URL('../index.js',import.meta.url),'utf8');
function hostSection(start,end){
  const from=host.indexOf(start),to=host.indexOf(end,from+1);
  assert.ok(from>=0&&to>from,'host section: '+start);
  return host.slice(from,to);
}
function fixture(t){
  const dir=fs.mkdtempSync(join(os.tmpdir(),'qq-bridge-wiring-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test('a preview started on the registered voice route can be polled and saved by job ID in the actual cover library',async t=>{
  const dir=fixture(t),rendered=join(dir,'rh-audio-acde.wav'),bytes=Buffer.alloc(256);
  bytes.write('RIFF');bytes.write('WAVE',8);fs.writeFileSync(rendered,bytes);
  const covers=createCoverLibrary({root:()=>join(dir,'library'),scope:()=>['fixture','persona']});
  const handlers=new Map(),server={register:route=>{handlers.set(route.path,route.handler);}};
  const ctx={effect:setup=>{const release=setup();if(typeof release==='function')t.after(release);}};
  let finish;
  const generation=new Promise(resolve=>{finish=resolve;});
  const deps={ctx,settings:{activeAccountId:'fixture',voice:{}},featureState:{invocations:[]},
    personaContextIdentity:()=>'persona',activePersona:()=>({id:'persona'}),panelOperationKey:()=>'private:12345',
    createRunningHubAudioPreviews,randomUUID,normalizeVoiceEngine,voiceExtras,cleanVoiceError,
    coverLibrary:covers,voiceDir:dir,basename,join,isRenderedCoverFilename,
    synthesizeVoice:async(_line,_key,options)=>{options.onRunningHubTask('fixture-task');await generation;return rendered;},
    jsonResponse:(respond,code,body)=>respond({code,body})};
  const cover=hostSection('  function publicCover(','  async function songLibraryAction(');
  const registration=hostSection('  function registerVoiceStudio(','  const imageStudio');
  const api=Function(...Object.keys(deps),cover+'\n'+registration+'\nreturn {savedCoverAction,registerVoiceStudio};')(...Object.values(deps));
  api.registerVoiceStudio(server);
  const post=body=>new Promise(resolve=>{
    const req=new EventEmitter();req.method='POST';
    handlers.get('/im-bridge/voice/preview')(req,resolve);
    req.emit('data',JSON.stringify(body));req.emit('end');
  });
  const started=await post({performance:'sing',songTitle:'试音小曲'});
  assert.equal(started.code,202);assert.equal(started.body.status,'running');
  const save={action:'save',jobId:started.body.jobId,title:'试音小曲'};
  assert.throws(()=>api.savedCoverAction(save),/只可保存已完成的翻唱/);
  finish();await nextTurn();
  const polled=await post({action:'status',jobId:save.jobId});
  assert.equal(polled.body.status,'succeeded');assert.equal(polled.body.taskId,'fixture-task');
  const saved=api.savedCoverAction(save);
  assert.equal(saved.cover.title,'试音小曲');
  assert.deepEqual(fs.readFileSync(covers.get(saved.cover.id).file),bytes);
  assert.equal(api.savedCoverAction(save).cover.id,saved.cover.id);
  const speech=await post({performance:'speech',engine:'runninghub'});await nextTurn();
  assert.throws(()=>api.savedCoverAction({...save,jobId:speech.body.jobId}),/只可保存已完成的翻唱/);
  assert.equal(covers.list().length,1);
});

test('directives from the configured data directory are merged once and retain their conversation scope',t=>{
  const cfg={dataDir:fixture(t)},local={id:'local',text:'保留已经保存的原文',scope:'*'};
  const featureState={directives:[local]},foreign={id:'for-other-chat',scope:'private:54321'};
  const other={id:'from-file',text:'临时指令',scope:'private:12345'};
  const code=hostSection('  function directiveList(','  function directiveHint(');
  const api=Function('cfg','featureState','readFileSync','join',code+';return {directiveList,activeDirectives};')(cfg,featureState,fs.readFileSync,join);
  assert.deepEqual(api.directiveList(),[local]);
  fs.writeFileSync(join(cfg.dataDir,'directives-extra.json'),JSON.stringify([{...local,text:'重复副本'},other,other,null,foreign]));
  assert.deepEqual(api.activeDirectives('private:12345'),[local,other]);
  assert.deepEqual(api.activeDirectives('private:54321'),[local,foreign]);
  assert.deepEqual(api.directiveList(),[local,other,foreign]);
});

test('official Breeze scene audio falls back to its original MP3 when the default scene runtime is absent',async t=>{
  const dir=fixture(t),expectedPython=join(dir,'projects','.dsh/tools/qq-bridge-mobile-media/bin/python');
  const envKeys=['DSH_SCENE_PYTHON','QQ_BRIDGE_PROJECTS'];
  const saved=Object.fromEntries(envKeys.map(key=>[key,process.env[key]]));
  t.after(()=>{
    for(const key of envKeys)if(saved[key]===undefined)delete process.env[key];else process.env[key]=saved[key];
    t.mock.restoreAll();syncBuiltinESMExports();
  });
  for(const key of envKeys)delete process.env[key];
  let checked=false;
  const exists=fs.existsSync,read=fs.readFileSync;
  t.mock.method(os,'homedir',()=>dir);
  t.mock.method(fs,'existsSync',path=>{if(path===expectedPython)checked=true;return exists(path);});
  t.mock.method(fs,'readFileSync',function(path,...rest){
    if(path instanceof URL&&/\/tools\/media-runtime-(mobile|desktop)\.json$/.test(path.pathname))return '{}';
    return read(path,...rest);
  });
  // The speech module normally dumps the last generation to a fixed debug path.
  for(const method of ['writeFileSync','appendFileSync']){
    const original=fs[method];
    t.mock.method(fs,method,(path,...rest)=>String(path).startsWith('/tmp/dsh-voice-')?undefined:original(path,...rest));
  }
  syncBuiltinESMExports();
  const {breezeSpeech,voiceScene}=await import('../voice-studio.js?test-default-scene-runtime');
  const scene='鼻塞感冒';assert.ok(voiceScene(scene).fx);
  const bytes=Buffer.alloc(1600);bytes.write('ID3');
  const result=await breezeSpeech('今天声音有点闷。',{breeze:{mode:'official',voiceId:'voc_fixture',apiKey:'fixture'}},{emotion:scene},async()=>new Response(bytes));
  assert.equal(result.scene,scene);assert.equal(result.sceneFx,false);
  assert.equal(checked,true);assert.deepEqual(result.bytes,bytes);
});
