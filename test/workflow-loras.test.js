import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';import {join} from 'node:path';import {tmpdir} from 'node:os';
import {detectWorkflowLoras,selectWorkflowLoras,describeWorkflowLoras,normalizeWorkflowLoras,applyWorkflowLoras,activeLoraTriggerWords,autoLora} from '../workflow-loras.js';
import {normalizeLocalConfig} from '../local-config.js';import {createComfyRuntime} from '../comfyui-runtime.js';
import {createLocalModelServer} from '../local-model-server.mjs';import {listenLocalServer} from './local-server-listen.js';

const loraGraph={
 '1':{class_type:'LoraLoader',inputs:{lora_name:'char.safetensors',strength_model:1,strength_clip:0.9,model:['5',0],clip:['6',0]}},
 '2':{class_type:'LoraLoaderModelOnly',inputs:{lora_name:'turbo.safetensors',strength_model:0.8,model:['1',0]}},
 '3':{class_type:'ViggleTurboLora',inputs:{lora_name:'viggle.safetensors',model:['2',0]}},
 '4':{class_type:'TextEncode',inputs:{text:'scene'}},
 '5':{class_type:'CheckpointLoader',inputs:{}},
 '6':{class_type:'CheckpointLoader',inputs:{}},
 '7':{class_type:'CustomImageGenerator',inputs:{prompt:['4',0],model:['3',0]}},
 '8':{class_type:'SaveImage',inputs:{images:['7',0]}},
};

test('import detection lists every LoRA node and marks only plain numeric strengths switchable',()=>{
 const rows=detectWorkflowLoras(loraGraph);
 assert.deepEqual(rows.map(row=>row.node),['1','2','3']);
 assert.equal(rows[0].switchable,true);assert.deepEqual(rows[0].strengths,{strength_model:1,strength_clip:0.9});
 assert.equal(rows[1].name,'turbo.safetensors');assert.equal(rows[2].switchable,false);
 assert.deepEqual(detectWorkflowLoras(loraGraph,new Set(['1','2'])).map(row=>row.node),['1','2']);
});

test('only chosen LoRA nodes become switches, and impossible or unknown choices are rejected',()=>{
 const detected=detectWorkflowLoras(loraGraph);
 assert.deepEqual(selectWorkflowLoras(detected).map(row=>row.switch),[false,false,false]);
 const chosen=selectWorkflowLoras(detected,[{node:'1',switch:true,enabled:false,triggerWords:'鲸鱼娘'}]);
 assert.equal(chosen[0].switch,true);assert.equal(chosen[0].enabled,false);assert.equal(chosen[0].triggerWords,'鲸鱼娘');
 assert.equal(chosen[1].switch,false);assert.equal(chosen[1].enabled,true);
 assert.throws(()=>selectWorkflowLoras(detected,[{node:'9',switch:true}]),/不在这个工作流/);
 assert.throws(()=>selectWorkflowLoras(detected,[{node:'3',switch:true}]),/没有可关闭的强度字段/);
});

test('a switched-off LoRA is zeroed on the submitted copy only, and its trigger words stop applying',()=>{
 const spec={loras:selectWorkflowLoras(detectWorkflowLoras(loraGraph),[{node:'1',switch:true,enabled:false,triggerWords:'鲸鱼娘'},{node:'2',switch:true,enabled:true,triggerWords:'turbo'}])};
 const submitted=applyWorkflowLoras(structuredClone(loraGraph),spec);
 assert.equal(submitted['1'].inputs.strength_model,0);assert.equal(submitted['1'].inputs.strength_clip,0);
 assert.equal(submitted['2'].inputs.strength_model,0.8);assert.equal(loraGraph['1'].inputs.strength_model,1);
 assert.equal(activeLoraTriggerWords(spec),'turbo');
 assert.equal(activeLoraTriggerWords({}),'');
 assert.throws(()=>applyWorkflowLoras(structuredClone(loraGraph),{loras:[{node:'77',switch:true,enabled:false,strengths:{strength_model:1}}]}),/已失效/);
 assert.deepEqual(describeWorkflowLoras(loraGraph,spec.loras).map(row=>[row.node,row.switch,row.enabled]),[['1',true,false],['2',true,true],['3',false,true]]);
});

test('a LoRA that still applies without trigger words is marked as automatic',()=>{
 const chosen=selectWorkflowLoras(detectWorkflowLoras(loraGraph),[{node:'1',switch:true,enabled:true,triggerWords:'鲸鱼娘'},{node:'2',switch:true,enabled:false}]);
 assert.deepEqual(chosen.map(row=>[row.node,row.auto]),[['1',false],['2',false],['3',true]]);
 assert.deepEqual(describeWorkflowLoras(loraGraph,chosen).map(row=>[row.node,row.auto]),[['1',false],['2',false],['3',true]]);
 assert.deepEqual(selectWorkflowLoras(detectWorkflowLoras(loraGraph)).map(row=>row.auto),[true,true,true]);
 assert.equal(autoLora({switch:true,enabled:false,triggerWords:''}),false);
 assert.equal(autoLora({triggerWords:'  \n '}),true);
 assert.equal(autoLora({}),true);
});

test('saved switches survive config normalization and malformed rows are refused',()=>{
 const rows=selectWorkflowLoras(detectWorkflowLoras(loraGraph),[{node:'1',switch:true,enabled:false,triggerWords:'鲸鱼娘'}]);
 const config=normalizeLocalConfig({workflowLibrary:[{id:'image-one',name:'图片',kind:'image',file:'workflow.json',inputs:{prompt:{node:'4',field:'text'}},output:{kind:'image',node:'8',field:'images'},loras:rows}]});
 assert.equal(config.workflowLibrary[0].loras[0].switch,true);assert.equal(config.workflowLibrary[0].loras[0].enabled,false);
 assert.throws(()=>normalizeLocalConfig({workflowLibrary:[{id:'image-one',name:'图片',kind:'image',file:'workflow.json',inputs:{prompt:{node:'4',field:'text'}},output:{kind:'image',node:'8',field:'images'},loras:[{node:'1',switch:true}]}]}),/没有可关闭的强度字段/);
 assert.throws(()=>normalizeWorkflowLoras([{node:'1',strengths:{strength_model:1}},{node:'1',strengths:{strength_model:1}}]),/重复/);
 assert.throws(()=>normalizeWorkflowLoras([{node:'__proto__',strengths:{strength_model:1}}]),/无效/);
});

test('the real runtime submits a switched-off LoRA at zero strength and keeps the source graph',async()=>{
 const mediaDir=mkdtempSync(join(tmpdir(),'lora-switch-'));let submitted;
 const runtime=createComfyRuntime({root:process.cwd(),getConfig:{baseUrl:'http://127.0.0.1:8188',mediaDir,workflows:{motion:{api:loraGraph,inputs:{prompt:{node:'4',field:'text'}},output:{node:'8',field:'images',kind:'image'},timeoutMs:5000,loras:selectWorkflowLoras(detectWorkflowLoras(loraGraph),[{node:'1',switch:true,enabled:false,triggerWords:'鲸鱼娘'}])}}},fetchImpl:async(url,init={})=>{
  if(url.endsWith('/object_info'))return Response.json({});
  if(url.endsWith('/prompt')){submitted=JSON.parse(init.body).prompt;return Response.json({prompt_id:'lora-off'});}
  if(url.includes('/history/lora-off'))return Response.json({'lora-off':{outputs:{'8':{images:[{filename:'result.png',subfolder:'',type:'output'}]}}}});
  if(url.includes('/view?'))return new Response(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'),{headers:{'content-type':'image/png'}});
  throw Error('Unexpected request '+url);
 }});
 try{const result=await runtime.run('motion',{prompt:'一只赛博朋克猫'});assert.equal(result.ok,true);
  assert.equal(submitted['1'].inputs.strength_model,0);assert.equal(submitted['1'].inputs.strength_clip,0);
  assert.equal(submitted['2'].inputs.strength_model,0.8);assert.equal(loraGraph['1'].inputs.strength_model,1);
 }finally{rmSync(mediaDir,{recursive:true,force:true});}
});

test('HTTP import and LoRA switch save persist the chosen nodes and reject stale or unknown picks',async()=>{
 const dir=mkdtempSync(join(process.cwd(),'lora-switch-http-')),file=join(dir,'config.json'),workflow=join(dir,'workflow.json');
 writeFileSync(workflow,JSON.stringify(loraGraph));
 const service=createLocalModelServer({configFile:file,logger:()=>{},env:{LOCAL_AI_WORK_DIR:dir,LOCAL_AI_WORKFLOW_DIR:join(dir,'imported')},runtime:{queue:async()=>({running:0,pending:0}),close:()=>{}},model:async()=>{throw Error('No inference allowed');},fetchImpl:async url=>{if(url.endsWith('/object_info'))return Response.json({});throw Error('Unexpected '+url);}});
 const base=await listenLocalServer(service);
 const post=async(path,body)=>{const response=await fetch(base+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});return {status:response.status,data:await response.json()};};
 try{
  const inspected=await post('/v1/local/workflow/inspect',{workflow:loraGraph,filename:'带 LoRA 的工作流.json'});
  assert.equal(inspected.status,200);assert.deepEqual(inspected.data.analysis.loras.map(row=>row.node),['1','2','3']);
  const imported=await post('/v1/local/workflow/import',{token:inspected.data.token,kind:'image',inputs:{prompt:{node:'4',field:'text'}},output:{node:'8',field:'images',kind:'image'},loras:[{node:'1',switch:true,enabled:false,triggerWords:'鲸鱼娘'}]});
  assert.equal(imported.status,200,JSON.stringify(imported.data));
  const id=imported.data.entry.id;assert.equal(imported.data.entry.loras[0].switch,true);assert.equal(imported.data.entry.loras[0].enabled,false);
  const described=await post('/v1/local/workflow/parameters',{workflowId:id,action:'describe'});
  assert.equal(described.status,200);assert.equal(described.data.loras.find(row=>row.node==='1').enabled,false);assert.equal(described.data.loras.find(row=>row.node==='2').switch,false);
  const saved=await post('/v1/local/workflow/parameters',{workflowId:id,action:'save-loras',loras:[{node:'2',switch:true,enabled:false,triggerWords:'turbo'}]});
  assert.equal(saved.status,200,JSON.stringify(saved.data));
  const persisted=JSON.parse(readFileSync(file,'utf8')).workflowLibrary.find(row=>row.id===id).loras;
  assert.equal(persisted.find(row=>row.node==='1').switch,false);assert.equal(persisted.find(row=>row.node==='2').enabled,false);
  assert.equal((await post('/v1/local/workflow/parameters',{workflowId:id,action:'save-loras',loras:[{node:'99',switch:true}]})).status,400);
  assert.equal((await post('/v1/local/workflow/parameters',{workflowId:id,action:'save-loras',loras:[{node:'3',switch:true}]})).status,400);
 }finally{service.server.closeAllConnections();await service.close();rmSync(dir,{recursive:true,force:true});}
});
