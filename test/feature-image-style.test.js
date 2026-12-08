import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createFeatureWorkshop} from '../feature-workshop.js';
import {featureFunctions} from '../feature-functions.js';
import {createImageStudio,localImageStylePlan} from '../image-studio.js';
import {createLocalModelServer} from '../local-model-server.mjs';
import {listenLocalServer} from './local-server-listen.js';
import {probeColorPng} from '../local-probe-image.js';

const scene='An alarm clock rests beside an open book on a wooden table. The face catches the light from the open window while long shadows cross the floor.';
const custom='Dry blue graphite on cream paper.',directorStyle='Loose watercolor washes.';
const owner={accountId:'test',personaId:'whale'},chat={key:'private:fixture'};
const request='给窗边的闹钟拍张图，书留在桌上',source='({language})=>language==="en"?'+JSON.stringify(custom)+':"米色纸上的蓝色铅笔线条。"';

function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'workshop-image-style-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const w=createFeatureWorkshop({directory:()=>join(dir,'features'),catalog:featureFunctions});
  const host=readFileSync(new URL('../index.js',import.meta.url),'utf8');
  const start=host.indexOf('  function workshopImageStyle('),local=host.indexOf('  function workshopLocalImagePlan(',start);
  const end=host.indexOf('\n  }',local)+4;
  assert.ok(start>=0&&end>start);
  const bindings=Function('settings','activePersona','featureWorkshop','localImageStylePlan',host.slice(start,end)+'return {workshopImageStyle,workshopLocalImagePlan};')(
    {activeAccountId:owner.accountId},()=>({id:owner.personaId}),{invoke:(scope,id,input,options)=>{
      assert.deepEqual(scope,owner);assert.deepEqual(Object.keys(input).sort(),['language','style']);return w.invoke(scope,id,input,options);
    }},localImageStylePlan);
  async function enable(){
    const base={name:'image.style',revision:'builtin'};
    const draft=await w.act({...base,action:'test',source,input:{language:'en',style:'ink'},expected:custom},owner,()=>{});
    return w.act({...base,action:'enable',token:draft.token},owner,()=>{});
  }
  return {dir,enable,...bindings};
}

test('API image preparation keeps the active workshop result even when the director writes a different finish',async t=>{
  const f=fixture(t);let human=request;
  const api=createImageStudio({getConfig:()=>({promptLanguage:'en'}),styleFor:f.workshopImageStyle,
    visualPlan:()=>({humanRequest:human,prompt:human,styleTags:['ink']}),
    ask:async()=>JSON.stringify({prompt:scene+' '+directorStyle,style:directorStyle})});
  assert.ok((await api.prepare(human,{chat})).prompt.endsWith(directorStyle));
  await f.enable();
  const output=await api.prepare(human,{chat});
  assert.ok(output.prompt.endsWith(custom));assert.ok(output.prompt.includes(scene));assert.ok(!output.prompt.includes(directorStyle));
  human='今天想要水彩风格，书还是留在桌上';
  const specified=await api.prepare(human,{chat});assert.ok(specified.prompt.endsWith(directorStyle));assert.ok(!specified.prompt.includes(custom));
});

test('local image gateway submits the workflow-language finish selected in the host without sending workshop source',async t=>{
  const f=fixture(t);await f.enable();
  const graph=join(f.dir,'clock.json'),configFile=join(f.dir,'config.json'),file=join(f.dir,'result.png'),submissions=[];
  writeFileSync(graph,JSON.stringify({1:{class_type:'Text',inputs:{text:''}},2:{class_type:'SaveImage',inputs:{}}}));
  writeFileSync(configFile,JSON.stringify({fastDialogue:false,voiceEnabled:false,mediaDir:f.dir,workflowLibrary:[{id:'clock',name:'Clock',kind:'image',file:graph,promptLanguage:'en',inputs:{prompt:{node:'1',field:'text'}},output:{node:'2',field:'images',kind:'image'}}]}));
  writeFileSync(file,probeColorPng());
  const service=createLocalModelServer({configFile,env:{LOCAL_AI_WORK_DIR:f.dir,LOCAL_AI_LOG_FILE:join(f.dir,'log')},logger:()=>{},
    fetchImpl:async()=>Response.json({ok:true}),runtime:{status:async()=>({reachable:true}),release:async()=>({freed:true}),run:async(_workflow,args)=>{submissions.push(args.prompt);return {ok:true,media:[{kind:'image',file}]};}},
    model:async options=>options.messages[0].content.startsWith('【图像细节核对】')?'{"ok":true,"missing":[]}':JSON.stringify({prompt:scene+' '+directorStyle,style:directorStyle})});
  const base=await listenLocalServer(service);t.after(async()=>{service.server.closeAllConnections();await service.close();});
  for(const human of [request,'画成水彩画，书留在桌上']){
    const plan=await f.workshopLocalImagePlan({humanRequest:human,prompt:human,styleTags:['ink'],promptLanguage:'zh',camera:'scene'},chat);
    if(human===request)assert.deepEqual(plan.featureStyles,{zh:'米色纸上的蓝色铅笔线条。',en:custom});
    else assert.equal(plan.featureStyles,undefined);
    assert.ok(!JSON.stringify(plan).includes(source));
    const response=await fetch(base+'/v1/local/turn',{method:'POST',body:JSON.stringify({messages:[{role:'user',content:human}],turnContext:{mediaOnly:{kind:'image',prompt:human},imagePlan:plan}})});
    const body=await response.json();assert.equal(response.status,200,JSON.stringify(body));assert.equal(body.attachments.length,1);
  }
  assert.equal(submissions.length,2);
  assert.ok(submissions[0].endsWith(custom));assert.ok(!submissions[0].includes(directorStyle));assert.ok(submissions[0].includes(scene));
  assert.ok(submissions[1].endsWith(directorStyle));assert.ok(!submissions[1].includes(custom));
});
