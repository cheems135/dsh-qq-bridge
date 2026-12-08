import test from 'node:test';import assert from 'node:assert/strict';
import {checkedImageNodes,runningHubSubmission,runningHubTaskId,runningHubResults,runningHubImageUrls,downloadRunningHubImage} from '../image-api-contract.js';
import {createImageStudio,analyzeRunningHubMetadata,parseRunningHubExample,studioClean} from '../image-studio.js';import {normalizeRunningHub} from '../image-workflows.js';
const raw={data:{curl:"curl https://www.runninghub.cn/task/openapi/ai-app/run",nodeInfoList:[{nodeId:'13',fieldName:'aspect_ratio',fieldValue:'1:1 (Square)',fieldType:'LIST',fieldData:'["COMBO",{"options":["1:1 (Square)","16:9 (Widescreen)"]}]'},{nodeId:'480',fieldName:'batch_size',fieldValue:'1',fieldType:'INT',fieldData:'["INT",{"min":1,"max":4}]'},{nodeId:'489',fieldName:'value',fieldValue:'scene',fieldType:'STRING'}]}};
test('actual metadata preserves endpoint and numeric schema through save normalization',()=>{const d=analyzeRunningHubMetadata(raw,'app','123');assert.equal(d.submitProtocol,'legacy');const saved=normalizeRunningHub({workflows:[{id:'w',mode:'app',webappId:'123',discovery:d}],activeWorkflowId:'w'});assert.equal(saved.discovery.submitProtocol,'legacy');assert.equal(saved.discovery.fields.find(f=>f.fieldName==='batch_size').min,1);assert.equal(saved.discovery.fields.find(f=>f.fieldName==='batch_size').integer,true);});
test('short aspect ratio is resolved to unique real enum, invalid/out-of-range input rejected before submission',()=>{const d=analyzeRunningHubMetadata(raw,'app','123');assert.equal(checkedImageNodes([{nodeId:'13',fieldName:'aspect_ratio',fieldValue:'1:1'}],d)[0].fieldValue,'1:1 (Square)');assert.throws(()=>checkedImageNodes([{nodeId:'13',fieldName:'aspect_ratio',fieldValue:'banana'}],d),/尚未提交/);for(const value of ['0','1.5','5','NaN'])assert.throws(()=>checkedImageNodes([{nodeId:'480',fieldName:'batch_size',fieldValue:value}],d),/尚未提交/);});
test('old app examples import their real protocol and key is not retained in discovery',()=>{const curl=`curl --request POST 'https://www.runninghub.cn/task/openapi/ai-app/run' --data-raw '{"webappId":"123","apiKey":"private-secret","nodeInfoList":[{"nodeId":"489","fieldName":"value","fieldValue":"scene description"}]}'`;const d=parseRunningHubExample(curl);assert.equal(d.submitProtocol,'legacy');assert(!JSON.stringify(d).includes('private-secret'));const s=runningHubSubmission({mode:'app',webappId:'123',apiKey:'transport-key',discovery:d},[]);assert.equal(s.path,'/task/openapi/ai-app/run');assert.equal(s.payload.webappId,'123');assert.equal(runningHubTaskId({data:{taskId:'t'}}),'t');});
test('a possibly accepted paid submission never gets automatically submitted twice',async()=>{let requests=0;const studio=createImageStudio({getConfig:()=>({runninghub:{apiKey:'test',baseUrl:'https://www.runninghub.cn'}}),ask:()=>{},visualPlan:()=>({}),fetchImpl:async()=>{requests++;throw Error('connection lost after write');}});await assert.rejects(studio.request({apiKey:'test',baseUrl:'https://www.runninghub.cn'},'/task/openapi/ai-app/run',{}),e=>e.code==='IMAGE_SUBMIT_UNKNOWN'&&e.deliveryUnknown);assert.equal(requests,1);});
test('empty initial result retrieves outputs of the same task; no new run endpoint is called',async()=>{const calls=[];const r=await runningHubResults({config:{apiKey:'test'},taskId:'paid-task',state:{status:'SUCCESS',results:[]},wait:async()=>{},request:async(_c,path,body)=>{calls.push({path,taskId:body.taskId});return calls.length===1?{data:[]}:{data:[{fileUrl:'https://example.com/file.png',fileType:'png'}]};}});assert.equal(r.urls.length,1);assert(calls.every(c=>c.taskId==='paid-task'&&!c.path.includes('/run')));});
test('permanently empty result exposes billing and task ID, preventing blind regeneration',async()=>{let calls=0;await assert.rejects(runningHubResults({config:{apiKey:'test'},taskId:'paid-task',state:{status:'SUCCESS',usage:{consumeMoney:'.1'}},wait:async()=>{},request:async()=>{calls++;return {data:[]};}}),e=>e.code==='IMAGE_EMPTY_OUTPUT'&&e.deliveryUnknown&&e.taskId==='paid-task'&&e.billing.consumeMoney==='.1');assert.equal(calls,3);});
test('an interrupted or incomplete output lookup never certifies that the workflow returned no images',async()=>{
 const offline=()=>{throw Object.assign(Error('disconnected'),{retryable:true});};
 const noAccess=()=>{throw Object.assign(Error('denied'),{retryable:false});};
 const malformed=()=>({data:[{}]});
 for(const replies of [[offline,offline,offline],[()=>({data:[]}),offline,()=>({})],[malformed,malformed,malformed],[noAccess]]){
  let reads=0;
  const request=async(_config,path,body)=>{
   assert.equal(path,'/task/openapi/outputs');assert.equal(body.taskId,'original');
   return replies[reads++]();
  };
  await assert.rejects(runningHubResults({request,config:{},taskId:'original',state:{},wait:async()=>{}}),
   error=>error.code==='IMAGE_OUTPUT_UNCONFIRMED'&&error.deliveryUnknown&&error.taskId==='original'&&!error.requiresReview);
  assert.equal(reads,replies.length);
 }
});

test('a legacy output block is rechecked against the original task without resubmitting or sending its image',async()=>{
 for(const empty of [false,true]){
  const f=hostFixture({empty});
  f.featureState.imageOutputBlocks={fingerprint:{taskId:'old-task'}};
  await assert.rejects(f.generate('给这破闹钟整张工牌','',{config:f.config}),
   error=>error.code===(empty?'IMAGE_EMPTY_OUTPUT_BLOCKED':'IMAGE_PRIOR_OUTPUT_FOUND'));
  assert.equal(f.submits,0);
  if(empty)assert.equal(f.featureState.imageOutputBlocks.fingerprint.confirmedEmpty,true);
  else assert.equal(f.featureState.imageOutputBlocks.fingerprint,undefined);
  assert.equal(f.invocations.some(r=>r.result?.verifiedImage),false);
 }
});

test('signed image URLs are recognized from file type; unrelated text does not become an image',()=>{assert.deepEqual(runningHubImageUrls([{fileUrl:'https://example.com/object?id=1',fileType:'image/png'}]),['https://example.com/object?id=1']);assert.equal(runningHubImageUrls([{url:'https://example.com/readme',type:'text'}]).length,0);});

test('a generated image download refreshes the same task after a stale URL, never creates another paid task',async()=>{let downloads=0,refreshes=0;const actual=Buffer.from('89504e470d0a1a0a00000000','hex');const got=await downloadRunningHubImage({urls:['https://example.com/expired'],taskId:'paid',sniffImage:b=>Buffer.from(b).subarray(0,4).toString('hex')==='89504e47'?'image/png':null,fetchImpl:async url=>{downloads++;return url.endsWith('expired')?new Response('expired',{status:403}):new Response(actual);},refresh:async()=>{refreshes++;return {urls:['https://example.com/fresh.png']};}});assert.equal(downloads,2);assert.equal(refreshes,1);assert.equal(got.mediaType,'image/png');});
test('a successful HTTP response containing HTML cannot be saved as a successful PNG',async()=>{let downloads=0;await assert.rejects(downloadRunningHubImage({urls:['https://example.com/invalid'],taskId:'paid',sniffImage:()=>null,fetchImpl:async()=>{downloads++;return new Response('<html>not an image</html>');}}),e=>e.code==='IMAGE_DOWNLOAD_UNVERIFIED'&&e.deliveryUnknown&&e.taskId==='paid');assert.equal(downloads,2);});
import {readFileSync} from 'node:fs';
import {applyRunningHubImageParameters,imageParameters} from '../image-api-contract.js';
test('a one-off framing change overrides the real workflow ratio without changing saved defaults',()=>{
 const field={nodeId:'13',fieldName:'aspect_ratio',type:'LIST',options:[{value:'9:16 (Portrait Widescreen)'},{value:'4:3 (Landscape)'}]};
 const saved={extraNodes:[{nodeId:'13',fieldName:'aspect_ratio',fieldValue:'9:16 (Portrait Widescreen)'}],discovery:{fields:[field]}};
 const job=applyRunningHubImageParameters(saved,imageParameters('拍成4:3横图',{aspectRatio:'9:16'}));
 assert.equal(job.extraNodes[0].fieldValue,'4:3 (Landscape)');
 assert.equal(saved.extraNodes[0].fieldValue,'9:16 (Portrait Widescreen)');
 assert.throws(()=>applyRunningHubImageParameters(saved,imageParameters('1024x768')),/未开放图片宽高/);
});
const hostSource=readFileSync(new URL('../index.js',import.meta.url),'utf8');
function hostFunction(declaration,deps={}){
  const start=hostSource.indexOf(declaration);
  for(let end=hostSource.indexOf('}',start);start>=0&&end>=0;end=hostSource.indexOf('}',end+1)){
    let factory;
    try{factory=Function(...Object.keys(deps),'return ('+hostSource.slice(start,end+1)+');');}
    catch(error){if(error instanceof SyntaxError)continue;throw error;}
    return factory(...Object.values(deps));
  }
  throw Error('missing host function '+declaration);
}
function hostFixture({empty=false,offlineStatus=false,protocol='legacy',readStatus,readOutputs,fetchImage}={}){
  let submits=0;
  const statusIds=[],invocations=[],featureState={};
  const config={mode:'app',webappId:'123',promptNodeId:'489',apiKey:'transport-secret',baseUrl:'https://www.runninghub.cn',discovery:{submitProtocol:protocol,contractRevision:'v1',checkedAt:1,fields:[]},extraNodes:[]};
  const image=Buffer.from('89504e470d0a1a0a00000000','hex');
  const request=async(cfg,path,payload,method,options)=>{
    if(path==='/task/openapi/ai-app/run'||path==='/openapi/v2/run/ai-app/123'){
      submits++;
      if(protocol==='legacy'){assert.equal(payload.webappId,'123');assert.equal(payload.apiKey,'transport-secret');}
      return {data:{taskId:'paid'}};
    }
    if(options?.acceptTaskFailure){
      assert.equal(path,protocol==='legacy'?'/task/openapi/status':'/openapi/v2/query');
      statusIds.push(payload.taskId);
      if(readStatus)return readStatus(cfg,path,payload,method,options);
      if(offlineStatus)throw Error('query unavailable');
      return protocol==='legacy'?{data:'SUCCESS'}:{status:'SUCCESS'};
    }
    if(path==='/openapi/v2/query')return {usage:{consumeMoney:'.1'}};
    if(path==='/task/openapi/outputs')return readOutputs?readOutputs(payload):{data:empty?[]:[{fileUrl:'https://example.com/out.png',fileType:'png'}]};
    throw Error('unexpected '+path);
  };
const deps={studioClean,mediaInvocationAllowed:()=>true,apiModelScope:{getStore:()=>({recordScope:{chat:'private:1'}})},invocationScope:()=>({}),textHash:()=> 'fingerprint',settings:{activeAccountId:'a'},featureState,saveFeatures:()=>{},runningHubNodeValues:()=>[{nodeId:'489',fieldName:'value',fieldValue:'public scene'}],promptModelProfile:()=>({negative:'none'}),runningHubSubmission,runningHubTaskId,imageStudio:{request},cacheRoot:'/cache',join:(...p)=>p.join('/'),mkdirSync:()=>{},writeFileSync:()=>{},recordApiMediaInputs:args=>assert(!JSON.stringify(args).includes('transport-secret')),recordInvocation:r=>invocations.push(r),log:()=>{},setTimeout:fn=>{fn();return 0;},runningHubResults:args=>runningHubResults({...args,wait:async()=>{}}),downloadRunningHubImage:args=>downloadRunningHubImage({...args,fetchImpl:fetchImage|| (async()=>new Response(image))}),sniffImage:hostFunction('function sniffImage('),generatedDir:()=>'/out',imageSize:()=>null};return {generate:hostFunction('async function generateWithRunningHubImpl(',deps),config,featureState,invocations,statusIds,get submits(){return submits;}};}
test('real host generator uses the advertised legacy endpoint, retrieves and verifies the image without logging its key',async()=>{const f=hostFixture();const file=await f.generate('public scene','',{config:f.config});assert.match(file,/\.png$/);assert.equal(f.submits,1);assert(f.invocations.some(r=>r.result?.verifiedImage===true));});
test('real host generator records an empty paid result and blocks another charge for the unchanged configuration',async()=>{const f=hostFixture({empty:true});await assert.rejects(f.generate('public scene','',{config:f.config}),e=>e.code==='IMAGE_EMPTY_OUTPUT');assert.equal(f.submits,1);await assert.rejects(f.generate('another public scene','',{config:f.config}),e=>e.code==='IMAGE_EMPTY_OUTPUT_BLOCKED');assert.equal(f.submits,1);assert.equal(f.featureState.imageOutputBlocks.fingerprint.taskId,'paid');});
test('accepted remote image survives a status read failure without a new submission',async()=>{
 const f=hostFixture({offlineStatus:true}),accepted=[];
 await assert.rejects(f.generate('test scene','',{config:f.config,onSubmitted:id=>accepted.push(id)}),
   error=>error.deliveryUnknown && error.taskId==='paid');
 assert.deepEqual(accepted,['paid']);
 assert.equal(f.submits,1);
});

function statusTransport(fetchImpl){
  return createImageStudio({getConfig:()=>({}),fetchImpl}).request;
}

test('an expired image URL inside a SUCCESS receipt is refreshed through outputs of that exact paid task',async()=>{
  const expired='https://images.example/paint.png?sig=expired',fresh='https://images.example/paint.png?sig=fresh';
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jCwAAAABJRU5ErkJggg==','base64');
  const outputIds=[],downloads=[];
  const f=hostFixture({
    protocol:'v2',
    readStatus:async()=>({status:'SUCCESS',results:[{fileUrl:expired,fileType:'png'}],usage:{}}),
    readOutputs:async payload=>{outputIds.push(payload.taskId);return {data:[{fileUrl:fresh,fileType:'png'}]};},
    fetchImage:async url=>{
      downloads.push(url);
      return url===fresh?new Response(png):new Response('expired',{status:403});
    }
  });
  const file=await f.generate('给破闹钟做个工牌','',{config:f.config});
  assert.match(file,/\.png$/);
  assert.deepEqual(downloads,[expired,fresh]);
  assert.deepEqual(outputIds,['paid']);
  assert.deepEqual(f.statusIds,['paid']);
  assert.equal(f.submits,1);
  assert(f.invocations.some(r=>r.result?.verifiedImage&&r.result.bytes===png.length));
});

test('an unavailable original task leaves the legacy block unchanged without submitting the new request',async()=>{
  const outputIds=[];
  const f=hostFixture({readOutputs:async payload=>{outputIds.push(payload.taskId);throw Object.assign(Error('connection reset'),{retryable:true});}});
  const prior={taskId:'old-task',at:100,usage:{consumeMoney:'.1'}};
  f.featureState.imageOutputBlocks={fingerprint:structuredClone(prior)};
  await assert.rejects(f.generate('做个闹钟工牌','',{config:f.config}),e=>e.code==='IMAGE_OUTPUT_UNCONFIRMED'&&e.taskId==='old-task');
  assert.deepEqual(outputIds,['old-task','old-task','old-task']);
  assert.deepEqual(f.featureState.imageOutputBlocks.fingerprint,prior);
  assert.equal(f.submits,0);
  assert.equal(f.invocations.length,0);
});

test('legacy and v2 recover the accepted image through the same task after a status network fault or mid-body disconnect',async()=>{
  for(const protocol of ['legacy','v2']){
    let reads=0;
    const f=hostFixture({protocol,readStatus:statusTransport(async()=>{
      if(++reads===1)throw TypeError('connection reset');
      if(reads===2)return {ok:true,status:200,text:async()=>{throw TypeError('response interrupted');}};
      return Response.json(protocol==='legacy'?{data:'SUCCESS'}:{status:'SUCCESS'});
    })});
    const file=await f.generate('public scene','',{config:f.config});
    assert.match(file,/\.png$/);
    assert.deepEqual(f.statusIds,['paid','paid','paid']);
    assert.equal(f.submits,1);
    assert(f.invocations.some(r=>r.result?.verifiedImage));
  }
});

test('persistent HTTP rate limiting is bounded and retains the paid task ID without blocking future configurations',async()=>{
  const f=hostFixture({readStatus:statusTransport(async()=>new Response('rate limited',{status:429}))});
  await assert.rejects(f.generate('public scene','',{config:f.config}),e=>e.deliveryUnknown&&e.taskId==='paid');
  assert.deepEqual(f.statusIds,['paid','paid','paid']);
  assert.equal(f.submits,1);
  assert.equal(f.featureState.imageOutputBlocks,undefined);
});

test('a terminal status authorization failure stops after the first query',async()=>{
  const f=hostFixture({readStatus:statusTransport(async()=>Response.json({msg:'forbidden'},{status:403}))});
  await assert.rejects(f.generate('public scene','',{config:f.config}),e=>e.taskId==='paid'&&e.cause?.auth===true);
  assert.deepEqual(f.statusIds,['paid']);
  assert.equal(f.submits,1);
});

test('a provider-cancelled task is final and cannot enter the download path',async()=>{
  const f=hostFixture({protocol:'v2',readStatus:statusTransport(async()=>Response.json({status:'CANCELLED',errorCode:'cancelled'}))});
  await assert.rejects(f.generate('public scene','',{config:f.config}),e=>e.taskId==='paid'&&e.code==='IMAGE_TASK_FAILED');
  assert.deepEqual(f.statusIds,['paid']);
  assert.equal(f.submits,1);
  assert(!f.invocations.some(r=>r.result?.verifiedImage));
});

test('superseding a request during a failing status read prevents the retry and stale image delivery',async()=>{
  let current=true;
  const f=hostFixture({readStatus:statusTransport(async()=>{
    current=false;
    throw TypeError('connection reset');
  })});
  await assert.rejects(f.generate('public scene','',{config:f.config,current:()=>current}),e=>e.taskId==='paid'&&/取消/.test(e.message));
  assert.deepEqual(f.statusIds,['paid']);
  assert.equal(f.submits,1);
  assert(!f.invocations.some(r=>r.result?.verifiedImage));
});
