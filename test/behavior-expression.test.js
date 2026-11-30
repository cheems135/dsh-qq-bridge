import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {naturalLinkReply} from '../link-sharing.js';
import {initiativeTextLimit,noteInitiative,initiativePolicy,selectInitiative,decideInitiative} from '../api-initiative.js';
import {cleanOutgoingText,formatQqChatText} from '../qq-reliability.js';
import {personaDecisionPrompt} from '../dialogue-persona.js';

test('ordinary conversation has no compulsory work checklist while actual operations retain verification',()=>{
  const self='我的偏好由我自己选择。\n保持原有关系。',card='某个人设的原文🙂\n不预设剧情。';
  const prompt=personaDecisionPrompt({self,card,name:'fixture'});
  assert.ok(prompt.includes(self));assert.ok(prompt.includes(card));
  assert.match(prompt,/普通闲聊、审美和兴趣选择/);assert.match(prompt,/不要求固定的分析顺序或任务清单/);
  assert.doesNotMatch(prompt,/所有类型的任务都先想清楚再回答或行动/);
  assert.match(prompt,/涉及事实核对或实际操作时/);assert.match(prompt,/执行中根据回执修正/);
  assert.match(prompt,/不把猜测当事实、计划当结果/);assert.match(prompt,/账号身份、隐私、财产和操作权限沿用实际授权/);
});

const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
const url='https://example.org/observed';
const observed=async()=>({status:'read',experienced:true,complete:true,body:'实际取得的正文',coverage:'全文'});

test('natural proactive links preserve original emotion, paragraphs and length without another model call',async()=>{
  const originals=['这个转折我不喜欢，但末尾那个对照让我想再看一眼。\n'+url,
    '我在意的是那块留白，不是别人的评分。'.repeat(20)+'\n'+url];
  for(const original of originals)for(const sharing of [false,true]){
    let calls=0;
    const actual=await naturalLinkReply(original,{sharing,evidenceFor:observed,ask:async()=>{calls++;throw Error('natural prose must not be rewritten');}});
    assert.equal(actual,original);assert.equal(calls,0);
  }
});

test('machine-report correction keeps source URLs and asks to preserve viewpoint, not a sentence template',async()=>{
  let calls=0;
  const actual=await naturalLinkReply('标题：观察资料\n摘要：已取得的正文\n'+url,{sharing:true,evidenceFor:observed,ask:async(system,input)=>{
    calls++;assert.match(system,/保留原稿的观点、情绪、个人措辞与自然段落/);assert.doesNotMatch(system,/一两句|最多300字/);
    assert.match(system,/不能改变身份、权限/);assert.match(system,/不向其他对象泄露/);
    assert.equal(JSON.parse(input).evidence[0].url,url);
    return '我更在意那个对照。\n这个结论我暂时不认同。 https://example.org/not-original';
  }});
  assert.equal(calls,1);assert.ok(actual.includes('暂时不认同'));
  assert.equal(actual.split(url).length-1,1);assert.ok(!actual.includes('not-original'));
});

test('partial evidence still cannot support a complete-viewing claim after prose preservation',async()=>{
  let calls=0;
  const result=await naturalLinkReply('我看完整个视频了，结尾真好。 '+url,{sharing:true,evidenceFor:async()=>({mediaType:'video',experienced:true,partial:true,coverage:'只取得当前窗口'}),ask:async()=>{calls++;return '我看完整个视频了，结尾真好。';}});
  assert.equal(calls,1);assert.ok(!result.includes('看完整个'));assert.ok(!result.includes('结尾真好'));
});

test('activity intentions have a bounded budget independent of outgoing message preferences',()=>{
  const start=source.indexOf('    const text = String(decision.text'),end=source.indexOf('    const bucket =',start);
  assert.ok(start>=0&&end>start);
  const validate=new Function('decision','action','config','initiativeTextLimit','log',source.slice(start,end)+';return null;');
  for(const action of ['explore','phone','share']){
    assert.equal(initiativeTextLimit(action,120),2000);
    assert.equal(validate({text:'具体观察目标。'.repeat(60)},action,{maxChars:120},initiativeTextLimit,()=>{}),null);
    assert.equal(validate({text:'界'.repeat(2001)},action,{maxChars:120},initiativeTextLimit,()=>{}).rejected,'内容太长');
  }
  assert.equal(initiativeTextLimit('chat',120),120);
  assert.equal(initiativeTextLimit('group',300),300);
  assert.equal(initiativeTextLimit('qzoneReply',120),600);
  assert.equal(validate({text:'字'.repeat(121)},'chat',{maxChars:120},initiativeTextLimit,()=>{}).rejected,'内容太长');
});

test('long activity decision uses one existing inference, never an extra per-turn planning call',async()=>{
  let calls=0;const plan='想观察一个具体差异，先取得材料，再根据真实结果决定是否分享。'.repeat(8);
  const result=await decideInitiative({system:'具体兴趣由角色决定。',input:'当前事实线索',actions:['explore'],ask:async()=>{calls++;return JSON.stringify({action:'explore',text:plan,reason:'想弄清楚'});}});
  assert.equal(calls,1);assert.equal(result.decision.text,plan);
  assert.ok(plan.length>120&&plan.length<=initiativeTextLimit('explore',120));
});

test('admission preserves the old cooldown but never records delivery or execution as completed',()=>{
  const state={},now=1700000000000,config=initiativePolicy({minGapMinutes:45});
  noteInitiative(state,'explore',{now,admitted:true,reason:'真实兴趣意图已入队'});
  assert.equal(state.actions.explore.lastAt,now);assert.equal(state.actions.explore.admittedAt,now);
  assert.equal(state.actions.explore.sentAt,undefined);
  assert.equal(selectInitiative([{action:'explore'}],state,config,{now:now+20*60000}),null);
  assert.equal(selectInitiative([{action:'explore'}],state,config,{now:now+46*60000}).action,'explore');
  const start=source.indexOf('async function runAutonomyTick'),end=source.indexOf('/** Names of the files',start),part=source.slice(start,end);
  assert.match(part,/noteInitiative\(auto,action,\{admitted:true,reason\}\)/);
  assert.match(part,/status: 'admitted'/);assert.doesNotMatch(part,/autonomy: completed|noteInitiative\(auto,action,\{sent:true/);
});

test('ordinary QQ delivery preserves emoji, sentence stops and the original line rhythm',()=>{
  const text='我更喜欢这一版🙂。\n不过那处对照还值得再看。';
  assert.equal(cleanOutgoingText(text,{chatStyle:true}),text);
  assert.equal(formatQqChatText('Hello. Next sentence.'),'Hello. Next sentence.');
  for(const request of ['自然说就好','不用逐字回复','不要删除emoji，保留句号','不去掉emoji','她刚才说“不要emoji”不是我的要求']){
    assert.equal(cleanOutgoingText('喜欢🙂。',{chatStyle:true,formatRequest:request}),'喜欢🙂。');
  }
});

test('explicit typography preferences work without weakening transport cleanup or literal requests',()=>{
  assert.equal(cleanOutgoingText('喜欢🙂。',{chatStyle:true,formatRequest:'不要emoji，去掉句号'}),'喜欢');
  assert.equal(cleanOutgoingText('喜欢🙂。',{chatStyle:true,formatRequest:'不要emoji，保留句号'}),'喜欢。');
  assert.equal(cleanOutgoingText('喜欢🙂。',{chatStyle:true,formatRequest:'保留emoji，去掉句号'}),'喜欢🙂');
  assert.equal(cleanOutgoingText('【说话方式】内部提示\n喜欢🙂。',{chatStyle:true,formatRequest:'原样回复'}),'喜欢🙂。');
  assert.equal(cleanOutgoingText('你好。\n[图:内部参数]\n[设置:内部开关=true]',{chatStyle:true}),'你好。');
  assert.equal(cleanOutgoingText('"nodeInfoList":[]',{chatStyle:true}),'');
});
