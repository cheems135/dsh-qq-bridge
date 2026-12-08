import {explainFailure,failureFacts} from '../failure-expression.js';
import {recipientIdentity} from '../contact-policy.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createImageStudio} from '../image-studio.js';
const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
function extract(name,deps){const start=source.search(new RegExp('^  (?:async )?function '+name+'\\(','m'));for(let end=source.indexOf('}',start);end>=0;end=source.indexOf('}',end+1)){let fn;try{fn=Function(...Object.keys(deps),'return ('+source.slice(start,end+1)+');');}catch(e){if(e instanceof SyntaxError)continue;throw e;}return fn(...Object.values(deps));}throw Error('Missing function '+name);}
test('image correction receives the full review and previous draft without submitting an image',async()=>{
 const scene='她穿着浅色短裙坐在客厅木桌旁，桌面放着一本翻开的书和一杯温水，手指轻轻搭在书页边缘。房间里的书架、窗帘与台灯构成完整背景，近处镜头呈现自然神态和衣服的布料纹理，画面保持连贯的空间关系。';
 const issues=['当前应为夜间人工照明。'.repeat(30),'用户要求短裙，不应强制恢复日程原服装。'],drafts=[];let reviews=0,submissions=0;
 const studio=createImageStudio({getConfig:()=>({promptLanguage:'zh'}),visualPlan:()=>({humanRequest:'夏日短裙风格',prompt:'模型原稿误写为阳光街道午后',styleTags:['anime'],lifeContext:{location:'室内',outfit:'开衫'}}),fetchImpl:()=>{submissions++;throw Error('No paid generation in this test');},ask:async(system,input)=>{
  if(system.startsWith('【图像细节核对】'))return JSON.stringify(++reviews===1?{ok:false,missing:issues}:{ok:true,missing:[]});
  drafts.push(JSON.parse(input));return JSON.stringify({prompt:scene,style:'二维二次元插画。'});
 }});
 await studio.prepare('夏日短裙风格');assert.equal(drafts.length,2);assert.deepEqual(drafts[1].repairFeedback.issues,issues);assert.equal(drafts[1].repairFeedback.previousPrompt,scene);assert.match(drafts[1].repairFeedback.instruction,/earlier model draft/);assert.equal(submissions,0);
});
test('media failure uses the bound recipient for drafting and fact review across private and group replies',async()=>{
 const settings={owners:['12345'],userNotes:{'12345':'号主备注','54321':'普通联系人备注'}};
 const card='虚构完整角色卡。'.repeat(60)+'卡片结尾标记';
 for(const [kind,id] of [['private','12345'],['private','54321'],['group','12345']]){
  const chat={kind,key:kind+':'+id,chatId:id,auditId:'audit',isOwner:true};
  const task={id:'t',kind:'image',status:'failed',accountId:'a',auditId:'audit',error:'提示词核对未通过，尚未调用生图接口',failureContextPending:true};
  const queued=[],calls=[],reply='刚才那张没开始画，提示词里的白天和现在夜里撞上了';
  const deps={explainFailure,failureFacts,recipientIdentity,settings,featureState:{generation:0},conversationScope:()=> 'scope',
   activePersona:()=>({id:'p',prompt:card}),personaPromptText:p=>p.prompt,auditById:()=>({userWords:'发一张照片'}),
   operationContext:()=>[{role:'user',text:'我想要夜景'}],askModel:async(rule,input,...args)=>{calls.push({rule,input:JSON.parse(input),args});return JSON.stringify({stage:'failed',text:reply});},
   effectiveModel:()=>({}),stopped:false,accountPaused:false,personaContextIdentity:()=> 'v',
   queueOutgoing:(c,segments)=>{queued.push({c,segments});return 'queued';},saveFeatures:()=>{}};
  await extract('explainMediaFailure',deps)(chat,task);
  assert.equal(calls.length,2);assert.equal(queued.length,1);
  for(const {rule,input,args} of calls){
   assert.ok(rule.includes(recipientIdentity(chat.key,settings)),kind+': verify bound contact scope');
   if(kind==='group')assert.doesNotMatch(rule,/号主备注|普通联系人备注|QQ ID=12345/);
   assert.equal(input.request,'发一张照片');assert.equal(input.error,task.error);assert.equal(input.stage,'failed');
   assert.deepEqual(input.recent,[{role:'user',text:'我想要夜景'}]);assert.equal(args[0],400);assert.equal(args[3],true);
  }
  assert.equal(calls[0].input.personaStyle,card);assert.match(calls[1].rule,/失败说明事实校对/);assert.equal(calls[1].input.draft,reply);
  assert.deepEqual(queued[0].segments,[{type:'text',data:{text:reply}}]);assert.equal(queued[0].c.mediaCaptionHandled,true);
  assert.equal(task.noticeDeliveryId,'queued');assert.equal(task.failureContextPending,true);
 }
});
test('media failure explanation does not leak into a replaced conversation',async()=>{
 let scope='old',sent=0;const deps={explainFailure,failureFacts,recipientIdentity,settings:{},featureState:{generation:0},conversationScope:()=>scope,activePersona:()=>({}),calendarSafeText:String,personaPromptText:()=>'',auditById:()=>({}),operationContext:()=>[],askModel:async()=>{scope='new';return '失败说明';},effectiveModel:()=>({}),stopped:false,accountPaused:false,queueOutgoing:()=>{sent++;}};
 await extract('explainMediaFailure',deps)({key:'group:123'},{error:'failed'});assert.equal(sent,0);
});

test('a known QQ result arriving during an unknown-result notice suppresses the stale notice',async()=>{
  const task={kind:'image',status:'unknown',failureContextPending:true};
  let queued=0;
  const deps={explainFailure,failureFacts,recipientIdentity,settings:{},featureState:{},conversationScope:()=> 'same',activePersona:()=>({}),calendarSafeText:String,personaPromptText:()=>'',auditById:()=>({}),operationContext:()=>[],askModel:async()=>{task.status='sent';return JSON.stringify({stage:'unknown',text:'还在等结果。'});},effectiveModel:()=>({}),stopped:false,accountPaused:false,queueOutgoing:()=>{queued++;},saveFeatures:()=>{}};
  await extract('explainMediaFailure',deps)({key:'private:123'},task);
  assert.equal(queued,0);
});

test('a failure notice started for the owner cannot reach the same account after it is unbound',async()=>{
 const task={kind:'image',status:'unknown'},settings={owners:['12345']};
 let calls=0,queued=0;
 const deps={explainFailure,failureFacts,recipientIdentity,settings,featureState:{},conversationScope:()=> 'same',activePersona:()=>({}),personaPromptText:()=>'',auditById:()=>({}),operationContext:()=>[],
  askModel:async()=>{calls++;settings.owners=[];return JSON.stringify({stage:'unknown',text:'还在等结果。'});},
  effectiveModel:()=>({}),stopped:false,accountPaused:false,queueOutgoing:()=>{queued++;},saveFeatures:()=>{}};
 await extract('explainMediaFailure',deps)({key:'private:12345'},task);
 assert.equal(calls,1);assert.equal(queued,0);
});
