import {qzoneDay,dailySpaceOffer} from './qzone-policy.js';
const CONTACT_HISTORY_MS=7*86400000;
const normalize=value=>String(value||'').normalize('NFKC').replace(/[\p{P}\p{S}\s]/gu,'').toLowerCase();
const sameScope=(r,j)=>r.accountId===j.accountId&&r.chat===j.chat&&(r.personaId||'')===(j.personaId||'');
const contactText=job=>job.proactiveParagraphBatch&&job.bubbleIndex===1?'':normalize(job.proactiveParagraphText||(job.segments||[]).filter(s=>s.type==='text').map(s=>s.data?.text||'').join(''));
export function signatureAvailable(rows,accountId,now=Date.now()){return !rows.some(r=>r.accountId===accountId&&r.day===qzoneDay(now));}
export function claimSignature(rows,accountId,now=Date.now()){
 if(!signatureAvailable(rows,accountId,now))throw Error('今天已尝试自动修改签名，明天再考虑；本人明确要求修改不受此限制');
 const row={accountId,day:qzoneDay(now),at:now};rows.push(row);return row;
}

// The account-wide proactive budget can be switched off, but a public profile
// field is not a chat channel. An automatic signature keeps its own cadence so
// one mood swing cannot rewrite it several times in a few minutes, and only an
// explicit owner request goes around it.
export const SIGNATURE_DAILY_LIMIT=1;
export const SIGNATURE_MIN_GAP_MS=6*3600000;
export function signatureGate(rows=[],accountId,now=Date.now(),{dailyLimit=SIGNATURE_DAILY_LIMIT,minGapMs=SIGNATURE_MIN_GAP_MS}={}){
 const own=rows.filter(r=>r&&r.accountId===accountId);
 const day=qzoneDay(now);
 if(own.filter(r=>r.day===day).length>=Math.max(0,Number(dailyLimit)||0))return{ok:false,reason:'今天已经自动提交过一次签名，保留当前签名'};
 const latest=Math.max(0,...own.map(r=>Number(r.at)||0));
 const gap=Math.max(0,Number(minGapMs)||0);
 if(latest&&now-latest<gap)return{ok:false,reason:'距上次自动签名还不到'+Math.round(gap/3600000)+'小时'};
 return{ok:true,reason:''};
}
export function claimSignatureAttempt(rows,accountId,now=Date.now(),options={}){
 const gate=signatureGate(rows,accountId,now,options);
 if(!gate.ok)throw Error(gate.reason);
 const row={accountId,day:qzoneDay(now),at:now,text:String(options.text||'').slice(0,512)};rows.push(row);return row;
}
const signatureChars=text=>Array.from(new Set(normalize(text)));
// Two signatures that share most of their characters read as the same thought
// rewritten. Keep the comparison narrow: only the most recent public entries,
// and only when both sides are long enough for the overlap to mean anything.
// History is ordered oldest first, so the newest entries are at the end.
export function signatureRepeatsTheme(text,history=[],{limit=6,threshold=0.4}={}){
 const current=normalize(text),own=signatureChars(text);
 if(own.length<6)return false;
 return history.filter(Boolean).slice(-Math.max(1,Number(limit)||6)).some(past=>{
  const other=normalize(past),chars=signatureChars(past);
  if(chars.length<6)return false;
  if(other===current)return true;
  const shared=own.filter(ch=>chars.includes(ch)).length;
  return shared/(own.length+chars.length-shared)>=threshold;
 });
}
// A model proposal inside a normal chat turn is not an owner instruction. The
// signature text itself may contain anything, so quoted bodies are removed
// first, and each clause is judged on its own: only a clause that names the
// field and asks for the change now counts.
export function signatureOwnerRequested(words=''){
 const text=String(words||'').replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"|'[^']*'/gu,'');
 if(!text)return false;
 const clauses=text.split(/[，,。！？!?；;\n]/u).map(part=>part.trim()).filter(Boolean);
 // A question, an example or an unmet condition anywhere in the turn means this
  // is not a direct request to change the signature now. When it cannot be told
  // apart from a discussion, the automatic cadence keeps applying.
 if(/[？?]|(?:请问|是否|能不能|可不可以|行不行|吗)/u.test(text))return false;
 if(/(?:举例|比如|例如|比方)/u.test(text))return false;
 // Waiting for something first, or holding the change back afterwards, means the
 // request is not to run it in this turn.
 if(/(?:等[^，。！？\n]{0,14}(?:后|再|之后|确认|再说)|等我|等等|稍等|先别|先不|暂不|暂时|别执行|不要执行|稍后|以后再|回头再|下次再)/u.test(text))return false;
 for(const clause of clauses){
  const hedge=clause.match(/(?:如果|假如|要是|倘若|万一)(.*)$/u);
  // "如果可以的话" only softens the request. The whole conditional clause has
  // to be that hedge: "如果能收到退款" still waits for something to happen.
  if(hedge&&!/^(?:可以|方便|没问题|能|行|好|允许|不介意)(?:的话|呀|啊|呢|哦|吧)?$/u.test(hedge[1].replace(/^[，,、\s]*/u,'').replace(/[。！？!?；;\s]+$/u,'')))return false;
 }
 return clauses.some(clause=>{
  if(!/(?:签名|个签)/u.test(clause))return false;
  // A refusal, a question about the current value or the procedure, a past
  // event or somebody else's request is not an instruction for this turn.
  if(/(?:别|不要|不用|先别|暂时不|甭|少|不许|不准)[^，。！？\n]{0,8}(?:改|换|设|写|更新|修改|动)/u.test(clause))return false;
  if(/(?:什么|哪里|哪儿|怎么|如何|怎样|为什么|多少|哪个|哪种|是不是|了(?:吗|么|没)|没有)/u.test(clause))return false;
  if(/(?:他|她|他们|她们|别人|有人|朋友|室友)[^，。！？\n]{0,12}(?:改|换|设|写|更新|修改)/u.test(clause))return false;
  if(/(?:昨天|上次|以前|之前|刚才|刚刚|已经)[^，。！？\n]{0,12}(?:改|换|设|写|更新|修改)/u.test(clause))return false;
  // Naming the field and a change verb is not enough: a question about the
  // ability reads the same way. Only an execution request carries an imperative
  // or a target construction.
  if(!/(?:把|帮我|给我|请|麻烦|劳驾|替我|帮忙|一下|改成|换成|改为|换为|设成|写成|设置成)/u.test(clause))return false;
  return /(?:改|换|设|写|更新|修改|换成|改成|设置)[^，。！？\n]{0,14}(?:签名|个签)|(?:签名|个签)[^，。！？\n]{0,10}(?:改|换|设|写|更新|修改|换成|改成)/u.test(clause);
 });
}
export function claimSpaceComment(offers,c,row,now=Date.now(),{unrestricted=false}={}){
 if(c.meta?.kind!=='proactive'||!['comment','reply'].includes(row.kind))return false;
 if(unrestricted)return false;
 const offer=dailySpaceOffer(offers,c.accountId||'',now);
 if(!offer||offer.token!==c.meta.qzoneVisitToken||offer.personaId!==c.personaId)throw Error('这轮不是今天的空间访问');
 if(offer.commentAttempt)throw Error('这次空间访问已尝试一条评论或回复，继续浏览即可，不再连续评论');
 offer.commentAttempt={id:row.id,kind:row.kind,at:now};return true;
}
const privateContact=chat=>String(chat||'').startsWith('private:');

// An outbox reservation is not evidence that the other person received a message.
export function unansweredPrivateInitiative(job,outbox,messages,lastIncoming){
 if(!job.initiative||job.manualInitiative||job.commitmentId||!privateContact(job.chat))return false;
 const scope=row=>row.accountId===job.accountId&&row.chat===job.chat;
 const afterReply=(at,episode)=>Number(at)>0&&Number(at)>=Number(lastIncoming||0)
  &&(!episode||episode!==job.proactiveEpisode);
 return outbox.some(row=>scope(row)&&row.initiative===true&&!row.manualInitiative&&!row.commitmentId&&!row.lifeJobId&&!row.sourceLifeJobId
   &&row.status==='sent'&&!row.retracted&&!row.withdrawn&&afterReply(row.verification?.acceptedAt||row.sentAt||row.ackAt||row.at,row.proactiveEpisode))
  ||messages.some(row=>scope(row)&&row.dir==='out'&&row.delivery==='sent'&&row.automaticPrivate===true&&!row.retracted
   &&afterReply(row.verification?.acceptedAt||row.initiativeSentAt||row.time,row.proactiveEpisode));
}

export function proactiveDenial(job,rows,lastIncoming,now=Date.now(),privateMinGapMinutes=0){
 if(!job.initiative||job.manualInitiative)return '';
 const own=rows.filter(r=>sameScope(r,job)&&now-r.at<CONTACT_HISTORY_MS);
 const episode=job.proactiveEpisode&&own.find(r=>r.episode===job.proactiveEpisode);
 const gap=Math.max(0,Math.min(1440,Number(privateMinGapMinutes)||0))*60_000;
 if(gap&&privateContact(job.chat)&&!job.commitmentId){
  if(episode){
   // A caption/text bubble queued after the image belongs to the same
   // intentional share. It is not a second proactive notification.
   if(job.afterImageId)return '';
   if(Number(lastIncoming||0)<=Number(episode.lastIncoming||0)){
    if(job.id&&episode.deliveryId===job.id)return '';
    if(job.id&&job.bubbleIndex===1&&job.proactiveParagraphBatch&&job.proactiveParagraphBatch===episode.paragraphBatch
      &&(!episode.secondDeliveryId||episode.secondDeliveryId===job.id))return '';
   }
   return '本次主动私聊已经占用一个通知，暂缓后续消息';
  }
  if(lastIncoming>0&&now-lastIncoming<Math.min(gap,30*60_000))return '刚聊过，先留一点安静时间';
  if(rows.some(r=>r.accountId===job.accountId&&privateContact(r.chat)&&now-r.at<gap))return '全账号主动私聊间隔还未到';
 }
 if(episode)return '';
 const text=contactText(job);
 // Decision probes have no payload. Check content when it actually reaches the outbox.
 if(!job.segments)return '';
 if(own.some(r=>now-r.at<6*3600000&&(text&&(r.texts||[]).includes(text)||!text&&job.fingerprint&&(r.fingerprints||[]).includes(job.fingerprint))))return '最近已经主动说过相同内容，不重复发送';
 const latest=Math.max(0,...own.map(r=>Number(r.at)||0));
 if(latest&&Number(lastIncoming||0)<=latest&&/^(?:你)?(?:在吗|在不在|怎么不回(?:我|消息)?|怎么还不回(?:我|消息)?|回我(?:一下)?|理理我|看到(?:了)?(?:就)?回(?:我)?(?:一下)?)(?:呀|啊|呢|嘛|哦|吧|啦)*$/.test(text))return '不重复追问在不在或催促回复';
 return '';
}
export function reserveProactive(job,rows,lastIncoming,now=Date.now()){
 const denial=proactiveDenial(job,rows,lastIncoming,now);if(denial)throw Error(denial);
 if(!job.initiative||job.manualInitiative)return false;
 const own=rows.find(r=>sameScope(r,job)&&r.episode===job.proactiveEpisode),text=contactText(job);
 if(own){if(job.id&&own.deliveryId===job.id)own.at=now;
  if(job.id&&job.bubbleIndex===1&&job.proactiveParagraphBatch&&job.proactiveParagraphBatch===own.paragraphBatch&&!own.secondDeliveryId)own.secondDeliveryId=job.id;
  own.texts||=[];own.fingerprints||=[];if(text&&!own.texts.includes(text))own.texts.push(text);if(job.fingerprint&&!own.fingerprints.includes(job.fingerprint))own.fingerprints.push(job.fingerprint);return false;}
 const value={accountId:job.accountId,personaId:job.personaId||'',chat:job.chat,episode:job.proactiveEpisode,deliveryId:job.id||'',...(job.bubbleIndex===0&&job.proactiveParagraphBatch?{paragraphBatch:job.proactiveParagraphBatch}:{}),at:now,lastIncoming:Number(lastIncoming)||0,texts:text?[text]:[],fingerprints:job.fingerprint?[job.fingerprint]:[]};
 rows.push(value);
 for(let i=rows.length-1;i>=0;i--)if(now-rows[i].at>=CONTACT_HISTORY_MS)rows.splice(i,1);
 const scoped=rows.filter(r=>sameScope(r,job));for(const old of scoped.slice(0,-32)){const i=rows.indexOf(old);if(i>=0)rows.splice(i,1);}
 return true;
}
