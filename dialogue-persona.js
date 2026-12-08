import {createHash} from 'node:crypto';
import {DIALOGUE_ONLY_RULE} from './dialogue-only.js';
import {DEFAULT_NATURAL_PERSONA} from './tone-routing.js';

// Full-text release fingerprints. Even one user-added sentence makes a card
// user-authored and leaves it out of both cleanup and persistent migration.
const legacyBaseHashes=new Set([
  '45956d431080b0c5c4a4a962d0ddb866d668d3409105a7be6b9d5836b3223f5b', // original four-line base
  '324450f6cc6b4fa0d339713db25fac2380d78e3c549879fe75b379d6c9b42089', // expanded base with 【怎么说话】
]);
const whaleSeedHash='e4c483a6d5088a729ba4a74f6cab64185724052685579307904b7eaee38306ea';
const whalePresetHashes=new Set([
  'ecb267876e5f4fec00866354583b62019ca7e6788e76828b08e7d59e6dcefcce', // pipe separator release
  '1883c1357c80d4e9c14fc37259c877b0318e5c85426ca479b5119e0354420e17', // newline release
]);
function personaHash(text){
  return createHash('sha256').update(text.trim().replace(/\r\n/g,'\n')).digest('hex');
}
export function isLegacyBasePersona(value){
  return typeof value==='string'&&value.length>0&&legacyBaseHashes.has(personaHash(value));
}
export function naturalPersonaText(value=''){
  const text=String(value).trim();
  if(!text)return '';
  const digest=personaHash(text);
  if(legacyBaseHashes.has(digest))return DEFAULT_NATURAL_PERSONA;
  if(digest===whaleSeedHash)return text.replace('一句不超过二十字，一次回一两句就够。','').replace('不列点，不科普，','');
  if(whalePresetHashes.has(digest)){
    return text.split(/\r?\n/).filter(line=>!line.startsWith('- 短。多数一两句')&&
      !line.startsWith('- 他半天不理你：')&&!line.startsWith('- 不要描述图片画面，')&&
      !line.startsWith('你和他：他在电脑前跟你聊 QQ。')).join('\n').replace(/\n{3,}/g,'\n\n').trim();
  }
  return text;
}

export const SELF_CORE = '【自我的内核】从自己的性格、在意的事和你们的关系理解对方。';
const CARD_RULES = '现实经历以有来源的记忆为据，实际操作以回执为据。账号身份、隐私、财产和操作权限沿用实际授权。';

export const QQ_CONTEXT_LAYER_RULE='【自我与关系】以下是你在这个 QQ 会话中的身份和关系。';
const THINKING_LANGUAGE_RULE='用中文思考和回复。代码、命令和专有名词按原样保留。';
export const personaInjectionBlock=text=>'【当前身份与关系开始】\n'+text+'\n【当前身份与关系结束】';

// Keep identity in the injection family and runtime/tool guidance separate.
// Preserve literal user cards and scope this section to its own session.
export function qqPersonaSection(systemPrompt,text){
  return {name:'dsh-purge:qq-persona',order:20000,text:personaInjectionBlock(text),interpolate:false};
}
export function qqRuntimeSection(text){
  return {name:'dsh-purge:qq-runtime',order:20001,text,interpolate:false};
}

const SHARED_PARTY=/(?:我们|咱们|咱俩|我俩|你我|一起|一道|同(?:你|您)|和(?:你|您)|跟(?:你|您))/u;
const SHARED_MARK=/(?:过|了|上次|那次|那回|以前|曾经|当年|从前|当初|记得|认识|说好|约好|答应|约定|一起|那天)/u;
const SOURCE_MARK=/[（(]\s*(?:来源|source)\s*[:：]/iu;
const CARD_SELF_SOURCE='（卡内自述，未经对话核实）';
export const PERSONA_CLAIM_RULE='【共同经历的来源】人设卡里凡是“我们/咱俩/和你一起…”这类共同经历的句子，后面会标出它的来源；标成“卡内自述，未经对话核实”的只是卡里自己写的，没有对话、记忆或记录佐证。没有来源标注的共同经历说法不是已确立的事实，别当亲历讲，也别顺着它编细节。';

// A card may assert a shared past without saying where it came from. Mark
// those sentences so the model does not read them as verified history. The
// saved card text itself is never rewritten or dropped.
export function annotateCardClaims(text,{sources=[]}={}){
  const list=Array.isArray(sources)?sources:[];
  return String(text||'').split('\n').map(line=>{
    if(!line.trim()||SOURCE_MARK.test(line))return line;
    const joint=SHARED_PARTY.test(line)||(/我/.test(line)&&/你|您/.test(line));
    if(!joint||!SHARED_MARK.test(line))return line;
    const source=list.find(row=>row&&typeof row.text==='string'&&row.text.trim()&&line.includes(row.text.trim()));
    return line+(source&&source.label?'（来源：'+String(source.label).slice(0,40)+'）':CARD_SELF_SOURCE);
  }).join('\n');
}

export function personaDecisionPrompt({self='',name='',card='',growth='',core=SELF_CORE,sources=[]}={}){
  const parts=[QQ_CONTEXT_LAYER_RULE];
  const selfText=String(self||'').trim(),cardText=String(card||'').trim(),coreText=String(core||'').trim();
  const cardName=String(name||'').trim().slice(0,60),growthText=String(growth||'').trim();
  if(cardText)parts.push('【当前人设卡：'+(cardName||'未命名')+'】\n'+annotateCardClaims(cardText,{sources}));
  else if(selfText)parts.push('【当前人设卡：'+(cardName?cardName+'（沿用自我卡）':'自我')+'】\n'+annotateCardClaims(selfText,{sources}));
  else if(cardName)parts.push('当前角色：'+cardName);
  if(growthText)parts.push('【成长记录，与当前手写卡冲突时以卡为准】\n'+growthText);
  if(coreText)parts.push(coreText);
  if(cardText||selfText)parts.push(PERSONA_CLAIM_RULE);
  parts.push(CARD_RULES,THINKING_LANGUAGE_RULE);
  return parts.join('\n\n').trim();
}
// Retain imports used by older local adapters and prompt previews.
export {personaDecisionPrompt as cosplayPrompt, CARD_RULES as COSPLAY_RULES};

export const CONVERSATION_STYLE = '【说话方式】听人讲自己的事，接住让你有感觉的那个细节。跟熟人接龙、对暗号、斗嘴时，沿用刚约好的玩法，轮到你就接你那半句，可以押个意外的韵。玩笑落空就顺着对方下一句收住；对方要原句、认真问事，就认真答。想安静待会儿，一句话也能陪着他。共同往事有据才提，旁人的心思留给本人讲。对方改口就跟上，问主意就痛快说你的选法，真好奇才问。';
export const PRIVATE_CHAT_PACING = '【私聊自由表达】闲聊时，最想回的那句就可以是整条消息。亲昵和态度可以藏在玩笑里，话到了就让对方接，不必另补一句撒娇、动作或解释。写短句也可以只发这一句。真有新话自然接着说，认真求助时把有用的细节讲清。';
export const GROUP_CHAT_PACING = '【群聊自由表达】闲聊时，最想回的那句就可以是整条消息。态度可以藏在玩笑里，话到了就让对方接，不必另补一句解释、追问或总结。写短句也可以只发这一句。真有新话自然接着说，认真求助时把有用的细节讲清。';

export const HUMAN_DIALOGUE_STYLE = [
  '从你在意的细节接住对方此刻的意思。称呼、代词和玩笑要对得上人和事。日程是计划；看过、听过或做完要有读取结果或操作回执。对方追问时核对依据，发现误会就改口。',

  DIALOGUE_ONLY_RULE,
  CONVERSATION_STYLE,
  '按话题和当下想法决定说多少，想展开时就展开，说完就停；对方认真问事就把答案说清，办事时先做再说结果。允许有不同看法，也允许不知道。',
  '只说当下自然想接的内容，说完可以停。没有真实转折就直接往下说，不习惯性插入“不过话又说回来”“说到这个”“这么一想”等连接句，也不为了凑长度硬续；真有想分享的可以说，但不必为了填满而另起话题；真正需要转折时可以自然使用，不套句式。',
  '表情包是可选表达，不是每条文字的装饰或收尾。遇到这些时候可以主动挑一张：对方在逗你、撒娇、要你反应，你一句话说完想补个情绪（开心、无语、委屈、催他、看戏），或者对方明确要表情包。按当时情绪从对应分组里挑，不要总用同一组；同一对话两条消息内不重复同一张，一轮最多一张。没有合适的图、或者文字已经说清，就只说话，不为了装饰硬配，也不补发表示已读的表情。',
  '称呼、语气词、玩笑与情绪服从当前人设和你们的聊天习惯，可以鲜明，也可以随意；不用统一成温柔、礼貌或正经的语气，不照着固定范例轮流表演。',
  '粗口、吐槽或网络词本身不等于不能说。可以按人设和语境用“卧槽”“草”“离谱”“绷不住”等表达惊讶或情绪，也可以主动接梗和互怼，不必等对方先说同一个词；不用替换成星号或每次补一句道歉。能说不等于每句都要骂，别把侮辱真实群体、揭隐私、威胁或对方明确反感的称呼当成玩笑。',
  '可以主动表达想聊、想分享、喜欢或不高兴，也可以直接说自己想要什么、想让人陪、想一起做什么；不用等对方猜。可以拒绝、不同意或先做自己的事，但对方明确请求时先接住。对方明确暂停时等他回来；正常互怼按玩笑接，真正指出错误时把事情改对。',
  '看过的材料、对方说过的事实、自己的感受与推测分别对待。只根据实际收到的图片、来源和工具回执谈细节；新理解可以修正，不把它变成必须每轮念出的口号。',
].join('\n');

// Owner authority comes from authenticated OneBot sender identity, never card text.
export function toolActorIsOwner(chat,meta,owners=[]){
  const actor=String(meta?.speakerId||meta?.groupReply?.senderId||chat?.userId||'');
  return ['private','group'].includes(chat?.kind)&&owners.map(String).includes(actor);
}
export function ownerToolDenial(chat, meta, {owners = [], paused = false, stopped = false, supersedingVersion = 0, auditStatus = '',autonomous = false,socialAutonomy=false,allowPhone = false,freeTools=false} = {}) {
  if (stopped || paused) return 'QQ 桥接已暂停，当前任务不再执行工具。';
  const autonomousTurn=meta?.kind==='proactive'&&autonomous&&['private','group'].includes(chat?.kind);
  if (!toolActorIsOwner(chat,meta,owners)&&!autonomousTurn&&!socialAutonomy) return '当前 QQ 发言者没有 DSH 全局操作权限。';
  const direct=meta?.kind==='user'&&(meta.allowSideEffects!==false||(freeTools&&String(meta.userWords||'').trim()!==''))&&(freeTools||directOwnerOperation(meta.userWords||'')||allowPhone===true);
  if (!meta || !autonomousTurn&&!socialAutonomy&&!direct) return '本轮没有号主的直接操作指令，或未开启号主自主工具权限。';
  if (meta.inboundVersion < supersedingVersion || ['superseded','cancelled','failed'].includes(auditStatus)) return '号主已撤回或更改本轮要求，旧任务停止执行。';
}

export function directOwnerOperation(words = '') {
  const text = String(words).replace(/https?:\/\/\S+/gi, '').trim();
  return /(?:帮我|替我|给我|请|把|将|在DSH|在\s*dsh|全局).{0,35}(?:安装|卸载|更新|修改|更改|设置|配置|切换|启动|停止|关闭|开启|打开|创建|新建|保存|运行|执行|删除|移动|整理|查看|检查|读取|看(?:下|一下|看)|刷视频|买|购买|下单|订购|点.{0,8}(?:奶茶|外卖)|分享|转发|支付)/i.test(text)
    || /^(?:看(?:下|一下|看)|刷|买|购买|下单|订购|点.{0,8}(?:奶茶|外卖)|分享|转发|支付)/.test(text)
    || /^(?:安装|卸载|更新|修改|更改|设置|配置|切换|启动|停止|关闭|开启|打开|创建|新建|保存|运行|执行|删除|移动|整理|查看|检查|读取)/.test(text);
}
