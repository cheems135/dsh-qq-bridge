import test from 'node:test';
import assert from 'node:assert/strict';
import {createPersonaGrowth,growthConfig} from '../persona-growth.js';
import {mergeSyncJson} from '../sync-union.js';
import {createPluginMemoryStorage,libraryFile,PLUGIN_MEMORY_OWNER} from '../plugin-memory-library.js';

const today=Date.parse('2026-12-05T09:00:00+08:00');
const meta={accountId:'a',key:'private:12345',personaId:'p'};
function fixture(options={}){
  const files=new Map();
  const storage={list:()=>[...files.keys()],read:file=>structuredClone(files.get(file)),write:(file,value)=>files.set(file,structuredClone(value))};
  return {files,growth:createPersonaGrowth({storage,config:()=>growthConfig(),now:()=>today,
    allowed:()=>true,sources:()=>[],basePersona:()=>'当前卡',...options})};
}
function archive(scope){
  const change=(topic,source,original)=>({aspect:'interests',topic,text:'对'+topic+'有了些自己的想法',
    quote:topic,sourceIds:[source],...(original?{originalIds:[original]}:{})});
  return {meta:scope,history:[{id:'month:2026-11-01',changes:[change('画画','event-paint','qq-73'),change('木雕','event-carve'),change('跳舞','event-dance','qq-84')]}]};
}

test('a recall removes evidence from every card of its contact, including folded source messages and old event-only changes',()=>{
  let hidden=false;
  const {growth}=fixture({allowed:m=>!hidden||m.key!==meta.key});
  const sameChat=[meta,{...meta,personaId:'previous'}],others=[{...meta,accountId:'b'},{...meta,key:'private:67890'},{...meta,key:''}];
  for(const scope of [...sameChat,...others])growth.restoreArchive([archive(scope)],scope.accountId);
  hidden=true;
  growth.withdrawSources('a',meta.key,['qq-73','month:2026-11-01:event-carve']);
  hidden=false;
  for(const scope of sameChat)assert.deepEqual(growth.snapshot(scope).history[0].changes.map(c=>c.topic),['跳舞']);
  for(const scope of others)assert.equal(growth.snapshot(scope).history[0].changes.length,3);
  assert.equal(growth.scopes().length,5);
});

test('a recall scrubs the queued excerpt and an in-flight analysis cannot write it back',async()=>{
  const stamp='2026-12-04';
  const event={id:'event',role:'assistant',originalIds:['qq-73'],text:'我刚琢磨了一个钟头木雕',quote:'琢磨了一个钟头木雕'};
  const record={id:'day:'+stamp,level:'day',start:stamp,end:stamp,sourceHash:'hash',events:[event],stats:{user:6}};
  let begun,release;
  const started=new Promise(resolve=>{begun=resolve;});
  const {growth,files}=fixture({sources:()=>[{meta,days:[record]}],ask:async()=>{begun();await new Promise(resolve=>{release=resolve;});return JSON.stringify({changes:[{aspect:'interests',topic:'木雕',text:'更愿意花时间雕木头',evidence:[{sourceId:event.id,quote:'一个钟头木雕'}]}]});}});
  const processing=growth.tick();
  await started;
  record.events=[];
  growth.withdrawSources(meta.accountId,meta.key,['qq-73']);
  assert.ok(!JSON.stringify([...files.values()]).includes('木雕'));
  release();
  assert.equal((await processing).done,0);
  assert.equal(growth.hint(meta),'');
  assert.deepEqual(growth.snapshot(meta).history,[]);
});

test('deleting an annual archive removes growth from its folded months and days but keeps independently retained days',()=>{
  const {growth}=fixture();
  const copy=archive(meta),entry=copy.history[0];
  for(const id of ['day:2026-11-02','day:2026-11-03','month:2026-09-01']){
    copy.history.push({...entry,id,expiresAt:today+86400000});
  }
  growth.restoreArchive([copy],meta.accountId);
  growth.forgetArchiveRecord(meta,{id:'year:2026-01-01',sourceRecordIds:[entry.id]},
    {days:[{id:'day:2026-11-03'}],months:[]});
  assert.deepEqual(growth.snapshot(meta).history.map(row=>row.id),['month:2026-09-01','day:2026-11-03']);
});

test('USB merge respects an item rollback and a source recall in either device order',()=>{
  const {files,growth}=fixture(),period='month:2026-11-01';
  growth.restoreArchive([archive(meta)],meta.accountId);
  const [[file,offline]]=files;
  growth.revert(meta,period,0);
  growth.withdrawSources(meta.accountId,meta.key,['qq-84']);
  const updated=files.get(file);
  for(const [left,right] of [[offline,updated],[updated,offline]]){
    const merged=mergeSyncJson(left,right,{key:'memory/persona-growth/'+file});
    const rows=merged.history[0].changes;
    assert.equal(rows.length,2);
    assert.equal(rows.find(r=>r.topic==='画画').reverted,true);
    assert.equal(rows.find(r=>r.topic==='木雕').reverted,undefined);
    assert.ok(!JSON.stringify(merged).includes('跳舞'));
  }
});

test('merging an old archive after a deletion or clear keeps other periods and later experience',()=>{
  const {growth}=fixture(),old=archive(meta),other={...old.history[0],id:'month:2026-10-01'};
  old.history.push(other);
  growth.restoreArchive([old],meta.accountId);
  growth.forgetArchiveRecord(meta,{id:other.id},{days:[],months:[]});
  growth.restoreArchive([old],meta.accountId);
  assert.deepEqual(growth.snapshot(meta).history.map(r=>r.id),['month:2026-11-01']);
  growth.clear(meta);
  const copy=fixture().growth;
  copy.restoreArchive(growth.exportArchive(),meta.accountId);
  copy.restoreArchive([old],meta.accountId);
  const later={...old.history[0],id:'month:2026-12-01',at:today+31*86400000};
  copy.restoreArchive([{meta,history:[later]}],meta.accountId);
  assert.deepEqual(copy.snapshot(meta).history.map(r=>r.id),[later.id]);
});

test('a corrupt canonical file cannot block another contact or expose its legacy fallback',()=>{
  const bad=libraryFile('growth',meta,PLUGIN_MEMORY_OWNER),good={...meta,key:'private:67890'};
  const disk=new Map([[bad,null],[libraryFile('growth',meta),{version:1,meta,history:archive(meta).history}]]);
  const storage=createPluginMemoryStorage('growth',{storage:{list:()=>[...disk.keys()],read:file=>{
    if(file===bad)throw new SyntaxError('Invalid fixture JSON');
    return structuredClone(disk.get(file));
  },write:(file,doc)=>disk.set(file,structuredClone(doc))},location:()=>'fixture',activeAccount:()=>meta.accountId});
  const {growth}=fixture({storage});
  growth.restoreArchive([archive(good)],meta.accountId);
  assert.deepEqual(growth.scopes().map(m=>m.key),[good.key]);
  growth.withdrawSources(good.accountId,good.key,['qq-73']);
  assert.deepEqual(growth.snapshot(good).history[0].changes.map(c=>c.topic),['木雕','跳舞']);
  assert.equal(growth.hint(meta),'');
  assert.equal(growth.observe(meta,{id:'day:2026-12-04',start:'2026-12-04',end:'2026-12-04',stats:{user:10},events:[{id:'sample'}]}),false);
  assert.equal(disk.get(bad),null);
});
