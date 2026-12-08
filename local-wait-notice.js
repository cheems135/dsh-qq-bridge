import {cleanLocalReply,needsDialogueRepair,similarNotice} from './local-reply.js';
import {issueFacts} from './local-issue-reply.js';
export {similarNotice};
export function cleanWaitNotice(value){
 const text=cleanLocalReply(value);
 if(!text||text.length>70||needsDialogueRepair(text)||/[\[\]{}<>`]|https?:|[A-Za-z]:[\\/]|已经|完成了|生成好了|发给你了|送达|\d+\s*(?:秒|分钟)/i.test(text))return '';
 return text;
}
// A wait is a fact about the real task. The model may say it in its own
// voice; without one the fallback states what is running, what is confirmed
// and what is still unverified, and never repeats the same sentence twice.
const WAIT_FACTS={
 queue:{object:'这一轮',state:'还排在前面，没开始',confirmed:'这一轮确实排上了队',pending:'前面那件事做完才会轮到它'},
 running:{object:'这一轮',state:'还在跑，没拿到结果',confirmed:'这一轮确实在执行',pending:'最后能不能出结果还看不到'},
 image:{object:'这张图',state:'还在生成，没拿到成品',confirmed:'这次确实送过去让那边画了',pending:'成品能不能出来、出来是什么样都还不知道'},
 video:{object:'这段视频',state:'还在生成，没拿到成品',confirmed:'这次确实送过去让那边做了',pending:'成品能不能出来、出来是什么样都还不知道'},
 speech:{object:'这段语音',state:'还在合成，没拿到成品',confirmed:'这次确实送过去让那边出声了',pending:'音频能不能出来、出来是什么样都还不知道'},
};
const WAIT_STATEMENTS=[
 facts=>facts.object+facts.state+'。'+facts.confirmed+'，'+facts.pending+'。',
 facts=>facts.confirmed+'。'+facts.object+facts.state+'，'+facts.pending+'。',
 facts=>facts.object+facts.state+'，'+facts.pending+'。'+facts.confirmed+'。',
];
export function fallbackWaitNotice(kind,style='natural',recent=[]){
 const facts=WAIT_FACTS[kind]||WAIT_FACTS.running;
 return WAIT_STATEMENTS.map(build=>build(facts)).find(text=>!recent.some(old=>similarNotice(old,text)))||'';
}
export function personaWaitStyle(prompt=''){const text=String(prompt);if(/傲娇|毒舌|嘴硬/.test(text))return 'playful';if(/严谨|正式|敬语|礼貌克制/.test(text))return 'formal';if(/温柔|柔和|体贴/.test(text))return 'gentle';return 'natural';}
export const WAIT_NOTICE_RULE='直接执行本轮真实工具，不声称工具已完成。要告诉对方你在等什么，就在这次工具调用里带上 waitText，用你自己的话说清楚现在等的是哪一步、哪些还没确认，不要写固定等待台词，也不要承诺马上补发或已经完成。未取得结果时，程序会在等待达到180秒后核对状态并如实说明；不要提前或重复发送等待消息。';
export function createWaitNotice({emit=()=>{},style='natural',recent=[],remember=()=>{},delayMs=10000,setTimer=setTimeout,clearTimer=clearTimeout}={}){
 let timer=null,pendingKind='',sent=false,notice='';
 const announce=kind=>{if(sent||!notice)return false;if(timer)clearTimer(timer);timer=null;pendingKind='';sent=true;remember(notice);emit({type:'notice',kind,source:'model',text:notice});return true;};
 return {announce,get hasText(){return !!notice;},set(value){const text=cleanWaitNotice(value);notice=recent.some(old=>similarNotice(old,text))?'':text;},start(kind){if(sent||!['queue','image','video','speech'].includes(kind))return;if(timer){if(pendingKind===kind||kind==='queue')return;clearTimer(timer);}pendingKind=kind;timer=setTimer(()=>{timer=null;pendingKind='';if(sent)return;const text=notice||fallbackWaitNotice(kind,style,recent);if(!text)return;sent=true;remember(text);emit({type:'notice',kind,source:notice?'model':'fallback',text});},delayMs);timer?.unref?.();},stop(kind){if(kind&&pendingKind!==kind)return;if(timer)clearTimer(timer);timer=null;pendingKind='';},get sent(){return sent;}};
}

// The deadline check reports the state it actually found and the real reason
// behind it, instead of one fixed sentence per state.
const MONITOR_FACTS={
 failed:{object:'这次执行',state:'没成功',confirmed:'我这边确实收到了失败的回音',pending:'最终结果有没有出来，现在还说不准'},
 queued:{object:'这一轮',state:'还排在前面，没开始',confirmed:'这一轮确实还在排队',pending:'要等多久才轮到它还不知道'},
 running:{object:'这一轮',state:'还在跑，没拿到结果',confirmed:'这一轮确实还在执行',pending:'最后能不能出结果还看不到'},
 unknown:{object:'这一轮',state:'的实际状态没查出来',confirmed:'我这边没查到状态',pending:'那边到底还在不在跑还不知道'},
};
export function createTaskWaitMonitor({getStatus=async()=>({state:'unknown'}),emit=()=>{},style='natural',delayMs=180000,setTimer=setTimeout,clearTimer=clearTimeout}={}){
 let timer=null,closed=false,started=false;
 return {start(){if(started||closed)return;started=true;timer=setTimer(async()=>{timer=null;let status;try{status=await getStatus();}catch{status={state:'unknown'};}if(closed||status?.state==='done')return;
 const state=String(status?.state||'unknown'),reason=String(status?.reason||''),issue=issueFacts(reason,{kind:'task'});
 const base=MONITOR_FACTS[state]||MONITOR_FACTS.unknown;
 const head=state==='failed'?base.state+'：'+issue.fact:base.state;
 emit({type:'notice',kind:'status',source:'status',status:state,category:issue.category,text:base.object+head+'。'+base.confirmed+'，'+base.pending+'。'});},delayMs);timer?.unref?.();},stop(){closed=true;if(timer!==null)clearTimer(timer);timer=null;}};
}
