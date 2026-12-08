import test from 'node:test';
import assert from 'node:assert/strict';
import {explainFailure,failureFacts} from '../failure-expression.js';

test('failure explanation uses a draft and one text-only factual review and preserves unknown status',async()=>{
 const facts=failureFacts({stage:'unknown',kind:'image',error:'timeout https://host/?token=secret Bearer abc-secret C:\\private\\image.png',request:'画只趴在纸箱里的猫'});
 assert.doesNotMatch(JSON.stringify(facts),/abc-secret|host|private|secret/);
 let calls=0;
 const result=await explainFailure({facts,complete:async(rule,input)=>{calls++;if(calls===1)assert.match(rule,/不能调用工具/);else assert.match(rule,/事实校对/);assert.equal(JSON.parse(input).stage,'unknown');return JSON.stringify({stage:'unknown',text:'猫还没画出来给我看，我先等等。'});}});
 assert.equal(calls,2);assert.equal(result.source,'model');assert.match(result.text,/先等等/);
});

test('a classified cause is stated instead of hedged, while unconfirmed parts may stay uncertain',async()=>{
 const facts=failureFacts({kind:'image',error:Object.assign(Error('工作流「K2」的固定提示词与本次画面要求冲突：1girl。尚未提交生图'),{code:'IMAGE_FIXED_PROMPT_CONFLICT'})});
 assert.equal(facts.issue.category,'prompt-conflict');
 const hedged=await explainFailure({facts,complete:async()=>JSON.stringify({stage:facts.stage,text:'卡在哪一步我还不太确定，应该是流程那头的问题。'})});
 assert.equal(hedged.source,'fallback');assert.match(hedged.text,/固定词|提示词/);assert.doesNotMatch(hedged.text,/不确定/);
 const honest=await explainFailure({facts,complete:async()=>JSON.stringify({stage:facts.stage,text:'固定词和你要的画面对不上，图还没提交；改掉它能不能出我也说不准。'})});
 assert.equal(honest.source,'model');assert.match(honest.text,/说不准/);
});

test('model outage falls back once without claiming a failed unknown task or retrying',async()=>{
 let calls=0;const result=await explainFailure({facts:failureFacts({stage:'unknown',kind:'voice',error:'401'}),complete:async()=>{calls++;throw Error('unavailable');}});
 assert.equal(calls,1);assert.equal(result.source,'fallback');assert.match(result.text,/最终结果有没有出来/);assert.doesNotMatch(result.text,/验证没通过/);
});

test('timeout and changed conversation prevent late explanations from escaping',async()=>{
 let calls=0,finish;const waiting=explainFailure({facts:failureFacts({error:'service failed'}),timeoutMs:10,complete:()=>{calls++;return new Promise(r=>finish=r);}});
 assert.equal((await waiting).source,'fallback');finish('晚到的结果');assert.equal(calls,1);
 let current=true;
 const cancelled=await explainFailure({facts:failureFacts({}),current:()=>current,complete:async()=>{current=false;return '旧账号的结果';}});
 assert.equal(cancelled.source,'cancelled');assert.equal(cancelled.text,'');
});
