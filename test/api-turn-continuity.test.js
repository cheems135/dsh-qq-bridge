import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {incomingLedgerRows} from '../incoming-batch.js';
import {requeueSupersededAdmissions} from '../inbox-recovery.js';
import {markSubmissionStarted} from '../qq-turn-context.js';
import {createPromptBudget} from '../prompt-budget.js';

const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
const section=(start,end)=>{
  const from=source.indexOf(start),to=source.indexOf(end,from+start.length);
  assert.ok(from>=0&&to>from,start);
  return source.slice(from,to);
};
const noop=()=>{},empty=()=>'',identity=x=>x,never=()=>false;
const words=['笑死了，就剩5毛了','价值5毛钱','那还剩多少？','还有吗','在吗'];
const ids=['1529951633','1924598574','2099958574','2199958575','2299958576'];
const makePayload=i=>({message_id:ids[i],user_id:'123',self_id:'321',sender:{nickname:'小明'},
  _bridgeMemoryUserText:words[i],message:[{type:'text',data:{text:words[i]}}]});
const readParts=parts=>parts.map(part=>part.text).join('\n');
const seed='【较早对话接续摘记】\n鲸鲸：我在的。\n【最近对话原话】\n小明：15:41 在吗';

function fixture({pending=[]}={}) {
  const session={id:'fixture'},key='private:123',chat={key,kind:'private',userId:'123'};
  const live={...chat,sessionId:session.id,turns:new Map()},chats=new Map([[session.id,live]]);
  const state={chats:{[key]:{sessionId:session.id,titleSynced:true}}},featureState={floors:{},audits:[],inbox:[]};
  const requests=[],replies=[],claims=[],preparations=[],cancels=[],contexts=new Map(),messages=[];
  const ctx={get:()=>null,on:(_name,handler)=>ctx.event=handler,sessionController:{
    cancel:({sessionId})=>cancels.push(sessionId),
    async prompt(request){
      requests.push(request);
      if(!pending.includes(requests.length-1))await ctx.event(session,{type:'turn/start',data:{turn:request.requestId}});
      return {accepted:true};
    }
  }};
  let uuid=0;
  const deps={ctx,chats,state,featureState,messages,settings:{activeAccountId:'profile',realism:{enabled:true}},
    log:noop,saveState:noop,saveFeatures:noop,runtimeStandby:empty,apiInvocationAllowed:()=>true,
    rotateApiConversation:noop,ensureSession:()=>session.id,configureModel:noop,installAgentContext:()=>true,
    pinApprovalPolicy:noop,MAX_PARTIAL_LOG:120,memories:{},chatReplyAnchor:noop,replyAnchorHint:empty,
    buildContent:async(payload,text)=>{preparations.push(payload.message_id);const part={type:'text',text};
      return Object.assign([part],{userParts:new Set([part])});},
    turnReceiptHint:empty,stickerAvailabilityHint:empty,enrichConversation:noop,
    prepareWalletContext:noop,prepareCalendarContext:noop,prepareWebsiteContext:noop,prepareVideoCards:noop,
    prepareMusicEvidence:noop,prepareMediaEvidence:noop,understandMediaRequest:()=>({kinds:[]}),
    generationCooldowns:new Map(),generationKey:empty,mediaIntentHint:empty,stopped:false,accountPaused:false,
    clockStamp:empty,mediaShareHint:empty,isSoloStickerTurn:never,personaPreamble:new Map(),sessionDigests:new Map(),
    featureProfile:()=>({}),singingReferenceFor:noop,conversationExecutionHint:empty,turnContexts:contexts,
    turnContextReady:new Set([session.id]),promptBudget:createPromptBudget(),recipientIdentity:empty,
    sessionInstructions:new Map(),randomUUID:()=>String(++uuid),markSubmissionStarted,timeZone:'Asia/Shanghai',
    claimIncomingDirective:(_chat,payload)=>{claims.push(payload.message_id);return null;},
    diagnosticFailure:e=>e.message,localIssueReply:e=>{throw e;},waitStyleForChat:empty,
    incomingLedgerRows,recentWithdrawals:new Map(),withdrawalKey:(...scope)=>scope.join(':'),
    lifeMemory:null,activePersona:()=>({id:'persona'}),personaContextIdentity:empty,effectiveModel:empty,
    effectiveServiceSources:()=>[],memoryFor:()=>({items:[]}),segmentsOf:value=>value,learningMemory:null,expressionLearning:null,mind:null,calendarMeta:empty,
    clearSilenceTimer:noop,clearAfterTimer:noop,apiModelScope:{run:(_scope,fn)=>fn()},invocationScope:noop,
    selfTest:null,lifeExecution:null,pauseLocalGroupWindow:noop,conversationContextStamp:empty,API_CONTEXT_REVISION:1,
    visibleAssistantText:turn=>turn.answer,extractExpressionTag:text=>({text}),stripUnrequestedActions:identity,
    restoreEffort:noop,silentConversationReply:never,refineDialogueReply:(_chat,_meta,answer)=>answer,
    shouldLookupReply:never,sendText:actor=>replies.push(actor.auditId),scheduleAfterthought:noop,scheduleSilence:noop
  };
  const compile=Function(...Object.keys(deps),
    section('  const MAX_TURN_CONTEXT_CHARS', '  function isSoloStickerTurn(')+
    section('  function auditById(', '  function logDelivery(')+
    section("  ctx.on('session/event', (session,event)=>apiModelScope.run", '  /* ---------------- lifecycle')+
    'return {admit, interrupt(key) {\n'+
    section('    const activeChat=chats.get(state.chats[key]?.sessionId);','    const carriesImage =')+'}};');
  const {admit,interrupt}=compile(...Object.values(deps));
  return {featureState,requests,replies,claims,preparations,cancels,contexts,live,digests:deps.sessionDigests,
    async receive(i,covered=[ids[i]]){
      const payload=makePayload(i);
      const at=Date.now()+i;
      featureState.inbox.push({key,accountId:'profile',at,status:'admitted',payload});
      interrupt(key);
      await admit(chat,words[i],{...payload,_bridgeReceivedIds:covered});
    },
    async end(i,answer='接上了。'){
      const turn=requests[i].requestId;
      const meta=live.turns.get(turn).meta;
      live.turns.get(turn).answer=answer;
      await ctx.event(session,{type:'turn/end',data:{turn,reason:{kind:'completed'}}});
      const audit=featureState.audits.find(row=>row.id===meta?.auditId);
      if(audit)audit.deliveryState='sent';
    }};
}

for(const last of [1,2])test('only the successor replies and receives every interrupted message '+last,async()=>{
  const f=fixture();
  for(let i=0;i<=last;i++){
    await f.receive(i);
    if(i)await f.end(i-1);
  }
  const audit=f.featureState.audits.at(-1),prompt=readParts(f.requests.at(-1).content);
  const history=JSON.parse(f.requests.at(-1).content.find(part=>part.text?.startsWith('【被打断的入站消息')).text.split('\n')[1]);
  assert.deepEqual(history.map(row=>[row.id,row.speaker,row.text]),ids.slice(0,last).map((id,i)=>[id,'小明',words[i]]));
  assert.ok(history.every(row=>Number.isFinite(row.at)));
  for(const previous of words.slice(0,last)){
    assert.equal(prompt.split(previous).length,2);
    assert.equal(audit.inputContent.split(previous).length,2);
    assert.ok(!f.contexts.get('fixture').includes(previous));
  }
  assert.deepEqual(audit.inboundIds,[ids[last]]);
  assert.deepEqual(audit.carriedIds,ids.slice(0,last));
  assert.deepEqual(f.live.carryInboundIds,[]);
  assert.deepEqual(f.claims,ids.slice(0,last+1));
  assert.deepEqual(f.preparations,f.claims);
  assert.equal(f.cancels.length,last);
  assert.deepEqual(f.replies,[]);
  await f.end(last);
  assert.equal(audit.status,'completed');
  assert.deepEqual(f.replies,[audit.id]);
  assert.equal(requeueSupersededAdmissions(f.featureState.inbox,f.featureState.audits,{accountId:'profile'}),0);
});

test('an interrupted pending successor passes its history to the next turn',async()=>{
  const f=fixture({pending:[1]});
  await f.receive(0);
  await f.receive(1);
  await f.end(0);
  assert.deepEqual(f.live.pendingTurns[0].carriedIds,[ids[0]]);
  await f.receive(2);
  assert.deepEqual(f.featureState.audits[2].carriedIds,ids.slice(0,2));
  assert.equal(f.featureState.audits[1].status,'superseded');
  await f.end(2);
  assert.deepEqual(f.replies,[f.featureState.audits[2].id]);
});

test('continuity excludes IDs already covered by the new batch',async()=>{
  const f=fixture();
  await f.receive(0);
  await f.receive(1,[ids[0],ids[1]]);
  assert.ok(!readParts(f.requests[1].content).includes('【被打断的入站消息'));
  assert.deepEqual(f.featureState.audits[1].inboundIds,ids.slice(0,2));
  assert.deepEqual(f.live.carryInboundIds,[]);
});

test('restart holds carried sources only after a later turn actually replied',()=>{
  const at=Date.now(),key='private:123',accountId='profile';
  const makeJob=()=>({key,accountId,at,status:'admitted',payload:makePayload(0)});
  const audit={id:'old',chat:key,accountId,at,inboundIds:[ids[0]],status:'superseded'};
  const replied={chat:key,accountId,at:at+1,status:'completed',inboundIds:[ids[1]],carriedIds:[ids[0]],deliveryState:'sent'};
  const silent={chat:key,accountId,at:at+1,status:'completed',inboundIds:[ids[1]],carriedIds:[ids[0]]};
  assert.equal(requeueSupersededAdmissions([makeJob()],[audit,replied],{accountId}),0);
  assert.equal(requeueSupersededAdmissions([makeJob()],[audit,silent],{accountId}),1);
  assert.equal(requeueSupersededAdmissions([makeJob()],[{...audit,submissionStartedAt:at}],{accountId}),1);
  assert.equal(requeueSupersededAdmissions([makeJob()],[audit],{accountId,outbox:[{auditId:'old',status:'unknown'}]}),0);
  assert.equal(requeueSupersededAdmissions([makeJob()],[audit],{accountId}),1);
});

test('an interrupted turn keeps the handoff seed for the successor',async()=>{
  const f=fixture();
  f.digests.set('fixture',{text:seed,attempts:0});
  await f.receive(0);
  assert.ok(readParts(f.requests[0].content).includes(seed));
  await f.receive(1);
  await f.end(0);
  assert.equal(f.digests.size,1);
  assert.equal(f.digests.get('fixture').attempts,2);
  assert.ok(readParts(f.requests[1].content).includes(seed));
  assert.ok(f.featureState.audits[1].inputContent.includes(seed));
  await f.end(1);
  assert.equal(f.digests.size,0);
});

test('the seed is re-injected until one turn actually completes',async()=>{
  const f=fixture();
  f.digests.set('fixture',{text:seed,attempts:0});
  await f.receive(0);
  await f.receive(1);
  await f.end(0);
  await f.receive(2);
  await f.end(1);
  assert.equal(f.digests.size,1);
  assert.equal(f.digests.get('fixture').attempts,3);
  assert.ok(readParts(f.requests[2].content).includes(seed));
  await f.end(2);
  assert.equal(f.digests.size,0);
});

test('a seed is dropped after three attempts without a completed turn',async()=>{
  const f=fixture();
  f.digests.set('fixture',{text:seed,attempts:0});
  for(let i=0;i<4;i++)await f.receive(i);
  for(let i=0;i<3;i++)assert.ok(readParts(f.requests[i].content).includes(seed),'attempt '+(i+1));
  assert.ok(!readParts(f.requests[3].content).includes(seed));
  assert.equal(f.digests.size,0);
});

test('a turn that completes without speaking keeps the seed',async()=>{
  const f=fixture();
  f.digests.set('fixture',{text:seed,attempts:0});
  await f.receive(0);
  await f.end(0,'');
  assert.equal(f.digests.size,1);
  await f.receive(1);
  assert.ok(readParts(f.requests[1].content).includes(seed));
  await f.end(1);
  assert.equal(f.digests.size,0);
});
