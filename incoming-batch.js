import {segmentsOf,extractIncoming} from './bridge-features.js';
import {qqHumanWords} from './qq-poke.js';

// Keep the originals in the ledger even though the dialogue model sees one turn.
export function incomingLedgerRows(frames,{single=false}={}) {
 const rows=[];
 for(const {payload,at} of frames){
   if(Array.isArray(payload._bridgeLedgerRows)&&payload._bridgeLedgerRows.length){rows.push(...payload._bridgeLedgerRows);continue;}
   if(payload.message_id==null||payload._bridgeReceivedIds?.length>1)return undefined;
   const parts=segmentsOf(payload.message), userText=qqHumanWords(parts);
   const image=parts.some(s=>s.type==='image'||s.type==='mface');
   const text=extractIncoming(parts,payload.self_id).text||(image?'[图片]':userText);
   rows.push({messageId:String(payload.message_id),time:Number(at)||Number(payload.time)*1000||Date.now(),
     speakerId:String(payload.user_id??payload.sender?.user_id??''),speakerName:String(payload.sender?.card||payload.sender?.nickname||'').slice(0,160),
     userText:userText.slice(0,20000),text:text.slice(0,20000),image});
 }
 if(rows.length<(single?1:2)||new Set(rows.map(row=>row.messageId)).size!==rows.length)return undefined;
 return rows.map((row,batchOrder)=>({...row,batchOrder}));
}

// Batch only adjacent observations from the same sender. Keep every original
// segment and message id; an image is context for the preceding words too.
export function mergeableIncoming(payload,text,segments){
 return !payload._sleepReview&&!payload._bridgeGroupReplySource&&!/^[/／]|^(查|搜)(一下|一搜)?[:：\s]/.test(String(text||''))&&segments.every(s=>['text','face','at','image','mface'].includes(s.type));
}
export function selectIncomingBatch(queued,startedAt,{textOf,segmentsOf,maxBytes=150000}={}){
 const first=queued[0];if(!first)return [];
 const batch=[first];let size=Buffer.byteLength(JSON.stringify(first.payload));
 if(!mergeableIncoming(first.payload,textOf(first.payload),segmentsOf(first.payload.message)))return batch;
 for(const next of queued.slice(1,20)){
  if(next.key!==first.key||String(next.payload.user_id)!==String(first.payload.user_id)||Number(next.at)>startedAt||next.at-first.at>60000||!mergeableIncoming(next.payload,textOf(next.payload),segmentsOf(next.payload.message)))break;
  const bytes=Buffer.byteLength(JSON.stringify(next.payload));if(size+bytes>maxBytes)break;
  batch.push(next);size+=bytes;
 }
 return batch;
}
