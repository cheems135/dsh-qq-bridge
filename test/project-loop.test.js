import test from 'node:test';
import assert from 'node:assert/strict';
import {interactionSnapshot,continuityState} from '../interaction-continuity.js';
import {prepareProjectFocus,projectLoopState,planProjectAttempt,syncProjectAttempts,applyProjectReviews,projectLoopContext,normalizeProjectLink} from '../project-loop.js';

const DAY=86400000,NOW=Date.parse('2026-11-30T10:00:00+08:00'),key='private:12345';
const clone=value=>JSON.parse(JSON.stringify(value));
function snapshot(now=NOW,change={}){return interactionSnapshot({scope:{accountId:'a',personaId:'p',key,epoch:'e1',...change},messages:[{accountId:'a',personaId:'p',chat:key,dir:'in',messageId:'1',time:NOW-1000,text:'想研究画面留白'}],now});}
function focusFixture(horizon='project'){
 const snap=snapshot(),prepared=prepareProjectFocus(undefined,{topic:'研究画面留白',why:'想比较视觉重心',sourceIds:['in:1'],horizon},snap,{goal:'画两种构图'});
 assert.equal(prepared.ok,true);return {snap,prepared,thought:prepared.thought,scope:snap.scope};
}
function attemptFixture(){const f=focusFixture(),plan=planProjectAttempt(undefined,f.thought,{scope:f.scope,goal:'画两种构图',now:NOW});assert.equal(plan.ok,true);return {...f,plan};}
function ledger(f,{id='job-1',status='completed',at=NOW+10,updatedAt=NOW+100,actuallyCompleted=true,evidence,steps=[],...extra}={}){
 return {id,at,updatedAt,status,actuallyCompleted,scene:{activity:'研究构图',goal:f.plan.attempt.goal,projectLink:f.plan.link},evidence:evidence??[{ok:true,substantive:true,at:updatedAt,tool:'draw',coverage:'已保存两种构图'}],steps,...extra};
}
function completedFixture(){const f=attemptFixture(),job=ledger(f),synced=syncProjectAttempts(f.plan.state,[job],{scope:f.scope,now:NOW+200});return {...f,job,synced,attempt:synced.state.attempts[0]};}
function reviewOf(attempt,extra={}){return {thoughtId:attempt.thoughtId,attemptId:attempt.id,resultId:attempt.result.id,change:'两版的重心确实不同',next:'接下来比较色块面积',...extra};}

test('new focus must cite actual offered facts and produces one associated thought',()=>{
 const f=focusFixture();assert.equal(f.thought.horizon,'project');assert.deepEqual(f.thought.sourceIds,['in:1']);assert.equal(f.thought.next,'画两种构图');
 for(const sourceIds of [['made-up'],['in:1','forged']])assert.equal(prepareProjectFocus(undefined,{topic:'假念头',why:'没有依据',sourceIds},f.snap,{goal:'行动'}).ok,false);
});

test('missing malformed and forged existing focus IDs do not create a thought',()=>{
 const f=focusFixture();
 for(const value of [undefined,null,[],{},'text',{thoughtId:'thought:forged'}])assert.equal(prepareProjectFocus(f.prepared.state,value,f.snap,{goal:'新行动'}).ok,false);
});

test('an existing resting thought can become active without inventing a second identity',()=>{
 const f=focusFixture(),resting=clone(f.prepared.state);resting.thoughts[0].status='resting';
 const next=prepareProjectFocus(resting,{thoughtId:f.thought.id},f.snap,{goal:'重新看看'});assert.equal(next.ok,true);assert.equal(next.thought.id,f.thought.id);assert.equal(next.thought.status,'active');assert.equal(next.state.thoughts.length,1);
});

test('dropped and resolved thoughts are not silently reactivated by an existing focus ID',()=>{
 const f=focusFixture();for(const status of ['dropped','resolved']){const prior=clone(f.prepared.state);prior.thoughts[0].status=status;assert.equal(prepareProjectFocus(prior,{thoughtId:f.thought.id},f.snap,{goal:'又做一次'}).ok,false);}
});

test('focus cannot cross account persona conversation epoch or clear boundaries',()=>{
 const f=focusFixture();
 for(const change of [{accountId:'b'},{personaId:'q'},{key:'private:54321'},{epoch:'e2'}])assert.equal(prepareProjectFocus(f.prepared.state,{thoughtId:f.thought.id},snapshot(NOW,change),{goal:'继续'}).ok,false);
 const cleared=interactionSnapshot({scope:{accountId:'a',personaId:'p',key,epoch:'e1'},messages:[],floor:NOW,now:NOW+1});
 assert.equal(prepareProjectFocus(f.prepared.state,{thoughtId:f.thought.id},cleared,{goal:'继续'}).ok,false);
});

test('a project-horizon focus survives weeks and a serialized restart while recent curiosity expires',()=>{
 const long=focusFixture('project'),recent=focusFixture('recent'),later=snapshot(NOW+20*DAY);
 assert.equal(continuityState(clone(long.prepared.state),later).thoughts.length,1);
 assert.equal(prepareProjectFocus(clone(long.prepared.state),{thoughtId:long.thought.id},later,{goal:'下一版'}).ok,true);
 assert.equal(continuityState(clone(recent.prepared.state),later).thoughts.length,0);
});

test('attempt admission has explicit thought association and is not completion',()=>{
 const f=attemptFixture();assert.deepEqual(f.plan.link,{scope:f.scope,thoughtId:f.thought.id,attemptId:f.plan.attempt.id});
 assert.equal(f.plan.attempt.status,'admitted');assert.equal(f.plan.attempt.result,null);assert.equal(f.plan.attempt.jobId,'');
});

test('attempt admission rejects empty scope and invalid goals',()=>{
 const f=focusFixture();for(const scope of ['',null,undefined])assert.equal(planProjectAttempt(undefined,f.thought,{scope,goal:'画构图',now:NOW}).ok,false);
 assert.equal(planProjectAttempt(undefined,f.thought,{scope:f.scope,goal:'',now:NOW}).ok,false);
});

for(const status of ['admitted','planned','queued','running','participating','waiting_user','needs_reconcile','paused','interrupted','incomplete','awaiting-evidence'])test('a '+status+' attempt prevents duplicate work for the same thought',()=>{
 const f=attemptFixture(),prior=clone(f.plan.state);prior.attempts[0].status=status;
 const result=planProjectAttempt(prior,f.thought,{scope:f.scope,goal:'改一个标题继续做',now:NOW+100});assert.equal(result.ok,false);assert.equal(result.reason,'attempt-pending');assert.equal(result.attemptId,f.plan.attempt.id);assert.equal(result.state.attempts.length,1);
});

test('different thoughts with the same named goal do not share attempt or execution records',()=>{
 const f=attemptFixture(),other={...f.thought,id:'thought:other',topic:'另一个问题'};
 const second=planProjectAttempt(f.plan.state,other,{scope:f.scope,goal:f.plan.attempt.goal,now:NOW+1});assert.equal(second.ok,true);assert.notEqual(second.attempt.id,f.plan.attempt.id);
 const job2={...ledger(f,{id:'job-2',updatedAt:NOW+120}),scene:{activity:'同名活动',projectLink:second.link},evidence:[{ok:true,substantive:true,at:NOW+120,coverage:'第二个念头的结果'}]};
 const synced=syncProjectAttempts(second.state,[job2,ledger(f)],{scope:f.scope,now:NOW+200});
 assert.equal(synced.state.attempts.find(a=>a.id===f.plan.attempt.id).jobId,'job-1');assert.equal(synced.state.attempts.find(a=>a.id===second.attempt.id).jobId,'job-2');assert.match(synced.state.attempts.find(a=>a.id===second.attempt.id).result.coverage,/第二个念头/);
});

test('a newly observed result must be reviewed before another attempt starts',()=>{
 const f=completedFixture(),next=planProjectAttempt(f.synced.state,f.thought,{scope:f.scope,goal:'比较色块面积',now:NOW+300});assert.equal(next.ok,false);assert.equal(next.reason,'result-review-required');
 const reviewed=applyProjectReviews(f.synced.state,[reviewOf(f.attempt)],{scope:f.scope,thoughts:[f.thought],now:NOW+300});assert.equal(reviewed.accepted,1);
 assert.equal(planProjectAttempt(reviewed.state,f.thought,{scope:f.scope,goal:'比较色块面积',now:NOW+400}).ok,true);
});

test('reviewed completion never reruns the same normalized objective just by punctuation or spacing changes',()=>{
 const f=completedFixture(),reviewed=applyProjectReviews(f.synced.state,[reviewOf(f.attempt)],{scope:f.scope,thoughts:[f.thought],now:NOW+300});
 for(const goal of ['画两种构图','画 两种 构图！']){const next=planProjectAttempt(reviewed.state,f.thought,{scope:f.scope,goal,now:NOW+400});assert.equal(next.ok,false);assert.equal(next.reason,'objective-already-completed');}
});

test('unknown non-idempotent steps keep a claimed completion in reconciliation',()=>{
 for(const status of ['started','unknown']){const f=attemptFixture(),job=ledger(f,{steps:[{id:'send',idempotent:false,status}]});const next=syncProjectAttempts(f.plan.state,[job],{scope:f.scope,now:NOW+200});assert.equal(next.state.attempts[0].status,'needs_reconcile');assert.equal(next.state.attempts[0].result.complete,false);}
});

test('a bare completed status without verified substantive evidence is not completed',()=>{
 for(const change of [{evidence:[]},{actuallyCompleted:false},{evidence:[{ok:true,substantive:false,at:NOW+100,coverage:'打开首页'}]}]){
  const f=attemptFixture(),next=syncProjectAttempts(f.plan.state,[ledger(f,change)],{scope:f.scope,now:NOW+200});assert.equal(next.state.attempts[0].status,'awaiting-evidence');assert.notEqual(next.state.attempts[0].result?.complete,true);
 }
});

test('only evidence from this attempt at valid observed times contributes to results',()=>{
 const f=attemptFixture(),job=ledger(f,{evidence:[{ok:true,substantive:true,at:NOW-1,coverage:'old'},{ok:true,substantive:true,at:NOW+10000,coverage:'future'},{ok:false,substantive:true,at:NOW+20,coverage:'failed'},{ok:true,substantive:true,at:NOW+100,coverage:'valid'}]});
 const result=syncProjectAttempts(f.plan.state,[job],{scope:f.scope,now:NOW+200}).state.attempts[0].result;assert.equal(result.evidenceCount,1);assert.equal(result.coverage,'valid');
});

test('wrong-scope or wrong-thought project links cannot bind an execution record',()=>{
 const f=attemptFixture();for(const projectLink of [{...f.plan.link,scope:'other'},{...f.plan.link,thoughtId:'other'},{...f.plan.link,attemptId:'other'}]){const job={...ledger(f),scene:{projectLink}};const next=syncProjectAttempts(f.plan.state,[job],{scope:f.scope,now:NOW+200});assert.equal(next.changed,false);assert.equal(next.state.attempts[0].jobId,'');}
});

test('cross-scope and expired project ledgers are not presented as current attempts',()=>{
 const f=completedFixture();assert.equal(projectLoopState(f.synced.state,'other-scope',NOW+200).attempts.length,0);assert.equal(projectLoopState(f.synced.state,f.scope,NOW+91*DAY).attempts.length,0);
 const context=projectLoopContext(f.synced.state,[],{scope:f.scope,now:NOW+200});assert.equal(context.attempts.length,0);assert.equal(context.options.length,0);
});

test('reviews must bind the exact thought attempt and currently observed result IDs',()=>{
 const f=completedFixture(),before=clone(f.synced.state),valid=reviewOf(f.attempt);
 for(const change of [{thoughtId:'other'},{attemptId:'other'},{resultId:'forged'},{change:''},{next:''}])assert.equal(applyProjectReviews(before,[{...valid,...change}],{scope:f.scope,thoughts:[f.thought],now:NOW+300}).accepted,0);
 assert.equal(applyProjectReviews(before,[valid],{scope:'other',thoughts:[f.thought],now:NOW+300}).accepted,0);assert.deepEqual(f.synced.state,before);
});

test('a review is a provisional interpretation, not new execution evidence or a mutation of unrelated thoughts',()=>{
 const f=completedFixture(),other={id:'thought:other',next:'不要改我'},thoughts=[f.thought,other],before=clone(thoughts);
 const next=applyProjectReviews(f.synced.state,[reviewOf(f.attempt)],{scope:f.scope,thoughts,now:NOW+300});assert.equal(next.accepted,1);assert.equal(next.state.reviews[0].provisional,true);assert.deepEqual(thoughts,before);assert.deepEqual(next.state.attempts,f.synced.state.attempts);
});

test('replaying a review is idempotent across restart and new evidence requires another matching review',()=>{
 const f=completedFixture(),raw=reviewOf(f.attempt),reviewed=applyProjectReviews(f.synced.state,[raw],{scope:f.scope,thoughts:[f.thought],now:NOW+300});
 assert.equal(applyProjectReviews(clone(reviewed.state),[raw],{scope:f.scope,thoughts:[f.thought],now:NOW+400}).accepted,0);
 const newer=ledger(f,{updatedAt:NOW+500,evidence:[{ok:true,substantive:true,at:NOW+500,coverage:'更正后的真实结果'}]});
 const synced=syncProjectAttempts(reviewed.state,[newer],{scope:f.scope,now:NOW+600});assert.notEqual(synced.state.attempts[0].result.id,f.attempt.result.id);assert.equal(applyProjectReviews(synced.state,[raw],{scope:f.scope,thoughts:[f.thought],now:NOW+700}).accepted,0);assert.equal(planProjectAttempt(synced.state,f.thought,{scope:f.scope,goal:'新目标',now:NOW+700}).reason,'result-review-required');
});

test('a previously bound job remains authoritative when another matching-link job appears first',()=>{
 const f=completedFixture(),correct=ledger(f,{updatedAt:NOW+500,evidence:[{ok:true,substantive:true,at:NOW+500,coverage:'原绑定job的新结果'}]}),impostor=ledger(f,{id:'job-impostor',updatedAt:NOW+400});
 const next=syncProjectAttempts(f.synced.state,[impostor,correct],{scope:f.scope,now:NOW+600});assert.equal(next.state.attempts[0].jobId,'job-1');assert.match(next.state.attempts[0].result.coverage,/原绑定job/);
});

test('a stale execution snapshot does not downgrade a newer verified completion',()=>{
 const f=completedFixture(),stale=ledger(f,{status:'running',updatedAt:NOW+20,actuallyCompleted:false,evidence:[]});
 const next=syncProjectAttempts(clone(f.synced.state),[stale],{scope:f.scope,now:NOW+300});assert.equal(next.state.attempts[0].status,'completed');assert.deepEqual(next.state.attempts[0].result,f.attempt.result);
});

test('loop helpers remain pure and normalize links to the three known identity fields',()=>{
 const f=completedFixture(),before=clone(f.synced.state),jobBefore=clone(f.job);
 syncProjectAttempts(f.synced.state,[f.job],{scope:f.scope,now:NOW+200});projectLoopContext(f.synced.state,[f.thought],{scope:f.scope,now:NOW+200});assert.deepEqual(f.synced.state,before);assert.deepEqual(f.job,jobBefore);
 assert.deepEqual(normalizeProjectLink({...f.plan.link,text:'not a link field',completed:true}),f.plan.link);assert.equal(normalizeProjectLink({scope:f.scope,thoughtId:f.thought.id}),null);
});
