import test from 'node:test';import assert from 'node:assert/strict';
import {createWalletAwareness} from '../wallet-awareness.js';
test('low balance remains visible after the one-time event is consumed',async()=>{
 const ledger={},at=Date.parse('2026-11-28T23:00:00+08:00');
 const wallet=createWalletAwareness({now:()=>at,identity:()=>['test-account'],config:()=>({enabled:true,reactions:true,lowMoney:5,lowCoins:100,lowPoints:100,runninghubBillingSource:'auto'}),sources:()=>[{id:'chat',label:'对话模型',provider:'deepseek-official',read:async()=>({status:'ok',entries:[{amount:'3.61',currency:'CNY',kind:'money'}]})}],ledger:()=>ledger,save:()=>true});
 const first=await wallet.refresh(),notice=wallet.notice({isOwner:true,scope:'private:1'}),hint=wallet.hint({isOwner:true,scope:'private:1'});
 assert.equal(first.accounts[0].state,'low');assert.match(notice.text,/3.61 CNY/);assert.match(notice.text,/偏低/);assert.ok(notice.receipt);assert.match(hint,/账户余额/);
 const next=wallet.notice({isOwner:true,scope:'private:1'});
 assert.equal(next.receipt,null);assert.match(next.text,/3.61 CNY/);assert.match(next.text,/内部状态/);
});

test('reading the first-low notice does not consume it before a reply',async()=>{
 const ledger={},at=Date.parse('2026-11-28T23:00:00+08:00');
 const wallet=createWalletAwareness({now:()=>at,identity:()=>['test-account'],config:()=>({enabled:true,reactions:true,lowMoney:5,lowCoins:100,lowPoints:100,runninghubBillingSource:'auto'}),sources:()=>[{id:'chat',label:'对话模型',provider:'deepseek-official',read:async()=>({status:'ok',entries:[{amount:'3.00',currency:'CNY',kind:'money'}]})}],ledger:()=>ledger,save:()=>true});
 await wallet.refresh();
 const first=wallet.notice({isOwner:true,scope:'private:1'});
 const second=wallet.notice({isOwner:true,scope:'private:1'});
 assert.ok(first.receipt);assert.ok(second.receipt);assert.match(second.text,/余额单独提醒/);
 wallet.hint({isOwner:true,scope:'private:1'});
 assert.equal(wallet.notice({isOwner:true,scope:'private:1'}).receipt,null);
});

test('a first low and a recovery each produce one separate alert, and low status remains every turn',async()=>{
 const ledger={};let at=Date.parse('2026-11-28T23:00:00+08:00'),amount='3.20';
 const wallet=createWalletAwareness({now:()=>at,identity:()=>['test-account'],config:()=>({enabled:true,reactions:true,lowMoney:5,lowCoins:100,lowPoints:100,runninghubBillingSource:'auto'}),sources:()=>[{id:'chat',label:'对话模型',provider:'deepseek-official',read:async()=>({status:'ok',entries:[{amount,currency:'CNY',kind:'money'}]})}],ledger:()=>ledger,save:()=>true});
 await wallet.refresh();
 const first=wallet.notice({isOwner:true,scope:'private:1'});
 assert.match(first.text,/余额单独提醒/);assert.match(first.text,/余额首次低于提醒线/);assert.ok(first.receipt);
 assert.match(wallet.hint({isOwner:true,scope:'private:1'}),/余额单独提醒/);
 at+=6*60000;await wallet.refresh();
 const held=wallet.notice({isOwner:true,scope:'private:1'});
 assert.equal(held.receipt,null);assert.match(held.text,/3.20 CNY/);assert.match(held.text,/本轮已附带/);
 amount='8.00';at+=6*60000;await wallet.refresh();
 const recovery=wallet.notice({isOwner:true,scope:'private:1'});
 assert.match(recovery.text,/余额回升/);assert.match(recovery.text,/8.00 CNY/);assert.ok(recovery.receipt);
 wallet.hint({isOwner:true,scope:'private:1'});
 assert.equal(wallet.notice({isOwner:true,scope:'private:1'}).text,'');
});

test('low balance is still attached every turn when change alerts are disabled',async()=>{
 const ledger={},at=Date.parse('2026-11-28T23:00:00+08:00');
 const wallet=createWalletAwareness({now:()=>at,identity:()=>['test-account'],config:()=>({enabled:true,reactions:false,lowMoney:5}),sources:()=>[{id:'chat',label:'对话模型',provider:'deepseek-official',read:async()=>({status:'ok',entries:[{amount:'3.00',currency:'CNY',kind:'money'}]})}],ledger:()=>ledger,save:()=>true});
 await wallet.refresh();
 const notice=wallet.notice({isOwner:true,scope:'private:1'});
 assert.equal(notice.receipt,null);assert.match(notice.text,/3.00 CNY/);assert.match(notice.text,/本轮已附带/);
});

test('one low alert is shared across identity scopes',async()=>{
 let identity='a',at=Date.parse('2026-11-28T23:00:00+08:00');const ledger={};
 const wallet=createWalletAwareness({now:()=>at,identity:()=>[identity],config:()=>({enabled:true,reactions:true,lowMoney:5}),sources:()=>[{id:'chat',label:'对话模型',provider:'deepseek-official',read:async()=>({status:'ok',entries:[{amount:'3.00',currency:'CNY',kind:'money'}]})}],ledger:()=>ledger,save:()=>true});
 await wallet.refresh();
 const first=wallet.notice({isOwner:true,scope:'private:1'});
 assert.match(first.text,/余额单独提醒/);assert.ok(first.receipt);
 wallet.hint({isOwner:true,scope:'private:1'});
 identity='b';at+=6*60000;await wallet.refresh();
 const second=wallet.notice({isOwner:true,scope:'private:2'});
 assert.equal(second.receipt,null);assert.doesNotMatch(second.text,/余额单独提醒/);assert.match(second.text,/账户余额内部状态/);
});
