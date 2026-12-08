import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createLocalToolBroker,runWithHostTools} from '../local-tool-broker.js';
import {createLocalModelServer} from '../local-model-server.mjs';
import {requestLocalJson} from '../local-transport.js';
import {listenLocalServer} from './local-server-listen.js';

const definition={name:'bridge_read',description:'读取',parameters:{type:'object',properties:{url:{type:'string'}},required:['url'],additionalProperties:false}};
test('broker isolates sessions, correlates one result, and rejects replay',async()=>{
  const broker=createLocalToolBroker({pollMs:10});
  try{
    const first=broker.create([definition]),other=broker.create([definition]),claimed=broker.claim(first);
    assert.throws(()=>broker.claim(first),/另一轮/);assert.throws(()=>broker.claim({...first,secret:other.secret}),/凭证/);
    const pending=claimed.tools.bridge_read.execute({url:'https://example.com'}),jobs=await broker.poll(first);
    assert.equal((await broker.poll(other)).length,0);
    assert.throws(()=>broker.result(other,jobs[0].id,{ok:true}),/待处理/);
    broker.result(first,jobs[0].id,{ok:true,text:'实际结果'});assert.equal((await pending).text,'实际结果');
    assert.throws(()=>broker.result(first,jobs[0].id,{}),/重放/);
    claimed.close();assert.equal(broker.done(first),true);assert.deepEqual(await broker.poll(first),[]);
  }finally{broker.dispose();}
});
test('broker cancellation rejects pending host work instead of executing a replacement',async()=>{
  const broker=createLocalToolBroker(),controller=new AbortController();
  try{
    const auth=broker.create([definition]),claimed=broker.claim(auth,controller.signal),pending=claimed.tools.bridge_read.execute({url:'https://example.com'});
    const rejected=assert.rejects(pending,{name:'AbortError'});controller.abort();await rejected;assert.equal(broker.size(),0);
  }finally{broker.dispose();}
});
test('host and real gateway complete a structured tool turn and completion poll race is harmless',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'local-tool-integration-')),file=join(dir,'config.json');writeFileSync(file,JSON.stringify({voiceEnabled:false,mediaDir:join(dir,'media')}));
  let modelCalls=0,executions=0;
  const gateway=createLocalModelServer({configFile:file,env:{LOCAL_AI_LOG_FILE:join(dir,'gateway.log')},logger:()=>{},runtime:{status:async()=>({reachable:true})},model:async({messages})=>{
    modelCalls++;return messages.some(m=>m.role==='tool')?'读取成功。':{tool_calls:[{id:'read',function:{name:'bridge_read',arguments:{url:'https://example.com'}}}]};
  }});
  await new Promise(resolve=>gateway.server.listen(0,'127.0.0.1',resolve));
  try{
    for(let i=0;i<8;i++){
      const response=await runWithHostTools({baseUrl:'http://127.0.0.1:'+gateway.server.address().port,messages:[{role:'user',content:'读取网页'}],tools:{bridge_read:{...definition,execute:async args=>{executions++;return {ok:true,url:args.url,text:'真实网页正文'};}}}});
      assert.equal(response.body.text,'读取成功。');assert.equal(response.body.receipts[0].data.text,'真实网页正文');assert.equal(response.body.qqDelivered,false);
    }
    assert.equal(modelCalls,16);assert.equal(executions,8);
  }finally{gateway.server.closeAllConnections();await gateway.close();rmSync(dir,{recursive:true,force:true});}
});

test('actual local screenshot bytes are analyzed by the local vision runtime and raw bytes stay out of receipts',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'local-vision-integration-')),file=join(dir,'config.json');writeFileSync(file,JSON.stringify({voiceEnabled:false,mediaDir:join(dir,'media')}));
  let calls=0,captions=0;
  const gateway=createLocalModelServer({configFile:file,env:{LOCAL_AI_LOG_FILE:join(dir,'gateway.log'),LOCAL_AI_WORK_DIR:dir},logger:()=>{},fetchImpl:async()=>Response.json({ok:true}),runtime:{status:async()=>({reachable:true}),release:async()=>({freed:true}),caption:async({image})=>{captions++;assert.match(image,/input-.*\.png$/);return {text:'实际画面里有一个蓝色按钮。'};}},model:async({messages})=>++calls===1?{tool_calls:[{id:'s',function:{name:'bridge_read',arguments:{url:'https://example.com'}}}]}:'蓝色按钮。'});
  await new Promise(resolve=>gateway.server.listen(0,'127.0.0.1',resolve));
  try{
    const response=await runWithHostTools({baseUrl:'http://127.0.0.1:'+gateway.server.address().port,messages:[{role:'user',content:'看一下截图'}],tools:{bridge_read:{...definition,execute:async()=>({ok:true,localObservations:[{url:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8RIAAAAASUVORK5CYII='}]})}}});
    assert.equal(captions,1);assert.equal(response.body.receipts[0].data.observations[0].text,'实际画面里有一个蓝色按钮。');assert.doesNotMatch(JSON.stringify(response.body.receipts),/base64|iVBOR/);
  }finally{gateway.server.closeAllConnections();await gateway.close();rmSync(dir,{recursive:true,force:true});}
});

test('the real gateway runs a JSON commitment tool turn through the text-only model endpoint',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'commitment-text-integration-')),file=join(dir,'config.json');
 writeFileSync(file,JSON.stringify({voiceEnabled:false,mediaDir:join(dir,'media')}));
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
 const modelSource=source.slice(source.indexOf('  function localTextToolModel('),source.indexOf('  async function startLocalAutonomousTurn('));
 const localTextToolModel=new Function('requestLocalJson',modelSource+'return localTextToolModel;')(requestLocalJson);
 let executions=0;
 const gateway=createLocalModelServer({configFile:file,env:{LOCAL_AI_LOG_FILE:join(dir,'gateway.log')},logger:()=>{},runtime:{status:async()=>({reachable:true})},model:async({messages,tools})=>{
  assert.deepEqual(tools,[]);
  if(executions)return {content:'约定已经登记。'};
  assert.match(messages[0].content,/bridge_tools/);
  return {content:JSON.stringify({action:'bridge_commitment',arguments:{action:'plan',goal:'稍后整理资料'}})};
 }});
 const baseUrl=await listenLocalServer(gateway);
 try{
  const tools={...localTextToolModel(baseUrl),bridge_tools:{description:'用bridge_commitment登记约定',parameters:{type:'object',properties:{action:{type:'string'},name:{type:'string'},arguments:{type:'object',additionalProperties:true}},required:['action','name','arguments'],additionalProperties:false},execute:async args=>{assert.deepEqual(args,{action:'call',name:'bridge_commitment',arguments:{action:'plan',goal:'稍后整理资料'}});executions++;return {ok:true,job:{id:'saved'}};}}};
  const response=await runWithHostTools({baseUrl,messages:[{role:'user',content:'先约好稍后整理资料'}],turnContext:{toolsEnabled:true,features:{pending:1}},tools});
  assert.equal(response.body.text,'约定已经登记。');
  assert.equal(response.body.receipts[0].data.job.id,'saved');assert.equal(executions,1);
 }finally{gateway.server.closeAllConnections();await gateway.close();rmSync(dir,{recursive:true,force:true});}
});
