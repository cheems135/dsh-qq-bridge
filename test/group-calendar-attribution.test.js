import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createLifeMemory,groundedEvents,validateCalendarArchive} from '../life-memory.js';
import {createPersonaGrowth,growthConfig} from '../persona-growth.js';

const src=readFileSync(new URL('../index.js',import.meta.url),'utf8');
const start=Date.parse('2026-12-04T11:00:00+08:00');
const clock=()=>start+86400000;
const meta={kind:'chat',accountId:'a',key:'group:30001',personaId:'p'};
function storage(){
  const files=new Map();
  return {list:()=>[...files.keys()],read:k=>structuredClone(files.get(k)),write:(k,v)=>files.set(k,structuredClone(v))};
}
function calendar(store,overrides={}){
  return createLifeMemory({storage:store,allowed:()=>true,roles:()=>[],config:()=>({life:{enabled:false},memory:{enabled:true,schedule:'daily'}}),now:clock,signature:()=>'',...overrides});
}
function host(lifeMemory){
  const context=vm.createContext({settings:{owners:[],groupCompactMemory:true,activeAccountId:'a'},lifeMemory,memoryHub:null,
    calendarMeta:()=>meta,calendarSafeText:s=>s,recentWithdrawals:new Set(),withdrawalKey:(a,k,i)=>i,
    isDesktop:true,calendarError:'',log:()=>{},Date});
  vm.runInContext(src.slice(src.indexOf('  const groupMemoryBuffers='),src.indexOf('  function conversationActiveFor(')),context);
  return context;
}
const incoming=(id,words,speakerId)=>({accountId:'a',personaId:'p',dir:'in',chat:meta.key,time:start,messageId:id,speakerId,
  userText:words,text:'转发消息里的另一段话'});

test('compact group calendar keeps the actual speakers, user words, send receipts and independent recall sources',()=>{
  const store=storage(),mem=calendar(store),app=host(mem);
  app.recordCalendarRow(incoming('in1','我想听这个','10001'));
  app.recordCalendarRow(incoming('in2','我想听这个','10002'));
  app.recordCalendarRow(incoming('in3','','10002'));
  app.recordCalendarRow(incoming('in4','后来撤回的一句','10002'));
  app.recentWithdrawals.add('in4');
  app.recordCalendarRow({...incoming('out1','',''),dir:'out',delivery:'sent',text:'我还是想听鼓'});
  app.recordCalendarRow({...incoming('out2','',''),dir:'out',delivery:'failed',text:'失败的回复'});
  app.flushGroupCalendar(meta.key,true);
  const pending=()=>mem.exportArchive({includePending:true})[0].pending['2026-12-04'].rows;
  assert.deepEqual(pending().map(r=>[r.role,r.speakerId,r.text]),[
    ['user','10001','我想听这个'],['user','10002','我想听这个'],['assistant','','我还是想听鼓'],
  ]);
  const [event]=groundedEvents([{text:'她坚持听鼓',quote:'我还是想听鼓',sourceIds:['out1']}],pending());
  assert.equal(event.role,'assistant');
  mem.withdrawSources('a',meta.key,['in2']);
  assert.deepEqual(pending().map(r=>r.id),['in1','out1']);
  mem.close();
});

test('legacy mixed group excerpts are shared records after reopening and during archive merge',()=>{
  const store=storage(),mem=calendar(store);mem.record(meta,incoming('seed','一条群消息','10001'));
  const [file]=store.list(),doc=store.read(file),row=doc.pending['2026-12-04'].rows[0];
  Object.assign(row,{id:'group-receipt-'+start,speakerId:'30001',speakerName:'群聊摘要',text:'她：我想听鼓；群友：我不想'});
  doc.days=[{id:'day:2026-12-03',start:'2026-12-03',end:'2026-12-03',events:[{...row,id:'old-event',quote:'我想听鼓'}]}];
  store.write(file,doc);mem.reload();
  for(const view of [mem.exportArchive({includePending:true})[0],validateCalendarArchive([doc])[0]]){
    assert.equal(view.pending['2026-12-04'].rows[0].role,'shared');
    assert.equal(view.days[0].events[0].role,'shared');
    assert.equal(view.days[0].events[0].speakerId,'');
  }
  mem.close();
});

test('calendar analysis sees separate group participants without their account or display names',async()=>{
  let sent;
  const mem=calendar(storage(),{ask:(_system,input)=>{
    sent=JSON.parse(input).sources;
    return JSON.stringify({events:sent.map(row=>({text:row.text,quote:row.text,sourceIds:[row.id]}))});
  }});
  mem.recordBatch(meta,[{...incoming('in1','鼓还挺好听','10001'),speakerName:'显示名甲'},
    {...incoming('in2','我喜欢低音','10002'),speakerName:'显示名乙'}]);
  await mem.tick({maxJobs:2,force:true});
  assert.deepEqual(sent.map(r=>r.speaker),['成员1','成员2']);
  assert.doesNotMatch(JSON.stringify(sent),/10001|10002|显示名/);
  assert.deepEqual(mem.snapshot(meta).days[0].events.map(e=>e.speakerId),['10001','10002']);
  mem.close();
});

test('group growth keeps separate anonymous member labels and rejects a legacy receipt already in the queue',async()=>{
  const events=['10001','10002','30001'].map((speakerId,i)=>({id:'e'+i,role:'user',quote:'这首不能跳过',text:'想再听一遍',
    speakerId,speakerName:i===2?'群聊摘要':'成员',at:start}));
  const day={id:'day:2026-12-04',level:'day',start:'2026-12-04',end:'2026-12-04',stats:{user:4},sourceHash:'h',events};
  let seen;
  const growth=createPersonaGrowth({storage:storage(),allowed:()=>true,config:growthConfig,now:clock,
    sources:()=>[{meta,days:[day]}],basePersona:()=>'',ask:(_system,input)=>{seen=JSON.parse(input).events;return '{"changes":[]}';}});
  growth.observe(meta,day);await growth.tick();
  assert.deepEqual(seen.map(e=>[e.id,e.speaker]),[['e0','成员1'],['e1','成员2']]);
  assert.doesNotMatch(JSON.stringify(seen),/10001|10002|30001/);
  growth.close();
});
