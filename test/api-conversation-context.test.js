import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {API_CONTEXT_REVISION,summarySourceKey,planConversationSummary,apiContextRotation,conversationHistory,conversationSeed,rememberConversationSummary,checkedConversationSummary,qqRecallTarget} from '../api-conversation-context.js';
import {invalidateInteractionSource} from '../interaction-continuity.js';
import {incomingLedgerRows} from '../incoming-batch.js';
import {calendarHistory} from '../calendar-history.js';
import {recentOperationContext,recentReplyAnchor} from '../operation-context.js';
import {createLifeMemory} from '../life-memory.js';
import {createMemoryHub} from '../memory-hub.js';
import {createMessageHistory,messageKey} from '../message-history.js';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
const ready={turns:new Map(),pendingTurns:[]};
test('handoff uses QQ event order, distinguishes forwarded material, and leaves transient notices out',()=>{
 const scope={key:'private:1',accountId:'a',personaId:'p',now:100,excludeIds:['91']};
 const row=(time,text,extra={})=>({chat:scope.key,accountId:'a',personaId:'p',time,dir:'in',text,...extra});
 const history=conversationHistory([
   row(25,'替我看看\n[转发] 我保证周一给你',{userText:'替我看看'}),
   row(30,'排队中',{dir:'out',delivery:'sent',deliveryRole:'progress'}),
   row(27,'已撤回的想法',{retracted:true}),row(50,'当前批消息',{messageId:'90',sourceMessageIds:['90','91']}),
   row(20,'离线时发的第一句'),row(101,'时钟偏到将来'),row(26,'[转发] 朋友自己的话',{userText:''})
 ],scope);
 assert.deepEqual(history.recent.map(r=>r.at),[20,25,26]);
 assert.match(history.recent[1].text,/^替我看看\n【QQ附带资料】\n\[转发\]/);
 assert.match(history.recent[2].text,/^【QQ附带资料】/);
});
test('old oversized history rotates even above the former 100 percent cutoff; an active turn never rotates',()=>{const rec={sessionId:'old',contextTokens:360000};assert.equal(apiContextRotation(rec,ready).rotate,true);assert.equal(apiContextRotation(rec,{...ready,turns:new Map([['task',{}]])},{force:true}).rotate,false);assert.equal(apiContextRotation(rec,{...ready,pendingTurns:[{}]}).rotate,false);});
test('warm short chats do not rotate at eight turns or merely reaching forty turns',()=>{
 const rec={sessionId:'s',contextPolicyVersion:API_CONTEXT_REVISION,contextBaseTokens:35000,contextTokens:45000,contextTurns:8};
 assert.equal(apiContextRotation(rec,ready).rotate,false);
 assert.equal(apiContextRotation({...rec,contextTurns:40},ready).rotate,false);
 assert.equal(apiContextRotation({...rec,contextTokens:65000,contextTurns:24},ready).rotate,true);
 assert.equal(apiContextRotation({...rec,contextTokens:65000,contextTurns:23},ready).rotate,false);
 assert.equal(apiContextRotation({...rec,contextTokens:77425,contextTurns:5},ready).rotate,false);
 assert.equal(apiContextRotation({...rec,contextTokens:110000,contextTurns:5},ready).rotate,true,'large tool output must still respect capacity');
 assert.equal(apiContextRotation(rec,ready,{force:true}).rotate,true);
 assert.equal(apiContextRotation({...rec,contextTokens:30000},ready,{windowTokens:32000}).rotate,true,'an explicitly smaller context window remains authoritative');
});
test('handoff keeps recent original messages apart from older sources, with account/persona and clear boundaries',()=>{const rows=Array.from({length:80},(_,i)=>({chat:'private:1',accountId:'a',personaId:'p',messageId:String(i),time:i+1,dir:i%2?'out':'in',text:'原话'+i}));rows.push({...rows[0],accountId:'other',text:'SECRET'}, {...rows[0],personaId:'other',text:'FOREIGN'});const h=conversationHistory(rows,{key:'private:1',accountId:'a',personaId:'p',floor:10,excludeIds:['79']});assert.equal(h.recent.length,24);assert.equal(h.recent.at(-1).text,'原话78');assert(h.older.every(r=>r.at>10&&r.at<h.recent[0].at));assert(!JSON.stringify(h).includes('SECRET'));assert(!JSON.stringify(h).includes('FOREIGN'));assert(conversationSeed({items:[{text:'未完成约定'}]},h.recent).includes('未完成约定'));});
test('invalid summary references fall back to real excerpts, rather than inventing a bridge memory',()=>{const rows=[{id:'s1',speaker:'甲',at:1,text:'还没做完，等你有空继续'}];const summary=checkedConversationSummary('{"items":[{"text":"已经完成付款","sourceIds":["fake"]}]}',rows);assert.equal(summary.method,'local-excerpts');assert(!JSON.stringify(summary).includes('已经完成付款'));assert(JSON.stringify(summary).includes('还没做完'));});
test('handoff summarizes only appended evidence, and rejects prior summaries after an edit or clear',()=>{
 const rows=Array.from({length:20},(_,i)=>({id:'s'+(i+1),at:i+1,role:i%2?'user':'assistant',speaker:'当前联系人',text:'这是第 '+i+' 条原始记录。'.repeat(16)}));
 const covered=rows.slice(0,18);
 const previous={method:'evidence-summary',sourceKey:summarySourceKey(covered),coveredSourceCount:18,items:[{text:'仍需跟进一个未完成约定',sourceIds:['s2']}]};
 const plan=planConversationSummary(rows,previous);
 assert.deepEqual(plan.sources.map(row=>row.id),['prior','s19','s20']);
 assert.strictEqual(planConversationSummary(covered,previous).reuse,true);
 assert.ok(JSON.stringify(plan.sources).length<JSON.stringify(rows).length/3);
 const checked=checkedConversationSummary(JSON.stringify({items:[{text:'既有约定仍有效',sourceIds:['prior']},{text:'新证据',sourceIds:['s19']}]}),plan.rows,plan.prior,{allowPrior:true});
 assert.equal(checked.items.length,2);
 assert.equal(planConversationSummary([{...rows[0],text:'对方明确纠正了原话'},...rows.slice(1)],previous).prior,undefined);
 assert.equal(planConversationSummary(rows.slice(9),previous).prior,undefined);
});
function extract(name,deps){const start=source.search(new RegExp('^  (?:async )?function '+name+'\\(','m'));assert(start>=0);for(let end=source.indexOf('}',start);end>=0;end=source.indexOf('}',end+1)){let factory;try{factory=Function(...Object.keys(deps),'return ('+source.slice(start,end+1)+');');}catch(e){if(e instanceof SyntaxError)continue;throw e;}return factory(...Object.values(deps));}throw Error(name);}
function fixture(){let summaryCalls=0,newSessions=0,stamp='v';const old={sessionId:'old',contextTokens:300000,preset:'p',workspace:'/chat',owner:true},live={...ready,sessionId:'old'},state={chats:{'private:1':old}},chats=new Map([['old',live]]);const rows=Array.from({length:45},(_,i)=>({chat:'private:1',accountId:'a',personaId:'p',time:i+1,dir:i%2?'out':'in',text:'接续话题'+i,messageId:String(i)}));const deps={personaDialogueLedger:()=>rows,contextHandoffs:new Map(),settings:{memory:{enabled:true},activeAccountId:'a',owners:['1']},apiInvocationAllowed:()=>true,state,chats,apiContextRotation,conversationHistory,checkedConversationSummary,fallbackConversationSummary:(r,p)=>checkedConversationSummary('invalid',r,p),CONTEXT_SUMMARY_RULE:'test',planConversationSummary,API_CONTEXT_REVISION,conversationContextStamp:()=>stamp,activePersona:()=>({id:'p'}),chatWorkspace:()=>'/chat',stopped:false,accountPaused:false,messages:rows,featureState:{floors:{}},memories:{},sessionDigests:new Map(),askModel:async()=>{summaryCalls++;return '{"items":[{"text":"话题仍在继续","sourceIds":["s1"]}]}';},effectiveModel:()=>({}),log:()=>{},clearSilenceTimer:()=>{},clearAfterTimer:()=>{},noteEvent:()=>{},randomUUID:()=> 'id',recordInvocation:()=>{},invocationScope:()=>({}),ensureSession:async(chat,opts)=>{assert.equal(state.chats[chat.key],old);assert(opts.validate());newSessions++;state.chats[chat.key]={sessionId:'new',contextSummary:opts.handoff};return 'new';},attachChat:(id,chat)=>chats.set(id,chat),cleanupPreviousConversation:async()=>{}};return {run:extract('rotateApiConversation',deps),deps,state,chats,old,live,get summaryCalls(){return summaryCalls;},get newSessions(){return newSessions;},change(){stamp='new';}};}
test('actual host handoff swaps mapping after summary, retains originals, and retires only the idle old session',async()=>{const f=fixture();assert.equal(await f.run({key:'private:1',chatId:'1',kind:'private'}),'new');assert.equal(f.newSessions,1);assert.equal(f.summaryCalls,1);assert.equal(f.state.chats['private:1'].contextSummary.items[0].text,'话题仍在继续');assert.equal(f.deps.messages.length,45);assert.equal(f.live.backendRetired,true);assert.equal(f.chats.has('old'),false);});
test('scope changes during summarization keep the original mapping and do not create a new session',async()=>{const f=fixture();f.deps.askModel=async()=>{f.change();return '{}';};const run=extract('rotateApiConversation',f.deps);assert.equal(await run({key:'private:1',chatId:'1',kind:'private'}),null);assert.equal(f.newSessions,0);assert.equal(f.state.chats['private:1'],f.old);});

test('handoff reuses a successful unchanged source set, including speaker and time',async()=>{
 const initial=fixture();await initial.run({key:'private:1',chatId:'1',kind:'private'});
 const known=initial.state.chats['private:1'].contextSummary;
 const f=fixture();f.old.contextSummary=known;
 await f.run({key:'private:1',chatId:'1',kind:'private'});
 assert.equal(f.summaryCalls,0);assert.deepEqual(f.state.chats['private:1'].contextSummary.items,known.items);
 assert.notEqual(summarySourceKey([{speaker:'我',at:1,text:'收到'}]),summarySourceKey([{speaker:'你',at:1,text:'收到'}]));
});

test('withdrawals stay out of recent lines, older evidence and restored summaries',()=>{
 const rows=Array.from({length:36},(_,i)=>({chat:'private:12345',accountId:'a',personaId:'p',dir:'in',messageId:String(10+i),time:i+1,text:'旧消息'+i}));
 const scope={key:'private:12345',accountId:'a',personaId:'p'};
 rows[1].text='已撤回的起点';rows[34].text='已撤回的终点';rows[35].text='更正为周日下午';
 const before=conversationHistory(rows,scope);
 const previous={items:[{text:'旧摘要写入已撤回的起点',sourceIds:['s2']}],method:'evidence-summary',coveredSourceCount:before.older.length,sourceKey:summarySourceKey(before.older)};
 assert.match(conversationSeed(previous,before.recent,before.older),/旧摘要/);
 rows[1].retracted=true;rows[34].retracted=true;
 const after=conversationHistory(rows,scope),seed=conversationSeed(previous,after.recent,after.older);
 assert.match(seed,/更正为周日下午/);assert.doesNotMatch(seed,/已撤回|旧摘要/);
 const plan=planConversationSummary(after.older,previous);
 assert.equal(plan.reuse,false);assert.equal(plan.prior,undefined);assert.doesNotMatch(JSON.stringify(plan.sources),/已撤回/);
});

test('QQ recall routes and ledger updates isolate account and chat, including a delayed combined input',()=>{
 const key='private:12345',selfId='67890',event={post_type:'notice',notice_type:'friend_recall',self_id:selfId,user_id:'12345',message_id:-73};
 assert.deepEqual(qqRecallTarget(event,selfId),{key,id:'-73'});
 assert.deepEqual(qqRecallTarget({...event,notice_type:'group_recall',group_id:'12345'},selfId),{key:'group:12345',id:'-73'});
 for(const change of [{self_id:'88888'},{user_id:selfId},{message_id:0},{post_type:'message'}])assert.equal(qqRecallTarget({...event,...change},selfId),null);
 const original={chat:key,accountId:'a',personaId:'p',dir:'in',messageId:'-71',sourceMessageIds:['-71','-73'],text:'两句合并的原话'};
 const deps={featureState:{companionSoul:{[key]:{own:{interaction:{accountId:'a',chat:key,reactions:[{sourceIds:['in:-73']}],thoughts:[],sourceFacts:[],revision:1}},other:{interaction:{accountId:'b',chat:key,reactions:[{sourceIds:['in:-73']}],thoughts:[],sourceFacts:[],revision:1}}}}},saveFeatures:()=>{},invalidateInteractionSource,settings:{activeAccountId:'a'},recordsStored:()=>true,recordsAllowed:()=>true,activePersona:()=>({id:'p'}),messages:[original,{...original,accountId:'b'},{...original,chat:'group:12345'}],state:{chats:{[key]:{sessionId:'s',preset:'p'}}},sessionDigests:new Map([['s','旧预载']]),recentWithdrawals:new Set(),withdrawalKey:(a,k,id)=>JSON.stringify([a,k,String(id)]),pruneMonitor:()=>{},recordCalendarRow:()=>{},log:()=>{}};
 let savedRecall=0;deps.saveState=()=>{savedRecall=deps.state.chats[key].recallRevision;};
 deps.messageHistory={putMany:()=>{},recall:()=>{}};deps.messageKey=r=>JSON.stringify([r.accountId,r.chat,r.messageId]);
 const clearances=[];
 deps.expressionLearning={clearCallbacks:(scope,options)=>clearances.push({scope,options})};
 deps.featureState.audits=[{id:'teaching',chat:key,accountId:'a',inboundIds:['-73']},{id:'other',chat:key,accountId:'b',inboundIds:['-73']}];
 const mark=extract('markQqWithdrawal',deps);mark(key,'b','-73');assert.equal(original.retracted,undefined);assert.equal(clearances.length,0);
 mark(key,'a','-73');mark(key,'a','-73');
 assert.equal(savedRecall,1);
 assert.deepEqual(clearances[0].scope,{key,accountId:'a'});
 assert.equal(clearances[0].options.accountId,'a');
 assert.ok(clearances[0].options.sourceIds.includes('dialogue:teaching'));
 assert.ok(!clearances[0].options.sourceIds.includes('dialogue:other'));
 assert.equal(deps.featureState.companionSoul[key].own.interaction.reactions.length,0);assert.equal(deps.featureState.companionSoul[key].other.interaction.reactions.length,1);
 assert.deepEqual(deps.messages.map(r=>!!r.retracted),[true,false,false]);assert.equal(deps.state.chats[key].recallRevision,1);assert.equal(deps.sessionDigests.has('s'),false);
 const record=extract('logMessage',deps);mark(key,'a','-99');record({chat:key,dir:'in',messageId:'-98',sourceMessageIds:['-98','-99'],text:'通知先于合并写入'});
 assert.equal(deps.messages.at(-1).retracted,true);
});

test('a withdrawal while the summary is being generated prevents installing its old evidence',async()=>{
 const f=fixture();
 f.deps.askModel=async()=>{f.old.recallRevision=1;return '{"items":[{"text":"过时的摘要","sourceIds":["s1"]}]}';};
 assert.equal(await extract('rotateApiConversation',f.deps)({key:'private:1',chatId:'1',kind:'private'}),null);
 assert.equal(f.newSessions,0);
});

test('individual QQ frames survive a merged input, partial recall, memory reload and audit backfill',()=>{
 const key='private:12345',accountId='a',personaId='p';
 const scope={key,accountId,personaId};
 const storage=()=>{const files=new Map();return {list:()=>[...files.keys()],read:k=>{
   if(!files.has(k))throw Object.assign(Error('missing'),{code:'ENOENT'});
   return structuredClone(files.get(k));
 },write:(k,v)=>files.set(k,structuredClone(v))};};
 const life=createLifeMemory({storage:storage(),config:()=>({life:{enabled:true},memory:{enabled:true,schedule:'daily'}}),allowed:()=>true,roles:()=>[]});
 const hub=createMemoryHub({storage:storage(),allowed:()=>true});
 const chat={...scope,kind:'chat'},self={...scope,kind:'life',key:''};
 const frames=['周末的票到了\n两张','暗号是纸飞机','周五见'].map((text,i)=>({at:Date.now()-1000+i,payload:{
   message_id:i+1,user_id:12345,sender:{nickname:'甲'},message:[{type:'text',data:{text}}]
 }}));
 const sourceRows=incomingLedgerRows(frames);
 const tombstones=new Set(),disk=new Map();
 const deps={settings:{activeAccountId:accountId},featureState:{},messages:[],state:{chats:{}},recentWithdrawals:new Set(),
   withdrawalKey:(a,k,id)=>JSON.stringify([a,k,String(id)]),recordsStored:()=>true,recordsAllowed:()=>true,
   activePersona:()=>({id:personaId}),messageKey:r=>r.messageId,saveFeatures(){},pruneMonitor(){},pendingHistory:new Map(),
   messageHistory:{putMany:rows=>rows.forEach(r=>disk.set(r.messageId,structuredClone(r))),recall:(_a,_k,id)=>tombstones.add(id),isWithdrawn:row=>tombstones.has(row.messageId)},
   recordCalendarRow:r=>{life.record(chat,r);hub.record(scope,r);life.noteConversation(self,{key,messageId:r.messageId,text:r.userText,at:r.time});},
   lifeMemory:life,memoryHub:hub,hubMeta:()=>scope,log:msg=>assert.fail(msg)};
 const callbackWithdrawals=[];
 const growthWithdrawals=[];
 deps.personaGrowth={withdrawSources:(account,chat,ids)=>growthWithdrawals.push({account,chat,ids})};
 deps.expressionLearning={clearCallbacks:(scope,options)=>callbackWithdrawals.push([scope.key,options.sourceIds])};
 const record=extract('logMessage',deps),mark=extract('markQqWithdrawal',deps);
 const aggregate={chat:key,dir:'in',messageId:'1',sourceMessageIds:['1','2','3'],text:'合并原话',incomingLedgerRows:sourceRows};
 record(aggregate);
 assert.deepEqual([...disk.keys()],['1','2','3']);
 mark(key,accountId,'2');
 assert.equal(growthWithdrawals[0].account,accountId);
 assert.equal(growthWithdrawals[0].chat,key);
 assert.ok(growthWithdrawals[0].ids.includes('2')&&!growthWithdrawals[0].ids.includes('1'));
 assert.deepEqual(conversationHistory([...disk.values()],scope).recent.map(r=>r.text),['周末的票到了\n两张','周五见']);
 assert.deepEqual(recentOperationContext(deps.messages,scope).map(r=>r.text),['周末的票到了\n两张','周五见']);
 assert.deepEqual(hub.recent(scope).map(r=>r.text),['周末的票到了\n两张','周五见']);
 assert.equal(life.snapshot(self).conversations[0].topic,'周五见');
 assert.equal(life.snapshot(chat).pendingDays[0].rows,2);
 const audits=[{chat:key,accountId,at:frames[0].at,persona:personaId,inboundIds:['1','2','3'],userWords:'周末的票到了 暗号是纸飞机 周五见'}];
 const backfill=calendarHistory({rows:[...disk.values()],audits,accountId,allowed:()=>true,isWithdrawn:r=>tombstones.has(r.messageId)});
 assert.deepEqual(backfill.entries.map(r=>r.userText),['周末的票到了\n两张','周五见']);
 deps.recentWithdrawals.clear();record(aggregate);hub.reload();life.reload();
 assert.equal(deps.messages[1].retracted,true);
 assert.ok(callbackWithdrawals.some(([target,ids])=>target===key&&ids.includes('2')&&!ids.includes('1')&&!ids.includes('3')));
 assert.equal(life.snapshot(chat).pendingDays[0].rows,2);
 assert.equal(hub.record(scope,{messageId:'2',dir:'in',text:'暗号是纸飞机'}),false);
 assert.equal(hub.preserve(scope,[{messageId:'2',dir:'in',text:'暗号是纸飞机'}],'session'),true);
 assert.equal(hub.recent(scope).some(row=>row.text.includes('暗号')),false);
 life.close();hub.close();
});
test('platform acceptance fixes queue order across readers, and queue notices cannot replace a social invitation',()=>{
 const scope={key:'private:12345',accountId:'a',personaId:'p',at:100,now:100,words:'好'};
 const row=(time,dir,text,extra)=>({time,dir,text,chat:scope.key,accountId:'a',personaId:'p',...extra});
 const ledger=[row(10,'out','周末一起听歌？',{messageId:'1',delivery:'sent',verification:{acceptedAt:80}}),
   row(50,'in','我刚下班',{messageId:'2'}),row(82,'out','在排队',{delivery:'sent',deliveryRole:'progress',verification:{acceptedAt:90}})];
 const expected=['我刚下班','周末一起听歌？'];
 assert.deepEqual(conversationHistory(ledger,scope).recent.map(x=>x.text),expected);
 assert.deepEqual(recentOperationContext(ledger,scope).map(x=>x.text),expected);
 assert.equal(recentReplyAnchor(ledger,{...scope,at:75}),null);
 assert.equal(recentReplyAnchor(ledger,scope).text,'周末一起听歌？');
});

function sessionRaceFixture(){
 const key='private:310001',state={chats:{}},creating=new Map(),history=[];
 const settings={activeAccountId:'first',owners:[]},featureState={revisions:{},floors:{},generation:0};
 let persona={id:'card-a',preset:'preset-a',prompt:'custom-a'},sequence=0;
 const gates=new Map();
 function pause(at){
   let enter,release;
   const started=new Promise(resolve=>{enter=resolve;});
   const pending=new Promise(resolve=>{release=resolve;});
   gates.set(at,()=>{enter();return pending;});
   return {started,release};
 }
 const checkpoint=at=>gates.get(at)?.();
 const ctx={get:()=>({get:()=>null}),sessionController:{
   async create(request){const sessionId='s'+(++sequence);history.push(['create',sessionId,request.agentPreset]);await checkpoint('create:'+sessionId);return {sessionId};},
   async resolveAgent(id){return await checkpoint('resolve:'+id)||{agent:{}};},
   async rename({sessionId}){await checkpoint('rename:'+sessionId);},cancel(){}
 }};
 const deps={ctx,settings,state,featureState,creating,chats:new Map(),stopped:false,recipientDenial:()=>'',recordsAllowed:()=>true,
   activePersona:()=>persona,personaContextIdentity:()=>JSON.stringify([settings.activeAccountId,persona]),chatWorkspace:chat=>settings.activeAccountId+'/'+chat.key,
   keepSessionAlive:async id=>{await checkpoint('keep:'+id);},buildSessionInstructions:(_chat,card,id)=>history.push(['card',id,card.id]),
   mkdirSync(){},saveState(){},saveFeatures(){},abortLocalTurn(){},memories:{},sessionDigests:new Map(),API_CONTEXT_REVISION:'test',preambleRev:()=>'',textHash:String,featureProfile:()=>({}),log(){}};
 const ensure=extract('ensureSession',deps),invalidate=extract('invalidateChat',deps);
 return {key,state,history,pause,settings,featureState,
   open:options=>ensure({key,kind:'private',chatId:'310001'},options),
   change(){persona={id:'card-b',preset:'preset-b',prompt:'custom-b'};invalidate(key);},
   clear(){invalidate(key,true);},
   edit(){persona={...persona,prompt:'replaced-in-place'};},
   count:()=>sequence};
}

test('cross-account dialogue reads exact archived peer and card, preserves evidence and rejects withdrawals after cache warming',()=>{
 const root=mkdtempSync(join(tmpdir(),'qq-persona-dialogue-'));
 try{
  const archive=createMessageHistory(()=>root);
  const key='group:12345',personaId='card-a',accountId='b';
  const rows=Array.from({length:36},(_,i)=>({accountId:'a',chat:key,personaId,dir:'in',time:100+i,messageId:String(i),speakerId:'23456',speakerName:'同学',text:'原来那句话'+i}));
  const current={...rows[35],accountId, time:200,text:'当前重复编号'};
  archive.putMany([...rows,{...rows[0],chat:'private:12345',text:'同号码私聊'},
    {...rows[1],messageId:'999',personaId:'other',text:'另一张卡'},{...rows[2],chat:'group:99999',text:'其他群'}]);
  const settings={activeAccountId:accountId,accounts:[{id:'a'},{id:'b'}]};
  const deps={messageHistory:archive,messageKey,settings,recordsStored:()=>true,recordsAllowed:()=>true,
    messages:[current,rows[2]],log(){}};
  const ledger=extract('personaDialogueLedger',deps);
  const scope={key,personaId,accountId,sharedPersona:true,excludeIds:['35'],now:300};
  const read=()=>conversationHistory(ledger(key,personaId,true),scope);
  const initial=read();
  assert.equal(initial.recent.length,24);assert.equal(initial.older.length,12);
  assert.deepEqual(initial.recent.at(-1),{source:'先前账号的聊天记录',at:135,role:'user',speaker:'同学',text:'原来那句话35',speakerId:'23456'});
  assert.doesNotMatch(JSON.stringify(initial),/同号码私聊|另一张卡|其他群|当前重复编号/);
  const summary={method:'evidence-summary',items:[{text:'从前聊天的摘记',sourceIds:['s3']}],sourceKey:summarySourceKey(initial.older),coveredSourceCount:12,fromSessionId:'旧会话'};
  const state={};rememberConversationSummary(state,key,{preset:personaId,contextSummary:summary});
  assert.doesNotMatch(JSON.stringify(state.personaSummaries),/旧会话|fromSessionId/);
  assert.match(conversationSeed(state.personaSummaries[key],initial.recent,initial.older,initial.hasPrior),/从前聊天的摘记/);
  archive.recall('a',key,'2');archive.recall('a',key,'35');
  const after=read(),seed=conversationSeed(state.personaSummaries[key],after.recent,after.older,after.hasPrior);
  assert.doesNotMatch(seed,/从前聊天的摘记|原来那句话(?:2|35)"/);
  assert.match(seed,/较早聊天记录/);
  archive.clear('a');deps.messages.splice(1);
  assert.equal(read().recent.length,0);
 }finally{rmSync(root,{recursive:true,force:true});}
});

test('host account switch opens a new execution session with only the matching card transcript summary',async()=>{
 const f=sessionRaceFixture();
 f.settings.memory={enabled:true};
 const old=await f.open(),record=f.state.chats[f.key];
 record.contextSummary={items:[{text:'聊天摘记',sourceIds:['s1']}],coveredSourceCount:1,sourceKey:'sig',method:'evidence-summary',fromSessionId:old};
 record.pendingTurns=['待发送'];record.toolApproval=true;
 rememberConversationSummary(f.state,f.key,record);delete f.state.chats[f.key];
 f.settings.activeAccountId='second';
 const fresh=await f.open(),next=f.state.chats[f.key];
 assert.notEqual(fresh,old);
 assert.equal(next.contextSummary.items[0].text,'聊天摘记');
 assert.ok(!next.toolApproval&&!next.pendingTurns&&!next.contextSummary.fromSessionId);
 f.change();await f.open();assert.equal(f.state.chats[f.key].contextSummary,undefined);
});

test('a late host creation cannot publish the old card or clear a newer in-flight request',async()=>{
 const f=sessionRaceFixture(),oldGate=f.pause('create:s1'),newGate=f.pause('create:s2');
 const old=f.open(),stale=assert.rejects(old,/会话身份已改变|会话已被替换/);await oldGate.started;
 f.change();
 const current=f.open();await Promise.resolve();assert.equal(f.count(),2);
 oldGate.release();await stale;
 assert.equal(f.state.chats[f.key],undefined);
 const same=f.open();newGate.release();
 assert.equal(await current,'s2');assert.equal(await same,'s2');assert.equal(f.count(),2);
 assert.equal(f.state.chats[f.key].preset,'card-b');
 assert.deepEqual(f.history.filter(e=>e[0]==='card'),[['card','s2','card-b']]);
});

test('a warm host is replaced once after a legacy upgrade, offline card edit, or QQ withdrawal',async()=>{
 for(const change of [
   f=>{delete f.state.chats[f.key].personaVersion;},
   f=>f.edit(),
   f=>{f.state.chats[f.key].recallRevision=1;},
 ]){
   const f=sessionRaceFixture();
   assert.equal(await f.open(),'s1');
   const original=f.state.chats[f.key];
   original.contextSummary={items:[{text:'只保留可复核的交接'}]};
   change(f);
   assert.equal(await f.open(),'s2');
   assert.equal(await f.open(),'s2');
   assert.ok(f.state.chats[f.key].personaVersion);
   assert.equal(f.state.chats[f.key].contextSummary,original.recallRevision?undefined:original.contextSummary);
 }
});

test('fresh or reused hosts waiting for resolve, keep-alive or rename cannot rebind a retired session',async()=>{
 for(const [reused,phase] of [[true,'resolve'],[true,'keep'],[false,'keep'],[false,'rename']]){
   const f=sessionRaceFixture();
   if(reused)await f.open();
   const gate=f.pause(phase+':s1');
   const old=f.open(),stale=assert.rejects(old,/会话身份已改变|会话已被替换/);await gate.started;
   f.change();const current=await f.open();assert.equal(current,'s2');
   const updates=f.history.length;
   gate.release(phase==='resolve'?{error:'gone'}:undefined);await stale;
   assert.equal(f.state.chats[f.key].sessionId,'s2');assert.equal(f.history.length,updates);
 }
});

test('clearing an empty conversation, switching accounts and editing a card in place invalidate pending creates',async()=>{
 for(const change of [f=>f.clear(),f=>{f.settings.activeAccountId='second';},f=>f.edit(),f=>{f.settings.owners=['310001'];}]){
   const f=sessionRaceFixture(),gate=f.pause('create:s1');
   const old=f.open(),stale=assert.rejects(old,/会话身份已改变|会话已被替换/);await gate.started;
   change(f);assert.equal(await f.open(),'s2');gate.release();await stale;
   assert.equal(f.state.chats[f.key].sessionId,'s2');
 }
});

test('a failed handoff leaves the previous host usable when its evidence changes during keep-alive',async()=>{
 const f=sessionRaceFixture();assert.equal(await f.open(),'s1');
 const oldRecord=f.state.chats[f.key],gate=f.pause('keep:s2');
 let valid=true;
 const fresh=f.open({fresh:true,handoff:{items:['stale']},validate:()=>valid});
 const skipped=assert.rejects(fresh,/接续/);await gate.started;
 valid=false;gate.release();await skipped;
 assert.equal(f.state.chats[f.key],oldRecord);assert.equal(await f.open(),'s1');
 assert.equal(f.state.chats[f.key].contextSummary,undefined);
});

test('ordinary admission never attaches a stale host or sends its failure notice into a new conversation',async()=>{
 const key='private:310001',chat={key,kind:'private',userId:'310001',chatId:'310001'};
 let release,enter,attachments=0,notices=0;
 const waiting=new Promise(resolve=>{enter=resolve;});
 const host=new Promise(resolve=>{release=resolve;});
 const deps={runtimeStandby:()=>'',apiInvocationAllowed:()=>true,featureState:{generation:1,revisions:{}},chats:new Map(),state:{chats:{[key]:{sessionId:'new'}}},stopped:false,accountPaused:false,
   rotateApiConversation:async()=>{},ensureSession:async()=>{enter();return host;},attachChat:()=>{attachments++;},sendText:()=>{notices++;},
   log(){},diagnosticFailure:e=>e.message};
 const admit=extract('admit',deps);
 const result=admit(chat,'刚下班',{message_id:'m'});
 const skipped=assert.rejects(result,/会话已改变/);
 await waiting;release('stale');await skipped;
 assert.equal(attachments,0);assert.equal(notices,0);assert.equal(deps.state.chats[key].sessionId,'new');
});
