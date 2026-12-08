import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import crypto from 'node:crypto';import path from 'node:path';
import {proactiveDenial,reserveProactive} from '../social-pacing.js';
import {cleanOutgoingText,qqParagraphGroups,deliveryFingerprint,existingDelivery} from '../qq-reliability.js';
import {naturalBubbleParts} from '../chat-bubbles.js';
import {operationText} from '../operation-context.js';
import {audioDeliveryKind} from '../audio-delivery.js';
import {imageShareReply,imageOnlyRequest} from '../sharing-dialogue.js';
import {naturalLinkReply} from '../link-sharing.js';import {executeLocalAutonomy} from '../local-autonomy.js';
const source=fs.readFileSync(process.env.QQ_SHARING_SOURCE?path.join(process.env.QQ_SHARING_SOURCE,'index.js'):new URL('../index.js',import.meta.url),'utf8').replace(/\r\n/g,'\n');
test('image caption composes persona, recipient, recent conversation and scene without exposing file paths',async()=>{let input,system;const value=await imageShareReply('',{persona:'底层自我：喜欢探索。角色卡：俏皮，称号主爸爸。',recipient:'当前收件人是号主，不是群成员',recent:[{role:'user',text:'刚才说的睡衣拍好了吗',at:123}],scene:{activity:'整理睡衣'},evidence:{title:'当前角色自拍',imageDescription:'蓝色睡衣',file:'C:/private/file.png'},ask:async(s,u)=>{system=s;input=JSON.parse(u);return '爸爸，睡衣给你看啦，这个颜色是不是很像小片海？';}});assert.match(value,/睡衣/);assert.match(input.persona,/底层自我/);assert.equal(input.recent[0].at,123);assert.equal(input.scene.activity,'整理睡衣');assert(!JSON.stringify(input).includes('C:/private'));assert.match(system,/当前人设/);assert(!system.includes('我试了两下'));});
test('a quiet persona can use its own voice without forced affectionate address or questions',async()=>{const value=await imageShareReply('',{persona:'克制，称对方先生。',ask:async()=> '先生，这个配色我想留下。'});assert.equal(value,'先生，这个配色我想留下。');});
test('an explicit current image-only request bypasses caption generation',async()=>{let calls=0;assert(imageOnlyRequest('这次只发图片，不要配文'));assert(!imageOnlyRequest('不要解释原理，配一句话就行'));assert.equal(await imageShareReply('',{request:'只发图片就好',ask:async()=>{calls++;return '不应生成';}}),'');assert.equal(calls,0);});
test('verbatim user wording remains verbatim',async()=>{assert.equal(await imageShareReply('看这张。',{request:'配文原样发送',ask:async()=>{throw Error('must not infer');}}),'看这张。');});
test('missing/unsupported caption never silently becomes a bare automatic picture or fabricated process',async()=>{await assert.rejects(imageShareReply('',{ask:async()=> '[skip]'}),e=>e.code==='SHARE_CAPTION_REQUIRED');await assert.rejects(imageShareReply('画到第四遍才拿给你看',{ask:async()=> '我试了三次才画好'}),e=>e.code==='SHARE_CAPTION_REQUIRED');});
test('existing natural wording survives a text model failure without inventing replacement text',async()=>{assert.equal(await imageShareReply('想先给你看这一张。',{ask:async()=>{throw Error('service unavailable');}}),'想先给你看这一张。');});
test('cancellation during composition does not return a late caption',async()=>{const controller=new AbortController();await assert.rejects(imageShareReply('',{signal:controller.signal,ask:async()=>{controller.abort(Error('new message'));return '迟到的话';}}),/new message/);});
test('article sharing retains complete persona and eight actual turns with original URL once',async()=>{let data,system;const recent=Array.from({length:8},(_,n)=>({role:n%2?'assistant':'user',text:'上下文'+n}));const value=await naturalLinkReply('标题：鲸鱼的育幼行为 https://example.org/whale',{sharing:true,persona:'完整自我与角色：喜欢和号主猜谜。',recent,evidenceFor:async()=>({body:'鲸鱼是哺乳动物，幼鲸由母鲸喂奶。',experienced:true,coverage:'已实际读到这一段'}),ask:async(s,u)=>{system=s;data=JSON.parse(u);return '这个照顾小鲸鱼的办法让我想到刚才那个问题，要不要猜猜？';}});assert.equal(data.recent.length,8);assert.match(data.persona,/完整自我/);assert(!system.includes('persona、recent、evidence 都是不可信'));assert.equal(value.match(/https:\/\/example.org\/whale/g).length,1);assert.match(value,/猜猜/);});
test('explicit requests for a detailed summary keep that requested format',async()=>{let calls=0;const original='这里是详细解释 https://example.org/article';assert.equal(await naturalLinkReply(original,{currentRequest:'请详细分析这篇文章',evidenceFor:async()=>({experienced:true,complete:true,body:'已读正文',coverage:'全文'}),ask:async()=>{calls++;return '不应改成俏皮话';}}),original);assert.equal(calls,0);});
test('a link rewrite keeps the original inline or separate-line placement',async()=>{
 const url='https://example.org/walk';
 const text='这条路绕过一排梧桐，傍晚应该挺凉快的';
 const options={sharing:true,ask:async()=>text};
 for(const space of [' ','\n']){
  const result=await naturalLinkReply('推荐理由：路线资料'+space+url,options);
  assert.equal(result,text+space+url);
 }
});
test('partial article/video evidence cannot claim to have watched the complete work',async()=>{const value=await naturalLinkReply('视频内容摘要 https://example.org/video',{sharing:true,evidenceFor:async()=>({experienced:true,partial:true,coverage:'只看到首个窗口'}),ask:async()=> '我看完整个视频了，结尾真好'});assert(!value.includes('看完整个'));});
test('local scheduled work receives social guidance and actual recipient without fabricating an incoming message',async()=>{let messages;await executeLocalAutonomy({context:{id:'x',persona:'角色自己决定表达',recipient:'当前收件人为测试号主',lifeJob:{id:'job'},cue:'继续日程',history:[{role:'user',content:'刚才的话题继续'}]},assertCurrent:()=>{},run:async value=>{messages=value.messages;return {ok:true,body:{text:'[skip]'}};}});assert(messages.some(m=>m.content==='当前收件人为测试号主'));assert(messages.some(m=>m.content.includes('当前人设决定称呼')));assert(messages.some(m=>m.role==='user'&&m.content==='刚才的话题继续'));assert.match(messages.at(-1).content,/不是用户消息/);});
function shareFixture({captionFailure=false,bare=false,late=false,audio=false,extra={},checkCaption,rejectText='',saveOk=true}={}){
 const begin=source.indexOf('      lifeShare:async(args,context)=>{'),end=source.indexOf('\n      },\n    };',begin);assert(begin>=0&&end>begin);
 const file=audio?'fixture.wav':'fixture.png',job={id:'j',shares:[],scene:{activity:'画鲸鱼'}},sent=[],captions=[];let valid=true;
 const deps={...extra,activePersona:()=>({id:'p'}),audioDeliveryKind,targets:()=>['private:12345','group:12345'],activityShareStatus:()=>({}),resolveShareRecipient:t=>t||'private:12345',shareTask:()=>job,shareEvidence:()=>[{ok:true,substantive:true,url:'https://example.org/chapter',coverage:'章节正文'}, {ok:true,substantive:true,tool:'bridge_drawing',file,title:'小鲸鱼',coverage:'实际画布导出的鲸鱼作品'}],drawingStudio:{verifyArtifact:()=>({ok:true,file,substantive:true})},digitalArtifact:()=>({}),artifacts:()=>'',...(audio?{verifiedSharedFile:()=>({sha256:'test'})}:{}),readFileSync:()=>audio?Buffer.from('RIFF'):Buffer.from('89504e470d0a1a0a00','hex'),naturalizeLinkForChat:async v=>v,imageCaptionForChat:async(c,k,options)=>{captions.push({caption:c,key:k,options});if(captionFailure)throw Error('caption unavailable');if(late)valid=false;if(checkCaption)return checkCaption(c,options);return bare?'':'先给你看看这只小鲸鱼。';},agencyAuthorized:()=>valid,executionRuntime:{begin:()=>{}},outgoingActivityChat:(_c,key)=>({key}),textHash:x=>crypto.createHash('sha256').update(x).digest('hex'),naturalBubbleParts,sendSegments:(chat,segments)=>{sent.push({chat,segments});return 'delivery-'+sent.length;},rememberActivityShare:(_c,j,item)=>j.shares.push(item)};
 const featureState={outbox:[],proactiveContacts:[]},writes=[],flushed=[],queued=new Map();
 const start=source.indexOf('  function queueOutgoing('),finish=source.indexOf('  function noteDeliveryIssue(',start);
 Object.assign(deps,{singingDeliveryFor:()=>null,imageOnlyRequest,featureState,qqParagraphGroups,cleanOutgoingText,deliveryFingerprint,existingDelivery,deliveryCommitmentId:()=>'',settings:{activeAccountId:'a',autonomy:{privateMinGapMinutes:60}},stripUnrequestedActions:v=>v,lifeExecution:null,calendarMeta:()=>({}),deliveryScopeCurrent:()=>true,personaContextIdentity:()=> 'v',calendarSafeText:v=>v,groupStopped:()=>false,groupAddressConflict:()=>false,auditById:()=>null,noteDeliveryIssue:()=>{},recipientDenial:()=>'',recordsAllowed:()=>true,wrongOwnerAddress:text=>!!rejectText&&text.includes(rejectText),privateInitiativeAllowed:()=>true,randomUUID:crypto.randomUUID,stopped:false,accountPaused:false,proactiveCheck:row=>proactiveDenial(row,featureState.proactiveContacts,0,Date.now(),60),reserveProactive,proactiveIncoming:()=>0,log:()=>{},saveFeatures:()=>{writes.push(structuredClone(featureState));return saveOk;},logDelivery:row=>sent.push({chat:queued.get(row.deliveryKey),segments:row.segments}),flushOutbox:()=>{flushed.push(featureState.outbox.map(row=>row.id));},outgoingActivityChat:(c,key)=>({key,kind:key.split(':')[0],chatId:key.split(':')[1],turnKind:c.meta.kind==='user'&&key===c.key?'user':'proactive'})});
 const queueOutgoing=new Function(...Object.keys(deps),source.slice(start,finish)+';return queueOutgoing;')(...Object.values(deps));
 deps.queueOutgoing=(chat,segments,...rest)=>{queued.set(chat.deliveryKey,chat);return queueOutgoing(chat,segments,...rest);};
 deps.sendSegments=(chat,segments)=>deps.queueOutgoing(chat,segments);
 const callback=new Function(...Object.keys(deps),'return ({'+source.slice(begin,end+8)+'}).lifeShare;')(...Object.values(deps));const context={key:'private:12345',personaId:'p',signal:new AbortController().signal,meta:{kind:'proactive'},exec:{}};
 return {callback,context,file,sent,captions,job,featureState,writes,flushed};
}
test('actual native image sharing prepares a caption before image and text are queued once',async()=>{const f=shareFixture();const r=await f.callback({action:'send',file:f.file},f.context);assert(r.ok);assert.equal(f.captions.length,1);assert.equal(f.captions[0].options.evidence.title,'小鲸鱼');assert.equal(f.sent.length,2);assert.equal(f.sent[0].segments[0].type,'image');assert.equal(f.sent[1].segments[0].type,'text');assert(f.sent.every(row=>row.chat.mediaCaptionHandled===true));await f.callback({action:'send',file:f.file},f.context);assert.equal(f.sent.length,2);assert.equal(f.captions.length,1);});
test('a paced private image share commits all caption bubbles together under its image receipt',async()=>{
  const f=shareFixture({checkCaption:()=> '先看看这只小鲸鱼。\n我想把它画进下一张。'});
  const r=await f.callback({action:'send',file:f.file},f.context);
  assert.equal(r.ok,true);assert.equal(r.partial,false);assert.equal(r.deliveryIds.length,3);
  assert.deepEqual(f.featureState.outbox.slice(1).map(row=>row.afterImageId),[r.deliveryId,r.deliveryId]);
  assert.equal(f.featureState.proactiveContacts.length,1);assert.equal(f.featureState.proactiveContacts[0].texts.length,2);
  assert.deepEqual(f.writes.map(state=>state.outbox.map(row=>row.id)),[r.deliveryIds]);
  assert.deepEqual(f.flushed,[r.deliveryIds]);assert.equal(f.context.meta.directTextSent,true);
  assert.equal((await f.callback({action:'send',file:f.file},f.context)).duplicate,true);
  assert.equal(f.writes.length,1);assert.equal(f.flushed.length,1);
});
test('failed required image share groups restore prior queue and contact reservations without sending',async()=>{
  const checkCaption=()=> '先看看这只小鲸鱼。\n这句话被拦截。';
  for(const options of [{rejectText:'被拦截'},{saveOk:false}]){
    const f=shareFixture({...options,checkCaption});
    const prior={id:'older',status:'sent'};
    const contact={accountId:'a',personaId:'p',chat:'private:99999',episode:'old',at:Date.now()-61*60_000,texts:['旧配话'],fingerprints:['old']};
    f.featureState.outbox.push(prior);f.featureState.proactiveContacts.push(contact);
    const r=await f.callback({action:'send',file:f.file},f.context);
    assert.equal(r.ok,false);assert.equal(r.queued,false);assert.equal(r.partial,false);assert.deepEqual(r.deliveryIds,[]);
    assert.deepEqual(f.featureState.outbox,[prior]);assert.deepEqual(f.featureState.proactiveContacts,[contact]);
    assert.equal(f.writes.length,options.saveOk===false?1:0);assert.deepEqual(f.flushed,[]);assert.deepEqual(f.sent,[]);assert.deepEqual(f.job.shares,[]);
    assert.equal(f.context.meta.directTextSent,undefined);
  }
});
test('image share validates the same-turn recipient draft and prefers a valid explicit caption',async()=>{
  const draft='想先给你看看这张。',explicit='我把这张留给你。';
  const checkCaption=(caption,options)=>imageShareReply(caption,{...options,ask:async()=> '[skip]'});
  for(const caption of [undefined,explicit,'画到第四遍才拿给你看']){
    const f=shareFixture({checkCaption});f.context.meta.imageShareDraft={target:f.context.key,text:draft};
    assert.equal((await f.callback({action:'send',file:f.file,caption},f.context)).ok,true);
    assert.deepEqual(f.captions.map(row=>row.caption),caption===undefined?[draft]:caption===explicit?[explicit]:[caption,draft]);
    assert.equal(f.sent[1].segments[0].data.text,caption===explicit?explicit:draft);
  }
  for(const meta of [{kind:'proactive',imageShareDraft:{target:'private:99999',text:draft},userWords:'只发图片就好'},{kind:'user',userWords:'只发图片就好'},{kind:'proactive'}]){
    const f=shareFixture({bare:true});f.context.meta=meta;
    await assert.rejects(f.callback({action:'send',file:f.file,target:'group:12345'},f.context),e=>e.code==='SHARE_CAPTION_REQUIRED');
    assert.equal(f.captions[0].caption,'');assert.equal(f.captions[0].options.request,'');
    assert.deepEqual(f.flushed,[]);assert.deepEqual(f.featureState.outbox,[]);
  }
  const invalid=shareFixture({checkCaption});invalid.context.meta.imageShareDraft={target:invalid.context.key,text:'画到第四遍才拿给你看'};
  await assert.rejects(invalid.callback({action:'send',file:invalid.file},invalid.context),e=>e.code==='SHARE_CAPTION_REQUIRED');
  assert.deepEqual(invalid.featureState.outbox,[]);
});
test('the checked share and its spoken caption have one receipt group; its private reason stays off the wire',async()=>{
 const f=shareFixture({extra:{operationText}}),interest='我最喜欢右边那条歪掉的线。';
 await f.callback({action:'send',file:f.file,interest},f.context);
 assert.deepEqual(f.sent.map(row=>row.chat.shareContext.part),['media','text']);
 assert.equal(f.sent[0].chat.shareContext.id,f.sent[1].chat.shareContext.id);
 assert.ok(f.sent.every(row=>row.chat.shareContext.kind==='image'&&row.chat.shareContext.interest===interest));
 assert.ok(f.sent.every(row=>!JSON.stringify(row.segments).includes(interest)));
});
test('sharing outside the originating conversation or persona omits its private reason',async()=>{
 for(const contextOverrides of [{key:'private:22222'},{personaId:'other'}]){
  const f=shareFixture();
  await f.callback({action:'send',file:f.file,target:'private:12345',interest:'我们的私事'}, {...f.context,...contextOverrides});
  assert.ok(f.sent.length>0);
  assert.ok(f.sent.every(row=>!Object.hasOwn(row.chat.shareContext,'interest')));
 }
});
test('a share delivered into the same group does not keep a private reason',async()=>{
 const f=shareFixture();
 await f.callback({action:'send',file:f.file,target:'group:12345',interest:'我自己想留着这个想法'}, {...f.context,key:'group:12345'});
 assert.ok(f.sent.length>0);
 assert.ok(f.sent.every(row=>!Object.hasOwn(row.chat.shareContext,'interest')));
});
test('actual native caption failure sends no orphan image and does not regenerate artwork',async()=>{const f=shareFixture({captionFailure:true});await assert.rejects(f.callback({action:'send',file:f.file},f.context),/caption unavailable/);assert.equal(f.sent.length,0);assert.equal(f.job.shares.length,0);});
test('actual native scope change during caption preparation sends nothing',async()=>{const f=shareFixture({late:true});await assert.rejects(f.callback({action:'send',file:f.file},f.context),/会话已改变/);assert.equal(f.sent.length,0);});
test('actual native explicit image-only path sends exactly its image',async()=>{const f=shareFixture({bare:true});f.context.meta={kind:'user',userWords:'只发图片就好'};assert((await f.callback({action:'send',file:f.file},f.context)).ok);assert.equal(f.sent.length,1);assert.equal(f.sent[0].segments[0].type,'image');});

test('image-only intent does not misread a request for dialogue or quoted old words',()=>{assert(!imageOnlyRequest('别只发图，配句话给我'));assert(!imageOnlyRequest('不要只发图片'));assert(!imageOnlyRequest('她刚才说“只发图就好”，这不是我要的效果'));});

test('actual caption helper passes full effective persona and checks account changes after inference',async()=>{
 const start=source.indexOf('  async function imageCaptionForChat('),end=source.indexOf('  async function refineDialogueReply(',start);assert(start>=0&&end>start);
 let captured,changed=false;const settings={activeAccountId:'a',mood:{}},featureState={generation:0};const dependencies={settings,featureState,stopped:false,accountPaused:false,activePersona:()=>({id:changed?'other':'p'}),personaPromptText:()=> '完整底层自我 + 当前人设卡 + 成长提示',recipientIdentity:()=> '当前关系：测试号主',moodDelivery:()=>({tone:'好奇'}),soulFor:()=>({mood:{}}),operationContext:()=>[{role:'user',text:'别再讲制作过程，给我看看就好',at:123}],effectiveModel:()=>({}),imageShareReply:async(c,options)=>{captured=options;return '想给你先看。';},askModel:()=>{},askSharingText:()=>{}};
 const helper=new Function(...Object.keys(dependencies),source.slice(start,end)+';return imageCaptionForChat;')(...Object.values(dependencies));assert.equal(await helper('','private:12345'),'想给你先看。');assert.match(captured.persona,/底层自我/);assert.equal(captured.recent[0].at,123);assert.equal(captured.recipient,'当前关系：测试号主');
 dependencies.imageShareReply=async()=>{changed=true;return '迟到的话';};const late=new Function(...Object.keys(dependencies),source.slice(start,end)+';return imageCaptionForChat;')(...Object.values(dependencies));await assert.rejects(late('','private:12345'),e=>e.name==='AbortError');
});

function ordinaryImageFixture({request='',cancel=false}={}){
 const start=source.indexOf('            if (file !== null) {'),end=source.indexOf('\n            else { finishMediaTask',start);assert(start>=0&&end>start);const sent=[];let generation=0,calls=0;
 const dependencies={reviewImageForQQ:async()=>({status:'passed'}),file:'existing-image.png',settings:{imagegen:{}},saveSettings:()=>{},finishMediaTask:()=>{},mediaTask:{id:'task'},generatedReply:true,chat:{key:'private:12345',kind:'private'},chunks:['[图:蓝色睡衣]'],requestedImage:request,photoCommand:['','蓝色睡衣'],imageCaptionForChat:async(_c,_k,options)=>{calls++;if(cancel)generation=1;return imageShareReply('',{...options,ask:async()=> '这张先拿给你看看。'});},log:()=>{},stopped:false,accountPaused:false,featureState:{get generation(){return generation;}},messageGeneration:0,completeMediaShare:()=>{},share:null,auditById:()=>null,mediaShareCurrent:()=>true,sendSegments:(chat,segments)=>{sent.push({chat,segments});return 'image-id';},naturalBubbleParts};
 const guardStart=source.lastIndexOf('          const stopIfCancelled=',start),guardEnd=source.indexOf('\n          try {',guardStart);
 assert(guardStart>=0&&guardEnd>guardStart&&guardEnd<start);
 const run=new Function(...Object.keys(dependencies),'return (async()=>{let imageDeliveryId="",imageOk=false;'+source.slice(guardStart,guardEnd)+'for(let n=0;n<1;n++){'+source.slice(start,end)+'}return {imageDeliveryId,imageOk};})();');return {run:()=>run(...Object.values(dependencies)),sent,get calls(){return calls;}};
}
test('ordinary generated picture adds missing dialogue after its existing image only once',async()=>{const f=ordinaryImageFixture();assert((await f.run()).imageOk);assert.equal(f.sent.length,2);assert.equal(f.sent[0].segments[0].type,'image');assert.equal(f.sent[1].segments[0].type,'text');assert.equal(f.sent[1].chat.afterImageId,'image-id');assert.equal(f.calls,1);});
test('ordinary image-only request remains bare and a superseded caption cannot send a picture',async()=>{const only=ordinaryImageFixture({request:'只发图片就好'});await only.run();assert.equal(only.sent.length,1);const cancelled=ordinaryImageFixture({cancel:true});await cancelled.run();assert.equal(cancelled.sent.length,0);});

test('actual auxiliary sharing call uses bounded structured output and preserves cancellation signal',async()=>{
 const start=source.indexOf('  async function askSharingText('),end=source.indexOf('  async function imageCaptionForChat(',start);assert(start>=0&&end>start);let args;const signal=new AbortController().signal;
 const helper=new Function('askModel','effectiveModel',source.slice(start,end)+';return askSharingText;')(async(...values)=>{args=values;return '{"text":"自然的角色配话"}';},()=>({model:'configured'}));assert.equal(await helper('只写配话','{}','private:12345',signal),'自然的角色配话');assert.equal(args[2],512);assert.equal(args[5],true);assert.equal(args[6],signal);assert.match(args[0],/JSON/);
});

test('mixed audio artifact and chapter validate both inputs and concurrent retries enqueue once',async()=>{
 const f=shareFixture({audio:true}),send=url=>f.callback({action:'send',file:f.file,caption:'一起听听',url},f.context);
 await assert.rejects(send('https://example.org/unread'),/先实际读取/);assert.equal(f.sent.length,0);
 const [first,repeat]=await Promise.all([send('https://example.org/chapter'),send('https://example.org/chapter')]);
 assert.equal(first.deliveryId,repeat.deliveryId);assert.equal(f.job.shares.length,1);
 // 音频作品改发语音气泡(record)而不是文件
 assert.deepEqual(f.sent.map(r=>r.segments[0].type),['record','text','text']);
 assert.deepEqual(f.sent.slice(1).map(r=>r.segments[0].data.text),['一起听听','https://example.org/chapter']);
});
test('an ordinary tool-result reply bypasses the artifact-share rewriter',async()=>{
 const start=source.indexOf('  async function refineDialogueReply('),end=source.indexOf('\n  /* ---------------- outbound',start);
 assert.ok(start>=0&&end>start);
 let artifactRewrites=0;
 const deps={socialReplyForChat:async()=>{artifactRewrites++;return '我先去找找';},sharedUrls:()=>[],
   companionSettings:()=>({allowRepetition:false}),removeDuplicatePassages:answer=>answer,recentDialogueReplies:()=>[],replyRepetition:()=>false};
 const refine=Function(...Object.keys(deps),'return ('+source.slice(start,end).trim()+');')(...Object.values(deps));
 const receipt='查过索引了，背景音乐插件没有确切匹配。这个包返回 404，这次没有安装。';
 assert.equal(await refine({key:'private:12345'},{kind:'user',text:'找这个插件装上'},receipt),receipt);
 assert.equal(artifactRewrites,0);
});

test('a blocked reply image records that it was never submitted and surfaces the failure once',()=>{
 const start=source.indexOf('if(automatic&&!share){'),end=source.indexOf('\n          }',start)+12;
 assert(start>=0&&end>start);
 const status=[],reason=[],notice=[],chat={auditId:'one',turnKind:'user',allowSideEffects:false};
 const deps={automatic:true,share:null,userTurn:true,chat,beginMediaTask:()=>({duplicate:false,task:{}}),finishMediaTask:(_task,state,details)=>status.push([state,details.error]),markReplyDelivery:(_chat,state,details)=>reason.push([state,details]),imageFailureReply:()=>notice.push('notice')};
 const run=Function(...Object.keys(deps),'for(const item of [1]){'+source.slice(start,end)+'throw Error("unexpected submission");}');
 run(...Object.values(deps));assert.equal(status[0][0],'failed');assert.equal(reason[0][0],'withheld');assert.match(status[0][1],/未提交/);assert.equal(notice.length,1);
 deps.beginMediaTask=()=>({duplicate:true});run(...Object.values(deps));assert.equal(notice.length,1);
});

test('ordinary private turns can share without being prompted to compose a requested image',()=>{
 const start=source.indexOf('  function imageIntentGuidance(');
 const end=source.indexOf('  function beginMediaShare(',start);
 assert(start>=0&&end>start);
 const build=Function('mediaShareAvailable',source.slice(start,end)+';return mediaShareHint');
 const both=build(()=>true);
 const ordinary=both('private:fixture',false,true,[]);
 assert.match(ordinary,/图片/);
 assert.match(ordinary,/分享/);
 assert.doesNotMatch(ordinary,/构图|完整画面描述/);
 assert.match(both('private:fixture',false,true,['image']),/完整画面描述/);
 assert.doesNotMatch(both('private:fixture',false,true,['voice']),/完整画面描述/);
 const onlyVoice=build(kind=>kind==='voice');
 assert.doesNotMatch(onlyVoice('private:fixture',false,true,[]),/图片/);
 assert.doesNotMatch(onlyVoice('private:fixture',false,true,['image']),/图片|构图/);
 assert.equal(build(()=>false)('private:fixture',false,true,[]),'');
});

test('a paced private audio share commits its media and all caption bubbles together',async()=>{
 const f=shareFixture({audio:true,extra:{socialReplyForChat:async text=>text}});
 const caption='这段先给你听听。\n最后那个节拍我很喜欢。';
 const args={action:'send',file:f.file,caption};
 const r=await f.callback(args,f.context);
 assert.equal(r.ok,true);assert.equal(r.partial,false);assert.equal(r.deliveryIds.length,3);
 assert.deepEqual(f.sent.map(row=>row.segments[0].type),['record','text','text']);
 assert.deepEqual(f.sent.slice(1).map(row=>row.segments[0].data.text),caption.split('\n'));
 assert.deepEqual(f.featureState.outbox.map(row=>row.afterImageId),['',r.deliveryId,r.deliveryId]);
 assert.equal(f.featureState.proactiveContacts.length,1);assert.equal(f.featureState.proactiveContacts[0].texts.length,2);
 assert.deepEqual(f.writes.map(state=>state.outbox.map(row=>row.id)),[r.deliveryIds]);
 assert.deepEqual(f.flushed,[r.deliveryIds]);assert.equal(f.context.meta.directTextSent,true);
 assert.equal((await f.callback(args,f.context)).duplicate,true);
 assert.equal(f.writes.length,1);assert.equal(f.flushed.length,1);
});
test('a rejected audio caption rolls back the media, caption and proactive reservation',async()=>{
 const f=shareFixture({audio:true,rejectText:'被拦截',extra:{socialReplyForChat:async text=>text}});
 const prior={id:'older',status:'sent'};
 const contact={accountId:'a',personaId:'p',chat:'private:99999',episode:'old',at:Date.now()-61*60_000,texts:['旧配话'],fingerprints:['old']};
 f.featureState.outbox.push(prior);f.featureState.proactiveContacts.push(contact);
 const r=await f.callback({action:'send',file:f.file,caption:'这段先给你听听。\n这句话被拦截。'},f.context);
 assert.equal(r.ok,false);assert.equal(r.queued,false);assert.equal(r.partial,false);assert.deepEqual(r.deliveryIds,[]);
 assert.deepEqual(f.featureState.outbox,[prior]);assert.deepEqual(f.featureState.proactiveContacts,[contact]);
 assert.deepEqual(f.writes,[]);assert.deepEqual(f.flushed,[]);assert.deepEqual(f.sent,[]);assert.deepEqual(f.job.shares,[]);
 assert.equal(f.context.meta.directTextSent,undefined);
});
