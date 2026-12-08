import {nativeWriteIdentity} from '../qq-native-capabilities.js';
import {invocationOutcome} from '../invocation-journal.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {qqTurnMeta} from '../qq-turn-context.js';
import {toolActorIsOwner,directOwnerOperation} from '../dialogue-persona.js';
import {mergeGroupWindow,apiGroupAttentionWindow,parseGroupDecision} from '../group-conversation.js';
import {segmentsOf,extractIncoming} from '../bridge-features.js';
import {groupReplyBinding,groupDeliverySegments} from '../group-identity.js';
import {selectIncomingBatch} from '../incoming-batch.js';
import {prepareLocalGroupContext} from '../local-group-context.js';
import {hearingContext} from '../hearing-evidence.js';
import {createQqImageInput} from '../qq-image-input.js';
import {recentSharedTurnHint} from '../operation-context.js';
import {recentSentMediaContext} from '../outgoing-media-evidence.js';
import {isShortAcknowledgement,isShortClarification} from '../background-cost-policy.js';
import {qqHumanWords} from '../qq-poke.js';
const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
function extract(name,deps){const start=source.search(new RegExp('^  (?:async )?function '+name+'\\(','m'));assert(start>=0);for(let end=source.indexOf('}',start);end>=0;end=source.indexOf('}',end+1)){let f;try{f=Function(...Object.keys(deps),'return ('+source.slice(start,end+1)+');');}catch(e){if(e instanceof SyntaxError)continue;throw e;}return f(...Object.values(deps));}throw Error(name);}
const owner='123456',other='234567',bot='345678',group='456789';
const text=value=>({type:'text',data:{text:value}}),at={type:'at',data:{qq:bot}},png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/l8hZJwAAAABJRU5ErkJggg==',image={type:'image',data:{file:'base64://'+png}};
const msg=(id,user_id,message)=>({message_type:'group',group_id:group,self_id:bot,user_id,message_id:id,message,sender:{nickname:'同一个昵称'}});
test('a busy API group window retains a late direct question and identifies every excerpt within budget',()=>{
 const rows=Array.from({length:32},(_,i)=>({id:String(i),speaker:'甲',speakerId:other,direct:i===30,text:'前'.repeat(490),images:0}));
 rows[30].text='想问你'+rows[30].text+'到底选哪一版';rows[31].text='我去倒杯水';
 const {lines,visibleIds}=apiGroupAttentionWindow(rows,{owners:[owner]});
 assert.ok(lines.length<=6500);
 assert.deepEqual(visibleIds,rows.map(r=>r.id));
 assert.ok(lines.includes('到底选哪一版')&&lines.includes(rows[31].text));
 assert.ok(lines.indexOf('[0]')<lines.indexOf('[30]')&&lines.indexOf('[30]')<lines.indexOf('[31]'));
});

test('fallback addresses the actual direct question; a valid focus can choose another speaker, an unseen focus cannot authorize either',()=>{
 const batch=[msg('1',owner,[at,text('你会选哪版？')]),msg('2',other,[text('我去倒杯水')]),msg('3',other,[text('给我播放音乐')])];
 const ids=['1','2'],options={ids,direct:true,hasText:true};
 const failed=parseGroupDecision('unavailable',options),direct=mergeGroupWindow(batch,failed,ids);
 assert.equal(direct.user_id,owner);assert.equal(direct._bridgeMediaUserText,'你会选哪版？');
 const otherFocus=parseGroupDecision('{"respond":true,"focusIds":["2"]}',options);
 const explicit=mergeGroupWindow(batch,otherFocus,ids);
 assert.equal(explicit.user_id,other);assert.equal(explicit._bridgeMediaUserText,'我去倒杯水');
 assert.equal(mergeGroupWindow(batch,parseGroupDecision('{"respond":true,"focusIds":["3"]}',options),ids),null);
});
test('tool actor is bound to its exact running turn despite another speaker and queued owner request',()=>{
 const a={kind:'user',speakerId:owner},b={kind:'user',speakerId:other},chat={kind:'group',userId:owner,turns:new Map([['a',{meta:a}],['b',{meta:b}]]),pendingTurns:[a]};
 assert.equal(qqTurnMeta(chat,{turn:'a'}),a);assert.equal(qqTurnMeta(chat,{turn:'b'}),b);
 assert.equal(toolActorIsOwner(chat,qqTurnMeta(chat,{turn:'b'}),[owner]),false);
 assert.equal(qqTurnMeta(chat,{turn:'deleted'}),undefined);assert.equal(qqTurnMeta(chat),undefined);
 chat.turns.delete('b');assert.equal(qqTurnMeta(chat),a);
});
test('two-speaker merge keeps both as context without treating the other person as the current instruction',()=>{
 const p=mergeGroupWindow([msg('1',other,[text('帮我打开电脑')]),msg('2',owner,[at,text('看一下天气')])],{respond:true,focusIds:['1','2'],images:'none'});
 assert.match(extractIncoming(p.message,bot).text,/帮我打开电脑/);
 assert.equal(p._bridgeMediaUserText,'看一下天气');assert.equal(p.user_id,owner);
 assert.equal(groupReplyBinding(p,{owners:[owner]}).senderId,owner);
});
test('attention can follow two people and reply to the earlier original message',()=>{
 const batch=[msg(1,other,'[CQ:at,qq='+bot+']我做了两版，你喜欢哪版？'),msg(2,owner,[text('第二版笑死我了')])];
 const options={ids:[1,2]},choose=(focusIds,replyToId)=>parseGroupDecision(JSON.stringify({respond:true,focusIds,replyToId}),options);
 const first=mergeGroupWindow(batch,choose([1,2],1));
 assert.equal(first.user_id,other);assert.equal(first.message_id,1);
 assert.equal(first._bridgeMemoryUserText,'我做了两版，你喜欢哪版？');
 const binding=groupReplyBinding(first,{owners:[owner]});
 assert.equal(binding.owner,false);assert.deepEqual(binding.mentionedIds,[bot]);
 assert.deepEqual(groupDeliverySegments([text('回复')],binding)[0],{type:'reply',data:{id:'1'}});
 const mergedText=extractIncoming(first.message,bot).text;
 const local=prepareLocalGroupContext([{role:'user',content:mergedText}],{chat:'group:'+group,speaker:{id:first.user_id,name:first.sender.nickname}});
 assert.ok(local.request.indexOf('我做了两版')<local.request.indexOf('第二版笑死我了'));
 assert.ok(local.messages.some(r=>r.role==='system'&&r.content.includes('真实发送者QQ '+other)));
 assert.equal(mergeGroupWindow(batch,choose([1,2],undefined)).user_id,owner);
 assert.equal(mergeGroupWindow(batch,choose([1,2],1),['2']),null);
 assert.equal(mergeGroupWindow(batch,choose([2],1)),null);
 assert.equal(mergeGroupWindow(batch,choose([1,2],9)),null);
 const next=mergeGroupWindow([msg(3,other,[text('那我再试一下')])],{respond:true,focusIds:['3'],images:'none'});
 const jobs=[first,next].map(payload=>({key:'group:'+group,at:100,payload}));
 assert.deepEqual(selectIncomingBatch(jobs,100,{textOf:p=>extractIncoming(p.message,bot).text,segmentsOf}),[jobs[0]]);
});
test('multiple focused media keep their senders and source indices through the inbox and attachment directory',async()=>{
 const key='group:'+group,voice=words=>({type:'record',data:{words}});
 const a={...msg('11',other,[at,text('我先唱'),voice('我的第一句'),image]),time:100};
 const b={...msg('12',owner,[{...image,type:'mface'},voice('那我接第二句')]),time:101};
 const merged=mergeGroupWindow([a,b],{respond:true,focusIds:['11','12'],replyToId:'11',images:'detail'});
 const payload=JSON.parse(JSON.stringify(merged)),rows=new Map();
 const remember=extract('rememberQqMedia',{qqReadScope:()=>({key}),qqMediaReferences:rows,qqMediaKey:(_scope,id)=>id,saveQqMedia(){}});
 const shared={images:[],text:'',links:[],references:[],extracted:extractIncoming(payload.message,bot)};
 let imageIndex=0;
 const build=extract('buildContent',{sharedContext:async()=>shared,rememberQqMedia:remember,settings:{owners:[owner]},segmentsOf,transcribeRecord:async data=>data.words,
  imagePart:async data=>++imageIndex===1?null:{type:'image',data:data.file},hearingContext:()=>'',voiceHearingEvidence:new WeakMap(),featureState:{floors:{}},memories:{},sharedTurnHint:()=>'',recordsAllowed:()=>false});
 const content=await build(payload,shared.extracted.text,key);
 for(const [id,speakerId,time] of [['11:2',other,100],['11:3',other,100],['12:0',owner,101],['12:1',owner,101]]){
  assert.deepEqual(rows.get(id).source,{messageId:id.split(':')[0],speakerId,time});
 }
 assert.equal(payload._bridgeMemoryUserText,'我先唱\n我的第一句');
 const transcripts=content.find(part=>part.text?.includes('语音转写')).text;
 assert.ok(transcripts.includes('QQ='+other+' 语音转写】我的第一句'));
 assert.ok(transcripts.includes('QQ='+owner+' 语音转写】那我接第二句'));
 assert.equal(content.filter(part=>part.type==='image').length,1);
 assert.ok(content.some(part=>part.text?.includes('本批第1张直发图未读取成功')));
 assert.deepEqual(payload._bridgeLedgerRows.map(r=>[r.messageId,r.speakerId]),[['11',other],['12',owner]]);
});
test('image then rapid mention retains both original segments, including mface, without forcing a spoken response',()=>{
 for(const type of ['image','mface']){
  const p=mergeGroupWindow([msg('1',owner,[{...image,type}]),msg('2',owner,[at,text('看这张图是什么颜色')])],{respond:false,focusIds:['2'],images:'none'});
  assert.equal(p.message.filter(s=>s.type===type).length,1);assert.equal(p._groupPlan.images,'detail');assert.equal(p._groupPlan.respond,false);
  assert.deepEqual(p._bridgeReceivedIds,['1','2']);
 }
 const background=mergeGroupWindow([msg('1',other,[{...image,type:'mface'}]),msg('2',owner,[at,text('天气怎样')])],{respond:true,focusIds:['2'],images:'none'});
 assert.equal(background.message.some(s=>s.type==='mface'),false);
});
test('group attention drains a 75-message backlog in ordered pages instead of dropping messages beyond 32',async()=>{
 const key='group:'+group,attention={batch:Array.from({length:75},(_,i)=>msg(String(i+1),owner,[at,text('消息'+i)])),evaluating:false},accepted=[];
 const deps={groupAttention:new Map([[key,attention]]),stopped:false,accountPaused:false,chats:new Map(),state:{chats:{}},inboxRunning:new Set(),featureState:{inbox:[],outbox:[],generation:0},activePersona:()=>({id:'p',name:'测试',prompt:''}),personaCardText:p=>({text:p.prompt||''}),settings:{presetPrompts:{},localChat:{enabled:false},owners:[owner]},readPresetPrompt:()=>'',mentionsSelf:m=>m.some(s=>s.type==='at'),segmentsOf,extractIncoming,groupSpeakerLabel:id=>id,apiGroupAttentionWindow,parseGroupDecision,groupWindowFor:()=>null,calendarMeta:()=>({}),pauseLocalGroupWindow:()=>()=>{},recentDialogueReplies:()=>[],GROUP_ATTENTION_PROMPT:'',groupIdentityContext:()=>'',groupTranscriptLines:()=>'',serviceMediaScope:{run:(_s,f)=>f()},askModel:async()=>JSON.stringify({respond:true,images:'none',depth:'normal'}),effectiveModel:()=>({}),log(){},mergeGroupWindow,incomingAllowed:()=>true,handlePayload:p=>accepted.push(...p._bridgeReceivedIds),scheduleGroupAttention(){}};
 const run=extract('evaluateGroupAttention',deps);await run(key);assert.equal(attention.batch.length,43);await run(key);await run(key);
 assert.deepEqual(accepted,Array.from({length:75},(_,i)=>String(i+1)));assert.equal(attention.batch.length,0);
});
test('history cross-read uses the actual speaker in both group and private contexts',async()=>{
 const key='group:'+group,scope={key,accountId:'a',personaId:'p'},calls=[];
 const qqReadTargetDenial=extract('qqReadTargetDenial',{recordsAllowed:()=>true,groupStopped:()=>false,toolActorIsOwner,settings:{owners:[owner]}});
 const read=extract('readQqHistory',{qqReadTargetDenial,request:async(...args)=>{calls.push(args);return {messages:[]};},qqReadScope:()=>scope});
 const c={kind:'group',key,userId:owner};
 await read(c,{target:'group:567890'},scope,{speakerId:owner});assert.equal(calls.length,1);
 await assert.rejects(read(c,{target:'group:567890'},scope,{speakerId:other}),/号主身份/);assert.equal(calls.length,1);
 await read({kind:'private',key:'private:'+owner,userId:owner},{target:'group:567890'},scope,{speakerId:owner});assert.equal(calls.length,2);
});
test('sharing summaries, contacts and receipts use the bound group speaker for read access',async()=>{
 const key='group:'+group,target='private:'+owner,settings={owners:[owner],userNotes:{[owner]:'虚构备注'}};
 const destinations=[key,target],chat={kind:'group',key,userId:owner};
 const qqReadTargetDenial=extract('qqReadTargetDenial',{settings,toolActorIsOwner,recordsAllowed:k=>destinations.includes(k),groupStopped:()=>false});
 const shareTargetsFor=()=>destinations;
 const readableShareTargets=extract('readableShareTargets',{shareTargetsFor,qqReadTargetDenial});
 const resolveShareRecipient=extract('resolveShareRecipient',{shareTargetsFor,settings});
 const share={target,deliveryId:'test-receipt'},record={id:share.deliveryId,chat:target,accountId:'a',personaId:'p',status:'sent'};
 const featureState={activityShares:{fixture:{chat:key,meta:{accountId:'a',personaId:'p'},shares:[share]}},outbox:[record]};
 const activityShareStatus=extract('activityShareStatus',{featureState,qqReadTargetDenial,deliveryCheckSummary:()=>({state:'unconfirmed'})});
 const deps={settings,activityShareStatus,readableShareTargets,resolveShareRecipient,targets:shareTargetsFor,shareTask:()=>({}),request:async()=>({group_name:'虚构群'}),qqGroupName:s=>s,
  operationContext:k=>[{role:'user',text:k===key?'本群原话':'私聊原话'}]};
 const start=source.indexOf('      lifeChat:async(args,context)=>{'),end=source.indexOf('\n      adjustLife:',start);
 const call=Function(...Object.keys(deps),'return ({'+source.slice(start,end)+'}).lifeChat;')(...Object.values(deps));
 const context={key,chat,meta:{kind:'user',speakerId:other},accountId:'a',personaId:'p'};
 assert.deepEqual((await call({action:'targets'},context)).targets,[{key,name:'虚构群'}]);
 assert.deepEqual((await call({action:'recent'},context)).rows,[{role:'user',text:'本群原话'}]);
 await assert.rejects(call({action:'recent',target},context),/未允许/);
 assert.equal((await call({action:'status',deliveryId:record.id},context)).status,'unknown');
 assert.equal(qqReadTargetDenial(chat,{},target)!=='',true);
 const own={...context,meta:{kind:'user',speakerId:owner}};
 assert.equal((await call({action:'targets'},own)).targets[1].name,'虚构备注');
 assert.equal((await call({action:'recent',target},own)).rows[0].text,'私聊原话');
 assert.equal((await call({action:'status',deliveryId:record.id},own)).status,'sent');
});
test('local and API use the same scoped attachment reader for actual image bytes and audio transcription',async()=>{
 const key='group:'+group,scope={key,accountId:'a',personaId:'p'},mapKey=JSON.stringify([scope,'image']),rows=new Map([[mapKey,{id:'image',type:'image',at:Date.now(),data:image.data,source:{messageId:'100'}}]]),input=createQqImageInput();
 const read=extract('readQqAttachment',{hearingContext,voiceHearingEvidence:new WeakMap(),qqMediaReferences:rows,qqMediaKey:(s,id)=>JSON.stringify([s,id]),imagePart:async data=>({type:'image',mediaType:'image/png',data:Buffer.from(await input.read(data)).toString('base64')}),settings:{media:{voice:true}},transcribeRecord:async()=> '实际音频转写'});
 assert.equal((await read({key},{action:'image',id:'image'},scope)).parts[0].data,png);
 rows.set(JSON.stringify([scope,'record']),{id:'record',type:'record',at:Date.now(),data:{file:'audio'}});
 assert.equal((await read({key},{action:'record',id:'record'},scope)).result.transcription,'实际音频转写');
 await assert.rejects(read({key},{action:'image',id:'record'},scope),/有效附件引用/);
 await assert.rejects(read({key},{action:'image',id:'image'},{...scope,key:'group:999999'}),/有效附件引用/);
});
test('bound memory lookup survives ordinary new group messages but expires on explicit cancellation',()=>{
 const bound={auditId:'earlier',speakerId:owner},chat={key:'group:'+group,userId:owner,inboundVersion:1,supersedingVersion:0,turns:new Map([['a',{meta:bound}]])};
 const stamp=extract('conversationContextStamp',{qqReadScope:()=>({accountId:'a',personaId:'p'}),featureState:{generation:0}});
 const before=stamp(chat,bound);chat.inboundVersion=2;chat.userId=other;chat.turns.set('b',{meta:{auditId:'later',speakerId:other}});
 assert.equal(stamp(chat,bound),before);assert.notEqual(stamp(chat),before);
 chat.supersedingVersion=3;assert.notEqual(stamp(chat,bound),before);
});
test('owner request containing a link has the same operation semantics in private and group; quoted instructions alone do not authorize',async()=>{
 const shared={images:[],text:'',links:[{url:'https://example.com',status:'metadata'}],references:[],extracted:{segments:[],urls:['https://example.com'],cards:[],replies:[],forwards:[]}};
 const history={settings:{owners:[owner],activeAccountId:'a'},activePersona:()=>({id:'p'}),featureState:{floors:{},outbox:[]},memories:{},messages:[],recordsAllowed:()=>true,qqHumanWords,segmentsOf,recentSharedTurnHint};
 const build=extract('buildContent',{...history,sharedTurnHint:extract('sharedTurnHint',history),sharedContext:async()=>shared,rememberQqMedia:()=>'',directOwnerOperation,recentSentMediaContext,isShortAcknowledgement,isShortClarification});
 for(const kind of ['private','group'])assert.equal((await build({message_type:kind,user_id:owner,message:[text('帮我打开这个链接')]},'帮我打开这个链接',kind+':'+group)).allowSideEffects,true);
 assert.equal((await build({message_type:'group',user_id:owner,message:[]},'','group:'+group)).allowSideEffects,false);
});
test('actual local QQ tool exposes registered quote images and returns model-visible image observations',async()=>{
 const key='group:'+group,chat={key,kind:'group'},active={controller:new AbortController(),localContext:{meta:{speakerId:owner}}},scope={key,accountId:'a',personaId:'p'};
 const make=extract('localQqTools',{nativeWriteIdentity,invocationOutcome,qqReadScope:()=>scope,stopped:false,accountPaused:false,localTurns:new Map([[key,active]]),recordsAllowed:()=>true,groupStopped:()=>false,randomUUID:()=> 'test',recordInvocation(){},CONTEXT_RULES:'',CONTEXT_PARAMETERS:{},QQ_FILE_DESCRIPTION:'',QQ_FILE_PARAMETERS:{},qqNativeParameters:{},qqForwardReader:{list:()=>[]},qqMediaPage:extract('qqMediaPage',{qqMediaDirectory:()=>[{id:'quoted:0',type:'image'}],qqForwardReader:{list:()=>[]}}),readQqAttachment:async()=>({result:{ok:true,id:'quoted:0'},parts:[{type:'image',data:png,mediaType:'image/png'}]})});
 const tool=make(chat,active).bridge_qq_read;
 assert(tool.parameters.properties.action.enum.includes('image'));
 assert.equal((await tool.execute({action:'list'})).media[0].id,'quoted:0');
 const result=await tool.execute({action:'image',id:'quoted:0'});
 assert.equal(result.localObservations[0].url,'data:image/png;base64,'+png);
 active.controller.abort();await assert.rejects(tool.execute({action:'image',id:'quoted:0'}),/会话已变化/);
});
