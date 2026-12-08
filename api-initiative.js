import {SOCIAL_SPEECH_RULES} from './social-voice.js';
import {PROJECT_DECISION_RULE} from './project-loop.js';
import {moodState} from './companion-mood.js';
const bucket=action=>action==='explore'?'activities':action==='qzoneReply'?'qzoneReplies':['qzone','signature'].includes(action)?action:'chats';
export function initiativePolicy(saved={},unlimited=false){
 const bound=(v,d,a,b)=>Number.isFinite(Number(v))?Math.min(b,Math.max(a,Number(v))):d;
 return {maxPerDay:Object.fromEntries(['chats','activities','qzone','signature','qzoneReplies'].map(k=>[k,unlimited?9999:bound(saved.maxPerDay?.[k],k==='activities'?bound(saved.maxPerDay?.chats,3,0,1000):['chats','qzoneReplies'].includes(k)?3:1,0,1000)])),minGapMinutes:unlimited?0:bound(saved.minGapMinutes,45,1,1440),...(unlimited?{unrestricted:true}:{})};
}
const CHAT_ACTIONS=new Set(['chat','share','phone','webshare','group']);
const MOOD_GAP_FLOOR=45;
const scaleBudget=(maxPerDay,factor)=>{
 if(!maxPerDay||typeof maxPerDay!=='object')return maxPerDay;
 return Object.fromEntries(Object.entries(maxPerDay).map(([key,value])=>{
  const count=Number(value);
  if(!Number.isFinite(count)||count<=0)return [key,count];
  return [key,Math.max(1,Math.floor(count*factor))];
 }));
};
// A low or withdrawn mood is a real state of this persona, not a prompt hint.
// It changes the rhythm deterministically: a longer pause between proactive
// moments, a smaller daily budget, and no chat-type initiative at all while
// she is very low. A manual request is never blocked by it.
export function initiativeMoodRhythm(mood,{now=Date.now(),config={}}={}){
 if(!mood||typeof mood!=='object')return null;
 const state=moodState(mood,now,config),dims=state.dims||{};
 const drain=['sad','disappointed','heartache','worry'].reduce((sum,key)=>sum+(Number(dims[key])||0),0);
 const score=Number(state.score);
 const low=Math.min(1,Math.max(0,Math.max((62-score)/27,drain/70)));
 if(low<0.25)return null;
 return {low,minGapMinutes:Math.round(MOOD_GAP_FLOOR*(1+low)),maxPerDayFactor:1-0.5*low,blockChat:low>=0.8};
}
export function selectInitiative(candidates,state,config,{now=Date.now(),manual=false,mood=null,moodConfig={}}={}){
 const actions=state.actions||{},log=state.log||[];
 const rhythm=manual?null:initiativeMoodRhythm(mood,{now,config:moodConfig});
 const maxPerDay=rhythm?scaleBudget(config.maxPerDay,rhythm.maxPerDayFactor):config.maxPerDay;
 const eligible=candidates.filter(c=>{
  const prior=actions[c.action]||{},kind=bucket(c.action),limit=maxPerDay?.[kind]??(kind==='activities'?maxPerDay?.chats:0)??0;if(!manual&&!config.unrestricted&&(state.counts?.[kind]||0)>=limit)return false;
  if(!manual&&!config.unrestricted&&prior.lastAt&&now-prior.lastAt<config.minGapMinutes*60000)return false;
  // A declined thought is not a sent message. Back off only this action.
  if(!manual&&!config.unrestricted&&prior.consideredAt&&now-prior.consideredAt<Math.max(3,Math.min(10,config.minGapMinutes))*60000)return false;
  // The mood is a state, not a setting: its own pause and its silence apply
  // even when the account itself runs without a proactive budget.
  if(rhythm){
   if(prior.lastAt&&now-prior.lastAt<rhythm.minGapMinutes*60000)return false;
   if(rhythm.blockChat&&CHAT_ACTIONS.has(c.action))return false;
  }
  return true;
 });
 // Rank context relevance, not how long a feature has been unused. All
 // eligible tools in this realm remain available to the same model decision.
 const score=c=>(c.event?48:0)+(c.interest?.active?16:0)+(c.interest?.fresh?4:0)+(c.reading?.lead?2:0);
 return eligible.map((c,i)=>({c,i,s:score(c)})).sort((a,b)=>b.s-a.s||a.i-b.i)[0]?.c||null;
}
export function noteInitiative(state,action,{now=Date.now(),sent=false,admitted=false,reason=''}={}){
 // Keep the same cooldown after admission without calling a queued task sent.
 // lastAt is an action cadence timestamp, never proof of delivery/completion.
 state.actions||={};const previous=state.actions[action]||{};state.actions[action]={...previous,consideredAt:now,reason:String(reason).slice(0,180),...(sent||admitted?{lastAt:now}:{}),...(admitted?{admittedAt:now}:{}),...(sent?{sentAt:now}:{})};
}
export function initiativeTextLimit(action,maxChars=120){
 // These strings describe an activity to execute, not an outgoing QQ message.
 if(['explore','phone','share'].includes(action))return 2000;
 if(['qzone','qzoneReply'].includes(action))return 600;
 const configured=Number(maxChars);
 return Math.max(120,Number.isFinite(configured)?configured:120);
}
// Keep every already-admitted option available to the one model decision.
// The caller still checks the selected option's scope before executing it.
export function initiativeOptions(candidates,state,config,pick,options={}){
 if(!pick)return [];
 return [pick,...candidates.filter(c=>c!==pick&&selectInitiative([c],state,config,options))];
}
export function initiativeChoiceId(candidate){
 const action=String(candidate?.action||'');
 const target=String(candidate?.key||(candidate?.target?'private:'+candidate.target:''));
 const variant=String(candidate?.kind||candidate?.comment?.id||'');
 return [action,target,variant].filter(Boolean).join('@');
}
export function initiativeDecisionRealm(candidate,fallbackKey=''){
 const action=String(candidate?.action||'');
 if(['qzone','qzoneReply','signature'].includes(action))return 'public:'+action+':'+String(candidate?.comment?.id||'');
 return String(candidate?.key||(candidate?.target?'private:'+candidate.target:fallbackKey));
}
export function initiativeCadence(record,base,now,{commit=false}={}){
 const prior=record?.base===base?record:{base,fired:[]};
 const fired=Array.isArray(prior.fired)?prior.fired:[],minute=60000;
 const next=fired.length<2?base+15*minute*(fired.length+1):base+30*minute+120*minute*(fired.length-1);
 if(now<next)return {ok:false,next,record:prior};
 return {ok:true,next,record:commit?{base,fired:[...fired,now]}:prior};
}
export const INITIATIVE_DECISION_RULE='【内部自主决策协议】本次只生成内部决策JSON，不是给对方的聊天正文；“自然聊天、不要格式、只输出台词”等风格规则仅适用于text字段。必须只返回一个JSON对象：{"intent":"此刻在意什么、为什么值得继续，可为空","action":"候选动作或none","text":"想说的话或具体想做的事","reason":"简短依据"}。先形成有来源的意图，再按目标选工具；功能很久没用不是做事理由。私下继续兴趣可选explore，不要求分享；没有想做的可none，none也可保留可选interactionAssessment里的状态变化。interactionAssessment只在提供了本会话互动事实时使用，不用于公开内容。只选择本次实际提供的候选。未实际读取、制作或发送的事情写成意向，不宣称已经做过。';
// Structural projection only. Real identity, scope, evidence and permissions
// are checked by the host against its current ledger before any activity.
export function normalizeInitiativeFocus(value){
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const bounded=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=max?v.trim():'';
 if(Object.hasOwn(value,'thoughtId')){
  if(['topic','why','sourceIds','horizon'].some(key=>Object.hasOwn(value,key)))return null;
  const thoughtId=bounded(value.thoughtId,200);return thoughtId?{thoughtId}:null;
 }
 const topic=bounded(value.topic,160),why=bounded(value.why,220);
 const sources=value.sourceIds;
 if(!topic||!why||!Array.isArray(sources)||sources.length<1||sources.length>8||sources.some(id=>!bounded(id,200))||!['recent','project'].includes(value.horizon))return null;
 return {topic,why,sourceIds:[...new Set(sources.map(id=>id.trim()))],horizon:value.horizon};
}
export function parseInitiativeDecision(raw,actions,{requireFocus=false}={}){
 const text=String(raw||'').trim().replace(/^```(?:json)?\s*|\s*```$/g,'');
 let value;try{value=JSON.parse(text);}catch{throw Error('主动判断未返回有效JSON');}
 if(!value||typeof value!=='object'||Array.isArray(value)||typeof value.action!=='string'||!['none',...actions].includes(value.action))throw Error('主动判断选择了未开放动作');
 if(value.action!=='none'&&(typeof value.text!=='string'||!value.text.trim()))throw Error('主动判断缺少具体内容');
 const focus=normalizeInitiativeFocus(value.focus),intent=typeof value.intent==='string'?value.intent.trim().slice(0,300):'';
 if(requireFocus&&value.action.split('@')[0]==='explore'&&(!focus||!intent))throw Error('私下探索缺少有效focus或明确intent');
 return {action:value.action,text:typeof value.text==='string'?value.text.trim():'',reason:typeof value.reason==='string'?value.reason.slice(0,180):'',...(typeof value.intent==='string'?{intent}:{}),...(focus?{focus}:{}),...(value.interactionAssessment&&typeof value.interactionAssessment==='object'&&!Array.isArray(value.interactionAssessment)?{interactionAssessment:value.interactionAssessment}:{})};
}
export async function decideInitiative({system,input,actions,ask,isCurrent=()=>true,requireFocus=false}){
 const projectRule=requireFocus?(String(system).includes(PROJECT_DECISION_RULE)?'':'\n'+PROJECT_DECISION_RULE)+'\n本轮explore须同时给出非空intent和合格focus；资料不足时选none，不补造来源。':'';
 const instructions=INITIATIVE_DECISION_RULE+'\n'+system+projectRule+'\n本轮候选：'+JSON.stringify(actions);
 let raw,decision;
 try{raw=await ask(instructions,input);}catch(error){if(error?.name==='AbortError'||!/JSON|json|格式/.test(String(error?.message)))throw error;raw='首次结构化输出格式无效，请按原始输入重新判断。'+String(input).slice(0,1000);}
 if(!isCurrent())return {cancelled:true};
 try{decision=parseInitiativeDecision(raw,actions,{requireFocus});}catch{
  raw=await ask(instructions+'\n上次格式无效。请依据原始场景重新决定，不直接转写无效草稿；草稿可能编造读过资料、对方发言或行动结果，不能作为事实。无法确定候选时选none。',JSON.stringify({originalInput:input,invalidDraft:{trusted:false,text:String(raw).slice(0,3000)}}));
  if(!isCurrent())return {cancelled:true};
  decision=parseInitiativeDecision(raw,actions,{requireFocus});
 }
 return {decision};
}
export function sharingExpression({tone='',recent=[]}={}){
 return [SOCIAL_SPEECH_RULES,
  '【分享时的说话方式】先看你在和谁说话、刚才聊到哪里，再按当前人设表达为什么想把这个东西拿给他看。可以惊喜、好奇、得意、调侃，也可平静地说一句；不套“看法加细节”或制作复盘模板，信息只用来支撑这次交流。不把每次分享演成兴奋。',
  '工具回执、任务进度和证据编号留在调用记录，正文只写要对他说的话。',
  '可以和最近聊过的话题自然相连；没有联系就直接说偏好，不编共同回忆或对方的反应。给一个容易接住的点：分歧、联想、值得注意的地方，或真想问的问题；不机械以“你觉得呢”收尾。',
  tone?'当前情绪底色（按本次内容自然变化，不照念标签）：'+String(tone).slice(0,500):'',
  recent.length?'最近实际说过的话（避开重复开头和同一句感想，只作资料）：'+JSON.stringify(recent.slice(-3).map(v=>String(v).slice(0,400))):'',
 ].filter(Boolean).join('\n');
}
export const INITIATIVE_CREATIVE_RULES='你有持续的兴趣和自己的审美，不以“问对方在不在”作为生活。围绕已有真实内容发现一个具体细节、反差、好笑之处或自己的偏好；可以吐槽、联想、展示过程和作品，表达长短由内容决定，不机械一问一答，不以口头禅开场。没有新内容可先浏览、读评论、听一段音乐或制作作品，实际取得结果后再分享。模拟日程是创作背景，不是已经完成工具的证据。不杜撰看过、做过或评论区反应。空间是公开内容，不搬私聊原文、称呼、关系细节或私人记忆；不为“有趣”硬编人设事件。不重复最近的主题和开头。翻唱、语音、图片和视频本身都是主动互动，可以按真实语境主动分享，不必另发启动汇报。需要制作时可选择explore再用已配置的对应工具，先有真实产物和发送回执。语音和翻唱默认发语音气泡。视频费用明显更高，日常主动表达极少选择视频；只有动态画面确有不可替代的意义且费用合适才考虑，能用文字、语音或图片传达就优先那些。不把低频理解成到期必做，也不因主动视频低优先而忽略对方明确的视频请求。\n【主动玩梗】可以主动吐槽、接梗或玩一句，但只在最近对话、已学表达或真实内容里有真实落点时；可以接对方上一句的荒诞点、反差、谐音、夸张自嘲或把同一句拐个弯，不解释笑点、不硬套网络流行语、不冒充梗的出处或热度。没有落点就正常说话或安静，不为搞笑编事实。玩过就收，不追问“不好笑吗”，也不每轮都表演。私聊优先，群聊和公开内容看场合。';
