// Private, descriptive statistics over host-projected interaction facts.
// This module never reads message text and never decides when to send a message.
const DAY=86400000,MAX_AGE=30*DAY,MAX_SAMPLES=32,MAX_SOURCES=64;
const array=value=>Array.isArray(value)?value:[];
const finite=value=>typeof value==='number'&&Number.isFinite(value);
const positive=value=>Number.isSafeInteger(value)&&value>0&&value<=8640000000000000;
const opaque=value=>typeof value==='string'&&value.length>0&&value.length<=200&&/^[A-Za-z0-9:._-]+$/.test(value);
const messageId=(value,prefix)=>typeof value==='string'&&new RegExp('^'+prefix+':-?[0-9]{1,24}$').test(value)&&!new RegExp('^'+prefix+':-?0+$').test(value);
const dayAt=at=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(at));
const validSnapshot=s=>s&&opaque(s.scope)&&typeof s.accountId==='string'&&/^private:\d{5,20}$/.test(s.chat||'')&&positive(s.at)&&finite(s.floor)&&s.floor>=0&&s.floor<=s.at&&Array.isArray(s.allFacts);
const sourceList=value=>Array.isArray(value)&&value.length>0&&value.length<=MAX_SOURCES&&value.every(id=>messageId(id,'out'))&&new Set(value).size===value.length?value.slice():null;
const quantile=(sorted,p)=>{const position=(sorted.length-1)*p,index=Math.floor(position),fraction=position-index;return Math.round(sorted[index]+fraction*((sorted[index+1]??sorted[index])-sorted[index]));};

function cleanSample(raw,{now,floor,invalid}){
  const outgoingIds=sourceList(raw?.outgoingIds);
  if(!raw||!opaque(raw.exchangeId)||!raw.exchangeId.startsWith('exchange:')||!outgoingIds||!messageId(raw.incomingId,'in'))return null;
  const {firstSentAt,lastSentAt,incomingAt}=raw;
  if(![firstSentAt,lastSentAt,incomingAt].every(positive)||firstSentAt>lastSentAt||lastSentAt>=incomingAt||firstSentAt<=floor||firstSentAt<now-MAX_AGE||incomingAt>now)return null;
  if([raw.exchangeId,raw.incomingId,...outgoingIds].some(id=>invalid.has(id)))return null;
  return {exchangeId:raw.exchangeId,outgoingIds,incomingId:raw.incomingId,firstSentAt,lastSentAt,incomingAt,delayMs:incomingAt-lastSentAt,day:dayAt(incomingAt)};
}

function statistics(samples){
  const values=samples.map(s=>s.delayMs).sort((a,b)=>a-b),dayCount=new Set(samples.map(s=>s.day)).size,supported=values.length>=3&&dayCount>=2;
  return {count:values.length,dayCount,supported,...(supported?{p25Ms:quantile(values,.25),medianMs:quantile(values,.5),p75Ms:quantile(values,.75)}:{})};
}

function projectedFacts(snapshot){
  const map=new Map(),conflicts=new Set();
  for(const raw of snapshot.allFacts){
    if(!raw||!opaque(raw.id)||raw.scope!==undefined&&raw.scope!==snapshot.scope||raw.accountId!==undefined&&raw.accountId!==snapshot.accountId||raw.chat!==undefined&&raw.chat!==snapshot.chat)continue;
    let row;
    if(raw.kind==='incoming'&&messageId(raw.id,'in')&&positive(raw.at))row={id:raw.id,kind:raw.kind,at:raw.at};
    if(raw.kind==='outgoing'&&messageId(raw.id,'out')&&positive(raw.at))row={id:raw.id,kind:raw.kind,at:raw.at};
    if(['returned','unanswered'].includes(raw.kind)&&raw.id.startsWith('exchange:'))row={id:raw.id,kind:raw.kind,at:raw.at,returnedAt:raw.returnedAt,sourceIds:sourceList(raw.sourceIds),messageCount:raw.messageCount};
    if(!row)continue;
    if(map.has(row.id)&&JSON.stringify(map.get(row.id))!==JSON.stringify(row)){map.delete(row.id);conflicts.add(row.id);continue;}
    if(!conflicts.has(row.id))map.set(row.id,row);
  }
  return {map,conflicts};
}

/**
 * Input: the current private interactionSnapshot (allFacts, scope, accountId,
 * chat, at, floor, invalidSourceIds). Its scope already binds persona/epoch.
 * Optional timelineComplete:false or coverage.complete:false suppresses new
 * samples. Otherwise samples describe corroborated *observed record segments*,
 * not a guarantee that the host has every historical QQ event.
 *
 * One returned exchange contributes one interval, from its LAST accepted send
 * to the next observed incoming event. It is not a read receipt or proof of a
 * reply to that content. Open/incomplete segments never become zero intervals.
 * Stored source IDs/timestamps allow deduplication, correction and withdrawal;
 * message text, media type and inferred user habits are never stored.
 * Invalid input returns null; stale same-scope input returns the prior state.
 */
export function updateRelationshipRhythm(previous,snapshot){
  if(!validSnapshot(snapshot))return null;
  const same=previous?.version===1&&previous.scope===snapshot.scope&&previous.accountId===snapshot.accountId&&previous.chat===snapshot.chat&&previous.floor===snapshot.floor;
  if(same&&positive(previous.updatedAt)&&snapshot.at<previous.updatedAt)return previous;
  const invalid=new Set(array(snapshot.invalidSourceIds).filter(opaque));
  const {map,conflicts}=projectedFacts(snapshot);
  for(const id of conflicts)invalid.add(id);
  const bounds={now:snapshot.at,floor:snapshot.floor,invalid};
  const samples=new Map();
  for(const raw of same?array(previous.samples):[]){const sample=cleanSample(raw,bounds);if(sample)samples.set(sample.exchangeId,sample);}
  // Present contradictory evidence invalidates an old interval even if the
  // current display no longer contains enough history to build its replacement.
  for(const [id,sample] of samples){
    const exchange=map.get(id),input=map.get(sample.incomingId);
    if(exchange&&(exchange.kind!=='returned'||exchange.returnedAt!==sample.incomingAt||!exchange.sourceIds||JSON.stringify([...exchange.sourceIds].sort())!==JSON.stringify([...sample.outgoingIds].sort()))){samples.delete(id);continue;}
    if(input&&input.at!==sample.incomingAt){samples.delete(id);continue;}
    const known=sample.outgoingIds.map(source=>map.get(source)).filter(Boolean);
    if(known.some(row=>row.at<sample.firstSentAt||row.at>sample.lastSentAt)||known.length===sample.outgoingIds.length&&(Math.min(...known.map(r=>r.at))!==sample.firstSentAt||Math.max(...known.map(r=>r.at))!==sample.lastSentAt))samples.delete(id);
  }
  const complete=snapshot.timelineComplete!==false&&snapshot.coverage?.complete!==false;
  let incomplete=0,open=0;
  const timeline=[...map.values()].filter(row=>['incoming','outgoing'].includes(row.kind)&&row.at>snapshot.floor&&row.at<=snapshot.at&&!invalid.has(row.id)).sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id));
  for(const exchange of [...map.values()].filter(row=>['returned','unanswered'].includes(row.kind))){
    if(exchange.kind==='unanswered'){open++;continue;}
    if(!complete){incomplete++;continue;}
    const refs=exchange.sourceIds;
    if(invalid.has(exchange.id)||!refs||refs.some(id=>invalid.has(id))||!positive(exchange.returnedAt)||!positive(exchange.at)||!Number.isInteger(exchange.messageCount)||exchange.messageCount!==refs.length){incomplete++;continue;}
    const outgoing=refs.map(id=>map.get(id));
    if(outgoing.some(row=>row?.kind!=='outgoing')){incomplete++;continue;}
    const firstSentAt=Math.min(...outgoing.map(row=>row.at)),lastSentAt=Math.max(...outgoing.map(row=>row.at));
    const after=timeline.filter(row=>row.kind==='incoming'&&row.at>lastSentAt),next=after[0];
    // Same-millisecond incoming/outgoing order is unknown, not zero latency.
    const ambiguous=timeline.some(row=>row.kind==='incoming'&&row.at>=firstSentAt&&row.at<=lastSentAt)||next&&after.filter(row=>row.at===next.at).length!==1;
    const missingOutgoing=timeline.some(row=>row.kind==='outgoing'&&row.at>=firstSentAt&&row.at<exchange.returnedAt&&!refs.includes(row.id));
    if(firstSentAt!==exchange.at||!next||next.at!==exchange.returnedAt||ambiguous||missingOutgoing){incomplete++;continue;}
    const sample=cleanSample({exchangeId:exchange.id,outgoingIds:refs,incomingId:next.id,firstSentAt,lastSentAt,incomingAt:next.at},bounds);
    if(sample)samples.set(sample.exchangeId,sample);else incomplete++;
  }
  const retained=[...samples.values()].sort((a,b)=>a.incomingAt-b.incomingAt||a.exchangeId.localeCompare(b.exchangeId)).slice(-MAX_SAMPLES);
  return {version:1,scope:snapshot.scope,accountId:snapshot.accountId,chat:snapshot.chat,floor:snapshot.floor,updatedAt:snapshot.at,samples:retained,stats:statistics(retained),coverage:{kind:'corroborated-observed-segments',currentIncomplete:!complete||incomplete>0,incompleteSegments:incomplete,openSegments:open},limits:{maxSamples:MAX_SAMPLES,days:30},anchor:'last-send-to-next-observed-incoming',dayTimeZone:'Asia/Shanghai'};
}

/** Read-only private prompt context. No send frequency, deadline, obligation,
 * emotion delta, media preference or sleep/busy schedule is inferred here. */
export function relationshipRhythmContext(state,{now=Date.now()}={}){
  if(state?.version!==1||!positive(now)||!/^private:\d{5,20}$/.test(state.chat||'')||!finite(state.floor))return '';
  const samples=array(state.samples).map(row=>cleanSample(row,{now,floor:state.floor,invalid:new Set()})).filter(Boolean).sort((a,b)=>a.incomingAt-b.incomingAt).slice(-MAX_SAMPLES),stats=statistics(samples);
  if(!samples.length)return '';
  if(!stats.supported)return '【本会话节奏资料】目前仅有'+stats.count+'个可核对的已结束交流片段，覆盖'+stats.dayCount+'个日期；样本不足，不据此形成稳定习惯或回复期待。';
  const minutes=value=>Math.round(value/6000)/10;
  const values={samples:stats.count,days:stats.dayCount,p25Minutes:minutes(stats.p25Ms),medianMinutes:minutes(stats.medianMs),p75Minutes:minutes(stats.p75Ms)};
  return '【本会话节奏事实，仅作资料】近30天保留的可核对片段：'+JSON.stringify(values)+'。间隔从每段最后一次平台已接收的发送，到记录中下一条实际入站消息；不代表针对该内容的回复、收到或已读，未回复原因未知。未结束或不完整的片段未当作零计入，记录以外可能有缺口；'+(state.coverage?.currentIncomplete?'当前时间线另有不完整部分。':'')+'这些有限历史样本不是稳定作息、回复义务、等待期限或发送频率指令，也不据此改变情绪。';
}
