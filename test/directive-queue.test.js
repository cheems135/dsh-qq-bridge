import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceDirective,dispatchDirective,offerDirective,recoverDirectiveRuns} from '../long-directives.js';

const context={accountId:'account',personaId:'persona',key:'private:owner'};
const head=(rule,scope=context)=>rule.runs[JSON.stringify([scope.accountId,scope.personaId,scope.key])];
const offer=(rule,id,time=100,scope=context)=>offerDirective(rule,{...scope,sourceAt:time},'event:'+id,time);

test('different events wait in arrival order for separate approvals, including an older message received after reconnect',()=>{
  const rule={updatedAt:1,requiresConfirm:true};
  const first=offer(rule,'m1',300);
  assert.equal(offer(rule,'m2',200).status,'queued');
  assert.strictEqual(offer(rule,'m2',200),first);
  assert.equal(offer(rule,'m3',400).status,'queued');
  assert.equal(advanceDirective(rule,context),first);
  first.status='dismissed';
  const copy=structuredClone(rule),second=advanceDirective(copy,context);
  assert.equal(second.stamp,'event:m2');
  assert.equal(second.status,'approval');
  assert.deepEqual(second.pendingEvents.map(e=>e.stamp),['event:m3']);
  second.status='submitted';
  assert.equal(offer(copy,'m4',500).status,'queued');
  assert.equal(head(copy).stamp,'event:m3');
  assert.deepEqual(head(copy).pendingEvents.map(e=>e.stamp),['event:m4']);
  assert.strictEqual(offer(copy,'m1',300),head(copy));
});

test('a crash during submission preserves uncertainty without replaying it or blocking future occurrences',async()=>{
  const rule={updatedAt:1};
  let saved;
  const run=offer(rule,'one');
  const calls=[];
  let release;
  const dispatch=()=>{calls.push('one');return new Promise(done=>{release=done;});};
  const save=()=>{saved=structuredClone(rule);return true;};
  const started=dispatchDirective(run,{current:()=>true,save,dispatch});
  offer(rule,'two');
  save();
  const afterRestart=saved;
  assert.equal(head(afterRestart).status,'submitting');
  assert.equal(recoverDirectiveRuns([afterRestart]),1);
  assert.equal(recoverDirectiveRuns([afterRestart]),0);
  assert.equal(head(afterRestart).status,'unknown');
  assert.equal(await dispatchDirective(head(afterRestart),{current:()=>true,save,dispatch}),false);
  const next=advanceDirective(afterRestart,context);
  assert.equal(next.stamp,'event:two');
  assert.equal(next.status,'ready');
  assert.deepEqual(calls,['one']);
  release(true);await started;
  const daily={updatedAt:1};
  const old=offerDirective(daily,context,'daily:day1',100);
  old.status='submitting';recoverDirectiveRuns([daily]);
  assert.equal(offerDirective(daily,context,'daily:day1',200).status,'unknown');
  assert.equal(offerDirective(daily,context,'daily:day2',300).status,'ready');
});

test('overflow is counted once per unique event and leaves other chats and revisions independent',()=>{
  const rule={updatedAt:1,requiresConfirm:true};
  const first=offer(rule,'first');
  for(let i=0;i<80;i++)assert.equal(offer(rule,'pending'+i).status,'queued');
  assert.equal(offer(rule,'overflow').status,'overflow');
  assert.strictEqual(offer(rule,'overflow'),first);
  assert.equal(first.overflowCount,1);
  assert.equal(first.pendingEvents.length,80);
  assert.equal(offer(rule,'overflow',100,{...context,key:'group:elsewhere'}).status,'approval');
  first.status='dismissed';
  assert.equal(offer(rule,'fits-after-approval').status,'queued');
  assert.equal(head(rule).overflowCount,1);
  assert.equal(head(rule).pendingEvents.length,80);
  rule.updatedAt++;
  const fresh=offer(rule,'overflow',200);
  assert.equal(fresh.status,'approval');assert.equal(fresh.overflowCount,0);
});
