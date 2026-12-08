import {scheduledChatHeld} from '../schedule-continuity.js';
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {randomUUID} from 'node:crypto';
import {qqParagraphGroups} from '../qq-reliability.js';
import {stripUnrequestedActions} from '../dialogue-only.js';
import {signatureAvailable,claimSignature,signatureGate,claimSignatureAttempt,signatureRepeatsTheme,signatureOwnerRequested,claimSpaceComment,proactiveDenial,reserveProactive} from '../social-pacing.js';import {claimSpaceOffer} from '../qzone-policy.js';import {createQzoneService} from '../qzone-service.js';import {initiativePolicy,selectInitiative} from '../api-initiative.js';
import {deliveryCommitmentId} from '../commitments.js';
const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');function extract(name,deps={}){const start=source.search(new RegExp('^  (?:async )?function '+name+'\\(','m'));assert(start>=0);for(let end=source.indexOf('}',start);end>=0;end=source.indexOf('}',end+1)){let fn;try{fn=Function(...Object.keys(deps),'return ('+source.slice(start,end+1)+');');}catch(e){if(e instanceof SyntaxError)continue;throw e;}return fn(...Object.values(deps));}throw Error(name);}
test('automatic signature shares one Shanghai-day attempt across personas and restarts, despite unrestricted config',()=>{
 const rows=[],now=Date.parse('2026-11-06T15:59:00Z');claimSignature(rows,'a',now);const restored=structuredClone(rows);assert.equal(signatureAvailable(restored,'a',now),false);assert.throws(()=>claimSignature(restored,'a',now),/今天已尝试/);assert(signatureAvailable(restored,'a',now+120000));assert(signatureAvailable(restored,'b',now));
 // 候选筛选层仍按配置放行；每日一次与六小时间隔由宿主的 signatureGate 负责。
 assert.deepEqual(selectInitiative([{action:'signature'}],{counts:{signature:1}},initiativePolicy({},true),{now}),{action:'signature'});assert(selectInitiative([{action:'signature'}],{counts:{signature:1}},initiativePolicy({},true),{now,manual:true}));
});
test('new topics can follow unanswered contact immediately; duplicate content and nudges cannot',()=>{
 const rows=[],at=Date.now(),job={initiative:true,accountId:'a',personaId:'p',chat:'private:1',proactiveEpisode:'one',segments:[{type:'text',data:{text:'刚看到一只会开门的猫'}}]};reserveProactive(job,rows,at-100,at);
 assert.equal(proactiveDenial(job,rows,0,at+10),'');
 assert.match(proactiveDenial({...job,proactiveEpisode:'two'},rows,0,at+100),/相同内容/);
 assert.equal(proactiveDenial({...job,proactiveEpisode:'two',segments:[{type:'text',data:{text:'画好了，这次尝试了水彩背景'}}]},rows,0,at+100),'');
 assert.match(proactiveDenial({...job,proactiveEpisode:'two',segments:[{type:'text',data:{text:'怎么不回我呀'}}]},rows,0,at+100),/催促/);
 assert.equal(proactiveDenial({...job,proactiveEpisode:'two',segments:undefined},rows,0,at+100),'');
 for(const change of [{initiative:false},{manualInitiative:true},{accountId:'b'},{personaId:'other'},{chat:'group:2'}])assert.equal(proactiveDenial({...job,proactiveEpisode:'two',...change},rows,0,at+1),'');
});
test('actual space writer permits only one proactive comment/reply attempt per visit, retains dedup, and leaves explicit requests available',async()=>{
 const offers=[],c={accountId:'a',personaId:'p',meta:{kind:'proactive',qzoneVisitToken:'t'}},scope=JSON.stringify(['a','p']);claimSpaceOffer(offers,{accountId:'a',personaId:'p',token:'t'});let posts=0,saved;
 const state={entries:[],comments:[],posts:[{scope,uin:'12345678',tid:'postABC'}]};
 const service=createQzoneService({storage:{read:()=>state,write:v=>saved=structuredClone(v)},getAuth:async()=>({uin:'12345678',gtk:123,cookie:'uin=12345678; skey=MOCK'}),beforeWrite:(row,c)=>claimSpaceComment(offers,c,row),fetchImpl:async()=>{posts++;return Response.json({code:0,data:{commentid:'commentABC'}});}});
 const first=await service.publish({text:'这一点挺有意思',target:{uin:'12345678',tid:'postABC'},comment:true},c);assert(first.ok);assert.equal(posts,1);
 const duplicate=await service.publish({text:'这一点挺有意思',target:{uin:'12345678',tid:'postABC'},comment:true},c);assert.equal(duplicate.duplicate,true);assert.equal(posts,1);
 await assert.rejects(service.publish({text:'另一条不同的评论',target:{uin:'12345678',tid:'postABC'},comment:true},c),/已尝试一条/);assert.equal(posts,1);
 assert.throws(()=>claimSpaceComment(structuredClone(offers),c,{id:'another',kind:'reply'}),/已尝试一条/);
 const manual=await service.publish({text:'本人明确要求回复',target:{uin:'12345678',tid:'postABC'},comment:true},{...c,meta:{kind:'user'}});assert(manual.ok);assert.equal(posts,2);assert(saved.entries.length>=2);
});
test('actual signature path records one automatic attempt per day and still honours an owner request',async()=>{
 const featureState={},settings={activeAccountId:'a'};let calls=0,saves=0;const fn=extract('setSignature',{readSelfProfile:Object.assign(async()=>({}),{invalidate:()=>{}}),autonomyConfig:()=>({unrestricted:false}),featureState,settings,autonomyState:()=>({counts:{signature:0}}),claimSignature,signatureGate,claimSignatureAttempt,signatureRepeatsTheme,signatureOwnerRequested,saveFeatures:()=>{saves++;return true;},socialOperation:async()=>({exec:{},context:{}}),beginQqAction:()=>({}),lastSelfId:'12345',textHash:v=>v,request:async name=>{calls++;return name==='get_stranger_info'?{signature:'hello'}:{};},log:()=>{},finishQqAction:(_e,r)=>r,executionRuntime:{finish:()=>{}},calendarSafeText:v=>v});
 await fn('hello');assert.equal(calls,2);assert.equal(featureState.signatureAttempts.length,1);assert.equal(featureState.signatureAttempts[0].text,'hello');
 // A second automatic rewrite on the same day is refused before anything is dispatched.
 await assert.rejects(fn('other'),/今天已经自动提交过一次签名/);assert.equal(calls,2);assert.equal(featureState.signatureAttempts.length,1);
 // A model proposal inside an ordinary turn is still automatic.
 await assert.rejects(fn('other again',{automatic:true,context:{meta:{kind:'proactive',userWords:'我们今天聊得挺开心'}}}),/今天已经自动提交过一次签名/);assert.equal(calls,2);
 // The owner asking in his own words, or a manual operation, goes around the cadence.
 await fn('owner words',{automatic:true,context:{meta:{kind:'proactive',userWords:'帮我把签名改成这句'}}});assert.equal(calls,4);
 // A plain chat turn without the owner's words is still the model's own proposal.
 await assert.rejects(fn('chat proposal',{context:{meta:{kind:'user',userWords:'今天天气不错'}}}),/今天已经自动提交过一次签名/);assert.equal(calls,4);
 await fn('panel',{context:{meta:{kind:'user',panel:true,userWords:'面板直接操作'}}});assert.equal(calls,6);
 await fn('owner asks',{manual:true});assert.equal(calls,8);
 assert.equal(featureState.signatureAttempts.length,1);
});
test('automatic signature skips a rewrite of a recent theme before it reaches the platform',async()=>{
 const past='夜里脑子泡在水里，咕噜咕噜冒上来的都是奇奇怪怪的念头～',featureState={},settings={activeAccountId:'a'};let calls=0;
 const fn=extract('setSignature',{readSelfProfile:Object.assign(async()=>({}),{invalidate:()=>{}}),autonomyConfig:()=>({unrestricted:true}),featureState,settings,autonomyState:()=>({counts:{signature:0},log:[{action:'signature',text:past}]}),claimSignature,signatureGate,claimSignatureAttempt,signatureRepeatsTheme,signatureOwnerRequested,saveFeatures:()=>true,socialOperation:async()=>({exec:{},context:{}}),beginQqAction:()=>({}),lastSelfId:'12345',textHash:v=>v,request:async()=>{calls++;return {};},log:()=>{},finishQqAction:(_e,r)=>r,executionRuntime:{finish:()=>{}},calendarSafeText:v=>v});
 const repeated=await fn('晚上脑子咕噜咕噜冒泡泡，冒出来全是乱七八糟的念头～');
 assert.equal(repeated.status,'skipped');assert.equal(calls,0);assert.equal(featureState.signatureAttempts.length,0);
 await fn('蓝胖鱼今天也没游远，就在零食柜边上转悠～');assert.equal(calls,2);
});
test('signature cadence keeps one automatic write a day, six hours apart, per account',()=>{
 const at=Date.parse('2026-12-01T22:00:00+08:00'),rows=[];
 assert.deepEqual(signatureGate(rows,'a',at),{ok:true,reason:''});
 claimSignatureAttempt(rows,'a',at,{text:'夜里脑子泡在水里'});
 assert.match(signatureGate(rows,'a',at+60000).reason,/今天已经自动提交过一次签名/);
 assert.equal(signatureGate(rows,'b',at+60000).ok,true);
 // The next day arrives before the gap does, so the gap is what still blocks it.
 assert.match(signatureGate(rows,'a',at+5*3600000).reason,/不到6小时/);
 assert.equal(signatureGate(rows,'a',at+7*3600000).ok,true);
 assert.throws(()=>claimSignatureAttempt(rows,'a',at+60000,{text:'x'}),/今天已经自动提交过一次签名/);
});
test('signature theme comparison only flags a rewritten thought and never a short line',()=>{
 const past='夜里脑子泡在水里，咕噜咕噜冒上来的都是奇奇怪怪的念头～';
 assert.equal(signatureRepeatsTheme('晚上脑子咕噜咕噜冒泡泡，冒出来全是乱七八糟的念头～',[past]),true);
 assert.equal(signatureRepeatsTheme('蓝胖鱼今天也没游远，就在零食柜边上转悠～',[past]),false);
 assert.equal(signatureRepeatsTheme('晚安',[past]),false);
 assert.equal(signatureRepeatsTheme('夜里脑子泡在水里',[]),false);
});
test('only the owner asking for a signature change counts as an instruction',()=>{
 assert.equal(signatureOwnerRequested('帮我把签名改成这句'),true);
 assert.equal(signatureOwnerRequested('把个性签名换一下'),true);
 assert.equal(signatureOwnerRequested('我们今天聊得挺开心'),false);
 assert.equal(signatureOwnerRequested(''),false);
 // A refusal or a question about the current value is not an instruction.
 assert.equal(signatureOwnerRequested('别改个性签名'),false);
 assert.equal(signatureOwnerRequested('个性签名现在是什么'),false);
 assert.equal(signatureOwnerRequested('签名怎么改'),false);
 // Somebody else's request, a past event and a question about what happened are not instructions either.
 assert.equal(signatureOwnerRequested('他让我换签名'),false);
 assert.equal(signatureOwnerRequested('我昨天换了签名'),false);
 assert.equal(signatureOwnerRequested('你刚才改签名了吗'),false);
 assert.equal(signatureOwnerRequested('我让你把签名改一下'),true);
 // A discussion about how or what to change is not an instruction.
 assert.equal(signatureOwnerRequested('把签名换成什么比较好？'),false);
 assert.equal(signatureOwnerRequested('改签名需要先去哪里操作？'),false);
 // The signature text itself may contain anything, and must not decide the request.
 assert.equal(signatureOwnerRequested('把签名改成『今天先别换头像』'),true);
 assert.equal(signatureOwnerRequested('今天怎么这么冷，把签名改成『先睡一觉』'),true);
 // Asking about the ability, giving an example or stating an unmet condition is not a request.
 assert.equal(signatureOwnerRequested('你能改签名吗，还是只能读取？'),false);
 assert.equal(signatureOwnerRequested('我只是举例：把签名改成『先睡一觉』。'),false);
 assert.equal(signatureOwnerRequested('如果明天下雨就换签名'),false);
 assert.equal(signatureOwnerRequested('如果可以的话，把签名改成『先睡一觉』'),true);
 // A condition or an example may sit in another clause; the turn is still not a request.
 assert.equal(signatureOwnerRequested('如果明天下雨，把签名改成『先睡一觉』。'),false);
 assert.equal(signatureOwnerRequested('比如说，把签名改成『先睡一觉』，这只是个例子。'),false);
 assert.equal(signatureOwnerRequested('请问 QQ 支持把签名改成两行吗？'),false);
 // A hedge word inside a real condition does not make it a request.
 assert.equal(signatureOwnerRequested('如果能收到退款，把签名改成『事情解决了』。'),false);
 assert.equal(signatureOwnerRequested('如果可以提前下班，把签名改成『终于能休息了』。'),false);
 // A request to wait first, or to hold back afterwards, is not a request for this turn.
 assert.equal(signatureOwnerRequested('等退款到账后，再把签名改成『事情解决了』。'),false);
 assert.equal(signatureOwnerRequested('把签名改成『事情解决了』，先别执行，等我确认。'),false);
});
test('actual QQ queue preserves image/caption parts, allows a new topic but blocks repeated nagging, and never throttles normal requested replies',()=>{
 const featureState={outbox:[],proactiveContacts:[]},settings={activeAccountId:'a'},time=Date.now();let incoming=time-1000;
 const fn=extract('queueOutgoing',{scheduledChatHeld,qqParagraphGroups,stripUnrequestedActions,featureState,settings,lifeExecution:null,calendarMeta:()=>({}),activePersona:()=>({id:'p'}),deliveryScopeCurrent:()=>true,personaContextIdentity:()=> 'p',cleanOutgoingText:v=>v,calendarSafeText:v=>v,groupStopped:()=>false,auditById:()=>null,noteDeliveryIssue:()=>{},recipientDenial:()=>'',recordsAllowed:()=>true,wrongOwnerAddress:()=>false,privateInitiativeAllowed:()=>true,randomUUID,deliveryCommitmentId,deliveryFingerprint:s=>JSON.stringify(s),stopped:false,accountPaused:false,existingDelivery:()=>null,proactiveCheck:j=>proactiveDenial(j,featureState.proactiveContacts,incoming),reserveProactive,proactiveIncoming:()=>incoming,log:()=>{},saveFeatures:()=>true,logDelivery:()=>{},flushOutbox:()=>{}});
 const chat={key:'private:12345',kind:'private',chatId:'12345',turnKind:'proactive',contactEpisode:'one'};
 assert(fn(chat,[{type:'image',data:{file:'test.png'}}]));assert(fn(chat,[{type:'text',data:{text:'看这个细节（微笑）'}}]));assert.equal(fn({...chat,contactEpisode:'two'},[{type:'text',data:{text:'怎么不回我呀'}}]),null);assert(fn({...chat,turnKind:'user',contactEpisode:'user'},[{type:'text',data:{text:'正常回复'}}]));assert.equal(featureState.outbox.length,3);assert(fn({...chat,contactEpisode:'new-topic'},[{type:'text',data:{text:'我刚画完，想给你看看新的背景'}}]));assert.equal(featureState.outbox[1].segments[0].data.text,'看这个细节');assert(featureState.outbox[1].notBefore-featureState.outbox[0].notBefore>=3000);
 assert.equal(fn({...chat,contactEpisode:'scheduled',lifeJobId:'trusted-job'},[{type:'text',data:{text:'本轮日程真实取得的感想'}}]),null);assert.equal(featureState.outbox.length,4);
});

test('quiet private pacing survives reservation and blocks more notifications across personas until the interval ends',()=>{
 const at=Date.parse('2026-11-19T15:10:00+08:00'),rows=[];
 const job={id:'first',initiative:true,accountId:'a',personaId:'p',chat:'private:1',proactiveEpisode:'first-turn',segments:[{type:'text',data:{text:'想到你了'}}]};
 const last=at-31*60_000;
 assert.match(proactiveDenial(job,rows,at-10*60_000,at,60),/刚聊过/);
 assert.equal(proactiveDenial(job,rows,last,at,60),'');
 reserveProactive(job,rows,last,at);
 const restored=structuredClone(rows);
 assert.equal(proactiveDenial(job,restored,last,at+500,60),'');
 assert.match(proactiveDenial({...job,id:'next-bubble'},restored,last,at+1000,60),/一个通知/);
 assert.match(proactiveDenial(job,restored,at+300,at+500,60),/一个通知/);
 const fresh={...job,id:'another',chat:'private:2',personaId:'p2',proactiveEpisode:'another-turn'};
 assert.match(proactiveDenial(fresh,restored,last,at+59*60_000,60),/间隔/);
 assert.equal(proactiveDenial(fresh,restored,last,at+60*60_000,60),'');
 for(const change of [{initiative:false},{manualInitiative:true},{commitmentId:'requested'},{accountId:'b'},{chat:'group:2'}]){
   assert.equal(proactiveDenial({...fresh,...change},restored,last,at+1000,60),'');
 }
});
