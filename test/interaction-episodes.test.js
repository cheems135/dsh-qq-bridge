import test from 'node:test';
import assert from 'node:assert/strict';
import {interactionSnapshot,continuityState,applyInteractionAssessment,interactionContext,thoughtOpportunity,invalidateInteractionSource,INTERACTION_ASSESSMENT_RULE} from '../interaction-continuity.js';
const DAY=86400000,T=Date.UTC(2026,10,30,4),scope={accountId:'a',personaId:'p',key:'private:12345',epoch:'one'};
const clone=value=>JSON.parse(JSON.stringify(value));
const msg=(id,at=T-1000,text='这次实际交流')=>({accountId:'a',personaId:'p',chat:scope.key,dir:'in',messageId:String(id),time:at,text});
const snap=(messages=[msg(1),msg(2,T-500,'这幅画很有意思')],opts={})=>interactionSnapshot({scope,messages,now:T,...opts});
const reaction=(id,changes={})=>({sourceIds:['in:'+id],appraisal:'对这件具体事情仍有未尽之意',feeling:'有些在意',expectation:'原先想把这个话题说完',next:'等有相关新信息再理解',status:'open',...changes});
const thought=(id,changes={})=>({sourceIds:['in:'+id],topic:'画一组光影习作',why:'想比较不同方向的光',next:'先完成第一张再比较',status:'active',...changes});
const apply=(state,assessment,snapshot)=>applyInteractionAssessment(state,assessment,snapshot,{expectedRevision:state?.revision||0});
const data=context=>JSON.parse(context.split('\n').find(line=>line.startsWith('{')));
function two(){const s=snap();let state=apply(null,{reaction:reaction(1)},s).state;state=apply(state,{reaction:reaction(2,{appraisal:'新作品让我感兴趣',feeling:'开心'})},s).state;return {snapshot:s,state};}

test('whole interaction block fits its budget with eight open episodes and assessment rules',()=>{
 const snapshot=snap(Array.from({length:8},(_,i)=>msg(i+1,T-100+i,'一件独立的事情'.repeat(20))));let state;
 for(let i=1;i<=8;i++)state=apply(state,{reaction:reaction(i,{appraisal:'在意这件独立的事情'.repeat(10)})},snapshot).state;
 const original=clone(state);
 for(const assessment of [false,true]){
  const value=interactionContext(state,snapshot,{maxChars:2200,assessment});
  assert(value.length>0);assert(value.length<=2200);assert.equal(data(value).episodes.length,8);
  assert.deepEqual(data(value).episodes.map(e=>e.episodeId),state.reactions.map(e=>e.episodeId));
 }
 assert.equal(interactionContext(state,snapshot,{maxChars:100,assessment:true}),'');
 assert.deepEqual(state,original);
});

test('new cheerful episode does not close an earlier unresolved matter',()=>{
 const {state,snapshot}=two();assert.equal(state.reactions.length,2);assert.notEqual(state.reactions[0].episodeId,state.reactions[1].episodeId);
 assert.equal(state.reactions[0].status,'open');assert.equal(thoughtOpportunity(state,snapshot).unresolved,true);
 const index=data(interactionContext(state,snapshot)).episodes;assert.equal(index.length,2);assert.equal(index.every(row=>row.status==='open'),true);
});

test('settling one named episode preserves every other episode and its original source',()=>{
 const {state}=two(),first=state.reactions[0],second=state.reactions[1],s=snap([msg(1),msg(2),msg(3,T+10,'刚才误会了')],{now:T+20});
 const result=apply(clone(state),{reaction:reaction(3,{episodeId:first.episodeId,status:'settled',appraisal:'这件误会已有新解释',feeling:'释然'})},s);
 assert.equal(result.accepted,true);assert.equal(result.state.reactions.length,2);
 assert.deepEqual(result.state.reactions.find(row=>row.episodeId===second.episodeId),second);
 const updated=result.state.reactions.find(row=>row.episodeId===first.episodeId);assert.equal(updated.status,'settled');assert.deepEqual(updated.originSourceIds,['in:1']);assert.deepEqual(updated.sourceIds,['in:3']);assert.equal(updated.createdAt,first.createdAt);
 assert.equal(thoughtOpportunity(result.state,s).unresolved,true);
 const allSettled=apply(result.state,{reaction:reaction(2,{episodeId:second.episodeId,status:'set-aside'})},s);assert.equal(thoughtOpportunity(allSettled.state,s).unresolved,false);
});

test('unlinked settled/set-aside and forged episode IDs cannot change any matter',()=>{
 const {state,snapshot}=two();
 for(const change of [{status:'settled'},{status:'set-aside'},{status:'settled',episodeId:'episode:invented'},{status:'open',episodeId:'episode:invented'},{status:'open',episodeId:123}]){
  const result=apply(state,{reaction:reaction(2,change)},snapshot);assert.equal(result.accepted,false);assert.deepEqual(result.state,state);
 }
});

test('an old model may create an open episode but cannot rewrite it without an explicit association',()=>{
 const s=snap(),first=apply(null,{reaction:reaction(1)},s);assert.equal(first.accepted,true);assert.match(first.state.reactions[0].episodeId,/^episode:/);
 const retry=apply(first.state,{reaction:reaction(1,{appraisal:'换个说法就假装改好了',status:'open'})},s);assert.equal(retry.accepted,false);assert.deepEqual(retry.state.reactions,first.state.reactions);
 const linked=apply(first.state,{reaction:reaction(1,{episodeId:first.state.reactions[0].episodeId,appraisal:'有依据地改变这个事项的判断'})},s);assert.equal(linked.accepted,true);assert.equal(linked.state.reactions.length,1);
});

test('explicit reopening targets only the named closed episode',()=>{
 const {state,snapshot}=two(),target=state.reactions[0].episodeId;
 const closed=apply(state,{reaction:reaction(1,{episodeId:target,status:'settled'})},snapshot).state;
 const reopened=apply(closed,{reaction:reaction(1,{episodeId:target,status:'open',appraisal:'相关信息让我重新考虑'})},snapshot);
 assert.equal(reopened.accepted,true);assert.equal(reopened.state.reactions.filter(row=>row.episodeId===target).length,1);assert.equal(reopened.state.reactions.find(row=>row.episodeId===target).status,'open');
});

test('eight open episodes are bounded without silently displacing one for a ninth mood',()=>{
 const messages=Array.from({length:12},(_,i)=>msg(i+1,T-1000+i)),s=snap(messages);let state;
 for(let i=1;i<=8;i++){const r=apply(state,{reaction:reaction(i,{appraisal:'事项'+i})},s);assert.equal(r.accepted,true);state=r.state;}
 const ninth=apply(state,{reaction:reaction(9)},s);assert.equal(ninth.accepted,false);assert.equal(ninth.state.reactions.filter(r=>r.status==='open').length,8);
 const first=state.reactions[0].episodeId;state=apply(state,{reaction:reaction(1,{episodeId:first,status:'settled'})},s).state;
 const admitted=apply(state,{reaction:reaction(9)},s);assert.equal(admitted.accepted,true);assert.equal(admitted.state.reactions.filter(r=>r.status==='open').length,8);assert.equal(admitted.state.reactions.find(r=>r.episodeId===first).status,'settled');
});

test('a repeated linked update is idempotent despite clock advance or reordered source IDs',()=>{
 const s=snap();const initial=apply(null,{reaction:{...reaction(1),sourceIds:['in:2','in:1']}},s).state;
 const row=initial.reactions[0],later=snap(undefined,{now:T+DAY});
 const repeated=apply(clone(initial),{reaction:{...row,sourceIds:['in:1','in:2']}},later);
 assert.equal(repeated.accepted,false);assert.equal(repeated.state.revision,initial.revision);assert.equal(repeated.state.reactions[0].at,T);assert.deepEqual(initial.reactions[0],row);
});

test('legacy v3 reactions migrate by actual source set, not by proximity to the latest mood',()=>{
 const s=snap(),base=apply(null,{reaction:reaction(1)},s).state;
 const legacy={...base,reactions:[{id:'old-a',at:T-50,sourceIds:['in:1'],appraisal:'旧误会',feeling:'在意',expectation:'',next:'',status:'open'},{id:'old-b',at:T-30,sourceIds:['in:2'],appraisal:'另一件事已放下',feeling:'平静',expectation:'',next:'',status:'settled'}],diagnostics:{kept:true},projectAttempts:[{jobId:'opaque'}]};
 const migrated=continuityState(clone(legacy),s);assert.equal(migrated.reactions.length,2);assert.equal(migrated.reactions.every(r=>r.episodeId),true);assert.equal(thoughtOpportunity(migrated,s).unresolved,true);
 assert.deepEqual(migrated.diagnostics,legacy.diagnostics);assert.deepEqual(migrated.projectAttempts,legacy.projectAttempts);
 const again=continuityState(clone(migrated),s);assert.deepEqual(again,migrated);assert.equal(legacy.reactions[0].episodeId,undefined);
});

test('legacy repeated snapshots of the same sources migrate to one current episode',()=>{
 const s=snap(),base=apply(null,{reaction:reaction(1)},s).state;
 const row={...base.reactions[0]};delete row.episodeId;delete row.originSourceIds;delete row.createdAt;
 const state=continuityState({...base,reactions:[{...row,at:T-2,appraisal:'旧判断'},{...row,at:T-1,appraisal:'较新判断'}]},s);
 assert.equal(state.reactions.length,1);assert.equal(state.reactions[0].appraisal,'较新判断');
});

test('project thought survives day 30 and monitor pruning with its actual source across JSON restart',()=>{
 const s=snap(),initial=apply(null,{thoughts:[thought(1,{horizon:'project'})]},s).state;
 const pruned=snap([msg(99,T+30*DAY-100,'新的无关对话')],{now:T+30*DAY});
 const restored=continuityState(clone(initial),pruned);assert.equal(restored.thoughts.length,1);assert.equal(restored.thoughts[0].horizon,'project');assert.equal(restored.thoughts[0].at,T);
 assert.equal(restored.sourceFacts.find(f=>f.id==='in:1').text,'这次实际交流');assert.match(interactionContext(restored,pruned),/画一组光影习作/);
 const secondRestart=continuityState(clone(restored),snap([],{now:T+89*DAY}));assert.equal(secondRestart.thoughts.length,1);
 assert.equal(continuityState(clone(restored),snap([],{now:T+91*DAY})).thoughts.length,0);
});

test('recent remains the default with 14-day lifetime while a deliberate project has 90 days',()=>{
 const s=snap(),state=apply(null,{thoughts:[thought(1),thought(2,{topic:'长期项目',horizon:'project'})]},s).state;
 assert.equal(state.thoughts[0].horizon,'recent');const later=continuityState(state,snap([],{now:T+15*DAY}));
 assert.deepEqual(later.thoughts.map(t=>t.topic),['长期项目']);assert.equal(later.sourceFacts.some(f=>f.id==='in:1'),false);assert.equal(later.sourceFacts.some(f=>f.id==='in:2'),true);
});

test('unchanged project updates do not refresh TTL and omitted horizon preserves an existing project',()=>{
 const s=snap(),initial=apply(null,{thoughts:[thought(1,{horizon:'project'})]},s).state,row=initial.thoughts[0];
 const day30=snap([],{now:T+30*DAY}),same=apply(clone(initial),{thoughts:[{...thought(1),id:row.id}]},day30);
 assert.equal(same.accepted,false);assert.equal(same.state.thoughts[0].horizon,'project');assert.equal(same.state.thoughts[0].at,T);
 const changed=apply(clone(initial),{thoughts:[{...thought(1),id:row.id,next:'换一个具体方法比较光线'}]},day30);
 assert.equal(changed.accepted,true);assert.equal(changed.state.thoughts[0].horizon,'project');assert.equal(changed.state.thoughts[0].at,T+30*DAY);assert.equal(changed.state.thoughts[0].createdAt,T);
 assert.equal(apply(initial,{thoughts:[{...row,horizon:'forever'}]},s).accepted,false);
});

test('withdrawal invalidates a day-30 project and corrected episodes retain original withdrawal dependency',()=>{
 const s=snap(),state=apply(null,{reaction:reaction(1),thoughts:[thought(1,{horizon:'project'})]},s).state;
 const corrected=apply(state,{reaction:reaction(2,{episodeId:state.reactions[0].episodeId,status:'settled',appraisal:'后来得到解释'})},s).state;
 const revoked=invalidateInteractionSource(clone(corrected),'1');assert.equal(revoked.reactions.length,0);assert.equal(revoked.thoughts.length,0);
 const later=snap([{...msg(1),retracted:true}],{now:T+30*DAY});assert.equal(continuityState(clone(state),later).thoughts.length,0);
});

test('clear, epoch, account and public scopes invalidate long-lived state and extension metadata',()=>{
 const s=snap(),state={...apply(null,{thoughts:[thought(1,{horizon:'project'})]},s).state,diagnostics:{private:'do not cross scopes'}};
 for(const options of [{floor:T+1},{scope:{...scope,epoch:'two'}},{scope:{...scope,accountId:'other'}}]){
  const cleared=continuityState(state,snap([],{now:T+30*DAY,...options}));assert.equal(cleared.thoughts.length,0);assert.equal(cleared.sourceFacts.length,0);assert.equal(cleared.diagnostics,undefined);
 }
 assert.equal(interactionContext(state,interactionSnapshot({scope:{...scope,key:'group:12345'},now:T+DAY})), '');
});

test('valid state extension fields and thought-specific ledger metadata survive legitimate edits',()=>{
 const s=snap(),base=apply(null,{thoughts:[thought(1,{horizon:'project'})]},s).state;
 base.projectAttempts={attempt1:{status:'confirmed'}};base.diagnostics={skips:3};base.thoughts[0].ledgerRef='attempt1';const before=clone(base);
 const result=apply(base,{thoughts:[{...thought(1),id:base.thoughts[0].id,status:'resting'}]},s);
 assert.equal(result.accepted,true);assert.deepEqual(result.state.projectAttempts,before.projectAttempts);assert.deepEqual(result.state.diagnostics,before.diagnostics);assert.equal(result.state.thoughts[0].ledgerRef,'attempt1');assert.deepEqual(base,before);
});

test('projects retain strict source validation and model status never supplies completion proof',()=>{
 const s=snap();const bad=apply(null,{thoughts:[thought(1,{horizon:'project',sourceIds:['in:1','invented']})]},s);assert.equal(bad.accepted,false);
 const state=apply(null,{thoughts:[thought(1,{horizon:'project',status:'resolved',complete:true,actuallyCompleted:true})]},s).state;
 assert.equal(state.thoughts[0].status,'resolved');assert.equal('complete' in state.thoughts[0],false);assert.equal('actuallyCompleted' in state.thoughts[0],false);
});

test('progress interface only accepts genuine ok and substantive records, not status labels alone',()=>{
 const progress=[{id:'one',at:T-1,ok:false,substantive:true,status:'completed',coverage:'no'},{id:'two',at:T-1,ok:true,substantive:false,status:'completed',coverage:'no'},{id:'three',at:T-1,ok:true,substantive:true,coverage:'已实际读取片段',complete:false}];
 const s=snap([],{progress});assert.deepEqual(s.facts.filter(f=>f.kind==='result').map(f=>f.id),['result:three']);assert.equal(s.facts.find(f=>f.id==='result:three').complete,false);
});

test('diagnostic reasons distinguish unchanged, source, episode and assessment failures',()=>{
 const s=snap(),accepted=apply(null,{reaction:reaction(1)},s);assert.equal(accepted.reason,'accepted');const state=accepted.state;
 assert.equal(apply(state,{reaction:reaction(1)},s).reason,'unchanged');
 assert.equal(apply(state,{reaction:reaction(1,{sourceIds:['in:1','fake']})},s).reason,'invalid-source');
 assert.equal(apply(state,{reaction:reaction(1,{status:'settled'})},s).reason,'invalid-episode');
 assert.equal(apply(state,{thoughts:[thought(1,{horizon:'forever'})]},s).reason,'invalid-assessment');
 assert.equal(apply(state,[],s).reason,'invalid-assessment');
 const partial=apply(state,{reaction:reaction(1,{sourceIds:['fake']}),thoughts:[thought(2)]},s);assert.equal(partial.reason,'accepted');assert.equal(partial.rejections['invalid-source'],1);assert.equal(partial.state.thoughts.length,1);
});

test('invalid progress timestamps never qualify as sources even with success flags',()=>{
 for(const at of [undefined,NaN,Infinity,'not-a-time']){
  const s=snap([],{progress:[{id:'bad',at,ok:true,substantive:true,coverage:'不应纳入'}]});assert.equal(s.facts.some(f=>f.kind==='result'),false);
 }
});

test('time without new input adds neither emotional penalty nor a fabricated resolution',()=>{
 const {state,snapshot}=two(),before=clone(state),later=snap(undefined,{now:T+3*DAY});
 assert.equal(snapshot.signature,later.signature);assert.deepEqual(continuityState(state,later),before);assert.equal(state.reactions.every(r=>r.status==='open'),true);assert.equal('mood' in state,false);
 assert.match(INTERACTION_ASSESSMENT_RULE,/episodeId/);assert.match(INTERACTION_ASSESSMENT_RULE,/project/);assert.match(INTERACTION_ASSESSMENT_RULE,/不按时长自动生气/);
});
