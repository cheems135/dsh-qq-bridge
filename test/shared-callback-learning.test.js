import test from 'node:test';
import assert from 'node:assert/strict';
import {observeSharedCallback,learnSharedCallback,sharedCallbackItems,sharedCallbackBlocked,forgetSharedCallbacks} from '../shared-callback-learning.js';

const meta={key:'private:123',accountId:'first',personaId:'whale'};
const at=10_000;
const turn=(role,id,text,t)=>({role,id,text,at:t});
const inTurn=(id,text,t=at)=>turn('user',id,text,t);
const sample={
  history:[inTurn('a','今天我给你扣个钢盔',at),turn('assistant','b','好歹也是个头衔，我是钢盔大王',at+10)],
  message:inTurn('c','哈哈那钢盔大王今年减不减税啊',at+20)
};
const teaching=inTurn('teach','以后你把一件小事弄得特别隆重，我们就管这个叫“丝瓜汤”',at+50);

test('a private shared exchange learns once, with its real source IDs and scoped excerpts',()=>{
  const db={};
  assert.equal(observeSharedCallback(db,meta,sample),true);
  assert.equal(observeSharedCallback(db,meta,sample),false);
  const [item]=sharedCallbackItems(db,meta);
  assert.equal(item.kind,'shared');
  assert.deepEqual(item.sourceIds,['a','b','c']);
  assert.equal(item.exchange[1].text,sample.history[1].text);
  assert.equal(item.positive,1);
  assert.equal(sharedCallbackItems(db,{...meta,accountId:'replacement',personaId:'next'})[0].id,item.id);
  assert.deepEqual(sharedCallbackItems(db,{...meta,key:'private:222'}),[]);
  assert.equal(observeSharedCallback({}, {...meta,key:'group:333'}, sample),false);
});
test('laughter alone, assistant-only stories, unconfirmed sends, credentials and stale turns cannot become memories',()=>{
  for(const example of [
    {...sample,message:inTurn('c','哈哈哈哈',at+20)},
    {...sample,history:[sample.history[1]]},
    {...sample,history:[sample.history[0],{...sample.history[1],delivery:'unknown'}]},
    {...sample,history:[sample.history[0],{...sample.history[1],deliveryRole:'progress'}]},
    {...sample,history:[sample.history[0],{...sample.history[1],accountId:'wrong'}]},
    {...sample,message:{...sample.message,_bridgeWithdrawn:true}},
    {...sample,message:{...sample.message,text:'哈哈钢盔大王，密码是hello'}},
    {...sample,message:{...sample.message,at:at+25*60000}},
  ]){
    assert.equal(observeSharedCallback({},meta,example),false);
    assert.equal(learnSharedCallback({},meta,{...example,label:'钢盔'}),false);
  }
});

test('one delivered multipart reply supplies the same callback evidence regardless of bubble count',()=>{
  const history=[
    inTurn('human','给蚂蚁办个海军吧',at),
    ...['舰队名字就叫「橘皮号」','靠岸','把梯子放下来','船长在吗','看水位','记航线','等风','都到了','启航']
      .map((text,i)=>({...turn('assistant','bubble-'+i,text,at+i+1),auditId:'reply-a'}))
  ];
  const message=inTurn('answer','哈哈橘皮号今天接几只蚂蚁',at+15);
  for(const capture of [observeSharedCallback,learnSharedCallback]){
    const db={},sample={history,message,label:'橘皮号'};
    assert.equal(capture(db,meta,sample),true);
    const [memory]=sharedCallbackItems(db,meta);
    assert.equal(memory.label,'橘皮号');
    assert.deepEqual(memory.sourceIds,[...history,message].map(t=>t.id));
    assert.deepEqual(memory.exchange.map(t=>t.text),[history[0].text,history[1].text,message.text]);
    forgetSharedCallbacks(db,meta,{sourceIds:['bubble-4'],accountId:meta.accountId});
    assert.deepEqual(sharedCallbackItems(db,meta),[]);
    assert.equal(capture(db,meta,sample),false);
    const mixed=history.map(t=>t.id==='bubble-4'?{...t,auditId:'another-reply'}:t);
    assert.equal(capture({},meta,{...sample,history:mixed}),false);
  }
});
test('grounded delayed extraction can identify natural play without a laughter marker; it cannot invent a name or a reaction',()=>{
  const db={};
  const confident={...sample,message:inTurn('c','那钢盔大王今年减不减税啊',at+20),label:'钢盔大王',cues:['把临时的穿戴当成新身份','一起演个封爵场面']};
  assert.equal(observeSharedCallback(db,meta,confident),false);
  assert.equal(learnSharedCallback(db,meta,confident),true);
  assert.equal(learnSharedCallback(db,meta,confident),false);
  assert.equal(sharedCallbackItems(db,meta)[0].cues.length,2);
  assert.equal(learnSharedCallback({},meta,{...confident,label:'永夜公爵'}),false);
  assert.equal(learnSharedCallback({},meta,{...confident,message:inTurn('c','哦，知道了',at+20)}),false);
});
test('explicit teaching stands on human words, ambiguous current feedback is not a permanent ban, corrections supersede old notes',()=>{
  const db={};
  assert.equal(observeSharedCallback(db,meta,{message:teaching}),true);
  const [item]=sharedCallbackItems(db,meta);assert.equal(item.label,'丝瓜汤');assert.equal(item.kind,'taught');
  const copy={id:'old-learning-file',label:'丝瓜汤',at:teaching.at};
  assert.equal(observeSharedCallback(db,meta,{lastUsedId:item.id,message:inTurn('q','先别开玩笑，认真看看',at+60)}),false);
  assert.equal(observeSharedCallback(db,meta,{message:inTurn('d','丝瓜汤记错了，实际是两个人给小事办隆重典礼',at+61)}),true);
  assert.equal(sharedCallbackBlocked(db,meta,copy),true);
  assert.match(sharedCallbackItems(db,meta)[0].scene,/两个人/);
  assert.equal(observeSharedCallback(db,meta,{message:inTurn('r','以后别再提丝瓜汤了',at+62)}),true);
  assert.deepEqual(sharedCallbackItems(db,meta),[]);
  assert.equal(observeSharedCallback(db,meta,{message:teaching}),false);
});
test('a legacy note alone can be muted, but unquoted ambiguous feedback is never applied to an arbitrary old record',()=>{
  const db={},legacy={id:'earlier',label:'炖皮鞋',at:at-100};
  assert.equal(observeSharedCallback(db,meta,{additionalItems:[legacy],message:inTurn('no','别再提那个梗了')}),false);
  assert.equal(observeSharedCallback(db,meta,{additionalItems:[legacy],lastUsedId:legacy.id,message:inTurn('yes','别再提那个梗了')}),true);
  assert.equal(sharedCallbackBlocked(db,meta,legacy),true);
  assert.equal(sharedCallbackBlocked(db,{...meta,key:'private:234'},legacy),false);
});
test('withdrawal invalidates the whole exchange and prevents late extraction from using it again',()=>{
  const db={};
  assert.equal(observeSharedCallback(db,meta,sample),true);
  forgetSharedCallbacks(db,meta,{sourceIds:['b'],accountId:'different-account'});
  assert.equal(sharedCallbackItems(db,meta).length,1);
  assert.equal(forgetSharedCallbacks(db,meta,{sourceIds:['b'],accountId:meta.accountId}),true);
  assert.equal(observeSharedCallback(db,meta,sample),false);
  assert.equal(learnSharedCallback(db,meta,{...sample,label:'钢盔'}),false);
  assert.deepEqual(sharedCallbackItems(db,meta),[]);
  assert.equal(forgetSharedCallbacks(db,meta),true);assert.deepEqual(db.conversations,{});
});
test('a grounded human response supports a wordless change of framing, while a fabricated quote does not',()=>{
  const current=inTurn('new','恭迎陛下，请赦免臣等',at+20);
  const examples={history:sample.history,message:current,label:'钢盔大王',cues:['把衣着当成封爵']};
  assert.equal(learnSharedCallback({},meta,{...examples,uptakeQuote:'封爵仪式开始了'}),false);
  assert.equal(learnSharedCallback({},meta,{...examples,uptakeQuote:'恭迎陛下'}),true);
});
test('learning disabled preserves a human stop request and ordinary definitions are not personal jokes',()=>{
  const db={};
  assert.equal(observeSharedCallback(db,meta,{message:teaching,allowLearning:false}),false);
  assert.equal(observeSharedCallback(db,meta,{message:inTurn('x','名词的意思是表示人或事物名称的词')}),false);
  assert.equal(observeSharedCallback(db,meta,{message:teaching}),true);
  assert.equal(observeSharedCallback(db,meta,{allowLearning:false,message:inTurn('n','不要再提丝瓜汤了',teaching.at+1)}),true);
  assert.deepEqual(sharedCallbackItems(db,meta),[]);
});

test('a declared name followed by an acknowledgement question is still explicit teaching',()=>{
  const statement='以后咱们管这个叫作「橘皮号」';
  for(const ending of ['。你记住了吗？','，听明白了没？']){
    const db={},message=inTurn('name',statement+ending);
    assert.equal(observeSharedCallback(db,meta,{message}),true);
    const [item]=sharedCallbackItems(db,meta);
    assert.equal(item.scene,statement);
    assert.equal(item.label,'橘皮号');
  }
  for(const text of ['是不是以后咱们都叫作「橘皮号」？','以后咱们是不是管这个叫作「橘皮号」。记住了吗？',
    '朋友说：“以后咱们管这个叫作「橘皮号」。”你记住了吗？','别人说我们管它叫作「橘皮号」。你听懂了吗？']){
    assert.equal(observeSharedCallback({},meta,{message:inTurn('no',text)}),false);
  }
});

test('new exchanges and new contacts cannot evict explicit teachings or their stop and withdrawal decisions',()=>{
  const db={},name=n=>'纸飞机'+n;
  function teach(n){
    assert.equal(observeSharedCallback(db,meta,{message:inTurn('teach'+n,'咱们就管这个叫作「'+name(n)+'」',at+n)}),true);
  }
  for(let i=0;i<35;i++)teach(i);
  function natural(scope,i){
    const label='小队长'+i,history=[inTurn('start'+i,'给你戴顶帽子',at+50),turn('assistant','joke'+i,'那就是「'+label+'」了',at+51)];
    assert.equal(learnSharedCallback(db,scope,{label,history,message:inTurn('joined'+i,label+'要坐第一排',at+52+i)}),true);
  }
  for(let i=0;i<40;i++)natural(meta,i);
  const live=sharedCallbackItems(db,meta);
  assert.equal(live.filter(i=>i.kind==='taught').length,35);
  assert.equal(live.filter(i=>i.kind==='shared').length,32);
  const legacy={id:'old',label:name(0),at,sourceIds:['teach0']};
  for(let i=0;i<105;i++){
    const item={label:'旧约定'+i,at};
    observeSharedCallback(db,meta,{additionalItems:[item],message:inTurn('stop'+i,'以后别再提'+item.label+'了',at+500+i)});
  }
  const stopped={label:'旧约定0',at};
  assert.equal(sharedCallbackBlocked(db,meta,stopped),true);
  for(let i=0;i<200;i++)forgetSharedCallbacks(db,meta,{sourceIds:['teach'+i],accountId:meta.accountId});
  assert.equal(sharedCallbackBlocked(db,meta,legacy),true);
  teach(999);
  for(let i=0;i<132;i++)natural({...meta,key:'private:other'+i},i);
  assert.ok(sharedCallbackItems(db,meta).some(i=>i.label===name(999)));
  assert.equal(sharedCallbackBlocked(db,meta,stopped),true);
  assert.equal(sharedCallbackBlocked(db,meta,legacy),true);
  assert.equal(Object.keys(db.conversations).length,129);
});

