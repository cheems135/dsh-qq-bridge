import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeInitiativeFocus,parseInitiativeDecision,decideInitiative} from '../api-initiative.js';
import {createLocalInitiative} from '../local-initiative.js';
import {localInteractionInstruction,localMoodInstruction} from '../local-chat-context.js';
import {INTERACTION_ASSESSMENT_RULE} from '../interaction-continuity.js';
import {PROJECT_DECISION_RULE} from '../project-loop.js';
import {createLocalAgent,finalText} from '../local-agent.js';

const choice='explore@private:12345';
const focus={thoughtId:'thought:known'};
const newFocus={topic:'雨天照片里的高光',why:'想比较留白和反光的效果',sourceIds:['out:12'],horizon:'project'};
const review={projectReviews:[{thoughtId:'thought:known',attemptId:'attempt:known',resultId:'result:known',change:'这次对比让我更喜欢保留暗部',next:'换一张已有照片再试'}]};
const api=value=>JSON.stringify({action:choice,text:'比较已有两张照片',intent:'弄清反光怎样影响视觉重心',focus,...value});

function localFixture(response,{requireFocus=true,chatEnabled=true,activitiesEnabled=true,assess,act}={}){
 const now=Date.parse('2026-11-30T13:00:00+08:00'),states={},calls=[],acts=[],assessments=[],deliveries=[],records=[];
 let current={allowed:true,id:'local-focus',signature:'scope-1',day:'2026-11-30',key:'private:12345',accountId:'a',personaId:'p',clock:'13:00',lastIncoming:now-2*3600000,persona:'喜欢摄影',memory:'',history:[],recent:[],requireFocus,chatEnabled,activitiesEnabled,activityLimit:3,interactionPrompt:'事实 out:12：实际发出的照片；已有念头 thought:known；已提供 attempt:known/result:known。'};
 let reply=typeof response==='function'?response:async()=>JSON.stringify(response);
 const engine=createLocalInitiative({context:()=>current,now:()=>now,load:id=>states[id]||{},save:(id,s)=>states[id]=structuredClone(s),probe:async()=>({contextWindow:16384,maxOutputTokens:1024,features:{text:{supported:true},json:{supported:true}}}),infer:async request=>{calls.push(request);return reply(request,calls.length);},assess:async request=>{assessments.push(request);if(assess)await assess(request);},act:async request=>{acts.push(request);return act?act(request):true;},deliver:async request=>{deliveries.push(request);return 'mock-delivery';},record:row=>records.push(row)});
 return {engine,states,calls,acts,assessments,deliveries,records,setContext:patch=>current={...current,...patch},setReply:value=>reply=value};
}
const localActivity=extra=>({speak:false,activity:'比较已有两张照片',intent:'弄清反光怎样影响视觉重心',focus,...extra});

test('focus projection accepts both shapes, strips unrelated flags, and makes no semantic authorization claim',()=>{
 assert.deepEqual(normalizeInitiativeFocus({...focus,execute:true,approved:true}),focus);
 assert.deepEqual(normalizeInitiativeFocus({...newFocus,sourceIds:['out:12','out:12'],paymentApproved:true}),newFocus);
 assert.deepEqual(normalizeInitiativeFocus({thoughtId:'thought:unknown-to-host'}),{thoughtId:'thought:unknown-to-host'});
 assert.equal(normalizeInitiativeFocus({thoughtId:'thought:known',topic:'混合形状'}),null);
});

test('malformed, mixed and oversized focus structures are rejected without inventing a self source',()=>{
 for(const invalid of [undefined,null,[],true,'thought:known',{}, {thoughtId:''},{thoughtId:1},{thoughtId:'x'.repeat(201)}, {...newFocus,sourceIds:[]},{...newFocus,sourceIds:['out:12',2]},{...newFocus,sourceIds:Array(9).fill('out:12')},{...newFocus,sourceIds:['x'.repeat(201)]},{...newFocus,horizon:'permanent'},{...newFocus,topic:'x'.repeat(161)},{...newFocus,why:'x'.repeat(221)}, {...newFocus,thoughtId:'thought:known'}]){
  assert.equal(normalizeInitiativeFocus(invalid),null);
  assert.throws(()=>parseInitiativeDecision(api({focus:invalid}),[choice],{requireFocus:true}),/focus/);
 }
});

test('API strict exploration requires explicit intent and a focus, including choice suffixes',()=>{
 for(const action of ['explore',choice,choice+'@reading']){
  assert.deepEqual(parseInitiativeDecision(api({action}),[action],{requireFocus:true}).focus,focus);
  for(const intent of [undefined,'','  ',false])assert.throws(()=>parseInitiativeDecision(api({action,intent}),[action],{requireFocus:true}),/intent/);
 }
});

test('old public, no-memory and non-explore choices remain compatible',()=>{
 const old={action:'explore',text:'原有活动'};assert.equal(parseInitiativeDecision(JSON.stringify(old),['explore']).action,'explore');
 for(const action of ['signature','qzone','chat@private:12345','explore-other'])assert.equal(parseInitiativeDecision(JSON.stringify({action,text:'现有正文'}),[action],{requireFocus:true}).action,action);
 const result=parseInitiativeDecision(api({action:'signature'}),['signature']);assert.deepEqual(result.focus,focus);
 assert.equal(Object.hasOwn(parseInitiativeDecision(api({action:'signature',focus:[]}),['signature']),'focus'),false);
});

test('API none retains project reviews without requiring an activity focus or intent',()=>{
 const result=parseInitiativeDecision(JSON.stringify({action:'none',interactionAssessment:review}),[choice],{requireFocus:true});
 assert.equal(result.action,'none');assert.deepEqual(result.interactionAssessment,review);assert.equal(Object.hasOwn(result,'focus'),false);
});

test('API valid focus uses one inference and shared project instructions appear once',async()=>{
 for(const system of ['按当前资料判断',PROJECT_DECISION_RULE]){
  let calls=0;const result=await decideInitiative({system,input:'真实资料',actions:[choice],requireFocus:true,ask:async prompt=>{calls++;assert.equal(prompt.split(PROJECT_DECISION_RULE).length-1,1);assert.match(prompt,/非空intent/);return api({focus:newFocus});}});
  assert.equal(calls,1);assert.deepEqual(result.decision.focus,newFocus);
 }
});

test('API missing focus gets only the existing one repair, or a quiet decision',async()=>{
 let calls=0;const result=await decideInitiative({system:'',input:'真实资料',actions:[choice],requireFocus:true,ask:async()=>++calls===1?api({focus:undefined}):api({})});
 assert.equal(calls,2);assert.deepEqual(result.decision.focus,focus);
 calls=0;await assert.rejects(decideInitiative({system:'',input:'真实资料',actions:[choice],requireFocus:true,ask:async()=>{calls++;return api({focus:undefined});}}),/focus/);assert.equal(calls,2);
 calls=0;const quiet=await decideInitiative({system:'',input:'真实资料',actions:[choice],requireFocus:true,ask:async()=>++calls===1?api({intent:''}):JSON.stringify({action:'none',interactionAssessment:review})});assert.equal(calls,2);assert.equal(quiet.decision.action,'none');assert.deepEqual(quiet.decision.interactionAssessment,review);
});

test('API state changes during repair prevent returning a stale focused action',async()=>{
 let current=true,calls=0;const result=await decideInitiative({system:'',input:'资料',actions:[choice],requireFocus:true,isCurrent:()=>current,ask:async()=>{if(++calls===1)return api({focus:[]});current=false;return api({});}});
 assert.equal(calls,2);assert.equal(result.cancelled,true);
});

test('local activity passes sanitized focus and explicit intent to host, with one inference and no delivery',async()=>{
 const h=localFixture(localActivity({focus:{...newFocus,execute:true}}));assert.equal((await h.engine.tick()).status,'activity');
 assert.equal(h.calls.length,1);assert.equal(h.acts.length,1);assert.deepEqual(h.acts[0].focus,newFocus);assert.equal(h.acts[0].intent,'弄清反光怎样影响视觉重心');assert.equal(h.deliveries.length,0);
 assert.equal(h.assessments.length,1);assert.equal(h.assessments[0].assessment,undefined);assert.equal(h.records.at(-1).result.decision,'activity');assert.deepEqual(h.records.at(-1).result.focus,newFocus);
});

test('local missing focus or intent is repaired before any act; failure never reaches host',async()=>{
 for(const field of ['focus','intent']){
  let first=true;const h=localFixture(async()=>{if(first){first=false;return JSON.stringify(localActivity({[field]:undefined}));}assert.equal(h.acts.length,0);return JSON.stringify(localActivity({}));});
  assert.equal((await h.engine.tick()).status,'activity');assert.equal(h.calls.length,2);assert.equal(h.acts.length,1);
  const bad=localFixture(localActivity({[field]:undefined}));assert.equal((await bad.engine.tick()).status,'failed');assert.equal(bad.calls.length,2);assert.equal(bad.acts.length,0);assert.equal(bad.assessments.length,0);assert.equal(bad.deliveries.length,0);
 }
});

test('local repair budget stays shared with requested-context followup rather than adding another repair',async()=>{
 let calls=0;
 // Exercise the existing context-reader path; no external tool is invoked.
 const now=Date.parse('2026-11-30T13:00:00+08:00');let acts=0,reads=0;
 const engine=createLocalInitiative({context:()=>({allowed:true,id:'ctx',signature:'s',day:'d',lastIncoming:now-7200000,activitiesEnabled:true,requireFocus:true}),now:()=>now,probe:async()=>({contextWindow:16384,maxOutputTokens:512,features:{text:{supported:true},json:{supported:true}}}),infer:async()=>{calls++;return calls===1?'bad JSON':calls===2?JSON.stringify({speak:false,contextTopics:['memory']}):JSON.stringify(localActivity({focus:null}));},readContext:async()=>{reads++;return {facts:[]};},act:async()=>{acts++;return true;}});
 assert.equal((await engine.tick()).status,'failed');assert.equal(calls,3);assert.equal(reads,1);assert.equal(acts,0);
});

test('local none still reports omitted assessment or provided reviews and never treats thoughtId alone as action',async()=>{
 for(const extra of [{},{interactionAssessment:review},{focus,thoughtId:'thought:known'}]){
  const h=localFixture({speak:false,text:'ignored text',...extra});assert.equal((await h.engine.tick()).status,'quiet');assert.equal(h.calls.length,1);assert.equal(h.assessments.length,1);assert.deepEqual(h.assessments[0].assessment,extra.interactionAssessment);assert.equal(h.acts.length,0);assert.equal(h.deliveries.length,0);assert.equal(h.records.at(-1).result.decision,'none');
 }
});

test('local structurally valid but unknown thought IDs are left for host rejection, not auto-executed',async()=>{
 let execution=0;const h=localFixture(localActivity({focus:{thoughtId:'thought:forged'}}),{act:request=>{assert.equal(request.focus.thoughtId,'thought:forged');if(request.focus.thoughtId!=='thought:known')return false;execution++;return true;}});
 assert.equal((await h.engine.tick()).status,'waiting');assert.equal(execution,0);assert.equal(h.acts.length,1);assert.equal(h.records.at(-1).result.decision,'gated');assert.equal(h.records.at(-1).result.gate,'host-not-admitted');assert.equal(h.deliveries.length,0);
});

test('local distinguishes explicit none from activity and speech gates without leaking focus into text',async()=>{
 const held=localFixture(localActivity({}),{activitiesEnabled:false});assert.equal((await held.engine.tick()).status,'waiting');assert.equal(held.records.at(-1).result.decision,'gated');assert.equal(held.records.at(-1).result.proposedDecision,'activity');assert.equal(held.acts.length,0);
 const speech=localFixture({speak:true,text:'看看这张照片。',focus,intent:'内部资料'},{chatEnabled:false});assert.equal((await speech.engine.tick()).status,'quiet');assert.equal(speech.records.at(-1).result.gate,'speech-held');assert.equal(speech.deliveries.length,0);
 const allowed=localFixture({speak:true,text:'看看这张照片。',focus,intent:'内部资料'});assert.equal((await allowed.engine.tick()).status,'queued');assert.equal(allowed.deliveries[0].text,'看看这张照片。');assert.equal(Object.hasOwn(allowed.deliveries[0],'focus'),false);
});

test('local cancellation during repair or assessment prevents act and send',async()=>{
 let h=localFixture(async(_request,count)=>{if(count===1)return JSON.stringify(localActivity({focus:[]}));h.setContext({signature:'changed'});return JSON.stringify(localActivity({}));});
 assert.equal((await h.engine.tick()).status,'cancelled');assert.equal(h.acts.length,0);assert.equal(h.assessments.length,0);
 h=localFixture(localActivity({}),{assess:()=>h.setContext({signature:'changed'})});assert.equal((await h.engine.tick()).status,'cancelled');assert.equal(h.acts.length,0);assert.equal(h.deliveries.length,0);
});

test('local legacy activities remain compatible when focus requirement is off',async()=>{
 const h=localFixture({speak:false,activity:'原有活动'},{requireFocus:false});assert.equal((await h.engine.tick()).status,'activity');assert.equal(h.calls.length,1);assert.equal(h.acts[0].focus,undefined);assert.equal(h.acts[0].intent,'');
});

test('local instructions share canonical episode, horizon and three-ID review protocol without speaking metadata',async()=>{
 const instruction=localInteractionInstruction();assert.equal(instruction.split(INTERACTION_ASSESSMENT_RULE).length-1,1);assert.equal(instruction.split(PROJECT_DECISION_RULE).length-1,1);assert.match(instruction,/episodeId/);assert.match(instruction,/horizon/);assert.match(instruction,/thoughtId,attemptId,resultId/);assert.match(instruction,/评价是自己的暂时理解，不是新增事实/);assert.match(localMoodInstruction(),/不朗读/);
 const agent=createLocalAgent({model:async()=>JSON.stringify({action:'final',text:'我想再比较一下光线。',focus,intent:'内部意图',interactionAssessment:review})});
 const result=await agent.run({messages:[{role:'user',content:'接着看看'}]});assert.equal(result.text,'我想再比较一下光线。');assert.doesNotMatch(result.text,/thought:|projectReviews|内部意图/);assert.equal(finalText(JSON.stringify({focus,intent:'内部意图',interactionAssessment:review})), '');
});
