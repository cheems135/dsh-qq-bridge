import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import * as interaction from '../interaction-continuity.js';
import * as project from '../project-loop.js';
import * as rhythm from '../relationship-rhythm.js';
import * as observations from '../agency-observation.js';
import * as initiative from '../api-initiative.js';
import {createLifeMemory} from '../life-memory.js';
import {createLifeExecution} from '../life-execution.js';
import {createLocalInitiative} from '../local-initiative.js';
import {taskCompletion} from '../schedule-evidence.js';
import {scheduleJobDetails} from '../schedule-continuity.js';

const source=readFileSync(new URL('../index.js',import.meta.url),'utf8'),key='private:12345',START=Date.parse('2026-11-30T12:30:00+08:00');
const clone=value=>JSON.parse(JSON.stringify(value));
function extract(a,b){const start=source.indexOf(a),end=source.indexOf(b,start);assert(start>=0&&end>start,a);return source.slice(start,end);}
const helpers=extract('  function interactionFor(', '  function currentPersonaMood(');
const admission=extract('  async function admitPrivateInterest(', '  async function runAutonomyTick(');
const remember=extract('  function rememberLifeProgress(', '  async function currentRuntimeFacts(');
const bind=(code,name,deps)=>new Function(...Object.keys(deps),code+'\nreturn '+name+';')(...Object.values(deps));
const newFocus={topic:'研究留白',why:'比较两版视觉重心',sourceIds:['in:1'],horizon:'project'};

function harness(){
 let clock=START,soul={},jobs=[];const calls={activities:[],features:0,state:0,sync:0};
 const settings={activeAccountId:'a',owners:['12345'],memory:{enabled:true},localChat:{enabled:false},life:{enabled:true,execute:true},agency:{enabled:true,autonomous:true}};
 const featureState={floors:{},outbox:[],generation:1},messages=[{accountId:'a',personaId:'p',chat:key,dir:'in',messageId:'1',time:START-1000,text:'比较画面留白'}],auto={counts:{chats:0,activities:0},actions:{},log:[]};
 const config={...initiative.initiativePolicy({},true),enabled:true,explore:true};
 const role={ownerKey:key,meta:{kind:'life',accountId:'a',personaId:'p',key:''}};
 class Clock extends Date{static now(){return clock;}}
 const deps={...interaction,...project,...rhythm,...observations,...initiative,Date:Clock,randomUUID,settings,featureState,messages,memories:{},stopped:false,accountPaused:false,
  recordsAllowed:k=>k===key,activePersona:()=>({id:'p'}),soulContext:()=> 'epoch-1',soulFor:()=>soul,calendarRole:()=>role,lifeOwnerRoles:()=>[role],
  lifeExecution:{evidenceJobs:()=>jobs,resting:()=>false,syncState:async()=>{calls.sync++;}},
  lifeMemory:{lifeScene:()=>null,chooseActivity:(_role,patch,from)=>{calls.activities.push({patch:clone(patch),from:clone(from)});return {...patch,projectLink:from.projectLink};}},
  autonomyConfig:()=>config,autonomyState:()=>auto,privateInitiativeAllowed:()=>true,pausedConversation:()=>false,
  saveFeatures:()=>{calls.features++;},saveState:()=>{calls.state++;},memoryHub:null,taskCompletion,scheduleJobDetails,
  textHash:v=>createHash('sha256').update(v).digest('hex'),log:()=>{},mind:null,calendarMeta:(k='',p='',a='')=>({kind:k?'chat':'life',accountId:a||'',key:k,personaId:p}),
 };
 const host=bind(helpers+'\n'+admission+'\n'+remember,'({interactionFor,interactionHint,interactionBundlePrompt,retainInteraction,observeAgency,agencyObservationStatus,admitPrivateInterest,rememberLifeProgress})',deps);
 return {...host,deps,settings,featureState,messages,auto,role,calls,get soul(){return soul;},get jobs(){return jobs;},set jobs(value){jobs=value;},get now(){return clock;},advance:ms=>clock+=ms,restart:()=>{soul=clone(soul);jobs=clone(jobs);}};
}
async function admitted(){const h=harness(),result=await h.admitPrivateInterest(key,'画两种构图',{intent:'比较留白',focus:newFocus});assert.equal(result.ok,true);return {h,result};}
function jobFor(h,result,extra={}){return {id:'job-1',meta:h.role.meta,at:START+10,updatedAt:START+100,endedAt:START+100,status:'completed',scene:{activity:'比较留白',goal:'画两种构图',projectLink:{scope:h.interactionFor(key).snapshot.scope,thoughtId:result.thoughtId,attemptId:result.attemptId}},steps:[],evidence:[{at:START+100,ok:true,substantive:true,tool:'draw',coverage:'保存了两种构图'}],...extra};}
function review(attempt){return {thoughtId:attempt.thoughtId,attemptId:attempt.id,resultId:attempt.result.id,change:'两版重心不同',next:'继续比较色块面积'};}

test('real admission requires a grounded focus when private memory is enabled',async()=>{
 const h=harness();const result=await h.admitPrivateInterest(key,'画两种构图');assert.equal(result.skipped,'missing-focus');assert.equal(h.calls.activities.length,0);assert.equal(h.soul.projectLoop,undefined);assert.equal(h.auto.counts.activities,0);
});

test('real admission persists one thought and attempt, forwarding its exact project link through source',async()=>{
 const {h,result}=await admitted(),attempt=h.soul.projectLoop.attempts[0];
 assert.equal(attempt.id,result.attemptId);assert.equal(attempt.thoughtId,result.thoughtId);assert.equal(h.soul.interaction.thoughts[0].id,result.thoughtId);
 assert.deepEqual(h.calls.activities[0].from.projectLink,{scope:h.soul.projectLoop.scope,thoughtId:result.thoughtId,attemptId:result.attemptId});assert.equal(h.calls.activities[0].from.id,result.attemptId);assert.equal(h.calls.activities[0].from.self,true);
 assert.equal(attempt.status,'admitted');assert.equal(attempt.result,null);assert.equal(h.auto.counts.chats,0);assert.equal(h.auto.counts.activities,1);
 const diagnostic=h.agencyObservationStatus()[0];assert.equal(diagnostic.progress.attemptsAdmitted,1);assert.equal(diagnostic.progress.resultsObserved,0);
});

test('same thought already pending survives a restart and blocks a second admission',async()=>{
 const {h,result}=await admitted();h.restart();h.advance(1000);
 const next=await h.admitPrivateInterest(key,'换个说法再画',{focus:{thoughtId:result.thoughtId}});assert.equal(next.skipped,'attempt-pending');assert.equal(h.calls.activities.length,1);assert.equal(h.soul.projectLoop.attempts.length,1);assert.equal(h.auto.counts.activities,1);
});

test('memory-off legacy activity does not create hidden project or interaction storage',async()=>{
 const h=harness();h.settings.memory.enabled=false;const result=await h.admitPrivateInterest(key,'普通数字活动');assert.equal(result.ok,true);assert.equal(h.calls.activities.length,1);assert.equal(h.soul.projectLoop,undefined);assert.equal(h.soul.interaction,undefined);assert.equal(h.soul.agencyObservation,undefined);assert.equal(h.calls.activities[0].from.projectLink,undefined);
});

test('foreign scope and forged focus cannot start private activity',async()=>{
 const {h,result}=await admitted();h.settings.activeAccountId='b';const before=h.calls.activities.length;
 assert.equal((await h.admitPrivateInterest(key,'继续',{focus:{thoughtId:result.thoughtId}})).skipped,'invalid-focus');assert.equal(h.calls.activities.length,before);
 const other=harness();assert.equal((await other.admitPrivateInterest(key,'执行',{focus:{...newFocus,sourceIds:['forged']}})).skipped,'invalid-focus');assert.equal(other.calls.activities.length,0);
});

test('real progress callback persists verified result even when the optional memory hub is absent',async()=>{
 const {h,result}=await admitted();h.advance(200);const job=jobFor(h,result);h.jobs=[job];h.rememberLifeProgress(job);
 const attempt=h.soul.projectLoop.attempts[0];assert.equal(attempt.jobId,'job-1');assert.equal(attempt.status,'completed');assert.equal(attempt.result.complete,true);
 const diagnostics=h.agencyObservationStatus()[0];assert.equal(diagnostics.progress.resultsObserved,1);h.rememberLifeProgress(job);assert.equal(h.agencyObservationStatus()[0].progress.resultsObserved,1);
});

test('unknown execution result remains pending reconciliation in the real progress callback',async()=>{
 const {h,result}=await admitted();h.advance(200);const job=jobFor(h,result,{steps:[{id:'send',idempotent:false,status:'unknown'}]});h.jobs=[job];h.rememberLifeProgress(job);
 assert.equal(h.soul.projectLoop.attempts[0].status,'needs_reconcile');assert.equal(h.soul.projectLoop.attempts[0].result.complete,false);
 assert.equal((await h.admitPrivateInterest(key,'再执行一次',{focus:{thoughtId:result.thoughtId}})).skipped,'attempt-pending');
});

test('reviews are accepted only for results actually included in the inference bundle',async()=>{
 const {h,result}=await admitted(),oldBundle=h.interactionFor(key);h.advance(200);const job=jobFor(h,result);h.jobs=[job];h.rememberLifeProgress(job);
 const attempt=h.soul.projectLoop.attempts[0];assert.equal(h.retainInteraction(key,{projectReviews:[review(attempt)]},oldBundle),false);assert.equal(h.soul.projectLoop.reviews.length,0);
 const bundle=h.interactionFor(key);assert.equal(h.retainInteraction(key,{projectReviews:[review(attempt)]},bundle),true);assert.equal(h.soul.projectLoop.reviews.length,1);
});

test('new result review enables a different objective but never reruns the completed same objective',async()=>{
 const {h,result}=await admitted();h.advance(200);const job=jobFor(h,result);h.jobs=[job];h.rememberLifeProgress(job);
 assert.equal((await h.admitPrivateInterest(key,'比较色块面积',{focus:{thoughtId:result.thoughtId}})).skipped,'result-review-required');
 const bundle=h.interactionFor(key);assert.equal(h.retainInteraction(key,{projectReviews:[review(bundle.projects.attempts[0])]},bundle),true);
 assert.equal((await h.admitPrivateInterest(key,'画两种构图！',{focus:{thoughtId:result.thoughtId}})).skipped,'objective-already-completed');
 const next=await h.admitPrivateInterest(key,'比较色块面积',{focus:{thoughtId:result.thoughtId}});assert.equal(next.ok,true);assert.notEqual(next.attemptId,result.attemptId);assert.equal(h.soul.projectLoop.attempts.length,2);
});

test('forged review triple cannot change another thought or clear the actual review gate',async()=>{
 const {h,result}=await admitted();h.advance(200);const job=jobFor(h,result);h.jobs=[job];h.rememberLifeProgress(job);
 const before=clone(h.soul.interaction),bundle=h.interactionFor(key),attempt=bundle.projects.attempts[0];
 assert.equal(h.retainInteraction(key,{projectReviews:[{...review(attempt),thoughtId:'thought:unrelated'}]},bundle),false);assert.deepEqual(h.soul.interaction,before);assert.equal(h.soul.projectLoop.reviews.length,0);
});

test('host observation distinguishes omitted assessment from unchanged state without synthesizing thoughts',()=>{
 const h=harness(),bundle=h.interactionFor(key);assert.equal(h.retainInteraction(key,undefined,bundle),false);const summary=h.agencyObservationStatus()[0];assert.equal(summary.counts.omitted,1);assert.equal(summary.counts.accepted,0);assert.equal(h.soul.interaction,undefined);assert.doesNotMatch(JSON.stringify(summary),/比较画面|私聊原文/);
});

function lifeFixture(){
 let at=START,executionState;const files=new Map(),dispatched=[],meta={kind:'life',accountId:'a',personaId:'p',key:''},role={meta};
 const storage={list:()=>[...files.keys()],read:name=>{if(!files.has(name))throw Object.assign(Error('missing'),{code:'ENOENT'});return clone(files.get(name));},write:(name,value)=>files.set(name,clone(value))};
 const options={storage,now:()=>at,online:()=>true,timeZone:'Asia/Shanghai',config:()=>({life:{enabled:true,actualProbability:0},memory:{enabled:true,schedule:'daily'}}),allowed:()=>true,roles:()=>[role],signature:()=>'',ask:()=>assert.fail('no model call')};
 const life=createLifeMemory(options),executor=createLifeExecution({storage:{read:()=>executionState,write:value=>executionState=clone(value)},config:()=>({enabled:true,execute:true,maxTasksPerDay:0,minGapMinutes:0}),roles:()=>[role],sceneFor:()=>life.plannedScene(meta),activityFor:()=>life.lifeScene(meta),allowed:()=>true,dispatch:async(_role,job)=>{dispatched.push(clone(job));return 'mock-session-'+job.id;},now:()=>at});
 return {life,executor,options,role,meta,dispatched,advance:ms=>at+=ms};
}

test('real host source projectLink survives life persistence and actual dispatch after restart',async()=>{
 const {h}=await admitted(),activity=h.calls.activities[0],f=lifeFixture();f.life.chooseActivity(f.role,activity.patch,activity.from);const restarted=createLifeMemory(f.options);
 try{assert.deepEqual(restarted.lifeScene(f.meta).projectLink,activity.from.projectLink);assert.deepEqual(f.life.plannedScene(f.meta).projectLink,activity.from.projectLink);await f.executor.tick();assert.equal(f.dispatched.length,1);assert.deepEqual(f.dispatched[0].scene.projectLink,activity.from.projectLink);}finally{await f.executor.close();restarted.close();f.life.close();}
});

test('same named goal but distinct project attempts get different real execution jobs',async()=>{
 const f=lifeFixture(),patch={mode:'start',activity:'同名目标',taskKind:'digital',goal:'同一文本目标',intent:'同一文本目标',minutes:20},link1={scope:'scope-p',thoughtId:'thought:first',attemptId:'attempt:first'},link2={scope:'scope-p',thoughtId:'thought:second',attemptId:'attempt:second'};
 try{f.life.chooseActivity(f.role,patch,{self:true,key,projectLink:link1});await f.executor.tick();assert.equal(f.dispatched.length,1);const first=f.dispatched[0];f.advance(1000);f.executor.record(first.id,f.meta,{ok:true,substantive:true,coverage:'第一个结果'});f.executor.finish(first.id,f.meta,{status:'completed',note:'第一个完成'});f.life.chooseActivity(f.role,patch,{self:true,key,projectLink:link2});await f.executor.tick();assert.equal(f.dispatched.length,2);assert.notEqual(f.dispatched[0].id,f.dispatched[1].id);assert.deepEqual(f.dispatched[1].scene.projectLink,link2);}finally{await f.executor.close();f.life.close();}
});

test('a source project link is ignored for a user request rather than granting a self-start identity',()=>{
 const f=lifeFixture(),link={scope:'scope-p',thoughtId:'thought:first',attemptId:'attempt:first'};
 try{const scene=f.life.chooseActivity(f.role,{mode:'start',activity:'用户任务',taskKind:'digital',goal:'做一件事'},{request:'请做一件事',self:false,key,projectLink:link});assert.equal(scene.projectLink,undefined);}finally{void f.executor.close();f.life.close();}
});

test('real QQ withdrawal invalidates saved rhythm even after the original message left the monitor',()=>{
 const h=harness(),bundle=h.interactionFor(key),at=START-10000;
 const snapshot={scope:bundle.snapshot.scope,accountId:'a',chat:key,floor:0,at:START,allFacts:[{id:'out:42',kind:'outgoing',at},{id:'in:43',kind:'incoming',at:at+5000},{id:'exchange:mock42',kind:'returned',at,returnedAt:at+5000,sourceIds:['out:42'],messageCount:1}],invalidSourceIds:[]};
 h.soul.rhythm=rhythm.updateRelationshipRhythm(undefined,snapshot);const foreign={rhythm:{...clone(h.soul.rhythm),accountId:'b'}};h.featureState.companionSoul={[key]:{own:h.soul,foreign}};let recalls=0;
 const code=extract('  function markQqWithdrawal(', '  var monitorReady = true;');
 const mark=bind(code,'markQqWithdrawal',{...h.deps,state:{chats:{}},recordsStored:()=>true,recentWithdrawals:new Set(),withdrawalKey:(a,k,id)=>JSON.stringify([a,k,id]),sessionDigests:new Map(),messageHistory:{recall:()=>{recalls++;},putMany:()=>{}},pruneMonitor:()=>{},log:()=>{}});
 assert.equal(h.soul.rhythm.samples.length,1);mark(key,'a','42');assert.equal(h.soul.rhythm.samples.length,0);assert.equal(foreign.rhythm.samples.length,1);assert.equal(recalls,1);assert(h.calls.features>0);
});

test('real local host observation hook distinguishes model none from gates and activity admission',async()=>{
 const h=harness();let callbacks;
 const code=extract('  async function runLocalInitiativeTick(', '  async function startLocalAutonomousTurn(');
 const run=bind(code,'runLocalInitiativeTick',{...h.deps,localInitiative:null,localInitiativeContext:()=>({}),createLocalInitiative:value=>{callbacks=value;return {tick:async()=>({status:'mock'})};},observeAgency:h.observeAgency,recordInvocation:()=>{}});
 await run();for(const decision of ['none','gated','activity','queued'])callbacks.record({chat:key,accountId:'a',personaId:'p',status:'returned',result:{decision,text:'PRIVATE_MODEL_BODY'}});
 const summary=h.agencyObservationStatus()[0];assert.equal(summary.quiet.modelChoseNone,1);assert.equal(summary.quiet.hostGated,1);assert.equal(summary.counts.acted,2);assert.equal(summary.progress.attemptsAdmitted,0);assert.doesNotMatch(JSON.stringify(h.soul.agencyObservation),/PRIVATE_MODEL_BODY/);
});

test('local read-next admission is not described as already having obtained article content',async()=>{
 const stamp=Date.now(),context={allowed:true,id:'test-local-read',signature:'same',day:'2026-11-30',key,accountId:'a',personaId:'p',lastIncoming:stamp-2*3600000,chatEnabled:false,activitiesEnabled:true,activityLimit:3,clock:'12:00',persona:'角色',history:[],reading:{lead:{title:'未读文章',url:'https://example.invalid/article'}},requireFocus:true};
 let admitted=0;const engine=createLocalInitiative({context:()=>context,now:()=>stamp,load:()=>({}),save:()=>{},probe:async()=>({contextWindow:8192,maxOutputTokens:512,features:{text:{supported:true},json:{supported:true}}}),infer:async()=>JSON.stringify({speak:false,readNext:true,activity:'阅读所选文章比较观点',intent:'想了解这个问题',focus:newFocus}),act:async()=>{admitted++;return true;},deliver:()=>assert.fail('no QQ send'),record:()=>{}});
 const result=await engine.tick();assert.equal(result.status,'activity');assert.equal(admitted,1);assert.doesNotMatch(result.reason,/已实际取得|已经读|已读完/);
});
