import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,readdirSync,realpathSync,rmSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {registerBridgePackageGuard} from '../bridge-package-guard.js';
import {createFeatureWorkshop} from '../feature-workshop.js';

test('QQ editor writes use the real host target, delegate other files and preserve normal sessions',()=>{
 const root=dirname(realpathSync(fileURLToPath(import.meta.url))),handlers=new Map();
 const ctx={get:()=>({processPath:target=>target.targetKey}),on:(event,handler,options)=>{assert(options.prepend);handlers.set(event,handler);}};
 const data=join(realpathSync(tmpdir()),'fictional-project-guard-data'),secret=join(data,'service-connections.json');
 registerBridgePackageGuard(ctx,root,id=>id==='qq',[secret]);
 const decision={kind:'replaceIfVersion',version:'observed'};
 for(const name of ['fs/write-intent','fs/edit-intent']){
   const run=(targetKey,id)=>handlers.get(name)({targetKey,displayPath:'unrelated alias'},{agent:{id}},()=>decision);
   assert.throws(()=>run(join(root,'index.js'),'qq'),/插件/);
   assert.throws(()=>run(secret,'qq'),/核心配置/);
   assert.equal(run(join(data,'custom','paper.json'),'qq'),decision);
   assert.equal(run(join(data,'saved-service-connections.json'),'qq'),decision);
   assert.equal(run(join(root+'-elsewhere','work.js'),'qq'),decision);
   assert.equal(run(join(root,'index.js'),'normal'),decision);
 }
});

test('QQ file intents protect unpublished and active feature versions while the workshop can test and enable them',async t=>{
 const data=mkdtempSync(join(tmpdir(),'qq-protected-versions-'));
 t.after(()=>rmSync(data,{recursive:true,force:true}));
 const repository=join(realpathSync(data),'character-features'),handlers=new Map();
 const ctx={get:()=>({processPath:target=>target.targetKey}),on:(event,handler)=>handlers.set(event,handler)};
 registerBridgePackageGuard(ctx,dirname(fileURLToPath(import.meta.url)),id=>id==='qq',[],[repository]);
 assert.equal(existsSync(repository),false);
 const attempt=(event,path)=>handlers.get(event)({targetKey:path},{agent:{id:'qq'}},()=>true);
 for(const event of handlers.keys()){
   assert.throws(()=>attempt(event,join(repository,'another-account','r1','committed')),/核心配置/);
   assert.equal(attempt(event,join(repository+'-art','paper.json')),true);
 }
 const open=()=>createFeatureWorkshop({directory:()=>repository,catalog:{}}),owner={accountId:'a',personaId:'p'},current=()=>{};
 const w=open(),name='custom/caption';
 const draft=await w.act({action:'test',name,revision:'builtin',source:'value => value.title',input:{title:'工牌'},expected:'工牌'},owner,current);
 await w.act({action:'enable',name,revision:'builtin',token:draft.token},owner,current);
 const [scopeDir]=readdirSync(repository);
 const realVersion=join(repository,scopeDir,'r1','features.json');
 assert(existsSync(realVersion));assert.throws(()=>attempt('fs/edit-intent',realVersion),/核心配置/);
 assert.equal(await open().invoke(owner,name,{title:'已启用'}),'已启用');
});
