import test from 'node:test';
import assert from 'node:assert/strict';
import {memoryTokens} from '../memory-engine.js';
import {selectSharedCallback,markSharedCallbackOffered} from '../shared-callback-recall.js';

const key='private:first',now=1796200000000,hour=3600000;
const original={id:'first',key,label:'部长',kind:'shared',at:now-24*hour,positive:1,
  scene:'小乌龟抱着门不撒爪',
  exchange:[{role:'user',text:'这小乌龟整天守着门。'},{role:'assistant',text:'门卫部长，独享一扇门。'},{role:'user',text:'从今往后请这位部长查岗。'}],
  cues:['把平凡的差事说成很隆重的职位','小动物承担看守的职责'],sourceIds:['a','b','c']};
const second={...original,id:'second',label:'面包局',scene:'在厨房分配早餐',cues:['假装开店招聘'],positive:3,
  exchange:[{role:'user',text:'烤箱里闻到香气了。'},{role:'assistant',text:'面包局开始发早餐了。'},{role:'user',text:'来面包局报到！'}]};
const unrelated={...second,id:'third',positive:0,kind:'shared'};
const select=(items,query,extras={})=>selectSharedCallback(items,{key,query,now,messageId:'new1',...extras});

test('grounded short and polite questions survive earlier tasks or a different recent offer',()=>{
  const plant={...original,id:'plant',label:'绿叶董事会',cues:['盆栽开会']};
  const extras={state:{offers:[{messageId:'earlier',id:second.id,at:now-60000}]},
    history:[{role:'user',text:'帮我查一下火车时刻表。',at:now-60000}],allowUnmatched:false};
  for(const query of ['盆栽开会？','请问盆栽开会可以投票吗？']){
    assert.equal(select([plant,second],query,extras)?.id,plant.id);
  }
  assert.equal(select([plant],'帮我查一下盆栽开会的时间。',extras),null);
  assert.equal(select([plant],'鹦鹉守在玄关验我的出入证。',{allowUnmatched:false}),null);
  assert.equal(select([plant],'请问应该什么时候坐火车'),null);
  assert.equal(select([plant],'？',extras),null);
});

test('an unspoken optional memory is eligible on a later grounded match, then deduplicated',()=>{
  const plant={...original,id:'plant',label:'绿叶董事会',cues:['盆栽开会']},state={};
  const optional=select([plant],'鹦鹉守在玄关验我的出入证。',{state});
  assert.equal(optional.unmatched,true);
  markSharedCallbackOffered(state,optional,{messageId:'new1',now});
  const next={state,messageId:'new2',now:now+60000};
  assert.equal(select([plant],'盆栽开会？',{...next,history:[{role:'assistant',text:'绿叶董事会要发证了',at:now}]}),null);
  const grounded=select([plant],'盆栽开会？',next);
  assert.equal(grounded.id,plant.id);assert.ok(!grounded.unmatched);
  markSharedCallbackOffered(state,grounded,next);
  assert.equal(select([plant],'盆栽开会？',{state,messageId:'new3',now:now+120000}),null);
});

test('the recall carries the verbatim words, who said them and when, and marks them as the only established wording',()=>{
 const item={...original,exchange:[{role:'user',text:'这小乌龟整天守着门。',at:now-3600000},{role:'assistant',text:'门卫部长，独享一扇门。',at:now-3500000},{role:'user',text:'从今往后请这位部长查岗。',at:now-3400000}]};
 const result=select([item],'把平凡的差事说成很隆重的职位，感觉有点好玩。');
 assert.match(result.text,/约定的含义】"部长"/);
 assert.match(result.text,/这小乌龟整天守着门。/);
 assert.match(result.text,/当时的我/);
 assert.match(result.text,/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/);
 assert.match(result.text,/只有上面这些原话是这个约定的既定说法/);
 assert.match(result.text,/关于它的其他讲法都还没确立过/);
});
test('a private situational clue retrieved without the name beats a more popular unrelated memory',()=>{
  const result=select([second,original],'一只小动物承担看守的职责，薪水是一把草。');
  assert.equal(result.id,original.id);
  assert.match(result.text,/门卫部长/u);
  assert(!result.text.includes('小动物承担看守的职责'));
  assert(result.text.length<=320);
});

test('a concrete anecdote with no shared tokens may offer a grounded memory for the dialogue model to judge',()=>{
  const query='鹦鹉守在玄关验我的出入证。';
  const before=new Set(memoryTokens([original.label,original.scene,...original.exchange.map(row=>row.text),...original.cues].join(' ')));
  assert.deepEqual(memoryTokens(query).filter(token=>before.has(token)),[]);
  const result=select([original],query);
  assert.equal(result.id,original.id);
  assert.match(result.text,/没联系就略过/);
  assert.equal(select([unrelated],query),null);
  assert.equal(select([original],'你好呀。'),null);
  assert.equal(select([original],'你觉得我出门该买哪种雨伞？'),null);
});

test('private scope, provenance, explicit mentions, serious turns and nearby rejection precede retrieval',()=>{
  const query='把平凡的差事说成很隆重的职位，感觉有点好玩。';
  for(const extra of [{key:'group:room'}, {key:'private:other'},{messageId:'a'}, {intent:'repair'}, {messageId:''},
    {history:[{role:'user',text:'先别开玩笑，我在等医生回电话。',at:now-60000}]}]){
    assert.equal(select([original],query,extra),null);
  }
  assert.equal(select([{...original,muted:true}],query),null);
  assert.equal(select([original],'部长这个梗你还记得吗？'),null);
  assert.equal(select([original],query,{history:[{role:'assistant',text:'我们家的部长来了。',at:now-60000}]}),null);
  for(const text of ['认真问，我把平凡的差事说成很隆重的职位合适吗？','爷爷刚去世，我在收拾他的东西。','先别逗我了，我真的想哭。','帮我查询一下火车时刻表'])assert.equal(select([original],text),null);
});

test('presentation is idempotent, persists across reloads and never increases positive feedback',()=>{
  const query='把平凡的差事说成很隆重的职位，感觉有点好玩。',state={};
  const choice=select([original],query,{state});
  assert.deepEqual(state,{});
  assert(markSharedCallbackOffered(state,choice,{messageId:'new1',now}));
  assert.equal(markSharedCallbackOffered(state,choice,{messageId:'new1',now}),false);
  const restored=JSON.parse(JSON.stringify(state));
  assert.equal(select([original],query,{state:restored,messageId:'new1',now:now+24*hour}),null);
  assert.equal(select([original],query,{state:restored,messageId:'new2',now:now+hour}),null);
  assert.equal(select([second],'鹦鹉守在玄关验我的出入证。',{state:restored,messageId:'new3',now:now+hour}),null);
  assert.equal(select([original],query,{state:restored,messageId:'new4',now:now+13*hour}).id,'first');
  assert.equal(original.positive,1);
});

test('raw IDs of all incoming bubbles exclude same-turn sources even when the ledger uses an account-qualified stamp',()=>{
  const item={...original,sourceIds:['41']},query='一只小动物承担看守的职责，薪水是一把草。';
  const messageId=JSON.stringify(['account','42']);
  assert.equal(select([item],query,{messageId,sourceMessageIds:[41,'42']}),null);
  assert.equal(select([item],query,{messageId,sourceMessageIds:['42']}).id,item.id);
  assert.equal(select([item],query,{messageId:41}),null);
});

test('a first-person disclosure of worry and its next question take precedence over a well-matched joke',()=>{
  const query='这只小动物承担看守的职责吗？';
  assert.equal(select([original],query).id,original.id);
  for(const disclosure of ['那只小动物承担看守的职责，我是真有点担心它撑不住。','我心里还是有些不踏实。']){
    assert.equal(select([original],disclosure+'把平凡的差事说成很隆重的职位。'),null);
    assert.equal(select([original],query,{history:[{role:'user',at:now-30000,text:disclosure}]}),null);
  }
  for(const aside of ['我不担心','室友问：“你担心吗？”','你担心它把活抢了呀']){
    assert.equal(select([original],aside+'，小动物承担看守的职责，薪水是一把草。').id,original.id);
  }
});

test('zero-overlap anecdotes can use a prior human association in this same private conversation',()=>{
  const query='鹦鹉守在玄关验我的出入证。';
  const link={id:'earlier',role:'user',key,at:now-hour,text:'玄关的出入证归小动物管，查岗是它的职责。'};
  const linked=select([second,original],query,{history:[link]});
  assert.equal(linked.id,'first');
  assert.equal(linked.ids,undefined);
  assert(!linked.text.includes('我家出入证'));
  for(const row of [{...link,key:'private:elsewhere'}, {...link,role:'assistant'}, {...link,withdrawn:true}]){
    const optional=select([second,original],query,{history:[row]});
    assert.deepEqual(optional.ids,['second','first']);
  }
});

test('one short list gives the existing model a choice and records both as offered, never as used',()=>{
  const query='鹦鹉守在玄关验我的出入证。',state={};
  const tried=select([original,second],query,{state});
  assert.deepEqual(tried.ids,['second','first']);
  assert(tried.text.length<=290);
  assert.match(tried.text,/面包局/);
  assert.match(tried.text,/部长/);
  assert(markSharedCallbackOffered(state,tried,{messageId:'original-turn',now}));
  assert.equal(markSharedCallbackOffered(state,tried,{messageId:'original-turn',now}),false);
  assert.deepEqual(state.offers.map(row=>row.id),['second','first']);
  assert.equal(select([original,second],query,{state,messageId:'later',now:now+5*hour}),null);
});

test('taught usage and the human boundary survive an attached exchange, and a serious follow-up stays quiet',()=>{
  const taught={...original,kind:'taught',scene:'一本正经地给小动物封个官。',avoid:'真有人丢了东西时别用。'};
  const result=select([taught],'一只小动物承担看守的职责，薪水是一把草。');
  assert.match(result.text,/一本正经地给小动物封个官/);
  assert.match(result.text,/真有人丢了东西时别用/);
  assert.match(result.text,/独享一扇门/);
  assert.equal(select([taught],'小动物承担看守的职责，但我今天没心思陪它玩。'),null);
  assert.equal(select([taught],'刚接电话说家里进水了，我人还在外面，现在挺慌的'),null);
  assert.equal(select([taught],'柜子里还有一个空玻璃缸。',{history:[{role:'user',text:'室友家里有丧事，我在帮忙。',at:now-1000}]}),null);
});
