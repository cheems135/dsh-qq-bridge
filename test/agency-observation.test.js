import test from 'node:test';
import assert from 'node:assert/strict';
import {recordAgencyObservation,agencyObservationSummary,AGENCY_OBSERVATION_STAGES,AGENCY_OBSERVATION_OUTCOMES,AGENCY_OBSERVATION_REASONS} from '../agency-observation.js';

const DAY=86400000,NOW=Date.parse('2026-11-30T12:00:00+08:00');
const scope={accountId:'a',personaId:'p',key:'private:12345',epoch:'e1',floor:0};
const options={scope,now:NOW};
const clone=value=>JSON.parse(JSON.stringify(value));
const event=(eventId='event-1',stage='assessment',outcome='accepted',extra={})=>({eventId,stage,outcome,reason:'unchanged',at:NOW-1000,...extra});
const append=(previous,value,extra={})=>recordAgencyObservation(previous,value,{...options,...extra});

test('host canonical stage/outcome pairs are stored without synthesizing activity or completion',()=>{
 let state;
 const rows=[event('a','assessment','omitted'),event('b','assessment','accepted'),event('c','assessment','unchanged'),event('d','assessment','rejected'),event('e','decision','none'),event('f','decision','acted'),event('g','decision','gated'),event('h','attempt','admitted'),event('i','result','observed')];
 for(const row of rows)state=append(state,row);
 assert.equal(state.events.length,9);
 const summary=agencyObservationSummary(state,{now:NOW});assert.equal(summary.retained,9);assert.equal(summary.progress.attemptsAdmitted,1);assert.equal(summary.progress.resultsObserved,1);
 assert.equal(Object.hasOwn(summary.progress,'completed'),false);assert.equal(Object.hasOwn(summary,'sent'),false);
});

test('model silence and host gates are separate, and omitted assessment is not interpreted as absent thought',()=>{
 let state=append(undefined,event('omitted','assessment','omitted',{reason:'model-omitted'}));
 state=append(state,event('none','decision','none',{reason:'none-selected'}));
 state=append(state,event('gate','decision','gated',{reason:'activity-budget-or-window'}));
 const summary=agencyObservationSummary(state,{now:NOW});assert.deepEqual(summary.quiet,{modelChoseNone:1,hostGated:1});assert.equal(summary.counts.omitted,1);assert(summary.notes.some(line=>line.includes('不等于没有思考')));
});

test('fixed enums include every reason required by the host contract',()=>{
 assert.deepEqual(AGENCY_OBSERVATION_STAGES,['assessment','decision','attempt','result']);
 for(const name of ['omitted','accepted','unchanged','rejected','none','acted','gated','admitted','observed'])assert(AGENCY_OBSERVATION_OUTCOMES.includes(name));
 for(const reason of ['none-selected','missing-focus','invalid-focus','stale-context','invalid-source','unchanged','attempt-pending','result-review-required','objective-already-completed','activity-unavailable','activity-budget-or-window','activity-already-pending','current-activity-priority','invalid-intent','activity-not-planned','model-format','unsupported','unknown'])assert(AGENCY_OBSERVATION_REASONS.includes(reason),reason);
});

test('full prefixed outcome aliases normalize to the same short host protocol',()=>{
 const state=append(undefined,{eventId:'alias',outcome:'assessment_accepted',reason:'unchanged',at:NOW-1});
 assert.equal(state.events[0].stage,'assessment');assert.equal(state.events[0].outcome,'accepted');
 const wrong=append(state,event('wrong','result','assessment_accepted'));assert.strictEqual(wrong,state);
});

test('duplicate eventId is idempotent after JSON reload, even if a replay tries changing outcome',()=>{
 const state=append(undefined,event()),restart=clone(state),same=append(restart,event());assert.deepEqual(same,restart);
 const conflicting=append(restart,event('event-1','assessment','rejected',{reason:'invalid-source',at:NOW-10}));assert.deepEqual(conflicting,restart);
 assert.equal(state.events[0].outcome,'accepted');
});

test('event and association IDs are stable hashes, never raw arbitrary identifier content',()=>{
 const raw=event('sk-secret-event-token','attempt','admitted',{thoughtId:'thought:private-interest',attemptId:'attempt:credential-token',jobId:'job:private-project'});
 const state=append(undefined,raw),stored=state.events[0];
 for(const key of ['eventId','thoughtId','attemptId','jobId']){assert.notEqual(stored[key],raw[key]);assert.match(stored[key],/^(obs|ref):[a-f0-9]{32}$/);}
 const next=append(state,event('other','result','observed',{thoughtId:raw.thoughtId,attemptId:raw.attemptId,jobId:raw.jobId}));
 assert.equal(next.events[0].thoughtId,next.events[1].thoughtId);
 assert.doesNotMatch(JSON.stringify(state),/sk-secret|credential-token|private-interest|private-project/);
});

test('extra message, appraisal, reasoning, model output and secret fields never enter state or summary',()=>{
 const raw=event('safe','decision','none',{text:'私聊原文',message:'SECRET_MESSAGE',appraisal:'SECRET_APPRAISAL',reasoning:'SECRET_THINKING',token:'SECRET_API_KEY',modelOutput:{text:'SECRET_BODY'},password:'SECRET_PASSWORD',metadata:{raw:'SECRET_META'}});
 const state=append(undefined,raw);assert.equal(state.events.length,1);
 assert.doesNotMatch(JSON.stringify(state),/SECRET_|私聊原文|appraisal|reasoning|password|metadata|modelOutput/);
 assert.doesNotMatch(JSON.stringify(agencyObservationSummary(state,{now:NOW})),/SECRET_|私聊原文|obs:|ref:|eventId|thoughtId|jobId/);
});

test('unknown reason strings map to a fixed code without retaining the text',()=>{
 const state=append(undefined,event('safe','decision','gated',{reason:'private chat detail / API key=SECRET'}));
 assert.equal(state.events[0].reason,'unknown');assert.doesNotMatch(JSON.stringify(state),/private chat|SECRET/);
 const missing=append(undefined,{eventId:'missing',stage:'decision',outcome:'none'});assert.equal(missing.events[0].reason,'unspecified');assert.equal(missing.events[0].at,NOW);
});

test('invalid events and scopes are strict no-ops and do not mutate prior inputs',()=>{
 const state=append(undefined,event()),before=clone(state);
 const bad=[null,{},[],event('bad','unknown','accepted'),event('bad','decision','accepted'),event('bad','toString','none'),event('bad','decision','__proto__'),event('bad','decision','none',{stage:{}}),event('bad','assessment','accepted',{eventId:''}),event('bad','assessment','accepted',{reason:{text:'private'}}),event('bad','attempt','admitted',{thoughtId:'私聊正文'}),event('bad','result','observed',{at:NaN}),event('bad','result','observed',{at:Infinity})];
 for(const raw of bad)assert.strictEqual(append(state,raw),state);
 for(const invalid of [null,{},[],{...scope,personaId:''},{...scope,key:'public:qzone'},{...scope,floor:-1},'\nSECRET'])assert.strictEqual(append(state,event('new'),{scope:invalid}),state);
 for(const now of [NaN,1e20,NOW+.5])assert.strictEqual(append(state,event('new'),{now}),state);assert.deepEqual(state,before);
});

test('different account persona conversation epoch or floor resets the ledger instead of merging',()=>{
 const state=append(undefined,event());
 for(const changed of [{accountId:'b'},{personaId:'q'},{key:'private:54321'},{epoch:'e2'},{floor:NOW-2000}]){
  const next=append(state,event('new'),{scope:{...scope,...changed}});assert.equal(next.events.length,1);assert.notEqual(next.scope,state.scope);
 }
 assert.equal(state.events.length,1);
});

test('opaque interaction scope hashes work without exposing raw scope in summaries',()=>{
 const first=append(undefined,event(),{scope:'aabbccddeeff001122334455'}),second=append(first,event('two'),{scope:'aabbccddeeff001122334455'});
 assert.equal(second.events.length,2);assert.doesNotMatch(JSON.stringify(agencyObservationSummary(second,{now:NOW})),/aabbccddeeff001122334455/);
});

test('future or expired event timestamps cannot fabricate an observation',()=>{
 const state=append(undefined,event());
 for(const at of [NOW+1,NOW-14*DAY-1,0,-1])assert.strictEqual(append(state,event('new','result','observed',{at})),state);
 const before=append(undefined,event('old','assessment','accepted',{at:NOW-13*DAY}));
 assert.equal(agencyObservationSummary(before,{now:NOW+2*DAY}).retained,0);
});

test('fourteen-day expiration removes evidence rather than inventing a positive lifetime aggregate',()=>{
 let state=append(undefined,event('old','decision','none',{at:NOW-13*DAY}));
 state=append(state,event('new','attempt','admitted',{at:NOW+2*DAY-1}),{now:NOW+2*DAY});
 assert.equal(state.events.length,1);
 const summary=agencyObservationSummary(state,{now:NOW+2*DAY});assert.equal(summary.counts.none,0);assert.equal(summary.counts.admitted,1);assert.equal(summary.retained,1);
});

test('two hundred event cap and old-event watermark survive a serialized restart',()=>{
 let state;
 for(let i=0;i<230;i++)state=append(state,event('e-'+i,'decision','none',{at:NOW-10000+i}));
 assert.equal(state.events.length,200);assert.equal(state.events[0].at,NOW-10000+30);assert(state.prunedThrough);
 const replay=append(clone(state),event('e-0','decision','none',{at:NOW-10000}));assert.deepEqual(replay,state);
 const summary=agencyObservationSummary(state,{now:NOW});assert.equal(summary.retained,200);assert.equal(summary.quiet.modelChoseNone,200);
});

test('out-of-order valid events are sorted, and repeated IDs do not multiply aggregates',()=>{
 let state=append(undefined,event('last','result','observed',{at:NOW-1}));
 state=append(state,event('first','attempt','admitted',{at:NOW-100}));
 state=append(state,event('first','attempt','admitted',{at:NOW-100}));
 assert.deepEqual(state.events.map(row=>row.at),[NOW-100,NOW-1]);
 assert.equal(agencyObservationSummary(state,{now:NOW}).progress.attemptsAdmitted,1);
});

test('malformed old persisted fields are not copied into a fresh bounded ledger',()=>{
 const state=append(undefined,event());state.secret='SECRET_STATE';state.events[0].text='SECRET_EVENT';state.events.push({eventId:'raw-id',stage:'decision',outcome:'none',at:NOW-5,text:'SECRET_BAD'});
 const next=append(state,event('safe-new','decision','none'));assert.equal(next.events.length,2);assert.doesNotMatch(JSON.stringify(next),/SECRET_|raw-id|"text"/);
});

test('stale host clock cannot roll a same-scope ledger backward',()=>{
 const state=append(undefined,event('latest','decision','none',{at:NOW}));
 assert.strictEqual(append(state,event('stale','assessment','accepted',{at:NOW-2}),{now:NOW-1}),state);
});

test('empty or malformed state yields only an unavailable diagnostic',()=>{
 for(const state of [undefined,null,{},[],{version:1,scope:'not-a-stored-hash'}])assert.deepEqual(agencyObservationSummary(state,{now:NOW}),{version:1,localOnly:true,available:false,retained:0});
});

test('calling record and summary never mutates source event, scope or earlier state',()=>{
 const original=event('first','assessment','accepted',{thoughtId:'thought:111'}),originalCopy=clone(original),scopeCopy=clone(scope);
 const first=append(undefined,original),before=clone(first),second=append(first,event('second','decision','none'));
 agencyObservationSummary(second,{now:NOW});assert.deepEqual(original,originalCopy);assert.deepEqual(scope,scopeCopy);assert.deepEqual(first,before);assert.notStrictEqual(first.events,second.events);
});
