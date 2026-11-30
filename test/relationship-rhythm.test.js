import test from 'node:test';
import assert from 'node:assert/strict';
import {updateRelationshipRhythm,relationshipRhythmContext} from '../relationship-rhythm.js';
import {interactionSnapshot} from '../interaction-continuity.js';

const DAY=86400000,MINUTE=60000,BASE=Date.parse('2026-11-01T12:00:00+08:00');
const clone=value=>JSON.parse(JSON.stringify(value));
const scope={accountId:'a',personaId:'p',key:'private:12345',epoch:'e1'};
function segment(number,sentAt,delay=MINUTE,{bubbles=1}={}){
  const outgoing=Array.from({length:bubbles},(_,i)=>({id:'out:'+String(number*100+i),kind:'outgoing',at:sentAt+i*1000,text:'PRIVATE CONTENT API_KEY=not-for-storage'}));
  const incoming={id:'in:'+String(number*100+90),kind:'incoming',at:outgoing.at(-1).at+delay,text:'PRIVATE REPLY'};
  const exchange={id:'exchange:'+number,kind:'returned',at:sentAt,returnedAt:incoming.at,sourceIds:outgoing.map(r=>r.id),messageCount:bubbles,episodeCount:1};
  return {outgoing,incoming,exchange,facts:[...outgoing,incoming,exchange]};
}
function snapshot(parts,now,extra={}){return {scope:'scope-a-p-private-12345-e1',accountId:'a',chat:'private:12345',floor:0,at:now,allFacts:parts.flatMap(p=>p.facts??p),invalidSourceIds:[],...extra};}
function seeded(){const a=segment(1,BASE,MINUTE),b=segment(2,BASE+DAY,5*MINUTE),c=segment(3,BASE+2*DAY,9*MINUTE),snap=snapshot([a,b,c],BASE+2*DAY+10*MINUTE);return {a,b,c,snap,state:updateRelationshipRhythm(undefined,snap)};}

test('one new incoming event does not establish a stable response habit',()=>{
 const one=segment(1,BASE),snap=snapshot([one],BASE+2*MINUTE),state=updateRelationshipRhythm(undefined,snap);
 assert.equal(state.samples.length,1);assert.equal(state.stats.supported,false);assert.equal(Object.hasOwn(state.stats,'medianMs'),false);
 assert.match(relationshipRhythmContext(state,{now:snap.at}),/样本不足/);assert.doesNotMatch(relationshipRhythmContext(state,{now:snap.at}),/medianMinutes/);
});

test('three exchanges in one calendar day still lack multi-day support',()=>{
 const parts=[segment(1,BASE),segment(2,BASE+10*MINUTE),segment(3,BASE+20*MINUTE)],state=updateRelationshipRhythm(undefined,snapshot(parts,BASE+30*MINUTE));
 assert.equal(state.stats.count,3);assert.equal(state.stats.dayCount,1);assert.equal(state.stats.supported,false);
});

test('supported multi-day statistics compute p25 median p75 without a behavioral instruction',()=>{
 const {state,snap}=seeded();assert.equal(state.stats.supported,true);assert.equal(state.stats.dayCount,3);
 assert.equal(state.stats.p25Ms,3*MINUTE);assert.equal(state.stats.medianMs,5*MINUTE);assert.equal(state.stats.p75Ms,7*MINUTE);
 const context=relationshipRhythmContext(state,{now:snap.at});assert.match(context,/下一条实际入站消息/);assert.match(context,/不代表针对该内容/);assert.match(context,/未回复原因未知/);assert.match(context,/不是稳定作息、回复义务、等待期限或发送频率指令/);
 assert.doesNotMatch(context,/PRIVATE|API_KEY|out:|in:|scope-a|private:12345/);
});

test('one multi-bubble exchange counts once and anchors the last accepted send',()=>{
 const item=segment(1,BASE,5*MINUTE,{bubbles:3}),state=updateRelationshipRhythm(undefined,snapshot([item],BASE+10*MINUTE));
 assert.equal(state.samples.length,1);assert.equal(state.samples[0].lastSentAt,BASE+2000);assert.equal(state.samples[0].delayMs,5*MINUTE);assert.equal(state.samples[0].outgoingIds.length,3);
});

test('open silence and incomplete source records do not become zero samples',()=>{
 const item=segment(1,BASE),open={...item.exchange,kind:'unanswered',returnedAt:0};
 for(const facts of [[...item.outgoing,open],[item.incoming,item.exchange],[...item.outgoing,item.exchange]]){
  const state=updateRelationshipRhythm(undefined,snapshot(facts,BASE+10*MINUTE));assert.equal(state.samples.length,0);assert.equal(state.stats.supported,false);
 }
});

test('explicitly incomplete timeline suppresses new samples while retaining still-valid old ones',()=>{
 const f=seeded(),newPart=segment(4,BASE+3*DAY);
 for(const flag of [{timelineComplete:false},{coverage:{complete:false}}]){
  const next=updateRelationshipRhythm(clone(f.state),snapshot([newPart],BASE+3*DAY+2*MINUTE,flag));
  assert.equal(next.samples.length,3);assert.equal(next.coverage.currentIncomplete,true);assert.match(relationshipRhythmContext(next,{now:next.updatedAt}),/当前时间线另有不完整/);
 }
});

test('same observed exchange is idempotent across serialization and repeated projection',()=>{
 const f=seeded(),before=clone(f.state),next=updateRelationshipRhythm(clone(f.state),clone(f.snap));
 assert.deepEqual(next,before);assert.deepEqual(f.state,before);
 const later=updateRelationshipRhythm(next,{...f.snap,at:f.snap.at+MINUTE});assert.equal(later.samples.length,3);
});

test('a corrected timestamp replaces the same exchange instead of adding a new sample',()=>{
 const f=seeded(),corrected=clone(f.c);corrected.incoming.at+=3*MINUTE;corrected.exchange.returnedAt=corrected.incoming.at;corrected.facts=[...corrected.outgoing,corrected.incoming,corrected.exchange];
 const next=updateRelationshipRhythm(clone(f.state),snapshot([f.a,f.b,corrected],corrected.incoming.at+MINUTE));
 assert.equal(next.samples.length,3);assert.equal(next.samples.find(s=>s.exchangeId===f.c.exchange.id).delayMs,12*MINUTE);
});

test('a correction that reopens an exchange removes its old interval rather than setting it to zero',()=>{
 const f=seeded(),open={...f.c.exchange,kind:'unanswered',returnedAt:0};
 const next=updateRelationshipRhythm(f.state,snapshot([...f.c.outgoing,open],BASE+3*DAY));
 assert.equal(next.samples.length,2);assert.equal(next.stats.supported,false);assert(!next.samples.some(s=>s.delayMs===0));
});

test('withdrawal of an outgoing, incoming or exchange source invalidates persisted samples',()=>{
 const f=seeded();
 for(const id of [f.c.outgoing[0].id,f.c.incoming.id,f.c.exchange.id]){
  const next=updateRelationshipRhythm(clone(f.state),snapshot([],BASE+3*DAY,{invalidSourceIds:[id]}));
  assert.equal(next.samples.length,2,id);assert(!next.samples.some(s=>s.exchangeId===f.c.exchange.id));
 }
});

test('scope account persona epoch chat and clear floor changes invalidate previous samples',()=>{
 const f=seeded();
 for(const change of [{scope:'scope-new-persona'},{scope:'scope-new-epoch'},{accountId:'b'},{chat:'private:54321'},{floor:BASE+3*DAY}]){
  const next=updateRelationshipRhythm(f.state,snapshot([],BASE+4*DAY,change));assert.equal(next.samples.length,0);
 }
 assert.equal(updateRelationshipRhythm(f.state,{...f.snap,chat:'group:12345'}),null);assert.equal(relationshipRhythmContext(null),'');
});

test('current snapshot rejects explicit foreign-scope records even when IDs look valid',()=>{
 const item=segment(1,BASE);
 for(const field of [{accountId:'b'},{chat:'private:54321'},{scope:'foreign'}]){
  const facts=item.facts.map(row=>row.kind==='outgoing'?{...row,...field}:row);
  assert.equal(updateRelationshipRhythm(undefined,snapshot(facts,BASE+2*MINUTE)).samples.length,0);
 }
});

test('old but proven samples survive a pruned display window for at most thirty days',()=>{
 const f=seeded(),next=updateRelationshipRhythm(clone(f.state),snapshot([],BASE+10*DAY));assert.equal(next.samples.length,3);
 const partlyExpired=updateRelationshipRhythm(next,snapshot([],BASE+31*DAY));assert.equal(partlyExpired.samples.length,2);assert.equal(partlyExpired.stats.supported,false);
 const expired=updateRelationshipRhythm(partlyExpired,snapshot([],BASE+33*DAY));assert.equal(expired.samples.length,0);
 assert.equal(relationshipRhythmContext(f.state,{now:BASE+33*DAY}), '');
});

test('sample cap retains only the most recent thirty-two exchanges',()=>{
 const parts=Array.from({length:40},(_,i)=>segment(i+1,BASE+i*60*MINUTE));
 const state=updateRelationshipRhythm(undefined,snapshot(parts,BASE+41*60*MINUTE));assert.equal(state.samples.length,32);assert.equal(state.samples[0].exchangeId,'exchange:9');assert.equal(state.samples.at(-1).exchangeId,'exchange:40');
});

test('the returnedAt claim must match the next observed incoming rather than a later convenient input',()=>{
 const item=segment(1,BASE,10*MINUTE),early={id:'in:9999',kind:'incoming',at:BASE+MINUTE};
 assert.equal(updateRelationshipRhythm(undefined,snapshot([...item.facts,early],BASE+11*MINUTE)).samples.length,0);
});

test('intervening incoming, omitted outgoing or a mismatched source count makes a segment incomplete',()=>{
 const item=segment(1,BASE,5*MINUTE,{bubbles:2});
 const variants=[
  [...item.facts,{id:'in:9998',kind:'incoming',at:BASE+500}],
  [...item.facts,{id:'out:9997',kind:'outgoing',at:BASE+2000}],
  [...item.outgoing,item.incoming,{...item.exchange,messageCount:99}],
 ];
 for(const facts of variants){const state=updateRelationshipRhythm(undefined,snapshot(facts,BASE+10*MINUTE));assert.equal(state.samples.length,0);assert.equal(state.coverage.currentIncomplete,true);}
});

test('ambiguous equal-time ordering, future values and conflicting duplicates do not create samples',()=>{
 const item=segment(1,BASE);
 const variants=[
  [...item.outgoing,{...item.incoming,at:BASE},{...item.exchange,returnedAt:BASE}],
  [...item.facts,{...item.incoming,id:'in:9996'}],
  [...item.facts,{...item.outgoing[0],at:BASE+2000}],
 ];
 for(const facts of variants)assert.equal(updateRelationshipRhythm(undefined,snapshot(facts,BASE+2*MINUTE)).samples.length,0);
 assert.equal(updateRelationshipRhythm(undefined,snapshot(item.facts,BASE+MINUTE/2)).samples.length,0);
});

test('text, media categories, busyness words and read claims never enter statistics or storage',()=>{
 const item=segment(1,BASE),facts=item.facts.map(row=>({...row,text:'我很忙，点赞了，不用回复。secret-token',media:'image',read:true,liked:true,thought:'PRIVATE THINKING'}));
 const state=updateRelationshipRhythm(undefined,snapshot(facts,BASE+2*MINUTE));
 assert.equal(state.samples.length,1);assert.doesNotMatch(JSON.stringify(state),/secret|很忙|点赞|不用回复|media|image|liked|PRIVATE|read/);
});

test('invalid input and stale same-scope snapshots do not mutate existing state',()=>{
 const f=seeded(),before=clone(f.state);
 for(const bad of [null,{}, {...f.snap,at:NaN},{...f.snap,at:1e20},{...f.snap,at:BASE+.5},{...f.snap,floor:-1},{...f.snap,allFacts:null}])assert.equal(updateRelationshipRhythm(f.state,bad),null);
 assert.strictEqual(updateRelationshipRhythm(f.state,{...f.snap,at:f.snap.at-1}),f.state);assert.deepEqual(f.state,before);
});

test('current interactionSnapshot output is accepted without an invented field or real service call',()=>{
 const sentAt=BASE+1000,returnedAt=BASE+2*MINUTE;
 const messages=[{accountId:'a',personaId:'p',chat:scope.key,dir:'in',messageId:'1',time:BASE,text:'原话'},{accountId:'a',personaId:'p',chat:scope.key,dir:'in',messageId:'3',time:returnedAt,text:'另一个话题'}];
 const outbox=[{accountId:'a',personaId:'p',chat:scope.key,status:'sent',messageId:'2',id:'delivery-2',at:BASE,verification:{acceptedAt:sentAt},segments:[]}];
 const snap=interactionSnapshot({messages,outbox,scope,now:returnedAt+1000});
 const state=updateRelationshipRhythm(undefined,snap);assert.equal(state.samples.length,1);assert.equal(state.samples[0].delayMs,returnedAt-sentAt);
});
