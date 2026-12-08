import test from 'node:test';
import assert from 'node:assert/strict';
import {createPluginMemoryStorage,libraryFile,PLUGIN_MEMORY_OWNER} from '../plugin-memory-library.js';
import {createMemoryHub} from '../memory-hub.js';
import {createLifeMemory} from '../life-memory.js';
import {createLearningMemory} from '../learning-memory.js';
import {createPersonaGrowth} from '../persona-growth.js';
import {createExpressionLearning} from '../expression-learning.js';

const meta={accountId:'old',kind:'chat',key:'private:12345',personaId:'p',personaVersion:'old-v1'};
function fixture(kind){
 const files=new Map();let account='old';
 const storage={list:()=>[...files.keys()],read:f=>{if(!files.has(f))throw Object.assign(Error('missing'),{code:'ENOENT'});return structuredClone(files.get(f));},write:(f,v)=>files.set(f,structuredClone(v))};
 const options={storage,location:()=>'/memory/'+kind,activeAccount:()=>account,
  personaVersion:(_m,v,dest)=>['old-v1','new-v1',PLUGIN_MEMORY_OWNER+'-v1'].includes(v)?dest+'-v1':v};
 const make=()=>createPluginMemoryStorage(kind,options);
 return {files,storage,make,switch:v=>account=v};
}
for(const kind of ['calendar','learning','growth'])test(kind+' legacy documents become one plugin-owned document across account switches',()=>{
 const f=fixture(kind),old=libraryFile(kind,meta),other=libraryFile(kind,{...meta,accountId:'second'});
 f.storage.write(old,{version:1,meta,items:[{id:'old',at:10,text:'earlier'}]});
 f.storage.write(other,{version:1,meta:{...meta,accountId:'second'},items:[{id:'other',at:20,text:'later'}]});
 const original=structuredClone(f.files);
 f.switch('new');const store=f.make(),current={...meta,accountId:'new'},name=libraryFile(kind,current);
 store.prepare(current);const doc=store.read(name);assert.equal(doc.meta.accountId,'new');
 assert.deepEqual(doc.items.map(i=>i.id),['old','other']);doc.items.push({id:'new',at:30});store.write(name,doc);
 assert(f.files.has(libraryFile(kind,current,PLUGIN_MEMORY_OWNER)));
 assert.deepEqual(f.files.get(old),original.get(old));assert.deepEqual(f.files.get(other),original.get(other));
 f.switch('third');const next=f.make(),latest={...current,accountId:'third'};next.prepare(latest);
 assert.deepEqual(next.read(libraryFile(kind,latest)).items.map(i=>i.id),['old','other','new']);
 assert.throws(()=>next.write(name,doc),/范围已改变/);
 const separate={...latest,personaId:'other'};next.prepare(separate);assert.throws(()=>next.read(libraryFile(kind,separate)),/does not exist/);
 const contact={...latest,key:'private:67890'};next.prepare(contact);assert.throws(()=>next.read(libraryFile(kind,contact)),/does not exist/);
 next.remove(libraryFile(kind,latest));f.switch('fourth');assert(!f.make().list().includes(libraryFile(kind,{...latest,accountId:'fourth'})));
});

test('actual memory hub preserves original speaker and account provenance while QQ identity changes',()=>{
 const f=fixture('hub');let time=100;
 const options={allowed:()=>true,now:()=>time,ask:()=>assert.fail('no model call required')};
 const old=createMemoryHub({...options,storage:f.storage});old.record(meta,{id:'before',text:'以前教过的蓝鲸',at:time,speakerId:'12345'});old.close();
 const original=structuredClone(f.files);f.switch('new');
 const current={...meta,accountId:'new',personaVersion:'new-v1'};
 const storage=f.make(),hub=createMemoryHub({...options,storage});
 assert.deepEqual(hub.recent(current).map(r=>r.text),['以前教过的蓝鲸']);
 const row=storage.read(storage.list().find(n=>n.startsWith('source-')));assert.equal(row.speakerId,'12345');assert.equal(row.sourceAccountId,'old');
 assert.deepEqual(hub.recent({...current,personaId:'different'}),[]);
 assert.deepEqual(hub.recent({...current,key:'private:67890'}),[]);
 time=200;hub.record(current,{id:'after',text:'换号后继续聊',at:time,speakerId:'12345'});hub.close();
 f.switch('third');const latest={...current,accountId:'third',personaVersion:'third-v1'};
 const next=createMemoryHub({...options,storage:f.make()});
 assert.deepEqual(next.recent(latest).map(r=>r.text),['以前教过的蓝鲸','换号后继续聊']);
 for(const [name,value]of original)assert.deepEqual(f.files.get(name),value,'legacy originals are never rewritten');
 time=300;next.clear(latest);time=400;next.record(latest,{id:'post-reset',text:'清除后新的话',at:time});next.close();
 const restarted=createMemoryHub({...options,storage:f.make()});
 assert.deepEqual(restarted.recent(latest).map(r=>r.text),['清除后新的话']);restarted.close();
});

test('an original kept under a superseded persona card is adopted through the real plugin storage instead of blocking retirement',()=>{
 const files=new Map(),storage={list:()=>[...files.keys()],read:f=>{if(!files.has(f))throw Object.assign(Error('missing'),{code:'ENOENT'});return structuredClone(files.get(f));},write:(f,v)=>files.set(f,structuredClone(v))};
 // The real mapping: a version only resolves when it matches the current card for that account or the library view.
 let card='cardA';const identity=accountId=>accountId+'-'+card;
 const make=()=>createPluginMemoryStorage('hub',{storage,location:()=>'/memory/hub',activeAccount:()=>'acc',personaVersion:(meta,version,dest)=>version!==identity(meta.accountId)&&version!==identity(PLUGIN_MEMORY_OWNER)?version:identity(dest)});
 const options={allowed:()=>true,now:()=>100,ask:()=>assert.fail('no model call required')};
 const scope={accountId:'acc',key:'private:12345',personaId:'p',personaVersion:identity('acc')},entries=[{dir:'in',time:100,messageId:'m1',text:'第一句原话'}];
 const first=createMemoryHub({...options,storage:make()});assert(first.preserve(scope,entries,'old'));assert.equal(first.recent(scope).length,1);first.close();
 card='cardB';
 const current=createMemoryHub({...options,storage:make()}),latest={...scope,personaVersion:identity('acc')};
 assert.equal(current.recent(latest).length,0,'the superseded card hides the stored original');
 assert(current.preserve(latest,entries,'old'),'retirement is no longer blocked by the old card version');
 assert.deepEqual(current.recent(latest).map(r=>r.text),['第一句原话']);current.close();
 const other=createMemoryHub({...options,storage:make()});
 assert.throws(()=>other.preserve({...latest,personaId:'q'},entries,'old'),/原话记忆读回失败/);other.close();
});

test('a corrupt canonical document cannot silently resurrect legacy memory',()=>{
 const f=fixture('learning');f.storage.write(libraryFile('learning',meta),{meta,items:[{id:'old'}]});
 const canonical=libraryFile('learning',meta,PLUGIN_MEMORY_OWNER);
 const store=createPluginMemoryStorage('learning',{storage:{...f.storage,read:name=>{if(name===canonical)throw Error('corrupt');return f.storage.read(name);}},location:()=>'/memory',activeAccount:()=>meta.accountId});
 f.files.set(canonical,{});
 assert.throws(()=>store.read(libraryFile('learning',meta)),/corrupt/);
});

test('calendar engine reads and appends legacy dialogue after an account switch',()=>{
 const f=fixture('calendar'),now=()=>Date.parse('2026-11-25T10:00:00+08:00');
 const make=storage=>createLifeMemory({storage,now,allowed:()=>true,config:()=>({life:{enabled:true},memory:{enabled:true,schedule:'daily'}}),roles:()=>[],signature:()=>'',ask:()=>assert.fail('no model call')});
 const old=make(f.storage);old.record(meta,{dir:'in',time:now(),userText:'以前聊过的画册',messageId:'one'});old.close();
 f.switch('new');const current={...meta,accountId:'new'},next=make(f.make());
 assert.equal(next.snapshot(current).pendingDays[0].rows,1);
 next.record(current,{dir:'in',time:now()+1,userText:'继续聊那本画册',messageId:'two'});next.close();
 f.switch('third');const last=make(f.make());assert.equal(last.snapshot({...meta,accountId:'third'}).pendingDays[0].rows,2);last.close();
});

test('learning engine retains pending knowledge and accepts new input after switching accounts',()=>{
 const f=fixture('learning'),options={allowed:()=>true,config:()=>({enabled:true,passive:true}),roles:()=>[],signature:()=>'',ask:()=>assert.fail('no model call'),research:async()=>[]};
 const old=createLearningMemory({...options,storage:f.storage});old.observe(meta,{id:'one',userWords:'讲解时先说具体原因。'});old.close();
 f.switch('new');const current={...meta,accountId:'new'},next=createLearningMemory({...options,storage:f.make()});
 assert.equal(next.snapshot(current).pending.length,1);next.observe(current,{id:'two',userWords:'再给一个具体的例子。'});next.close();
 f.switch('third');const last=createLearningMemory({...options,storage:f.make()});assert.equal(last.snapshot({...meta,accountId:'third'}).pending.length,2);last.close();
});

test('persona growth engine retains its queued day after switching accounts',()=>{
 const f=fixture('growth'),options={allowed:()=>true,now:()=>Date.parse('2026-11-25T10:00:00+08:00'),config:()=>({enabled:true,daily:true,dailyMinUser:1}),sources:()=>[],signature:()=>'',basePersona:()=>'',ask:()=>assert.fail('no model call')};
 const old=createPersonaGrowth({...options,storage:f.storage});
 assert(old.observe(meta,{id:'day-1',level:'day',start:'2026-11-24',end:'2026-11-24',events:[{text:'和朋友聊过画册'}],stats:{user:3}}));old.close();
 f.switch('new');const next=createPersonaGrowth({...options,storage:f.make()}),current={...meta,accountId:'new'};
 assert.equal(next.observe(current,{id:'day-1',level:'day',start:'2026-11-24',end:'2026-11-24',events:[{text:'和朋友聊过画册'}],stats:{user:3}}),false,'the old queued day is already known');
 next.close();
});

test('a QQ withdrawal and its replay filter follow the original account despite colliding message IDs',async()=>{
 const f=fixture('hub'),options={allowed:()=>true,now:()=>500},make=storage=>createMemoryHub({...options,storage});
 const old=make(f.storage);
 old.record(meta,{messageId:'7',text:'旧号的蓝鲸风铃',at:100});
 old.withdrawSources(meta,['8']);
 old.close();
 // Historical versions stored bare IDs in an account-owned file.
 const previous=f.files.get(libraryFile('hub',meta));
 previous.withdrawn=['8'];delete previous.withdrawnSources;
 const current={...meta,accountId:'new',personaVersion:'new-v1'};
 f.switch('new');const hub=make(f.make());
 assert(hub.record(current,{messageId:'7',text:'新号的厨房台秤',at:200}));
 assert(hub.record(current,{messageId:'8',text:'没有撤回的盘子',at:210}));
 const recall=await hub.recall(current,'蓝鲸风铃',{expand:false,excludeMessageId:'7'});
 assert.match(recall.text,/旧号的蓝鲸风铃/);
 assert.equal(hub.evidence(current,recall.ids[0]).source.accountId,'old');
 hub.withdrawSources(current,['7']);
 assert.deepEqual(hub.recent(current).map(r=>r.text),['旧号的蓝鲸风铃','没有撤回的盘子']);
 assert(hub.preserve(current,[{dir:'in',messageId:'7',userText:'新号的厨房台秤',time:200}],'archive'));
 assert.equal(hub.record(current,{localId:'replay',messageId:'7',text:'新号的厨房台秤'}),false);
 hub.close();f.switch('old');const again=make(f.make());
 assert.equal(again.record(meta,{localId:'late',messageId:'8',text:'已经撤回的原话'}),false);
 assert.deepEqual(again.recent(meta).map(r=>r.text),['旧号的蓝鲸风铃','没有撤回的盘子']);
 again.close();
});

test('material feedback resolves the original item through legacy, canonical and previously virtual filenames',()=>{
 const f=fixture('learning'),options={allowed:()=>true,config:()=>({enabled:true,passive:true}),roles:()=>[],signature:()=>''};
 const old=libraryFile('learning',meta);
 const doc={meta,epoch:'e',items:[{id:'card',kind:'expression',summary:'先给出具体例子'}],queue:[],topics:[],suppressed:[],status:null,log:[],applications:[
  {id:'use',at:1,status:'delivered',sources:[{scope:old,id:'card'}]},
 ]};
 f.storage.write(old,doc);f.switch('new');
 const m={...meta,accountId:'new'},next=createLearningMemory({...options,storage:f.make()});
 const [target]=next.snapshot(m).applications[0].feedbackOptions;
 assert.equal(target.scope,libraryFile('learning',m));
 assert.equal(next.feedback(m,{id:'use',target,rating:-1}).changed,1);next.close();
 const stable=libraryFile('learning',meta,PLUGIN_MEMORY_OWNER),canonical=f.files.get(stable);
 assert.equal(canonical.applications[0].materialReviews[0].scope,stable);
 // The previous shared implementation saved virtual references without
 // creating physical documents for the account that used the material.
 const virtual=libraryFile('learning',{...meta,accountId:'past-profile'});
 canonical.applications[0].sources[0].scope=virtual;
 f.switch('third');const third={...meta,accountId:'third'};
 const store=createPluginMemoryStorage('learning',{storage:f.storage,activeAccount:()=>third.accountId,location:()=>'/memory',memoryAccounts:()=>['past-profile']});
 const fresh=createLearningMemory({...options,storage:store}),[use]=fresh.snapshot(third).applications;
 assert.equal(use.materialReviews[0].scope,libraryFile('learning',third));
 assert.equal(use.feedbackOptions[0].scope,libraryFile('learning',third));
 assert.equal(fresh.feedback(third,{id:'use',target:use.feedbackOptions[0],rating:-1}).changed,0);
 assert.deepEqual(fresh.snapshot({...third,key:'private:67890'}).applications,[]);fresh.close();
});

test('expression queues and material corrections survive switching, with independent QQ receipts and private conversations',async()=>{
 let data,study;
 const store={read:()=>data&&structuredClone(data),write:v=>{data=structuredClone(v);}};
 const options={storage:store,allowed:()=>true,now:()=>1_000_000_000,ask:async(_rule,input)=>{study=JSON.parse(input);return '{"items":[]}';}};
 const old=createExpressionLearning(options),qq=(id,text)=>({role:'user',source:'qq',id,text});
 for(let i=1;i<=5;i++)old.observe(meta,qq(String(i),'旧号留的第'+i+'个练习'));
 const oldQueues=structuredClone(data.pending);
 const id='tieba-ref:cheer-the-win',words='好消息，申请终于通过了！';
 for(let i=0;i<3;i++){
  const auditId='use-'+i;
  old.hintDetailed(meta,words,{compact:true,auditId});
  old.recordOutcome(meta,{auditId,status:'delivered'});
  const [target]=old.snapshot(meta).applications[0].feedbackOptions;
  old.feedback(meta,{id:auditId,rating:-1,target});
 }
 const next=createExpressionLearning({...options,memoryAccounts:()=>['old','new']});
 const current={...meta,accountId:'new'},other={...current,key:'private:67890'};
 assert.equal(next.snapshot(other).pending,0);
 assert.equal(next.snapshot(current).pending,5);
 assert.equal(next.snapshot(current).applications.length,3);
 assert(!next.hintDetailed(current,words,{compact:true}).ids.includes(id));
 assert(next.hintDetailed(other,words,{compact:true}).ids.includes(id));
 assert.equal(next.observe(current,qq('1','新号独立的练习')),1);
 assert.equal(next.observe(current,qq('1','新号独立的练习')),0);
 assert.equal(next.observe(meta,qq('1','旧号留的第1个练习')),0);
 await next.learn(current,{force:true});
 assert.equal(study.utterances.length,6);
 Object.assign(data.pending,oldQueues); // A peer synced its old account file after the lesson.
 next.reload();assert.equal(next.snapshot(current).pending,0);
 assert.equal(next.observe(meta,qq('1','旧号留的第1个练习')),0);
 assert.equal(next.snapshot(current).references.find(row=>row.id===id).suspended,true);
});

test('same-number QQ receipts stay independent in the calendar, folded growth, and later historical extracts',()=>{
 const calendar=fixture('calendar'),growth=fixture('growth'),hubs=fixture('hub'),now=()=>Date.parse('2026-12-07T11:00:00+08:00');
 const lifeOptions={allowed:()=>true,now,config:()=>({life:{enabled:true},memory:{enabled:true,schedule:'daily'}}),roles:()=>[]};
 const growthOptions={allowed:()=>true,now,config:()=>({enabled:true}),basePersona:()=>'',sources:()=>[]};
 const other={...meta,accountId:'second',personaVersion:'v1'},next={...meta,accountId:'third',personaVersion:'v1'},period='day:2026-12-05';
 for(const [scope,label] of [[meta,'旧号的陶艺'],[other,'第二个号的盆栽']]){
  const legacy=createLifeMemory({...lifeOptions,storage:calendar.storage});
  legacy.record(scope,{dir:'in',time:now(),messageId:'7',userText:label});
  legacy.close();const d=calendar.files.get(libraryFile('calendar',scope));
  d.days=[{id:period,start:'2026-12-05',end:'2026-12-05',events:[{id:'shared-event',role:'user',text:label,quote:label,sourceIds:['7:part0'],originalIds:['7']}]}];
  growth.storage.write(libraryFile('growth',scope),{version:1,meta:scope,queue:[],history:[{id:period,changes:[
   {aspect:'interests',topic:label,text:label,sourceIds:['shared-event'],originalIds:['7']},
  ]}]});
 }
 calendar.switch('third');const thirdLife=createLifeMemory({...lifeOptions,storage:calendar.make()});
 assert.equal(thirdLife.snapshot(next).pendingDays[0].rows,2);
 assert(thirdLife.record(next,{dir:'in',time:now()+100,messageId:'7',userText:'第三个号的纸鸢'}));
 assert.equal(thirdLife.snapshot(next).pendingDays[0].rows,3);thirdLife.close();
 const getHub=()=>createMemoryHub({storage:hubs.make(),now,allowed:()=>true});
 hubs.switch('third');const index=getHub(),dayRows=calendar.files.get(libraryFile('calendar',next,PLUGIN_MEMORY_OWNER)).days[0].events;
 for(const row of dayRows)index.record(next,{id:'archive:'+row.id,role:'archive',origin:'archive',sourceIds:row.originalIds,text:row.text,at:now()});
 index.close();calendar.switch('second');growth.switch('second');hubs.switch('second');
 const live=createLifeMemory({...lifeOptions,storage:calendar.make()}),persona=createPersonaGrowth({...growthOptions,storage:growth.make()}),hub=getHub();
 for(const row of dayRows)assert.equal(hub.record(other,{id:'archive:'+row.id,role:'archive',origin:'archive',sourceIds:row.originalIds,text:row.text,at:now()}),false);
 const removed=live.withdrawSources('second',other.key,['7']);
 persona.withdrawSources('second',other.key,['7',...removed]);hub.withdrawSources(other,['7',...removed]);
 assert.deepEqual(live.snapshot(other).days[0].events.map(e=>e.text),['旧号的陶艺']);
 assert.equal(live.snapshot(other).pendingDays[0].rows,2);
 assert.deepEqual(persona.snapshot(other).history[0].changes.map(c=>c.text),['旧号的陶艺']);
 assert.deepEqual(hub.recent(other).map(r=>r.text),['旧号的陶艺']);
 const rejected=dayRows.find(r=>r.text==='第二个号的盆栽');
 assert.equal(hub.record(other,{id:'replayed',role:'archive',origin:'archive',sourceIds:rejected.originalIds,text:rejected.text}),false);
 live.close();persona.close();hub.close();
});
