import {createHash} from 'node:crypto';

// Local host diagnostics only. A label records what the host observed; it is
// not a claim about consciousness, intent, delivery or task completion.
const DAY=86400000,WINDOW=14*DAY,MAX_EVENTS=200;
export const AGENCY_OBSERVATION_STAGES=Object.freeze(['assessment','decision','attempt','result']);
export const AGENCY_OBSERVATION_OUTCOMES=Object.freeze(['omitted','accepted','unchanged','rejected','none','acted','gated','admitted','observed']);
export const AGENCY_OBSERVATION_REASONS=Object.freeze([
  'unspecified','unknown','none-selected','missing-focus','invalid-focus','stale-context','invalid-source','unchanged',
  'attempt-pending','result-review-required','objective-already-completed','activity-unavailable','activity-budget-or-window',
  'activity-already-pending','current-activity-priority','invalid-intent','activity-not-planned','model-format','unsupported',
  'model-omitted','model-error','source-missing','stale-revision','stale-observation','new-incoming','disabled','paused','offline',
  'quiet-hours','busy','budget','cooldown','permission','no-interest','no-new-material','task-pending','user-priority',
  'awaiting-verification','result-verified','task-complete','task-failed','cancelled','scope-changed',
]);
const pairs={assessment:new Set(['omitted','accepted','unchanged','rejected','gated']),decision:new Set(['none','acted','gated','rejected']),attempt:new Set(['admitted','gated','rejected']),result:new Set(['observed','unchanged','rejected','gated'])};
const aliases={assessment_omitted:['assessment','omitted'],assessment_accepted:['assessment','accepted'],assessment_unchanged:['assessment','unchanged'],assessment_rejected:['assessment','rejected'],decision_none:['decision','none'],decision_acted:['decision','acted'],attempt_admitted:['attempt','admitted'],result_observed:['result','observed']};
const array=value=>Array.isArray(value)?value:[];
const finite=value=>typeof value==='number'&&Number.isFinite(value);
const validTime=value=>Number.isSafeInteger(value)&&value>0&&value<=8640000000000000;
const hash=value=>createHash('sha256').update(value).digest('hex').slice(0,32);
const rawId=value=>typeof value==='string'&&value.length>0&&value.length<=500&&/^[A-Za-z0-9:._@/\-]+$/.test(value);
const storedId=value=>typeof value==='string'&&/^obs:[a-f0-9]{32}$/.test(value);
const storedRef=value=>typeof value==='string'&&/^ref:[a-f0-9]{32}$/.test(value);
const reasonSet=new Set(AGENCY_OBSERVATION_REASONS);
const compare=(a,b)=>a.at-b.at||a.eventId.localeCompare(b.eventId);

function scopeId(scope){
  if(typeof scope==='string')return rawId(scope)?hash('scope:'+scope):null;
  if(!scope||typeof scope!=='object'||Array.isArray(scope))return null;
  const {accountId,personaId}=scope,key=scope.key??scope.chat,epoch=scope.epoch??'',floor=scope.floor??0;
  if(typeof accountId!=='string'||accountId.length>100||accountId!==''&&!rawId(accountId)||!rawId(personaId)||typeof key!=='string'||!/^((private|group):\d{5,20}|companion:desktop)$/.test(key)||typeof epoch!=='string'||epoch.length>200||epoch!==''&&!rawId(epoch)||!finite(floor)||floor<0)return null;
  return hash(JSON.stringify([accountId,personaId,key,epoch,floor]));
}

function normalizeEvent(value,now,{stored=false}={}){
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const alias=typeof value.outcome==='string'&&Object.hasOwn(aliases,value.outcome)?aliases[value.outcome]:null,stage=value.stage??alias?.[0],outcome=alias?.[1]??value.outcome;
  if(typeof stage!=='string'||typeof outcome!=='string'||!Object.hasOwn(pairs,stage)||!pairs[stage].has(outcome)||alias&&stage!==alias[0])return null;
  const at=value.at===undefined&&!stored?now:value.at;
  if(!validTime(at)||at>now||at<now-WINDOW)return null;
  if(!(stored?storedId(value.eventId):rawId(value.eventId)))return null;
  if(value.reason!==undefined&&typeof value.reason!=='string')return null;
  const reason=value.reason===undefined?'unspecified':reasonSet.has(value.reason)?value.reason:'unknown';
  const event={eventId:stored?value.eventId:'obs:'+hash(value.eventId),stage,outcome,reason,at};
  for(const key of ['thoughtId','attemptId','jobId']){
    if(value[key]===undefined)continue;
    if(!(stored?storedRef(value[key]):rawId(value[key])))return null;
    // Hash every association, including already structured thought IDs. The
    // same original ID always has the same opaque reference across stages.
    event[key]=stored?value[key]:'ref:'+hash(value[key]);
  }
  return event;
}

function validCutoff(value){return value&&validTime(value.at)&&storedId(value.eventId)?{at:value.at,eventId:value.eventId}:null;}
function retainedState(previous,id,now){
  const same=previous?.version===1&&previous.scope===id,seen=new Set(),cutoff=same?validCutoff(previous.prunedThrough):null;
  const events=(same?array(previous.events):[]).flatMap(raw=>{const row=normalizeEvent(raw,now,{stored:true});if(!row||seen.has(row.eventId)||cutoff&&compare(row,cutoff)<=0)return [];seen.add(row.eventId);return [row];}).sort(compare);
  return {version:1,scope:id,updatedAt:same&&validTime(previous.updatedAt)&&previous.updatedAt<=now?previous.updatedAt:0,events,prunedThrough:cutoff};
}

/**
 * Pure append of a HOST-confirmed event, not a model-authored report.
 * scope: interaction scope hash, or {accountId,personaId,key,epoch,floor}.
 * event: {eventId,stage,outcome,reason?,at?,thoughtId?,attemptId?,jobId?}.
 * Canonical stage/outcome pairs are exported above. Full outcome aliases such
 * as assessment_accepted are accepted as input, but never stored verbatim.
 * Unknown reason strings become 'unknown'; every other unlisted field is
 * discarded. All event and association identifiers are opaque stable hashes.
 * Invalid input returns previous exactly; no object is mutated. At most 200
 * events within 14 days survive. A pruning watermark rejects old replays that
 * have already left the retained window, without an unbounded seen-ID set.
 */
export function recordAgencyObservation(previous,event,{scope,now=Date.now()}={}){
  const id=scopeId(scope);
  if(!id||!validTime(now))return previous;
  const normalized=normalizeEvent(event,now);
  if(!normalized)return previous;
  if(previous?.scope===id&&positiveUpdated(previous)>now)return previous;
  const state=retainedState(previous,id,now);
  if(!state.events.some(row=>row.eventId===normalized.eventId)&&(!state.prunedThrough||compare(normalized,state.prunedThrough)>0))state.events.push(normalized);
  state.events.sort(compare);
  if(state.events.length>MAX_EVENTS){const removed=state.events.splice(0,state.events.length-MAX_EVENTS);const cutoff=removed.at(-1);if(!state.prunedThrough||compare(cutoff,state.prunedThrough)>0)state.prunedThrough={at:cutoff.at,eventId:cutoff.eventId};}
  state.updatedAt=Math.max(state.updatedAt,...state.events.map(row=>row.at),0);
  return state;
}
const positiveUpdated=value=>validTime(value?.updatedAt)?value.updatedAt:0;

/** Aggregate-only local diagnostics: no raw events, IDs, messages, reasoning,
 * relationship appraisals, model content, file paths or credentials are emitted.
 * The optional clock permits deterministic mock tests; ordinary callers omit it.
 */
export function agencyObservationSummary(state,{now=Date.now()}={}){
  if(state?.version!==1||typeof state.scope!=='string'||!/^[a-f0-9]{32}$/.test(state.scope)||!validTime(now))return {version:1,localOnly:true,available:false,retained:0};
  const retained=retainedState(state,state.scope,now).events.slice(-MAX_EVENTS);
  const counts=Object.fromEntries(AGENCY_OBSERVATION_OUTCOMES.map(name=>[name,0]));
  const stages=Object.fromEntries(AGENCY_OBSERVATION_STAGES.map(name=>[name,0])),reasons={};
  for(const event of retained){counts[event.outcome]++;stages[event.stage]++;reasons[event.reason]=(reasons[event.reason]||0)+1;}
  return {version:1,localOnly:true,available:true,windowDays:14,maxEvents:MAX_EVENTS,retained:retained.length,from:retained[0]?.at||0,to:retained.at(-1)?.at||0,counts,stages,reasons,
    quiet:{modelChoseNone:retained.filter(e=>e.stage==='decision'&&e.outcome==='none').length,hostGated:counts.gated},
    progress:{attemptsAdmitted:counts.admitted,resultsObserved:counts.observed},
    notes:['只统计保留窗口内由宿主记录的事件，不是全部历史。','省略状态更新不等于没有思考；选择安静与宿主条件拦截分别统计。','活动接纳与观察到结果分别统计，均不自动证明目标完成、已发送或已读。']};
}
