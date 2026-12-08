import test from 'node:test';
import assert from 'node:assert/strict';
import {initiativeState,initiativeAllowed} from '../initiative-state.js';
import {initiativePolicy,selectInitiative,parseInitiativeDecision,initiativeMoodRhythm} from '../api-initiative.js';
const now=Date.parse('2026-11-30T12:00:00+08:00');
const config={...initiativePolicy({maxPerDay:{chats:3}}),enabled:true,wakeStart:0,wakeEnd:24,gapJitterPercent:0};

test('private activity counts survive normalization and JSON reload, resetting only next day',()=>{
 const day=initiativeState({},now).day;
 const original={day,counts:{chats:2,activities:3},actions:{explore:{lastAt:now-1}}};
 const restored=initiativeState(JSON.parse(JSON.stringify(original)),now);
 assert.equal(restored.counts.activities,3);assert.equal(restored.counts.chats,2);
 assert.equal(initiativeState(restored,now+86400000).counts.activities,0);
 assert.equal(initiativeState(restored,now+86400000).counts.chats,0);
 assert.equal(selectInitiative([{action:'explore'}],restored,config,{now}),null);
});

test('private activity admission does not spend chat budget or reset its cooldown',()=>{
 const state=initiativeState({},now);state.counts.activities=1;state.actions.explore={lastAt:now-1000};
 assert.equal(initiativeAllowed(config,state,{kind:'chats',now}),true);
 assert.equal(initiativeAllowed(config,state,{kind:'activities',now}),false);
 state.counts.chats=3;state.actions={};
 assert.equal(selectInitiative([{action:'chat'},{action:'explore'}],state,config,{now}).action,'explore');
});

test('a current interest outranks an unused feature; elapsed feature age supplies no curiosity',()=>{
 const candidate={action:'explore',interest:{active:1}};
 const state={counts:{},actions:{explore:{lastAt:now-2*3600000},chat:{lastAt:now-24*3600000}}};
 assert.equal(selectInitiative([{action:'chat'},candidate],state,config,{now}),candidate);
});

test('a low mood changes the proactive rhythm, lowers the daily budget and silences chat for the tick',()=>{
 const low={score:45,dims:{sad:12},updatedAt:now},veryLow={score:38,dims:{sad:25,worry:20},updatedAt:now},neutral={score:65,dims:{},updatedAt:now};
 assert.equal(initiativeMoodRhythm(neutral,{now}),null);
 assert.ok(initiativeMoodRhythm(low,{now}).low>0.5);
 assert.equal(initiativeMoodRhythm(veryLow,{now}).blockChat,true);
 // a low mood enlarges the pause even when the configured gap already passed
 const state={counts:{},actions:{chat:{lastAt:now-50*60000}},log:[]};
 assert.equal(selectInitiative([{action:'chat'}],state,config,{now,mood:low}),null);
 assert.equal(selectInitiative([{action:'chat'}],state,config,{now,mood:neutral}).action,'chat');
 assert.equal(selectInitiative([{action:'chat'}],{counts:{},actions:{chat:{lastAt:now-80*60000}}},config,{now,mood:low}).action,'chat');
 // the daily budget shrinks with the mood
 assert.equal(selectInitiative([{action:'chat'}],{counts:{chats:2},actions:{}},config,{now,mood:low}),null);
 assert.equal(selectInitiative([{action:'chat'}],{counts:{chats:1},actions:{}},config,{now,mood:low}).action,'chat');
 assert.equal(selectInitiative([{action:'chat'}],{counts:{chats:2},actions:{}},config,{now,mood:neutral}).action,'chat');
 // a very low mood removes chat-type candidates, but never a manual request
 assert.equal(selectInitiative([{action:'chat'}],{counts:{},actions:{}},config,{now,mood:veryLow}),null);
 assert.equal(selectInitiative([{action:'explore'}],{counts:{},actions:{}},config,{now,mood:veryLow}).action,'explore');
 assert.equal(selectInitiative([{action:'chat'}],{counts:{},actions:{chat:{lastAt:now-1000}}},config,{now,mood:veryLow,manual:true}).action,'chat');
});
test('none preserves optional state while intention remains separate from the selected tool',()=>{
 const interactionAssessment={reaction:{sourceIds:['in:1'],appraisal:'先研究自己的问题',feeling:'好奇',status:'open'}};
 const decision=parseInitiativeDecision(JSON.stringify({action:'none',intent:'弄清照片光线',interactionAssessment}),['explore']);
 assert.equal(decision.action,'none');assert.equal(decision.intent,'弄清照片光线');assert.deepEqual(decision.interactionAssessment,interactionAssessment);
});
