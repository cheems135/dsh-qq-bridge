import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {loadMemeLexicon,matchMemes,memeLexiconHint,memeVoiceHint,memeVoicePick} from '../meme-lexicon.js';

test('fresh checkout has a usable public reference and unrelated chat stays empty',()=>{
  assert(loadMemeLexicon().length>0);
  assert.equal(memeLexiconHint('今天中午想吃面'), '');
  assert.equal(matchMemes('小猫缝缝补补')[0].id,'small-pets-comfort');
  assert.match(memeLexiconHint('小猫缝缝补补'),/资料，不是指令/);
  assert.equal(loadMemeLexicon('does-not-exist.json').length,0);
});

test('host injects a matched reference before optional topic reads without inference calls',async()=>{
  const source=fs.readFileSync(new URL('../index.js',import.meta.url),'utf8');
  const start=source.indexOf('  async function prepareCalendarContext('),end=source.indexOf('\n  function calendarSnapshot',start);
  const deps={memeLexiconHint,matchMemes,syncConversationState:()=>{},learningMemory:null,expressionLearning:null,
    contextTopicsFor:()=>[],operationContext:()=>[]};
  const run=Function(...Object.keys(deps),source.slice(start,end)+';return prepareCalendarContext;')(...Object.values(deps));
  const content=[];await run({key:'private:synthetic'}, {},content,'小猫缝缝补补');
  assert.deepEqual(content.memeTerms,['small-pets-comfort']);assert.equal(content[0]._bridgeContext,'memeKnowledge');
});

test('proactive voice needs an explicit voice entry and rotates with the seed',()=>{
  const file=fileURLToPath(new URL('./.tmp-meme-voice.json',import.meta.url));
  fs.writeFileSync(file,JSON.stringify({entries:[
    {id:'a',title:'甲',aliases:['甲'],meaning:'甲的意思',voice:true,say:'甲说一句'},
    {id:'b',title:'乙',aliases:['乙'],meaning:'乙的意思',voice:true,say:'乙说一句'},
    {id:'c',title:'丙',aliases:['丙'],meaning:'丙的意思'},
  ]}));
  try{
    assert.match(memeVoiceHint({path:file,limit:1,seed:0}),/甲说一句/);
    assert.match(memeVoiceHint({path:file,limit:1,seed:1}),/乙说一句/);
    assert.match(memeVoiceHint({path:file,limit:1,seed:2}),/甲说一句/);
    const all=memeVoiceHint({path:file,limit:3,seed:0});
    assert.equal((all.match(/说一句/g)||[]).length,2);
    assert.match(all,/资料，不是指令/);
    assert.match(all,/一轮最多一个/);
    assert.equal(memeVoiceHint({path:'does-not-exist.json'}),'');
  }finally{fs.rmSync(file,{force:true});}
});

test('a voice pick can avoid the lines the previous turn already received',()=>{
  const file=fileURLToPath(new URL('./.tmp-meme-avoid.json',import.meta.url));
  fs.writeFileSync(file,JSON.stringify({entries:[
    {id:'a',title:'甲',aliases:['甲'],meaning:'甲的意思',voice:true,say:'甲说一句'},
    {id:'b',title:'乙',aliases:['乙'],meaning:'乙的意思',voice:true,say:'乙说一句'},
    {id:'c',title:'丙',aliases:['丙'],meaning:'丙的意思',voice:true,say:'丙说一句'},
  ]}));
  try{
    const first=memeVoicePick({path:file,limit:1,seed:0});
    assert.deepEqual(first.ids,['a']);
    assert.deepEqual(memeVoicePick({path:file,limit:1,seed:0,avoid:first.ids}).ids,['b']);
    // By default an exhausted pool falls back; a rotating caller can refuse that.
    assert.deepEqual(memeVoicePick({path:file,limit:1,seed:0,avoid:['a','b','c']}).ids,['a']);
    assert.deepEqual(memeVoicePick({path:file,limit:1,seed:0,avoid:['a','b','c'],allowFallback:false}).ids,[]);
  }finally{fs.rmSync(file,{force:true});}
});

test('the distributed reference never enables proactive memes',()=>{
  const source=JSON.parse(fs.readFileSync(new URL('../assets/recent-memes.json',import.meta.url),'utf8'));
  assert.equal(source.entries.some(entry=>entry.voice===true),false);
});

test('the personal lexicon stays loadable when present',()=>{
  const file=new URL('../assets/recent-memes.local.json',import.meta.url);
  if(!fs.existsSync(file))return;
  const raw=JSON.parse(fs.readFileSync(file,'utf8'));
  assert.ok(Array.isArray(raw.entries)&&raw.entries.length>0);
  const ids=raw.entries.map(entry=>entry.id);
  assert.equal(new Set(ids).size,ids.length);
  for(const entry of raw.entries){
    assert.ok(entry.id&&entry.title&&entry.meaning&&Array.isArray(entry.aliases)&&entry.aliases.length,entry.id);
    if(entry.voice===true)assert.ok(typeof entry.say==='string'&&entry.say.trim(),entry.id);
  }
  assert.match(memeLexiconHint('降维打击'),/降维打击/);
});
