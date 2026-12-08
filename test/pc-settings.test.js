import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {normalizeVoiceEngine} from '../voice-studio.js';
import {createMemoryHub,hubScope} from '../memory-hub.js';

const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
function helper(name){
 const start=source.search(new RegExp('  (?:async )?function '+name+'\\('));
 assert.ok(start>=0,'actual plugin helper exists');
 const end=source.indexOf('\n  }',start);
 assert.ok(end>start,'actual plugin helper terminates');
 return source.slice(start,end+4);
}

test('retired voice engines cannot silently select a paid or other service',()=>{
 for(const value of ['edge','sweet','sapi','unknown',undefined])assert.equal(normalizeVoiceEngine(value),'none');
 for(const value of ['none','minimax','breeze','localai','custom'])assert.equal(normalizeVoiceEngine(value),value);
});

test('custom speech failure propagates without switching to another engine',async()=>{
 let calls=0;
 const context=vm.createContext({settings:{voice:{}},voiceDir:'unused',mkdirSync:()=>{},featureProfile:()=>({}),synthesizeCustomVoice:async()=>{calls++;throw Error('custom unavailable');}});
 vm.runInContext(helper('synthesizeLegacyVoice'),context);
 await assert.rejects(context.synthesizeLegacyVoice('text','private:12345',{engine:'custom'}),/custom unavailable/);
 await assert.rejects(context.synthesizeLegacyVoice('text','private:12345',{engine:'edge'}),/已移除/);
 assert.equal(calls,1);
});

test('clear-memory command resets its context and memory without deleting another contact store',()=>{
 const files=new Map(),meta=(key,personaId='p')=>({accountId:'a',key,personaId,personaVersion:'v'});
 let now=1000;
 const hub=createMemoryHub({storage:{list:()=>[...files.keys()],read:f=>{if(!files.has(f))throw Object.assign(Error('missing'),{code:'ENOENT'});return structuredClone(files.get(f));},write:(f,v)=>files.set(f,structuredClone(v))},allowed:()=>true,now:()=>now});
 try{
  for(const key of ['private:12345','private:67890'])hub.record(meta(key),{id:key,at:now,role:'user',text:'我喜欢种花',actual:true});
  const otherFile=hubScope(meta('private:67890'))+'.json',otherBefore=JSON.stringify(files.get(otherFile));
  const calls=[];now=2000;
  const target='private:12345',other='private:67890';
  const calendar={scopes:()=>[meta(target,'old'),meta(other)],edit:(m,a)=>calls.push([m.key,a.action,m.personaId])};
  const growth={scopes:()=>[meta(target,'only-growth'),meta(target,'old'),{...meta(target,'other-account'),accountId:'b'},meta('', 'global')],clear:m=>calls.push([m.key,'growth',m.personaId])};
  const context=vm.createContext({memoryHub:hub,recordsAllowed:()=>true,lifeMemory:calendar,hubMeta:meta,calendarMeta:meta,personaGrowth:growth,invalidateChat:key=>calls.push(['cancel',key]),memories:{'private:12345':{},'private:67890':{}},featureState:{floors:{}},state:{turns:{'private:12345':4,'private:67890':8}},saveState:()=>{},saveFeatures:()=>{},Date:{now:()=>now}});
  const callbacks=[];
  context.expressionLearning={clearCallbacks:(scope,filter)=>callbacks.push([scope.key,scope.accountId,filter])};
  vm.runInContext(helper('clearChatMemory'),context);context.clearChatMemory('private:12345');
  assert.deepEqual(callbacks,[['private:12345','a',undefined]]);
  assert.equal(JSON.stringify(files.get(otherFile)),otherBefore);
  assert.equal(hub.snapshot(meta('private:12345')).facts.length,0);
  assert.equal(context.state.turns['private:12345'],undefined);
  assert.equal(context.state.turns['private:67890'],8);
  assert.equal(context.featureState.floors['private:12345'],2000);
  assert.deepEqual(calls,[['cancel',target],...['p','old','only-growth'].flatMap(id=>[[target,'clear',id],[target,'growth',id]])]);
 }finally{hub.close();}
});

test('the owner setting marker clears the same conversation memory as the slash command',async()=>{
 const key='private:12345',calls=[];
 const context=vm.createContext({reviewOperation:async(...args)=>calls.push(args),clearChatMemory:key=>calls.push(['clear',key])});
 vm.runInContext(helper('applyOwnerMarker'),context);
 await context.applyOwnerMarker({key},'记忆','清除');
 assert.deepEqual(calls,[['settings','记忆=清除',key],['clear',key]]);
});

test('calendar deletion passes the deleted archive and retained records to the matching growth scope',async()=>{
 const key='private:12345',meta={key,personaId:'p',accountId:'a'},row={id:'month:2026-11-01',sourceRecordIds:['day:2026-11-12']};
 const remaining={days:[],months:[],years:[]},calls=[];
 const calendar={scopes:()=>[meta],snapshot:()=>({...remaining,months:[row]}),edit:(m,op)=>{calls.push([m.key,op.id]);return remaining;}};
 const context=vm.createContext({isDesktop:true,lifeMemory:calendar,personaGrowth:{forgetArchiveRecord:(m,r,s)=>calls.push([m.personaId,r,s])},
   calendarMeta:()=>meta,calendarRoles:()=>[],calendarSnapshot:()=>remaining,chatKeyValid:()=>true,recordsAllowed:()=>true,invalidateChat:k=>calls.push([k])});
 vm.runInContext(helper('featureAction'),context);
 assert.equal((await context.featureAction('calendar',{action:'delete',id:row.id,key,personaId:meta.personaId})).ok,true);
 assert.deepEqual(calls,[[key,row.id],[meta.personaId,row,remaining],[key]]);
});
