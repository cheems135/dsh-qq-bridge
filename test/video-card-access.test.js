import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {segmentsOf,extractIncoming,describeSharedCard,describeSharedLink} from '../bridge-features.js';
import {qqHumanWords} from '../qq-poke.js';

const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
function section(start,end){const at=source.indexOf(start),stop=source.indexOf(end,at);assert.ok(at>=0&&stop>at,'missing section '+start);return source.slice(at,stop);}
function make(deps,body,name){return Function(...Object.keys(deps),body+'\nreturn '+name+';')(...Object.values(deps));}

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/l8hZJwAAAABJRU5ErkJggg==','base64');
const videoSegment=n=>({type:'video',data:{file:'v'+n}});
const groupPayload=message=>({message_type:'group',group_id:'456789',self_id:'345678',user_id:'123456',message_id:'m1',message});
const privatePayload=message=>({message_type:'private',self_id:'345678',user_id:'123456',message_id:'m2',message});
const cardPayload=json=>[{type:'json',data:{data:JSON.stringify(json)}}];

function buildContentWith(reads,settings={owners:[],media:{video:true}}){
  return make({
    sharedContext:async()=>({images:[],text:'',links:[],references:[],extracted:extractIncoming([],'')}),
    segmentsOf,qqHumanWords,rememberQqMedia:()=>'',imagePart:async()=>null,transcribeRecord:async()=>'',
    hearingContext:()=>'',voiceHearingEvidence:new WeakMap(),settings,
    addVideoContent:async(data,content,notes,key,options)=>{reads.push({data,key,options});content.videoEvidence=[{status:'sampled'}];notes.push('已读取画面');return true;},
    videoHearingRequested:()=>false,videoSpeechRequested:()=>false,
    calendarSafeText:v=>v,directOwnerOperation:()=>false,unreadReviewContext:()=>'',
    featureState:{floors:{}},memories:{},sharedTurnHint:()=>'',
    isShortAcknowledgement:()=>false,isShortClarification:()=>false,
    recordsAllowed:()=>false,recentSentMediaContext:()=>'',messages:[],
  },section('  async function buildContent(','  const MAX_TURN_CONTEXT_CHARS'),'buildContent');
}

test('a video sent straight into a group chat is actually watched, with a per-turn cap',async()=>{
  const reads=[];const build=buildContentWith(reads);
  const content=await build(groupPayload([videoSegment(1)]),'[视频]','group:456789');
  assert.equal(reads.length,1);
  assert.equal(reads[0].data.file,'v1');
  assert.equal(reads[0].key,'group:456789');
  assert.ok(content.some(part=>part.text?.includes('已读取画面')));
});

test('private videos keep working and a third video in one turn is reported unread',async()=>{
  const reads=[];const build=buildContentWith(reads);
  await build(privatePayload([videoSegment(1)]),'[视频]','private:123456');
  assert.equal(reads.length,1);
  const content=await build(groupPayload([videoSegment(1),videoSegment(2),videoSegment(3)]),'[视频]','group:456789');
  assert.equal(reads.length,3);
  assert.ok(content.some(part=>part.text?.includes('第 3 条视频未读取')));
  assert.ok(content.some(part=>part.text?.includes('单轮最多读取 2 条')));
});

test('a video is never claimed as watched while video reading is switched off',async()=>{
  const reads=[];const build=buildContentWith(reads,{owners:[],media:{video:false}});
  const content=await build(groupPayload([videoSegment(1)]),'[视频]','group:456789');
  assert.equal(reads.length,0);
  assert.ok(content.some(part=>part.text?.includes('视频识别已关闭')));
  assert.equal(content.uncertain,true);
});

const qqReadScope=key=>({accountId:'a',personaId:'p',personaVersion:'v',key});
const qqMediaKey=(scope,id)=>JSON.stringify([scope.accountId,scope.personaId,scope.personaVersion,scope.key,id]);
function prepareVideoCardsWith(reads,qqMediaReferences){
  return make({
    extractIncoming,settings:{media:{}},videoReader:{status:()=>({available:true})},recordsAllowed:()=>true,
    conversationScope:key=>key,qqReadScope,qqMediaKey,qqMediaReferences,
    addVideoContent:async(data,content,notes,key,options)=>{reads.push({data,key,options});notes.push('实测台词');content.videoEvidence=[{status:'sampled'}];return true;},
    featureState:{generation:0},stopped:false,accountPaused:false,
  },section('  const videoCardContexts','  async function addVideoContent')+section('  function qqMediaDirectory(','  async function readQqAttachment('),'prepareVideoCards');
}
const remember=(refs,key,id,file,age)=>refs.set(qqMediaKey(qqReadScope(key),id+':0'),{id:id+':0',type:'video',at:Date.now()-age,source:{messageId:id},data:{file}});
const prompt=(text,reply)=>({_bridgeMemoryUserText:text,message:[...(reply?[{type:'reply',data:{id:reply}}]:[]),{type:'text',data:{text}}]});

test('quoting a video selects it in private and group chats without any speech wording',async()=>{
  for(const [key,kind,id,file] of [['group:456789','group','9001','group-video'],['private:123456','private','9002','private-video']]){
    const refs=new Map(),reads=[];remember(refs,key,id,file,60*60000);
    await prepareVideoCardsWith(reads,refs)({key,kind},prompt('这个咋样',id),[],new Set());
    assert.equal(reads.length,1,kind);
    assert.equal(reads[0].data.file,file);
  }
});

test('an unquoted older video still needs an explicit speech request, and a missing one is admitted',async()=>{
  const refs=new Map(),reads=[];remember(refs,'private:123456','9003','old-video',60*60000);
  const prepare=prepareVideoCardsWith(reads,refs);
  await prepare({key:'private:123456',kind:'private'},prompt('你好呀'),[],new Set());
  assert.equal(reads.length,0);
  const content=[];
  await prepare({key:'private:123456',kind:'private'},prompt('这个咋样','9999'),content,new Set());
  assert.equal(reads.length,0);
  assert.ok(content.some(part=>part.text?.includes('引用的视频')));
  assert.ok(content.some(part=>part.text?.includes('不要声称看过被引用的视频')));
  assert.equal(content.uncertain,true);
});

test('a turn that carries its own new video does not re-read the quoted older one',async()=>{
  const refs=new Map(),reads=[];remember(refs,'group:456789','9004','old-video',60*60000);
  const payload=prompt('这个咋样','9004');payload.message.push(videoSegment(9));
  await prepareVideoCardsWith(reads,refs)({key:'group:456789',kind:'group'},payload,[],new Set());
  assert.equal(reads.length,0);
});

function sharedContextWith(publicGet){
  const cardPreviewPart=make({
    publicGet,log(){},diagnosticFailure:error=>String(error.message||error),
    sniffImage:bytes=>bytes.length>12&&bytes[0]===0x89&&bytes[1]===0x50&&bytes[2]===0x4e&&bytes[3]===0x47?'image/png':null,
    fitIncomingImage:async bytes=>({bytes,mediaType:'image/png',flattened:false,resized:false}),
    ctx:{get:()=>undefined},
  },section('  async function cardPreviewPart(','  const imageInputStatus='),'cardPreviewPart');
  return make({
    extractIncoming,describeSharedCard,describeSharedLink,settings:{media:{link:false}},
    readQuotedImageContext:async()=>({images:[],reference:{},text:''}),
    qqForwardReader:{remember(){},read:async()=>({parts:[],records:[],notes:[]})},
    qqReadScope:key=>({key}),cardPreviewPart,createHash,
  },section('  async function sharedContext(','  async function compactChat('),'sharedContext');
}
const serving=async url=>({status:200,headers:{},bytes:Buffer.concat([png,Buffer.from([createHash('sha256').update(url).digest()[0]])])});

test('a card without a web address says so plainly and still hands over its preview images',async()=>{
  const shared=await sharedContextWith(serving)({message:cardPayload({app:'com.tencent.sticker',view:'view_sticker',meta:{detail_1:{title:'拿图吭一声',preview:'https://cdn.example.com/p.png',icon:'https://cdn.example.com/i.png'}}}),self_id:'1'},'private:1');
  assert.equal(shared.images.length,2);
  assert.equal(shared.images[0].type,'image');
  assert.equal(shared.images[0].mediaType,'image/png');
  assert.ok(shared.text.includes('已读取 2 张'));
  assert.ok(shared.text.includes('可打开的网页地址：没有'));
});

test('an unreadable card preview is reported as unread, never as seen',async()=>{
  const shared=await sharedContextWith(async()=>({status:403,headers:{},bytes:Buffer.alloc(0)}))({message:cardPayload({app:'com.tencent.sticker',view:'view_sticker',meta:{detail_1:{title:'拿图吭一声',preview:'https://cdn.example.com/p.png'}}}),self_id:'1'},'private:1');
  assert.equal(shared.images.length,0);
  assert.ok(shared.text.includes('没能读到图片'));
  assert.ok(shared.text.includes('不能声称看过卡片画面'));
});

test('a card that only carries a web link is not fetched for artwork',async()=>{
  const shared=await sharedContextWith(serving)({message:cardPayload({app:'com.tencent.structmsg',view:'news',meta:{news:{title:'标题',jumpUrl:'https://example.com/a'}}}),self_id:'1'},'private:1');
  assert.equal(shared.images.length,0);
  assert.ok(shared.text.includes('可打开的网页地址：https://example.com/a'));
  assert.ok(!shared.text.includes('卡片预览图'));
});

test('a QQ channel card states that its post and video cannot be read',async()=>{
  const shared=await sharedContextWith(serving)({message:cardPayload({app:'com.tencent.channel',view:'view_guild',meta:{detail_1:{title:'频道帖子',preview:'https://cdn.example.com/c.png',url:'mqqapi://guild/launch?guildId=1'}}}),self_id:'1'},'private:1');
  assert.ok(shared.text.includes('QQ 频道内容'));
  assert.ok(shared.text.includes('解码不了频道视频的画面与声音'));
  assert.ok(shared.text.includes('mqqapi://guild/launch?guildId=1'));
});
