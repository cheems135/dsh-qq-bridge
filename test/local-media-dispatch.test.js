import {listenLocalServer} from './local-server-listen.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {localImageRequest,localVideoRequest,requestsVoice,requestsImage} from '../media-intent.js';
import {localRequirements} from '../local-routing.js';
import {fastDialoguePlan} from '../local-fast-chat.js';
import {createLocalModelServer} from '../local-model-server.mjs';
import {probeColorPng} from '../local-probe-image.js';

test('ordinary photo phrasing reaches the tool path and capability check without requiring the word photo',()=>{
 for(const request of ['再拍一张给我看','拍张吧','给我拍一张窗边绿植','能不能拍个照','你再发张给我看','发一张吧']){
  assert.equal(localImageRequest(request),true,request);assert.equal(localRequirements(request).image,true,request);assert.equal(localRequirements(request).tools,true,request);assert.equal(fastDialoguePlan(request).fast,false,request);
 }
 for(const request of ['别再拍一张给我看','不用拍照','拍一下你的头','“再拍一张给我看”是什么意思','例如拍一张','刚才拍的照片为什么没发','生成照片的提示词怎么写','如何拍一张好照片','你会拍照吗'])assert.equal(localImageRequest(request),false,request);
 assert.equal(fastDialoguePlan('好',{messages:[{role:'user',content:'再拍一张给我看'}]}).fast,false);
 assert.equal(requestsImage('“再拍一张给我看”是什么意思'),false);
 assert.equal(requestsImage('请生成图片：“窗边的绿植”'),true);
});
test('speech and video have the same dispatch and capability contract; negation and quoted requests stay quiet',()=>{
 for(const request of ['发句语音','用声音说一句晚安']){assert.equal(requestsVoice(request),true);assert.equal(localRequirements(request).speech,true);assert.equal(fastDialoguePlan(request).fast,false);}
 for(const request of ['生成一段窗边小猫的视频','来段绿植的短片']){assert.equal(localVideoRequest(request),true,request);assert.equal(localImageRequest(request),false,request);assert.equal(localRequirements(request).video,true);assert.equal(fastDialoguePlan(request).fast,false);}
 for(const request of ['别生成视频','生成视频的提示词怎么写','例如生成一段视频','“生成一段视频”是什么意思','视频工作流报错了','刚才生成的视频挺好看','生成一段视频的代码怎么写','你支持生成视频吗'])assert.equal(localVideoRequest(request),false,request);
 const both=localRequirements('生成一张图片和一段视频');assert.equal(both.image,true);assert.equal(both.video,true);
});
for(const kind of ['image','video','speech'])test('local QQ gateway executes '+kind+' only for a model action',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'media-choice-')),configFile=join(dir,'config.json');
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 writeFileSync(configFile,JSON.stringify({fastDialogue:false,mediaDir:dir}));
 const request={image:'再拍张窗边绿植给我',video:'生成一段绿植的视频',speech:'发句语音给我听'}[kind];
 const refusal='今天懒得整，我投绿植本人一票。';
 const file=join(dir,{image:'plant.png',video:'plant.mp4',speech:'voice.wav'}[kind]);
 writeFileSync(file,kind==='image'?probeColorPng():kind==='video'?Buffer.from('0000ftypisom'):Buffer.concat([Buffer.from('RIFF'),Buffer.alloc(4),Buffer.from('WAVE'),Buffer.alloc(40)]));
 let choice='',calls=0;
 const service=createLocalModelServer({configFile,env:{LOCAL_AI_WORK_DIR:dir},logger:()=>{},
   fetchImpl:async()=>Response.json({queue_running:[],queue_pending:[]}),
   tools:{[kind]:{execute:async()=>{calls++;return {ok:true,kind,file,media:[{kind,file}]};}}},
   model:async options=>{
     if(options.purpose==='notice')return '';
     if(options.round>0)return refusal;
     if(choice==='stale-claim')return '我已经把窗边的绿植发给你了。';
     if(choice==='choose')return JSON.stringify({action:kind,arguments:kind==='speech'?{text:'绿植万岁。',final:true}:{prompt:'窗边绿植'}});
     return choice==='skip'?'[skip]':refusal;
   }
 });
 const base=await listenLocalServer(service);
 t.after(async()=>{service.server.closeAllConnections();await service.close();});
 for(choice of ['plain','skip','stale-claim','choose']){
   const response=await fetch(base+'/v1/local/turn',{method:'POST',body:JSON.stringify({messages:[{role:'user',content:request}]})});
   const result=await response.json();
   assert.equal(response.status,200,JSON.stringify(result));
   const expected=choice==='choose'?1:0;
   assert.equal(calls,expected,choice);
   assert.equal(result.attachments.length,expected,choice);
   assert.deepEqual(result.receipts.filter(r=>r.ok).map(r=>r.tool),expected?[kind]:[],choice);
   if(choice==='plain'||choice==='stale-claim')assert.equal(result.text,refusal);
 }
 // Even a valid model action cannot override an explicit refusal of the medium.
 choice='choose';
 const declined={image:'别发图片，聊聊绿植就行',video:'别生成视频，聊聊绿植就行',speech:'别发语音，聊聊绿植就行'}[kind];
 const denied=await fetch(base+'/v1/local/turn',{method:'POST',body:JSON.stringify({messages:[{role:'user',content:declined}]})});
 const result=await denied.json();
 assert.equal(denied.status,200,JSON.stringify(result));
 assert.equal(calls,1);
 assert.equal(result.attachments.length,0);
 assert(result.receipts.some(r=>r.tool===kind&&!r.ok));
 const unavailable=await fetch(base+'/v1/local/turn',{method:'POST',body:JSON.stringify({messages:[{role:'user',content:request}],turnContext:{unavailableMedia:[kind]}})});
 const missing=await unavailable.json();assert.equal(unavailable.status,200,JSON.stringify(missing));assert.equal(calls,1);
 assert.equal(missing.attachments.length,0);assert(missing.receipts.some(r=>r.tool===kind&&!r.ok));
});

test('a natural photo request keeps its visual constraints available when the model chooses an image',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'photo-constraints-')),graph=join(dir,'graph.json'),configFile=join(dir,'config.json');
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const request='我想看看你的相片：在图书馆窗边，穿绿色外套，不要水印';
 const prompts=[];
 writeFileSync(graph,'{}');writeFileSync(configFile,JSON.stringify({voiceEnabled:false,mediaDir:dir,workflowLibrary:[{id:'photo',kind:'image',name:'测试工作流',file:graph,inputs:{prompt:{node:'1',field:'text'}}}]}));
 const service=createLocalModelServer({configFile,env:{LOCAL_AI_WORK_DIR:dir},logger:()=>{},
   model:async options=>options.purpose==='notice'?'':JSON.stringify({action:'image',arguments:{prompt:request}}),
   runtime:{status:async()=>({reachable:true}),release:async()=>({freed:true}),run:async(workflow,args)=>{
     assert.equal(workflow,'photo');prompts.push(args.prompt);const file=join(dir,'picture.png');writeFileSync(file,probeColorPng());return {ok:true,media:[{kind:'image',file}]};
   }},fetchImpl:async()=>Response.json({loaded:false,busy:false,queue_running:[],queue_pending:[]})
 });
 const base=await listenLocalServer(service);
 t.after(async()=>{service.server.closeAllConnections();await service.close();});
 const response=await fetch(base+'/v1/local/turn',{method:'POST',body:JSON.stringify({messages:[{role:'user',content:request}]})});
 const result=await response.json();assert.equal(response.status,200,JSON.stringify(result));assert.equal(result.mediaTask.source,'direct');assert.deepEqual(result.mediaTask.requested,['image']);
 assert.deepEqual(prompts,[request]);assert.equal(result.attachments.length,1);assert.equal(result.receipts.filter(r=>r.ok).length,1);
});
