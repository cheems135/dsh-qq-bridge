import test from 'node:test';import assert from 'node:assert/strict';
import {localLifePlanRequest} from '../local-life-plan.js';import {estimateTokens} from '../local-context.js';import {createLifeMemory,effectivePlanOnly} from '../life-memory.js';
test('local planning keeps current conversation interests and progress, and does not invent native capability when compacting',()=>{
 const raw={window:{start:'13:00',end:'24:00'},recentConversation:[{at:1,topic:'想试做解谜小游戏',lastReply:'只完成了菜单，关卡还没有做',status:'active'}],recentEmotion:{tone:'有点低落',events:[{at:1,status:'仍有影响',direction:'低落'}]},character:{persona:'喜欢实验'},availableCapabilities:{details:'状态'.repeat(3000)}};
 const result=localLifePlanRequest('【模拟人生时段规划】',JSON.stringify(raw),1200,{contextWindow:4096,maxOutputTokens:1200}),data=JSON.parse(result.input);
 assert.equal(data.recentConversation[0].topic,raw.recentConversation[0].topic);assert.equal(data.recentConversation[0].lastReply,raw.recentConversation[0].lastReply);
 assert.equal(data.recentEmotion.events[0].direction,'低落');
 assert.notEqual(data.availableCapabilities.nativeDigitalTasks,true);assert.match(result.system,/不是活动边界/);
});
test('local planning fits real 4096/1200 limits without overriding other model requests',()=>{
 const input=JSON.stringify({window:{start:'13:00',end:'24:00'},character:{persona:'人设'.repeat(4000)},recentSimulatedPlans:[{slots:Array.from({length:40},()=>({activity:'很长的日程'.repeat(100)}))}],previousSleep:[],availableCapabilities:{browser:{details:'状态'.repeat(3000)}}});
 const r=localLifePlanRequest('【模拟人生时段规划】'+'.'.repeat(10000),input,2400,{contextWindow:4096,maxOutputTokens:1200});assert.ok(estimateTokens(r.system)+estimateTokens(r.input)<=4096-r.tokens-320);assert.equal(r.tokens,1200);assert.deepEqual(JSON.parse(r.input).window,{start:'13:00',end:'24:00'});
 assert.deepEqual(localLifePlanRequest('memory','input',2400,{}),{system:'memory',input:'input',tokens:2400});
});
test('a generated plan follows the configured actual probability instead of forcing an executable slot',async()=>{
 const files=new Map(),now=Date.parse('2026-11-28T10:00:00+08:00'),role={name:'测试',prompt:'喜欢动手',meta:{kind:'life',accountId:'test',personaId:'test',key:''}};
 const life=createLifeMemory({storage:{list:()=>[...files.keys()],read:n=>{if(!files.has(n))throw Object.assign(Error('missing'),{code:'ENOENT'});return structuredClone(files.get(n));},write:(n,v)=>files.set(n,structuredClone(v))},now:()=>now,online:()=>true,timeZone:'Asia/Shanghai',config:()=>({life:{enabled:true,actualProbability:0},memory:{enabled:true,schedule:'daily'}}),allowed:()=>true,roles:()=>[role],signature:()=>'',capabilities:()=>({groups:[]}),ask:async(_system,input)=>{const window=JSON.parse(input).window;return JSON.stringify({slots:[{start:window.start,end:window.end,activity:'整理今天的笔记',taskKind:'write',goal:'整理出一页可复用的笔记',planOnly:false,mood:'安静',location:'书桌',outfit:'家居服'}]});}});
 try{assert.equal(await life.ensureLife(role,{force:true}),true);const slots=Object.values(life.snapshot(role.meta).plans['2026-11-28']).flatMap(part=>part.slots);assert.ok(slots.some(slot=>slot.taskKind==='write'));assert.ok(slots.every(slot=>slot.taskKind==='sleep'||slot.taskKind==='rest'||slot.planOnly===true));}finally{life.close();}
});
test('chat is always actual and physical interaction is always plan-only',()=>{
 const chat={start:600,end:660,activity:'和QQ朋友聊天',taskKind:'social'},physical={start:660,end:720,activity:'喝水',taskKind:'physical'},digital={start:720,end:780,activity:'看书',taskKind:'browse'};
 assert.equal(effectivePlanOnly(chat,{date:'2026-11-29',phase:'afternoon',actualProbability:0}),false);
 assert.equal(effectivePlanOnly(physical,{date:'2026-11-29',phase:'afternoon',actualProbability:100}),true);
 assert.equal(effectivePlanOnly(digital,{date:'2026-11-29',phase:'afternoon',actualProbability:100}),false);
 assert.equal(effectivePlanOnly(digital,{date:'2026-11-29',phase:'afternoon',actualProbability:0}),true);
});
test('foreground deferral keeps the plan pending without counting failure and observes retry delay',async()=>{
 let now=Date.parse('2026-11-08T13:00:00+08:00'),calls=0;const files=new Map(),role={name:'测试',prompt:'爱阅读',meta:{kind:'life',accountId:'test',personaId:'test',key:''}};
 const life=createLifeMemory({storage:{list:()=>[...files.keys()],read:n=>{if(!files.has(n))throw Object.assign(Error('missing'),{code:'ENOENT'});return structuredClone(files.get(n));},write:(n,v)=>files.set(n,structuredClone(v))},now:()=>now,config:()=>({life:{enabled:true},memory:{enabled:true,schedule:'daily'}}),allowed:()=>true,roles:()=>[role],signature:()=>'',ask:async()=>{calls++;throw Object.assign(Error('busy'),{code:'LOCAL_ANALYSIS_DEFERRED'});}});
 try{await life.ensureLife(role);const status=life.snapshot(role.meta).status;assert.equal(status.state,'pending');assert.equal(status.attempt,0);await life.ensureLife(role);assert.equal(calls,1);now+=16000;await life.ensureLife(role);assert.equal(calls,2);assert.equal(life.snapshot(role.meta).status.attempt,0);}finally{life.close();}
});
