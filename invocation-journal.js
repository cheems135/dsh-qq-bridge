import {recentRecords} from './log-retention.js';
import {randomUUID} from 'node:crypto';

const secretKey=/^(?:(?:x[-_])?api[-_]?key|authorization|cookie|set-cookie|password|passwd|secret|access[-_]?token|refresh[-_]?token|token|sessdata|bili_jct|csrf)$/i;
const websiteMaintenance=new Set(['list','refresh','apply','discard','restore']);
const featureActions=new Set(['list','read','test','enable','restore','run']);
const auditId=value=>typeof value==='string'&&/^[a-zA-Z0-9_./-]{1,100}$/.test(value)?value:undefined;
export function maintenanceInvocation(tool,args){
 if(typeof args==='string'&&args.length<=128000){try{args=JSON.parse(args);}catch{}}
 if(tool==='bridge_tools'&&args?.action==='call'){tool=args.name;args=args.arguments;}
 if(tool!=='bridge_features'&&!(tool==='bridge_website_mcp'&&websiteMaintenance.has(args?.action)))return null;
 const action=(tool==='bridge_features'?featureActions:websiteMaintenance).has(args?.action)?args.action:'invalid';
 const fields={action};
 for(const key of ['name','revision','siteId'])if(auditId(args?.[key]))fields[key]=args[key];
 return {tool,arguments:fields};
}
function maintenanceResult(result,action){
 const value=result?.value??result?.data??result??{},summary={};
 for(const key of ['name','id','siteId','revision','status'])if(auditId(value[key]))summary[key]=value[key];
 for(const key of ['ok','active','enabled','restored','tested','previousAvailable','customActive'])if(typeof value[key]==='boolean')summary[key]=value[key];
 if(action==='list')for(const key of ['features','sites','tools'])if(Array.isArray(value[key])){
   summary[key]=value[key].slice(0,80).map(item=>{
     const row={};
     for(const field of ['name','id','revision','status'])if(auditId(item?.[field]))row[field]=item[field];
     for(const field of ['active','enabled'])if(typeof item?.[field]==='boolean')row[field]=item[field];
     return row;
   });
 }
 if(Array.isArray(value.changes))summary.changeCount=value.changes.length;
 else if(Number.isInteger(value.changeCount))summary.changeCount=value.changeCount;
 return summary;
}
export function maintenanceJournalEvent(event,call=maintenanceInvocation(event.tool,event.arguments)){
 if(!call)return event;
 const safe={...call};
 for(const field of ['id','at','updatedAt','accountId','personaId','chat','auditId','backend','kind','status','durationMs','router'])if(event[field]!==undefined)safe[field]=event[field];
 if(event.result!==undefined)safe.result=maintenanceResult(event.result,call.arguments.action);
 if(event.error)safe.error='维护操作未完成';
 return safe;
}
export function redactInvocation(value){
 const seen=new WeakSet(),budget={left:50000};
 function visit(input,depth=0){
  if(input===null||typeof input==='boolean'||typeof input==='number')return input;
  if(typeof input==='string'){
   if(/^data:[^;]+;base64,/i.test(input))return '[媒体数据已省略]';
   const safe=input.replace(/\bBearer\s+[\w.+/=-]+/gi,'Bearer [已隐藏]').replace(/\b(?:sk|rk)-[A-Za-z0-9_-]{12,}\b/g,'[已隐藏]').replace(/([?&](?:token|api_key|key|password)=)[^&\s]+/gi,'$1[已隐藏]').replace(/(https?:\/\/)[^/\s:@]+:[^@\s/]+@/gi,'$1[已隐藏]@');
   const limit=Math.max(0,Math.min(16000,budget.left));budget.left-=Math.min(limit,safe.length);return safe.length>limit?safe.slice(0,limit)+' [记录已截短]':safe;
  }
  if(input===undefined)return undefined;
  if(typeof input!=='object'||depth>6||seen.has(input)||budget.left<=0)return '[已省略]';
  seen.add(input);
  if(Array.isArray(input))return input.slice(0,80).map(item=>visit(item,depth+1));
  const out={};for(const [key,item]of Object.entries(input).slice(0,80)){if(['__proto__','constructor','prototype'].includes(key))continue;out[key]=secretKey.test(key)||['value','fieldValue'].includes(key)&&secretKey.test(String(input.fieldName||input.field||input.name||''))?'[已隐藏]':/^(?:base64|imageData|image_base64|audioData)$/i.test(key)||key==='data'&&typeof item==='string'&&/image|audio|video/.test(String(input.type||input.mediaType||''))?'[媒体数据已省略]':visit(item,depth+1);}return out;
 }
 return visit(value);
}

export function invocationOutcome(result, error) {
 const value = result?.value ?? result;
 if (error?.deliveryUnknown === true || value?.deliveryUnknown === true || value?.status === 'unknown') return 'unknown';
 if (error?.name === 'AbortError') return 'cancelled';
 return error || result?.isError || value?.ok === false ? 'failed' : 'returned';
}

export function createInvocationJournal({getRows=()=>[],setRows=()=>{},save=()=>{},now=Date.now,limit=240}={}){
 return {
  record(event={},scope={}){
   const input={...event,...scope},rows=recentRecords(Array.isArray(getRows())?getRows():[],now());
   const id=String(input.id||randomUUID()).slice(0,120);let row=rows.find(item=>item.id===id&&item.accountId===input.accountId);
   const maintenance=maintenanceInvocation(input.tool,input.arguments)||maintenanceInvocation(row?.tool,row?.arguments);
   const safe=redactInvocation(maintenanceJournalEvent(input,maintenance));
   if(row&&Number(safe.updatedAt)>0&&row.updatedAt>=safe.updatedAt)return row;
   if(!row){row={id,at:Number(safe.at)||now()};rows.push(row);}
   const previous=row.status;Object.assign(row,safe,{id,updatedAt:now()});
   if(['returned','failed','cancelled','rejected','unknown'].includes(previous)&&['started','submitted'].includes(safe.status))row.status=previous;
   setRows(rows.slice(-limit));save();return row;
  },
  list({accountId,backend='',kind='',limit:count=120}={}){
   return recentRecords(getRows()||[],now()).filter(row=>(accountId===undefined||row.accountId===accountId)&&(!backend||row.backend===backend)&&(!kind||row.kind===kind)).slice(-Math.max(1,Math.min(240,Number(count)||120))).reverse().map(row=>redactInvocation(maintenanceJournalEvent(row)));
  },
 };
}

export function invocationKind(tool,args={}){
 if(/video|视频/i.test(tool)||args.kind==='video')return 'video';
 if(/^(?:image|.*\.image)$/.test(tool)||args.kind==='image')return 'image';
 if(/speech|语音/.test(tool))return 'speech';return 'tool';
}
