import {createLocalAgent} from '../local-agent.js';
import {createQqNativeCapabilities,nativeWriteIdentity} from '../qq-native-capabilities.js';
import {invocationOutcome} from '../invocation-journal.js';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {createHash} from 'node:crypto';
import {audioDeliveryKind} from '../audio-delivery.js';import {createQqFileTransfer,normalizeQqFileNotice,QQ_FILE_DESCRIPTION,QQ_FILE_PARAMETERS} from '../qq-file-transfer.js';
const source=fs.readFileSync(new URL('../index.js',import.meta.url),'utf8');
function extract(name,deps){const start=source.search(new RegExp('^  (?:async )?function '+name+'\\(','m'));assert(start>=0);for(let end=source.indexOf('}',start);end>=0;end=source.indexOf('}',end+1)){try{return Function(...Object.keys(deps),'return ('+source.slice(start,end+1)+')')(...Object.values(deps));}catch(e){if(e instanceof SyntaxError)continue;throw e;}}throw Error(name);}
test('actual incoming host path retains file-only messages and normalizes upload notices',()=>{const rows=[],settings={activeAccountId:'a'},service=createQqFileTransfer({rows:()=>rows,save(){},authorize:()=>true});const receive=extract('receiveQqFilePayload',{stopped:false,accountPaused:false,normalizeQqFileNotice,settings,segmentsOf:p=>p,effectiveGroups:()=>['54321'],effectiveUsers:()=>['12345'],recordsAllowed:()=>true,groupStopped:()=>false,activePersona:()=>({id:'p'}),qqFileTransfer:service});
 for(const notice_type of ['offline_file','group_upload']){const p=receive({post_type:'notice',notice_type,self_id:'99999',user_id:'12345',group_id:'54321',file:{id:notice_type,name:'test.txt',size:6}});assert.equal(p.post_type,'message');assert(p.message.some(s=>s.type==='text'&&s.data.text.includes('bridge_qq_file')));assert.equal(p._bridgeMemoryUserText,'');}assert.equal(rows.length,2);
 const forbidden=receive({post_type:'notice',notice_type:'offline_file',self_id:'99999',user_id:'88888',file:{id:'not-allowed',name:'test.txt'}});assert.equal(forbidden.message.length,1);assert.equal(rows.length,2);
});
test('actual file host sends exactly one file segment through queue and reports platform state honestly',async()=>{const queued=[],chat={key:'private:12345',kind:'private',isOwner:true,turns:new Map([['t',{meta:{auditId:'audit'}}]])},scope={accountId:'a',personaId:'p',key:chat.key};const execute=extract('executeQqFile',{settings:{owners:['12345']},qqReadTargetDenial:extract('qqReadTargetDenial',{settings:{owners:['12345']},toolActorIsOwner:c=>c.isOwner===true,recordsAllowed:()=>true,groupStopped:()=>false}),toolActorIsOwner:c=>c.isOwner===true,groupSocialAutonomy:()=>false,outgoingActivityChat:(_c,key)=>({key,kind:key.split(':')[0],chatId:key.split(':')[1]}),nativeQqContext:()=>scope,qqFileTransfer:{list:()=>({ok:true,files:[]}),file:()=>'/art/notes.txt'},featureState:{outbox:[{id:'delivery',accountId:'a',personaId:'p',chat:'group:54321',status:'sent',segments:[{type:'file'}],verification:{state:'unconfirmed'},uploadReceipt:{coverage:'仅平台接受'}}]},resolveShareRecipient:target=>target==='group:54321'?target:'',verifiedSharedFile:file=>({file,sha256:'actual-hash',bytes:6}),localTurns:new Map(),textHash:x=>createHash('sha256').update(x).digest('hex'),queueOutgoing:(c,s)=>{queued.push({chat:c,segments:s});return 'delivery';},basename:p=>p.split('/').at(-1),audioDeliveryKind});
 const result=await execute(chat,{action:'send',id:'received-id',target:'group:54321'});assert.equal(result.status,'queued');assert.deepEqual(queued[0].segments,[{type:'file',data:{file:'/art/notes.txt',sha256:'actual-hash'}}]);assert.match(queued[0].chat.deliveryKey,/^qq-file:/);assert.equal(queued[0].chat.key,'group:54321');const state=await execute(chat,{action:'status',deliveryId:'delivery'});assert.equal(state.verification.state,'unconfirmed');assert.equal(state.coverage,'仅平台接受');await assert.rejects(execute({...chat,kind:'group',isOwner:false},{action:'send',file:'/art/notes.txt',target:'group:54321'}),/自主分享文件|发言者无权限/);
});
test('local model receives the actual file tool, and cancelled scope still blocks it',async()=>{const chat={key:'private:12345'},active={controller:new AbortController()},localTurns=new Map([[chat.key,active]]);let called=0;const make=extract('localQqTools',{nativeWriteIdentity,invocationOutcome,qqReadScope:()=>({key:chat.key}),stopped:false,accountPaused:false,localTurns,recordsAllowed:()=>true,groupStopped:()=>false,randomUUID:()=>String(Math.random()),recordInvocation(){},CONTEXT_RULES:'context',CONTEXT_PARAMETERS:{},QQ_FILE_DESCRIPTION,QQ_FILE_PARAMETERS,qqNativeParameters:{},executeQqFile:async()=>{called++;return {ok:true,files:[{name:'test.txt'}]};}});const tools=make(chat,active);assert.ok(tools.bridge_qq_file);assert.equal((await tools.bridge_qq_file.execute({action:'list'})).files[0].name,'test.txt');active.controller.abort();await assert.rejects(tools.bridge_qq_file.execute({action:'list'}),/会话已变化/);assert.equal(called,1);});

test('local QQ writes are single dispatch per turn with scoped receipts; repeated read calls observe again',async()=>{
 const chat={key:'private:12345',chatId:'12345',kind:'private'}, active={controller:new AbortController()};
 const context={accountId:'fixture',personaId:'p',key:chat.key,chatId:chat.chatId,kind:chat.kind};
 const requests=[],logs=[];let uncertain=false;
 const nativeQq=createQqNativeCapabilities({isOwner:()=>true,allowedUsers:()=>['12345'],request:async name=>{
   requests.push(name);
   if(uncertain&&name==='friend_poke')throw Object.assign(Error('timeout'),{deliveryUnknown:true,submitted:true});
   return {status:'ok',data:{}};
 }});
 const executeNativeQq=extract('executeNativeQq',{nativeQq,nativeQqContext:()=>context});
 const make=extract('localQqTools',{nativeWriteIdentity,invocationOutcome,qqReadScope:()=>context,stopped:false,accountPaused:false,
   localTurns:new Map([[chat.key,active]]),recordsAllowed:()=>true,groupStopped:()=>false,randomUUID:()=>String(logs.length),
   recordInvocation:r=>logs.push(r),CONTEXT_RULES:'',CONTEXT_PARAMETERS:{},QQ_FILE_DESCRIPTION,QQ_FILE_PARAMETERS,qqNativeParameters:{},executeNativeQq});
 const tools=make(chat,active);
 const batch=[['friend_poke',{user_id:'12345'}],['friend_poke',{user_id:12345}],['get_status',{}],['get_status',{}]];
 const run=async()=>{
   let n=0;
   const agent=createLocalAgent({tools,maxToolRounds:5,model:async()=>n++===0?{tool_calls:batch.map(([name,params],i)=>({id:'f'+i,function:{name:'bridge_qq_api',arguments:{action:'call',name,params}}}))}:'已核对'});
   return agent.run({messages:[{role:'user',content:'戳一次，再读两次状态'}]});
 };
 for(const unknown of [false,true]){
   uncertain=unknown;requests.length=0;logs.length=0;
   const result=await run();
   assert.deepEqual(requests,['friend_poke','get_status','get_status']);
   const [first,second]=result.receipts;
   assert.equal(second.duplicate,true);assert.equal(second.invocationId,first.invocationId);
   assert.equal(!!first.deliveryUnknown,unknown);assert.equal(first.ok,!unknown);
   assert.equal(logs.filter(l=>l.status==='unknown').length,Number(unknown));
 }
});
