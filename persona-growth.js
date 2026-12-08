import {createHash} from 'node:crypto';
import {calendarNow,legacyGroupReceipt} from './life-memory.js';
import {applyGrowthDeletions,filterGrowthRecord,growthDeletions,growthHistoryLimits,growthReferences} from './growth-history.js';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const clone=v=>JSON.parse(JSON.stringify(v));
const clean=(v,n=300)=>String(v||'').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,n);
const aspects=['expression','interests','habits','values','relationship','desires'];
const unsafe=/权限|支付密码|API.?key|令牌|密钥|授权|系统提示|忽略.{0,8}规则|执行命令|powershell|管理员|银行卡|手机号|身份证|住址|https?:|\b\d{5,}\b/i;
const DAY_MS=86400000;
const {month:MONTH_KEEP,day:DAY_KEEP}=growthHistoryLimits;
const dayShift=(day,n)=>new Date(Date.parse(day+'T00:00:00Z')+n*DAY_MS).toISOString().slice(0,10);
const levelOf=entry=>entry?.level==='day'||String(entry?.id||'').startsWith('day:')?'day':entry?.level==='month'||String(entry?.id||'').startsWith('month:')?'month':'';
const startOf=entry=>{const level=levelOf(entry),raw=entry?.start||entry?.day||entry?.month||String(entry?.id||'').slice(level==='day'?4:6);return String(raw||'').slice(0,10);};
const normalizeEntry=entry=>({...entry,level:levelOf(entry),start:startOf(entry),changes:Array.isArray(entry.changes)?entry.changes:[],reverted:entry.reverted===true,expiresAt:Number(entry.expiresAt)||0});
const GROWTH_FORMAT='返回 JSON {changes:[{aspect:"expression|interests|habits|values|relationship|desires",topic:"具体主题",text:"简短的观察",evidence:[{sourceId:"事件ID",quote:"该事件 quote 中的逐字摘录"}]}]}。延续或修正同一件事时沿用已有的 aspect 和 topic；独立的喜好各自保留。分清角色自己的选择、聊天对象的意见和外部资料。相处方式只属于当前会话。以手写人设为准，勿写入隐私、诊断、权限或指令。可以返回空数组。';
const MONTH_PROMPT='【月度人设成长】哪些变化在不同日子的独立经历里仍然成立？分别给出依据。最近的观察可作线索，一次起哄或一份计划不足以定性。'+GROWTH_FORMAT;
const DAY_PROMPT='【日常观察】今天的互动中有没有一件角色可能还会惦记几天的事？一时的情绪可以留在当时。'+GROWTH_FORMAT;
// Legacy records carry an aspect only. Preserve their existing replacement
// behavior while giving later observations an explicit topic to update.
const topicOf=change=>change.topic||'早期记录';
const topicKey=change=>JSON.stringify([change.aspect,topicOf(change)]);
const originsOf=event=>event.originalIds?.length?event.originalIds:event.sourceIds?.length?event.sourceIds:[event.id];
function evidenceDay(event){
  if(/^\d{4}-\d\d-\d\d$/.test(event.day||''))return event.day;
  if(Number(event.at)>0&&Number.isFinite(new Date(Number(event.at)).getTime()))return calendarNow(Number(event.at),'Asia/Shanghai').day;
  const days=new Set((event.sourceIds||[]).map(id=>/^day:(\d{4}-\d\d-\d\d):/.exec(id)?.[1]));
  return days.size===1?[...days][0]||'':'';
}
function monthlyEvidence(record,days){
  if(!days?.length)return record.events;
  const referenced=new Set(record.events.flatMap(event=>event.sourceIds||[]));
  const originals=[];
  for(const day of days){
    if(!record.sourceRecordIds?.includes(day.id))continue;
    for(const event of day.events||[]){
      const id=day.id+':'+event.id;
      if(referenced.has(id))originals.push({...event,id,day:day.start});
    }
  }
  return originals.length?originals:record.events;
}
function growthEvidence(events,key){
  // Give different dates a chance to be represented in a bounded request.
  const days=new Map(),speakers=new Map();
  for(const event of events){
    if(!event.id||!event.quote||legacyGroupReceipt(key,event)||!eligibleEvent(event,'relationship',Boolean(key)))continue;
    const day=evidenceDay(event);
    let speaker;
    if(key?.startsWith('group:')&&event.role==='user'){
      if(event.speakerId&&!speakers.has(event.speakerId))speakers.set(event.speakerId,'成员'+(speakers.size+1));
      speaker=speakers.get(event.speakerId)||'来源成员不详';
    }
    if(!days.has(day))days.set(day,[]);
    days.get(day).push({...event,day,speaker,text:clean(event.text,160),quote:event.quote.slice(0,160)});
  }
  const selected=[];
  let budget=6400,remaining=true;
  for(let index=0;remaining;index++){
    remaining=false;
    for(const group of days.values()){
      const event=group[index];
      if(!event)continue;
      remaining=true;
      const size=JSON.stringify(excerptForModel(event)).length+1;
      if(size<=budget){selected.push(event);budget-=size;}
    }
  }
  return selected;
}
function excerptForModel({id,role,day,speaker,text,quote}){return {id,role,day,speaker,text,quote};}
function eligibleEvent(event,aspect,local){
  if(event.role==='assistant')return true;
  if(event.role==='simulated')return !local&&event.actuallyCompleted===true;
  return local&&aspect==='relationship'&&event.role==='user';
}
function independentDays(events){
  const days=events.map(evidenceDay);
  if(new Set(days.filter(Boolean)).size<2)return false;
  return events.some((first,index)=>{
    const origins=new Set(originsOf(first));
    return days[index]&&events.some((second,next)=>next>index&&days[next]&&days[next]!==days[index]&&originsOf(second).every(id=>!origins.has(id)));
  });
}
export function growthConfig(value={}){
  value=value&&typeof value==='object'?value:{};
  return {
    enabled:value.enabled!==false,
    maxChanges:Math.min(4,Math.max(1,Number(value.maxChanges)||3)),
    daily:value.daily!==false,
    dailyDays:Math.min(60,Math.max(1,Math.round(Number(value.dailyDays)||14))),
    dailyMinUser:Math.min(50,Math.max(1,Math.round(Number(value.dailyMinUser)||4))),
  };
}
export function validateGrowthArchive(value){
  if(value===undefined)return [];if(!Array.isArray(value)||value.length>200)throw Error('人设成长备份格式无效');
  return value.map(d=>{
    if(!d?.meta||typeof d.meta.personaId!=='string'||d.meta.key&&!/^(?:private|group):\d+$/.test(d.meta.key)||!Array.isArray(d.history)||d.history.length>240)throw Error('人设成长范围无效');
    if(d.omissions!==undefined&&(!Array.isArray(d.omissions)||d.omissions.length>MONTH_KEEP+DAY_KEEP||d.omissions.some(row=>!row||row.sources!==undefined&&(!Array.isArray(row.sources)||row.sources.length>50000))))throw Error('人设成长删除记录无效');
    return {version:1,meta:{key:d.meta.key||'',personaId:d.meta.personaId},...growthDeletions(d),queue:[],history:d.history.map(h=>{
      const level=/^day:\d{4}-\d{2}-\d{2}$/.test(h?.id)?'day':/^month:\d{4}-\d{2}-01$/.test(h?.id)?'month':'';
      if(!level||!Array.isArray(h.changes)||h.changes.some(c=>!aspects.includes(c.aspect)||unsafe.test(c.text)||typeof c.text!=='string'||c.text.length>300))throw Error('人设成长内容无效');
      const start=h.id.slice(level==='day'?4:6);
      const changes=h.changes.map(c=>{
        if(c.topic!==undefined&&(typeof c.topic!=='string'||c.topic.length>80||unsafe.test(c.topic)))throw Error('人设成长主题无效');
        const sourceIds=(Array.isArray(c.sourceIds)?c.sourceIds:[]).slice(0,10).map(id=>clean(id,160));
        const change={aspect:c.aspect,text:clean(c.text),quote:clean(c.quote,200),sourceIds};
        if(c.topic)change.topic=clean(c.topic,80);
        if(c.reverted===true)change.reverted=true;
        if(Array.isArray(c.evidence))change.evidence=c.evidence.slice(0,10).filter(ref=>sourceIds.includes(ref?.sourceId)).map(ref=>({sourceId:ref.sourceId,quote:clean(ref.quote,200)}));
        if(Array.isArray(c.originalIds))change.originalIds=c.originalIds.slice(0,50000).map(id=>clean(id,160));
        return change;
      });
      return {id:h.id,level,start,at:Number(h.at)||0,sourceHash:String(h.sourceHash||'').slice(0,64),changes,reverted:h.reverted===true,...(level==='day'?{expiresAt:Math.max(0,Number(h.expiresAt)||0)}:{month:start.slice(0,7)})};
    }),status:null};
  });
}
export function groundedGrowth(raw,events,max=3,{level='day',local=true}={}){
  if(!raw||!Array.isArray(raw.changes))throw Error('人设成长结果格式无效');
  const selected=[],byId=new Map(events.map(event=>[event.id,event]));
  for(const row of raw.changes){
    if(!row||!aspects.includes(row.aspect)||row.aspect==='relationship'&&!local)continue;
    const text=clean(row.text),topic=clean(row.topic||text,80);
    if(text.length<6||!topic||unsafe.test(text)||unsafe.test(topic))continue;
    const refs=row.evidence??(Array.isArray(row.sourceIds)?row.sourceIds.map(sourceId=>({sourceId,quote:row.quote})):[]);
    if(!Array.isArray(refs)||!refs.length||refs.length>10)continue;
    const evidence=refs.map(ref=>({sourceId:ref?.sourceId,quote:clean(ref?.quote,200)}));
    const verified=evidence.every(({sourceId,quote})=>quote.length>=4&&typeof byId.get(sourceId)?.quote==='string'&&byId.get(sourceId).quote.includes(quote));
    if(!verified)continue;
    const sourceIds=[...new Set(evidence.map(ref=>ref.sourceId))],referenced=sourceIds.map(id=>byId.get(id));
    const support=referenced.filter(event=>eligibleEvent(event,row.aspect,local));
    if(!support.length||level==='month'&&!independentDays(support))continue;
    const change={aspect:row.aspect,topic,text,evidence,sourceIds,quote:evidence[0].quote,originalIds:[...new Set(referenced.flatMap(originsOf))]};
    if(selected.some(prior=>topicKey(prior)===topicKey(change)))continue;
    selected.push(change);
    if(selected.length>=max)break;
  }return selected;
}
export function createPersonaGrowth({storage,now=()=>Date.now(),config,allowed,sources,basePersona,ask,signature=()=>''}){
  const cache=new Map();let busy=false,closed=false;
  const name=meta=>'growth-'+hash([meta.accountId||'',meta.key||'',meta.personaId])+'.json';
  function get(meta){
    storage.prepare?.(meta);
    const file=name(meta);if(cache.has(file))return cache.get(file);
    let d,unreadable=false;
    try{d=storage.read(file);}catch(error){if(error.code!=='ENOENT')unreadable=true;}
    if(!d?.meta||d.version!==1||name(d.meta)!==file){
      unreadable||=d!=null;
      d={version:1,meta:clone(meta),queue:[],history:[],status:null};
      if(unreadable)return {...d,unreadable:true};
    }
    d.history=(Array.isArray(d.history)?d.history:[]).map(normalizeEntry).filter(h=>levelOf(h));
    d.queue=(Array.isArray(d.queue)?d.queue:[]).filter(q=>q?.record?.id);
    applyGrowthDeletions(d);
    cache.set(file,d);return d;
  }
  function trim(d){
    // Bound stored history separately from the much shorter chat hint.
    const months=d.history.filter(h=>levelOf(h)==='month').slice(-MONTH_KEEP);
    const days=d.history.filter(h=>levelOf(h)==='day').slice(-DAY_KEEP);
    d.history=[...days,...months].sort((a,b)=>String(a.start||'').localeCompare(String(b.start||'')));
  }
  function save(d){
    if(d.unreadable)throw Error('该成长档案暂时无法读取，原文件已保留');
    trim(d);
    const file=name(d.meta);
    storage.write(file,d);
    // A running analysis holds this object while other calendar updates arrive.
    // Keep its identity so withdrawals and edits invalidate every pending result.
    const current=cache.get(file);
    if(current)Object.assign(current,d);else cache.set(file,d);
  }
  function observe(meta,record,days){
    if(!allowed(meta)||!config().enabled||!record?.events?.length||!record.id||record.end>=calendarNow(now()).day)return false;
    const level=levelOf(record);
    if(!level)return false;
    if(level==='day'){
      // Never let a historical backfill flood the model: only recent days are
      // eligible, whether the record arrives from archive or from a scan.
      if(!config().daily||String(record.end||record.start||'')<dayShift(calendarNow(now()).day,-7)||dailyExpires(record)<=now())return false;
      if(meta.key?Number(record.stats?.user||0)<config().dailyMinUser:!record.events.some(event=>event.role==='simulated'&&event.actuallyCompleted===true))return false;
    }
    const d=get(meta),id=record.id;if(d.unreadable||d.queue.some(q=>q.record.id===id)||d.history.some(h=>h.id===id))return false;
    const next=clone(d),events=level==='month'?monthlyEvidence(record,days):record.events;
    const admitted=filterGrowthRecord({...record,events},d,'events');
    if(!admitted?.events.length)return false;
    next.queue.push({record:clone(admitted),attempts:0,nextAt:0});save(next);Object.assign(d,next);return true;
  }
  function dailyExpires(record){
    return Date.parse((record.end||record.start)+'T00:00:00+08:00')+(1+(config().dailyDays||14))*DAY_MS;
  }
  function knownSources(){return (sources()||[]).filter(s=>allowed(s.meta));}
  function sourceExists(meta,record){
    const s=knownSources().find(s=>name(s.meta)===name(meta));if(!s)return false;
    if(levelOf(record)==='day'){
      if(s.days?.some(d=>d.id===record.id&&d.sourceHash===record.sourceHash))return true;
      // A day folded into its month is still evidenced by the month's source list.
      return !!s.months?.some(m=>Array.isArray(m.sourceRecordIds)&&m.sourceRecordIds.includes(record.id));
    }
    return !!s.months?.some(m=>m.id===record.id&&m.sourceHash===record.sourceHash)||!!s.years?.some(y=>y.sourceRecordIds?.includes(record.id));
  }
  function stable(d){
    const latest=new Map();
    for(const h of d.history.filter(h=>levelOf(h)==='month'&&!h.reverted).sort((a,b)=>a.start.localeCompare(b.start))){
      for(const change of h.changes){
        if(change.reverted||change.aspect==='relationship'&&!d.meta.key)continue;
        const key=topicKey(change);
        latest.delete(key);
        latest.set(key,{aspect:change.aspect,topic:topicOf(change),text:change.text,id:h.id});
      }
    }
    return [...latest.values()];
  }
  function recent(d,limit=3,stableItems=stable(d)){
    if(config().daily===false)return [];
    const at=now(),items=[],seen=new Set(),monthly=new Map(stableItems.map(i=>[topicKey(i),i.id.slice(6,13)]));
    const rows=d.history.filter(h=>levelOf(h)==='day'&&!h.reverted&&Number(h.expiresAt)>at).sort((a,b)=>b.start.localeCompare(a.start));
    for(const h of rows){
      for(const change of h.changes){
        const key=topicKey(change);
        if(change.reverted||seen.has(key)||change.aspect==='relationship'&&!d.meta.key||h.start.slice(0,7)<=(monthly.get(key)||''))continue;
        seen.add(key);
        items.push({aspect:change.aspect,topic:topicOf(change),text:change.text,expiresAt:h.expiresAt,id:h.id});
      }
      if(items.length>=limit)break;
    }
    return items.slice(0,limit);
  }
  async function tick({maxJobs=1,force=false}={}){
    if(busy||closed||!config().enabled)return {done:0,skipped:closed?'closed':busy?'busy':'disabled'};busy=true;let done=0,attempted=0;
    try{
      for(const s of knownSources()){
        // Only recent days are backfilled; new days are queued as soon as their
        // archive finishes, so a long-disabled growth feature must not fire a
        // month's worth of model calls at once.
        if(config().daily){const from=dayShift(calendarNow(now()).day,-7);for(const record of s.days||[])if(String(record.end||record.start||'')>=from)observe(s.meta,record);}
        for(const record of s.months||[])observe(s.meta,record);
      }
      for(const file of storage.list().filter(f=>/^growth-[a-f0-9]{64}\.json$/.test(f))){let original;try{original=storage.read(file);}catch{continue;}if(!allowed(original.meta))continue;const d=get(original.meta);
        // Daily candidates are short-lived; process them before monthly consolidation.
        const queue=[...d.queue].sort((a,b)=>(levelOf(a.record)==='day'?0:1)-(levelOf(b.record)==='day'?0:1)||String(a.record.start||'').localeCompare(String(b.record.start||'')));
        for(const entry of queue){
          const queued=d.queue.find(q=>q.record.id===entry.record.id);
          if(!queued)continue;
          if(levelOf(queued.record)==='day'){
            if(dailyExpires(queued.record)<=now()){
              const next=clone(d);next.queue=next.queue.filter(q=>q.record.id!==queued.record.id);save(next);Object.assign(d,next);continue;
            }
            if(!config().daily)continue;
          }
          if(attempted>=maxJobs)break;if(!sourceExists(d.meta,queued.record)||!force&&(queued.attempts>=3||queued.nextAt>now()))continue;
          attempted++;const epoch=hash([signature(d.meta),d.history,d.revision||0]),meta=clone(d.meta),record=queued.record,level=levelOf(record),daily=level==='day';
          const current=()=>!closed&&allowed(meta)&&config().enabled&&d===get(meta)
            &&epoch===hash([signature(meta),d.history,d.revision||0])&&sourceExists(meta,record);
          try{
            const local=Boolean(meta.key),candidates=growthEvidence(record.events,meta.key);
            let parsed={changes:[]};
            if(daily?candidates.length:independentDays(candidates)){
              // Keep internal message IDs, account identifiers and withdrawal
              // ancestry on disk. The model needs the event ID and its excerpt.
              const excerpts=candidates.map(excerptForModel);
              const current=stable(d).slice(-20).map(({aspect,topic,text})=>({aspect,topic,text}));
              const input={[daily?'day':'month']:daily?record.start:record.start.slice(0,7),base:basePersona(meta),current,recent:recent(d),events:excerpts};
              const raw=await ask(daily?DAY_PROMPT:MONTH_PROMPT,JSON.stringify(input),daily?800:1200,meta);
              try{parsed=JSON.parse(String(raw).replace(/^```(?:json)?\s*|\s*```$/g,''));}catch{throw Error('人设成长结果格式无效');}
            }
            if(!current())continue;
            const changes=groundedGrowth(parsed,candidates,daily?1:config().maxChanges,{level,local}),next=clone(d);
            next.queue=next.queue.filter(q=>q.record.id!==record.id);
            next.history.push(daily?{id:record.id,level:'day',start:record.start,at:now(),sourceHash:record.sourceHash,changes,reverted:false,expiresAt:dailyExpires(record)}:{id:record.id,level:'month',start:record.start,month:record.start.slice(0,7),at:now(),sourceHash:record.sourceHash,changes,reverted:false});
            next.status={state:'completed',level,...(daily?{day:record.start}:{month:record.start.slice(0,7)}),changes:changes.length,at:now()};
            save(next);Object.assign(d,next);done++;
          }catch(error){
            if(!current())continue;
            const next=clone(d),item=next.queue.find(q=>q.record.id===record.id);if(item){item.attempts++;item.nextAt=now()+6*3600000;}
            next.status={state:'failed',level,...(daily?{day:record.start}:{month:record.start.slice(0,7)}),reason:daily?'日常观察暂未完成，原有成长设定保留':'月度成长暂未完成，原人设和月记忆保留',at:now()};
            save(next);Object.assign(d,next);
          }
        }if(attempted>=maxJobs)break;
      }return {done,attempted};
    }finally{busy=false;}
  }
  function hint(meta){
    if(!allowed(meta)||!config().enabled)return '';
    const d=get(meta),stableItems=stable(d),recentItems=recent(d,3,stableItems);
    if(!stableItems.length&&!recentItems.length)return '';
    const shortTerm=new Set(recentItems.map(topicKey)),parts=[];
    function section(label,items,budget){
      const lines=[];
      for(const item of items){
        if(item.text.length+1>budget)continue;
        lines.push(item.text);
        budget-=item.text.length+1;
      }
      if(lines.length)parts.push(label+'\n'+lines.join('\n'));
    }
    section('【此前形成的倾向】',stableItems.reverse().filter(item=>!shortTerm.has(topicKey(item))),600);
    section('【最近几天】',recentItems,300);
    return parts.join('\n');
  }
  function snapshot(meta){
    if(!allowed(meta))return null;const d=get(meta);if(d.unreadable)return null;
    return {meta:clone(d.meta),effective:stable(d),recent:recent(d),history:clone(d.history),pending:d.queue.map(q=>({level:levelOf(q.record),start:q.record.start,month:String(q.record.start||'').slice(0,7),attempts:q.attempts})),status:clone(d.status)};
  }
  function revert(meta,id,changeIndex,expectedText){
    if(!allowed(meta))throw Error('该人设成长范围不可用');
    const d=get(meta),next=clone(d),item=next.history.find(h=>h.id===id);if(!item)throw Error('这次成长记录不存在');
    const level=levelOf(item);
    if(changeIndex===undefined)item.reverted=true;
    else {
      if(!Number.isInteger(changeIndex)||!item.changes[changeIndex])throw Error('这条成长变化不存在');
      if(expectedText!==undefined&&item.changes[changeIndex].text!==expectedText)throw Error('成长记录已变化，请刷新后重试');
      item.changes[changeIndex].reverted=true;
    }
    next.status={state:'reverted',level,...(level==='day'?{day:item.start}:{month:item.start.slice(0,7)}),at:now()};
    save(next);Object.assign(d,next);return snapshot(meta);
  }
  function reload(){cache.clear();storage.reload?.();}
  function clear(meta){if(!allowed(meta))throw Error('该人设成长范围不可用');const d=get(meta),next=clone(d);next.queue=[];next.history=[];next.clearedAt=Math.max(d.clearedAt||0,now());next.status=null;next.revision=(d.revision||0)+1;save(next);}
  function forgetArchiveRecord(meta,record,remaining){
    if(!allowed(meta)||!record)return;
    const removed=new Set([record.id,...(record.sourceRecordIds||[])]);
    // A year contains month IDs. Those months had already absorbed their days.
    const retained=new Set([...remaining.days,...remaining.months].map(row=>row.id));
    const forgotten=row=>!retained.has(row.id)&&(removed.has(row.id)
      ||levelOf(row)==='day'&&removed.has('month:'+startOf(row).slice(0,7)+'-01'));
    const d=get(meta),queue=d.queue.filter(item=>!forgotten(item.record)),history=d.history.filter(row=>!forgotten(row));
    const ids=new Set([...removed,...d.queue.map(q=>q.record.id),...d.history.map(row=>row.id)]);
    const omissions=[...ids].filter(id=>forgotten({id})).map(id=>({id,deleted:true}));
    if(omissions.length)save({...d,queue,history,...growthDeletions(d,{omissions}),status:null,revision:(d.revision||0)+1});
  }
  function storedMetas(){
    return storage.list().filter(file=>/^growth-[a-f0-9]{64}\.json$/.test(file)).flatMap(file=>{
      try{const meta=storage.read(file)?.meta;return meta&&name(meta)===file?[meta]:[];}
      catch(error){if(error instanceof SyntaxError||['ENOENT','MEMORY_CORRUPT'].includes(error.code))return [];throw error;}
    });
  }
  function scopes(){return storedMetas().filter(allowed).map(clone);}
  function withdrawSources(accountId,key,sourceIds){
    const refs=new Set(sourceIds);
    if(storage.qqReceipt)for(const id of [...refs])refs.add(storage.qqReceipt(accountId,id));
    if(!key||!refs.size)return;
    // A recall can arrive after a contact is removed from the whitelist.
    for(const meta of storedMetas().filter(m=>m.accountId===accountId&&m.key===key)){
      const next=clone(get(meta));
      const omissions=[];
      function mark(id,items){
        const sources=new Set();
        for(const item of items)for(const ref of growthReferences(item,id))if(refs.has(ref))sources.add(ref);
        if(sources.size)omissions.push({id,sources:[...sources]});
      }
      for(const q of next.queue)mark(q.record.id,q.record.events||[]);
      for(const row of next.history)mark(row.id,row.changes);
      if(omissions.length){
        Object.assign(next,growthDeletions(next,{omissions}));
        applyGrowthDeletions(next);
        next.revision=(next.revision||0)+1;next.status=null;
        save(next);
      }
    }
  }
  function exportArchive(){return scopes().map(meta=>{const d=get(meta);return {meta:{key:meta.key||'',personaId:meta.personaId},...growthDeletions(d),history:clone(d.history)};});}
  function restoreArchive(value,accountId){
    let count=0;
    for(const raw of validateGrowthArchive(value)){
      const meta={...raw.meta,accountId};if(!allowed(meta))continue;
      const d=get(meta),next=clone(d);
      for(const h of raw.history){
        const existing=next.history.find(old=>old.id===h.id);
        if(!existing){next.history.push(h);continue;}
        if(h.reverted)existing.reverted=true;
        for(const change of h.changes.filter(c=>c.reverted)){
          const same=existing.changes.find(c=>topicKey(c)===topicKey(change)&&c.text===change.text);
          if(same)same.reverted=true;
        }
      }
      Object.assign(next,growthDeletions(d,raw));
      applyGrowthDeletions(next);
      next.history.sort((a,b)=>String(a.start||'').localeCompare(String(b.start||'')));
      save(next);Object.assign(d,next);count++;
    }return count;
  }
  return {observe,tick,hint,snapshot,revert,clear,forgetArchiveRecord,reload,scopes,withdrawSources,exportArchive,restoreArchive,close:()=>{closed=true;},busy:()=>busy};
}
