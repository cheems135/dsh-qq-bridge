import test from 'node:test';import assert from 'node:assert/strict';import {createSleepInbox,prepareUnreadReview,unreadReviewContext,SLEEP_REVIEW_RULE} from '../sleep-inbox.js';
import {readFileSync} from 'node:fs';
import {extractIncoming,segmentsOf} from '../bridge-features.js';
import {qqHumanWords} from '../qq-poke.js';
const scope={accountId:'a',personaId:'p',personaVersion:'v',key:'private:11111'};
const payload=id=>({post_type:'message',message_type:'private',user_id:'11111',self_id:'22222',message_id:id,time:1794050000,sender:{nickname:'甲'},message:[{type:'text',data:{text:'睡醒再看看这个 '+id}},{type:'image',data:{file:'image-'+id}}]});
test('sleep capture persists, deduplicates and merges only the current scope; media and original message identity survive restart',()=>{
 let rows=[],saves=0;const options={getRows:()=>rows,setRows:v=>rows=structuredClone(v),save:()=>saves++,now:()=>1794060000000};let box=createSleepInbox(options);
 assert.equal(box.capture(payload('1'),scope),true);assert.equal(box.capture(payload('1'),scope),false);box.capture(payload('2'),scope);box.capture(payload('3'),{...scope,personaId:'other'});assert.equal(saves,3);
 box=createSleepInbox(options);assert.equal(box.batches(()=>false).length,0);const batches=box.batches(s=>s.personaId==='p');assert.equal(batches.length,1);const b=batches[0];assert.deepEqual(b.payload._bridgeReceivedIds,['1','2']);assert.equal(b.payload.message.filter(s=>s.type==='image').length,2);assert.match(b.payload.message[0].data.text,/甲（11111）/);assert.equal(b.payload._sleepReview,true);assert.equal(b.payload._groupAttentionApproved,false);assert.equal(box.batches(s=>s.personaId==='p')[0].messageId,b.messageId);box.acknowledge(b.rows.map(r=>r.id));assert.equal(box.batches(s=>s.personaId==='p').length,0);assert.equal(rows.find(r=>r.id===b.rows[0].id).payload,undefined);assert.equal(rows.find(r=>r.scope.personaId==='other').status,'pending');
});
test('conversations and sender identities remain separate; queued backlog is not sent again after restart',()=>{
 let rows=[];const opts={getRows:()=>rows,setRows:v=>rows=v,save:()=>{}};let box=createSleepInbox(opts);box.capture(payload('1'),scope);box.capture({...payload('2'),message_type:'group',group_id:'55555',user_id:'33333'}, {...scope,key:'group:55555'});const batches=box.batches(()=>true);assert.equal(batches.length,2);assert.notEqual(batches[0].messageId,batches[1].messageId);box.acknowledge(batches[0].rows.map(r=>r.id));box=createSleepInbox(opts);assert.equal(box.batches(()=>true).length,1);assert.equal(box.batches(()=>true)[0].payload._groupAttentionApproved,true);
});
test('a previously sent private sleep review is settled without replaying the original message',()=>{
 let rows=[],saves=0;const now=()=>1794060000000;const box=createSleepInbox({getRows:()=>rows,setRows:v=>rows=v,save:()=>saves++,now});
 box.capture(payload('1'),scope);
 const at=rows[0].at;
 assert.equal(box.reconcile([],[],[]),false);
 assert.equal(box.reconcile([],[{accountId:'a',persona:'p',chat:scope.key,at:at+1000,inboundIds:['1'],status:'completed',deliveryState:'sent'}],[]),true);
 assert.equal(rows[0].status,'reviewed');assert.equal(rows[0].payload,undefined);assert.equal(box.batches(()=>true).length,0);assert.equal(saves,2);
});
test('group wake review includes at most 20 newest unread messages and retires older backlog',()=>{
 let rows=[],saves=0;const groupScope={...scope,key:'group:55555'};
 const box=createSleepInbox({getRows:()=>rows,setRows:v=>rows=v,save:()=>saves++,now:()=>1794060000000});
 for(let i=1;i<=25;i++)box.capture({...payload(String(i)),message_type:'group',group_id:'55555'},groupScope);
 const [batch]=box.batches(()=>true);
 assert.equal(batch.rows.length,20);
 assert.deepEqual(batch.payload._bridgeReceivedIds,Array.from({length:20},(_,i)=>String(i+6)));
 assert.equal(rows.filter(r=>r.status==='skipped').length,5);
 assert.equal(rows.filter(r=>r.status==='pending').length,20);
 assert.equal(rows.filter(r=>r.status==='skipped'&&r.payload).length,0);
 assert.equal(box.batches(()=>true)[0].messageId,batch.messageId);
 assert.equal(saves,26);
});

test('a receipt settles an unread message even when admission was recorded later or by the live inbox', () => {
  for (const reviewMessageId of ['', 'sleep-review-test']) {
    let rows = [];
    let clock = 100;
    const options = {getRows: () => rows, setRows: value => { rows = value; }, save() {}, now: () => clock};
    const box = createSleepInbox(options);
    box.capture(payload('7'), scope);
    clock = 110;
    box.acknowledge([rows[0].id], reviewMessageId);
    const receipt = {accountId: 'a', persona: 'p', chat: scope.key, at: 105, inboundIds: [7], deliveryState: 'sent'};
    const restored = createSleepInbox(options);
    assert.equal(restored.reconcile([], [
      {...receipt, accountId: 'other'}, {...receipt, persona: 'other'}, {...receipt, chat: 'private:99999'},
      {...receipt, inboundIds: ['8']}, {...receipt, at: 99}, {...receipt, deliveryState: 'queued'},
    ]), false);
    assert.equal(rows[0].status, 'queued');
    assert.equal(restored.reconcile([], [receipt]), true);
    assert.equal(rows[0].status, 'reviewed');
    assert.equal(rows[0].recoveryPayload, undefined);
    assert.equal(restored.reconcile([], [receipt]), false);
    assert.deepEqual(restored.batches(() => true), []);
  }
});
test('unconfirmed admission is quarantined after one attempt and later sent audit settles it',()=>{
 let rows=[];const box=createSleepInbox({getRows:()=>rows,setRows:v=>rows=v,save:()=>{},now:()=>1794060000000});
 box.capture(payload('1'),scope);const [batch]=box.batches(()=>true);
 assert.equal(box.quarantine(batch.rows.map(r=>r.id),batch.messageId),1);
 assert.equal(rows[0].status,'admission-unknown');
 assert.equal(box.batches(()=>true).length,0);
 assert.equal(box.reconcile([],[{accountId:'a',persona:'p',chat:scope.key,at:rows[0].at+1,inboundIds:['1'],deliveryState:'sent'}],[]),true);
 assert.equal(rows[0].status,'reviewed');
});
test('actual host waking hands off only after wake and acknowledges only durable inbox admission; interrupted handoff is deduplicated',()=>{
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8'),start=source.indexOf('  function reviewSleepInbox(){'),end=source.indexOf('  const sleepInboxTimer=',start),code=source.slice(start,end);let rows=[],awake=false,accept=false,calls=0,issues=[];
 const featureState={inbox:[],audits:[],outbox:[]};Object.defineProperty(featureState,'sleepInbox',{get:()=>rows});const box=createSleepInbox({getRows:()=>rows,setRows:v=>rows=v,save:()=>{}});box.capture(payload('1'),scope);
 const review=Function('lifeExecution','sleepInbox','sleepInboxCurrent','featureState','handlePayload','log','reportBridgeIssue','settings',code+';return reviewSleepInbox;')({},box,()=>awake,featureState,p=>{calls++;if(accept)featureState.inbox.push({id:p.self_id+':'+scope.key+':'+p.message_id,payload:p});},()=>{},issue=>issues.push(issue),{localChat:{enabled:false}});
 review();assert.equal(calls,0);awake=true;review();assert.equal(rows[0].status,'admission-unknown');review();assert.equal(calls,1);assert.equal(issues.length,1);
 box.capture(payload('3'),scope);accept=true;review();assert.equal(rows[1].status,'queued');review();assert.equal(calls,2);assert.equal(featureState.inbox.length,1);
 box.capture(payload('2'),scope);featureState.inbox.push({id:'22222:private:11111:2'});review();assert.equal(rows[1].status,'queued');assert.equal(calls,2);
 assert.match(source,/toolsEnabled:!payload\._sleepReview/);assert.match(readFileSync(new URL('../incoming-batch.js',import.meta.url),'utf8'),/return !payload\._sleepReview/);
});

test('sleep and reconnect reviews separate original words and attachments from their single runtime instruction, including queued legacy input',async()=>{
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
 const begin=source.indexOf('  async function buildContent('),end=source.indexOf('  const MAX_TURN_CONTEXT_CHARS',begin);
 const deps={
  sharedContext:async p=>({images:[],references:[],links:[],extracted:extractIncoming(p.message,p.self_id)}),
  segmentsOf,qqHumanWords,unreadReviewContext,settings:{owners:['11111']},featureState:{},memories:{},
  rememberQqMedia:()=>'',imagePart:async()=>({type:'image',data:'fixture'}),recordsAllowed:()=>false,sharedTurnHint:()=>''
 };
 const build=Function(...Object.keys(deps),'return ('+source.slice(begin,end).trim()+')')(...Object.values(deps));
 for(const offline of [false,true]){
  let rows=[];
  const inbox=createSleepInbox({getRows:()=>rows,setRows:value=>{rows=value;},save(){}});
  const first=payload('first'),second=payload('next');
  first.message[0].data.text='旧消息甲';second.message[0].data.text='旧消息乙';second._bridgeCatchUp=offline;
  inbox.capture(first,scope);inbox.capture(second,scope);
  const {payload:current}=inbox.batches(()=>true)[0];
  const oldIntro=offline?SLEEP_REVIEW_RULE.replace('醒来后的未读消息检查','重连后的未读消息检查').replaceAll('睡眠期间','离线期间').replace('现在醒来','现在重连'):'醒来后检查这些未读消息。'+SLEEP_REVIEW_RULE;
  const legacy={...current,_bridgeReviewOffline:undefined,message:[{type:'text',data:{text:oldIntro}},...current.message.map(s=>s.data?{...s,data:{...s.data,_bridgeEvent:undefined}}:s)]};
  for(const frame of [current,legacy]){
   const cleaned=prepareUnreadReview(frame);
   assert.equal(cleaned._bridgeMemoryUserText,'旧消息甲\n旧消息乙');
   assert.equal(cleaned._bridgeMediaUserText,cleaned._bridgeMemoryUserText);
   assert.equal(cleaned._bridgeReviewOffline,offline);
   assert.match(unreadReviewContext(cleaned),offline?/重连后/:/醒来后/);
   assert.deepEqual(cleaned.message.filter(s=>s.type==='image').map(s=>s.data.file),['image-first','image-next']);
   assert.ok(cleaned.message.filter(s=>s.data?._bridgeEvent).every(s=>s.data.text.includes('甲（11111）')));
   assert.equal(cleaned.message.filter(s=>s.data?._bridgeEvent).length,2);
   assert.ok(!cleaned.message.some(s=>s.data?.text?.includes('未读消息检查')));
   const words=extractIncoming(cleaned.message,cleaned.self_id).text;
   const parts=await build(cleaned,words,scope.key);
   assert.equal(parts.allowSideEffects,false);
   assert.equal(cleaned._bridgeMemoryUserText,'旧消息甲\n旧消息乙');
   assert.equal(parts.filter(p=>p.text===unreadReviewContext(cleaned)).length,1);
   assert.ok(![...parts.userParts].some(p=>p.text.includes('旧请求不授权')||p.text.includes('先判断是否')));
   assert.deepEqual([...parts.userParts].map(p=>p.text),[words]);

  }
 }
 assert.match(source,/if\(payload\._sleepReview\)payload=prepareUnreadReview\(payload\)/);
 assert.match(source,/content\.allowSideEffects=false;content\.unshift\(\{type:'text',text:unreadReviewContext\(payload\)\}/);
 assert.match(source,/if\(payload\._sleepReview\)requestMessages\.push\(\{role:'system',_localContextKind:'instruction',content:unreadReviewContext\(payload\)\}/);
});

test('mixed group unread records retain each speaker without attributing the aggregate to the latest participant',()=>{
 let rows=[];
 const inbox=createSleepInbox({getRows:()=>rows,setRows:value=>{rows=value;},save(){}});
 const key='group:55555';
 const first={...payload('early'),message_type:'group',group_id:'55555'};
 const last={...payload('late'),message_type:'group',group_id:'55555',user_id:'33333',sender:{nickname:'乙'}};
 inbox.capture(first,{...scope,key});inbox.capture(last,{...scope,key});
 const {payload:frame}=inbox.batches(()=>true)[0];
 for(const input of [frame,{...frame,_bridgeLedgerRows:undefined}]){
  const reviewed=prepareUnreadReview(input);
  assert.equal(reviewed._bridgeReviewMultipleSpeakers,true);
  assert.equal(reviewed._bridgeMemoryUserText,'');
  assert.equal(reviewed._bridgeMediaUserText,'');
  assert.deepEqual(reviewed.message.filter(s=>s.data._bridgeEvent).map(s=>s.data.text.match(/（(\d+)）/)[1]),['11111','33333']);
 }
 assert.deepEqual(frame._bridgeLedgerRows.map(r=>[r.speakerId,r.messageId]),[['11111','early'],['33333','late']]);
});
