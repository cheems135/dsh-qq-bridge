import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {EventEmitter} from 'node:events';
import {replyLookupTerms,shouldLookupReply,planMediaVerification,replyRepetition} from '../tone-routing.js';
import {stickerAuthorshipReply} from '../chat-bubbles.js';
import {cleanOutgoingText,removeDuplicatePassages} from '../qq-reliability.js';
import {recipientIdentity} from '../contact-policy.js';
import {naturalLinkReply} from '../link-sharing.js';
import {normalizeDirectiveTrigger,directiveOccurrence,relevantDirectiveHint,offerDirective,dispatchDirective} from '../long-directives.js';

const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
function section(begin,end){
  const a=source.indexOf(begin),b=source.indexOf(end,a+begin.length);
  assert(a>=0&&b>a,begin);return source.slice(a,b);
}
function compile(body,deps){
  return Function(...Object.keys(deps),body)(...Object.values(deps));
}
function recipientFixture(){
  const settings={owners:['24001'],userNotes:{24001:'号主备注',24002:'联系人备注'}};
  const captureReplyRecipient=compile(section('  function captureReplyRecipient(', '  async function refineStickerReply(')+';return captureReplyRecipient;',{
    settings,recipientIdentity,personaContextIdentity:()=> 'fixture-version',featureState:{},stopped:false,accountPaused:false
  });
  return {settings,captureReplyRecipient};
}

test('ordinary uncertainty and an explicit request to guess stay in chat, search uses only the actual query',async()=>{
  const user='别查，猜猜我为什么买了两张电影票。', draft='我不知道诶，是要请我？',calls=[],messages=[];
  assert.equal(shouldLookupReply(draft,user),false);
  assert.equal(shouldLookupReply(draft,'猜猜我为什么买了两张电影票'),false);
  assert.deepEqual(replyLookupTerms('[查:电影票]',user),[]);
  assert.deepEqual(replyLookupTerms('我不确定。','我约了个人，帮我搜一下杭州天气。'),['杭州天气']);
  assert.deepEqual(replyLookupTerms('我不确定。','我约了个人，猜猜明天杭州天气。'),[]);
  assert.deepEqual(replyLookupTerms('“[查:电影票]” 是标签写法。','说说标签'),[]);
  assert.deepEqual(replyLookupTerms('[查:电影票][查:电影票]','我没说“别查”，帮忙搜一下'),['电影票']);
  assert.equal(planMediaVerification({text:'先别搜，猜这个视频讲了什么',cards:[{kind:'video',title:'无名片段'}]}).plan,null);
  const run=compile(section('  async function replyAfterLookup(', '  /* ---------------- 自主行为')+';return replyAfterLookup;',{
    ...recipientFixture(),replyLookupTerms,sendText:(_,v)=>messages.push(v),collectSearchMaterial:async q=>{calls.push(q);return '';},log(){}
  });
  await run({lastText:user},'[查:电影票]');assert.deepEqual(calls,[]);assert.deepEqual(messages,[]);
  await run({lastText:'我明天要去医院。顺便查杭州天气'},'[查:杭州天气]');assert.deepEqual(calls,['杭州天气']);
});
test('enabling repeated catchphrases preserves the text and incurs no repair call',async()=>{
  const draft='海里的小鱼归海管，你碗里的最后一颗鱼丸归我管。',previous=[draft];
  for(const allowRepetition of [true,false]){
    let calls=0;
    const run=compile(section('  async function refineDialogueReply(','  /* ---------------- outbound')+';return refineDialogueReply;',{
      sharedUrls:()=>[],companionSettings:()=>({allowRepetition}),removeDuplicatePassages,replyRepetition,recentDialogueReplies:()=>previous,
      ...recipientFixture(),featureState:{},activePersona:()=>({}),saveFeatures(){},personaPromptText:()=>'',NATURAL_TASK_RULES:'',realismHint:()=>'',expressionHint:()=>'',
      askModel:async system=>{calls++;assert.match(system,/此人不是号主/);return '最后那颗鱼丸给我留着。';},effectiveModel:()=>'',stopped:false,accountPaused:false,auditAnswerCap:()=>600,log(){}
    });
    const actual=await run({key:'private:24002'},{text:'鱼丸又只剩一颗啦'},draft,{});
    assert.equal(calls,allowRepetition?0:1);assert.equal(actual===draft,allowRepetition);
  }
});
test('lookup replies and link corrections use only the current recipient and discard a superseded reply',async()=>{
  for(const id of ['24001','24002'])for(const changeDuringReply of [false,true]){
    const {settings,captureReplyRecipient}=recipientFixture(),key='private:'+id;
    const initial=recipientIdentity(key,settings),otherNote=settings.userNotes[id==='24001'?'24002':'24001'];
    let calls=0;const sent=[];
    const model=(context)=>{
      calls++;assert.ok(context.includes(initial));assert.ok(!context.includes(otherNote));
      if(changeDuringReply)settings.owners=id==='24001'?[]:[id];
      return '这页的留白挺好看。';
    };
    const deps={settings,captureReplyRecipient,activePersona:()=>({}),personaPromptText:()=> '完整角色卡',
      effectiveModel:()=>'',operationContext:()=>[],moodDelivery:()=>({}),soulFor:()=>({})};
    const lookup=compile(section('  async function replyAfterLookup(', '  /* ---------------- 自主行为')+';return replyAfterLookup;',{
      ...deps,replyLookupTerms,collectSearchMaterial:async()=> '资料原文',NATURAL_TASK_RULES:'',expressionHint:()=>'',companionSettings:()=>({}),operationContextHint:()=>'',
      askModel:async system=>model(system),sendText:(_,v)=>sent.push(v),log(){}
    });
    await lookup({key,lastText:'帮我搜一下这本画册'},'[查:画册]');
    assert.equal(calls,1);assert.equal(sent.length,changeDuringReply?0:1);
    settings.owners=['24001'];
    const link=compile(section('  async function naturalizeLinkForChat(', '  async function askSharingText(')+';return naturalizeLinkForChat;',{
      ...deps,naturalLinkReply,askSharingText:async(_system,input)=>model(JSON.parse(input).recipient)
    });
    const url='https://example.org/book';
    const text=await link('标题：画册\n摘要：画册简介\n'+url,key,{evidence:{url,title:'画册',body:'翻开的书页'}});
    assert.equal(calls,2);assert.equal(text,changeDuringReply?'[skip]':'这页的留白挺好看。\n'+url);
  }
});
test('a sticker joke survives the authorship check and public field examples survive outgoing privacy filters',()=>{
  for(const text of ['你画的饼我都吃撑了。','你画的饼我都吃撑了。换个馅儿吧。','你制作的蛋糕还有一块归我。'])
    assert.equal(stickerAuthorshipReply(text,''),text);
  assert.equal(stickerAuthorshipReply('这是你亲手画的图。',''),'[skip]');
  assert.equal(stickerAuthorshipReply('你画的表情真可爱。',''),'[skip]');
  for(const text of ['这里填 "nodeInfoList": []，导入后选音色节点。','"nodeInfoList":[] 是空节点列表。'])assert.equal(cleanOutgoingText(text),text);
  for(const raw of ['{"nodeInfoList":[],"apiKey":"private"}','消息 "nodeInfoList":[{"fieldValue":"private"}]','"generation_job_id":"value"','先填 "nodeInfoList": [] 和 Bearer private'])
    assert.equal(cleanOutgoingText(raw),'');
});

test('daily, interval and message triggers obey time, per-scope consent, duplicate delivery and restart boundaries',async()=>{
  const at=s=>Date.parse('2026-12-02T'+s+':00+08:00'),zone='Asia/Shanghai';
  const d={id:'one',trigger:normalizeDirectiveTrigger({kind:'daily',time:'08:30'}),updatedAt:at('07:00'),requiresConfirm:true};
  assert.equal(directiveOccurrence(d,at('08:29'),zone),'');
  assert.equal(directiveOccurrence(d,at('08:30'),zone),'daily:2026-12-02');
  assert.equal(directiveOccurrence({...d,updatedAt:at('08:50')},at('09:00'),zone),'');
  const hourly={...d,trigger:normalizeDirectiveTrigger({kind:'hourly',time:'6h'})};
  assert.equal(directiveOccurrence(hourly,at('12:59'),zone),'');assert.equal(directiveOccurrence(hourly,at('13:00'),zone),'interval:1');
  assert.throws(()=>normalizeDirectiveTrigger({kind:'event'}));assert.throws(()=>normalizeDirectiveTrigger({kind:'daily',time:'25:42'}));
  const context={accountId:'a',personaId:'p',key:'private:12345'};
  let run=offerDirective(d,context,'daily:2026-12-02',at('08:30')),sent=0,disk;
  const deps={current:()=>true,save:()=>{disk=structuredClone(d);return true;},dispatch:async()=>{sent++;return true;}};
  assert.equal(await dispatchDirective(run,deps),false);
  run.status='ready';
  await Promise.all([dispatchDirective(run,deps),dispatchDirective(run,deps)]);
  assert.equal(sent,1);assert.equal(run.status,'submitted');
  run=offerDirective(disk,context,'daily:2026-12-02',at('09:00'));assert.equal(await dispatchDirective(run,deps),false);
  const event={...d,runs:{},requiresConfirm:false};
  assert.equal(offerDirective(event,context,'event:abc',at('08:30')).status,'ready');
  const uncertain=offerDirective(event,context,'event:abc',at('08:30'));
  await dispatchDirective(uncertain,{...deps,dispatch:async()=>null});assert.equal(uncertain.status,'unknown');
  assert.equal(await dispatchDirective(offerDirective(event,context,'event:abc',at('08:31')),deps),false);
});

test('real directive panel round trip deletes sidecar entries and checks approval against the current occurrence',async()=>{
 const state={directives:[]},extra=[{id:'from-file',name:'旧资料',text:'补土',scope:'*'}],ctx={accountId:'a',personaId:'p',key:'private:12345'},handlers=[];
 const deps={featureState:state,cfg:{dataDir:'fixture'},join:()=>'',readFileSync:()=>JSON.stringify(extra),settings:{activeAccountId:'a'},recordsAllowed:()=>true,activePersona:()=>({id:'p'}),
   relevantDirectiveHint,saveFeatures:()=>true,normalizeDirectiveTrigger,randomUUID:()=> 'rule',chatKeyValid:()=>true,effectiveUsers:()=>['12345'],effectiveGroups:()=>[],log(){},
   bridgeWebServer:()=>({register:value=>handlers.push(value.handler)}),ctx:{effect:fn=>fn()},jsonResponse:(res,status,data)=>res.send({status,data})};
 compile(section('  function directiveList()', '  function directiveContext(')+section("  {const web=bridgeWebServer();if(web)ctx.effect(()=>web.register({kind:'exact',path:'/im-bridge/directives'","  function effectiveServiceSources"),deps);
 const call=async body=>{const req=new EventEmitter();req.method=body?'POST':'GET';req.headers={};return new Promise(resolve=>{handlers[0](req,{send:resolve});if(body){req.emit('data',JSON.stringify(body));req.emit('end');}});};
 assert.equal((await call()).data.directives.length,1);
 assert.equal((await call({action:'delete',id:'from-file'})).status,200);assert.equal((await call()).data.directives.length,0);
 const form={action:'save',directive:{name:'给薄荷浇水',text:'检查薄荷的水',trigger:{kind:'event',time:'薄荷缺水'},requiresConfirm:true}};
 assert.equal((await call(form)).status,200);const rule=state.directives[0];
 const run=offerDirective(rule,ctx,'event:42',Date.now());
 assert.equal((await call({action:'approve',id:rule.id,...ctx,stamp:'event:41'})).status,400);
 assert.equal(run.status,'approval');assert.equal((await call({action:'approve',id:rule.id,...ctx,stamp:run.stamp,revision:run.revision})).status,200);
 assert.equal(run.status,'ready');
 const many=Array.from({length:40},(_,i)=>({name:'浇花'+i,text:'查看薄荷的叶子'+i}));
 assert.equal(relevantDirectiveHint(many,'鲸鲸，早呀'),'');assert.match(relevantDirectiveHint(many,'薄荷叶子怎么样'),/薄荷/);
 assert.ok(relevantDirectiveHint(many,'薄荷叶子怎么样').length<1500);
 assert.match(relevantDirectiveHint([{name:'用字',text:'每次回复都用繁体字'}],'早呀'),/繁体字/);
});

