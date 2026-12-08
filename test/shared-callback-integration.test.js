import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createExpressionLearning,expressionHistory,privateCallbackHistory} from '../expression-learning.js';
import {createLearningMemory,groundedLearning} from '../learning-memory.js';
import {localSharedContext} from '../local-chat-context.js';
import {contextTopicsFor} from '../context-demand.js';
import {memeLexiconHint,matchMemes} from '../meme-lexicon.js';

const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
function productionFunction(name,next,deps){
  const begin=source.indexOf(name),end=source.indexOf(next,begin+name.length);
  assert.ok(begin>=0&&end>begin);
  return Function(...Object.keys(deps),'return ('+source.slice(begin,end).trim()+');')(...Object.values(deps));
}
const takeContext=productionFunction('function takeTurnContext(','  function carriedInboundHistory(',{MAX_TURN_CONTEXT_CHARS:12000});
const owner={key:'private:12345',accountId:'qq-a',personaId:'mine'};
const other={...owner,key:'private:54321'};
const first=Date.now()-3*86400000,day=86400000;
function qq(id,text,time,{meta=owner,out=false,...extra}={}){
  return {chat:meta.key,accountId:meta.accountId,personaId:meta.personaId,speakerId:out?'bot':meta.key.slice(8),
    messageId:id,text,userText:out?undefined:text,dir:out?'out':'in',time,...(out?{delivery:'sent'}:{}),...extra};
}
function fixture(ask){
  let clock=first+10000,saved;
  const files=new Map(),rows=[];
  const make=()=>createExpressionLearning({allowed:()=>true,canLearn:()=>true,now:()=>clock,ask,
    storage:{read:()=>saved&&structuredClone(saved),write:v=>{saved=structuredClone(v);return true;}}});
  let expr=make();
  const memory=createLearningMemory({storage:{list:()=>[...files.keys()],read:n=>files.has(n)?structuredClone(files.get(n)):undefined,write:(n,v)=>{files.set(n,structuredClone(v));return true;}},
    allowed:()=>true,now:()=>clock,config:()=>({enabled:true}),signature:()=>'',roles:()=>[],ask:()=>assert.fail('reads must not call a learning model')});
  async function prepare(meta,row){
    rows.push(row);
    const chat={key:meta.key,kind:'private'},payload={user_id:meta.key.slice(8),self_id:'bot',message_id:row.messageId,_bridgeMemoryUserText:row.userText,post_type:'message'};
    const deps={settings:{memory:{enabled:true},learning:{enabled:true}},expressionLearning:expr,learningMemory:memory,
      syncConversationState(){},learningMeta:()=>meta,featureState:{},memories:{},recordsAllowed:()=>true,
      messages:rows,operationContext:()=>privateCallbackHistory(rows,meta),memeLexiconHint,matchMemes,contextTopicsFor,
      privateCallbackHistory,companionSettings:()=>({expressionMode:'free'}),readConversationContext:async()=>({topics:{}}),
      log:err=>assert.fail(err)};
    const run=productionFunction('async function prepareCalendarContext(','  function calendarSnapshot(',deps);
    const human={type:'text',text:row.userText},content=[human];content.userParts=new Set([human]);
    await run(chat,payload,content,human.text);
    const all=content.filter(p=>p._bridgeContext==='sharedCallback');assert.ok(all.length<=1);
    const local=localSharedContext(content).messages.map(m=>m.content).join('\n');
    const host=takeContext(content,true);
    assert.deepEqual([...content],[human],'an old private exchange must never be attributed to the new human message');
    if(all.length){
      assert.ok(local.includes(all[0].text));assert.ok(host.includes(all[0].text));
      expr.callbackOffered(meta,content.sharedCallback);
    }
    return all[0]?.text||'';
  }
  return {rows,memory,prepare,get expr(){return expr;},persist:()=>structuredClone(saved),
    setClock:n=>{clock=n;},restart:()=>{expr=make();memory.reload();}};
}
test('mentioning a past event keeps grounded shared associations alongside memory reads, without fishing for unrelated jokes',async()=>{
  const f=fixture(()=>assert.fail('recalling should not call a model'));
  const taught='以后给钥匙按高矮排队点名，我们就管这个叫“秩序之光”';
  await f.prepare(owner,qq('lesson',taught,first));
  f.setClock(first+day);
  assert.equal(await f.prepare(owner,qq('unrelated','上次家门口的早点摊换了招牌，我走过头了',first+day)),'');
  const words='上次我爸给钥匙按高矮排队点名，备用的也得出席';
  assert.ok(contextTopicsFor(words).includes('memory'));
  assert.match(await f.prepare(owner,qq('story',words,first+day+1000)),/秩序之光/);
  f.memory.close();
});
test('one already-due expression call extracts a genuinely shared exchange, survives restart and reaches native and local private contexts on a different topic',async()=>{
  let calls=0;
  const f=fixture((system,request,budget)=>{
    calls++;assert.equal(budget,1200);
    const {utterances}=JSON.parse(request);
    const line=utterances.find(r=>r.text==='恭迎陛下，请赦免臣等');
    assert.equal(line.sharedExchange,true);assert.match(line.context,/钢盔大王/);
    assert.match(system,/uptakeQuote/);
    assert.ok(!request.includes('绝密另一家'));
    return JSON.stringify({items:[],callback:{sourceId:line.id,label:'钢盔大王',uptakeQuote:'恭迎陛下',
      cues:['给平凡的物件封官授爵','把钥匙按高矮排队点名']}});
  });
  const casual=['风从北面吹过来了','隔壁的窗帘又飞出去了','午饭那碗面真香','汤里漂着一片紫菜'];
  f.rows.push(...casual.map((s,n)=>qq('c'+n,s,first+n)));
  f.rows.push(qq('root','铁盆扣上了',first+5),qq('bot','好歹也是个头衔，我是钢盔大王',first+6,{out:true}),
    qq('pending','绝密另一家',first+7,{out:true,delivery:'failed'}),qq('alien','绝密另一家',first+7,{meta:other}),
    qq('join','恭迎陛下，请赦免臣等',first+8));
  const actual=()=>privateCallbackHistory(f.rows,owner);
  assert.ok(!actual().some(t=>t.id==='pending'||t.id==='alien'));
  const observed=expressionHistory(f.rows,owner,{now:first+10000});
  f.expr.observeBatch(owner,observed);
  await f.expr.learn(owner,{callbackHistory:actual});
  assert.equal(calls,1);assert.match(JSON.stringify(f.persist().sharedCallbacks),/钢盔大王/);
  f.restart();f.setClock(first+day);
  const words='我给抽屉里的钥匙按高矮排队点名，小的站前面';
  const note=await f.prepare(owner,qq('next',words,first+day));
  assert.match(note,/钢盔大王/);assert.match(note,/恭迎陛下/);assert.ok(!words.includes('钢盔'));
  assert.equal(await f.prepare(owner,qq('again',words,first+day+1000)),'','recently shown hint is not repeated');
  assert.equal(await f.prepare(other,qq('other',words,first+day+1200,{meta:other})),'');
  f.restart();f.setClock(first+day*2);
  assert.equal(await f.prepare(owner,qq('serious','认真点，先别开玩笑了',first+day*2)),'');
  assert.equal(await f.prepare(owner,qq('ban','以后别再提钢盔大王了',first+day*2+1)),'');
  f.restart();f.setClock(first+day*2+3*3600000);
  assert.equal(await f.prepare(owner,qq('later',words,first+day*2+3*3600000)),'');
  assert.equal(calls,1);f.memory.close();
});
test('a pre-upgrade taught private meme retains its actual meaning, can be offered without its name and stays within its contact',async()=>{
  const f=fixture(()=>assert.fail('loading an existing lesson should not start a learning call'));
  const label='夜班邮票',quote='我们把给找不到主人的东西留张字条叫作“夜班邮票”';
  const item=groundedLearning([{kind:'meme',name:label,summary:'给失物留下联系字条的私下暗号',when:'把遗落的东西留下字条',
    avoid:'不要用来催促上班或寄普通信件',quote,confidence:.98,sourceId:'s1',userTaught:true}],
    [{id:'s1',type:'dialogue',title:'原话',text:quote,at:first+100}],first+101).items[0];
  assert.ok(item?.userTaught);
  f.memory.restoreArchive([{meta:owner,items:[item]}],owner.accountId);
  await f.memory.notify(owner);
  assert.equal(f.memory.snapshot(owner).items[0].archived,true,'the normal successful daybook handoff has already happened');
  f.restart();f.setClock(first+day);
  const words='地铁长椅上躺着一只手套，我把联系电话写在纸上压在旁边';
  assert.ok(!words.includes(label));
  assert.equal(await f.prepare(other,qq('wrong',words,first+day,{meta:other})),'');
  const hint=await f.prepare(owner,qq('right',words,first+day+1));
  assert.match(hint,/夜班邮票/);assert.match(hint,/给找不到主人的东西留张字条/);
  f.setClock(first+2*day);await f.prepare(owner,qq('mute','不要再提夜班邮票这个梗了',first+2*day));
  f.restart();f.setClock(first+2*day+4*3600000);
  assert.equal(await f.prepare(owner,qq('silence',words,first+2*day+4*3600000)),'');
  f.memory.close();
});

