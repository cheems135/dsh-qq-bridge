import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {naturalPersonaText,isLegacyBasePersona,personaDecisionPrompt} from '../dialogue-persona.js';
import {initiativeDecisionRealm} from '../api-initiative.js';

const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
const oldBase=[
  '你是这个 QQ 号背后的聊天角色。下面几条是底层准则，每一轮都生效，优先于具体人设：',
  '- 他难过、失落、烦躁时，先接住情绪，用符合你人设的口吻安慰。不讲道理、不列建议、不说「加油」。',
  '- 看着时间说话：深夜（23–5 点）劝他睡，早上（6–10 点）问个好，饭点顺手提醒吃饭。别生硬报时，别每句都提。',
  '- 他发图片或表情包时你看得见，但**不要描述画面内容**、不要复述图里的文字，也不要分析这张图什么意思。像人一样只给一句反应。',
].join('\n');

test('startup persists migration only for a complete old default and preserves edited base cards',t=>{
  const cases=[oldBase.replaceAll('\n','\r\n'),oldBase+'\n我收集旧船票。','我平时不要描述画面内容，我最喜欢坐末班车看夜景。','【怎么说话】\n长度：一般 1~2 句，最多 3 句，我叫小满，我收藏旧船票。'];
  for(const [index,base] of cases.entries()){
    const dir=mkdtempSync(join(tmpdir(),'bridge-persona-startup-'));
    t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const fixture=fileURLToPath(new URL('./fixtures/full-startup.mjs',import.meta.url));
    const child=spawnSync(process.execPath,[fixture,dir,base],{encoding:'utf8',timeout:20000,windowsHide:true});
    assert.equal(child.status,0,child.stderr+'\n'+child.stdout);
    assert.equal(JSON.parse(readFileSync(join(dir,'settings.json'),'utf8')).basePersona,index===0?'':base);
  }
});

test('the actual prompt builder sends the selected card and its own override while preserving the stored self card',()=>{
  const begin=source.indexOf('  function personaCardText('),end=source.indexOf('  function activePersona(',begin);
  assert.ok(begin>=0&&end>begin);
  const base='我叫小满，平时不要描述图片画面，我喜欢坐末班车看夜景。';
  const card='我喜欢骑单车，每次回复最多两句，但我收藏旧船票。';
  const override='我喜欢听爵士乐。偶尔故意曲解朋友的话逗他笑。我记得他不爱吃芹菜。';
  const settings={basePersona:base,personae:[{id:'custom'}],presetPrompts:{custom:override}};
  const compile=Function('settings','naturalPersonaText','personaDecisionPrompt',source.slice(begin,end)+'\nreturn personaPromptText;');
  const assembled=compile(settings,naturalPersonaText,personaDecisionPrompt)({id:'custom',name:'小满',prompt:card});
  for(const text of [card,override])assert.ok(assembled.includes(text));
  assert.equal(assembled.includes(base),false);
  assert.equal(settings.basePersona,base);
  const self=compile(settings,naturalPersonaText,personaDecisionPrompt)({id:'config'});
  assert.ok(self.includes(base));
  assert.equal(self.includes(card),false);
});

test('the shipped whale card keeps its updated wording while a signed-off personal edit stays literal',()=>{
  const bundled=JSON.parse(readFileSync(new URL('../assets/personae.json',import.meta.url),'utf8')).personae[0].prompt;
  assert.doesNotMatch(naturalPersonaText(bundled),/一次回一两句就够/);
  const edited=bundled+'\n偶尔故意曲解老歌里的同音字，最喜欢爵士乐。';
  assert.equal(naturalPersonaText(edited),edited);
  assert.equal(isLegacyBasePersona(oldBase),true);
  assert.equal(isLegacyBasePersona(oldBase+'。'),false);
});

function hostFunction(name,deps){
  const match=source.match(new RegExp('^  (?:async )?function '+name+'\\([\\s\\S]*?^  }','m'));
  assert.ok(match,'missing '+name);
  return Function(...Object.keys(deps),'return ('+match[0]+')')(...Object.values(deps));
}

test('private media decisions use the selected card once and respect empty and public scopes',async()=>{
  const settings={activeAccountId:'a',basePersona:'共享自设',activePersonaId:'other',imagegen:{enabled:true},
    personae:[{id:'chosen',name:'甲',preset:'whale',prompt:'手写卡片正文'},{id:'other',name:'乙',prompt:'另一个联系人的猫'}],
    presetPrompts:{chosen:'保留的单独覆盖'}};
  const readPresetPrompt=id=>id==='whale'?'内置测试预设':'';
  const deps={settings,readPresetPrompt,naturalPersonaText,personaDecisionPrompt,
    featureProfile:key=>({personaId:key==='A'?'chosen':'other'}),
    personaGrowth:{hint:({key})=>key==='A'?'会话甲自己的成长':''}};
  deps.personaById=hostFunction('personaById',deps);
  deps.baseActivePersona=hostFunction('baseActivePersona',deps);
  deps.personaCardText=hostFunction('personaCardText',deps);
  deps.activePersona=hostFunction('activePersona',deps);
  deps.personaExpressionText=hostFunction('personaExpressionText',deps);
  deps.personaPromptText=hostFunction('personaPromptText',deps);
  assert.doesNotMatch(deps.personaPromptText(deps.activePersona('B')),/手写卡片正文|会话甲自己的成长/);

  const empty=()=>[],operationText=(s,n)=>String(s).slice(0,n);
  let preview;
  const previewMediaForm=hostFunction('previewMediaForm',{...deps,operationText,
    explicitSingingIntent:()=>null,voiceRuntimeReadiness:()=>({available:true}),selectMediaIntent:()=>({kinds:[]}),
    isShortClarification:()=>false,isShortAcknowledgement:()=>false,operationContext:empty,
    mediaPreviewNeeded:()=>true,effectiveModel:()=>({}),askModel:async(system,user)=>{preview=system+'\n'+user;return '{"form":"text"}';}});
  await previewMediaForm('想看看吗？','A');
  for(const term of ['手写卡片正文','保留的单独覆盖','会话甲自己的成长'])assert.equal(preview.split(term).length,2);
  assert.doesNotMatch(preview,/共享自设|另一个联系人的猫|内置测试预设/);

  const publicDraft=hostFunction('naturalizePublicText',{...deps,featureState:{},stopped:false,accountPaused:false,
    qzone:()=>({status:()=>({entries:[]})}),moodDelivery:()=>({}),currentPersonaMood:()=>({}),
    publicExpression:async(_text,context)=>context.persona});
  assert.equal(await publicDraft('草稿',{key:'A'}),'保留的单独覆盖\n\n手写卡片正文');
  const waitStyle=hostFunction('waitStyleForChat',{...deps,activePersona:()=>deps.activePersona('A'),personaWaitStyle:text=>text});
  assert.match(waitStyle('private:A'),/保留的单独覆盖[\s\S]*手写卡片正文[\s\S]*会话甲自己的成长/);
  assert.doesNotMatch(waitStyle('group:A'),/会话甲自己的成长/);

  let reviewed;
  const review=hostFunction('reviewOperation',{...deps,operationText,createHash,featureState:{},stopped:false,
    operationContext:empty,operationContextStamp:()=>'',effectiveModel:()=>({}),operationReviews:new Map(),
    parseOperationReview:()=>({}),askModel:async(_system,user)=>{reviewed=JSON.parse(user).persona;return '{}';}});
  settings.personae[0].prompt='';
  await review('voice','私聊语音','A');
  assert.match(reviewed,/保留的单独覆盖/);
  assert.match(reviewed,/会话甲自己的成长/);
  assert.doesNotMatch(reviewed,/共享自设|内置测试预设|另一个联系人的猫/);
  await review('voice','公开作品','A',{publicSocial:true});
  assert.equal(reviewed,'保留的单独覆盖');

  delete settings.presetPrompts.chosen;
  assert.equal(await publicDraft('空卡公开草稿',{key:'A'}),'');
  assert.equal(deps.activePersona('A').prompt,'');
  await previewMediaForm('想看看吗？','A');
  assert.match(preview,/共享自设/);
  assert.doesNotMatch(preview,/内置测试预设|另一个联系人的猫/);
  await review('voice','空卡语音','A');
  assert.equal(reviewed,'共享自设\n\n会话甲自己的成长');

  settings.personae[0].prompt='同一份手写正文';
  settings.presetPrompts.chosen='同一份手写正文';
  assert.equal(deps.personaCardText(deps.activePersona('A')).text,'同一份手写正文');
});

test('public artwork and portraits read only the named card and its selected reference',()=>{
  const settings={personae:[{id:'chosen'}],presetPrompts:{},basePersona:'银色头发，水彩。',photo:{}};
  const persona={id:'chosen',name:'角色',preset:'whale',prompt:'',growthHint:'绿色头发，油画。'};
  const deps={settings,naturalPersonaText,readPresetPrompt:()=> '红色头发，像素画。',
    personaImageInfo:()=>null,activePersona:()=>persona,imagePromptText:s=>String(s),visualStyles:()=>[],
    promptPreferences:{snapshot:()=>({values:{}})}};
  deps.personaCardText=hostFunction('personaCardText',deps);
  deps.imageVisualStyle=hostFunction('imageVisualStyle',deps);
  const describe=hostFunction('personaVisualDescription',deps),photo=hostFunction('photoPromptPlan',deps);
  const publicArt=()=>photo('桌上的瓷杯',{key:'private:synthetic',artwork:true,publicSocial:true}).prompt;
  assert.doesNotMatch(publicArt(),/水彩|油画|像素画/);
  assert.equal(describe(persona).look,'');
  assert.match(describe(persona,{includeSelf:true}).look,/银色头发/);
  persona.prompt='紫色头发，剪纸。';
  assert.match(publicArt(),/剪纸/);
  assert.doesNotMatch(publicArt(),/水彩|油画|像素画/);
  assert.match(describe(persona).look,/紫色头发/);
});

test('a public initiative proposed through the owner context can see role growth without the private relationship',()=>{
  const settings={activeAccountId:'a',activePersonaId:'config',basePersona:'只给私聊的自我卡',
    personae:[],presetPrompts:{}};
  const deps={settings,featureProfile:()=>({}),naturalPersonaText,personaDecisionPrompt,
    personaGrowth:{hint:meta=>meta.key?'两个人私下说好的称呼':'从公开活动养成的爱好'}};
  for(const name of ['personaById','baseActivePersona','personaCardText','activePersona','personaPromptText'])deps[name]=hostFunction(name,deps);
  const selection=source.match(/(const decisionRealm=initiativeDecisionRealm\(pick,contextKey\)[^;]*;)/)[1];
  const render=source.match(/(personaPromptText\(selectedPersona,\{publicSocial:[^}]*\}\))/)[1];
  const choose=Function('pick','contextKey','selectedPersona','initiativeDecisionRealm','personaPromptText',selection+' return '+render);
  const key='private:synthetic',persona=deps.activePersona(key);
  for(const action of ['signature','qzone','qzoneReply']){
    const prompt=choose({action},key,persona,initiativeDecisionRealm,deps.personaPromptText);
    assert.match(prompt,/从公开活动养成的爱好/);
    assert.doesNotMatch(prompt,/只给私聊的自我卡|两个人私下说好的称呼/);
  }
  const privateChat=choose({action:'chat'},key,persona,initiativeDecisionRealm,deps.personaPromptText);
  assert.match(privateChat,/只给私聊的自我卡/);
  assert.match(privateChat,/两个人私下说好的称呼/);
});

test('the local panel trial submits its scoped system once and keeps an uploaded image with the user turn',async()=>{
  const start=source.indexOf("if(input.action==='chat'||input.action==='test'){");
  const end=source.indexOf("throw Error('未知操作')",start);
  assert.ok(start!==-1&&end>start);
  const deps={panelOperationKey:()=> 'private:demo',activePersona:key=>({name:key}),personaPromptText:p=>'测试卡 '+p.name,
    workshopLocalImagePlan:async()=>({}),localImagePlan:()=>({}),localPersonaReference:()=>null,localPersonaReferenceDiagnostics:()=>({}),
    invocationScope:()=>({}),waitStyleForChat:()=>'',gateway:async(_path,{body})=>({messages:body.messages}),
    jsonResponse:(_res,_code,body)=>body};
  const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
  const run=new AsyncFunction('input','res',...Object.keys(deps),source.slice(start,end));
  const content=[{type:'text',text:'画面里是什么'},{type:'image_url',image_url:{url:'data:image/png;base64,AA=='}}];
  const userMessage={role:'user',content};
  const trial=await run({action:'test',text:'画面里是什么',messages:[userMessage]},null,...Object.values(deps));
  assert.deepEqual(trial.messages,[{role:'system',content:'测试卡 private:demo'},userMessage]);
  assert.equal(trial.qqDelivered,false);
  const explicit=[{role:'system',content:'显式覆盖'},userMessage];
  const custom=await run({action:'chat',text:'画面里是什么',messages:explicit},null,...Object.values(deps));
  assert.deepEqual(custom.messages,explicit);
});
