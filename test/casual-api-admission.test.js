import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolveLocalMediaTask} from '../local-media-task.js';
import {localMediaPlanningCandidate} from '../local-media-planner.js';
import {directMediaIntent, selectMediaIntent, storedMediaIntent, mediaIntentHint, completeMediaReply, requestsImage, imageFirstReply, independentRequestedVoice} from '../media-intent.js';
import {isShortAcknowledgement,isShortClarification,mediaPreviewNeeded} from '../background-cost-policy.js';
import {contextTopicsFor} from '../context-demand.js';
import {naturalBubbleParts,stickerMessageGroups} from '../chat-bubbles.js';
import {cleanGeneratedReplyDividers} from '../local-reply.js';
import {replyAnchorHint} from '../operation-context.js';
import {groupTurnHint} from '../group-conversation.js';

test('speaker-owned plans do not become direct media jobs or implicit outfit lookups',()=>{
 for(const words of ['我想把头像换成一只站在秤上的猫','我准备把软件主题换成蓝色','我打算自己画张猫咪头像','我准备拍一张给朋友看','我准备给我妈拍一张合照','我打算录条语音给朋友','我打算自己做一个视频']){
  const direct=directMediaIntent(words),local=resolveLocalMediaTask(words);
  assert.deepEqual(direct.kinds,[],words);assert.equal(direct.draw,false,words);
  assert.deepEqual([local.image,local.video,local.speech],[false,false,false],words);
  assert.equal(localMediaPlanningCandidate(words),false,words);assert.equal(mediaPreviewNeeded(words),false,words);
  assert.deepEqual(contextTopicsFor(words),[],words);
 }
 assert.deepEqual(directMediaIntent('我自己留着那张照片。你拍一张给我看看').kinds,['image']);
 assert.equal(directMediaIntent('我准备好素材了，你来帮我画张头像').draw,true);
 assert.deepEqual(directMediaIntent('我想看看你的自拍').kinds,['image']);
 assert.equal(resolveLocalMediaTask('给我录条语音').speech,true);
 assert.deepEqual(contextTopicsFor('换成白裙'),['outfit']);
 assert.deepEqual(contextTopicsFor('那换成蓝色',{history:[{text:'你刚才说你想穿这身衣服？'}]}),['outfit']);
 const autonomous=selectMediaIntent('我自己在画鸭子',{confidence:.95,form:'image',reason:'我也想分享自己的画'});
 assert.deepEqual(autonomous.kinds,[]);assert.deepEqual(autonomous.suggestedKinds,['image']);
 assert.equal(autonomous.source,'contextual');
});

test('an embedded invitation keeps only the invited action, including without a comma',()=>{
 for(const words of ['我打算帮我爸拍一张全家福','我准备给你发语音','今晚我准备给你拍一张','我准备录条语音给我妈听你觉得咋样']){
  assert.deepEqual(directMediaIntent(words).kinds,[],words);
  assert.equal(localMediaPlanningCandidate(words),false,words);
 }
 for(const [words,expected] of [
  ['我想自己画但不会，你帮我画一张',['draw']],
  ['我自己打算录音，你打算发我语音吗',['voice']],
  ['我想自己拍一张照片你要不要也发张自拍',['image']],
  ['我自己打算拍张合照但能不能帮我录一段语音',['voice']],
  ['我打算自己画张猫但是想请你录条语音',['voice']],
  ['我准备拍张照片要不给我发条语音',['voice']],
 ]){
  const {kinds,draw}=selectMediaIntent(words);
  assert.deepEqual([...kinds,...(draw?['draw']:[])],expected,words);
  const local=resolveLocalMediaTask(words);
  assert.equal(local.image,expected.includes('image')||expected.includes('draw'),words);
  assert.equal(local.speech,expected.includes('voice'),words);
 }
 assert.deepEqual(selectMediaIntent('你要不要也发张自拍').kinds,['image']);
 assert.deepEqual(selectMediaIntent('你要不要先别发自拍').kinds,[]);
 assert.deepEqual(selectMediaIntent('我打算自己录音先别再发自拍',{form:'image',confidence:1}).kinds,[]);
});

test('the deployed API admission function reaches the host once with both ordinary chat and an acknowledged media offer',async()=>{
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
 const start=source.indexOf('  async function admit(chat, text, payload)'),end=source.indexOf('  function isSoloStickerTurn(',start);
 assert.ok(start>0&&end>start);
 const chat={key:'private:test',kind:'private',userId:'test',chatId:'test'},live={},sessionId='sample-session';
 const submitted=[],decisions=[],offer={role:'assistant',text:'要不要我发张照片给你？'};
 const noop=()=>{},empty=()=>'';
 const deps={
  runtimeStandby:empty,apiInvocationAllowed:()=>true,featureState:{floors:{}},chats:new Map([[sessionId,live]]),
  state:{chats:{[chat.key]:{sessionId}}},ctx:{get:()=>null,sessionController:{prompt:async request=>submitted.push(request)}},
  ensureSession:async()=>sessionId,rotateApiConversation:noop,configureModel:noop,installAgentContext:()=>true,pinApprovalPolicy:noop,
  MAX_PARTIAL_LOG:120,buildContent:async (payload,text)=>[{type:'text',text}],
  chatReplyAnchor:(_chat,_payload,text)=>text==='好'?offer:null,replyAnchorHint,
  turnReceiptHint:empty,messages:[],memories:{},stickerAvailabilityHint:empty,enrichConversation:noop,claimIncomingDirective:()=>null,
  prepareWalletContext:noop,prepareCalendarContext:noop,prepareWebsiteContext:noop,prepareVideoCards:noop,
  prepareMusicEvidence:noop,prepareMediaEvidence:noop,understandMediaRequest:async(words,_chat,anchor)=>{
   decisions.push(anchor);
   return selectMediaIntent(words,mediaPreviewNeeded(words,anchor?[anchor]:[])?{form:'image',purpose:'invited',confidence:.99}:{});
  },generationCooldowns:new Map(),generationKey:empty,mediaIntentHint,accountPaused:false,stopped:false,
  settings:{realism:{enabled:true}},clockStamp:empty,mediaShareHint:empty,isSoloStickerTurn:()=>false,personaPreamble:new Map(),sessionDigests:new Map(),
  featureProfile:()=>({}),auditForTurn:()=>({id:'audit'}),singingReferenceFor:noop,saveFeatures:noop,
  residenceParts:()=>[],conversationExecutionHint:empty,turnContextReady:new Set(),turnContexts:new Map(),
  promptBudget:{pack:()=>({})},recipientIdentity:empty,sessionInstructions:new Map(),randomUUID:()=>'request',markSubmissionStarted:noop,timeZone:'Asia/Shanghai',
  groupTurnHint,groupTranscripts:new Map(),groupTranscriptLines:empty,speakerIdentity:()=> '群友身份资料',
  groupReplyBinding:()=>null,groupReplyContext:()=> '群内引用资料',groupDisplayName:(card,nick)=>String(nick||card||'群友'),saveState:noop,
  log:noop,diagnosticFailure:e=>e.message,localIssueReply:e=>{throw e;},waitStyleForChat:empty,activePersona:()=>({}),sendText:noop,mind:null,calendarMeta:noop,
 };
 const admit=Function(...Object.keys(deps),'return ('+source.slice(start,end).trim()+');')(...Object.values(deps));
 for(const words of ['我想把头像换成一只猫','好']){
  await admit(chat,words,{user_id:'test',message_id:words,_bridgeMemoryUserText:words});
 }
 assert.deepEqual(decisions,[null,offer]);
 assert.equal(submitted.length,2);
 assert.deepEqual(live.pendingTurns.map(turn=>turn.mediaIntent.kinds),[[],['image']]);
 assert.ok(submitted[0].content.some(part=>part.text==='我想把头像换成一只猫'));
 const groupChat={key:'group:sample',kind:'group',userId:'test',groupPlan:{respond:true,depth:'brief',images:'none',reason:'preliminary-style-marker'}};
 deps.state.chats[groupChat.key]={sessionId};
 await admit(groupChat,'我想认真说',{user_id:'test',message_id:'group-turn',_bridgeMemoryUserText:'我想认真说'});
 const groupRequest=submitted.at(-1).content.map(part=>part.text).join('\n');
 assert.match(groupRequest,/群友身份资料\n群内引用资料/);
 assert.match(groupRequest,/我想认真说/);
 assert.doesNotMatch(groupRequest,/preliminary-style-marker|本轮群聊分寸/);
 assert.ok(!submitted.at(-1).content.some(part=>part.text===groupTurnHint()));
 const marks=[],cue='【本轮已触发的长期指令】看看另一张书单';
 deps.promptBudget.pack=content=>{assert.ok(!content.some(part=>part.text===cue));marks.push('packed');return {};};
 deps.claimIncomingDirective=()=>{marks.push('claim');let marked=false;return {cue,finish:s=>{if(!marked)marks.push(s);marked=true;}};};
 const recompile=()=>Function(...Object.keys(deps),'return ('+source.slice(start,end).trim()+');')(...Object.values(deps));
 const payload={user_id:'test',message_id:'fixture',_bridgeMemoryUserText:'好的'};
 for(const outcome of ['accepted','refused','unknown']){
   marks.length=0;deps.ctx.sessionController.prompt=async req=>{
     assert.deepEqual(marks,['packed','claim']);assert.deepEqual(req.content[0],{type:'text',text:cue});
     if(outcome==='unknown')throw Error('disconnected after submit');
     if(outcome==='refused')return {accepted:false};
   };
   if(outcome==='accepted')await recompile()(chat,'好的',payload);
   else await assert.rejects(recompile()(chat,'好的',payload));
   assert.deepEqual(marks,['packed','claim',({accepted:'presented',refused:'ready',unknown:'unknown'})[outcome]]);
 }
 marks.length=0;deps.promptBudget.pack=()=>{throw Error('budget failed');};
 await assert.rejects(recompile()(chat,'好的',payload));assert.deepEqual(marks,[]);

});

for(const isDesktop of [true,false])test('actual semantic preview to '+(isDesktop?'desktop':'mobile')+' transport respects who wanted the image',async()=>{
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
 const compile=(start,end,deps)=>{
  const from=source.indexOf(start),to=source.indexOf(end,from);
  assert.ok(from>=0&&to>from);
  return Function(...Object.keys(deps),'return ('+source.slice(from,to).trim()+');')(...Object.values(deps));
 };
 const cases=[
  {words:'你喜欢偏暖还是偏冷的颜色',purpose:'spontaneous',reply:'暖一点。',types:['text'],shares:0},
  {words:'你喜欢偏暖还是偏冷的颜色',reply:'暖一点。',types:['text'],shares:0},
  {words:'我也想瞅一眼',purpose:'invited',reply:'今天不想露脸。',types:['text'],shares:0},
  {words:'好',offer:true,reply:'这回照片发不过来。',types:['text'],shares:0},
  {words:'我也想瞅一眼',purpose:'invited',reply:'[图:窗外的路灯]',types:['image'],shares:0},
  {words:'你喜欢偏暖还是偏冷的颜色',purpose:'spontaneous',reply:'[图:落日下的红砖墙]',types:['image'],shares:1},
  {words:'先别发照片，文字说就好',purpose:'invited',reply:'[图:落日下的红砖墙]\n暖一点。',types:['text'],shares:0},
 ];
 for(const c of cases){
  let calls=0,shares=0;
  const delivered=[],noop=()=>{},echo=x=>x,settings={imagegen:{enabled:true}};
  const actor={key:'private:test',kind:'private',auditId:'test',turnKind:'user'};
  const preview=compile('  async function previewMediaForm(', '  function voiceRuntimeReadiness(',{
   explicitSingingIntent:()=>null,voiceRuntimeReadiness:()=>({available:true}),settings,selectMediaIntent,isShortAcknowledgement,isShortClarification,mediaPreviewNeeded,
   operationContext:()=>[],askModel:async(system)=>{calls++;assert.match(system,/spontaneous/);return JSON.stringify({form:'image',purpose:c.purpose,confidence:.96});},
   personaPromptText:()=>'',activePersona:()=>({prompt:''}),operationText:echo,effectiveModel:()=>'test',
  });
  const intent=await preview(c.words,actor.key,true,c.offer?{role:'assistant',text:'要不要我发张照片给你？'}:null,c.offer?null:{});
  assert.equal(calls,1);
  if(c.purpose==='spontaneous')assert.doesNotMatch(mediaIntentHint(intent),/请实际输出/);
  const audit={id:actor.auditId,status:'completed',userWords:c.words,mediaIntent:intent};
  const send=compile('  function sendTextNow(','  /* ---------------- NapCat',{
   isDesktop,settings,featureState:{generation:0,outbox:[]},groupStopped:()=>false,auditById:()=>audit,stripUnrequestedActions:echo,
   recipientDenial:()=>false,wrongOwnerAddress:()=>false,directMediaIntent,storedMediaIntent,completeMediaReply,explicitlyRequestsImage:requestsImage,
   companionSettings:()=>({}),removeDuplicatePassages:echo,imageFirstReply,independentRequestedVoice,cleanGeneratedReplyDividers,cfg:{plainText:false},naturalBubbleParts,
   chats:new Map(),state:{chats:{}},stopped:false,accountPaused:false,lifeExecution:null,calendarMeta:noop,activePersona:()=>({id:'p'}),
   setTimeout:fn=>queueMicrotask(fn),generationBlocked:()=>false,beginMediaShare:()=>{shares++;return 'share';},mediaShareCurrent:()=>true,
   beginMediaTask:()=>({task:{id:'t'}}),recordMediaTask:noop,saveFeatures:noop,beginGeneration:noop,endGeneration:noop,
   photoFor:async()=>'mock.png',finishMediaTask:noop,saveSettings:noop,completeMediaShare:noop,reviewImageForQQ:async()=>({status:'passed'}),imageCaptionForChat:async()=>'',
   burstSegments:text=>[{type:'text',data:{text}}],stickerMessageGroups,sendSegments:(_chat,segs)=>{delivered.push(...segs.map(v=>v.type));return 'receipt';},
   persistTextBubbles:async(_chat,chunks)=>{delivered.push(...chunks.map(()=>'text'));},log:noop,replyDeliveryFailure:(_chat,error)=>{throw error;},
  });
  await send(actor,c.reply);
  assert.deepEqual(delivered,c.types,c.words);assert.equal(shares,c.shares,c.words);
 }
 assert.deepEqual(storedMediaIntent({source:'contextual',kinds:['image'],request:'好'}).kinds,['image']);
 assert.deepEqual(storedMediaIntent({source:'contextual',kinds:['image'],request:'今天挺有意思的'}).kinds,[]);
 assert.equal(completeMediaReply('睡吧。',selectMediaIntent('就用刚才说的方式吧',{form:'voice',purpose:'invited',confidence:1})),'睡吧。');
 for(const draft of ['不开麦，嗓子想放假。','[skip]',''])assert.equal(completeMediaReply(draft,{kinds:['voice','image'],cover:true,request:'发张图再唱一首'}),draft);
 assert.equal(completeMediaReply('[语音:轻声]睡吧。',null,'不用发语音'),'睡吧。');
});
