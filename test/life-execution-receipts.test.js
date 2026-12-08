import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createBrowserController} from '../browser-controller.js';
import {createAgentCapabilities} from '../agent-capabilities.js';
import {createExecutionRuntime,operationEffect} from '../execution-runtime.js';
import {createLifeExecution,reconcileDeliveredLifeShares,reconcileVerifiedLifeOperations} from '../life-execution.js';

test('browser direction sequences are delivered in order; incomplete delivery keeps an uncertain receipt',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'qq-direction-test-'));
 const rows=[],pressed=[];
 const runtime=createExecutionRuntime({policy:{check:()=>({}),consume:()=>{}},metaFor:()=>({}),getLife:()=>null,journal:row=>rows.push(row)});
 let broken='';
 const page={url:()=> 'https://example.org/',evaluate:async()=>({}),waitForTimeout:async()=>{},keyboard:{press:async key=>{
  if(key===broken||key==='BadKey')throw Error('keyboard.press: Unknown key: "'+key+'"');
  pressed.push(key);
 }}};
 const session={pages:()=>[page],close:async()=>{},storageState:async()=>({cookies:[]})};
 const browser=createBrowserController({getDataDir:()=>dir,getCacheDir:()=>dir,getEngine:()=> 'dsh',
  chromium:{launchPersistentContext:async()=>session},beforeAction:(args,c)=>runtime.begin(c.exec,c,{...args,toolName:'bridge_browser'})});
 t.after(async()=>{await browser.close();rmSync(dir,{recursive:true,force:true});});
 const perform=async key=>{
  const args={action:'press',key},exec={name:'bridge_browser',arguments:args},c={exec,accountId:'a',personaId:'p',sessionId:'s'};
  try{const result=await browser.act(args,c);runtime.finish(exec,c,result);}
  catch(e){runtime.finish(exec,c,null,{error:e.message});throw e;}
 };
 await perform('ArrowLeft ArrowDown ArrowLeft ArrowDown');
 await perform('Control+a');await perform(' ');
 assert.deepEqual(pressed,['ArrowLeft','ArrowDown','ArrowLeft','ArrowDown','Control+a',' ']);
 const count=rows.length;
 await assert.rejects(perform('ArrowDown Enter'),/分别调用/);
 assert.equal(rows.length,count);
 await assert.rejects(perform('BadKey'),/Unknown key/);
 assert.equal(rows.at(-1).status,'not_applied');
 broken='ArrowDown';
 await assert.rejects(perform('ArrowRight ArrowDown ArrowDown'),/Unknown key/);
 assert.deepEqual(pressed.slice(6),['ArrowRight']);assert.equal(rows.at(-1).status,'unknown');
 // A host wrapper can already be tracking the operation at validation time.
 const definitions=new Map();
 const wrapped=createAgentCapabilities({ctx:{get:k=>k==='tools'?{register:def=>definitions.set(def.name,def)}:null},getConfig:()=>({enabled:true}),
  getContext:()=>({accountId:'a',personaId:'p',sessionId:'s'}),authorize:()=>true,browser,desktop:{},audio:{},getPhone:()=>({}),
  services:{beforeTool:(args,c,exec)=>runtime.begin(exec,c,args),afterTool:(_args,c,outcome)=>runtime.finish(outcome.exec,c,outcome.result,outcome)}});
 wrapped.start();
 const press=key=>definitions.get('bridge_browser').execute({action:'press',key},{name:'bridge_browser',arguments:{action:'press',key}});
 for(const key of ['ArrowLeft Enter','ArrowDown\nArrowDown']){
  await assert.rejects(press(key),{code:'BROWSER_PRESS_INPUT_INVALID'});
  assert.equal(rows.at(-1).status,'not_applied');
 }
 await assert.rejects(press('ArrowRight ArrowDown'),/Unknown key/);
 assert.equal(rows.at(-1).status,'unknown');assert.deepEqual(pressed.slice(7),['ArrowRight']);
});

test('only matching receipts for a legacy undelivered direction sequence clear the uncertain step',()=>{
 const meta={accountId:'a',personaId:'p'},error='keyboard.press: Unknown key: "ArrowLeft ArrowDown"';
 const op={id:'op',...meta,tool:'bridge_browser',effect:'gesture',action:'press',target:'game',status:'unknown',error};
 const step={key:'op',tool:op.tool,effect:op.effect,target:op.target,status:'unknown',evidence:{operationId:'op',error}};
 const state={jobs:[{status:'incomplete',meta,steps:[step]}]};
 assert.equal(reconcileVerifiedLifeOperations(state,[{...op,error:'keyboard.press: Target closed'}]),0);
 assert.equal(reconcileVerifiedLifeOperations(state,[{...op,personaId:'another'}]),0);
 assert.equal(reconcileVerifiedLifeOperations(state,[op]),1);
 assert.equal(step.status,'not_applied');assert.equal(state.jobs[0].status,'incomplete');
});

test('the same host execution finishes QQ sends and browser observations',async()=>{
 const definitions=new Map(),journal=[],steps=[];
 const life={beginStep:(_id,_meta,input)=>({step:{id:'step-'+steps.push({input})}}),settleStep:(_id,_meta,id,result)=>{steps[Number(id.slice(5))-1].result=result;}};
 const runtime=createExecutionRuntime({policy:{check:()=>({}),consume:()=>{}},metaFor:()=>({}),getLife:()=>life,journal:row=>journal.push(row)});
 const context={accountId:'a',personaId:'p',key:'private:12345',sessionId:'s',meta:{lifeJobId:'life'}};
 const capabilities=createAgentCapabilities({ctx:{get:key=>key==='tools'?{register:definition=>{definitions.set(definition.name,definition);return()=>{};}}:null},getConfig:()=>({enabled:true}),getContext:()=>context,authorize:()=>true,browser:{status:()=>({}),act:async(args,c)=>{runtime.begin(c.exec,c,{...args,toolName:'bridge_browser'});return {ok:true,status:'read',body:'observed page'};},close:async()=>{}},desktop:{status:()=>({})},audio:{status:()=>({})},getPhone:()=>({status:async()=>({})}),services:{lifeChat:async(args,c)=>{runtime.begin(c.exec,c,{...args,toolName:'bridge_life_qq'});return {ok:true,queued:true,deliveryId:'qq-1'};},lifeShare:async(args,c)=>{runtime.begin(c.exec,c,{...args,toolName:'bridge_life_share'});return {ok:true,queued:true,deliveryId:'qq-2'};},afterTool:async(_args,c,outcome)=>runtime.finish(outcome.exec,c,outcome.result,{error:outcome.error})}});
 capabilities.start();
 await definitions.get('bridge_life_qq').execute({action:'send',target:'private:12345',text:'hello'},{name:'bridge_life_qq'});
 await definitions.get('bridge_life_share').execute({action:'send',target:'private:12345',text:'hello'},{name:'bridge_life_share'});
 await definitions.get('bridge_browser').execute({action:'snapshot'},{name:'bridge_browser'});
 assert.equal(steps.length,3);
 assert.deepEqual(steps.map(step=>step.result?.status),['unknown','unknown','confirmed']);
 assert.equal(journal.filter(row=>row.status==='started').length,3);
 assert.equal(journal.filter(row=>row.status!=='started').length,3);
});

test('only a rejected music input is known to be unsubmitted; a timeout stays unknown',()=>{
 assert.equal(operationEffect({toolName:'bridge_audio',url:'bad link'}),'local');
 const settled=[];
 const runtime=createExecutionRuntime({policy:{check:()=>({}),consume:()=>{}},metaFor:()=>({}),getLife:()=>({beginStep:()=>({step:{id:'step'}}),settleStep:(_job,_meta,_step,result)=>settled.push(result)})});
 const context={accountId:'a',personaId:'p',meta:{lifeJobId:'job'}};
 const rejected={name:'bridge_audio',arguments:{}};
 runtime.begin(rejected,context);runtime.finish(rejected,context,null,{error:'请提供网易云歌曲链接、分享卡片或真实音频地址'});
 assert.equal(settled[0].status,'not_applied');
 const uncertain={name:'bridge_audio',arguments:{url:'https://example.org/song.mp3'}};
 runtime.begin(uncertain,context);runtime.finish(uncertain,context,null,{error:'音频服务请求超时'});
 assert.equal(settled[1].status,'unknown');
});

test('a post-tool accounting error does not run the completion callback twice',async()=>{
 const definitions=new Map(),settled=[];let afterCalls=0;
 const runtime=createExecutionRuntime({policy:{check:()=>({}),consume:()=>{}},metaFor:()=>({}),getLife:()=>({beginStep:()=>({step:{id:'s'}}),settleStep:(_job,_meta,_id,result)=>settled.push(result)})});
 const tools=createAgentCapabilities({ctx:{get:key=>key==='tools'?{register:definition=>{definitions.set(definition.name,definition);return()=>{};}}:null},getConfig:()=>({enabled:true}),getContext:()=>({accountId:'a',personaId:'p',meta:{lifeJobId:'job'}}),authorize:()=>true,browser:{status:()=>({}),close:async()=>{}},desktop:{status:()=>({})},audio:{status:()=>({})},getPhone:()=>({status:async()=>({})}),services:{lifeChat:async(args,context)=>{runtime.begin(context.exec,context,{...args,toolName:'bridge_life_qq'});return {ok:true,queued:true,deliveryId:'delivery'};},afterTool:async(_args,context,outcome)=>{afterCalls++;runtime.finish(outcome.exec,context,outcome.result);throw Error('accounting failed');}}});
 tools.start();
 await assert.rejects(definitions.get('bridge_life_qq').execute({action:'send',target:'private:12345',text:'hello'},{name:'bridge_life_qq'}),/accounting failed/);
 assert.equal(afterCalls,1);
 assert.equal(settled.length,1);
 assert.equal(settled[0].status,'unknown');
});

test('daily accounting failure still closes the actual tool receipt',async()=>{
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
 const start=source.indexOf('      afterTool:async(args,context,outcome)=>{'),end=source.indexOf('      operationRequest:',start);
 assert(start>0&&end>start);
 const finished=[];
 const after=Function('commitmentLedger','commitmentJobContext','gameSessions','executionRuntime','commitmentToolReceipt',`return ({${source.slice(start,end)}}).afterTool;`)({receipt:()=>{throw Error('accounting failed');}},(_id,context)=>context,{record:()=>{}},{finish:(...args)=>finished.push(args)},()=>({ok:true}));
 await assert.rejects(after({toolName:'bridge_life_qq'},{meta:{commitmentId:'c'}},{exec:{name:'bridge_life_qq'},result:{ok:true,queued:true,deliveryId:'d'}}),/accounting failed/);
 assert.equal(finished.length,1);
 assert.equal(finished[0][2].deliveryId,'d');
});

test('legacy started send is repaired only by a unique same-job QQ readback',()=>{
 const meta={accountId:'a',personaId:'p'},at=Date.parse('2026-11-17T10:00:00+08:00');
 const make=()=>({jobs:[{id:'job',meta,scene:{date:'2026-11-17',start:'10:00',end:'11:00'},status:'needs_reconcile',steps:[{id:'step',key:'op',tool:'bridge_life_qq',effect:'send',target:'private:12345',status:'started',idempotent:false,at}],shares:[{target:'private:12345',at:at+300,deliveryId:'delivery'}]}]});
 const op=()=>[{id:'op',tool:'bridge_life_qq',status:'started',target:'private:12345',...meta}];
 const delivered=()=>[{id:'delivery',chat:'private:12345',status:'sent',messageId:'123',verification:{state:'observed'},...meta}];
 for(const changed of [row=>{row.verification.state='pending';},row=>{row.accountId='other';},row=>{delete row.messageId;}]){
  const state=make(),operations=op(),outbox=delivered();changed(outbox[0]);
  assert.equal(reconcileDeliveredLifeShares(state,operations,outbox,at+500),0);
  assert.equal(state.jobs[0].status,'needs_reconcile');
  assert.equal(operations[0].status,'started');
 }
 const state=make(),operations=op();
 assert.equal(reconcileDeliveredLifeShares(state,operations,delivered(),at+500),1);
 assert.equal(state.jobs[0].steps[0].status,'confirmed');
 assert.equal(state.jobs[0].status,'paused');
 assert.equal(state.jobs[0].resumeOnIdle,true);
 assert.equal(operations[0].status,'confirmed');
 assert.equal(reconcileDeliveredLifeShares(state,operations,delivered(),at+500),0);
 const ambiguous=make();ambiguous.jobs[0].shares.push({...ambiguous.jobs[0].shares[0],at:at+400});
 assert.equal(reconcileDeliveredLifeShares(ambiguous,op(),delivered(),at+500),0);
});

test('an exact verified host receipt recovers one unfinished step without trusting a queued send',()=>{
 const at=Date.parse('2026-11-17T10:10:00+08:00'),meta={accountId:'a',personaId:'p'};
 const make=(effect='local')=>({jobs:[{id:'job',meta,scene:{date:'2026-11-17',start:'10:00',end:'11:00'},status:'needs_reconcile',steps:[{id:'step',key:'op',tool:effect==='send'?'bridge_life_qq':'bridge_drawing',effect,target:effect==='send'?'private:123':'file.png',status:'unknown',idempotent:false,evidence:{operationId:'op'}}]}]});
 const local={id:'op',...meta,tool:'bridge_drawing',effect:'local',target:'file.png',status:'confirmed',verified:true};
 for(const change of [r=>r.verified=false,r=>r.personaId='wrong',r=>r.target='other']){
  const state=make(),operation={...local};change(operation);
  assert.equal(reconcileVerifiedLifeOperations(state,[operation],[],at),0);
  assert.equal(state.jobs[0].status,'needs_reconcile');
 }
 const state=make();assert.equal(reconcileVerifiedLifeOperations(state,[local],[],at),1);
 assert.equal(state.jobs[0].status,'paused');assert.equal(state.jobs[0].resumeOnIdle,true);
 assert.equal(state.jobs[0].steps[0].status,'confirmed');
 assert.equal(reconcileVerifiedLifeOperations(state,[local],[],at),0);
 const sendState=make('send'),send={...local,tool:'bridge_life_qq',effect:'send',target:'private:123',status:'unknown',verified:false,deliveryIds:['d']};
 const delivered={id:'d',...meta,chat:'private:123',status:'sent',messageId:'123',verification:{state:'observed'}};
 assert.equal(reconcileVerifiedLifeOperations(sendState,[send],[{...delivered,verification:{state:'pending'}}],at),0);
 assert.equal(reconcileVerifiedLifeOperations(sendState,[send],[delivered],at),1);
 assert.equal(sendState.jobs[0].steps[0].evidence.deliveryStates.d.messageId,'123');
 const old=make();assert.equal(reconcileVerifiedLifeOperations(old,[local],[],at+2*3600000),1);
 assert.equal(old.jobs[0].resumeOnIdle,false);
});

test('a late verified receipt is recovered by the next idle check without model polling',async()=>{
 const at=Date.parse('2026-11-17T10:10:00+08:00'),meta={accountId:'a',personaId:'p'},scene={date:'2026-11-17',start:'10:00',end:'11:00',activity:'画一张图',taskKind:'create'};
 let calls=0,operation=[];const engine=createLifeExecution({storage:{read:()=>({jobs:[]}),write:()=>{}},config:()=>({execute:true}),roles:()=>[{meta}],allowed:()=>true,sceneFor:()=>scene,now:()=>at,operationJournal:()=>operation,dispatch:async()=>{calls++;return 'session';}});
 await engine.tick();const id=engine.snapshot(meta).jobs[0].id;
 const step=engine.beginStep(id,meta,{key:'op',tool:'bridge_drawing',effect:'local',target:'file.png',details:{tool:'bridge_drawing'}}).step;
 engine.settleStep(id,meta,step.id,{status:'unknown',evidence:{operationId:'op'}});
 engine.ended(id,meta,'completed');await engine.tick();assert.equal(calls,1);
 operation=[{id:'op',...meta,tool:'bridge_drawing',effect:'local',target:'file.png',status:'confirmed',verified:true}];
 await engine.tick();assert.equal(calls,2);
 assert.equal(engine.snapshot(meta).jobs[0].steps[0].status,'confirmed');
 await engine.close();
});
