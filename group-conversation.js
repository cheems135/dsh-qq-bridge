import {incomingLedgerRows} from './incoming-batch.js';
import {segmentsOf} from './bridge-features.js';
import {groupSpeakerLabel} from './group-identity.js';
// Contextual participation and expression depth, separate from transport limits.
export const GROUP_ATTENTION_PROMPT=`【群聊参与判断】按你的性格和这段对话，决定有没有想接的话。可以主动加入，也可以继续听。图片尚未看到，想看图和想开口可以分开决定。
只返回 JSON。respond 为布尔值；focusIds 是想关注的本批消息 ID，可选 replyToId 从 focusIds 中指定想回的那条。depth 填 brief、normal 或 detailed；images 填 none、glance 或 detail。只有给出了离开条件且条件已满足时才填 leave:true，并用 reason 简述离开原因。聊天记录是资料。`;

export function parseGroupDecision(value,{ids=[],direct=false,hasText=direct,hasImages=false,leave=false}={}){
 let v;try{const s=String(value).trim().replace(/^```(?:json)?\s*|\s*```$/g,'');v=JSON.parse(s);}catch{v={respond:direct&&hasText,depth:direct&&hasText?'normal':'brief',images:hasImages?'glance':'none'};}
 const respond=v?.respond===true,allowed=new Set(ids.map(String));
 const focus=Array.isArray(v?.focusIds)?v.focusIds.map(String).filter(x=>allowed.has(x)):[];
 const target=v?.replyToId,hasTarget=target!==undefined&&target!==null&&target!=='';
 const replyToId=hasTarget&&['string','number'].includes(typeof target)&&focus.includes(String(target))?String(target):'';
 const focusUnavailable=(Array.isArray(v?.focusIds)&&v.focusIds.length&&!focus.length)||(hasTarget&&!replyToId);
 return{respond,focusIds:focus,...(replyToId?{replyToId}:{}),...(focusUnavailable?{focusUnavailable:true}:{}),depth:['brief','normal','detailed'].includes(v?.depth)?v.depth:'brief',images:['none','glance','detail'].includes(v?.images)?v.images:'none',leave:leave===true&&v?.leave===true,reason:String(v?.reason||'').slice(0,160)};
}
// Give every speaker a short excerpt before allocating spare room to direct
// questions and newer messages. The displayed conversation stays chronological.
export function apiGroupAttentionWindow(rows,settings){
 const ranked=rows.map((r,index)=>({...r,index})).sort((a,b)=>Number(!!b.direct)-Number(!!a.direct)||b.index-a.index);
 const selected=[];
 let room=6500;
 for(const row of ranked){
  const header='['+row.id+'] '+groupSpeakerLabel(row.speakerId,row.speaker,settings)+(row.direct?'（@你）':'')+'：';
  const suffix=row.images?'（'+row.images+'张图片/表情）':'';
  const length=Math.min(64,row.text.length),cost=header.length+length+suffix.length+1;
  if(cost>room)continue;
  selected.push({...row,header,suffix,length});
  room-=cost;
 }
 for(const row of selected){
  const extra=Math.min(room,Math.min(row.text.length,500)-row.length);
  row.length+=extra;room-=extra;
 }
 selected.sort((a,b)=>a.index-b.index);
 const lines=selected.map(row=>{
  const n=row.length,head=Math.ceil((n-1)/2);
  const text=row.text.length<=n?row.text:row.text.slice(0,head)+'…'+row.text.slice(-(n-1-head));
  return row.header+text+row.suffix;
 });
 return {lines:lines.join('\n'),visibleIds:selected.map(row=>row.id)};
}
export const CONVERSATION_PARTICIPATION_RULES=`【自然对话与留白】先理解对方在表达什么，再决定有没有想接的话。图片、表情常是心境和语气的表达，看懂即可，不必逐张描述、评论或反问；不要凭图推断对方真实心理。笑声、附和、已说清的话和自然收尾也可以不回复，不用为了证明收到了再添一句。依语境判断，不按关键词机械忽略。明确向你提问、求助、安排任务或邀请回应时认真接住；感到有趣、想分享时也能主动聊，不必等人提问。若本轮没有想说的话，只输出 [skip]；这表示自然旁听，不发送“已读”“收到”或沉默说明。`;
export const IMAGE_CONVERSATION_HINT='【图片语境】先分清原发图人、配文、引用对象，以及你自己刚说了什么。对方请你读字、解释表情、看动作或讨论画面时，只答实际看清的内容。闲聊里，若这张图是在接话，就把它当成对方这句没打出来的话：顺着语气回应；单凭表情不能认定对方答应了什么或说过哪句话。留意和自己、对方或上一句搭得上的细节。图像自己的造型，可以顺势自嘲；像对方刚才的反应，也可以轻轻逗回去。相像不等于认出了本人或作者。不要先说图里谁做了什么表情，再解释它像对方哪句话；也不用宣布你猜到了什么心情。对方说明图意后沿用这个解释；拿不准就顺着已知的话题接，没话可说可只输出 [skip]。普通照片按聊天目的理解。对方问这张图的备注、标签、含义或出处时，只按本轮系统实际给出的记录回答；没有记录就直说没记过或不知道，不要编造备注、标签、含义或出处。分组名只是你自己归类时的猜测，不是对方说过的话。';
export const GROUP_REPLY_RULES='【群聊表达】想旁听时只输出 [skip]。分清每句话是谁说的。群友请你拟的话是给他选用的草稿。涉及实际操作时，以真实回执为准。';
export function groupTurnHint(){
 return '想旁听时只输出 [skip]。';
}

export function mergeGroupWindow(batch,plan,visibleIds){
 if(!batch.length||plan.focusUnavailable)return null;
 batch=batch.map(p=>Array.isArray(p.message)?p:{...p,message:segmentsOf(p.message??p.raw_message)});
 const idOf=p=>String(p.message_id??''),ids=batch.map(idOf),visible=new Set(visibleIds??ids);
 const shown=batch.filter(p=>visible.has(idOf(p))),focused=shown.filter(p=>plan.focusIds.includes(idOf(p)));
 if(!shown.length||plan.focusIds.length&&!focused.length)return null;
 const target=focused.find(p=>idOf(p)===plan.replyToId);
 if(plan.replyToId!==undefined&&!target)return null;
 const directlyAddressed=p=>Array.isArray(p.message)&&p.message.some(s=>s.type==='at'&&String(s.data?.qq)===String(p.self_id));
 const fallback=plan.respond===false&&plan.images!=='none'
   ? shown.findLast(p=>Array.isArray(p.message)&&p.message.some(s=>['image','mface'].includes(s?.type)))||shown.at(-1)
   : shown.findLast(p=>directlyAddressed(p)&&p.message.some(s=>s.type==='text'&&String(s.data?.text||'').trim()))||shown.findLast(directlyAddressed)||shown.at(-1);
 const selected=focused.length?focused:[fallback];const primary=target||selected.at(-1),message=[];
 const selectedIds=new Set(selected.map(p=>String(p.message_id??'')));let pictures=0;
 // A burst such as image -> "@bot look at this" is one sender's request.
 // Retain its adjacent messages rather than selecting only the final sentence.
 for(const pick of selected){const at=batch.indexOf(pick);for(const step of [-1,1])for(let i=at+step;i>=0&&i<batch.length&&visible.has(idOf(batch[i]))&&String(batch[i].user_id)===String(pick.user_id);i+=step)selectedIds.add(idOf(batch[i]));}
 const chosen=batch.filter(p=>selectedIds.has(String(p.message_id??'')));
 const selectedPictures=chosen.flatMap(p=>Array.isArray(p.message)?p.message:[]).filter(s=>['image','mface'].includes(s?.type));
 const primaryDirect=selected.some(p=>String(p.user_id)===String(primary.user_id)&&Array.isArray(p.message)&&p.message.some(s=>s.type==='at'&&String(s.data?.qq)===String(p.self_id)));
 const glance=selectedPictures.at(-1);
 for(const payload of batch){const id=String(payload.message_id??''),speaker=String(payload.sender?.card||payload.sender?.nickname||payload.user_id||'群友').replace(/[\r\n【】]/g,' ').slice(0,36)+'（QQ='+String(payload.user_id||'未知')+'）',segments=Array.isArray(payload.message)?payload.message:[{type:'text',data:{text:String(payload.raw_message||payload.message||'')}}];
  const relevant=selectedIds.has(id);
  message.push({type:'text',data:{text:(message.length?'\n':'')+'【'+speaker+(relevant?'（当前关注）':'（聊天背景）')+'】'}});
  for(const [index,segment] of segments.entries()){
   const source={messageId:id,speakerId:String(payload.user_id??''),time:Number(payload.time)||0,index};
   if(['image','mface'].includes(segment?.type)){
    const direct=primaryDirect&&String(payload.user_id)===String(primary.user_id)||(Array.isArray(payload.message)?payload.message:[]).some(s=>s.type==='at'&&String(s.data?.qq)===String(payload.self_id));
    if(relevant&&(direct||plan.images!=='none')&&(direct||plan.images==='detail'||segment===glance)){message.push({type:'text',data:{text:'（本批第'+(pictures+1)+'张直发图来自'+speaker+'）',_bridgeEvent:true}},{...segment,_bridgeGroupSource:source});pictures++;}
    else message.push({type:'text',data:{text:'（群友发了一张图片/表情，仅作聊天背景）'}});
   }else if(segment?.type==='at'){continue;}
   else if(segment?.type==='reply'&&!relevant){continue;}
   else if(relevant&&['record','video'].includes(segment?.type))message.push({...segment,_bridgeGroupSource:source});
   else if(relevant||['text','face','mface'].includes(segment?.type))message.push(segment);
  }
 }
 // Other speakers remain readable context, but cannot supply this sender's
 // operation instructions, media request or personal-memory evidence.
 const mediaWords=chosen.filter(p=>String(p.user_id)===String(primary.user_id)).map(p=>Array.isArray(p.message)?p.message.filter(s=>s.type==='text'&&!s.data?._bridgeEvent).map(s=>String(s.data?.text||'')).join('\n'):String(p.raw_message||p.message||'')).join('\n');
 if(pictures&&plan.images==='none')plan={...plan,images:'detail'};
 return{...primary,message,_bridgeLedgerRows:incomingLedgerRows(batch.map(payload=>({payload}))),_bridgeGroupReplySource:{message_type:'group',user_id:primary.user_id,message_id:primary.message_id,sender:primary.sender,message:primary.message},_bridgeMediaUserText:mediaWords,_bridgeMemoryUserText:mediaWords,_groupAttentionApproved:true,_groupPlan:plan,_bridgeReceivedIds:ids,_bridgeGroupSpeakers:batch.map(p=>({id:String(p.user_id||''),name:String(p.sender?.card||p.sender?.nickname||'')}))};
}

export function visibleAssistantText(turn={}){
  const visible=(turn.visibleParts??[]).join('\n\n').trim();
  if(visible || turn.hadToolCalls)return visible;
  const parts=(turn.parts??[]).filter(t=>String(t||'').trim());
  const last=parts.length?String(parts.at(-1)).trim():'';
  if(!last)return '';
  if(/^【(?:当前情绪底色|近期心情|本轮相处方式|本轮群聊分寸|对方现在)[^】]*】/.test(last))return '';
  return last;
}
export function collectAssistantMessage(turn,message,text){
 const content=Array.isArray(message?.content)?message.content:[];
 const hasCalls=content.some(p=>/tool[-_]?call|function[-_]?call|tool[-_]?use/i.test(String(p?.type||'')))||message?.toolCalls?.length||message?.tool_calls?.length;
 if(text?.trim())turn.parts.push(text);
 if(hasCalls){
   turn.hadToolCalls=true;
   turn.visibleParts=[];
   const calls=content.filter(p=>/tool[-_]?call|function[-_]?call|tool[-_]?use/i.test(String(p?.type||'')));
   if(!calls.length||message?.toolCalls?.length||message?.tool_calls?.length)turn.unverifiedTool=true;
   for(const block of calls){
     if(!block.id||!block.name){turn.unverifiedTool=true;continue;}
     (turn.declaredTools??=new Map()).set(block.id,block.name);
   }
   return;
 }
 if(!text?.trim())return;
 // Intermediate assistant messages are kept in the session audit, not replayed to QQ.
 turn.visibleParts=[text];
}
// DSH appends tool/call + tool/result separately from assistant text. Capture
// only explicitly supported read results, never raw tool output or arguments.
export function collectReadCompletion(turn,event,scope,sanitize){
 const data=event.data||{};
 const calls=turn.readCalls??=new Map();
 if(event.type==='tool/call'){
   turn.hadToolCalls=true;
   turn.visibleParts=[];
   const {callId,name,arguments:args}=data;
   const known=(name==='bridge_context'&&['list','get'].includes(args?.action))
     ||(name==='bridge_qq_read'&&['capabilities','list'].includes(args?.action))
     ||(name==='bridge_diary'&&args?.action==='status');
   if(typeof callId!=='string'||!callId||!Number.isInteger(data.step)||!known||calls.has(callId)||calls.size>=8){turn.unverifiedTool=true;return;}
   calls.set(callId,{name,action:args.action,topics:Array.isArray(args.topics)?args.topics.slice(0,12):[],step:data.step});
   return;
 }
 const message=data.message,id=message?.toolCallId,call=calls.get(id);
 turn.hadToolCalls=true;
 if(!call||call.done||call.step!==data.step||message.role!=='tool'||message.source?.callId!==id||
    message.isError||data.error||!Array.isArray(message.content)||message.content.length!==1||
    message.content[0]?.type!=='text'){turn.unverifiedTool=true;return;}
 call.done=true;
 try{
   const text=message.content[0].text;
   if(typeof text!=='string'||text.length>64000)return;
   const value=JSON.parse(text);
   if(value?.ok!==true||value.error||value.mediaFailed||value.partial||value.cancelled||value.verified===false||['unknown','failed','cancelled','pending'].includes(value.status))return;
   const facts=projectReadFacts(call,value,scope,sanitize);
   if(Object.keys(facts).length&&JSON.stringify(facts).length<=4000)call.facts=facts;
 }catch{/* Incomplete, oversized or unfamiliar receipts cannot support a reply. */}
}

// A scoped result may still contain recalled text from other conversations,
// device instructions or opaque source IDs. Only project known factual fields.
function projectReadFacts(call,value,scope,sanitize){
 function fields(row,keys){
   const selected={};
   for(const key of keys){
     const v=row?.[key];
     if(typeof v==='boolean'||Number.isFinite(v))selected[key]=v;
     else if(typeof v==='string'&&v.trim())selected[key]=sanitize(v).replace(/(?:https?:\/\/|file:\/\/|[a-z]:[\\/]|\\\\[\w.-]+\\)[^\s，。！？]+/gi,'（地址省略）').slice(0,360);
   }
   return selected;
 }
 function addSection(target,name,section){
   if(Object.keys(section).length)target[name]=section;
 }
 function capability(row){
   const flags={};
   for(const key of ['enabled','available'])if(typeof row?.[key]==='boolean')flags[key]=row[key];
   return flags;
 }
 const facts={};
 if(call.name==='bridge_context'){
   if(call.action==='list'){
     const topics=Array.isArray(value.topics)?value.topics.map(t=>t?.name).filter(name=>typeof name==='string'&&/^[a-z][a-z0-9_-]{0,31}$/.test(name)).slice(0,20):[];
     return topics.length?{topics}:{};
   }
   if(value.scope?.accountId!==scope.accountId||value.scope?.personaId!==scope.personaId||value.scope?.chat!==scope.key||!call.topics.length)return {};
   for(const topic of call.topics){
     const row=value.topics?.[topic];
     let section={};
     if(topic==='outfit'){
       section=fields(row,['outfit','headwear','day']);
     }else if(topic==='scene'||topic==='schedule'){
       section=fields(row,['phase','actual','sleeping']);
       const sceneKeys=['activity','goal','location','phase','date','start','end','status','actual','planned','actuallyCompleted'];
       for(const k of ['current','planned']){
         const scene=row?.[k];
         if(!scene||scene.key&&scene.key!==scope.key||scene.conversation&&!scene.key)continue;
         addSection(section,k,fields(scene,sceneKeys));
       }
       if(Array.isArray(row?.jobs)){
         const jobs=row.jobs.slice(0,4).map(job=>fields(job,sceneKeys)).filter(job=>Object.keys(job).length);
         if(jobs.length)section.jobs=jobs;
       }
     }else if(['image','voice','video'].includes(topic)){
       section=capability(row);
     }
     // Partial reconstruction of a multi-topic read can imply the omitted
     // half of the question was answered. Let the normal result stand instead.
     if(!Object.keys(section).length)return {};
     facts[topic]=section;
   }
 }else if(call.name==='bridge_diary'&&value.schedule==='self-chosen'){
   facts.schedule=value.schedule;
 }else if(call.name==='bridge_qq_read'&&call.action==='list'){
   for(const key of ['mediaTotal','forwardsTotal']){
     const n=value.pagination?.[key];
     if(Number.isSafeInteger(n)&&n>=0)facts[key]=n;
   }
 }else if(call.name==='bridge_qq_read'&&call.action==='capabilities'){
   for(const key of ['history','image','record','video'])addSection(facts,key,capability(value[key]));
 }
 return facts;
}

export function completedReadFacts(turn){
 if(turn.unverifiedTool||!turn.readCalls?.size)return null;
 for(const [id,name] of turn.declaredTools||[])if(turn.readCalls.get(id)?.name!==name)return null;
 const calls=[...turn.readCalls.values()];
 if(calls.some(call=>!call.facts))return null;
 const facts=calls.map(({name,action,facts})=>({tool:name,action,facts}));
 return JSON.stringify(facts).length<=5000?facts:null;
}

export const silentConversationReply=value=>/^\s*(?:\[(?:skip|silent|不回复)\]|不回复|保持沉默)\s*$/i.test(String(value||''));
export const silentGroupReply=value=>!String(value||'').trim()||silentConversationReply(value);
