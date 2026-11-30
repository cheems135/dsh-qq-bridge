import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createLocalAgent,finalText} from '../local-agent.js';
import {localMoodInstruction,localInteractionInstruction,localSharedContext} from '../local-chat-context.js';
import {createLocalModelServer} from '../local-model-server.mjs';
import {listenLocalServer as listen} from './local-server-listen.js';

const assessment={
  reaction:{sourceIds:['episode:test-1'],appraisal:'只知道这次分享尚未接续',feeling:'有一点未尽兴',expectation:'有合适的话题再接着聊',next:'先研究构图',status:'open'},
  thoughts:[{id:'thought:test-cat',topic:'猫的构图',why:'想试试留白',next:'看已取得的画面',status:'active',sourceIds:['episode:test-1']}],
};
const input=[{role:'user',content:'继续看看这幅画。'}];

test('final interaction summary uses one inference and never becomes prose or leaks into the next run',async()=>{
  let calls=0;
  const agent=createLocalAgent({model:async()=>++calls===1?JSON.stringify({action:'final',text:'先看看左边的留白。',interactionAssessment:assessment}):'看看右边。'});
  const first=await agent.run({messages:input});
  assert.equal(first.text,'先看看左边的留白。');assert.deepEqual(first.interactionAssessment,assessment);assert.equal(calls,1);
  const second=await agent.run({messages:input});assert.equal(Object.hasOwn(second,'interactionAssessment'),false);assert.equal(calls,2);
});

test('strict speech and native tool-call summaries survive terminal media without entering arguments',async()=>{
  for(const native of [false,true]){
    let calls=0,args;
    const agent=createLocalAgent({model:async()=>{calls++;return native?{content:JSON.stringify({interactionAssessment:assessment}),tool_calls:[{id:'voice',type:'function',function:{name:'speech',arguments:JSON.stringify({text:'先看看留白。',final:true})}}]}:JSON.stringify({action:'speech',arguments:{text:'先看看留白。',final:true},interactionAssessment:assessment});},tools:{speech:{execute:async value=>{args=value;return {ok:true,file:'mock-voice.wav'};}}}});
    const result=await agent.run({messages:input});assert.equal(calls,1);assert.equal(result.text,'');assert.equal(result.spokenText,'先看看留白。');assert.deepEqual(result.interactionAssessment,assessment);assert.deepEqual(args,{text:'先看看留白。',final:true});assert.doesNotMatch(JSON.stringify(result.receipts),/interactionAssessment|未尽兴/);
  }
});

test('router shorthand preserves metadata without changing the actual tool request',async()=>{
  let calls=0,args;
  const agent=createLocalAgent({model:async()=>++calls===1?JSON.stringify({action:'call',name:'bridge_read',arguments:{url:'https://example.test/painting'},interactionAssessment:assessment}):'这张图留白很多。',tools:{bridge_tools:{kind:'data',description:'mock router',parameters:{type:'object'},execute:async value=>{args=value;return {ok:true,text:'已取得的模拟画面描述'};}}}});
  const result=await agent.run({messages:input});assert.equal(calls,2);assert.deepEqual(args,{action:'call',name:'bridge_read',arguments:{url:'https://example.test/painting'}});assert.deepEqual(result.interactionAssessment,assessment);
});

test('budget yields retain summaries but never execute a tool outside the budget',async()=>{
  let executed=0;
  const agent=createLocalAgent({maxToolRounds:0,model:async()=>({content:JSON.stringify({interactionAssessment:assessment}),tool_calls:[{id:'voice',type:'function',function:{name:'speech',arguments:'{"text":"测试","final":true}'}}]}),tools:{speech:{execute:async()=>{executed++;return {ok:true,file:'mock.wav'};}}}});
  const result=await agent.run({messages:input});assert.equal(executed,0);assert.equal(result.partial,true);assert.equal(result.continuation.reason,'tool-budget');assert.deepEqual(result.interactionAssessment,assessment);
});

test('invalid or truncated summaries are not salvaged and metadata-only JSON is not prose',async()=>{
  for(const value of [null,[],true,'not a summary']){
    const agent=createLocalAgent({model:async()=>JSON.stringify({action:'final',text:'台词',interactionAssessment:value})});
    const result=await agent.run({messages:input});assert.equal(result.text,'台词');assert.equal(Object.hasOwn(result,'interactionAssessment'),false);
  }
  const agent=createLocalAgent({model:async()=>' {"action":"final","text":"完整台词","interactionAssessment":{"reaction":'});
  const result=await agent.run({messages:input});assert.equal(result.text,'完整台词');assert.equal(Object.hasOwn(result,'interactionAssessment'),false);
  assert.equal(finalText(JSON.stringify({interactionAssessment:assessment})), '');
});

test('interaction instructions describe optional bounded state and shared context is included only once',()=>{
  const instruction=localInteractionInstruction();assert.match(instruction,/不是新事实/);assert.match(instruction,/不写思维过程/);assert.match(instruction,/sourceIds/);assert.match(localMoodInstruction(),/interactionAssessment/);
  const part={type:'text',_bridgeContext:'interaction',text:'【互动事实】episode:test-1 已发分享，接收与已读未知'};
  const result=localSharedContext([part,part]);assert.equal(result.messages.length,1);assert.equal(result.counts.interaction,1);
});

test('gateway returns interaction metadata while mood judging is disabled, with no extra inference or public status leak',async()=>{
  const directory=mkdtempSync(join(tmpdir(),'local-interaction-chain-')),configFile=join(directory,'config.json');
  writeFileSync(configFile,JSON.stringify({backend:'comfyui',dialoguePriority:'speed',chatWorkflow:'chat-4b',voiceEnabled:false,mediaDir:join(directory,'media')}));
  let calls=0;
  const service=createLocalModelServer({configFile,env:{LOCAL_AI_WORK_DIR:directory,LOCAL_AI_LOG_FILE:join(directory,'log')},runtime:{status:async()=>({reachable:true,workflows:[]}),release:async()=>({freed:true})},logger:()=>{},model:async()=>{calls++;return JSON.stringify({action:'final',text:'先看这幅画的留白。',interactionAssessment:assessment});},fetchImpl:async()=>Response.json({ok:true,queue_running:[],queue_pending:[]})});
  const base=await listen(service);
  try{
    const response=await fetch(base+'/v1/local/turn',{method:'POST',body:JSON.stringify({messages:input,turnContext:{judgeMood:false,moodConfig:{enabled:false},toolsEnabled:false}})}),body=await response.json();
    assert.equal(response.status,200,JSON.stringify(body));assert.equal(calls,1);assert.deepEqual(body.interactionAssessment,assessment);assert.equal(Object.hasOwn(body,'mood'),false);assert.equal(body.text,'先看这幅画的留白。');assert.equal(body.qqDelivered,false);
    const status=await(await fetch(base+'/v1/local/status')).json();assert.doesNotMatch(JSON.stringify(status),/interactionAssessment|episode:test-1|未尽兴|thought:test-cat/);
  }finally{await service.close();rmSync(directory,{recursive:true,force:true});}
});
