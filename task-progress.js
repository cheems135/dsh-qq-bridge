// Accept service receipts, never a model's prose claim that work is running.
export function serviceTaskEvidence(raw,tool='',now=Date.now(),submissionKey=''){
 const value=raw?.value??raw;if(!value||typeof value!=='object')return null;
 const data=value.data&&typeof value.data==='object'?value.data:value;
 const taskId=String(value.taskId||value.promptId||data.taskId||data.promptId||'').slice(0,160);
 const status=String(value.status||value.state||data.status||data.state||(value.queued===true?'queued':'')).toLowerCase();
 if(!taskId)return null;
 const state=/^(queued|pending|running|processing|waiting|waiting_service|downloading|accepted)$/.test(status)?'waiting':/^(success|succeeded|completed|complete|done|sent)$/.test(status)?'completed':/^(failed|error|cancelled|canceled)$/.test(status)?'failed':'';
 if(!state)return null;
 if((value.ok===false||value.error)&&state!=='failed')return null;
 const deadline=Number(value.deadlineAt||data.deadlineAt);
 return {taskId,tool,state,status,...(submissionKey?{submissionKey}:{}),observedAt:now,deadlineAt:Number.isFinite(deadline)&&deadline>0?deadline:now+15*60000};
}
function latestServiceTasks(job){
 const tasks=new Map();
 for(const step of job.steps||[]){
  const receipt=step.evidence?.serviceTask;
  if(!receipt?.taskId)continue;
  const prior=tasks.get(receipt.taskId);
  if(prior&&(prior.observedAt>receipt.observedAt||prior.state!=='waiting'&&receipt.state==='waiting'))continue;
  tasks.set(receipt.taskId,{...receipt,submissionKey:prior?.submissionKey||receipt.submissionKey||''});
 }
 return [...tasks.values()];
}

export function unresolvedServiceFailure(job){
 const tasks=latestServiceTasks(job);
 return tasks.find(t=>t.state==='failed'&&!tasks.some(other=>other.state==='completed'&&other.submissionKey&&
  other.submissionKey===t.submissionKey&&other.observedAt>=t.observedAt))||null;
}

export function latestTaskWait(job,now=Date.now()){
 const pending=latestServiceTasks(job).filter(t=>t.state==='waiting').sort((a,b)=>a.observedAt-b.observedAt);
 return pending.length?{...pending[0],expired:now>=pending[0].deadlineAt}:null;
}
