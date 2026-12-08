import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {COMMITMENT_REQUEST,createCommitments,deliveryCommitmentId} from '../commitments.js';
import {commitmentToolReceipt,createAgentCapabilities} from '../agent-capabilities.js';
import {executeLocalAutonomy} from '../local-autonomy.js';
import {createLocalInitiative} from '../local-initiative.js';
import {createLocalModelServer} from '../local-model-server.mjs';
import {runWithHostTools} from '../local-tool-broker.js';
import {listenLocalServer} from './local-server-listen.js';

const plan=(trigger={kind:'now'})=>({action:'plan',goal:'把答应的资料发出去',doneWhen:'目标会话能读回完整资料',next:'整理资料并核对发送',trigger});
const privateContext=(personaId='p',accountId='a')=>({key:'private:123',accountId,personaId,chat:{kind:'private',isOwner:true,userId:'123'},meta:{kind:'user',speakerId:'123',userWords:'请稍后把资料发出去'}});
const groupContext=(speakerId='123')=>({key:'group:456',accountId:'a',personaId:'p',chat:{kind:'group',isOwner:false},meta:{kind:'user',speakerId,userWords:'请稍后把资料发出去'}});
function harness(initial={version:1,jobs:[],sleep:{}},execute=async()=>true){
 let state=structuredClone(initial),clock=1000;const calls=[];
 const ledger=createCommitments({read:()=>structuredClone(state),write:value=>{state=structuredClone(value);},now:()=>clock,dispatch:async job=>{calls.push(job);return execute(job);},isOwner:c=>c.chat?.kind==='group'?c.meta?.speakerId==='123':c.chat?.isOwner===true});
 return {ledger,calls,state:()=>structuredClone(state),advance:ms=>{clock+=ms;}};
}

test('a promise acknowledgement cannot masquerade as the promised QQ operation',()=>{
 assert.equal(deliveryCommitmentId({key:'private:123'}),'');
 assert.equal(deliveryCommitmentId({key:'private:123',commitmentId:'job-1'}),'job-1');
});

test('ordinary dialogue carries only relevant open commitments from a visible source',()=>{
 const h=harness(),owner=privateContext(),group=groupContext();
 assert.equal(h.ledger.hint(owner,{words:'我选红茶，你呢？'}),'');
 const content=plan({kind:'message',phrases:['雨停了']});
 h.ledger.command(content,owner);
 assert.equal(h.ledger.hint(owner,{words:'哈哈哈'}),'');
 assert.match(h.ledger.hint(owner,{words:'约定的进度呢？'}),/把答应的资料发出去/);
 assert.equal(h.ledger.hint(group,{words:'约定的进度呢？'}),'');
 h.ledger.event(owner,{kind:'message',id:'rain',text:'雨停了',trusted:true,at:1001});
 assert.match(h.ledger.hint(owner,{words:'雨停了',messageId:'rain'}),/把答应的资料发出去/);
 assert.equal(h.ledger.hint(owner,{words:'雨停了',messageId:'another'}),'');
});

test('owner promise in a group is persisted for the same owner private chat, without leaking to other actors or personae',async()=>{
 const h=harness(),group=groupContext(),owner=privateContext();
 const saved=h.ledger.command(plan({kind:'message',phrases:['资料准备好了']}),group).job;
 assert.equal(saved.key,'private:123');
 assert.equal(saved.sourceKey,'group:456');
 assert.equal(h.ledger.list(owner)[0].id,saved.id);
 assert.equal(h.ledger.list(groupContext('999')).length,0);
 assert.equal(h.ledger.list(privateContext('other-persona')).length,0);
 assert.equal(h.ledger.list(privateContext('p','other-account')).length,0);
 assert.throws(()=>h.ledger.command(plan(),groupContext('999')),/只有|号主|当前/);
 assert.equal(h.ledger.command(plan({kind:'message',phrases:['资料准备好了']}),group).reused,true);
 h.ledger.event(owner,{kind:'message',id:'incoming-1',text:'资料准备好了',trusted:true,at:1001});
 await h.ledger.tick();
 assert.equal(h.calls.length,1);
 assert.equal(h.calls[0].id,saved.id);
 assert.equal(h.state().jobs[0].status,'running');
});

test('queued QQ operation cannot become a checkpoint or completion until the same delivery is verified',async()=>{
 const h=harness(),c=privateContext(),job=h.ledger.command(plan(),c).job;
 await h.ledger.tick();
 h.ledger.receipt(job.id,c,{id:'call-1',tool:'bridge_life_qq',ok:true,reference:'delivery-1',status:'queued'});
 assert.throws(()=>h.ledger.command({action:'checkpoint',id:job.id,summary:'已经发了',next:'继续'},c),/尚无新的已确认结果/);
 assert.throws(()=>h.ledger.command({action:'complete',id:job.id,summary:'完成'},c),/没有已确认的实际结果/);
 h.ledger.ended(job.id,c);
 assert.equal(h.state().jobs[0].status,'needs_reconcile');
 h.ledger.receipt(job.id,c,{id:'call-1',tool:'bridge_life_qq',ok:true,reference:'delivery-1',status:'sent',verified:true});
 assert.equal(h.state().jobs[0].status,'ready');
 h.ledger.command({action:'checkpoint',id:job.id,summary:'目标会话已读回资料',next:'核对是否完整'},c);
 // The final verified receipt may support both the last checkpoint and closeout.
 h.ledger.command({action:'complete',id:job.id,summary:'资料完整送达且读回'},c);
 assert.equal(h.state().jobs[0].status,'completed');
});

test('an unknown operation is never replayed; matching verified result unblocks the next step',async()=>{
 const h=harness(),c=privateContext(),job=h.ledger.command(plan(),c).job;
 await h.ledger.tick();
 h.ledger.receipt(job.id,c,{id:'call-1',tool:'bridge_life_qq',ok:false,unknown:true,reference:'delivery-1',status:'unknown'});
 h.ledger.ended(job.id,c);
 h.advance(60000);await h.ledger.tick();
 assert.equal(h.calls.length,1);
 h.ledger.receipt(job.id,c,{id:'verify-1',tool:'qq.message.verify',ok:true,verified:true,reference:'delivery-1',status:'sent'});
 assert.equal(h.state().jobs[0].status,'ready');
 h.advance(15000);await h.ledger.tick();
 assert.equal(h.calls.length,2);
});

test('a known failed send releases reconciliation for a different next action, without claiming success',async()=>{
 const h=harness(),c=privateContext(),job=h.ledger.command(plan(),c).job;
 await h.ledger.tick();
 h.ledger.receipt(job.id,c,{id:'send-1',tool:'bridge_life_qq',ok:true,reference:'delivery-1',status:'queued'});
 h.ledger.ended(job.id,c);
 assert.equal(h.state().jobs[0].status,'needs_reconcile');
 h.ledger.receipt(job.id,c,{id:'send-1',tool:'bridge_life_qq',ok:false,reference:'delivery-1',status:'failed'});
 assert.equal(h.state().jobs[0].status,'ready');
 assert.throws(()=>h.ledger.command({action:'complete',id:job.id,summary:'完成'},c),/没有已确认的实际结果/);
});

test('an earlier successful read cannot close a task after its latest QQ send failed',async()=>{
 const h=harness(),c=privateContext(),job=h.ledger.command(plan(),c).job;
 await h.ledger.tick();
 h.ledger.receipt(job.id,c,{id:'read-1',tool:'bridge_qq_read',ok:true,status:'read',verified:true});
 h.ledger.receipt(job.id,c,{id:'send-1',tool:'bridge_life_qq',ok:true,reference:'delivery-1',status:'queued'});
 h.ledger.ended(job.id,c);assert.equal(h.state().jobs[0].status,'needs_reconcile');
 h.ledger.receipt(job.id,c,{id:'send-1',tool:'bridge_life_qq',ok:false,reference:'delivery-1',status:'failed'});
 assert.throws(()=>h.ledger.command({action:'complete',id:job.id,summary:'已经送达'},c),/最后一次实际操作尚未成功确认/);
});

test('a separately verified non-submission clears the old unknown receipt but does not count as completion',async()=>{
 const h=harness(),c=privateContext(),job=h.ledger.command(plan(),c).job;
 await h.ledger.tick();
 h.ledger.receipt(job.id,c,{id:'send-1',tool:'bridge_life_qq',ok:false,unknown:true,reference:'delivery-1',status:'unknown'});
 h.ledger.ended(job.id,c);
 h.ledger.receipt(job.id,c,{id:'verify-1',tool:'qq.message.verify',ok:false,verified:true,reference:'delivery-1',status:'failed'});
 assert.equal(h.state().jobs[0].status,'ready');
 assert.throws(()=>h.ledger.command({action:'complete',id:job.id,summary:'完成'},c),/没有已确认的实际结果/);
});

test('interrupted active work retries with bounded backoff; repeated no-progress turns stop',async()=>{
 const h=harness(),c=privateContext(),job=h.ledger.command(plan(),c).job;
 for(let attempt=0;attempt<3;attempt++){
  await h.ledger.tick();
  assert.equal(h.calls.length,attempt+1);
  h.ledger.ended(job.id,c,{error:true});
  if(attempt<2){assert.equal(h.state().jobs[0].status,'ready');h.advance(120000);}
 }
 assert.equal(h.state().jobs[0].status,'blocked');
 h.advance(120000);await h.ledger.tick();
 assert.equal(h.calls.length,3);
});

test('self-chosen proactive promise survives restart and wake event; ordinary quoted text cannot create one',async()=>{
 const h=harness(),c=privateContext();
 c.meta={kind:'proactive',speakerId:'123',userWords:''};
 const job=h.ledger.command(plan({kind:'wake'}),c).job;
 assert.match(job.source,/自主决定/);
 const fake={...c,meta:{kind:'user',speakerId:'123',userWords:''}};
 assert.throws(()=>h.ledger.command(plan({kind:'time',at:'2026-11-18T09:00:00+08:00'}),fake),/当前请求/);
 h.ledger.sleep(c,true);
 const restored=harness(h.state()),r=restored.ledger;
 r.sleep(c,false);
 assert.equal(restored.state().jobs[0].status,'ready');
 await r.tick();
 assert.equal(restored.calls.length,1);
 assert.equal(restored.calls[0].id,job.id);
});

test('a verified group proactive turn may make an owner-private promise; ordinary group actors cannot',()=>{
 const h=harness(),group=groupContext('bot');
 group.meta={kind:'proactive',speakerId:'bot',userWords:'',ownerId:'123'};
 assert.throws(()=>h.ledger.command(plan(),group),/号主|当前/);
 group.meta.ownerAuthorized=true;
 const job=h.ledger.command(plan({kind:'time',at:'2026-11-18T09:00:00+08:00'}),group).job;
 assert.equal(job.ownerId,'123');
 assert.equal(job.key,'private:123');
 assert.equal(job.sourceKey,'group:456');
 assert.equal(h.ledger.list(privateContext()).length,1);
 const outsider=groupContext('999');outsider.meta.ownerId='123';outsider.meta.ownerAuthorized=true;
 assert.throws(()=>h.ledger.command(plan(),outsider),/当前请求|号主/);
});

test('legacy sleep scope migrates to owner scope so wake commitments still fire after update',()=>{
 const old={'["a","p","private:123"]':true};
 const h=harness({version:1,jobs:[],sleep:old}),c=privateContext();
 assert.equal(h.state().sleep['["a","p","123"]'],true);
 h.ledger.sleep(c,false);
 assert.equal(h.state().sleep['["a","p","123"]'],false);
});

test('fallback registers and lists promises, then task resume dispatches the saved next step',async()=>{
 const h=harness(),context=privateContext(),definitions=new Map(),lifeCalls=[];
 const lifeExecution={snapshot:()=>({jobs:[{id:'life-job'}]}),rest:()=>({ok:true,resting:true}),resume:(id,meta,options)=>{lifeCalls.push({id,meta,options});return {ok:true,id};}};
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8'),start=source.indexOf('      taskControl:(args,context)=>'),end=source.indexOf('      describe:',start);
 const taskControl=new Function('commitmentLedger','lifeExecution','meta','return ({'+source.slice(start,end)+'}).taskControl;')(h.ledger,lifeExecution,c=>({accountId:c.accountId,personaId:c.personaId}));
 const services={commitment:(args,c)=>h.ledger.command(args,c),taskControl};
 const agency=createAgentCapabilities({ctx:{get:()=>({register:d=>definitions.set(d.name,d)})},getConfig:()=>({}),getContext:()=>context,authorize:c=>c.chat?.isOwner===true,browser:{close(){}},services});
 try{
  agency.start();
  const router=c=>agency.localTools({...c,capabilities:{tools:false}}).bridge_tools;
  const first=router(context),call=(tool,name,args)=>tool.execute({action:'call',name,arguments:args});
  const listed=await first.execute({action:'list'});assert.ok(listed.tools.some(t=>t.name==='bridge_commitment'));assert.ok(listed.tools.some(t=>t.name==='bridge_task'));
  assert.equal((await first.execute({action:'schema',name:'bridge_commitment'})).parameters.properties.action.enum.includes('resume'),true);
  const job=(await call(first,'bridge_commitment',plan())).job;
  await h.ledger.tick();assert.equal(h.calls.length,1);
  h.ledger.command({action:'block',id:job.id,reason:'需要资料'},context);
  const next=router(privateContext()),snapshot=await call(next,'bridge_task',{action:'list'});
  assert.equal(snapshot.jobs[0].id,'life-job');assert.equal(snapshot.commitments[0].id,job.id);
  assert.equal((await call(next,'bridge_commitment',{action:'list'})).jobs[0].status,'blocked');
  const resumed=await call(next,'bridge_task',{action:'resume',taskId:job.id});
  assert.equal(resumed.job.status,'ready');assert.equal(lifeCalls.length,0);
  await h.ledger.tick();assert.equal(h.calls.length,2);assert.equal(h.calls[1].next,job.next);
  await call(next,'bridge_task',{action:'resume',taskId:job.id});await h.ledger.tick();assert.equal(h.calls.length,2);
  h.ledger.receipt(job.id,context,{tool:'bridge_life_qq',reference:'delivery',unknown:true,status:'unknown'});
  await assert.rejects(call(next,'bridge_task',{action:'resume',taskId:job.id,observed:true}),/仍有结果未知/);
  assert.equal(lifeCalls.length,0);
  for(const c of [privateContext('other'),privateContext('p','other'),{...privateContext(),key:'private:999'}]){
   assert.equal((await call(router(c),'bridge_commitment',{action:'list'})).jobs.length,0);
   assert.throws(()=>h.ledger.command({action:'resume',id:job.id},c),/没有找到/);
  }
  assert.throws(()=>agency.localTools({...privateContext(),chat:{isOwner:false}}),/权限|任务/);
  assert.equal((await call(next,'bridge_task',{action:'resume',taskId:'life-job',observed:true})).id,'life-job');
  assert.deepEqual(lifeCalls,[{id:'life-job',meta:{accountId:'a',personaId:'p'},options:{observed:true}}]);
  assert.equal((await call(next,'bridge_task',{action:'rest'})).resting,true);
  const terminal=definitions.get('bridge_commitment');
  assert.equal((await terminal.execute({action:'list'},{name:'bridge_commitment'})).jobs[0].status,'needs_reconcile');
 }finally{agency.close();}
});

test('manual resume cannot advance an untriggered promise',async()=>{
 const h=harness(),c=privateContext(),job=h.ledger.command(plan({kind:'message',phrases:['资料到了']}),c).job;
 assert.throws(()=>h.ledger.command({action:'resume',id:job.id},c),/触发条件尚未满足/);
 await h.ledger.tick();assert.equal(h.calls.length,0);
});

test('failed persistence rejects plans and resume without changing runnable jobs',async()=>{
  let writable=true;const calls=[],c=privateContext();
  const ledger=createCommitments({write:()=>writable,dispatch:async job=>{calls.push(job);return true;}});
  writable=false;
  assert.throws(()=>ledger.command(plan(),c),/保存失败/);
  assert.deepEqual(ledger.list(c),[]);assert.equal(c.meta.commitmentId,undefined);
  writable=true;
  const job=ledger.command(plan(),c).job;
  ledger.command({action:'block',id:job.id},c);
  writable=false;
  assert.throws(()=>ledger.command({action:'resume',id:job.id},c),/保存失败/);
  assert.equal(ledger.list(c)[0].status,'blocked');
  await ledger.tick();assert.equal(calls.length,0);
});

test('a new deferred promise cannot capture another job and inline unverified sends cannot be replayed',async()=>{
  const h=harness(),c=privateContext(),inline=h.ledger.command(plan(),c).job;
  h.ledger.command(plan({kind:'wake'}),c);
  assert.equal(c.meta.commitmentId,inline.id);
  const fresh=privateContext();h.ledger.command(plan({kind:'wake'}),fresh);
  assert.equal(fresh.meta.commitmentId,undefined);
  h.ledger.receipt(inline.id,c,{tool:'bridge_life_qq',reference:'delivery-1',status:'queued',ok:true});
  await h.ledger.tick();assert.equal(h.calls.length,0);
  assert.equal(h.ledger.list(c)[0].status,'needs_reconcile');
});

test('a text-only proactive decision saves before sending and dispatches its promised work later',async()=>{
  const h=harness(),owner={...privateContext(),meta:{kind:'proactive'}},observed=[];
  const c={...owner,id:'scope',signature:'current',allowed:true,commitmentsEnabled:true,day:'2026-12-06',lastIncoming:1};
  const promise=plan({kind:'time',at:'2026-12-06T12:00:00+08:00'});
  const decision={speak:true,text:'我中午帮你把照片的资料整理好。',commitment:promise};
  const options={context:()=>c,now:()=>10000000,probe:async()=>({status:'ready',features:{text:{supported:true},json:{supported:true},tools:{supported:false}}}),infer:async({messages})=>{
    assert.match(messages[0].content,/commitment/);return JSON.stringify(decision);
  },registerCommitment:({plan:saved})=>h.ledger.command({...saved,action:'plan'},owner),deliver:async()=>{
    observed.push(h.ledger.list(owner)[0].id);return 'outbox-1';
  }};
  assert.equal((await createLocalInitiative(options).tick()).status,'queued');
  assert.deepEqual(observed,[h.state().jobs[0].id]);assert.match(h.state().jobs[0].source,/自主决定/);
  await h.ledger.tick();assert.equal(h.calls.length,0);
  h.advance(Date.parse(promise.trigger.at));await h.ledger.tick();
  assert.deepEqual(h.calls.map(j=>[j.id,j.next]),[[observed[0],promise.next]]);
  assert.equal((await createLocalInitiative({...options,registerCommitment:()=>({ok:false})}).tick()).status,'failed');
  assert.equal(observed.length,1);
});

test('text-only gateway can plan, list, resume and verify the work via the reverse tool broker',async t=>{
  let continueJob,reads=0,textCalls=0;
  const h=harness(undefined,job=>continueJob(job)),dirname=mkdtempSync(join(tmpdir(),'commitment-gateway-')),file=join(dirname,'config.json');
  writeFileSync(file,JSON.stringify({backend:'openai',modelId:'isolated-test-model',dialoguePriority:'speed',fastDialogue:true,voiceEnabled:false}));
  const services={
    commitment:(args,c)=>h.ledger.command(args,c),
    read:async args=>{reads++;assert.equal(args.url,'https://example.org/notes');return {ok:true,text:'Verified fixture notes',verified:true};},
    afterTool:({toolName},context,outcome)=>{const receipt=commitmentToolReceipt(toolName,outcome);if(receipt&&context.meta.commitmentId)h.ledger.receipt(context.meta.commitmentId,context,receipt);},
  };
  const agency=createAgentCapabilities({ctx:{get:()=>({register(){}})},getConfig:()=>({}),authorize:c=>c.chat?.isOwner===true,browser:{close(){}},services});
  const actions=[],call=(name,args)=>({action:'bridge_tools',arguments:{action:'call',name,arguments:args}});
  const service=createLocalModelServer({configFile:file,env:{LOCAL_AI_WORK_DIR:dirname},logger:()=>{},runtime:{queue:async()=>({running:0,pending:0}),close(){}},model:async({messages,tools})=>{
    assert.equal(tools.length,0);assert.match(messages[0].content,/bridge_tools/);textCalls++;
    return {choices:[{message:{content:JSON.stringify(actions.shift()||{action:'final',text:'好，我看到了。'})}}]};
  }});
  try{
    agency.start();const baseUrl=await listenLocalServer(service);
    const toolsFor=(context,initiativeParent)=>({
      ...agency.localTools(context),
      bridge_model_complete:{repeatable:true,description:'本地文本模型',parameters:{type:'object',properties:{messages:{type:'array'},protocol:{type:'string'},outputTokens:{type:'integer'},purpose:{type:'string'}},required:['messages'],additionalProperties:false},execute:async({messages,protocol,outputTokens,purpose},{signal})=>{
        if(purpose==='media-plan')return {content:'{}'};
        const response=await fetch(baseUrl+'/v1/chat/completions',{method:'POST',body:JSON.stringify({messages:[{role:'system',content:protocol},...messages],max_tokens:outputTokens,initiativeParent}),signal});
        assert.equal(response.status,200);return response.json();
      }},
    });
    const run=async(words,args)=>{
      assert.match(words,COMMITMENT_REQUEST);
      const context={...privateContext(),capabilities:{tools:false},commitmentToolsOnly:true};
      actions.push(call('bridge_commitment',args));
      const result=await runWithHostTools({baseUrl,messages:[{role:'user',content:words}],turnContext:{toolsEnabled:true,features:{pending:1}},tools:toolsFor(context)});
      const receipt=result.body.receipts.find(r=>r.routedTool==='bridge_commitment');assert.equal(receipt?.ok,true,JSON.stringify(result.body.receipts));
    };
    continueJob=async job=>{
      const context={...privateContext(),meta:{kind:'proactive',commitmentId:job.id},capabilities:{tools:false}},id='resumed-job';
      actions.push(call('bridge_read',{url:'https://example.org/notes'}),call('bridge_commitment',{action:'complete',id:job.id,summary:'Verified fixture notes'}),{action:'final',text:'[skip]'});
      const result=await executeLocalAutonomy({context:{id,expectAction:true,cue:job.next,turnContext:{autonomyId:id}},assertCurrent:()=>{},guardTool:(_name,_args,execute)=>execute(),run:input=>runWithHostTools({...input,baseUrl,tools:toolsFor(context,id)})});
      return result.ok;
    };
    await run('今晚提醒我整理资料。',plan());
    const job=h.ledger.list(privateContext())[0];assert.equal(job.status,'ready');
    h.ledger.command({action:'block',id:job.id},privateContext());
    await run('我们的约定呢？',{action:'list'});
    await run('继续刚才的约定。',{action:'resume',id:job.id});
    // The gateway waits two minutes after foreground QQ work before admitting background turns.
    const now=Date.now;t.mock.method(Date,'now',()=>now()+120000);
    await h.ledger.tick();
    assert.deepEqual(h.calls.map(j=>j.id),[job.id]);assert.equal(reads,1);assert.ok(textCalls>=9);
    const finished=h.ledger.list(privateContext())[0];
    assert.equal(finished.status,'completed');assert.equal(finished.receipts[0].tool,'bridge_read');assert.equal(finished.receipts[0].verified,true);
  }finally{agency.close();service.server.closeAllConnections();await service.close();rmSync(dirname,{recursive:true,force:true});}
});
