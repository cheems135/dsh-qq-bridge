import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createFeatureWorkshop,runFeatureCode} from '../feature-workshop.js';
import {featureFunctions} from '../feature-functions.js';
import {createDrawingStudio} from '../drawing-studio.js';
import {createAgentCapabilities} from '../agent-capabilities.js';

const owner={accountId:'a',personaId:'p'},other={accountId:'b',personaId:'p'};
const current=()=>{};
function setup(t){
  const root=mkdtempSync(join(tmpdir(),'whale-features-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const open=()=>createFeatureWorkshop({directory:()=>join(root,'features'),catalog:featureFunctions});
  return {root,open,w:open()};
}
test('source edit, private preview, enable and restore change the real drawing feature without a reload',async t=>{
  const {w,root,open}=setup(t),peer=open(),paper=()=>({width:320,height:240,background:'pink'});
  const studio=createDrawingStudio({getRoot:()=>root,paperFor:(input,c)=>w.invoke(c,'drawing.paper',input)});
  const base=await w.act({action:'read',name:'drawing.paper'},owner,current);
  assert.match(base.source,/function drawingPaper/);
  for(const feature of Object.values(featureFunctions))assert.equal(typeof feature.run,'function');
  const args={name:'drawing.paper',revision:base.revision};
  const tested=await w.act({...args,action:'test',source:paper.toString(),input:{},expected:paper()},owner,current);
  const stale=await peer.act({...args,action:'test',source:paper.toString(),input:{}},owner,current);
  assert.equal((await peer.invoke(owner,'drawing.paper',{})).width,768);
  const create=()=>studio.act({action:'create',title:'闹钟工牌'},owner);
  assert.equal((await create()).width,768);
  await assert.rejects(w.act({...args,action:'enable',token:tested.token},other,current),/测试结果/);
  const enabled=await w.act({...args,action:'enable',token:tested.token},owner,current);
  assert.equal((await peer.invoke(owner,'drawing.paper',{})).width,320);
  await assert.rejects(peer.act({...args,action:'enable',token:stale.token},owner,current),/版本已改变/);
  assert.equal((await create()).width,320);
  assert.deepEqual(await open().invoke(owner,'drawing.paper',{}),paper());
  assert.equal((await open().invoke({...owner,personaId:'other'},'drawing.paper',{})).width,768);
  await assert.rejects(w.act({...args,action:'enable',token:tested.token},owner,current),/版本已改变/);
  await w.act({...args,action:'restore',revision:enabled.revision},owner,current);
  assert.equal((await create()).width,768);
});
test('registered maintenance tools use tested code, survive a restart, and scope receipts to the current actor',async t=>{
  const {w,open}=setup(t),defs=new Map();
  const context={...owner,sessionId:'owner-session',chat:{kind:'private'},meta:{kind:'user'}};
  const tools=createAgentCapabilities({ctx:{get:name=>name==='tools'?{register:def=>{defs.set(def.name,def);return ()=>{};}}:null},browser:{close(){}},
    getConfig:()=>({enabled:true}),getContext:()=>context,authorize:()=>true,services:{features:(args,c)=>w.act(args,c,current)}});
  tools.start();t.after(()=>tools.close());
  const def=defs.get('bridge_features');
  assert.ok(def);
  const call=args=>def.execute(args,{name:'bridge_features',agent:{id:'owner-session'}});
  const name='custom/workday',base=await call({action:'read',name});
  const tested=await call({action:'test',name,revision:base.revision,input:{minutes:1},source:'({minutes}) => ({seconds:minutes*60})',expected:{seconds:60}});
  await assert.rejects(call({action:'run',name,input:{minutes:2}}),/尚未启用/);
  await call({action:'enable',name,revision:base.revision,token:tested.token});
  assert.deepEqual(await open().invoke(owner,name,{minutes:2}),{seconds:120});
  for(const id of ['index.js','../settings','bridge.send','__proto__'])await assert.rejects(call({action:'read',name:id}),/核心/);
});
test('the isolated JS runtime has bounded execution and no host APIs; a rejected draft changes nothing',async t=>{
  const {w}=setup(t),args={name:'drawing.paper',revision:'builtin',action:'test',input:{}};
  assert.deepEqual(await runFeatureCode('() => [typeof process,typeof require,typeof fetch,typeof WebSocket,typeof std,typeof os]',{}),Array(6).fill('undefined'));
  await assert.rejects(runFeatureCode('()=>{for(;;){}}',null),/功能执行失败/);
  await assert.rejects(w.act({...args,source:'()=>({width:1,height:2,background:"blue"})'},owner,current),/不符合/);
  await assert.rejects(w.act({...args,source:'() => ('},owner,current),/功能执行失败/);
  let checks=0;
  await assert.rejects(w.act({...args,source:featureFunctions['drawing.paper'].run.toString()},owner,()=>{
    if(++checks===2)throw Error('scope changed');
  }),/scope changed/);
  assert.equal((await w.invoke(owner,'drawing.paper',{})).width,768);
});
test('one failing input can use the builtin; a diagnostic cannot carry chat content to another conversation',async t=>{
  const {w}=setup(t),name='image.style',revision='builtin';
  const tested=await w.act({action:'test',name,revision,source:'({style})=>{if(style!=="ink")throw Error(style);return "墨线";}',input:{style:'ink'}},owner,current);
  await w.act({action:'enable',name,revision,token:tested.token},owner,current);
  assert.equal(await w.invoke(owner,name,{language:'zh',style:'private material'}),'');
  const detail=await w.act({action:'read',name},owner,current);
  assert.equal(detail.lastProblem.usedBuiltin,true);
  assert.doesNotMatch(JSON.stringify(detail),/private material/);
});

test('long source can be read in full and repaired by replacing one unique fragment',async t=>{
  const {w}=setup(t),name='custom/margin',source='n=>n+1 /*'+'长记号'.repeat(2200)+'*/';
  const preview=await w.act({name,action:'test',revision:'builtin',source,input:5,expected:6},owner,current);
  const {revision}=await w.act({name,action:'enable',revision:'builtin',token:preview.token},owner,current);
  let offset=0,whole='';
  do{
    const page=await w.act({action:'read',name,offset,revision},owner,current);
    assert.ok(JSON.stringify(page).length<6000);
    whole+=page.source;offset=page.nextOffset;
  }while(offset!==null);
  assert.equal(whole,source);
  await assert.rejects(w.act({action:'read',name,offset:10,revision:'old'},owner,current),/同一源码版本/);
  await assert.rejects(w.act({action:'test',name,revision,find:'长记号',replace:'',input:5},owner,current),/唯一匹配/);
  const fix=await w.act({action:'test',name,revision,find:'n+1',replace:'n+3',input:5,expected:8},owner,current);
  assert.equal(await w.invoke(owner,name,5),6);
  await w.act({action:'enable',name,revision,token:fix.token},owner,current);
  assert.equal(await w.invoke(owner,name,5),8);
});
