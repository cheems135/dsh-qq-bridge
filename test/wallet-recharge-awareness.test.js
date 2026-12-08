import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createWalletAwareness} from '../wallet-awareness.js';

const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
const slice=(start,end)=>{
  const from=source.indexOf(start),to=source.indexOf(end,from+start.length);
  assert.ok(from>=0&&to>from,start);
  return source.slice(from,to);
};
const build=(code,deps)=>Function(...Object.keys(deps),'return ('+code+');')(...Object.values(deps));

const SETTLE_NOTICE=slice('  function settleWalletNotice(chat, meta) {','  function settleRechargeRequest(');
const SETTLE_REQUEST=slice('  function settleRechargeRequest(','  /** Split the user');
const PREPARE=slice('  async function prepareWalletContext(','  function learningMeta(');

function fixture({pending=[],identityKey='wallet-1',text='【余额单独提醒】测试'}={}){
  const forced=[],acknowledged=[],notices=[],audit={row:null};
  const wallet={
    async refresh(options={}){forced.push(options.force===true);return {};},
    notice(options){notices.push(options);return {text,receipt:pending.length?{identityKey,scopeId:'scope',ids:pending.map(e=>e.id)}:null};},
    pendingEvents(){return pending;},
    acknowledge(receipt){acknowledged.push(receipt);return true;}
  };
  const featureState={rechargeRequests:{}},chats=new Map(),state={chats:{}};
  const base={wallet,settings:{wallet:{enabled:true},activeAccountId:'a'},textHash:()=>'req-scope',
    activePersona:()=>({id:'p'}),featureState,calendarNow:()=>({day:'2026-12-07'}),saveFeatures(){},
    stopped:false,accountPaused:false,chats,state,auditById:()=>audit.row};
  const settleRequest=build(SETTLE_REQUEST,base);
  return {forced,acknowledged,notices,featureState,chats,state,audit,
    prepare:build(PREPARE,{...base,settleRechargeRequest:settleRequest}),
    settleRequest,settleNotice:build(SETTLE_NOTICE,base),
    chat:()=>({key:'private:1',kind:'private',isOwner:true,sessionId:'s',supersedingVersion:0,inboundVersion:1})};
}

test('asking about money forces a real balance read instead of the five minute cache',async()=>{
  const f=fixture();
  await f.prepare(f.chat(),[],'今天天气不错');
  await f.prepare(f.chat(),[],'我刚充值了');
  assert.deepEqual(f.forced,[false,true]);
  assert.ok(f.notices.every(n=>n.isOwner===true));
});

test('an unredeemed recharge request forces a real balance read on every owner turn',async()=>{
  const f=fixture();
  f.featureState.rechargeRequests['req-scope']={at:Date.now(),amount:10,currency:'CNY',deliveryId:'d1'};
  await f.prepare(f.chat(),[],'在吗');
  assert.deepEqual(f.forced,[true]);
  f.featureState.rechargeRequests['req-scope'].redeemedAt=Date.now();
  await f.prepare(f.chat(),[],'在吗');
  assert.deepEqual(f.forced,[true,false]);
});

test('the wallet notice survives prompt building and is only consumed by a turn that answered',async()=>{
  const f=fixture({pending:[{id:'e1',type:'increased',identityKey:'wallet-1',increases:[{currency:'CNY',before:'0.52',after:'10.52'}]}]});
  const chat=f.chat(),content=[];
  const receipt=await f.prepare(chat,content,'我刚充值了');
  assert.deepEqual(receipt,{identityKey:'wallet-1',scopeId:'scope',ids:['e1']});
  assert.equal(f.acknowledged.length,0,'building the prompt must not consume the notice');
  assert.equal(content.length,1);
  assert.match(content[0].text,/余额单独提醒/);
  const meta={walletReceipt:receipt,inboundVersion:1,auditId:'a1'};
  f.chats.set('s',chat);f.state.chats['private:1']={sessionId:'s'};
  chat.supersedingVersion=2;
  f.settleNotice(chat,meta);
  assert.equal(f.acknowledged.length,0,'a superseded turn must not consume the notice');
  chat.supersedingVersion=0;
  f.audit.row={status:'superseded'};
  f.settleNotice(chat,meta);
  assert.equal(f.acknowledged.length,0,'a superseded audit must not consume the notice');
  f.audit.row=null;
  f.settleNotice(chat,meta);
  assert.deepEqual(f.acknowledged,[receipt]);
});

test('a balance increase matching the requested amount redeems the request exactly once',()=>{
  const f=fixture({pending:[{id:'e1',type:'increased',identityKey:'wallet-1',increases:[{currency:'CNY',before:'0.52',after:'10.52'}]}]});
  const request={at:Date.now(),amount:10,currency:'CNY',deliveryId:'d1'};
  const text=f.settleRequest(f.chat(),'req-scope',request,'wallet-1');
  assert.match(text,/口粮请求对账/);
  const stored=f.featureState.rechargeRequests['req-scope'];
  assert.equal(stored.redeemedEventId,'e1');
  assert.ok(stored.redeemedAt>0);
  assert.equal(f.settleRequest(f.chat(),'other-scope',{at:Date.now(),amount:10,currency:'CNY'},'wallet-1'),'','one event redeems one request');
  assert.equal(f.settleRequest(f.chat(),'req-scope',stored,'wallet-1'),'','a redeemed request is never reconciled twice');
});

test('a different amount, currency, wallet or event type leaves the recharge request open',()=>{
  const request={at:Date.now(),amount:10,currency:'CNY'};
  const cases=[
    {id:'amount',type:'increased',identityKey:'wallet-1',increases:[{currency:'CNY',before:'0.52',after:'5.52'}]},
    {id:'currency',type:'increased',identityKey:'wallet-1',increases:[{currency:'USD',before:'0.52',after:'10.52'}]},
    {id:'wallet',type:'increased',identityKey:'other-wallet',increases:[{currency:'CNY',before:'0.52',after:'10.52'}]},
    {id:'type',type:'low',identityKey:'wallet-1',increases:[]}
  ];
  for(const event of cases){
    const f=fixture({pending:[event]});
    assert.equal(f.settleRequest(f.chat(),'req-scope',request,'wallet-1'),'',event.id);
    assert.equal(f.featureState.rechargeRequests['req-scope'],undefined,event.id);
  }
});

test('pendingEvents exposes raw reminders without consuming them',async()=>{
  const ledger={};let at=Date.parse('2026-11-28T23:00:00+08:00'),amount='3.00';
  const wallet=createWalletAwareness({now:()=>at,identity:()=>['test-account'],config:()=>({enabled:true,reactions:true,lowMoney:5}),sources:()=>[{id:'chat',label:'对话模型',provider:'deepseek-official',read:async()=>({status:'ok',entries:[{amount,currency:'CNY',kind:'money'}]})}],ledger:()=>ledger,save:()=>true});
  await wallet.refresh();
  const pending=wallet.pendingEvents({isOwner:true,scope:'private:1'});
  assert.equal(pending.length,1);
  assert.equal(pending[0].type,'low');
  assert.equal(wallet.pendingEvents({isOwner:true,scope:'private:1'}).length,1,'reading must not consume');
  assert.equal(wallet.pendingEvents({isOwner:false,scope:'private:1'}).length,0);
  amount='8.00';at+=6*60000;await wallet.refresh({force:true});
  const increase=wallet.pendingEvents({isOwner:true,scope:'private:1'}).find(e=>e.type==='increased');
  assert.ok(increase);
  assert.deepEqual(increase.increases[0],{currency:'CNY',kind:'money',before:'3.00',after:'8.00'});
  assert.equal(typeof increase.identityKey,'string');
});
