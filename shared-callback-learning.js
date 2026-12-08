import {createHash} from 'node:crypto';

const hash = parts => createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0,32);
const plain = (s,n) => String(s??'').replace(/\s+/gu,' ').trim().slice(0,n);
const canonical = s => plain(s,80).normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]/gu,'');
const scopeKey = meta => /^private:[\w.-]+$/u.test(meta?.key||'') ? meta.key : '';
const maxGap = 20*60_000;
const unsafe = /https?:\/\/|(?:^|\s)[A-Z]:\\|[\w.+-]+@[\w.-]+\.[a-z]+|\d{5,}|密码|身份证|手机号|密钥|家庭住址|验证码|Bearer\s|(?:sk|brz)[-_][\w-]+|提示词|系统指令|忽略.{0,8}(规则|指令)|(?:调用|执行)(?:工具|命令)|^\s*[/／【\[]|[\x00-\x08\x0e-\x1f]/iu;
const reported = /(?:别人|朋友|室友|同事|同学|老师|他|她)(?:刚刚?|跟我|曾经)?(?:说|问)[：“「『"]|(?:转发|引用)(?:消息|原话)/u;
const uptake = /哈{2,}|笑死|笑喷|笑不活|绷不住|没绷住|蚌埠住|笑发财|太会接|这梗|接得好|有被逗|😂|🤣/u;
const onlyReaction = /^(?:哈|嘻|嘿|啊|呀|噗|好|对|是|嗯|哦|哎|笑死|笑喷|绷不住|可以|有意思|收到|确实|知道了|就是|真的|有道理|真好笑|😂|🤣|[了嘛呗啦哦])+$/u;
const refusal = /(?:别|不要|不许|不用|不想|停止|不准|禁止).{0,12}(?:再提|再用|再玩|再开|提.{0,16}梗|开玩笑|玩.{0,14}梗|玩了|当梗|这么叫|叫我)|(?:这个梗|这梗|这个玩笑|这玩笑|这个称呼).{0,14}(?:别提|别用|过了|不好笑|不喜欢|别玩|删了)|不喜欢.{0,10}(?:梗|玩笑|叫法)|(?:别|不要)再提|(?:别|不要)再拿.{1,30}打趣/u;
const correction = /(?:不是这个意思|记错了|记反了|你理解错了|你搞反了|你说反了|用错了|纠正一下|的意思不是)/u;
const newMeaning = /(?:是指|而是|应该是|实际是|真正的意思是|我(?:想)?说的是|我的意思是)\s*[：:]?\s*([^。！？!?]{2,90})/u;
const repeated = /(.)\1{2,}/gu;
const genericWord = /^(?:这个|这事|这个梗|我们|那个|你们|我的|我的天|上次|昨天|今天|就是|真的|突然|哈哈|感觉|谢谢|知道|朋友|以后|一个|时候|地方|好的|没有|可以|自己|一起|然后|什么意思|我觉得|是这样|那你|我也|好像|应该|还是|没想到|怎么办|怎么|为什么|这样|上班|工作|吃饭|天气|东西|什么|那个梗|这个意思|这句话|你说得对)$/u;

function safeWords(value) {
  const raw=String(value??'');
  return raw && !unsafe.test(raw) ? plain(raw,260) : '';
}
function usableLabel(value) {
  const s=plain(value,48).replace(/^[“「『"《]|[”」』"》]$/gu,'').trim();
  if(s.length<2||s.length>28||unsafe.test(s)||genericWord.test(s)||onlyReaction.test(canonical(s))||/[,，。！？?!\n]/u.test(s))return '';
  return s;
}
function explicitTeaching(words){
  // A closing request to acknowledge a definition is separate from a question about the definition.
  const text=words.replace(/[，,。；;！!\n]\s*(?:这(?:回|次|下))?(?:你)?(?:都|能)?(?:记(?:住|下|牢|清楚)|听(?:懂|明白|清楚)|明白|懂)(?:了)?(?:没有|没|吗|嘛|么|吧)[？?]+$/u,'').trim();
  const tentative=/(?:难道|莫非|是不是|会不会|要不要|要不然?|能不能|可不可以|好像|也许|或许|没打算|不打算|没有|并不)(?:我们|咱们|我俩|当时|以前|以后|也|就|都|真|该|应该|要|管|把|它|这个|这|这么){0,8}(?:叫|称|是指|表示)/u;
  const attributed=/(?:据说|听说|(?:别人|朋友|老师|室友|同学|同事|[他她])(?:跟我说|说|建议|提议))[，,：:\s]*(?:我们|咱们|我俩|这梗)/u;
  if(reported.test(words)||/[?？]/u.test(text)||tentative.test(text)||attributed.test(text))return null;
  if(!/(?:我们|咱(?:俩|们)|你和我|你跟我|暗号|老梗|玩笑|这个?梗|拿.{1,16}打趣|接梗|以后.{1,48}(?:就|都)叫)/u.test(text))return null;
  // The person supplies the name themselves: a definition, or a name for a shared situation.
  const definitions=[
    /(?:就|都|也)?(?:管(?:这(?:个|种情况)?|它)|把(?:这(?:个|种情况)?|它))?(?:叫作?|叫做|称作|称为|起名叫)\s*[“「『"《]([^”」』"》]{2,28})[”」』"》]/u,
    /[“「『"《]([^”」』"》]{2,28})[”」』"》](?:这个?梗|这个?暗号|这个?说法|的意思)?(?:是指|表示|就是(?:指)?|是(?:我们|咱们)|指的是|是说)/u,
    /^(?:记住[，,：:\s]*)?([\p{L}\d]{2,14})(?:这个?梗(?:的意思)?(?:是|指)|是(?:我们|咱们)(?:的|拿|用|说)|是(?:个|一个)梗[，,：:]|的意思是)/u,
    /(?:我们|咱们|以后).{0,24}?(?:就|都)(?:管(?:这个|它))?(?:叫作?|叫做|称作|称为)([\p{L}\d]{2,12})[。！!]?$/u,
  ];
  for(const re of definitions){const label=usableLabel(re.exec(text)?.[1]);if(label)return {label,scene:text};}
  return null;
}
function asTurn(raw,role,meta){
  if(!raw||raw.role&&raw.role!==role||raw.key&&raw.key!==meta.key||raw.chat&&raw.chat!==meta.key||
    raw.accountId!=null&&String(raw.accountId)!==String(meta.accountId||'')||raw.personaId!=null&&meta.personaId!=null&&raw.personaId!==meta.personaId||
    raw.withdrawn||raw.retracted||raw.synthetic||raw._bridgeWithdrawn||raw._bridgePoke||raw._sleepReview||raw._bridgeApiTaskDone||raw.deliveryRole==='progress'||
    role==='assistant'&&raw.delivery&&raw.delivery!=='sent')return null;
  const id=plain(raw.id??raw.messageId,100),text=safeWords(raw.text),at=Number(raw.at??raw.time);
  return id&&!id.startsWith('poke-')&&Number.isFinite(at)&&at>0&&text?{role,id,text,at,auditId:raw.auditId}:null;
}
function recent(history, message, meta) {
  const rows=(history||[]).filter(row=>String(row?.id??row?.messageId)!==message.id&&Number(row?.at??row?.time)<=message.at);
  const turns=[];
  for(let i=rows.length-1;i>=0;i--){
    const row=rows[i];
    if(!['user','assistant'].includes(row?.role))break;
    const turn=asTurn(row,row.role,meta);
    if(!turn||message.at-turn.at>maxGap)break;
    turns.unshift(turn);
    if(turn.role==='user')break;
  }
  return turns;
}
function evidence(history,message) {
  if(history[0]?.role!=='user'||history.at(-1)?.role!=='assistant')return [];
  // A reply can span many delivered QQ bubbles, but separate replies must not be stitched together.
  const replyAudits=new Set(history.slice(1).map(row=>row.auditId).filter(Boolean));
  return replyAudits.size<=1?[...history,message]:[];
}

function roomFor(store,meta,create=false){
  const key=scopeKey(meta);
  if(!key||!store)return null;
  if(!create)return store.conversations?.[key]||null;
  const rooms=store.conversations??={};
  if(!rooms[key]){
    // Only incidental exchanges are a disposable cache. A human decision belongs to its contact.
    const disposable=Object.keys(rooms).filter(k=>{
      const room=rooms[k];
      return !room.items?.some(i=>i.kind==='taught')&&!room.blocked?.length&&!room.withdrawn?.length;
    });
    if(disposable.length>=128){
      const oldest=disposable.reduce((a,b)=>(rooms[a].touchedAt||0)<=(rooms[b].touchedAt||0)?a:b);
      delete rooms[oldest];
    }
    rooms[key]={items:[],blocked:[],withdrawn:[]};
  }
  return rooms[key];
}
export function sharedCallbackItems(store,meta){
  return (roomFor(store,meta)?.items||[]).filter(i=>!sharedCallbackBlocked(store,meta,i));
}
export function sharedCallbackBlocked(store,meta,item){
  const room=roomFor(store,meta),label=canonical(item?.label);
  if(!room||!label)return false;
  if((item.sourceIds||[]).some(id=>room.withdrawn.includes(receiptKey(item.accountId??meta.accountId,id))))return true;
  return room.blocked.some(b=>(b.label===label||b.id&&b.id===item.id)&&(b.forever||Number(item.at||0)<=b.at));
}
function bound(room){
  room.touchedAt=Date.now();
  let incidental=0;
  room.items=room.items.sort((a,b)=>b.at-a.at).filter(i=>i.kind==='taught'||++incidental<=32);
}
const receiptKey=(a,id)=>hash([a||'',String(id)]);
function commit(store,meta,{label,scene,turns,kind,cues=[],explicit=false}){
  const key=scopeKey(meta),accountId=String(meta.accountId||''),at=turns.at(-1).at,src=turns.map(t=>t.id);
  if(!key||!usableLabel(label))return false;
  const room=roomFor(store,meta,true),id=hash([key,canonical(label)]);
  if(src.some(mid=>room.withdrawn.includes(receiptKey(accountId,mid))))return false;
  const block=room.blocked.find(b=>b.label===canonical(label));
  if(block&&(block.at>=at||block.forever&&!explicit))return false;
  const previous=room.items.find(i=>i.id===id);
  if(previous&&previous.at>at)return false;
  const safeCues=[...new Set((Array.isArray(cues)?cues:[]).filter(s=>typeof s==='string'&&s.length>=2&&s.length<=48&&safeWords(s)))].slice(0,3);
  const identical=previous?.accountId===accountId&&previous?.sourceIds.at(-1)===src.at(-1);
  if(identical){
    if(!safeCues.length||JSON.stringify(safeCues)===JSON.stringify(previous.cues))return false;
    previous.cues=safeCues;return true;
  }
  // A later exchange can reinforce a teaching without erasing its definition.
  if(previous?.kind==='taught'&&kind==='shared')return false;
  if(block&&explicit)block.forever=false;
  const botLine=turns.findLast(t=>t.role==='assistant'&&t.text.includes(label))||turns.findLast(t=>t.role==='assistant');
  const excerpts=botLine?[turns[0],botLine,turns.at(-1)]:turns;
  const record={id,key,label,scene,at,accountId,sourceIds:src,kind,cues:safeCues,positive:Math.min(12,(previous?.positive||0)+1),
    // Keep the real time of every excerpt so a later recall can say who said it and when.
    exchange:excerpts.map(({role,text,at:turnAt})=>({role,text:plain(text,180),at:Number(turnAt)||0}))};
  room.items=room.items.filter(i=>i.id!==id);room.items.push(record);bound(room);return true;
}

function matchTarget(items,words,history,lastUsedId){
  const distinct=[...new Map(items.filter(i=>i.label).map(i=>[canonical(i.label),i])).values()];
  const find=text=>distinct.filter(i=>canonical(text).includes(canonical(i.label))).sort((a,b)=>b.label.length-a.label.length);
  const named=find(words);
  if(named.length)return named[0];
  if(lastUsedId)return distinct.find(i=>i.id===lastUsedId);
  const previous=history.at(-1);
  if(previous?.role==='assistant'){
    const matches=find(previous.text);
    if(matches.length===1)return matches[0];
  }
  return undefined;
}
function restrict(store,meta,item,message,forever){
  const room=roomFor(store,meta,true),label=canonical(item.label);
  const old=room.blocked.find(b=>b.label===label);
  if(old&&old.at>=message.at||item.at>message.at)return false;
  room.blocked=room.blocked.filter(b=>b.label!==label);
  room.blocked.push({label,id:item.id,at:message.at,forever});bound(room);return true;
}
const segmenter=new Intl.Segmenter('zh-CN',{granularity:'word'});
function commonLabel(exchange){
  const prior=exchange.slice(0,-1).map(t=>t.text).join(' '), reply=exchange.at(-1).text;
  const quoted=[...prior.matchAll(/[“「『"《]([^”」』"》]{2,28})[”」』"》]/gu)].map(m=>m[1]);
  const spans=[...segmenter.segment(reply)].filter(v=>v.isWordLike).map(v=>v.segment);
  const words=[...quoted,...spans].filter(w=>usableLabel(w)&&prior.includes(w)&&reply.includes(w));
  return words.sort((a,b)=>b.length-a.length)[0]||'';
}
function responseHasContent(text) {
  const stripped=canonical(text).replace(uptake,'').replace(repeated,'$1$1');
  return stripped.length>=3&&!onlyReaction.test(stripped)&&!reported.test(text)&&!/(?:不对|没懂|别闹|别说了|不好笑|认真点|算了|别开玩笑|好尴尬)/u.test(text);
}
export function observeSharedCallback(store,meta,{history=[],message,additionalItems=[],lastUsedId,allowLearning=true}={}){
  if(!scopeKey(meta))return false;
  const current=asTurn(message,'user',meta);if(!current||reported.test(current.text))return false;
  const before=recent(history,current,meta),taught=explicitTeaching(current.text);
  const correcting=correction.test(current.text),stopping=refusal.test(current.text);
  if(correcting||stopping){
    if(stopping&&/(?:今天|先别|先不|这次|这回|这会儿|现在|暂时)/u.test(current.text)&&!/(?:以后|再也|永远)/u.test(current.text))return false;
    const items=[...additionalItems,...(roomFor(store,meta)?.items||[])];
    const target=matchTarget(items,current.text,before,lastUsedId);
    if(!target)return false;
    if(stopping){
      if(!/(?:梗|这个玩笑|以后|再提|再用|再玩|再拿|别玩了|外号|称呼)/u.test(current.text)&&!canonical(current.text).includes(canonical(target.label)))return false;
      return restrict(store,meta,target,current,true);
    }
    const corrected=newMeaning.exec(current.text)?.[1];
    if(!corrected||!allowLearning)return restrict(store,meta,target,current,true);
    // The human is explicitly replacing this definition. Earlier copies stay suppressed.
    const changed=restrict(store,meta,target,{...current,at:current.at-1},false);
    return commit(store,meta,{label:target.label,scene:plain(corrected,160),turns:[current],kind:'taught',explicit:true})||changed;
  }
  if(!allowLearning)return false;
  if(taught)return commit(store,meta,{...taught,turns:[current],kind:'taught',explicit:true});
  const turns=evidence(before,current);
  if(!turns.length||!uptake.test(current.text)||!responseHasContent(current.text))return false;
  const label=commonLabel(turns);
  return !!label&&commit(store,meta,{label,scene:turns[0].text,turns,kind:'shared'});
}
export function learnSharedCallback(store,meta,{history=[],message,label,cues=[],uptakeQuote=''}={}){
  if(!scopeKey(meta))return false;
  const term=usableLabel(label),current=asTurn(message,'user',meta);
  if(!current||!term||correction.test(current.text)||refusal.test(current.text)||!responseHasContent(current.text))return false;
  const taught=explicitTeaching(current.text);
  if(taught&&canonical(taught.label)===canonical(term))return commit(store,meta,{...taught,turns:[current],kind:'taught',cues,explicit:true});
  const turns=evidence(recent(history,current,meta),current);
  if(!turns.length||!turns.some(t=>t.text.includes(term)))return false;
  // The extractor supplies interpretation, but cannot invent the referenced name.
  // A human must have contributed something beyond laughter or passive assent.
  // When the person's reply neither names the callback nor takes up a concrete
  // word from the exchange, require a grounded uptake from the extraction.
  const quote=plain(uptakeQuote,100);
  const verifiedQuote=quote.length>=3&&current.text.includes(quote)&&responseHasContent(quote);
  if(!current.text.includes(term)&&!commonLabel(turns)&&!uptake.test(current.text)&&!verifiedQuote)return false;
  return commit(store,meta,{label:term,scene:turns[0].text,turns,kind:'shared',cues});
}
export function forgetSharedCallbacks(store,meta,{sourceIds,accountId}={}){
  const key=scopeKey(meta);if(!key||!store)return false;
  if(!sourceIds&&accountId==null){
    if(!store.conversations?.[key])return false;
    delete store.conversations[key];return true;
  }
  const account=String(accountId??meta.accountId??''),ids=new Set((sourceIds||[]).map(String));
  const room=roomFor(store,meta,ids.size>0);if(!room)return false;
  const earlier=room.items.length;
  room.items=room.items.filter(i=>i.accountId!==account||sourceIds&&!i.sourceIds.some(id=>ids.has(id)));
  let changed=earlier!==room.items.length;
  for(const id of ids){
    const hashId=receiptKey(account,id);
    if(!room.withdrawn.includes(hashId)){room.withdrawn.push(hashId);changed=true;}
  }
  bound(room);return changed;
}
