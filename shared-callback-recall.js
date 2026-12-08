import {memoryTokens} from './memory-engine.js';
import {conversationStep} from './conversation-care.js';
import {ownClauses} from './companion-insight.js';

const HOUR=3600000;
const casualIntents=new Set(['chat','listen','celebrate','answer','story']);
const tooSerious=/丧事|追悼|去世|病危|急诊|住院|急救|自杀|自残|确诊|家暴|葬礼|不想活|别(?:逗|闹|开玩笑)|不开玩笑|不想(?:听|玩|接).{0,5}梗|没(?:心情|心思).{0,8}(?:玩|笑|逗)|不太想笑|认真的|认真(?:点|说|问)|正经(?:点|说|问)|说正事|不好笑/u;
const hasTask=/^(?:[／/]|(?:请问[，,\s]*)?(?:请帮|麻烦你|帮我(?:查|找|算|写|看|发|改|画|剪)|请(?:查|找|算|写|改|画)))|(?:多少钱|步骤|报错|验证码|怎么(?:修|安装|配置|操作)|工作流|翻译成)|https?:\/\//iu;
const commonWords=new Set('上次 我们 咱们 昨天 最近 已经 还是 后来 然后 一直 一起 真的 结果 时候 这次 一会 觉得 只是 看看 今天 刚刚 一个 那个 发现'.split(' '));

function tokens(value){
  return memoryTokens(value).filter(word=>!commonWords.has(word)&&!word.startsWith('memory'));
}
function compact(value){
  return String(value??'').normalize('NFKC').toLowerCase().replace(/[\p{Z}\p{P}\p{S}\s]/gu,'');
}
function clean(value,max){
  return String(value??'').replace(/[\x00-\x1f]/gu,' ').trim().slice(0,max);
}
function ordinaryTurn(words,intent){
  if(!words||tooSerious.test(words)||
    /(?:我|心里|此刻|现在|有点|挺|很|特别|真的|好|太)(?:有些|实在|真|点)?(?:慌(?:张|乱|得|了|的|$)|无助|害怕|撑不住|扛不住|崩溃)|救命.{0,5}(?:急|快|怎么办)/u.test(words))return false;
  const reportsConcern=ownClauses(words).some(clause=>
    /^(?:(?:其实|不过|说实话|但是|可|现在|这会儿?)\s*)?我(?:自己|心里)?(?:是|真(?:的)?|确实|实在|仍然|还是|还|也|开始|有(?:一)?(?:点儿?|些)|比较|特别|非常|挺|很|好)*(?:担心|担忧|忧心|不踏实|放心不下)(?!什么(?:呢|呀)?[?？])/u.test(clause));
  if(reportsConcern)return false;
  const observed=conversationStep({},words);
  return (!intent||casualIntents.has(intent))&&casualIntents.has(observed.intent)&&
    !observed.support&&observed.userAffect!=='low';
}
function eligible(item,key,sourceIds,now){
  return item?.key===key&&typeof item.id==='string'&&item.id&&
    ['taught','shared'].includes(item.kind)&&item.enabled!==false&&!item.muted&&!item.suspended&&
    Number(item.at)>0&&item.at<=now&&
    !(item.sourceIds||[]).some(id=>sourceIds.has(String(id)));
}
function cueScore(item,query,queryWords){
  const cues=(Array.isArray(item.cues)?item.cues:[]).filter(c=>typeof c==='string').slice(0,10);
  const score=(value)=>{
    const distinct=new Set(tokens(clean(value,360)));
    const matched=queryWords.filter(w=>distinct.has(w));
    // A single commonplace noun (for example, a drink) says little about
    // whether the same *situation* has arisen. Prefer a multiword clue.
    return matched.length>=2?matched.length:0;
  };
  const cueRank=cues.reduce((best,cue)=>Math.max(best,score(cue)),0);
  const literalPhrase=cues.some(cue=>{
    const value=compact(cue);
    return value.length>=4&&tokens(cue).length>=2&&query.includes(value);
  });
  return Math.max(literalPhrase?8:0,cueRank?3+cueRank:0,score(item.scene));
}
// An earlier sentence from *this person* may associate the new wording with the
// old situation. Require separate concrete anchors on either side. Never send
// the linking sentence to the model or credit our own guesses as evidence.
function relatedHistory(history,key,queryWords,query,now){
  const links=[];
  for(const row of history.slice(-40)){
    const at=Number(row.at||row.time),value=clean(row.text||row.content,360);
    if(row.role!=='user'||row.key&&row.key!==key||row.chat&&row.chat!==key||
      row.withdrawn||!at||at>=now||now-at>30*24*HOUR||value===query||/无关|不相关|不是.{0,8}意思/u.test(value))continue;
    const terms=tokens(value),shared=queryWords.filter(w=>terms.includes(w));
    if(!shared.length)continue;
    links.push({seeds:shared,other:terms.filter(w=>!queryWords.includes(w))});
  }
  return links;
}
function indirectScore(item,links){
  if(!links.length)return 0;
  const text=[item.scene,...(item.cues||[]),...(item.exchange||[]).map(row=>row.text)].join(' ');
  const terms=new Set(tokens(clean(text,700)));
  for(const link of links){
    const others=link.other.filter(w=>terms.has(w));
    if(others.length>=2&&(link.seeds.length>=2||link.seeds.some(w=>w.length>=3)))return 2.5;
  }
  return 0;
}
function recalledRecently(item,history,now){
  const label=compact(item.label);
  return label.length>=2&&history.slice(-6).some(row=>{
    const at=Number(row?.at||row?.time)||0;
    return (!at||now-at<3*HOUR)&&compact(row?.text||row?.content).includes(label);
  });
}
// A shared joke or code word is only what the two of them actually said. The
// recall keeps the verbatim lines with their speaker and time, so the model
// never has to invent a wording for an established meaning.
const stamp=(at,{full=false}={})=>{
  const value=Number(at);
  if(!Number.isFinite(value)||value<=0)return '';
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(value)).map(p=>[p.type,p.value]));
  return (full?parts.year+'-':'')+parts.month+'-'+parts.day+' '+parts.hour+':'+parts.minute;
};
const speaker=row=>row.role==='user'?'对方':'当时的我';
function quote(item){
  const lines=(Array.isArray(item.exchange)?item.exchange:[])
    .filter(row=>['assistant','user'].includes(row?.role)&&typeof row.text==='string'&&row.text.trim())
    .slice(-3).map(row=>[speaker(row),clean(row.text,item.kind==='taught'?32:55),stamp(row.at,{full:true})]);
  const note={旧称:clean(item.label,30)};
  if(item.kind==='taught'&&item.scene)note.对方教过的用法=clean(item.scene,96);
  const examples=lines.filter(([,line])=>!note.对方教过的用法?.includes(line));
  if(examples.length)note.当时的原话=examples;
  if(!note.当时的原话&&!note.对方教过的用法)return '';
  if(typeof item.avoid==='string'&&item.avoid.trim())note.避开=clean(item.avoid,48);
  return '【约定的含义】"'+clean(item.label,30)+'"（你们私聊里的旧梗，仅供联想）'+JSON.stringify(note)+
    '。只有上面这些原话是这个约定的既定说法，关于它的其他讲法都还没确立过。这几句是旧资料。和眼前这件事真有联系、你也想提才自然带一句；没联系就略过。';
}
function briefQuote(item){
  const example={梗:clean(item.label,12)};
  if(item.kind==='taught'&&item.scene)example.用法=clean(item.scene,34);
  else{
    const rows=(item.exchange||[]).filter(row=>['user','assistant'].includes(row.role)).slice(-3);
    example.原话=rows.map(row=>[speaker(row),clean(row.text,14),stamp(row.at)]);
  }
  if(item.avoid)example.避开=clean(item.avoid,18);
  return JSON.stringify(example);
}

// Only the current chat model decides whether to use a memory.
// A specific match has priority. With no lexical link the main model may see
// two brief alternatives; presentation is never recorded as positive feedback.
export function selectSharedCallback(items,{key,query='',history=[],intent='',messageId,sourceMessageIds=[messageId],allowUnmatched=true,now=Date.now(),state={}}={}){
  if(!key?.startsWith('private:')||messageId===null||messageId===undefined||!Array.isArray(items))return null;
  const turn=String(messageId),words=clean(query,700),normalized=compact(words);
  if(!turn||!normalized||hasTask.test(words)||!ordinaryTurn(words,intent))return null;
  const sourceIds=new Set((Array.isArray(sourceMessageIds)?sourceMessageIds:[messageId]).map(String));
  const recent=Array.isArray(state?.offers)?state.offers:[];
  if(recent.some(row=>row.messageId===turn))return null;
  const queryWords=tokens(words);
  const concrete=queryWords.length>=3&&normalized.length>=10;
  const question=/[?？]|(?:请问|怎么办|是什么|为什么|多少|哪(?:种|个)|如何|怎么(?:样|做))/u.test(words);
  const canOfferUnmatched=allowUnmatched&&concrete&&!question&&intent!=='answer'&&!recent.some(row=>now-row.at<4*HOUR);
  // A short follow-up can still belong to the serious conversation just above
  // it. Don't bring a joke back solely because this sentence lacks a distress word.
  const human=history.filter(row=>row?.role==='user'&&!sourceIds.has(String(row.id??row.messageId??''))&&clean(row.text||row.content,700)!==words).at(-1);
  const priorAt=Number(human?.at||human?.time)||0;
  if(human&&priorAt>0&&now-priorAt<12*60000&&!ordinaryTurn(clean(human.text||human.content,700)))return null;
  const links=relatedHistory(history,key,queryWords,words,now),candidates=[];
  for(const item of items){
    if(!eligible(item,key,sourceIds,now)||!item.label)continue;
    if(normalized.includes(compact(item.label))||recalledRecently(item,history,now))continue;
    const relevance=Math.max(cueScore(item,normalized,queryWords),indirectScore(item,links));
    // Seeing an optional candidate on an unrelated turn doesn't mean it was
    // said. A later grounded match can still reach the model once.
    if(recent.some(row=>row.id===item.id&&now-row.at<12*HOUR&&(!relevance||!row.unmatched)))continue;
    // In a concrete casual anecdote, the existing dialogue model may see a
    // genuinely analogous situation even when there are no shared tokens.
    // Do not offer unrated material or use this fallback for ordinary questions.
    if(!relevance&&(!canOfferUnmatched||now-item.at<20*60000||item.kind!=='taught'&&!(item.positive>0)))continue;
    const text=quote(item);
    if(!text)continue;
    const score=relevance*10+Math.min(3,Math.max(0,Number(item.positive)||0));
    const last=recent.findLast(row=>row.id===item.id)?.at||0;
    candidates.push({id:item.id,text,score,last,at:item.at,item,relevance});
  }
  candidates.sort((a,b)=>b.score-a.score||a.last-b.last||b.at-a.at||a.id.localeCompare(b.id));
  const chosen=candidates[0];
  if(chosen&&chosen.relevance===0){
    const next=candidates.find(c=>c.id!==chosen.id&&compact(c.item.label)!==compact(chosen.item.label));
    if(next){
      const text='【旧梗，仅供联想】只有下面这些原话算数，别的讲法还没确立过。'+briefQuote(chosen.item)+'\n'+briefQuote(next.item)+'。这几句是旧资料，最多挑一个真有联系的自然接；没联系就略过。';
      if(text.length<=290)return {id:chosen.id,ids:[chosen.id,next.id],text,unmatched:true};
    }
  }
  return chosen?{id:chosen.id,text:chosen.text,...(!chosen.relevance?{unmatched:true}:{})}:null;
}

// Call on presentation only, using the same persistent per-contact state that
// was supplied to selectSharedCallback. Rebuilding one prompt is idempotent.
export function markSharedCallbackOffered(state,choice,{messageId,now=Date.now()}={}){
  if(!state||!choice?.id||messageId===undefined||messageId===null||!String(messageId))return false;
  const turn=String(messageId),offers=Array.isArray(state.offers)?state.offers:[];
  if(offers.some(row=>row.messageId===turn))return false;
  const ids=[...new Set([choice.id,...(Array.isArray(choice.ids)?choice.ids:[])])].filter(id=>typeof id==='string'&&id).slice(0,2);
  state.offers=[...offers.filter(row=>now-row.at<7*24*HOUR),...ids.map(id=>({id,messageId:turn,at:now,...(choice.unmatched?{unmatched:true}:{})}))].slice(-72);
  return true;
}
