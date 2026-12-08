import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createLocalModelServer} from '../local-model-server.mjs';
import {runWithHostTools} from '../local-tool-broker.js';
import {unresolvedLocalReceipts} from '../bridge-issues.js';
import {localIssueReply} from '../local-issue-reply.js';
import {listenLocalServer} from './local-server-listen.js';

const drawing={title:'歪耳朵马克杯',file:'/tmp/test-cup.png',sourceFile:'/tmp/test-cup.svg',strokes:3,substantive:true};
const action=(name,args)=>JSON.stringify({action:name,arguments:args});
const objectSchema={type:'object',properties:{},additionalProperties:true};
const tool=execute=>({parameters:objectSchema,execute});

async function runTurn(t,{request,steps,reply,drawingResult=drawing,unknown=false,checkReview}){
 const dir=mkdtempSync(join(tmpdir(),'qq-local-partial-')),file=join(dir,'config.json');
 writeFileSync(file,JSON.stringify({fastDialogue:false,voiceEnabled:false,mediaDir:dir}));
 let i=0,images=0,draws=0;const reviews=[];
 const gateway=createLocalModelServer({configFile:file,env:{LOCAL_AI_WORK_DIR:dir,LOCAL_AI_LOG_FILE:join(dir,'log')},logger:()=>{},
  model:async options=>{
   if(options.purpose==='media_intent')return JSON.stringify({kind:'none',confidence:0});
   if(options.purpose==='failure-explanation'){
    assert.deepEqual(options.tools,[]);
    const input=JSON.parse(options.messages.at(-1).content);
    reviews.push(input);
    assert.equal(input.request,request);
    assert.doesNotMatch(JSON.stringify(input),/\/tmp\/test-cup|test-key/);
    checkReview(input,options.protocol);
    return JSON.stringify({stage:input.stage,text:reply});
   }
   return steps[i++]||'这张杯耳朵被我画好大。';
  }});
 const base=await listenLocalServer(gateway);
 t.after(async()=>{gateway.server.closeAllConnections();await gateway.close();rmSync(dir,{recursive:true,force:true});});
 const hostTools={
  bridge_media_image:tool(async()=>{images++;throw Object.assign(Error('服务 503 token=test-key'),{deliveryUnknown:unknown});}),
  bridge_media_speech:tool(async()=>{throw Error('这次语音没有合成');}),
  bridge_drawing:tool(async()=>{draws++;return drawingResult;}),
  bridge_note:tool(async()=>({ok:true,text:'有一条日历备注。'})),
 };
 const response=await runWithHostTools({baseUrl:base,messages:[{role:'user',content:request}],tools:hostTools,turnContext:{recordScope:{chat:'private:outcomes'}}});
 assert.equal(response.body.text,reply);
 assert.equal(response.body.failureExplained,true);
 assert.equal(response.body.qqDelivered,false);
 assert.deepEqual(response.body.attachments,[]);
 return {reviews,images,draws,receipts:response.body.receipts};
}
const image=action('image',{prompt:'画马克杯'}),draw=action('bridge_drawing',{action:'render'}),note=action('bridge_note',{});

test('after a definite image failure a rendered drawing and the model’s caption reach factual review together',async t=>{
 const reply='这张杯耳朵被我画好大。';
 const run=await runTurn(t,{request:'画一张马克杯。',steps:[image,draw],reply,checkReview(input,protocol){
  assert.equal(input.stage,'failed');assert.equal(input.review,true);assert.equal(input.draft,reply);
  assert.deepEqual(input.laterArtifacts,[{tool:'bridge_drawing',title:drawing.title,strokes:3,result:'手绘画布已在本地导出 PNG。'}]);
  assert.match(protocol,/不证明 QQ 已发送/);
 }});
 assert.equal(run.images,1);assert.equal(run.draws,1);assert.equal(run.reviews.length,1);
 assert.deepEqual(unresolvedLocalReceipts(run.receipts).map(r=>r.tool),['image']);
});

test('a drawing does not count as completing the requested service or sending a picture',async t=>{
 const request='只用我选的生图服务把这杯子发给我。',reply='你点的那个服务没出图，我手上只有自己画的版本。';
 const run=await runTurn(t,{request,steps:[image,draw],reply,checkReview(input,protocol){
  assert.equal(input.review,true);assert.equal(input.stage,'failed');assert.match(protocol,/不证明指定服务/);
  assert.equal(input.laterArtifacts[0].tool,'bridge_drawing');
 }});
 assert.equal(run.images,1);assert.deepEqual(unresolvedLocalReceipts(run.receipts).map(r=>r.tool),['image']);
});

test('unrelated work and an unrendered sketch never become an alternative image',async t=>{
 const run=await runTurn(t,{request:'帮我画个杯子。',steps:[image,note,draw],drawingResult:{ok:true,id:'sketch',strokes:2,substantive:false},reply:'画本有了，成图还没有。',checkReview(input){
  assert.equal(input.stage,'failed');assert.equal(input.laterArtifacts,undefined);
 }});
 assert.equal(run.reviews.length,2);assert.equal(run.images,1);
});

test('a second failed medium stays separate from a successful drawing',async t=>{
 const run=await runTurn(t,{request:'帮我画杯子，再配一段语音。',steps:[image,action('speech',{text:'杯子。'}),draw],reply:'画本里有杯子了，配音也没录成。',checkReview(input){
  assert.deepEqual(input.failures.map(r=>[r.kind,r.stage]),[['image','failed'],['speech','failed']]);
  assert.equal(input.laterArtifacts[0].tool,'bridge_drawing');
 }});
 assert.equal(run.reviews.length,2);assert.equal(run.images,1);
 assert.deepEqual(unresolvedLocalReceipts(run.receipts).map(r=>r.tool),['image','speech']);
});

test('unknown paid submission crosses the tool broker unchanged and suppresses even a reworded retry',async t=>{
 const run=await runTurn(t,{request:'画一张杯子。',steps:[image,action('image',{prompt:'改画歪耳朵的杯子'}),draw],unknown:true,reply:'之前那张还没查到结果，画本里这个是我自己画的。',checkReview(input){
  assert.equal(input.stage,'unknown');assert.equal(input.laterArtifacts[0].tool,'bridge_drawing');
 }});
 assert.equal(run.images,1);assert.equal(run.reviews.length,2);
 const unresolved=unresolvedLocalReceipts(run.receipts);
 assert.equal(unresolved.length,1);assert.equal(unresolved[0].deliveryUnknown,true);
 assert(run.receipts.some(row=>row.rejected&&row.deliveryUnknown));
});

test('an unrelated routed success or a read-only list does not clear a failed action, and HTTP 503 does not establish queue status',()=>{
 const failed={tool:'bridge_tools',routedTool:'bridge_drawing',ok:false},unknown={tool:'image',ok:false,deliveryUnknown:true};
 const rows=[failed,{tool:'bridge_tools',routedTool:'bridge_note',ok:true},{tool:'bridge_tools',ok:true,informational:true},unknown,{tool:'image',ok:true}];
 assert.deepEqual(unresolvedLocalReceipts(rows),[failed,unknown]);
 const pending={...unknown,invocationId:'submission-1'},other={tool:'image',ok:true,invocationId:'submission-2'};
 assert.deepEqual(unresolvedLocalReceipts([pending,other]),[pending]);
 assert.deepEqual(unresolvedLocalReceipts([pending,{...pending,duplicate:true},other]),[pending]);
 assert.deepEqual(unresolvedLocalReceipts([pending,other,{tool:'image',ok:true,invocationId:'submission-1'}]),[]);
 const rejected={tool:'image',ok:false,error:'原任务确实失败',invocationId:'submission-1'};
 assert.deepEqual(unresolvedLocalReceipts([pending,other,rejected]),[rejected]);
 assert.doesNotMatch(localIssueReply('HTTP 503',{kind:'image'}),/队列|忙完|没能开始/);
});
