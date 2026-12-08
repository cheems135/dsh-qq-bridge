import {createHash} from 'node:crypto';
import {applyInteractionAssessment,continuityState,restingThoughtEvidence,RESTING_THOUGHT_RULE} from './interaction-continuity.js';
const DAY=86400000;
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0,24);
const list=v=>Array.isArray(v)?v:[];
const text=(v,n=240)=>typeof v==='string'?v.trim().slice(0,n):'';
const validId=v=>typeof v==='string'&&v.length>0&&v.length<=200;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const TERMINAL=new Set(['completed','failed','unsupported','cancelled','ended']);
const PENDING=new Set(['admitted','planned','queued','running','participating','waiting_user','needs_reconcile','paused','interrupted','incomplete','awaiting-evidence']);
export const PROJECT_DECISION_RULE='【具体念头与行动闭环】先选在意的具体问题，再选行动。私下探索必须提供focus:{thoughtId:"已有念头编号"}，或focus:{topic:"新的具体问题",why:"为什么在意",sourceIds:["实际提供的来源id"],horizon:"recent或project"}，不能只选工具后补一个空泛理由。新兴趣可以来自自己的已有偏好(self来源)，不冒称看过或做过。行动前看该念头已有尝试与结果，已有任务未完成先保留它，不另起同目标任务。对新结果先形成简短可修订的认识，可在interactionAssessment.projectReviews中写[{thoughtId,attemptId,resultId,change:"这次结果怎样改变判断",next:"下一步或放下条件"}]；三个id必须逐字来自本轮真实尝试记录。评价是自己的暂时理解，不是新增事实，不意味着工具任务已完成。已完成目标不重复执行；要继续须有不同的具体下一步，不以换标题重做。没有值得做的事可none，状态不变可省略更新。';

export function prepareProjectFocus(value,focus,snapshot,{goal=''}={}){
  const current=continuityState(value,snapshot);
  if(!snapshot||!focus||typeof focus!=='object'||Array.isArray(focus))return {ok:false,reason:'missing-focus'};
  const existing=focus.thoughtId?current.thoughts.find(t=>t.id===focus.thoughtId):null;
  if(focus.thoughtId&&(!existing||!['active','resting'].includes(existing.status)))return {ok:false,reason:'invalid-focus'};
  const raw=existing?{...existing,status:'active'}:{topic:focus.topic,why:focus.why,next:text(goal,220),status:'active',horizon:focus.horizon||'recent',sourceIds:focus.sourceIds};
  const result=applyInteractionAssessment(current,{thoughts:[raw]},snapshot,{expectedRevision:current.revision});
  const thought=existing?result.state.thoughts.find(t=>t.id===existing.id):result.accepted?result.state.thoughts.find(t=>t.topic===text(focus.topic,160)):null;
  if(!thought)return {ok:false,reason:'invalid-focus'};
  return {ok:true,state:result.state,thought,changed:result.accepted};
}

export function projectLoopState(value,scope,now=Date.now()){
  if(!scope)return {version:1,scope:'',attempts:[],reviews:[]};
  const sameScope=value?.scope===scope;
  const attempts=sameScope?list(value.attempts).filter(a=>a&&validId(a.id)&&validId(a.thoughtId)&&Number(a.at)<=now&&now-Number(a.updatedAt||a.at)<=90*DAY).slice(-48).map(a=>({...a})):[];
  const allowed=new Set(attempts.map(a=>a.id));
  const reviews=sameScope?list(value.reviews).filter(r=>allowed.has(r.attemptId)&&Number(r.at)<=now&&now-Number(r.at)<=90*DAY).slice(-48).map(r=>({...r})):[];
  return {version:1,scope,attempts,reviews};
}

export function planProjectAttempt(value,thought,{scope,goal,now=Date.now()}={}){
  const state=projectLoopState(value,scope,now),target=text(goal,2000);
  if(!validId(scope))return {ok:false,state,reason:'invalid-scope'};
  if(!thought||!validId(thought.id)||thought.status!=='active'||!target)return {ok:false,state,reason:'focus-not-active'};
  const own=state.attempts.filter(a=>a.thoughtId===thought.id);
  const pending=own.find(a=>PENDING.has(a.status));
  if(pending)return {ok:false,state,reason:'attempt-pending',attemptId:pending.id,jobId:pending.jobId||''};
  const unreviewed=own.find(a=>a.result&&!state.reviews.some(r=>r.attemptId===a.id&&r.resultId===a.result.id));
  if(unreviewed)return {ok:false,state,reason:'result-review-required',attemptId:unreviewed.id};
  const goalKey=hash(target.normalize('NFKC').replace(/[\p{P}\p{S}\s]/gu,''));
  if(own.some(a=>a.goalKey===goalKey&&a.status==='completed'))return {ok:false,state,reason:'objective-already-completed'};
  const id='attempt:'+hash([scope,thought.id,goalKey,now,own.length]);
  const attempt={id,thoughtId:thought.id,thoughtRevision:hash([thought.topic,thought.why,thought.next,thought.status]),at:now,updatedAt:now,goal:target,goalKey,status:'admitted',jobId:'',result:null};
  state.attempts=[...state.attempts,attempt].slice(-48);
  return {ok:true,state,attempt,link:{scope,thoughtId:thought.id,attemptId:id}};
}

// This accepts only the host's actual execution ledger, never model output.
export function syncProjectAttempts(value,jobs,{scope,now=Date.now(),thoughts=[]}={}){
  const state=projectLoopState(value,scope,now);let changed=false;
  // Recover the narrow crash window after the calendar saved its host-issued
  // link but before the companion state saved the same attempt. This only
  // reconstructs history from a real job; it never dispatches or resumes work.
  const known=new Map(list(thoughts).map(t=>[t.id,t]));
  for(const job of list(jobs)){
    const link=normalizeProjectLink(job?.scene?.projectLink),at=Number(job?.at);
    if(!link||link.scope!==scope||!known.has(link.thoughtId)||!validId(job.id)||!Number.isFinite(at)||at<=0||at>now||now-at>90*DAY||state.attempts.some(a=>a.id===link.attemptId))continue;
    if(list(jobs).filter(j=>j?.scene?.projectLink?.scope===scope&&j.scene.projectLink.attemptId===link.attemptId).length!==1)continue;
    const thought=known.get(link.thoughtId),goal=text(job.scene.intent||job.scene.goal,2000);
    state.attempts.push({id:link.attemptId,thoughtId:thought.id,thoughtRevision:hash([thought.topic,thought.why,thought.next,thought.status]),at,updatedAt:at,goal,goalKey:hash(goal.normalize('NFKC').replace(/[\p{P}\p{S}\s]/gu,'')),status:'admitted',jobId:job.id,result:null,recovered:true});changed=true;
  }
  state.attempts=state.attempts.slice(-48);
  for(const attempt of state.attempts){
    const candidates=list(jobs).filter(j=>j?.scene?.projectLink?.scope===scope&&j.scene.projectLink.attemptId===attempt.id&&j.scene.projectLink.thoughtId===attempt.thoughtId&&(!attempt.jobId||j.id===attempt.jobId));
    const unique=[...new Map(candidates.map(j=>[j.id,j])).values()];if(unique.length!==1)continue;
    const job=unique[0];
    if(!validId(job.id)||Number(job.at)>now||Number(job.endedAt)>now||Number(job.updatedAt)>now)continue;
    const evidence=list(job.evidence).filter(e=>e?.ok===true&&e.substantive===true&&Number(e.at)>=attempt.at&&Number(e.at)<=now).slice(-3);
    const unknown=list(job.steps).some(s=>!s.idempotent&&['started','unknown'].includes(s.status));
    let status=String(job.status||'planned');
    if(unknown)status='needs_reconcile';
    else if(status==='completed'&&(!evidence.length||job.actuallyCompleted!==true))status='awaiting-evidence';
    const at=Math.max(attempt.at,...[job.at,job.updatedAt,job.endedAt,job.checkpoint?.at,job.lastDispatchAt,...evidence.map(e=>e.at),...list(job.steps).map(s=>s.checkedAt)].map(Number).filter(t=>Number.isFinite(t)&&t<=now));
    if(at<Number(attempt.updatedAt||0)||at===Number(attempt.updatedAt||0)&&TERMINAL.has(attempt.status)&&!TERMINAL.has(status)&&status!=='needs_reconcile')continue;
    const result=(TERMINAL.has(status)||evidence.length)?{
      id:'result:'+hash([job.id,status,evidence.map(e=>[e.tool,e.file,e.sha256,e.url,e.coverage,e.at])]),
      at,status,complete:status==='completed'&&evidence.length>0&&!unknown,
      coverage:evidence.map(e=>text(e.coverage||e.tool,300)).join('；').slice(0,900),
      note:TERMINAL.has(status)?text(job.note||job.reason,240):'',
      evidenceCount:evidence.length,
    }:null;
    const next={...attempt,jobId:job.id,status,result};
    if(!same({...attempt,updatedAt:0},{...next,updatedAt:0})){Object.assign(attempt,next,{updatedAt:at});changed=true;}
  }
  return {state,changed};
}

export function applyProjectReviews(value,reviews,{scope,thoughts=[],now=Date.now()}={}){
  const state=projectLoopState(value,scope,now),known=new Set(list(thoughts).map(t=>t.id));let accepted=0;
  for(const raw of list(reviews).slice(0,2)){
    if(!raw||!known.has(raw.thoughtId)||!text(raw.change)||!text(raw.next))continue;
    const attempt=state.attempts.find(a=>a.id===raw.attemptId&&a.thoughtId===raw.thoughtId&&a.result?.id===raw.resultId);
    if(!attempt)continue;
    const row={id:'review:'+hash([raw.attemptId,raw.resultId,text(raw.change),text(raw.next)]),thoughtId:raw.thoughtId,attemptId:raw.attemptId,resultId:raw.resultId,at:now,change:text(raw.change),next:text(raw.next),provisional:true};
    if(state.reviews.some(r=>r.id===row.id))continue;
    state.reviews=[...state.reviews.filter(r=>!(r.attemptId===row.attemptId&&r.resultId===row.resultId)),row].slice(-48);accepted++;
  }
  return {state,accepted};
}

export function projectLoopContext(value,thoughts,{scope,now=Date.now(),compact=false,snapshot}={}){
  const state=projectLoopState(value,scope,now),known=new Set(list(thoughts).map(t=>t.id));
  const attempts=state.attempts.filter(a=>known.has(a.thoughtId)).slice(-8).map(a=>({id:a.id,thoughtId:a.thoughtId,jobId:a.jobId,status:a.status,goal:text(a.goal,360),result:a.result,review:state.reviews.findLast(r=>r.attemptId===a.id&&r.resultId===a.result?.id)||null}));
  const options=list(thoughts).filter(t=>t.status==='active'||t.status==='resting').map(t=>{
    const reconsiderOn=restingThoughtEvidence(t,snapshot?.scope===scope?snapshot:null).map(f=>({id:f.id,kind:f.kind,text:text(f.text,compact?96:160),...(f.complete===true?{complete:true}:{})}));
    return {thoughtId:t.id,topic:t.topic,why:t.why,next:t.next,status:t.status,horizon:t.horizon||'recent',pending:state.attempts.some(a=>a.thoughtId===t.id&&PENDING.has(a.status)),needsReview:state.attempts.some(a=>a.thoughtId===t.id&&a.result&&!state.reviews.some(r=>r.attemptId===a.id&&r.resultId===a.result.id)),...(reconsiderOn.length?{reconsiderOn}:{})};
  }).sort((a,b)=>Number(b.needsReview)-Number(a.needsReview)||Number(a.pending)-Number(b.pending)||Number(!!b.reconsiderOn)-Number(!!a.reconsiderOn)).slice(0,compact?4:8);
  return {options:compact?options.map(o=>({...o,why:text(o.why,100),next:text(o.next,120)})):options,attempts:compact?attempts.slice(-3).map(a=>({...a,goal:text(a.goal,160),result:a.result?{...a.result,coverage:text(a.result.coverage,200),note:text(a.result.note,100)}:null})):attempts,note:'实际任务记录不等于用户已读；review是角色的暂时判断，不是执行证据。任务待核对时不重放，已有结果先理解再决定下一步。'+(options.some(o=>o.reconsiderOn)?RESTING_THOUGHT_RULE:'')};
}

export function normalizeProjectLink(value){
  if(!value||!['scope','thoughtId','attemptId'].every(k=>validId(value[k])))return null;
  return {scope:value.scope,thoughtId:value.thoughtId,attemptId:value.attemptId};
}
