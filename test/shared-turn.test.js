import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {recentSharedTurnHint} from '../operation-context.js';

const scope={key:'private:a',accountId:'account',personaId:'whale',at:5000,words:'好吧'};
const row=(fields={})=>({chat:scope.key,accountId:scope.accountId,personaId:scope.personaId,time:1400,dir:'out',delivery:'sent',...fields});
const tag=(part,more={})=>({id:'sharing',kind:'image',part,...more});
const picture=row({messageId:'p',time:1100,text:'[图片；生成要求：整片森林都是粉色]',shareContext:tag('media',{interest:'我喜欢它把路灯刻歪了那一下'})});
const caption=row({messageId:'c',text:'这盏歪灯像在偷瞄人',shareContext:tag('text')});
const incoming=row({dir:'in',messageId:'incoming',userText:'嗯？',time:2200});
const hint=(rows,options)=>recentSharedTurnHint(rows,{...scope,...options});

test('a delivered picture and its separate caption carry the original reason without inventing the picture or the response',()=>{
 const text=hint([caption,incoming,picture],{excludeIds:['incoming']});
 assert.match(text,/发出的内容.*图片/);assert.match(text,/歪灯像在偷瞄人/);
 assert.match(text,/当时想分享的缘由.*刻歪了/);assert.doesNotMatch(text,/森林|粉色|对方已经看过/);
 assert.equal(hint([picture,caption,incoming]),'');
 assert.equal(hint([picture,caption,row({time:1700,text:'明天有雨'})]),'');
 assert.equal(hint([picture,caption],{words:'先换个话题吧'}),'');
 assert.equal(hint([picture,caption],{at:1400+21*60000}),'');
 assert.match(hint([picture,caption,incoming],{replyId:'p',at:1400+21*60000}),/对方引用.*歪灯/s);
});

test('only visible, accepted, in-scope pieces speak for the share; queue order cannot speak for QQ delivery',()=>{
 const interest='配文实际送达';
 const future=row({time:1200,shareContext:tag('text',{deliveredAt:10000}),text:'未来配文'});
 const output=hint([picture,caption,future,
  row({shareContext:tag('text'),text:'被撤回',retracted:true}),row({shareContext:tag('text'),text:'交付失败',delivery:'failed'}),
  row({shareContext:tag('text'),text:'另一个人',personaId:'new'}),row({shareContext:tag('text'),text:'另一个号',accountId:'other'}),
  row({shareContext:tag('text'),text:'另一个群',chat:'group:o'}),row({shareContext:tag('text'),text:'执行进度',deliveryRole:'progress'}),
  row({time:1900,text:interest,shareContext:tag('text')}),incoming],{floor:1050,excludeIds:['incoming']});
 assert.match(output,/图片/);assert.match(output,/配文实际送达/);assert.doesNotMatch(output,/未来|被撤回|交付失败|另一个|执行进度/);
 assert.equal(hint([picture,future],{floor:1101}),'');
 assert.equal(hint([{...picture,shareContext:tag('media',{deliveredAt:7000})}]),'');
 assert.equal(hint([picture,caption],{replyId:'else'}),'');
 assert.doesNotMatch(hint([picture,{...caption,delivery:'queued'}]),/歪灯像在偷瞄人/);
 assert.doesNotMatch(hint([{...picture,retracted:true},caption]),/发出的内容|刻歪了/);
});

test('group replies require an explicit quote and include only public parts; links and secrets are redacted',()=>{
 const group='group:x', rows=[{...picture,chat:group},{...caption,chat:group,text:'看这里 https://example.invalid/private?key=xyz\npassword: hide-this'}];
 assert.equal(hint(rows,{key:group}),'');
 const result=hint(rows,{key:group,replyId:'c'});
 assert.match(result,/看这里/);assert.match(result,/链接/);assert.doesNotMatch(result,/example.invalid|hide-this|刻歪了/);
});

test('older installs can recover actual captions by matching successful outbox IDs, without guessing from adjacent text',()=>{
 const jobs=['photo','caption'].map((id,i)=>({id,chat:scope.key,accountId:scope.accountId,personaId:scope.personaId,status:'sent',
  deliveryKey:'artifact:private-key:part:'+i+(i?':line:0':''),segments:[{type:i?'text':'image'}]}));
 const rows=[row({localId:'photo',text:'图片的生成要求'}),row({localId:'caption',time:1450,text:'旧版确实发了这句'})];
 const old=hint(rows,{outbox:jobs});
 assert.match(old,/图片/);assert.match(old,/旧版确实发了这句/);assert.doesNotMatch(old,/private-key|图片的生成要求|当时想分享的缘由/);
 assert.equal(hint(rows,{outbox:jobs.map(job=>({...job,accountId:'someone-else'}))}),'');
 assert.equal(hint(rows,{outbox:jobs.map(job=>({...job,status:'pending'}))}),'');
 assert.equal(hint([...rows,row({time:1500,text:'碰巧紧跟的一句',localId:'unrelated'})],{outbox:jobs}),'');
});

test('both live reply paths use the same helper with current incoming IDs, quote, and retention floor',()=>{
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
 const from=source.indexOf('  function sharedTurnHint('),to=source.indexOf('  function turnReceiptHint(',from);
 assert.ok(from>0&&to>from);
 const deps={recordsAllowed:()=>true,segmentsOf:value=>value||[],qqHumanWords:()=>'',recentSharedTurnHint,messages:[picture,caption,incoming],
  settings:{activeAccountId:scope.accountId},activePersona:()=>({id:scope.personaId}),featureState:{outbox:[]}};
 const integrated=Function(...Object.keys(deps),source.slice(from,to)+';return sharedTurnHint;')(...Object.values(deps));
 const payload={message_id:'incoming',_bridgeReceivedAt:scope.at,message:[]};
 assert.match(integrated(scope.key,payload,'好吧',0),/歪灯/);
 assert.equal(integrated(scope.key,payload,'好吧',2000),'');
 assert.equal(integrated(scope.key,{...payload,_sleepReview:true},'好吧',0),'');
 assert.match(source,/continuation=sharedTurnHint\(chat\.key,payload,text,floor\)/);
 assert.match(source,/content\.shareHint=sharedTurnHint\(chatKey,payload,text,floor\)/);
});


test('a second short acknowledgement may still refer to the same share when QQ split the incoming batches',()=>{
 const yes=row({time:2300,dir:'in',userText:'好',text:'好',messageId:'r1'});
 assert.match(hint([picture,caption,yes],{words:'行'}),/歪灯/);
 assert.equal(hint([picture,caption,yes],{words:'帮我发一份文件'}),'');
 assert.equal(hint([picture,caption,{...yes,image:true}],{words:'行'}),'');
 assert.equal(hint([picture,caption,{...yes,userText:'先说别的事',text:'先说别的事'}],{words:'行'}),'');
 assert.equal(hint([picture,caption,yes],{words:'行',at:40_000}),'');
});

test('the confirmed send stays after the preceding assistant promise, and only its transient copy is later pruned',async()=>{
 const {createPromptBudget,BUDGET_MARKER}=await import('../prompt-budget.js');
 const src=readFileSync(new URL('../index.js',import.meta.url),'utf8');
 const start=src.indexOf('  function takeTurnContext('),end=src.indexOf('\n  }',start)+4;
 const take=Function('MAX_TURN_CONTEXT_CHARS',src.slice(start,end)+'; return takeTurnContext;')(12000);
 const budget=createPromptBudget(),original={type:'text',text:'好吧'};
 const receipt=hint([picture,caption]),context=[{type:'text',text:'背景资料'},{type:'text',text:receipt,_bridgeContext:'shareReceipt'},original];
 context.userParts=new Set([original]);
 const runtime=take(context,true);
 assert.equal(runtime,'背景资料');
 budget.pack(context,{protectedParts:new Set([original]),nativePersona:true});
 assert.equal(context.length,2);assert.equal(context[1],original);
 assert.match(context[0].text,/qqctx:.*QQ 已接收/s);
 const messages=[{role:'assistant',content:'我选好了，一会儿就发。'},{role:'user',content:context}];
 const ask=()=>budget.request({system:BUDGET_MARKER,messages});
 assert.match(ask().messages[1].content[0].text,/歪灯/);
 messages.push({role:'assistant',content:'那盏歪灯看着就想笑。'},{role:'user',content:'我刚才在地铁上'});
 assert.match(ask().messages[1].content[0].text,/歪灯/);
 messages.push({role:'assistant',content:'原来刚才只能腾出一只手。'},{role:'user',content:'刚下车'});
 assert.deepEqual(ask().messages[1].content,[original]);
 assert.match(context[0].text,/歪灯/,'the locally recorded source is intact');
});

