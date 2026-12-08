import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source = readFileSync(new URL('../index.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
function declaration(name) {
  const match = source.match(new RegExp('^  (?:async )?function ' + name + '\\([^]*?^  \\}', 'm'));
  assert.ok(match, name);
  return match[0];
}
const owner = 'private:owner', shared = 'private:shared', other = 'private:other';
function fixture(cardId = 'custom', failSave = false) {
  const settings = {activePersonaId:'default', contactProfiles:{[owner]:{personaId:cardId}, [shared]:{personaId:cardId}},
    personae:[{id:'default',prompt:'Default original'}, {id:'custom',prompt:'Custom original'}], presetPrompts:{},
    voice:{enabled:false}, stickers:{enabled:false}};
  const state = {chats:Object.fromEntries([owner,shared,other].map(key => [key,{sessionId:key}]))};
  const changes = [], replies = [], reviews = [];
  const deps = {settings,state,featureState:{},operationReviews:new Map(),groupAttention:new Map(),effectiveUsers:()=>[],
    effectiveGroups:()=>[],featureProfile:key=>settings.contactProfiles[key]||{},textHash:text=>text,readPresetPrompt:()=>'Built-in card',
    naturalPersonaText:text=>text,DEFAULT_BASE_PERSONA:'Built-in self',
    resetPersonaContext:key=>{ changes.push(key); delete state.chats[key]; },saveFeatures:()=>{},sendText:(_,text)=>replies.push(text),
    reviewOperation:async(...args)=>reviews.push(args),log:()=>{},socket:null,INTELLIGENCE_EFFORT:{},
    saveSettings:({strict})=>{ assert.equal(strict,true); Object.assign(settings, structuredClone(settings)); if(failSave) throw Error('write failed'); }};
  const functions = ['personaById','baseActivePersona','personaCardText','personaContextIdentity','snapshotPersonaContexts','reconcilePersonaContexts',
    'replaceCustomCard','editChatPersona','handleOwnerCommand','applyOwnerMarker'].map(declaration).join('\n');
  const {slash,marker,snapshot,reconcile}=Function(...Object.keys(deps),functions+'\nconst activePersona=baseActivePersona; return {slash:handleOwnerCommand, marker:applyOwnerMarker,snapshot:snapshotPersonaContexts,reconcile:reconcilePersonaContexts};')(...Object.values(deps));
  const chat = {key:owner,isOwner:true};
  return {settings,state,changes,replies,reviews,snapshot,reconcile,slash:line=>slash(chat,line),marker:value=>marker(chat,'人设',value)};
}

test('owner slash and setting marker edit the selected contact card and invalidate only its sessions',async()=>{
  for(const entry of ['slash','marker']){
    const f=fixture();
    if(entry==='slash')await f.slash('／人设 Literal card with spaces');
    else { await f.marker('Literal card with spaces'); assert.deepEqual(f.reviews,[['settings','人设=Literal card with spaces',owner]]); }
    assert.deepEqual(f.settings.personae.map(p=>p.prompt),['Default original','Literal card with spaces']);
    assert.deepEqual(new Set(f.changes),new Set([owner,shared]));
    assert.deepEqual(Object.keys(f.state.chats),[other]);
  }
  const f=fixture();
  await f.slash('/状态');
  assert.match(f.replies.at(-1),/人设 custom/);
});

test('built-in overrides, empty cards, unchanged edits and save failures preserve the right data',async()=>{
  const builtin=fixture('whale');
  await builtin.slash('/人设 Edited preset');
  assert.deepEqual(builtin.settings.presetPrompts,{whale:'Edited preset'});
  assert.deepEqual(builtin.settings.personae.map(p=>p.prompt),['Default original','Custom original']);
  const empty=fixture('self');
  assert.match(await empty.marker('Edited self card'),/人设改好了/);
  assert.equal(empty.settings.basePersona,'Edited self card');
  assert.deepEqual(new Set(empty.changes),new Set([owner,shared]));
  const same=fixture();
  await same.marker('Custom original');
  assert.deepEqual(same.changes,[]);
  for(const id of ['whale','custom']){
    const failure=fixture(id,true);
    await assert.rejects(failure.marker('New text'),/write failed/);
    assert.deepEqual(failure.settings.presetPrompts,{});
    assert.deepEqual(failure.settings.personae.map(p=>p.prompt),['Default original','Custom original']);
    assert.deepEqual(failure.changes,[]);
  }
});

test('renaming a legacy custom card preserves both parts and an explicit rewrite replaces its full text',async()=>{
  const f=fixture();
  f.settings.presetPrompts={custom:'Older second part',default:'Unrelated part'};
  const replace=Function('settings',declaration('replaceCustomCard')+'\nreturn replaceCustomCard;')(f.settings);
  replace(f.settings.personae[1],'New name');
  assert.equal(f.settings.personae[1].prompt,'Custom original');
  assert.equal(f.settings.presetPrompts.custom,'Older second part');
  await f.slash('/人设 New complete wording');
  assert.equal(f.settings.personae[1].prompt,'New complete wording');
  assert.deepEqual(f.settings.presetPrompts,{default:'Unrelated part'});
});

test('incoming slash dispatch accepts Chinese commands at whitespace or end only for the owner',()=>{
  const condition=source.match(/if \((chat\.isOwner === true && [^\n]+?\.test\(text\))\) \{\n\s+void handleOwnerCommand\(chat, text\)/);
  assert.ok(condition);
  const allowed=Function('chat','text','return '+condition[1]);
  for(const cmd of ['/人设 改当前卡','／人设\n两行','/状态','/HELP']){
    assert.equal(allowed({isOwner:true},cmd),true);
    assert.equal(allowed({isOwner:false},cmd),false);
  }
  for(const text of ['/人设abc','/人设有点变了','说说 /状态']) assert.equal(allowed({isOwner:true},text),false);
});

test('preview, calendar and growth use the same card text without borrowing a parent or private chat growth',()=>{
  const settings = {personae:[{id:'empty',name:'E',preset:'whale',prompt:''},{id:'both',name:'B',preset:'whale',prompt:'Handwritten'}],
    presetNames:{whale:'Renamed whale'},presetPrompts:{both:'Additional text'},basePersona:'Private self'};
  const presetReads=[];
  const deps = {settings,readPresetPrompt:id=>{presetReads.push(id);return 'Parent card';},naturalPersonaText:s=>s,
    calendarSafeText:s=>s,calendarMeta:(key,personaId)=>({key,personaId}),personaGrowth:{hint:meta=>meta.key?'Private growth':'General growth'}};
  const preview = source.match(/const previewPersona = ([^;]+);/)[1];
  const growth = source.match(/personaGrowth=createPersonaGrowth\([^\n]*?basePersona:(.+?),signature:/)[1];
  const code = ['personaById','personaCardText','calendarRole','growthPersonaText'].map(declaration).join('\n');
  const host = Function(...Object.keys(deps),code+'\nreturn {preview:id=>personaCardText('+preview+'),calendar:calendarRole,growth:'+growth+'};')(...Object.values(deps));
  for(const id of ['empty','config','self','removed']){
    assert.equal(host.preview(id).text,'');
    assert.equal(host.growth({personaId:id,key:owner}),id==='removed'?'':'Private self');
    assert.equal(host.growth({personaId:id,key:''}),'');
    const role=host.calendar(id);
    assert.deepEqual(role.meta,{key:'',personaId:id});
    assert.match(role.prompt,/按当前自我身份/);
    assert.doesNotMatch(role.prompt,/Parent card|Private/);
  }
  const full='Additional text\n\nHandwritten';
  assert.equal(host.preview('both').text,full);
  assert.equal(host.calendar('both').prompt,full+'\nGeneral growth');
  assert.equal(host.growth({personaId:'both',key:owner}),full);
  assert.deepEqual(presetReads,[]);
  assert.equal(host.preview('whale').text,'Parent card');
  assert.equal(host.calendar('whale').name,'Renamed whale');
  assert.equal(host.growth({personaId:'whale',key:owner}),'Parent card');
});

test('switching transport alone keeps the persona history floor and epoch',()=>{
  const f=fixture();
  f.settings.activeAccountId='transport-a';
  const before=f.snapshot();
  f.settings.activeAccountId='transport-b';
  f.reconcile(before);
  assert.deepEqual(f.changes,[]);
  f.settings.personae[1].prompt+=' Changed.';
  f.reconcile(before);
  assert.deepEqual(new Set(f.changes),new Set([owner,shared]));
});
