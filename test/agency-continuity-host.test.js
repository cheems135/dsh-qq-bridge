import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createLocalInitiative} from '../local-initiative.js';
import * as initiative from '../api-initiative.js';
import * as interaction from '../interaction-continuity.js';
import * as project from '../project-loop.js';
import * as rhythm from '../relationship-rhythm.js';
import * as observation from '../agency-observation.js';
import {randomUUID} from 'node:crypto';
import {naturalPersonaText,personaDecisionPrompt} from '../dialogue-persona.js';
import {initiativeGrounding} from '../initiative-grounding.js';
import {createLifeMemory} from '../life-memory.js';
import {createLifeExecution} from '../life-execution.js';
import {incomingLedgerRows} from '../incoming-batch.js';
import {signatureGate} from '../social-pacing.js';

// Exercise the installed host functions; all services/model/output operations
// are mocked. No live settings, conversations, credentials or endpoints read.
const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
function extract(start,end){const a=source.indexOf(start),b=source.indexOf(end,a);assert(a>=0&&b>a,`host extraction ${start}`);return source.slice(a,b);}
function bind(code,name,deps){return new Function(...Object.keys(deps),code+'\nreturn '+name+';')(...Object.values(deps));}
const tickCode=extract('  async function admitPrivateInterest(', '  /** Names of the files');
const localTickCode=extract('  async function runLocalInitiativeTick(', '  async function startLocalAutonomousTurn(');
const localContextCode=extract('  function localInitiativeContext(', '  async function runLocalInitiativeTick(');
const helpers=extract('  function interactionFor(', '  function currentPersonaMood(');
const liveInput=extract('  function acceptedLiveInput(', '  function captureDirectiveEvent(');
const reflection=extract('  async function reflectOnTurn(', '  // Defensive stripper only:');
const now=Date.now(),key='private:12345';
const input=(id,at=now-600000)=>({accountId:'a',personaId:'p',chat:key,dir:'in',messageId:String(id),time:at,text:'想研究构图中的留白'});
const privateMarker='MOCK_PRIVATE_FAMILY_DETAIL_43';
const mockFocus={topic:'比较留白',why:'已有构图疑问',sourceIds:['in:1'],horizon:'project'};

function tickHarness({action='explore',decision,config:patch={},jobs=[],scene=null,local=false,failInference=false}={}){
  const calls={asks:[],saveState:0,retained:[],activities:[],sync:0,reading:0,local:0,nudge:0,features:0};
  const settings={activeAccountId:'a',localChat:{enabled:local},owners:['12345'],userNotes:{},life:{enabled:true,execute:true},agency:{enabled:true,autonomous:true},phone:{enabled:false},websites:{enabled:false,autoShare:false},mood:{},memory:{enabled:true}};
  const config={...initiative.initiativePolicy({minGapMinutes:1,maxPerDay:{chats:3,activities:3}}),enabled:true,initiate:false,explore:true,signature:false,chatIdleMinutes:1,shareMedia:{enabled:false,idle:false},...patch};
  const auto={actions:{},counts:{chats:0,activities:0},log:[]},featureState={generation:1,inbox:[],outbox:[],revisions:{},floors:{}};
  const soul={};let contextStamp='initial';
  const messages=[input('1')];
  const snapshot=interaction.interactionSnapshot({messages,scope:{accountId:'a',personaId:'p',key},now});
  const bundle={snapshot,state:interaction.continuityState(undefined,snapshot),projects:project.projectLoopState(undefined,snapshot.scope,now),rhythm:rhythm.updateRelationshipRhythm(undefined,snapshot)};
  const assessment={reaction:{sourceIds:['in:1'],appraisal:'话题尚未聊完，原因未知',feeling:'仍然好奇',expectation:'想比较两种构图',next:'先自己画两种草图',status:'open'}};
  const deps={...initiative,...interaction,...project,initiativeGrounding,settings,featureState,messages,stopped:false,accountPaused:false,observeAgency:()=>{},soulFor:()=>soul,interactionBundlePrompt:bundle=>bundle?interaction.interactionContext(bundle.state,bundle.snapshot,{assessment:true}):'',
    runLocalInitiativeTick:bind(localTickCode,'runLocalInitiativeTick',{localInitiative:null,localInitiativeContext:()=>({}),createLocalInitiative:()=>{calls.local++;throw Error('unexpected backend execution in dryRun');}}),offerDailyQzone:async()=>false,recordsAllowed:()=>true,
    autonomyConfig:()=>config,autonomyState:()=>auto,inDnd:()=>false,initiativeWindow:()=>true,
    chats:new Map(),state:{chats:{}},effectiveUsers:()=>['12345'],effectiveGroups:()=>[],privateInitiativeAllowed:()=>true,pausedConversation:()=>false,
    calendarMeta:(_k,p)=>({accountId:'a',personaId:p}),calendarRole:p=>({meta:{accountId:'a',personaId:p},ownerKey:key}),calendarNow:()=>({minute:720,day:'2026-11-30'}),
    activePersona:()=>({id:'p',name:'测试角色'}),featureProfile:()=>({proactive:true}),phoneLastStatus:{connected:false},phoneInitiativeState:()=>({count:0}),
    lifeExecution:{resting:()=>false,evidenceJobs:()=>jobs,syncState:async()=>{calls.sync++;}},
    lifeMemory:{lifeScene:()=>scene,ensureLife:async()=>{calls.ensureLife=(calls.ensureLife||0)+1;},chooseActivity:(_role,patch,from)=>{calls.activities.push({patch,from});return {activity:patch.activity,goal:patch.goal,intent:patch.intent};}},
    websiteReader:{candidates:()=>[],hint:()=>'',followInterest:async()=>{calls.reading++;return {read:true};}},learningMeta:()=>({accountId:'a',personaId:'p',key}),privateReadingInterest:()=>null,mind:null,
    signatureAvailable:()=>true,signatureGate,groupOpen:()=>false,proactiveCheck:()=>'',initiativeCadenceGate:()=>({ok:true,key,lastIncoming:now-600000}),moodFollowupReady:()=>false,
    interactionFor:()=>bundle,retainInteraction:(...args)=>{calls.retained.push(args);return true;},
    panelOperationKey:()=>key,groupTranscriptLines:()=>'',personaContextIdentity:()=> 'p:v1',operationContext:()=>[],operationContextStamp:()=>contextStamp,
    walletNoticeFor:()=>null,personaCardText:()=>({name:'测试角色',text:'喜欢画画'}),personaPromptText:()=> '喜欢画画',
    currentPersonaMood:()=>({}),consumeMoodHint:()=>({text:''}),clockStamp:()=> '2026-11-30 12:00',learningShareHint:()=>'',memeHint:()=>'',interestHint:()=>'',initiativeConversationHint:()=>'',privateInitiativeUnanswered:()=>false,publicProfileHistory:()=>[],
    QQ_SIGNATURE_GUIDANCE:'公开签名',effectiveModel:()=> 'mock-only',saveState:()=>{calls.saveState++;},saveFeatures:()=>{calls.features++;},log:()=>{},
    askModel:async(system,payload)=>{calls.asks.push({system,payload});if(failInference)throw Error('mock inference failure');if(calls.onAsk)await calls.onAsk();return JSON.stringify(decision||{action:action==='none'?'none':action==='signature'?'signature':action+'@'+key,text:'比较已有画面里的留白与视觉重心',intent:'想弄明白留白如何影响平衡',focus:mockFocus,reason:'此前的问题还没有结论',interactionAssessment:assessment});},
    setSignature:async()=>{calls.signature=(calls.signature||0)+1;},socialContext:v=>v,replyQzone:async()=>{},nudge:async()=>{calls.nudge++;return true;},ensureSession:async()=> 'fake-session',attachChat:(id,chat)=>deps.chats.set(id,chat),configureModel:async()=>{},pinApprovalPolicy:async()=>{},installAgentContext:()=>{},diagnosticFailure:e=>String(e.message),
  };
  const run=bind(tickCode,'runAutonomyTick',deps);
  return {run,deps,calls,settings,config,auto,featureState,bundle,setContextStamp:value=>contextStamp=value};
}

test('host none keeps a grounded optional appraisal without starting activity or sending',async()=>{
  const h=tickHarness({action:'none'}),result=await h.run();
  assert.equal(result.action,'none');assert.equal(h.calls.retained.length,1);assert.equal(h.calls.activities.length,0);assert.equal(h.calls.nudge,0);assert.equal(h.auto.counts.chats,0);assert.equal(h.calls.asks.length,1);
});

test('host API dryRun none does not retain appraisal or spend actual cooldown',async()=>{
  const h=tickHarness({action:'none'}),before=JSON.stringify(h.auto),result=await h.run(false,{dryRun:true});
  assert.equal(result.action,'none');assert.equal(h.calls.retained.length,0);assert.equal(h.calls.saveState,0);assert.equal(JSON.stringify(h.auto),before);
});

test('host API dryRun activity uses simulated budget only',async()=>{
  const h=tickHarness(),budget={chats:0,activities:0},before=JSON.stringify(h.auto),result=await h.run(false,{dryRun:true,budget});
  assert.equal(result.wouldRun,true);assert.equal(budget.activities,1);assert.equal(budget.chats,0);assert.equal(h.calls.activities.length,0);assert.equal(h.calls.retained.length,0);assert.equal(JSON.stringify(h.auto),before);
});

test('host local dryRun never invokes the real local initiative runner',async()=>{
  const h=tickHarness({local:true});await h.run(false,{dryRun:true});assert.equal(h.calls.local,0);
});

test('host dryRun inference failure leaves persisted cadence and error state untouched',async()=>{
  const h=tickHarness({failInference:true}),before=JSON.stringify(h.auto);await h.run(false,{dryRun:true});assert.equal(JSON.stringify(h.auto),before);assert.equal(h.calls.saveState,0);
});

test('host API exploration is admitted to independent activity without a chat nudge',async()=>{
  const h=tickHarness(),result=await h.run();assert.equal(result.status,'admitted');assert.equal(result.delivery,'private-activity');assert.equal(h.calls.activities.length,1);assert.equal(h.calls.activities[0].from.self,true);assert.equal(h.calls.sync,1);assert.equal(h.calls.nudge,0);assert.equal(h.auto.counts.chats,0);assert.equal(h.auto.counts.activities,1);assert.equal(h.auto.actions.explore.sentAt,undefined);
});

test('host preserves a long goal as complete activity intent, not only its short label',async()=>{
  const full='比较画面留白。'.repeat(85)+'结尾验收：至少保留两种不同构图且不向QQ发进度。';
  const h=tickHarness({decision:{action:'explore@'+key,text:full,intent:'比较画面留白',focus:mockFocus,reason:'延续已有问题'}});await h.run();
  assert.equal(h.calls.activities[0].patch.intent,full);assert.equal(h.calls.activities[0].patch.goal.length,240);
});

function privateLifeHarness(probability=100){
  const files=new Map(),stamp=Date.parse('2026-11-30T12:30:00+08:00'),meta={kind:'life',accountId:'a',personaId:'p',key:''},role={meta},dispatched=[];
  const storage={list:()=>[...files.keys()],read:name=>{if(!files.has(name))throw Object.assign(Error('missing'),{code:'ENOENT'});return structuredClone(files.get(name));},write:(name,value)=>files.set(name,structuredClone(value))};
  const options={storage,now:()=>stamp,online:()=>true,timeZone:'Asia/Shanghai',config:()=>({life:{enabled:true,actualProbability:probability},memory:{enabled:true,schedule:'daily'}}),allowed:()=>true,roles:()=>[role],signature:()=>'',ask:()=>assert.fail('no model call in lifecycle fixture')};
  const life=createLifeMemory(options);let executionState;
  const executor=createLifeExecution({storage:{read:()=>executionState,write:value=>executionState=structuredClone(value)},config:()=>({enabled:true,execute:true,maxTasksPerDay:0}),roles:()=>[role],sceneFor:()=>life.plannedScene(meta),activityFor:()=>life.lifeScene(meta),allowed:()=>true,dispatch:async(_role,job)=>{dispatched.push(structuredClone(job));return 'mock-private-session';},now:()=>stamp});
  return {life,executor,dispatched,role,meta,options};
}
test('complete private intent survives actual calendar projection, restart and life dispatch',async()=>{
  const h=privateLifeHarness(),full='比较两种构图与留白。'.repeat(65)+'结尾：保存两版草图但不向QQ发进度。';
  h.life.chooseActivity(h.role,{mode:'start',activity:'比较构图',taskKind:'digital',goal:full.slice(0,240),intent:full,minutes:20},{self:true,key});
  const restarted=createLifeMemory(h.options);
  try{assert.equal(restarted.lifeScene(h.meta).intent,full);assert.equal(h.life.plannedScene(h.meta).intent,full);await h.executor.tick();assert.equal(h.dispatched.length,1);assert.equal(h.dispatched[0].scene.intent,full);}finally{await h.executor.close();restarted.close();h.life.close();}
});
test('explicit self-chosen private start is not rerolled into a simulated plan at zero schedule probability',async()=>{
  const h=privateLifeHarness(0);
  h.life.chooseActivity(h.role,{mode:'start',activity:'比较构图',taskKind:'digital',goal:'保存两版草图',intent:'自己画两版并核对差异',minutes:20},{self:true,key});
  try{assert.equal(h.life.plannedScene(h.meta).planOnly,false);await h.executor.tick();assert.equal(h.dispatched.length,1);}finally{await h.executor.close();h.life.close();}
});

for(const status of ['queued','running','participating','waiting_user','needs_reconcile'])test('host explore leaves existing '+status+' work intact',async()=>{
  const h=tickHarness({jobs:[{id:'pending',status,scene:{requested:true},steps:[]}]});await h.run();assert.equal(h.calls.activities.length,0);assert.equal(h.auto.counts.activities,0);
});

for(const status of ['paused','interrupted','incomplete'])test('host explore preserves recoverable user work in '+status+' state',async()=>{
  const h=tickHarness({jobs:[{id:'user-job',status,scene:{requested:true},checkpoint:{summary:'已完成第一步',next:'等待继续'},steps:[]}]});await h.run();assert.equal(h.calls.activities.length,0);
});

test('host exploration remains available after the chat notification budget is spent',async()=>{
  const h=tickHarness();h.auto.counts.chats=3;const result=await h.run();assert.equal(result.status,'admitted');assert.equal(h.auto.counts.chats,3);assert.equal(h.auto.counts.activities,1);
});

test('host new input during inference invalidates appraisal and activity together',async()=>{
  const h=tickHarness();h.calls.onAsk=()=>h.setContextStamp('new-input');const result=await h.run();assert.equal(result.skipped,'changed');assert.equal(h.calls.retained.length,0);assert.equal(h.calls.activities.length,0);
});

test('host account switch during inference invalidates appraisal and activity together',async()=>{
  const h=tickHarness();h.calls.onAsk=()=>{h.settings.activeAccountId='other';};const result=await h.run();assert.equal(result.skipped,'changed');assert.equal(h.calls.retained.length,0);assert.equal(h.calls.activities.length,0);
});

test('host public choice excludes private interaction and private activity evidence',async()=>{
  const jobs=[{id:'private-job',status:'completed',updatedAt:Date.now(),scene:{activity:privateMarker},evidence:[{at:Date.now(),ok:true,substantive:true,coverage:privateMarker}]}];
  const h=tickHarness({action:'none',config:{explore:false,signature:true},jobs,scene:{activity:privateMarker,actual:true}});await h.run();const prompt=h.calls.asks[0].system;
  assert.doesNotMatch(prompt,/本会话互动经历与未完念头/);assert.doesNotMatch(prompt,new RegExp(privateMarker));assert.equal(h.calls.retained.length,0);
});

test('candidate selection does not reward a feature merely for being unused',()=>{
  const first={action:'chat',target:'12345'},unused={action:'phone',target:'12345'},config=initiative.initiativePolicy({},true);
  const state={actions:{chat:{lastAt:now-1000}},log:[]};assert.equal(initiative.selectInitiative([first,unused],state,config,{now}),first);
  const interest={action:'explore',target:'12345',interest:{active:1}};assert.equal(initiative.selectInitiative([first,unused,interest],state,config,{now}),interest);
});

function helperHarness(){
  const settings={activeAccountId:'a',owners:['12345'],memory:{enabled:true}},featureState={floors:{},outbox:[],companionSoul:{}};
  const messages=[input('1',Date.now()-1000)],memories={},souls=new Map();let epoch='e1',saves=0,paused=false;
  const deps={...interaction,...project,...rhythm,...observation,randomUUID,settings,featureState,messages,memories,stopped:false,accountPaused:false,recordsAllowed:()=>true,activePersona:()=>({id:'p'}),calendarRole:()=>({meta:{accountId:'a',personaId:'p'}}),lifeExecution:{evidenceJobs:()=>[]},soulContext:()=>epoch,soulFor:k=>{const id=k+':'+settings.activeAccountId+':'+epoch;if(!souls.has(id))souls.set(id,{});return souls.get(id);},saveFeatures:()=>{saves++;}};
  Object.assign(deps,{incomingLedgerRows,recentWithdrawals:new Set(),withdrawalKey:(account,chat,id)=>JSON.stringify([account,chat,String(id)]),messageHistory:{isWithdrawn:()=>false}});
  const host=bind(liveInput+helpers,'({interactionFor,interactionHint,retainInteraction})',deps);
  return {...host,deps,settings,featureState,messages,memories,get saves(){return saves;},setEpoch:value=>epoch=value};
}
const simpleAssessment={reaction:{sourceIds:['in:1'],appraisal:'仍有疑问',feeling:'好奇',expectation:'找到构图差异',next:'比较两种草图',status:'open'}};

function returningContact(){
  const h=helperHarness();
  const reply={...input('10',now-3000),dir:'out',delivery:'sent',text:'我想选蓝色那把。'};
  h.messages.splice(0,h.messages.length,reply);
  const received={post_type:'message',message_type:'private',user_id:'12345',self_id:'54321',
    message_id:'11',_bridgeReceivedAt:now-1000,message:[{type:'text',data:{text:'我喜欢红的。'}}]};
  const snapshot=payload=>h.interactionFor(key,{now,received:payload}).snapshot;
  return {h,reply,received,snapshot};
}

test('native reply sees the current incoming message before the ledger commit',()=>{
  const {h,reply,received,snapshot}=returningContact();
  const before=structuredClone(h.messages);
  assert.equal(snapshot().pending.messages,1);
  const current=snapshot(received);
  assert.equal(current.pending.messages,0);
  assert.equal(current.returned,true);
  assert.equal(current.allFacts.find(f=>f.id==='in:11').text,'我喜欢红的。');
  assert.deepEqual(h.messages,before);
  h.messages.push({...reply,messageId:'12',time:now-500});
  assert.equal(snapshot(received).pending.messages,1);
});

test('a batch keeps original times and already logged incoming messages count once',()=>{
  const {h,received,snapshot}=returningContact();
  const first={speakerId:'12345',messageId:'11',time:now-4000,userText:'第一条'};
  const second={speakerId:'12345',messageId:'12',time:now-3500,userText:'第二条'};
  h.messages.push({...input('11',first.time),userText:first.userText});
  const batch={...received,_bridgeReceivedIds:['11','12'],_bridgeLedgerRows:[first,second]};
  const before=structuredClone(h.messages);
  const previous=snapshot(batch);
  assert.equal(previous.pending.messages,1);
  assert.deepEqual(previous.allFacts.filter(f=>f.kind==='incoming').map(f=>[f.at,f.text]),
    [[first.time,first.userText],[second.time,second.userText]]);
  assert.equal(snapshot({...batch,_bridgeLedgerRows:[first,{...second,time:now-1000}]}).pending.messages,0);
  assert.deepEqual(h.messages,before);
});

test('synthetic, foreign and withdrawn inputs cannot clear a private pending send',()=>{
  const {h,received,snapshot}=returningContact();
  for(const fields of [{_sleepReview:true},{_bridgePoke:{}},{_bridgeApiTaskDone:true},
    {user_id:'98765'},{self_id:received.user_id},{post_type:'notice'},{message_id:'synthetic'},{_bridgeWithdrawn:true}]){
    assert.equal(snapshot({...received,...fields}).pending.messages,1,JSON.stringify(fields));
  }
  const recall=h.deps.withdrawalKey('a',key,received.message_id);
  h.deps.recentWithdrawals.add(recall);
  assert.equal(snapshot(received).pending.messages,1);
  h.deps.recentWithdrawals.delete(recall);
  h.deps.messageHistory.isWithdrawn=row=>row.chat===key&&row.messageId===received.message_id;
  assert.equal(snapshot(received).pending.messages,1);
});

test('real host interaction helper isolates public/group/disabled memory and account epochs',()=>{
  const h=helperHarness();assert.equal(h.interactionFor('group:12345'),null);const first=h.interactionFor(key);assert.ok(first.snapshot);h.settings.memory.enabled=false;assert.equal(h.interactionFor(key),null);h.settings.memory.enabled=true;h.setEpoch('e2');assert.equal(h.retainInteraction(key,simpleAssessment,first),false);h.settings.activeAccountId='b';assert.equal(h.retainInteraction(key,simpleAssessment,first),false);assert.equal(h.saves,0);
});

test('real host retain rejects new input and cleared history after the inference snapshot',()=>{
  const h=helperHarness(),first=h.interactionFor(key);h.messages.push(input('2',Date.now()));assert.equal(h.retainInteraction(key,simpleAssessment,first),false);const second=h.interactionFor(key);h.featureState.floors[key]=Date.now()+1;assert.equal(h.retainInteraction(key,simpleAssessment,second),false);assert.equal(h.saves,1);assert.equal(h.deps.soulFor(key).interaction,undefined);assert.equal(h.deps.soulFor(key).agencyObservation.events.at(-1).outcome,'rejected');
});

test('real host retain writes only validated scoped state, not mood or core personality',()=>{
  const h=helperHarness(),first=h.interactionFor(key);assert.equal(h.retainInteraction(key,simpleAssessment,first),true);const soul=h.deps.soulFor(key);assert.equal(soul.interaction.reactions.length,1);assert.equal(soul.mood,undefined);assert.equal(h.featureState.personaCore,undefined);assert.equal(h.saves,1);
});

test('real host retain tolerates its own queued reply becoming accepted during reflection',()=>{
  const h=helperHarness(),first=h.interactionFor(key);
  h.featureState.outbox.push({accountId:'a',personaId:'p',chat:key,id:'reply',messageId:'40',status:'sent',at:Date.now()-200,verification:{acceptedAt:Date.now()-100,state:'observed'},segments:[{type:'text',data:{text:'我准备试试两种构图'}}]});
  assert.notEqual(h.interactionFor(key).snapshot.signature,first.snapshot.signature);assert.equal(h.retainInteraction(key,simpleAssessment,first),true);assert.equal(h.saves,1);
});

test('real host retain tolerates verified tool progress while original input stays unchanged',()=>{
  const h=helperHarness(),first=h.interactionFor(key);
  h.deps.lifeExecution.evidenceJobs=()=>[{id:'job',evidence:[{id:'proof',at:Date.now()-1,ok:true,substantive:true,coverage:'mock实际画出两条线'}]}];
  assert.notEqual(h.interactionFor(key).snapshot.signature,first.snapshot.signature);assert.equal(h.retainInteraction(key,simpleAssessment,first),true);assert.equal(h.saves,1);
});

test('real host retain rejects a referenced withdrawal even with otherwise stable input',()=>{
  const h=helperHarness(),at=Date.now()-1;
  h.featureState.outbox.push({accountId:'a',personaId:'p',chat:key,id:'reply',messageId:'40',status:'sent',at,segments:[{type:'text',data:{text:'先试试'}}]});
  const first=h.interactionFor(key),assessment={reaction:{...simpleAssessment.reaction,sourceIds:['out:40']}};
  h.messages.push({accountId:'a',personaId:'p',chat:key,dir:'out',delivery:'sent',messageId:'40',time:at,retracted:true});
  assert.equal(h.retainInteraction(key,assessment,first),false);assert.equal(h.saves,1);assert.equal(h.deps.soulFor(key).interaction,undefined);assert.equal(h.deps.soulFor(key).agencyObservation.events.at(-1).reason,'invalid-source');
});

test('real host retain prevents a late assessment from overwriting an already newer decision',()=>{
  const h=helperHarness(),first=h.interactionFor(key);assert.equal(h.retainInteraction(key,simpleAssessment,first),true);
  const accepted=structuredClone(h.deps.soulFor(key).interaction);assert.equal(h.retainInteraction(key,{reaction:{...simpleAssessment.reaction,feeling:'另一份旧判断'}},first),false);assert.equal(h.saves,2);assert.deepEqual(h.deps.soulFor(key).interaction,accepted);
  // Both observations can share the same millisecond, so select the rejection
  // by stage/outcome instead of relying on tie ordering.
  const rejection=h.deps.soulFor(key).agencyObservation.events.find(e=>e.stage==='assessment'&&e.outcome==='rejected');assert.equal(rejection.reason,'stale-context');
});

test('API reflection stores the grounded decision when its own reply is accepted during the model call',async()=>{
  const h=helperHarness(),soul=h.deps.soulFor(key);soul.mood={score:65,dims:{},turns:3,timeline:[]};
  const deps={...h.deps,interactionFor:h.interactionFor,retainInteraction:h.retainInteraction,auditById:()=>null,learningMemory:null,conversationScope:()=> 'scope',shouldJudgeMood:()=>true,settings:{...h.settings,mood:{enabled:false}},activePersona:k=>({id:k==='companion:desktop'?'other':'p',name:'角色',prompt:''}),personaPromptText:()=> 'fixture persona',isDesktop:false,INTERACTION_ASSESSMENT_RULE:interaction.INTERACTION_ASSESSMENT_RULE,effectiveModel:()=> 'mock',askModel:async()=>{
    h.featureState.outbox.push({accountId:'a',personaId:'p',chat:key,id:'reply',messageId:'40',status:'sent',at:Date.now()-1,segments:[{type:'text',data:{text:'我想试试构图'}}]});
    return JSON.stringify({interactionAssessment:simpleAssessment});
  }};
  const reflect=bind(reflection,'reflectOnTurn',deps);await reflect({key},'比较两种构图','我想试试',{kind:'user',at:Date.now()});assert.equal(soul.lastAnalysis.interactionAccepted,true);assert.equal(soul.interaction.reactions.length,1);
});

test('actual decision parser carries optional appraisal even for none without creating new calls',async()=>{
  let count=0;const result=await initiative.decideInitiative({system:'test',input:'真实事件',actions:['explore@'+key],ask:async()=>{count++;return JSON.stringify({action:'none',reason:'先留着',interactionAssessment:simpleAssessment});}});assert.equal(count,1);assert.deepEqual(result.decision.interactionAssessment,simpleAssessment);
});

// The reflection's API/local paths must share the validation hook; the local
// inference may supply optional metadata when no literal quote calls for mood.
function reflectHarness({local=false,judge=false,overrides={}}={}){
  const soul={mood:{score:65,dims:{},turns:1,timeline:[]}},calls={ask:0,retain:0};
  const deps={...project,recordsAllowed:()=>true,auditById:()=>null,learningMemory:null,conversationScope:()=> 'scope',featureState:{generation:1},soulFor:()=>soul,shouldJudgeMood:()=>judge,interactionFor:()=>({snapshot:{facts:[]},state:{}}),saveFeatures:()=>{},settings:{activeAccountId:'a',mood:{enabled:false}},activePersona:k=>({id:k==='companion:desktop'?'other':'p',name:'角色',prompt:''}),personaPromptText:()=> 'fixture persona',isDesktop:false,INTERACTION_ASSESSMENT_RULE:interaction.INTERACTION_ASSESSMENT_RULE,effectiveModel:()=> 'mock',askModel:async()=>{calls.ask++;return JSON.stringify({interactionAssessment:simpleAssessment});},stopped:false,accountPaused:false,retainInteraction:()=>{calls.retain++;return true;}};
  const run=bind(reflection,'reflectOnTurn',{...deps,...overrides});return {run,calls,soul,meta:{kind:'user',local,localAnalysis:{interactionAssessment:simpleAssessment},at:Date.now()}};
}
test('local reflection can retain optional state with literal mood classification disabled',async()=>{
  const h=reflectHarness({local:true});await h.run({key},'比较两种构图','想先试试',h.meta);assert.equal(h.calls.retain,1);assert.equal(h.calls.ask,0);
});

test('API reflection retains state within its existing analysis cadence',async()=>{
  const h=reflectHarness({judge:true});await h.run({key},'比较两种构图','想先试试',h.meta);assert.equal(h.calls.retain,1);assert.equal(h.calls.ask,1);
});

function localPlannerHarness({context={},state={},response={speak:false,interactionAssessment:simpleAssessment},mutate}={}){
  const stamp=Date.now(),c={allowed:true,id:'local-test',signature:'same-facts',day:'2026-11-30',key,accountId:'a',personaId:'p',lastIncoming:stamp-2*3600000,chatEnabled:true,activitiesEnabled:true,activityLimit:3,clock:'12:00',persona:'喜欢画画',history:[],interactionPrompt:'【本会话互动经历】mock事实in:1；interactionAssessment为可选状态摘要',...context};
  const calls={infer:0,delivered:[],acts:[],assessments:[]};let saved={day:c.day,...state};
  const engine=createLocalInitiative({context:()=>({...c}),now:()=>stamp,load:()=>saved,save:(_id,value)=>saved=value,probe:async()=>({contextWindow:8192,maxOutputTokens:512,features:{text:{supported:true},json:{supported:true}}}),infer:async args=>{calls.infer++;calls.prompt=args.messages;if(mutate)mutate(c);return JSON.stringify(response);},deliver:async v=>{calls.delivered.push(v);return 'mock-delivery';},act:async v=>{calls.acts.push(v);return true;},assess:async v=>calls.assessments.push(v)});
  return {engine,c,calls,get state(){return saved;}};
}

test('local planner none preserves optional assessment in its existing one inference',async()=>{
  const h=localPlannerHarness(),result=await h.engine.tick();assert.equal(result.status,'quiet');assert.equal(h.calls.infer,1);assert.equal(h.calls.assessments.length,1);assert.equal(h.calls.delivered.length,0);assert.equal(h.calls.acts.length,0);assert.match(JSON.stringify(h.calls.prompt),/mock事实in:1/);
});
for(const block of ['disabled-chat','daily-cap','hourly-gap'])test('local planner can do private activity while speech is held by '+block,async()=>{
  const h=localPlannerHarness({context:block==='disabled-chat'?{chatEnabled:false}:{},state:block==='daily-cap'?{count:3}:block==='hourly-gap'?{lastSent:Date.now()-1000}:{},response:{speak:false,activity:'比较两种留白构图',intent:'延续构图问题',focus:mockFocus,interactionAssessment:simpleAssessment}});
  const result=await h.engine.tick();assert.equal(result.status,'activity');assert.equal(h.calls.acts.length,1);assert.equal(h.calls.delivered.length,0);assert.equal(h.state.count,block==='daily-cap'?3:0);assert.equal(h.state.activityCount,1);
});
test('local planner holds unrequested speech even if the model ignores chat-off',async()=>{
  const h=localPlannerHarness({context:{chatEnabled:false},response:{speak:true,text:'这条不应该发',interactionAssessment:simpleAssessment}});const result=await h.engine.tick();assert.equal(result.status,'quiet');assert.equal(h.calls.assessments.length,1);assert.equal(h.calls.delivered.length,0);
});
test('local planner activity cap remains independent and stops extra activity inference when chat also held',async()=>{
  const h=localPlannerHarness({context:{chatEnabled:false},state:{activityCount:3}});assert.equal((await h.engine.tick()).status,'waiting');assert.equal(h.calls.infer,0);
});
test('local planner changed context cannot save even a quiet stale assessment',async()=>{
  const h=localPlannerHarness({mutate:c=>{c.signature='new-facts';}});assert.equal((await h.engine.tick()).status,'cancelled');assert.equal(h.calls.assessments.length,0);assert.equal(h.calls.delivered.length,0);assert.equal(h.calls.acts.length,0);
});

function localContextHarness(){
  const settings={activeAccountId:'a',localChat:{enabled:true},owners:['12345'],life:{enabled:true,execute:true},agency:{enabled:true,autonomous:true},mood:{}};
  const config={enabled:true,initiate:false,explore:true,maxPerDay:{activities:4}},snapshot={signature:'facts-1'},calls={admit:[],retain:[]};
  const bundle={snapshot,state:{revision:1}},deps={settings,autonomyConfig:()=>config,effectiveUsers:()=>['12345'],privateInitiativeAllowed:()=>true,nonpaymentOpen:()=>false,localTurnScope:()=>({accountId:'a',personaId:'p',key}),calendarRole:()=>({meta:{}}),stopped:false,accountPaused:false,socket:{ready:true},recordsAllowed:()=>true,pausedConversation:()=>false,featureProfile:()=>({}),inDnd:()=>false,initiativeWindow:()=>true,lifeExecution:{asleep:()=>false},localTurns:new Map(),localForegroundAt:0,featureState:{generation:1},memories:{},messages:[input('1')],calendarNow:()=>({day:'2026-11-30',clock:'12:00'}),activePersona:()=>({id:'p'}),proactiveCheck:()=>'',operationContext:()=>[],initiativeConversation:()=>({replyState:'未回复原因未知',turns:[]}),privateInitiativeUnanswered:()=>true,lifeMemory:{lifeScene:()=>null},privateReadingInterest:()=>null,interactionFor:()=>bundle,interactionContext:()=> '互动事实',interactionBundlePrompt:()=> '互动事实',observeAgency:()=>{},CONTEXT_RULES:'参考',interestHint:()=>'',sleepAwarenessHint:()=>'',consumeMoodHint:()=>({text:''}),currentPersonaMood:()=>({}),textHash:v=>v,localScopeKey:()=> 'a:p:private:12345',initiativeEventFor:()=>null,personaPromptText:()=> '角色',walletNoticeFor:()=>null,wallet:null,retainInteraction:(...v)=>{calls.retain.push(v);return true;},admitPrivateInterest:async(...v)=>{calls.admit.push(v);return {ok:true,status:'admitted',delivery:'private-activity'};},recordInvocation:()=>{},readConversationContext:()=>{},queueOutgoing:()=>assert.fail('unexpected send'),saveFeatures:()=>{},requestLocalJson:()=>assert.fail('unexpected network')};
  const context=bind(localContextCode,'localInitiativeContext',deps);let callbacks;
  const tick=bind(localTickCode,'runLocalInitiativeTick',{...deps,localInitiative:null,localInitiativeContext:context,createLocalInitiative:opts=>{callbacks=opts;return {tick:async()=>({status:'mock'})};}});
  return {settings,config,bundle,calls,context,tick,get callbacks(){return callbacks;}};
}

test('actual local host context permits explore without initiate and carries the real activity cap',()=>{
  const h=localContextHarness(),c=h.context();assert.equal(c.allowed,true);assert.equal(c.chatEnabled,false);assert.equal(c.activitiesEnabled,true);assert.equal(c.activityLimit,4);assert.equal(c.interaction,h.bundle);assert.equal(c.interactionPrompt,'互动事实');
  h.config.explore=false;assert.equal(h.context().allowed,false);h.config.initiate=true;assert.equal(h.context().allowed,true);assert.equal(h.context().activitiesEnabled,false);
});
test('actual local host state revision alone does not invalidate its own persisted assessment',()=>{
  const h=localContextHarness(),before=h.context().signature;h.bundle.state.revision++;assert.equal(h.context().signature,before);h.bundle.snapshot.signature='new-fact';assert.notEqual(h.context().signature,before);
});
test('actual local host dispatches private interest through the shared life admission helper',async()=>{
  const h=localContextHarness();await h.tick();const c=h.context();assert.equal(await h.callbacks.act({context:c,request:'比较构图',intent:'继续构图项目',focus:mockFocus,reason:'继续好奇',readNext:false,signal:new AbortController().signal}),true);assert.deepEqual(h.calls.admit,[[key,'比较构图',{intent:'继续构图项目',focus:mockFocus,readingLead:null,reason:'继续好奇'}]]);assert.equal(h.calls.retain.length,0);
});
test('actual local host quiet assessment callback revalidates scoped facts before storing',async()=>{
  const h=localContextHarness();await h.tick();const c=h.context();h.callbacks.assess({context:c,assessment:simpleAssessment});assert.equal(h.calls.retain.length,1);h.bundle.snapshot.signature='other-facts';h.callbacks.assess({context:c,assessment:simpleAssessment});assert.equal(h.calls.retain.length,1);
});

test('API reflection uses the same full private persona as dialogue once, before the JSON task',async()=>{
  const settings={basePersona:'旧船票。'.repeat(280)+'基础末行',presetPrompts:{p:'覆盖层原文'},personae:[{id:'p'}]};
  const assemble=bind(extract('  function personaCardText(', '  function activePersona('),'personaPromptText',
    {settings,naturalPersonaText,personaDecisionPrompt,readPresetPrompt:()=>'',DEFAULT_BASE_PERSONA:''});
  const actor=key=>key==='private:other'?{id:'q',name:'他人',prompt:'其他人的角色卡',growthHint:'其他人的私密成长'}:
    key==='companion:desktop'?{id:'desk'}:{id:'p',name:'甲',prompt:'手写卡原文',growthHint:'当前私聊的成长'};
  const requests=[];
  const h=reflectHarness({judge:true,overrides:{activePersona:actor,personaPromptText:assemble,
    askModel:async(system,input)=>{requests.push({system,input});return '{}';}}});
  await h.run({key},'这次我真喜欢','我也想再听一遍。',h.meta);
  assert.equal(requests.length,1);
  const [{system,input}]=requests;
  assert.ok(system.startsWith(assemble(actor(key))+'\n'));
  for(const marker of ['覆盖层原文','手写卡原文','当前私聊的成长']){
    assert.equal((system+input).split(marker).length,2);
  }
  assert.doesNotMatch(system+input,/基础末行|其他人的角色卡|其他人的私密成长/);
  assert.equal(JSON.parse(input).reply,'我也想再听一遍。');
  assert.equal(JSON.parse(input).persona,undefined);
});

test('same-id persona edits discard both a late successful reflection and a late service error',async()=>{
  for(const fail of [false,true]){
    let card='first card',calls=0;
    const h=reflectHarness({judge:true,overrides:{personaPromptText:()=>card,askModel:async()=>{
      calls++;card='edited card';
      if(fail)throw Error('late service error');
      return JSON.stringify({interactionAssessment:simpleAssessment});
    }}});
    await h.run({key},'之前那句话','回应',h.meta);
    assert.equal(calls,1);
    assert.equal(h.calls.retain,0);
    assert.equal(h.soul.lastAnalysis.state,'cancelled');
  }
});

test('a reflection from a different chat or an older version is rejected before learning or inference',async()=>{
  for(const origin of [{chat:'private:another',personaVersion:'current'},{chat:key,personaVersion:'old'}]){
    let learned=0;
    const h=reflectHarness({judge:true,overrides:{auditById:()=>({...origin,accountId:'a',persona:'p'}),personaContextIdentity:()=> 'current',
      learningMemory:{observe(){learned++;}}}});
    await h.run({key},'仅原对话可见','旧回复',h.meta);
    assert.equal(learned,0);assert.equal(h.calls.ask,0);assert.equal(h.calls.retain,0);
  }
});
