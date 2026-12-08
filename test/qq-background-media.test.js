import test from 'node:test';
import {cleanGeneratedReplyDividers} from '../local-reply.js';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {privateImageWork} from '../media-task-lifecycle.js';
import {naturalBubbleParts} from '../chat-bubbles.js';
import {completeMediaReply,imageFirstReply,withdrawsPendingImage} from '../media-intent.js';

test('the character can stop her own pending image by id during ordinary conversation',()=>{
  const c={accountId:'a',personaId:'p',key:'private:1'},own={id:'one',kind:'image',...c,chat:c.key,status:'waiting_service',serviceTaskId:'accepted'};
  const state={mediaTasks:[own,{...own,id:'different',chat:'private:2'},{...own,id:'sent',status:'sent'}]};
  const finish=(task,status)=>{task.status=status;};
  assert.deepEqual(privateImageWork({action:'list'},c,state,finish).tasks.map(x=>x.id),['one']);
  assert.throws(()=>privateImageWork({action:'stop',id:'different'},c,state,finish));
  assert.equal(privateImageWork({action:'stop',id:'one'},c,state,finish).remoteStatus,'accepted');
  assert.equal(own.status,'cancelled');
  assert.deepEqual(privateImageWork({action:'list'},c,state,finish).tasks,[]);
});

for(const isDesktop of [true,false]) test((isDesktop?'desktop':'mobile')+' replies while an image is generated or reviewed and keeps the caption linked',async()=>{
  const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
  const start=source.indexOf('  function sendTextNow(chat, text) {');
  const end=source.indexOf('  /* ---------------- NapCat',start);
  assert.ok(start>=0&&end>start);
  let startImage,finishImage,startInspection,finishInspection;
  const pictureStarted=new Promise(resolve=>{startImage=resolve;});
  const pendingPicture=new Promise(resolve=>{finishImage=resolve;});
  const inspectionStarted=new Promise(resolve=>{startInspection=resolve;});
  const pendingInspection=new Promise(resolve=>{finishInspection=resolve;});
  const audit={status:'completed',userWords:'先告诉我到哪了，然后发图'};
  const output=[],errors=[];
  const chat={key:'group:1',kind:'group',chatId:'1',turnKind:'user',auditId:'audit',mediaIntentHandled:true};
  const live={...chat,sendChain:Promise.resolve()};
  const deps={
    groupStopped:()=>false,markReplyDelivery:()=>{},auditById:()=>audit,stripUnrequestedActions:x=>x,
    recipientDenial:()=>false,wrongOwnerAddress:()=>false,featureState:{generation:0,outbox:[]},settings:{activeAccountId:'a',imagegen:{}},
    completeMediaReply,explicitlyRequestsImage:()=>false,removeDuplicatePassages:x=>x,imageFirstReply,cfg:{plainText:false},
    naturalBubbleParts,cleanGeneratedReplyDividers,companionSettings:()=>({}),
    chats:new Map([['session',live]]),state:{chats:{'group:1':{sessionId:'session'}}},isDesktop,stopped:false,accountPaused:false,
    lifeExecution:null,independentRequestedVoice:()=>false,generationBlocked:()=>false,generationCooldowns:new Map(),
    beginMediaShare:()=>({}),beginMediaTask:()=>({task:{id:'picture-task'}}),recordMediaTask:()=>{},saveFeatures:()=>{},
    beginGeneration:()=>{},endGeneration:()=>{},photoFor:async()=>{startImage();return pendingPicture;},mediaShareCurrent:()=>true,
    reviewImageForQQ:async()=>{startInspection();return pendingInspection;},saveSettings:()=>{},finishMediaTask:()=>{},completeMediaShare:()=>{},setTimeout:fn=>queueMicrotask(fn),
    burstSegments:x=>[{type:'text',data:{text:x}}],stickerMessageGroups:segments=>[segments],
    sendSegments:(actor,segments)=>{
      output.push({after:actor.afterImageId,segments});
      return segments[0].type==='image'?'image-delivery':'text-delivery';
    },
    replyDeliveryFailure:(_actor,error)=>errors.push(error),log:()=>{}
  };
  const persistStart=source.indexOf('  function persistTextBubbles(');
  const persistEnd=source.indexOf('  function outgoingJobDenial(',persistStart);
  const persistDeps={...deps,randomUUID:()=>String(output.length),
    queueOutgoing:(actor,segments)=>{
      const id=String(output.length);
      output.push({segments});
      deps.featureState.outbox.push({id,bubbleBatchId:actor.bubbleBatchId});
      return id;
    },
    saveFeatures:()=>true,logDelivery:()=>{},flushOutbox:()=>{}
  };
  deps.persistTextBubbles=Function(...Object.keys(persistDeps),source.slice(persistStart,persistEnd)+';return persistTextBubbles;')(...Object.values(persistDeps));
  const compile=new Function(...Object.keys(deps),'return ('+source.slice(start,end).trim()+');');
  const send=compile(...Object.values(deps));
  const caption='这是生成好的图。\n- 窗台边是一杯茶';
  const media=send(live,'[即时回复]我已经收到啦。\n[图:窗台]\n'+caption);
  await Promise.race([pictureStarted,new Promise((_,reject)=>setTimeout(()=>reject(Error('image task not started')),1000))]);
  await send({...chat},'这是一条新消息的回复。');
  assert.deepEqual(output.map(x=>x.segments[0].data.text),['我已经收到啦。','这是一条新消息的回复。']);
  finishImage('test.png');
  await inspectionStarted;
  await send({...chat},'自检期间也能回消息。');
  assert.equal(output.length,3);
  finishInspection({status:'passed'});
  await media;
  assert.deepEqual(errors,[]);
  assert.equal(output[3].segments[0].type,'image');
  assert.equal(output[4].after,'image-delivery');
  assert.equal(output[4].segments[0].data.text,caption);
});

test('withdrawing a private picture only affects its own live task or unsent queue entry',()=>{
  const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
  const start=source.indexOf('  function withdrawPendingPrivateImages(');
  const end=source.indexOf('\n  }',start)+4;
  const active={id:'picture',chat:'private:1',kind:'image',accountId:'a',personaId:'p',status:'waiting_service',auditId:'audit'};
  const tasks=[active,...[
    {id:'voice',kind:'voice'},{id:'contact',chat:'private:2'},{id:'persona',personaId:'q'},
    {id:'account',accountId:'b'},{id:'sent',status:'sent'},
    {id:'queued',status:'queued',deliveryId:'unsent'},{id:'sending',status:'queued',deliveryId:'in-flight'},
  ].map(overrides=>({...active,...overrides}))];
  const deps={featureState:{mediaTasks:tasks,outbox:[{id:'unsent',status:'queued'},{id:'in-flight',status:'sending'}]},
    settings:{activeAccountId:'a'},activePersona:()=>({id:'p'}),auditById:()=>({userWords:'给它画张工牌，职位写叫早诈骗犯。'}),
    withdrawsPendingImage,finishMediaTask:(task,status)=>{task.status=status;}};
  const withdraw=Function(...Object.keys(deps),source.slice(start,end)+';return withdrawPendingPrivateImages;')(...Object.values(deps));
  for(const words of ['离谱，你说它领不领全勤奖。','报表先别做了。','它说“工牌先别做了”。','别在工牌上画眼睛。'])withdraw(active.chat,words);
  assert(tasks.every(t=>t.status!=='cancelled'));
  withdraw(active.chat,'等会儿，工牌先别做了，我要把它开除。');
  assert.deepEqual(tasks.filter(t=>t.status==='cancelled').map(t=>t.id),['picture','queued']);
  assert(withdrawsPendingImage('先别继续画了，我要把它开除。'));
});
