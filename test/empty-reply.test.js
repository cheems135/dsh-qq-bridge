import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {collectReadCompletion,completedReadFacts,collectAssistantMessage,visibleAssistantText,silentConversationReply,silentGroupReply} from '../group-conversation.js';
import {stripUnrequestedActions} from '../dialogue-only.js';
import {recipientIdentity} from '../contact-policy.js';

const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
const recovery=source.slice(source.indexOf('  async function recoverEmptyDialogueReply('),source.indexOf('  async function refineDialogueReply('));
const start=source.indexOf("  ctx.on('session/event',"),end=source.indexOf('  /* ---------------- lifecycle ---------------- */',start);

function fixture({kind='private',id='12345',text='',meta={},hadToolCalls=false,scopeStamp=()=>'scope',ask=async()=>JSON.stringify({text:'在呢，你想聊什么？'})}={}){
 const audit={id:'a',status:'queued',inputContent:'虚构的普通聊天资料，不含思考',mediaIntent:{},at:Date.now()},sent=[],issues=[],calls=[],turn={parts:text?[text]:[],visibleParts:text?[text]:[],reasoning:'PRIVATE_REASONING',readContextStamp:scopeStamp(),meta:{kind:'user',auditId:'a',text:'在吗',userWords:'在吗',inboundVersion:1,...meta},hadToolCalls};
 const chat={key:kind+':'+id,kind,chatId:id,inboundVersion:1,turns:new Map([[1,turn]]),pendingTurns:[]},chats=new Map([['session',chat]]);
 let listener;
 const deps={chats,recipientIdentity,settings:{owners:['12345'],userNotes:{'12345':'号主备注','54321':'普通联系人备注'},localChat:{enabled:false},activeAccountId:'a',realism:{}},state:{chats:{[chat.key]:{sessionId:'session',titleSynced:true}}},featureState:{generation:0},selfTest:null,stopped:false,accountPaused:false,cfg:{emptyReply:'NEVER_SEND_CONFIGURED_PLACEHOLDER'},API_CONTEXT_REVISION:'test',
  ctx:{on:(_event,fn)=>{listener=fn;}},apiModelScope:{run:(_scope,fn)=>fn()},invocationScope:()=>({}),visibleAssistantText,silentConversationReply,silentGroupReply,collectReadCompletion,completedReadFacts,collectAssistantMessage,qqReadScope:()=>({key:chat.key,accountId:'a',personaId:'p'}),conversationContextStamp:scopeStamp,recordsAllowed:()=>true,calendarSafeText:s=>s.replaceAll('sk-test-secret','[redacted]'),textOfContent:parts=>parts.filter(p=>p.type==='text').map(p=>p.text).join(''),reasoningOfContent:()=>'',
  conversationScope:()=> 'same-persona-account',activePersona:()=>({id:'p'}),personaPromptText:()=> '虚构成年朋友，平常交谈',DIALOGUE_ONLY_RULE:'',CONTEXT_RULES:'',CORE_CONTEXT_RULES:'',operationContext:()=>[{role:'user',text:'刚休息下来'}],effectiveModel:()=>({provider:'test',model:'test'}),
  askModel:async(...args)=>{calls.push(args);return ask(...args);},auditById:()=>audit,auditAnswerCap:()=>6000,saveFeatures:()=>{},saveState:()=>{},log:()=>{},reportBridgeIssue:issue=>issues.push(issue),diagnosticFailure:e=>String(e?.message||e),
  extractExpressionTag:text=>({text}),stripUnrequestedActions,learningMemory:null,expressionLearning:null,learningMeta:()=>({}),restoreEffort:async()=>{},lifeExecution:null,commitmentLedger:null,
  refineDialogueReply:async(_chat,_meta,text)=>text,refineStickerReply:async(_chat,_audit,text)=>text,markReplyDelivery:()=>{},shouldLookupReply:()=>false,
  sendText:(_chat,text)=>sent.push(text),messages:[],scheduleAfterthought:()=>{},scheduleSilence:()=>{}};
 Function(...Object.keys(deps),recovery+'\n'+source.slice(start,end))(...Object.values(deps));
 return {audit,sent,issues,calls,chat,turn,chats,settings:deps.settings,event:(type,data)=>listener({id:'session'},{type,data:{turn:1,step:1,...data}}),end:(reason={kind:'completed'})=>listener({id:'session'},{type:'turn/end',data:{turn:1,reason}})};
}

test('actual reasoning-only completion recovers text once, never exposing reasoning or the old placeholder',async()=>{
 const h=fixture();await h.end();
 assert.deepEqual(h.sent,['在呢，你想聊什么？']);assert.equal(h.calls.length,1);
 assert.equal(h.calls[0][2],1200);assert.equal(h.calls[0][5],true,'structured recovery disables DeepSeek thinking');
 assert.doesNotMatch(h.calls[0][1],/PRIVATE_REASONING/);assert.equal(h.audit.replyRecovery.status,'recovered');
 assert.equal(h.audit.answer,'在呢，你想聊什么？');assert.equal(h.issues.length,0);
});

test('ordinary text, explicit silence, group silence, already delivered and tool-only turns do not run recovery',async()=>{
 for(const options of [{text:'嗯，在这呢。'},{text:'[skip]'},{kind:'group'},{meta:{directTextSent:true}},{hadToolCalls:true}]){
  const h=fixture(options);await h.end();assert.equal(h.calls.length,0,JSON.stringify(options));
  assert.deepEqual(h.sent,options.text&&options.text!=='[skip]'?[options.text]:[]);
 }
});

test('the final QQ turn preserves chosen media and leaves an unanswered singing invitation silent',async()=>{
 const media=fixture({text:'[图:窗边的小猫]'});await media.end();assert.equal(media.calls.length,0);assert.deepEqual(media.sent,['[图:窗边的小猫]']);
 for(const draft of ['', '[skip]', '[语音:唱歌]']){
  const cover=fixture({text:draft});cover.audit.mediaIntent.cover=true;await cover.end();assert.equal(cover.calls.length,0);
  assert.deepEqual(cover.sent,draft==='[语音:唱歌]'?[draft]:[]);
 }
});

test('failed, empty or action-bearing recovery is visible as an issue and never sent as a successful reply',async()=>{
 for(const ask of [async()=>{throw Error('provider failed');},async()=>'{"text":""}',async()=>'{"text":"[语音:重做任务]"}',async()=>'not-json']){
  const h=fixture({ask});await h.end();assert.equal(h.calls.length,1);assert.deepEqual(h.sent,[]);
  assert.equal(h.audit.status,'failed');assert.equal(h.audit.deliveryState,'withheld');assert.equal(h.audit.replyRecovery.status,'failed');assert.equal(h.issues.length,1);
 }
});

test('an explicit recovered skip remains silent and a newer incoming message cancels stale recovery',async()=>{
 const silent=fixture({ask:async()=>'{"text":"[skip]"}'});await silent.end();assert.deepEqual(silent.sent,[]);assert.equal(silent.audit.status,'silent');
 let finish;const h=fixture({ask:()=>new Promise(resolve=>{finish=resolve;})});const task=h.end();
 assert.equal(h.calls.length,1);h.chat.inboundVersion++;finish('{"text":"这条已过时"}');await task;assert.deepEqual(h.sent,[]);
});

test('an empty turn cannot retry recovery twice even if the host repeats turn end',async()=>{
 const h=fixture();await h.end();await h.end();assert.equal(h.calls.length,1);assert.equal(h.sent.length,1);
});

test('a completed wordless reaction is not turned into a second request for dialogue',async()=>{
 const h=fixture({text:'（手停在屏幕上，贴了一会儿）'});await h.end();
 assert.deepEqual(h.sent,[]);assert.equal(h.calls.length,0);assert.equal(h.audit.replyRecovery,undefined);
});

async function readEvents(h,{declared='bridge_context',name=declared,action='get',scope,final=true,ok=true,other={},eventTurn=1,topics=['schedule'],data}={}){
 const args={action,topics},callId='c1';
 await h.event('assistant/message',{message:{content:[{type:'text',text:'我去查一下。'},{type:'tool-call',id:callId,name:declared,arguments:args}]}});
 await h.event('tool/call',{callId,name,arguments:args});
 const facts={ok,scope:scope||{accountId:'a',personaId:'p',chat:h.chat.key},topics:{schedule:{planned:{activity:'整理雨声卡',actual:false,planned:true,workspace:'SECRET_PATH'},jobs:[],conversations:['PRIVATE_CHAT'],note:'HIDDEN',coverage:'计划还没有完成'}},sourceIds:{owner:'PRIVATE_ID'}};
 if(final)await h.event('tool/result',{turn:eventTurn,message:{role:'tool',toolCallId:callId,source:{kind:'tool',callId},content:[{type:'text',text:JSON.stringify(data??facts)}],...other}});
}

test('native completed-read recovery binds the system prompt to each private recipient and preserves scoped facts',async()=>{
 for(const id of ['12345','54321']){
  const h=fixture({id,ask:async()=>'{"text":"整理雨声卡。"}'});
  await readEvents(h);await h.end();await h.end();
  assert.deepEqual(h.sent,['整理雨声卡。']);assert.equal(h.calls.length,1);assert.equal(h.audit.replyRecovery.cause,'completed-read');
  const [system,input]=h.calls[0],data=JSON.parse(input);
  assert.ok(system.includes('虚构成年朋友，平常交谈'));assert.ok(system.includes(recipientIdentity(h.chat.key,h.settings)));
  assert.deepEqual(Object.keys(data).sort(),['currentUser','readFacts']);assert.equal(data.currentUser,'在吗');
  assert.equal(data.readFacts[0].facts.schedule.planned.activity,'整理雨声卡');assert.doesNotMatch(input,/SECRET_PATH|PRIVATE_|HIDDEN|我去查|虚构的普通聊天/);
 }
});
test('a private read completion cannot use the former owner binding after a change',async()=>{
 let finish;
 const h=fixture({id:'12345',ask:()=>new Promise(resolve=>{finish=resolve;})});
 await readEvents(h);const task=h.end();
 assert.equal(h.calls.length,1);
 h.settings.owners=[];finish('{"text":"整理雨声卡。"}');await task;
 assert.deepEqual(h.sent,[]);
});

test('missing, failed, superseded, mixed, write and unknown tool receipts never turn an announcement into an answer',async()=>{
 for(const opts of [{name:'bridge_write'},{name:'bridge_diary',action:'write'},{declared:'bridge_other',name:'bridge_context'},{final:false},{data:{ok:true,status:'unknown',scope:{accountId:'a',personaId:'p',chat:'private:12345'},topics:{schedule:{sleeping:true}}}},{other:{isError:true}},{ok:false},{eventTurn:2},{scope:{accountId:'a',personaId:'other',chat:'private:12345'}}]){
   const h=fixture();await readEvents(h,opts);await h.end();
   assert.deepEqual(h.sent,[],JSON.stringify(opts));assert.equal(h.calls.length,0,JSON.stringify(opts));
 }
 const mixed=fixture();await readEvents(mixed);await mixed.event('tool/call',{callId:'write',name:'bridge_diary',arguments:{action:'write'}});await mixed.end();
 assert.equal(mixed.calls.length,0);assert.deepEqual(mixed.sent,[]);
 const undeclared=fixture();await readEvents(undeclared);await undeclared.event('assistant/message',{message:{content:[{type:'tool-call',id:'missing',name:'bridge_write'}]}});await undeclared.end();
 assert.equal(undeclared.calls.length,0);assert.deepEqual(undeclared.sent,[]);
 let stamp='a';const stale=fixture({scopeStamp:()=>stamp});await readEvents(stale);stamp='b';await stale.end();
 assert.equal(stale.calls.length,0);assert.deepEqual(stale.sent,[]);
});

test('explicit text or skip after reads wins, previously delivered turns and listening groups remain quiet',async()=>{
 for(const options of [{finalText:'[skip]'},{finalText:'整理雨声卡！'},{kind:'group'},{meta:{directTextSent:true}}]){
   const h=fixture(options);await readEvents(h);
   if(options.finalText)await h.event('assistant/message',{message:{content:[{type:'text',text:options.finalText}]}});
   await h.end();assert.equal(h.calls.length,0);assert.deepEqual(h.sent,options.finalText==='整理雨声卡！'?[options.finalText]:[]);
 }
 const action=fixture({ask:async()=>'{"text":"[收藏表情]"}'});await readEvents(action);await action.end();
 assert.equal(action.calls.length,1);assert.deepEqual(action.sent,[]);assert.equal(action.issues.length,1);
});

test('read fallback excludes private prose, internal guides, unrelated scenes and hollow records',async()=>{
 const scope={accountId:'a',personaId:'p',chat:'private:12345'};
 for(const [topics,sections] of [
   [['memory'],{memory:{text:'PRIVATE_USER_RECORD'}}],
   [['schedule','memes'],{schedule:{planned:{activity:'原名'}},memes:{text:'PRIVATE_SOURCE'}}],
   [['schedule'],{schedule:{current:{key:'private:98765',conversation:true,activity:'PRIVATE_CHAT'},jobs:[{}],coverage:'A_DESCRIPTION'}}],
   [['scene'],{scene:{planned:{},coverage:'A_DESCRIPTION'}}],
   [['devices'],{devices:{guide:'INTERNAL_GUIDE',enabled:true}}]
 ]){
   const h=fixture();await readEvents(h,{topics,data:{ok:true,scope,topics:sections}});await h.end();
   assert.equal(h.calls.length,0,JSON.stringify(topics));assert.deepEqual(h.sent,[]);
 }
 const h=fixture();await readEvents(h,{topics:['voice'],data:{ok:true,scope,topics:{voice:{text:'PRIVATE_TEXT',guide:'INTERNAL_GUIDE',enabled:false}}}});await h.end();
 assert.deepEqual(JSON.parse(h.calls[0][1]).readFacts[0].facts,{voice:{enabled:false}});
 const empty=fixture();await readEvents(empty,{action:'list',data:{ok:true,topics:[{}]}});await empty.end();assert.equal(empty.calls.length,0);
 const counts=fixture();await readEvents(counts,{declared:'bridge_qq_read',action:'list',data:{ok:true,pagination:{mediaTotal:0,forwardsTotal:0},forwards:['PRIVATE_MESSAGE']}});await counts.end();
 assert.deepEqual(JSON.parse(counts.calls[0][1]).readFacts[0].facts,{mediaTotal:0,forwardsTotal:0});
});
