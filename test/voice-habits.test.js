import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {personalVoiceHint,voiceHabitsHint} from '../voice-habits.js';

test('a missing habits file keeps the hint empty',()=>{
  assert.equal(voiceHabitsHint({path:'does-not-exist.json'}),'');
});

test('habits are listed as long-term preference, never as fresh words',()=>{
  const file=fileURLToPath(new URL('./.tmp-voice-habits.json',import.meta.url));
  fs.writeFileSync(file,JSON.stringify({habits:['句末不要用句号','他爱说嘿嘿嘿','   ']}));
  try{
    const hint=voiceHabitsHint({path:file});
    assert.match(hint,/长期偏好/);
    assert.match(hint,/句末不要用句号/);
    assert.match(hint,/不要复读他的口头禅/);
    assert.equal((hint.match(/^- /gm)||[]).length,2);
  }finally{fs.rmSync(file,{force:true});}
});

test('personal voice stays out of group chat and reserved or disabled companion modes',()=>{
  assert.equal(personalVoiceHint('group:1',{enabled:true,expressionMode:'free'}),'');
  assert.equal(personalVoiceHint('',{enabled:true,expressionMode:'free'}),'');
  assert.equal(personalVoiceHint('private:1',{enabled:false,expressionMode:'free'}),'');
  assert.equal(personalVoiceHint('private:1',{enabled:true,expressionMode:'reserved'}),'');
  assert.equal(typeof personalVoiceHint('private:1',{enabled:true,expressionMode:'free'}),'string');
});

test('a retried turn keeps its hint while the next turn gets different lines',()=>{
  const key='private:rotate-1',config={enabled:true,expressionMode:'free'};
  const first=personalVoiceHint(key,config,{seed:0,limit:3,turn:'turn-1'});
  assert.equal(personalVoiceHint(key,config,{seed:0,limit:3,turn:'turn-1'}),first);
  const next=personalVoiceHint(key,config,{seed:0,limit:3,turn:'turn-2'});
  if(!/可以自己抛的梗/.test(first))return;
  assert.notEqual(next,first);
});

test('an earlier turn keeps its own lines even after another turn picked in between',()=>{
  const key='private:rotate-2',config={enabled:true,expressionMode:'free'};
  const first=personalVoiceHint(key,config,{seed:0,limit:3,turn:'turn-1'});
  if(!/可以自己抛的梗/.test(first))return;
  const second=personalVoiceHint(key,config,{seed:0,limit:3,turn:'turn-2'});
  const planned=personalVoiceHint(key,config,{seed:0,limit:3,turn:'plan:x'});
  assert.notEqual(second,first);
  assert.notEqual(planned,second);
  assert.equal(personalVoiceHint(key,config,{seed:0,limit:3,turn:'turn-1'}),first);
  assert.equal(personalVoiceHint(key,config,{seed:0,limit:3,turn:'turn-2'}),second);
});

test('an exhausted lexicon relaxes the oldest turns instead of repeating the same lines',()=>{
  const file=fileURLToPath(new URL('./.tmp-voice-exhaust.json',import.meta.url));
  fs.writeFileSync(file,JSON.stringify({entries:['a','b','c','d','e','f','g'].map(id=>({id,title:id,aliases:[id],meaning:id+'的意思',voice:true,say:id+'说一句'}))}));
  try{
    const key='private:exhaust-1',config={enabled:true,expressionMode:'free'};
    // Seven entries, three per turn: by the third turn nothing new is left.
    const hints=[1,2,3].map(n=>personalVoiceHint(key,config,{seed:0,limit:3,turn:'turn-'+n,path:file}));
    const picks=hints.map(hint=>{const start=hint.indexOf('【可以自己抛的梗');if(start<0)return [];const rest=hint.slice(start),end=rest.indexOf('\n【',1);return (end<0?rest:rest.slice(0,end)).match(/^- ([a-g])：/gm)||[];}).map(lines=>lines.map(line=>line.slice(2,3)));
    assert.deepEqual(picks[0],['a','b','c']);
    assert.deepEqual(picks[1],['d','e','f']);
    assert.deepEqual(picks[2],['g']);
  }finally{fs.rmSync(file,{force:true});}
});

test('a lexicon with nothing new left skips the meme for that turn and recovers',()=>{
  const file=fileURLToPath(new URL('./.tmp-voice-skip.json',import.meta.url));
  fs.writeFileSync(file,JSON.stringify({entries:['a','b','c'].map(id=>({id,title:id,aliases:[id],meaning:id+'的意思',voice:true,say:id+'说一句'}))}));
  try{
    const key='private:skip-1',config={enabled:true,expressionMode:'free'};
    const hints=[1,2,3].map(n=>personalVoiceHint(key,config,{seed:0,limit:3,turn:'turn-'+n,path:file}));
    const picks=hints.map(hint=>{const start=hint.indexOf('【可以自己抛的梗');if(start<0)return [];const rest=hint.slice(start),end=rest.indexOf('\n【',1);return (end<0?rest:rest.slice(0,end)).match(/^- ([a-c])：/gm)||[];}).map(lines=>lines.map(line=>line.slice(2,3)));
    assert.deepEqual(picks[0],['a','b','c']);
    assert.deepEqual(picks[1],[]);
    assert.deepEqual(picks[2],['a','b','c']);
    assert.equal(personalVoiceHint(key,config,{seed:0,limit:3,turn:'turn-2',path:file}),hints[1]);
  }finally{fs.rmSync(file,{force:true});}
});
