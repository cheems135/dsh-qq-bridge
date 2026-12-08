// Only deletion metadata travels with a merged archive. Full-device restore
// remains a deliberate replacement of the complete files.
export const growthHistoryLimits={day:180,month:36};
const period=/^(day|month):\d{4}-\d\d-\d\d$/;
const textId=v=>typeof v==='string'&&v.length>0&&v.length<=320;
export function growthDeletions(...docs){
  const byPeriod=new Map();
  let clearedAt=0;
  for(const doc of docs){
    if(!doc)continue;
    if(Number.isFinite(doc.clearedAt))clearedAt=Math.max(clearedAt,doc.clearedAt);
    for(const row of doc.omissions||[]){
      if(!period.test(row?.id))continue;
      const item=byPeriod.get(row.id)||{id:row.id,sources:new Set()};
      item.deleted||=row.deleted===true;
      for(const ref of row.sources||[])if(textId(ref))item.sources.add(ref);
      byPeriod.set(row.id,item);
    }
  }
  const recent=[...byPeriod.values()].sort((a,b)=>a.id.localeCompare(b.id));
  const omissions=Object.entries(growthHistoryLimits).flatMap(([level,limit])=>
    recent.filter(r=>r.id.startsWith(level+':')).slice(-limit).map(r=>r.deleted?{id:r.id,deleted:true}:{id:r.id,sources:[...r.sources].sort()}));
  return {clearedAt,omissions};
}
function cleared(record,at){
  if(!at)return false;
  if(record.at>0&&record.at<=at)return true;
  const [level,day]=record.id.split(':');
  const end=new Date(day+'T00:00:00Z');
  if(level==='month')end.setUTCMonth(end.getUTCMonth()+1);
  else end.setUTCDate(end.getUTCDate()+1);
  return end.getTime()-8*3600000<=at;
}
export function growthReferences(item,periodId){
  const ids=[...(item.originalIds||[]),...(item.sourceIds||[])];
  if(item.id)ids.push(item.id,periodId+':'+item.id);
  for(const id of item.sourceIds||[])ids.push(periodId+':'+id);
  return ids.flatMap(id=>String(id).includes(':part')?[id,String(id).replace(/:part\d+$/,'')]:[id]);
}
// Applied before admitting a new job as well as after a file merge, so a
// peer's old queue or calendar cannot simply regenerate a removed observation.
export function filterGrowthRecord(row,policy,field){
  const marker=policy.omissions?.find(item=>item.id===row.id);
  if(marker?.deleted||cleared(row,policy.clearedAt))return null;
  const month=row.id.split(':')[1]?.slice(0,7);
  const related=(policy.omissions||[]).filter(m=>m.id!==row.id&&m.id.split(':')[1]?.startsWith(month));
  const inherited=new Set(related.flatMap(m=>m.sources||[]));
  const blocked=new Set(marker?.sources||[]);
  if(!inherited.size&&!blocked.size)return row;
  return {...row,[field]:(row[field]||[]).filter(item=>{
    if(growthReferences(item,row.id).some(id=>blocked.has(id)))return false;
    return ![...(item.originalIds||[]),...(item.sourceIds||[]).filter(id=>/^(day|month):/.test(id))].some(id=>inherited.has(id));
  })};
}
export function applyGrowthDeletions(doc){
  doc.history=(doc.history||[]).map(row=>{
    // Old device versions treated adding "reverted" as adding a second item.
    // Combine these copies before applying either copy's withdrawal evidence.
    const changes=new Map();
    for(const change of row.changes||[]){
      const key=JSON.stringify([change.aspect,change.topic||'',change.text]);
      const older=changes.get(key);
      if(!older){changes.set(key,change);continue;}
      changes.set(key,{...older,reverted:older.reverted===true||change.reverted===true,
        sourceIds:[...new Set([...(older.sourceIds||[]),...(change.sourceIds||[])])],
        originalIds:[...new Set([...(older.originalIds||[]),...(change.originalIds||[])])]});
    }
    return filterGrowthRecord({...row,changes:[...changes.values()]},doc,'changes');
  }).filter(Boolean);
  const processed=new Set(doc.history.map(row=>row.id));
  doc.queue=(doc.queue||[]).flatMap(item=>{
    if(!item?.record||processed.has(item.record.id))return [];
    const record=filterGrowthRecord(item.record,doc,'events');
    return record?.events?.length?[{...item,record}]:[];
  });
  return doc;
}
