import {recentRecords} from './log-retention.js';
import {randomUUID} from 'node:crypto';
import {redactInvocation} from './invocation-journal.js';

// Separate local operational errors from messages intended for a QQ contact.
export function createBridgeIssues({getRows=()=>[],setRows=()=>{},save=()=>{},now=Date.now,limit=80}={}){
 return {
  record(event={},scope={}){
   const safe=redactInvocation({...scope,...event}),rows=recentRecords(Array.isArray(getRows())?getRows():[],now()),id=String(safe.id||randomUUID()).slice(0,160),accountId=String(safe.accountId||'');
   let row=rows.find(r=>r.id===id&&r.accountId===accountId);
   if(row)return row;
   row={id,at:Number(safe.at)||now(),accountId:String(safe.accountId||''),personaId:String(safe.personaId||''),chat:String(safe.chat||safe.key||''),backend:safe.backend==='api'?'api':'local',kind:String(safe.kind||'chat'),message:String(safe.message||safe.error||'操作未完成').slice(0,1600),auditId:String(safe.auditId||''),acknowledged:false};
   setRows([...rows,row].slice(-limit));save();return row;
  },
  list({accountId,personaId,chat}={}){
   const stored=getRows();
   return recentRecords(Array.isArray(stored)?stored:[],now()).filter(row=>row&&
    (accountId===undefined||row.accountId===accountId)&&
    (personaId===undefined||row.personaId===personaId)&&
    (chat===undefined||row.chat===chat)
   ).slice(-limit).reverse().map(redactInvocation);
  },
  acknowledge(ids,{accountId}={}){const selected=new Set(ids||[]);for(const row of Array.isArray(getRows())?getRows():[])if(row.accountId===accountId&&selected.has(row.id))row.acknowledged=true;save();},
 };
}

export function unresolvedLocalReceipts(receipts=[]){
 const last=new Map(),unknown=new Set(),unknownByInvocation=new Map();
 for(const row of receipts){
  if(row.informational)continue;
  const tool=row.routedTool||row.tool,previous=last.get(tool);
  if(!row.rejected&&!row.duplicate&&!row.limited){
   const invocation=row.invocationId&&JSON.stringify([tool,row.invocationId]);
   if(row.ok===false&&(row.deliveryUnknown||row.errorPhase==='unknown')){
    if(invocation)unknownByInvocation.set(invocation,row);else unknown.add(row);
   }else if(invocation&&typeof row.ok==='boolean')unknownByInvocation.delete(invocation);
  }
  if(previous&&!previous.rejected&&!previous.duplicate&&!previous.limited&&(row.rejected||row.duplicate||row.limited))continue;
  last.set(tool,row);
 }
 for(const row of unknownByInvocation.values())unknown.add(row);
 return receipts.filter(row=>unknown.has(row)||(row.ok===false&&last.get(row.routedTool||row.tool)===row));
}
