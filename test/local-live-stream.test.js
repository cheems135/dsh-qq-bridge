import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createServer} from 'node:http';
import {createLocalModelServer} from '../local-model-server.mjs';
import {requestLocalJson} from '../local-transport.js';
import {readOpenAIStream} from '../local-openai-stream.js';

async function fixture(extra,run){
 const directory=mkdtempSync(join(tmpdir(),'qq-stream-')),file=join(directory,'config.json');writeFileSync(file,JSON.stringify({voiceEnabled:false,mediaDir:directory,backend:'comfyui',dialoguePriority:'speed',...extra.config}));
 const service=createLocalModelServer({configFile:file,runtime:{status:async()=>({reachable:true}),release:async()=>({freed:true}),...extra.runtime},fetchImpl:async()=>Response.json({ok:true}),logger:()=>{},...extra,env:{LOCAL_AI_WORK_DIR:directory,LOCAL_AI_LOG_FILE:join(directory,'log')}});
 await new Promise(resolve=>service.server.listen(0,'127.0.0.1',resolve));
 try{await run('http://127.0.0.1:'+service.server.address().port,directory);}finally{service.server.closeAllConnections();await service.close();rmSync(directory,{recursive:true,force:true});}
}

test('actual gateway streams a completed line as soon as its newline arrives',{timeout:10000},async()=>{
 const firstLine='今天已经很辛苦了，先歇一会儿。要我陪你吗？';
 const lastLine='坐下来聊聊吧。';
 let finish,first;
 const early=new Promise(resolve=>first=resolve);
 const events=[];
 await fixture({model:async options=>{
  assert.deepEqual(options.tools,[]);
  assert.equal(options.outputTokens,256);
  assert.equal(options.fastDialogue,true);
  options.onText(firstLine+'\r\n');
  await new Promise(resolve=>finish=resolve);
  options.onText(lastLine);
  return firstLine+'\r\n'+lastLine;
 }},async base=>{
  let completed=false;
  const result=requestLocalJson(base+'/v1/local/turn',{method:'POST',timeoutMs:5000,
   body:{stream:true,messages:[{role:'user',content:'今天有点累，陪我聊两句'}]},
   onEvent:event=>{if(event.event==='text'){events.push(event);first();}},
  }).then(value=>(completed=true,value));
  try{
   await Promise.race([early,result.then(()=>assert.fail('No newline was streamed'))]);
   assert.equal(completed,false);
   assert.equal(events[0].index,0);
   assert.equal(events[0].text,firstLine);
  }finally{finish?.();}
  const body=await result;
  assert.equal(body.ok,true);
  assert.equal(body.body.streamedParts,1);
  assert.equal(body.body.text,firstLine+'\n'+lastLine);
  assert.equal(events.length,1);
 });
});

test('ordinary private dialogue reaches the model once per turn with the persona and both speakers’ own words',async()=>{
 const card='我比起整套茶具更喜欢一只奇怪的杯子。';
 const turns=[
  ['我买了个巨丑的马克杯。','好，我已经偏心它了。'],
  ['你都没见过它。','我承认我投的是同情票。'],
  ['好吧','[skip]'],
 ];
 for(const config of [{dialoguePriority:'quality'},{dialoguePriority:'speed'},{dialoguePriority:'quality',fastDialogue:false}]){
  const dialogue=[];
  let replies=0;
  await fixture({config,model:async options=>{
   assert.equal(options.purpose,undefined);
   assert.ok(options.messages.some(row=>row.role==='system'&&row.content===card));
   assert.deepEqual(options.messages.filter(row=>row.role==='user'||row.role==='assistant')
    .map(({role,content})=>({role,content})),dialogue);
   assert.doesNotMatch([options.protocol,...options.messages.filter(row=>row.role==='system').map(row=>row.content)].join('\n'),/先结合最近几轮确认|通常自然说一到三句|本机对指代或口误的推测|对方已经答应或追问后，应推进回答/);
   return turns[replies++][1];
  }},async base=>{
   for(const [request,answer] of turns){
    dialogue.push({role:'user',content:request});
    const response=await requestLocalJson(base+'/v1/local/turn',{method:'POST',body:{
     messages:[{role:'system',_localContextKind:'persona',content:card},...dialogue],
     turnContext:{recordScope:{chat:'private:cup'}},
    }});
    assert.equal(response.ok,true,JSON.stringify(response.body));
    assert.equal(response.body.text,answer);
    dialogue.push({role:'assistant',content:response.body.text});
   }
   assert.equal(replies,turns.length);
  });
 }
});

test('the group quality gateway keeps actual speaker words when its reading invents a commitment',async()=>{
 const request='我还在想怎么跟她说，给我一句就好。';
 const inference='我答应她明天补齐。';
 const history=[{role:'user',content:'我把她的书单写错了。'},{role:'assistant',content:'是人名还是书名？'},{role:'user',content:request}];
 let interpretations=0,answers=0;
 await fixture({config:{dialoguePriority:'quality'},model:async options=>{
  if(options.purpose==='understanding'){interpretations++;return JSON.stringify({uncertain:false,meaning:inference});}
  answers++;
  const actual=options.messages.findLast(row=>row.role==='user').content;
  assert.ok(actual.includes(JSON.stringify(inference))&&actual.endsWith(request));
  assert.ok(options.messages.filter(row=>row.role==='system').every(row=>!row.content.includes(inference)));
  return '我把你的书单写错了。';
 }},async base=>{
   const response=await requestLocalJson(base+'/v1/local/turn',{method:'POST',body:{messages:history,turnContext:{recordScope:{chat:'group:reading'}}}});
   assert.equal(response.ok,true);assert.equal(interpretations,1);assert.equal(answers,1);
 });
});

test('fast dialogue explicitly escalates to real tools without executing a guessed action first',async()=>{
 let calls=0,executed=0;
 await fixture({tools:{bridge_probe:{kind:'data',description:'读实际资料',parameters:{type:'object',properties:{},additionalProperties:false},execute:async()=>{executed++;return {ok:true,text:'实际资料'};}}},model:async options=>{
  calls++;if(calls===1){assert.deepEqual(options.tools,[]);return '{"action":"need_tools"}';}if(calls===2){assert.ok(options.tools.length);return '{"action":"bridge_probe","arguments":{}}';}return '我查到了实际资料。';
 }},async base=>{const response=await requestLocalJson(base+'/v1/local/turn',{method:'POST',body:{messages:[{role:'user',content:'这件事你知道吗'}]}});assert.equal(response.ok,true);assert.equal(executed,1);assert.equal(calls,3);assert.equal(response.body.receipts[0].ok,true);});
});

test('saved persona reference reaches the mapped local image workflow without a chat vision pass',async()=>{
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');let runs=0,referenceFile;
 await fixture({config:{defaultWorkflows:{image:'my-image'},workflowLibrary:[{id:'my-image',name:'自定义',kind:'image',file:'workflow.json',inputs:{prompt:{node:'1',field:'text'},image:{node:'2',field:'image'}},output:{kind:'image',node:'3',field:'images'}}]},model:async()=>'{"action":"image","arguments":{"prompt":"角色在窗边喝茶"}}',runtime:{status:async()=>({reachable:true}),release:async()=>({freed:true}),run:async(kind,args)=>{runs++;assert.equal(kind,'my-image');assert.match(args.prompt,/保持角色身份/);assert.match(args.prompt,/角色在窗边喝茶/);referenceFile=args.image;assert.deepEqual(readFileSync(referenceFile),png);return {media:[{kind:'image',file:referenceFile}]};}}},async base=>{
  const result=await requestLocalJson(base+'/v1/local/turn',{method:'POST',body:{messages:[{role:'user',content:'生成一张你的自拍'}],turnContext:{personaImage:{dataUrl:'data:image/png;base64,'+png.toString('base64'),description:'保持相同的脸部身份'}}}});
  assert.equal(result.ok,true,JSON.stringify(result.body));assert.equal(runs,1);assert.equal(result.body.attachments.length,1);assert.equal(existsSync(referenceFile),false,'temporary reference must be removed');
 });
});

test('provider SSE preserves split UTF-8, suppresses reasoning and verifies completion',async()=>{
 const encoder=new TextEncoder(),bytes=encoder.encode('data: {"choices":[{"delta":{"reasoning_content":"PRIVATE"}}]}\n\ndata: {"choices":[{"delta":{"content":"你好，今天过得怎么样？"}}]}\n\ndata: [DONE]\n\n');let i=0;const response=new Response(new ReadableStream({pull(controller){if(i===bytes.length)return controller.close();controller.enqueue(bytes.slice(i,++i));}}));
 const parts=[];const result=await readOpenAIStream(response,{onText:text=>parts.push(text)});assert.equal(parts.join(''),'你好，今天过得怎么样？');assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);
 await assert.rejects(()=>readOpenAIStream(new Response('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n')),/未完整结束/);
});

test('local NDJSON keeps emitted text on interruption without pretending a final result or retrying',async()=>{
 let requests=0;const server=createServer((req,res)=>{requests++;res.writeHead(200,{'content-type':'application/x-ndjson'});res.write(JSON.stringify({event:'text',index:0,text:'这是已经生成的一句。'})+'\n');setTimeout(()=>res.destroy(),10);});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const events=[];try{await assert.rejects(requestLocalJson('http://127.0.0.1:'+server.address().port,{onEvent:event=>events.push(event)}),/响应中断/);assert.equal(events.length,1);assert.equal(requests,1);}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});



