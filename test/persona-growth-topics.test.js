import test from 'node:test';
import assert from 'node:assert/strict';
import {createLifeMemory} from '../life-memory.js';
import {createPersonaGrowth,groundedGrowth,growthConfig} from '../persona-growth.js';

const key='private:71001',meta={accountId:'fixture',personaId:'ink',kind:'chat',key};
const now=()=>Date.parse('2026-12-03T12:00:00+08:00');
function storage(){
  const docs=new Map();
  return {list:()=>[...docs.keys()],read:id=>structuredClone(docs.get(id)),write:(id,value)=>docs.set(id,structuredClone(value))};
}
function growth(extra={}){
  return createPersonaGrowth({storage:storage(),now,config:()=>growthConfig({}),allowed:()=>true,sources:()=>[],
    basePersona:()=>'',ask:()=>assert.fail('unexpected growth call'),...extra});
}
const change=(topic,text,aspect='interests')=>({aspect,topic,text,sourceIds:[],quote:''});
const month=(start,...changes)=>({id:'month:'+start,changes});
const archive=(...history)=>[{meta:{key,personaId:meta.personaId},history}];
const events=[
  {id:'first',at:Date.parse('2026-11-04T20:00:00+08:00'),quote:'我挑了鼓的那版',role:'assistant',originalIds:['original-a']},
  {id:'later',at:Date.parse('2026-11-20T10:00:00+08:00'),quote:'这段鼓我又倒回去了',role:'assistant',originalIds:['original-b']},
];
const choice={aspect:'interests',topic:'鼓乐',text:'会主动挑鼓点突出的版本',evidence:events.map(e=>({sourceId:e.id,quote:e.quote}))};
const assess=(sources,row=choice,local=true)=>groundedGrowth({changes:[row]},sources,3,{level:'month',local});

test('a stable change needs separately matched excerpts on independent dates from the role',()=>{
  const [saved]=assess(events);
  assert.deepEqual(saved.evidence,choice.evidence);
  assert.deepEqual(saved.originalIds,['original-a','original-b']);
  assert.equal(assess(events,{...choice,evidence:[choice.evidence[0]]}).length,0);
  assert.equal(assess(events,{...choice,evidence:[choice.evidence[0],{sourceId:'later',quote:events[0].quote}]}).length,0);
  assert.equal(assess([events[0],{...events[1],at:events[0].at+500}]).length,0);
  assert.equal(assess([events[0],{...events[1],originalIds:['original-a']}]).length,0);
  for(const role of ['user','learning','simulated'])assert.equal(assess(events.map(e=>({...e,role}))).length,0);
  assert.equal(assess(events.map(e=>({...e,role:'simulated',actuallyCompleted:true})),choice,false).length,1);
  assert.equal(assess(events,{...choice,aspect:'relationship'},false).length,0);
});

test('independent interests coexist, revision and individual undo survive archive round trips',()=>{
  const role=growth(),old=change('素描','会随手画路牌的轮廓'),music=change('听歌','喜欢留意鼓点的变化'),newSketch=change('素描','更喜欢用墨水速写');
  const november=month('2026-11-01',newSketch,music);
  role.restoreArchive(archive(month('2026-10-01',old),november),meta.accountId);
  let hint=role.hint(meta);
  assert.ok(hint.includes(music.text)&&hint.includes(newSketch.text)&&!hint.includes(old.text));
  assert.equal(role.hint({...meta,key:'private:71002'}),'');
  assert.equal(role.hint({...meta,personaId:'another'}),'');
  assert.throws(()=>role.revert(meta,november.id,0,music.text),/已变化/);
  role.revert(meta,november.id,0,newSketch.text);
  const restored=growth();
  restored.restoreArchive(role.exportArchive(),meta.accountId);
  restored.restoreArchive(archive(november),meta.accountId);
  hint=restored.hint(meta);
  assert.ok(hint.includes(music.text)&&hint.includes(old.text)&&!hint.includes(newSketch.text));
  assert.equal(restored.snapshot(meta).history.at(-1).changes[0].reverted,true);
});

test('legacy changes retain their previous effective value and allow unrelated new topics',()=>{
  const role=growth();
  const legacy=text=>({aspect:'interests',text,quote:'',sourceIds:[]});
  role.restoreArchive(archive(month('2026-08-01',legacy('原先感兴趣的版本')),month('2026-09-01',legacy('后来感兴趣的版本')),
    month('2026-10-01',change('听歌','对节奏有了新兴趣'))),meta.accountId);
  const hint=role.hint(meta);
  assert.ok(hint.includes('后来感兴趣')&&hint.includes('新兴趣')&&!hint.includes('原先感兴趣'));
});

test('daily observations expire independently and do not promote themselves to stable changes',()=>{
  let time=now();
  const role=growth({now:()=>time}),future=now()+3600000;
  role.restoreArchive(archive(
    {id:'day:2026-12-01',expiresAt:future,changes:[change('草图','最近会留意水印的形状')]},
    {id:'day:2026-12-02',expiresAt:future,changes:[change('鼓乐','这几天想继续听鼓乐')]}),meta.accountId);
  assert.equal(role.snapshot(meta).recent.length,2);assert.equal(role.snapshot(meta).effective.length,0);
  time=future;assert.equal(role.hint(meta),'');
});

test('a monthly revision supersedes an observation from the consolidated month even when backfilled later',()=>{
  const role=growth(),future=now()+3600000,day=(date,text)=>({id:'day:'+date,at:now(),expiresAt:future,changes:[change('速写',text)]});
  role.restoreArchive(archive(month('2026-11-01',change('速写','开始喜欢随身带本子'))),meta.accountId);
  role.restoreArchive(archive(day('2026-11-28','最近觉得带本子真麻烦')),meta.accountId);
  assert.match(role.hint(meta),/喜欢随身带本子/);assert.doesNotMatch(role.hint(meta),/真麻烦/);
  assert.deepEqual(role.snapshot(meta).recent,[]);
  role.restoreArchive(archive(day('2026-12-01','这几天想换回手写板')),meta.accountId);
  assert.match(role.hint(meta),/换回手写板/);assert.doesNotMatch(role.hint(meta),/随身带本子/);
});

test('a verified solo activity can become a short-lived global observation with zero QQ messages',async()=>{
  const scope={...meta,key:'',kind:'life'},event={...events[0],role:'simulated',actuallyCompleted:true};
  const day={id:'day:2026-11-29',level:'day',start:'2026-11-29',end:'2026-11-29',events:[event],stats:{user:0},sourceHash:'solo'};
  const attempted=[],role=growth({sources:()=>[{meta:scope,days:[day]}],ask:(_system,payload)=>{
    attempted.push(JSON.parse(payload));return JSON.stringify({changes:[{...choice,evidence:[choice.evidence[0]]}]});
  }});
  const planned={...day,id:'day:2026-11-28',events:[{...event,actuallyCompleted:false}]};
  assert.equal(role.observe(scope,planned),false);
  assert.equal(role.observe(meta,day),false);
  assert.equal(role.observe(scope,day),true);
  await role.tick();assert.equal(attempted.length,1);
  const [item]=role.snapshot(scope).recent;assert.equal(item.text,choice.text);
  assert.equal(item.expiresAt,Date.parse('2026-12-14T00:00:00+08:00'));
  assert.equal(role.snapshot(scope).effective.length,0);
});

test('calendar day and month rollups preserve enough evidence for real monthly growth',async()=>{
  let journal,input,calendar;
  const role=growth({config:()=>growthConfig({daily:false}),sources:()=>[calendar.snapshot(meta)],ask:(_system,payload)=>{
    input=JSON.parse(payload);
    assert.equal(input.events.length,2);
    return JSON.stringify({changes:[{...choice,evidence:input.events.map(e=>({sourceId:e.id,quote:e.quote}))}]});
  }});
  calendar=createLifeMemory({storage:storage(),now,config:()=>({life:{enabled:false},memory:{enabled:true,schedule:'daily'}}),
    allowed:()=>true,roles:()=>[],signature:()=>'',onArchive:(...args)=>role.observe(...args),
    ask:(_system,payload)=>{
      const {sources,level}=JSON.parse(payload);
      if(level==='month')return JSON.stringify({events:[{text:'在两个不同日子挑了喜欢的鼓乐',quote:sources[0].text,sourceIds:sources.map(s=>s.id)}]});
      return JSON.stringify({events:sources.map(s=>({text:s.text,quote:s.text,sourceIds:[s.id]}))});
    }});
  try{
    for(const e of events)assert.ok(calendar.record(meta,{dir:'out',delivery:'sent',time:e.at,messageId:e.originalIds[0],text:e.quote}));
    await calendar.tick({maxJobs:10,force:true});
    journal=calendar.snapshot(meta);
    assert.equal(journal.months.length,1);assert.equal(journal.months[0].events.length,1);assert.equal(journal.days.length,0);
    const result=await role.tick({maxJobs:1,force:true});
    assert.equal(result.done,1);
    assert.deepEqual(input.events.map(e=>e.day),['2026-11-04','2026-11-20']);
    assert.ok(!JSON.stringify(input).includes('original-a'));
    const [stored]=role.snapshot(meta).history[0].changes;
    assert.deepEqual(stored.originalIds,['original-a','original-b']);assert.equal(stored.text,choice.text);
  }finally{calendar.close();role.close();}
});

test('independent completed role activities form a global interest without promoting a bare plan',async()=>{
  const scope={...meta,key:'',kind:'life'},dates=['2026-11-02','2026-11-12','2026-11-22'];
  const activities=['画一张速写','为图册画速写','想去修复老收音机'];
  let calendar,input;
  const role=growth({config:()=>growthConfig({daily:false}),sources:()=>[calendar.snapshot(scope)],ask:(_system,payload)=>{
    input=JSON.parse(payload);
    return JSON.stringify({changes:[{aspect:'interests',topic:'速写',text:'会留时间给自己的速写',evidence:input.events.map(e=>({sourceId:e.id,quote:e.quote}))}]});
  }});
  calendar=createLifeMemory({storage:storage(),now,config:()=>({life:{enabled:true},memory:{enabled:true,schedule:'daily'}}),
    allowed:()=>true,roles:()=>[],signature:()=>'',onArchive:(...args)=>role.observe(...args),
    taskEvidence:(_scope,date)=>dates.slice(0,2).includes(date)?[{id:'verified-art',status:'completed',steps:[],evidence:[{ok:true,substantive:true}],scene:{date,start:'10:00',activity:activities[dates.indexOf(date)]}}]:[],
    ask:(_system,payload)=>{
      const {sources}=JSON.parse(payload);
      return JSON.stringify({events:sources.map(s=>({text:s.text.slice(0,36),quote:s.text.slice(0,28),sourceIds:[s.id]}))});
    }});
  try{
    const plans=Object.fromEntries(dates.map((date,i)=>[date,{morning:{generatedAt:Date.parse(date+'T08:00:00+08:00'),slots:[{start:600,end:620,activity:activities[i]}]}}]));
    calendar.restoreArchive([{meta:scope,plans,days:[],months:[],years:[],monthCursor:'2026-11-01'}],meta.accountId);
    await calendar.tick({maxJobs:9,force:true});
    const archived=calendar.snapshot(scope).months[0];
    assert.deepEqual(archived.events.map(e=>[e.role,e.actuallyCompleted]),[['simulated',true],['simulated',true],['simulated',false]]);
    const result=await role.tick({maxJobs:1,force:true});assert.equal(result.done,1);
    assert.deepEqual(input.events.map(e=>e.day),dates.slice(0,2));
    assert.match(role.hint(scope),/速写/);
  }finally{calendar.close();role.close();}
});
