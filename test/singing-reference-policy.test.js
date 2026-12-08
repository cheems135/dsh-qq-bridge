import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {prepareQqFileUpload} from '../qq-file-sharing.js';
import {groupDeliverySegments} from '../group-identity.js';
import {requestedAudioDelivery} from '../audio-delivery.js';
import {selectReferenceSinging,singingUsedTitles,sameMusicReference,singingTitleKey,singingDeliveryIdentity,matchesSingingDelivery,usableCover} from '../singing-policy.js';
import {singingSegment,parseSingingRequest} from '../singing-plan.js';
import {qqParagraphGroups} from '../qq-reliability.js';
import {randomUUID} from 'node:crypto';
const source={title:'做个神仙',artist:'锦颜子',audio:'api/correct.mp3',songId:'3384328281',url:'https://music.163.com/song?id=3384328281',duration:206.016979,verified:true};
const reference={id:'provided',at:100,input:{id:'3384328281',url:source.url,title:source.title,author:source.artist}};
const cover={id:'stock',title:source.title,artist:source.artist,identityVerified:true,quality:'accepted',sourceSong:source,file:'saved.wav',at:1};
const old={...cover,id:'old',title:'烂奇迹',sourceSong:{...source,title:'烂奇迹',songId:'3458269805',audio:'api/old.mp3'}};
const host=readFileSync(new URL('../index.js',import.meta.url),'utf8');
function extract(name,deps){const start=host.search(new RegExp('^  (?:async )?function '+name+'\\(','m'));assert(start>=0);for(let end=host.indexOf('}',start);end>=0;end=host.indexOf('}',end+1)){let fn;try{fn=Function(...Object.keys(deps),'return ('+host.slice(start,end+1)+')');}catch(e){if(e instanceof SyntaxError)continue;throw e;}return fn(...Object.values(deps));}throw Error(name);}

test('a provided song is identified before lookup and never falls back to a default or model-selected old title',()=>{
 const result=selectReferenceSinging({request:'好呀',title:'烂奇迹',reference,versions:[old],sources:[source,old.sourceSong]});
 assert.equal(result.action,'generate');assert.equal(result.title,'做个神仙');assert.equal(result.audio,'api/correct.mp3');
});
test('with a reference, existing verified stock is reused even if previously sent, unreviewed or the workflow changed',()=>{
 for(const quality of ['accepted','unreviewed']){const result=selectReferenceSinging({request:'重新唱这个',reference,versions:[{...cover,quality}],sources:[source],usedTitles:['做个神仙']});assert.equal(result.action,'reuse');assert.equal(result.version.id,'stock');}
});
test('a rejected or deleted rendition cannot satisfy the archive lookup',()=>{
 for(const changes of [{quality:'rejected'},{deleted:true},{disabled:true},{identityVerified:false}])assert.equal(selectReferenceSinging({reference,versions:[{...cover,...changes}],sources:[source]}).action,'generate');
});
test('without a reference, only unsent stock is selected and all-exhausted stock stays empty without generation',()=>{
 assert.equal(selectReferenceSinging({request:'想听你唱',versions:[cover,old],usedTitles:['做个神仙']}).version.id,'old');
 assert.equal(selectReferenceSinging({request:'想听你唱',versions:[cover,old],usedTitles:['做个神仙','烂奇迹'],sources:[source]}).action,'empty');
 assert.equal(selectReferenceSinging({request:'唱首新歌',versions:[],sources:[source]}).action,'empty');
});
test('a named request without audio never gets substituted with another stock song or a generated default',()=>{
 assert.equal(selectReferenceSinging({request:'唱《另一首》',versions:[cover],sources:[source]}).action,'empty');
});
test('reference identity is scoped to the actual platform song and unresolved audio cannot select an old prepared song',()=>{
 assert.equal(sameMusicReference(source,reference.input),true);assert.equal(sameMusicReference(old.sourceSong,reference.input),false);
 const result=selectReferenceSinging({request:'唱这个',reference:{id:'new',input:{url:'https://example.org/new.mp3'}},sources:[source,old.sourceSong],versions:[old]});assert.equal(result.action,'need-source');assert.equal(result.title,undefined);
});
test('clip and full song remain separate when checking archives',()=>{
 const clip={start:0,end:30};assert.equal(selectReferenceSinging({reference,sources:[source],versions:[cover],segment:clip}).action,'need-source');
 assert.equal(selectReferenceSinging({reference,sources:[{...source,segment:clip,duration:30}],versions:[cover],segment:clip}).action,'generate');
});
test('an in-progress reference task is awaited rather than charged again',()=>{
 const result=selectReferenceSinging({reference,sources:[source],pending:[{id:'running',singing:{title:source.title,referenceId:reference.id}}]});
 assert.equal(result.action,'waiting');assert.equal(result.taskId,'running');
});
test('delivery history persists song titles and reserves queued/unknown recordings; a failed-before-send version is eligible again',()=>{
 const jobs=[{id:'q',status:'queued',singing:{title:'做个神仙'},segments:[{type:'record'}]},{id:'u',status:'unknown',singing:{title:'烂奇迹'},segments:[{type:'record'}]},{id:'f',status:'failed',singing:{title:'未发送'},segments:[{type:'record'}]}];
 assert.deepEqual(singingUsedTitles({history:{晴天:{}},jobs}).sort(),['做个神仙','晴天','烂奇迹'].sort());
});
test('real host selection uses only the provided reference and ignores stale configured music',()=>{
 const plan=extract('singingPlanFor',{settings:{activeAccountId:'a',voice:{runninghub:{sing:{songTitle:'烂奇迹'}}}},activePersona:()=>({id:'p'}),localAudioWorkflows:null,localSingingSources:null,singingSources:{list:()=>[source,old.sourceSong]},singingReferenceFor:()=>reference,musicContextByChat:new Map(),conversationScope:()=> 'scope',sameMusicReference,coverLibraryFor:()=>({list:()=>[old]}),singingUsageFor:()=>[],singingInventoryFor:()=>[old],featureState:{mediaTasks:[]},singingSegment,selectReferenceSinging});
 assert.equal(plan('好呀','private:12345').title,'做个神仙');
});
test('real resolution with no reference never acquires audio, including a forged source URL from the model',async()=>{
 const resolve=extract('resolveSingingPlanFor',{singingSegment,singingPlanFor:()=>({action:'empty',stockOnly:true}),localAudioWorkflows:null,localSingingSources:null,singingSources:{prepare:()=>{throw Error('must not upload');}}});
 assert.equal((await resolve('想听你唱','private:12345',{input:{url:'https://example.org/forged.mp3'}})).action,'empty');
});
test('both actual local and API render entrances reuse stock before any generator is touched',async()=>{
 for(const local of [false,true]){
  let observed;const render=extract('renderVoiceFile',{singingDeliveryIdentity,serviceSource:()=>local?'local':'legacy',resolveSingingPlanFor:async()=>({action:'reuse',version:cover,title:cover.title,reference}),localAudioWorkflows:{isLocal:()=>{throw Error('no local generation');}}});
  assert.equal(await render('','private:12345',{performance:'sing',onSingingPlan:p=>observed=p}),'saved.wav');assert.equal(observed.versionId,'stock');
 }
});
test('actual generator entry cannot charge when reference is absent and inventory is exhausted',async()=>{
 const render=extract('renderVoiceFile',{serviceSource:()=> 'legacy',resolveSingingPlanFor:async()=>({action:'empty',reason:'没有未重复库存'})});
 await assert.rejects(render('','private:12345',{performance:'sing'}),error=>error.code==='SINGING_REFERENCE_REQUIRED'&&error.nonRetryable===true);
});

test('reference recovery across restart uses the original same-persona music card and consumes it only on a delivery receipt',()=>{
 const scope='scope',messages=[{chat:'private:1',dir:'in',personaId:'p',accountId:'a',messageId:'music',time:100,text:'[分享卡片] 做个神仙'}];
 messages.push({chat:'private:1',dir:'in',personaId:'p',accountId:'a',text:'无 ID 的旧记录'});
 const featureState={inbox:[{key:'private:1',accountId:'a'},{key:'private:1',accountId:'a',at:100,payload:{message_id:'music',message:{cards:[{title:'做个神仙',id:'3384328281'}]}}}]};
 const referenceFor=extract('singingReferenceFor',{conversationScope:()=>scope,musicContextByChat:new Map(),featureState,textHash:v=>v,messages,activePersona:()=>({id:'p'}),settings:{activeAccountId:'a'},extractIncoming:x=>typeof x==='string'?{}:x,selectMusicInput:x=>x.cards?.[0]?reference.input:null,singingHistoryScope:()=> 'history',parseSingingRequest});
 const found=referenceFor('private:1');assert.equal(found.input.id,source.songId);
 const record=extract('rememberSingingDelivery',{featureState,textHash:()=> 'history',singingTitleKey,saveFeatures:()=>true});
 record({id:'delivery',status:'failed',personaId:'p',chat:'private:1',singing:{title:source.title,referenceAt:100}});assert(referenceFor('private:1'));
 record({id:'delivery',status:'sent',personaId:'p',chat:'private:1',singing:{title:source.title,referenceAt:100}});assert.equal(referenceFor('private:1'),null);
 assert(referenceFor('private:1',{referenceId:found.id}));
 assert.equal(referenceFor('private:other'),null);messages[0].personaId='another';assert.equal(referenceFor('private:1',{referenceId:found.id}),null);
});

test('the actual QQ queue refuses wrong-reference and repeated stock audio before dispatch, but allows ordinary speech',()=>{
 let current={title:source.title,versionId:cover.id,stockOnly:true},used=['做个神仙'],sent=0;
 const featureState={outbox:[],proactiveContacts:[]},audit={id:'turn',accountId:'a',status:'completed',outboxIds:[],singingReference:reference};
 const deps={featureState,settings:{activeAccountId:'a'},scheduledChatHeld:()=>false,lifeExecution:null,calendarMeta:()=>({}),activePersona:()=>({id:'p'}),deliveryScopeCurrent:()=>true,personaContextIdentity:()=> 'p',coverLibraryFor:()=>({isRejectedFile:()=>false}),auditById:()=>audit,deliveryCommitmentId:()=>'',calendarSafeText:v=>v,stripUnrequestedActions:v=>v,cleanOutgoingText:v=>v,groupStopped:()=>false,recipientDenial:()=>'',recordsAllowed:()=>true,wrongOwnerAddress:()=>false,qqParagraphGroups,randomUUID,singingDeliveryFor:()=>current,singingUsageFor:()=>used,singingTitleKey,matchesSingingDelivery,singingSegment,singingPlanFor:()=>({action:'reuse',reference,title:source.title,version:cover}),singingReferenceFor:()=>reference,privateInitiativeAllowed:()=>true,deliveryFingerprint:JSON.stringify,stopped:false,accountPaused:false,existingDelivery:()=>null,saveFeatures:()=>true,logDelivery:()=>{},flushOutbox:()=>{sent++;},log:()=>{}};
 const queue=extract('queueOutgoing',deps),chat={key:'private:1',kind:'private',chatId:'1',auditId:'turn',turnKind:'user',mediaCaptionHandled:true};
 assert.equal(queue(chat,[{type:'record',data:{file:'saved.wav'}}]),null);assert.equal(sent,0);assert.match(audit.error,/重复/);
 current={title:'烂奇迹',referenceId:reference.id};assert.equal(queue(chat,[{type:'record',data:{file:'wrong.wav'}}]),null);assert.equal(sent,0);assert.match(audit.error,/不一致/);
 current=singingDeliveryIdentity({title:source.title,reference,version:cover});assert(queue(chat,[{type:'record',data:{file:'correct.wav'}}]));assert.equal(sent,1);
 current=null;assert(queue(chat,[{type:'record',data:{file:'speech.wav'}}]));assert.equal(sent,2);
});

test('an old generic shared webpage is not inherited as a new song reference; explicit arbitrary music sites remain usable',()=>{
 const scope='scope',link='https://example.org/page',saved={id:'old-page',scope,input:{provider:'web',url:link},at:Date.now()-2*86400000};
 const state={singingReferences:{scope:saved}},read=extract('singingReferenceFor',{conversationScope:()=>scope,musicContextByChat:new Map(),featureState:state,textHash:x=>x,messages:[],activePersona:()=>({id:'p'}),settings:{activeAccountId:'a'},extractIncoming:()=>({}),selectMusicInput:()=>null,singingHistoryScope:()=> 'history',parseSingingRequest});
 assert.equal(read('private:1',{request:'唱《栀子花般的她》'}),null);
 assert.equal(read('private:1',{request:'请唱这个 '+link}).id,saved.id);
 saved.audioVerified=true;assert.equal(read('private:1',{request:'唱这个'}).id,saved.id);
 saved.audioVerified=false;saved.at=Date.now();assert.equal(read('private:1',{request:'唱这个'}).id,saved.id);
});

test('in-flight work belongs to the recording AND requested segment, including a repeated share',()=>{
 const clip={start:0,end:30}, sources=[source,{...source,segment:clip}];
 const pending=[{id:'running',singing:singingDeliveryIdentity({title:source.title,artist:source.artist,reference})}];
 assert.equal(selectReferenceSinging({reference,pending,sources,segment:clip}).action,'generate');
 assert.equal(selectReferenceSinging({reference:{...reference,id:'another-share'},pending,sources}).action,'waiting');
 const other={...source,artist:'另一位歌手',songId:'other-recording'};
 const ref={id:'second-share',input:{id:other.songId,title:other.title,author:other.artist}};
 assert.equal(selectReferenceSinging({reference:ref,pending,sources:[other]}).action,'generate');
 const otherTake={...other,artist:source.artist};
 assert.equal(selectReferenceSinging({reference:{...ref,input:{...ref.input,author:source.artist}},sources:[otherTake],versions:[cover],pending}).action,'generate');
});

test('song play, final identity check and real file-upload preparation keep the requested saved clip',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'qq-cover-format-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const filename=join(dir,'clip.wav'),bytes=Buffer.from('offline audio fixture');writeFileSync(filename,bytes);
 const clip={start:0,end:30},right={...cover,file:filename,sha256:createHash('sha256').update(bytes).digest('hex'),sourceSong:{...source,segment:clip}};
 const wrong={...cover,id:'wrong',artist:'其他歌手',sourceSong:{...source,songId:'other-recording'}};
 const chat={key:'private:12345',kind:'private',chatId:'12345',isOwner:true};
 const request='把这个前30秒的翻唱发成文件，我要下载保存',audit={id:'a1',accountId:'a',chat:chat.key,mediaUserWords:request,userWords:request,status:'completed',outboxIds:[],singingReference:reference};
 const state={outbox:[],proactiveContacts:[],mediaTasks:[]},inventory=[wrong,right],get=id=>inventory.find(r=>r.id===id);
 const deps={featureState:state,settings:{activeAccountId:'a',owners:['12345']},scheduledChatHeld:()=>false,lifeExecution:null,calendarMeta:()=>({}),activePersona:()=>({id:'p'}),deliveryScopeCurrent:()=>true,personaContextIdentity:()=> 'p',coverLibraryFor:()=>({get,isRejectedFile:()=>false}),auditById:()=>audit,deliveryCommitmentId:()=>'',calendarSafeText:v=>v,stripUnrequestedActions:v=>v,cleanOutgoingText:v=>v,groupStopped:()=>false,recipientDenial:()=>'',recordsAllowed:()=>true,wrongOwnerAddress:()=>false,qqParagraphGroups,randomUUID,singingUsageFor:()=>[],singingTitleKey,singingDeliveryIdentity,matchesSingingDelivery,selectReferenceSinging,singingSegment,singingPlanFor:(words,_key,opt)=>selectReferenceSinging({request:words,reference:opt.reference,segment:opt.segment,versions:inventory,sources:[source]}),singingReferenceFor:()=>reference,singingInventoryFor:()=>inventory,privateInitiativeAllowed:()=>true,deliveryFingerprint:JSON.stringify,stopped:false,accountPaused:false,existingDelivery:()=>null,saveFeatures:()=>true,logDelivery:()=>{},flushOutbox:()=>{},log:()=>{},toolActorIsOwner:()=>true,recentCoverInvocations:()=>[],usableCover,requestedAudioDelivery,pathToFileURL,publicCover:v=>v};
 deps.singingDeliveryFor=extract('singingDeliveryFor',deps);
 deps.queueOutgoing=extract('queueOutgoing',deps);
 const play=extract('songLibraryAction',deps),context={key:chat.key,chat,meta:{kind:'user',auditId:audit.id,userWords:request}};
 await assert.rejects(play({action:'play',id:wrong.id},context),/不一致/);
 assert.equal(deps.queueOutgoing({...chat,auditId:audit.id,singing:singingDeliveryIdentity({title:wrong.title,version:wrong,reference})},[{type:'record',data:{file:wrong.file}}]),null);
 assert.equal(state.outbox.length,0);
 assert.equal((await play({action:'play',id:right.id},context)).queued,true);
 const job=state.outbox[0];assert.equal(job.segments[0].type,'file');assert.equal(job.singing.versionId,right.id);
 const verify=extract('verifiedCoverUpload',{...deps,realpathSync,createHash,readFileSync});
 assert.equal(prepareQqFileUpload(job,f=>verify(f,job)).action,'upload_private_file');
 assert.deepEqual(groupDeliverySegments(job.segments,{mode:'reply',senderId:'12345',messageId:'111'}),job.segments);
 writeFileSync(filename,'changed');assert.throws(()=>prepareQqFileUpload(job,f=>verify(f,job)),/改变/);
 const stockOnly=extract('songLibraryAction',{...deps,auditById:()=>null,singingReferenceFor:()=>null});
 await assert.rejects(stockOnly({action:'play',id:wrong.id,title:wrong.title}, {...context,meta:{userWords:'把《另外一首歌》发给我'}}),/不一致/);
 assert.equal(selectReferenceSinging({request:'我想听《做个神仙》',versions:[cover,{...wrong,sourceSong:source}]}).action,'clarify');
 assert.equal(requestedAudioDelivery('我想听你唱这首','file'),'record');
 assert.equal(requestedAudioDelivery('别发文件，我只想听','file'),'record');
 assert.equal(requestedAudioDelivery('别忘了把音频发成文件'),'file');
});
