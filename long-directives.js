import {calendarNow} from './life-memory.js';

const intervalPattern=/^([1-9]\d{0,4})\s*(h|小时|m|min|分钟)$/iu;
const clockPattern=/^(?:[01]\d|2[0-3]):[0-5]\d$/u;
export function normalizeDirectiveTrigger(trigger={}){
  const kind=trigger.kind||'manual', time=String(trigger.time||'').trim();
  if(kind==='manual')return {kind,time:'',note:''};
  if(kind==='daily'&&clockPattern.test(time))return {kind,time,note:''};
  if(kind==='hourly'&&intervalPattern.test(time))return {kind,time,note:''};
  const note=String(trigger.note||time).trim().slice(0,200);
  if(kind==='event'&&note)return {kind,time:'',note};
  throw Error('每天请填 08:30 这样的时刻，间隔请填 6h 或 15m，消息触发请填要匹配的文字');
}

export function directiveOccurrence(item,now,zone){
  const anchor=Number(item.updatedAt||item.createdAt);
  if(!(anchor>0&&now>=anchor))return '';
  const t=item.trigger||{};
  if(t.kind==='hourly'){
    const match=intervalPattern.exec(t.time||'');if(!match)return '';
    const ms=Number(match[1])*(/^(h|小时)$/iu.test(match[2])?3600000:60000);
    const step=Math.floor((now-anchor)/ms);
    return step?'interval:'+step:'';
  }
  if(t.kind!=='daily'||!clockPattern.test(t.time))return '';
  const current=calendarNow(now,zone),created=calendarNow(anchor,zone);
  if(current.clock<t.time||current.day===created.day&&created.clock>t.time)return '';
  return 'daily:'+current.day;
}

function ruleTerms(rule){
  const text=String(rule.name||'')+' '+String(rule.text||'');
  return [...text.matchAll(/[a-z0-9_-]{2,}|[\u3400-\u9fff]{2,}/giu)].flatMap(match=>{
    const word=match[0].toLowerCase();
    return /^[\u3400-\u9fff]{3,}$/u.test(word)?Array.from({length:word.length-1},(_,i)=>word.slice(i,i+2)):[word];
  });
}
const stopTerms=new Set('每次 总是 任何 一直 如果 时候 可以 需要 不要 一个 这个 那个 帮我 注意 怎么 什么 时候 要求'.split(' '));
export function relevantDirectiveHint(items,words=''){
  const said=String(words).toLowerCase();
  const manual=items.filter(d=>!d.trigger?.kind||d.trigger.kind==='manual');
  const ranked=manual.map(d=>{
    const name=String(d.name||'').trim().toLowerCase();
    const hits=[...new Set(ruleTerms(d))].filter(w=>!stopTerms.has(w)&&said.includes(w)).length;
    const standing=/^(?:始终|无论|任何时候|(?:每次|平时|以后|今后)(?:聊天|回复|说话|都)|所有(?:回复|对话)|一直遵守)/u.test(String(d.text||'').trim())||d.always===true;
    return {d,score:name&&said.includes(name)?1000+hits:hits||(standing?0.5:0)};
  }).filter(hit=>hit.score>0).sort((a,b)=>b.score-a.score);
  if(!ranked.length)return '';
  const facts=ranked.slice(0,3).map(({d})=>({name:String(d.name||'').slice(0,40),text:String(d.text||'').slice(0,320),stopWhen:String(d.stopWhen||'').slice(0,100),confirm:!!d.requiresConfirm}));
  return '【当前相关的长期指令】遵守本轮明确要求，有结束条件先核对，需要确认则先询问。'+JSON.stringify(facts);
}

const eventQueueLimit=80;
const finalDirectiveStatuses=new Set(['submitted','presented','dismissed','unknown','failed','cancelled']);
const directiveSlot=context=>JSON.stringify([context.accountId,context.personaId,context.key]);

export function recoverDirectiveRuns(items){
  let recovered=0;
  for(const item of items||[]){
    for(const run of Object.values(item?.runs||{})){
      if(run&&['submitting','presenting'].includes(run.status)){
        run.status='unknown';
        recovered++;
      }
    }
  }
  return recovered;
}

export function advanceDirective(item,context){
  const key=directiveSlot(context),head=item.runs?.[key];
  if(!head||item.enabled===false||head.revision!==(item.updatedAt||0)||
     !finalDirectiveStatuses.has(head.status)||!head.pendingEvents?.length)return head;
  const [first,...rest]=head.pendingEvents;
  const next={key:head.key,accountId:head.accountId,personaId:head.personaId,revision:head.revision,
    stamp:first.stamp,at:first.at,sourceAt:first.sourceAt,status:item.requiresConfirm?'approval':'ready',
    pendingEvents:rest,recentEvents:head.recentEvents||[],overflowCount:head.overflowCount||0};
  item.runs[key]=next;
  return next;
}

export function offerDirective(item,context,stamp,now){
  if(!stamp||item.enabled===false)return null;
  const key=directiveSlot(context),runs=item.runs??={};
  let existing=runs[key];
  const event=stamp.startsWith('event:');
  const sourceAt=context.sourceAt||now,revision=item.updatedAt||0;
  const sameRevision=existing&&existing.revision===revision;
  if(sameRevision){
    if(existing.stamp===stamp)return existing;
    if(event&&((existing.recentEvents||[]).includes(stamp)||existing.pendingEvents?.some(e=>e.stamp===stamp)))return existing;
    if(existing.pendingEvents?.length&&finalDirectiveStatuses.has(existing.status))existing=advanceDirective(item,context);
    if(!finalDirectiveStatuses.has(existing.status)){
      if(!event)return existing;
      const pending=existing.pendingEvents??=[];
      existing.recentEvents=[...(existing.recentEvents||[]),stamp].slice(-160);
      const occurrence={stamp,sourceAt,at:now};
      if(pending.length>=eventQueueLimit){
        existing.overflowCount=(existing.overflowCount||0)+1;
        return {...occurrence,status:'overflow'};
      }
      pending.push(occurrence);
      return {...occurrence,status:'queued'};
    }
  }
  const row={...context,stamp,sourceAt,at:now,revision,status:item.requiresConfirm?'approval':'ready'};
  if(event){
    row.recentEvents=[...(sameRevision?existing.recentEvents||[]:[]),stamp].slice(-160);
    row.overflowCount=sameRevision?existing.overflowCount||0:0;
  }
  runs[key]=row;return row;
}

export async function dispatchDirective(run,{current,save,dispatch}){
  if(run.status!=='ready'||!current())return false;
  run.status='submitting';
  if(!save()){run.status='ready';return false;}
  try{
    const accepted=await dispatch();
    if(accepted===null){run.status='unknown';return false;}
    run.status=accepted?'submitted':'ready';
    return !!accepted;
  }catch{run.status='unknown';return false;}
  finally{save();}
}

