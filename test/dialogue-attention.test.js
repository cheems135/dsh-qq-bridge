import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {conversationStep,conversationHint,requestedPauseActive} from '../conversation-care.js';

// Run the same enrichment used by admit() and handleLocalChatTurn(). Leave
// delivery and memory empty except for the facts this fixture explicitly sets.
const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
const definition=source.slice(source.indexOf('  function enrichConversation('),source.indexOf('  let installedMediaRuntime='));
function fixture(kind){
  const key=kind+':sample',chat={kind,key,sessionId:'session'},states={},timers=[];
  const live={inboundVersion:4},audit={chat:key,status:'queued'};
  const noop=()=>{},empty=()=>'',deps={
    settings:{companion:{enabled:true}},featureState:{audits:[audit]},memories:{},chats:new Map([['session',live]]),
    conversationStep,conversationHint,conversationStates:()=>states,companionSettings:()=>({}),
    conversationTimingHint:empty,sleepAwarenessHint:empty,interactionFor:noop,persistInteractionFacts:noop,interactionBundlePrompt:empty,
    qqFileTransfer:{list:()=>({files:[]})},qqReadScope:noop,toolActorIsOwner:()=>false,
    captureDirectiveEvent:noop,directiveHint:empty,groupTaskContext:empty,segmentsOf:()=>[],
    memoryHub:{continuity:()=> '仅在本对话可见的记忆'},hubMeta:noop,operationContext:()=>[],briefExpression:empty,
    activePersona:()=>({id:'p'}),recordsAllowed:()=>true,soulFor:()=>({mood:{turns:0}}),
    personaMood:(_core,_meta,mood)=>mood,consumeMoodHint:mood=>({state:mood}),saveFeatures:noop,
    clearSilenceTimer:()=>timers.push('silence'),clearAfterTimer:()=>timers.push('after')
  };
  const enrich=Function(...Object.keys(deps),'return ('+definition.trim()+');')(...Object.values(deps));
  function turn(words,native=true){
    const userPart={type:'text',text:words},content=[userPart];
    enrich(chat,{_bridgeMemoryUserText:words},content,words,native);
    assert.ok(content.includes(userPart));
    assert.ok(content.some(part=>part._bridgeContext==='continuity'));
    return content;
  }
  return {turn,states,key,live,audit,timers,featureState:deps.featureState};
}

test('a queued media notice still gives the next private conversation one scoped receipt',()=>{
  const h=fixture('private');
  const recent={kind:'image',status:'unknown',at:Date.now(),chat:h.key,personaId:'p',accountId:'',failureContextPending:true,noticeDeliveryId:'queued'};
  const others=[{...recent,chat:'private:someone-else'},{...recent,personaId:'other'},{...recent,accountId:'other'},{...recent,status:'sent'},{...recent,at:0}];
  h.featureState.mediaTasks=[...others,recent];
  const find=parts=>parts.find(part=>part.text.includes('【上一条媒体的内部结果】'));
  const receipt=find(h.turn('嗯。')).text;
  assert.match(receipt,/最终结果待核实，不可重复提交/);
  assert.match(receipt,/"noticeQueued":true/);
  assert.doesNotMatch(receipt,/要不要再试|去重试/);
  assert.equal(recent.failureContextPending,false);
  assert.ok(others.every(task=>task.failureContextPending));
  assert.equal(find(h.turn('然后呢')),undefined);
});

test('private chat interprets ordinary turns from the actual dialogue; group guidance still reaches its own context',()=>{
  const h=fixture('private');
  for(const [words,intent] of [['今天我把椅子搬到窗边了','listen'],['你觉得呢？','answer'],['我升职了！','celebrate'],['？','chat'],['好吧','chat']]){
    for(const native of [true,false]){
      const parts=h.turn(words,native);
      assert.equal(parts.conversationIntent,intent,words);
      assert.ok(!parts.some(part=>/【本轮回应】|【本轮相处方式】/.test(part.text)),words);
    }
  }
  assert.ok(fixture('group').turn('今天我把椅子搬到窗边了').some(part=>part.text.includes('【本轮相处方式】')));
});

test('private pauses invalidate queued work and explicit feedback remains in the conversation state',()=>{
  const h=fixture('private');
  assert.equal(h.turn('以后别拿这个开玩笑。').conversationIntent,'boundary');
  assert.equal(h.turn('不是这个意思').conversationIntent,'repair');
  assert.equal(h.audit.status,'superseded');
  assert.equal(h.turn('先别打扰我，等我回来。').conversationIntent,'closing');
  assert.equal(h.live.supersedingVersion,4);
  assert.equal(requestedPauseActive(h.states[h.key]),true);
  assert.deepEqual(h.timers,['silence','after']);
});
