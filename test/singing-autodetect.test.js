import test from 'node:test';
import {cleanGeneratedReplyDividers} from '../local-reply.js';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {requestsSinging,requestsDifferentCover,selectMediaIntent,mediaIntentHint,completeMediaReply,directMediaIntent,imageFirstReply,independentRequestedVoice} from '../media-intent.js';
import {requestedAudioDelivery} from '../audio-delivery.js';
import {selectReferenceSinging} from '../singing-policy.js';
import {isRunningHubCover,runningHubAudioNodes} from '../runninghub-audio.js';
import {naturalBubbleParts,stickerMessageGroups} from '../chat-bubbles.js';
import {stripUnrequestedActions} from '../dialogue-only.js';

const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
const workflow={id:'2058763737900867585',allowLocal:true,songAudio:'api/song.wav',referenceAudio:'api/sample.wav',nodeInfoList:[
  {nodeId:'5',fieldName:'audio',fieldValue:'{{song_audio}}'},{nodeId:'4',fieldName:'audio',fieldValue:'{{reference_audio}}'},
]};
const request='用 RunningHub API 帮我翻唱一下这段';
const key='private:12345';

function scopedSource(start,end,deps,expression){
  const a=source.indexOf(start),b=source.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a);
  return Function(...Object.keys(deps),source.slice(a,b)+'\nreturn '+expression)(...Object.values(deps));
}
function intentFor(settings,options={}){
  return scopedSource('  function singingWorkflowFor(','  function voiceRuntimeReadiness(',{
    localAudioWorkflows:null,singingPlanFor:request=>selectReferenceSinging({request,...options}),settings,requestsSinging,requestsDifferentCover,selectMediaIntent,isRunningHubCover,featureProfile:()=>({}),
    askModel:()=>{throw Error('an explicit song should not require a classifier');},
  },'previewMediaForm');
}
test('explicit Singing requests include ordinary Chinese and a named API without treating discussion as consent',()=>{
  for(const text of [request,'你再唱一段吧','哼两句','我想听一首你唱的歌','翻唱一下这段','你唱段歌给我听','带伴奏唱一段'])assert.equal(requestsSinging(text),true,text);
  for(const text of ['这个 API 支持唱歌吗','怎么用 RunningHub 的接口翻唱','她说“请给我唱一段”','我给你唱首歌','放首歌听听','别唱了','哼，真烦','刚才唱的是什么歌'])assert.equal(requestsSinging(text),false,text);
});

test('API preflight selects verified stock, never workflow defaults, and preserves explicit local permission',async()=>{
 const settings={voice:{enabled:true,runninghub:{sing:workflow}},imagegen:{enabled:true,runninghub:{apiKey:'fixture'}}};
 const empty=await intentFor(settings)(request,key);
 assert.equal(empty.songAction,'empty');assert.equal(empty.stockOnly,true);
 const version={id:'cover',title:'另一首歌',identityVerified:true,quality:'accepted'};
 const options={versions:[version]};
 const reused=await intentFor(settings,options)('唱一首《另一首歌》给我听',key);
 assert.equal(reused.songAction,'reuse');assert.equal(reused.songTitle,'另一首歌');
 const heard=await intentFor(settings,{...options,usedTitles:['另一首歌']})(request,key);
 assert.equal(heard.songAction,'empty');
 const unverified=await intentFor(settings,{versions:[{...version,identityVerified:false}]})(request,key);
 assert.equal(unverified.songAction,'empty');
 const reference={id:'new',input:{file:'new.mp3'},source:{verified:true,title:'新歌',audio:'new.mp3'}};
 const fresh=await intentFor(settings,{reference})(request,key);
 assert.equal(fresh.songAction,'generate');assert.equal(fresh.songTitle,'新歌');
 settings.voice.runninghub.sing={...workflow,nodeInfoList:[{nodeId:'5',fieldName:'lyrics',fieldValue:'{{text}}'}]};
 const lyrics=await intentFor(settings)(request,key);assert.equal(lyrics.cover,undefined);assert.equal(completeMediaReply('好呀。',lyrics),'好呀。');
 settings.localChat={enabled:true};settings.voice.runninghub.sing={...workflow,allowLocal:false};
 assert.deepEqual((await intentFor(settings)(request,key)).kinds,[]);
});

for(const [formatRequest,expectedType] of [[request,'record'],[request+'，发成文件给我保存','file']])test('the real QQ reply dispatcher starts one cover, leaves chat responsive and delivers '+expectedType,async()=>{
  const request=formatRequest;
  const audit={id:'cover',status:'completed',userWords:request,mediaUserWords:request,mediaIntent:{request,kinds:['voice'],cover:true}};
  const live={key,kind:'private',sendChain:Promise.resolve()};
  const actor={key,kind:'private',chatId:'12345',auditId:audit.id,turnKind:'user'};
  const sent=[],errors=[],jobs=[];
  let release,started;
  const pending=new Promise(resolve=>{release=resolve;});
  const active=new Promise(resolve=>{started=resolve;});
  const deps={requestedAudioDelivery,localAudioWorkflows:null,settings:{voice:{enabled:true,emotion:'auto'}},featureState:{generation:0,outbox:[]},state:{chats:{[key]:{sessionId:'s'}}},chats:new Map([['s',live]]),
    groupStopped:()=>false,recipientDenial:()=>false,wrongOwnerAddress:()=>false,auditById:id=>id===audit.id?audit:null,
    stripUnrequestedActions,completeMediaReply,directMediaIntent,requestsSinging,explicitlyRequestsImage:()=>false,removeDuplicatePassages:value=>value,imageFirstReply,independentRequestedVoice,
    naturalBubbleParts,cleanGeneratedReplyDividers,companionSettings:()=>({}), cfg:{plainText:false},
    stopped:false,accountPaused:false,lifeExecution:null,isDesktop:true,activePersona:()=>({id:'p'}),calendarMeta:()=>({}),setTimeout:fn=>queueMicrotask(fn),
    beginMediaTask:()=>({task:{id:'task',status:'pending',auditId:audit.id}}),recordMediaTask:()=>{},finishMediaTask:(task,status,extra)=>Object.assign(task,extra,{status}),
    completeMediaShare:()=>{},saveSettings:()=>{},saveFeatures:()=>{},generationBlocked:()=>false,beginGeneration:()=>{},endGeneration:()=>{},featureProfile:()=>({}),conversationScope:()=>key,
    synthesizeVoice:async(text,_chat,options)=>{jobs.push({text,performance:options.performance,request:options.songRequest});started();return pending;},
    burstSegments:text=>[{type:'text',data:{text}}],stickerMessageGroups,sendSegments:(_actor,segments)=>{sent.push(segments[0]);return 'delivery';},
    replyDeliveryFailure:(_chat,error)=>errors.push(error),log:()=>{},
  };
  const send=scopedSource('  function sendTextNow(','  /* ---------------- NapCat',deps,'sendTextNow');
  const first=send(actor,'那我来一段。\n[语音:唱歌]');
  await Promise.race([active,first.then(()=>{throw Error('no song was requested');})]);
  await send({...actor,auditId:undefined},'我也看见你的下一句了。');
  assert.deepEqual(sent.map(segment=>segment.type),['text','text']);
  await send(actor,'[语音:唱歌]多余的模型标签');
  release('cover.wav');
  await first;
  assert.deepEqual(errors,[]);
  assert.deepEqual(jobs,[{text:'',performance:'sing',request}]);
  assert.deepEqual(sent.at(-1),{type:expectedType,data:{file:'cover.wav'}});
});
