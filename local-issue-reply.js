import {similarNotice} from './local-reply.js';

// A failed call is a fact, not a mood. Classify the real error once and keep
// what was attempted, what is confirmed and what is still unverified. The
// reply generator speaks these facts in its own voice; without a generator the
// fallback states them plainly instead of replaying a canned line.
const subjectFor=kind=>kind==='image'?'这张图':['speech','voice'].includes(kind)?'这段语音':kind==='video'?'这段视频':kind==='sing'?'这首歌':'这句回复';
const CATEGORIES=[
  {id:'paused',match:/SCHEDULE_TOOL_PAUSED|当前日程.*失败|这个时段先停下/,fact:'这个工具在这段日程里被停用了',confirmed:'这个工具在这段日程里已经失败四次',pending:'停用之后下个日程还能不能正常'},
  {id:'unrelated-search',match:/SEARCH_UNRELATED/,fact:'搜到的页面没对上你给的词',confirmed:'搜出来的内容对不上原词',pending:'这些页面到底在讲什么'},
  {id:'bad-call',match:/JSON|工具调用参数|工具格式|协议错误|参数.*(?:错误|缺少|无效)/i,fact:'我这次给工具的格式没写对',confirmed:'错在我写的格式，工具本身没毛病',pending:'换成正确格式后能不能成'},
  {id:'auth',match:/401|unauthorized|鉴权|身份验证|密钥无效/i,fact:'账号或密钥验证没通过',confirmed:'对方明确拒绝了这个账号',pending:'这次到底有没有真的生成出结果'},
  {id:'permission',match:/403|forbidden|无权限|权限不足/i,fact:'对方不让我这个号进去',confirmed:'是权限不够，不是网的事',pending:'换个账号能不能拿到结果'},
  {id:'rate-limit',match:/429|限流|rate.?limit/i,fact:'那边暂时不接这么多',confirmed:'是我一次发得太多了',pending:'要等多久才恢复'},
  {id:'offline',match:/ECONNREFUSED|未连接到本地网关|没在运行|未运行/,fact:'连不上本地服务',confirmed:'本地服务现在没有在运行',pending:'服务起来之后这次能不能成'},
  {id:'context-limit',match:/context|上下文|token.{0,15}(?:exceed|limit)|超出.{0,8}容量/i,fact:'要参考的内容太多，整理后还是没装下',confirmed:'超的是容量，不是别的错',pending:'原消息还在不在'},
  {id:'memory',match:/out of memory|显存|cuda.*memory|allocat.*memory/i,fact:'本地内存或显存吃紧',confirmed:'是资源不够，不是参数问题',pending:'等别的任务结束后能不能成'},
  {id:'timeout',match:/timeout|timed out|超时|等待太久|等待超时/i,fact:'等得太久，这次超时了',confirmed:'最后一次没等到回音',pending:'最终结果有没有出来'},
  {id:'queue',match:/繁忙|排队|队列|queue|busy/i,fact:'前面的任务还没结束',confirmed:'是前面有任务在跑',pending:'轮到它要等多久'},
  {id:'unavailable',match:/\b503\b/,fact:'那边的服务暂时用不了',confirmed:'对方服务现在是关着的',pending:'它什么时候恢复'},
  {id:'disconnected',match:/fetch failed|ECONNRESET|断开|连接中断|连接断|响应中断/i,fact:'连接中途断了',confirmed:'断的是连接，不是内容',pending:'对方那边到底收到没有'},
  {id:'prompt-conflict',match:/IMAGE_FIXED_PROMPT_CONFLICT|(?:固定提示词|触发词|提示词|视角|取景)[^。；\n]{0,24}冲突/i,fact:'我这边那几条固定词跟你要的画面对不上',confirmed:'图还没送去画，是这几条词先拦住了',pending:'把这几条词改掉、或者你换个说法之后还能不能出'},
  {id:'config',match:/没有配置|没有.*工作流|找不到.*工作流|请选择.*工作流|未暴露该工具|没.*映射|不存在.*节点|节点.*不存在|未识别|缺少.*节点/,fact:'本地配置还差一步',confirmed:'缺的是配置，不是内容',pending:'补上配置后能不能成'},
];
const UNKNOWN={id:'unknown',fact:'到底哪里出了问题我还没弄明白',confirmed:'这次确实没办成',pending:'结果有没有出来'};

// The deterministic classification of a real failure. It never carries the raw
// error, so it stays safe to show and safe to hand to a reply generator.
export function issueFacts(error,{kind='',partial=false}={}){
  const value=String(error?.message||error||'')+' '+String(error?.code||error?.cause?.code||'');
  const found=CATEGORIES.find(row=>row.match.test(value))||UNKNOWN;
  return {category:found.id,subject:subjectFor(kind),scope:partial?'后半段':'这次',fact:found.fact,confirmed:found.confirmed,pending:found.pending};
}
// The three facts stay, but a person does not label them. What was found out is
// stated flatly; only the part that is still open carries a hedge.
const STATEMENTS=[
  facts=>facts.subject+facts.scope+'没做成：'+facts.fact+'。'+facts.confirmed+'，'+facts.pending+'，这个我现在还说不准。',
  facts=>facts.subject+facts.scope+'没做成：'+facts.fact+'。'+facts.confirmed+'，至于'+facts.pending+'，得再等一等才知道。',
  facts=>facts.subject+facts.scope+'没做成：'+facts.fact+'。'+facts.confirmed+'，'+facts.pending+'，我暂时没法给你准话。',
];
export function localIssueReply(error,options={}){
  const facts=issueFacts(error,options),recent=Array.isArray(options.recent)?options.recent:[];
  // The same failure twice in one conversation must not read as one canned line.
  const text=STATEMENTS.map(build=>build(facts)).find(line=>!recent.some(old=>similarNotice(old,line)))||STATEMENTS[0](facts);
  return (options.backend==='api'?text.replaceAll('本地服务','模型服务').replaceAll('本地窗口','连接面板').replaceAll('本地连接','服务连接').replaceAll('本地配置','连接配置'):text).trim();
}
