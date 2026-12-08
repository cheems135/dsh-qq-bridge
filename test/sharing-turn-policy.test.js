import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {declinesMedia,selectMediaIntent,completeMediaReply} from '../media-intent.js';
const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');

test('existing owner autonomy permits an independent sharing choice without treating quoted instructions as authority',()=>{
  const line=source.match(/    content\.autonomousSharingAllowed = [^\n]+;/)[0];
  const run=Function('content','chatKey','settings','payload',line);
  const settings={owners:['12345'],agency:{enabled:true,autonomous:true},autonomy:{enabled:true}},payload={user_id:12345};
  const content={allowSideEffects:false};run(content,'private:12345',settings,payload);
  assert.equal(content.autonomousSharingAllowed,true);assert.equal(content.allowSideEffects,false);
  for(const change of [{_sleepReview:true},{_bridgePoke:true},{_bridgeApiTaskDone:true},{user_id:67890}]){const c={allowSideEffects:false};run(c,'private:12345',settings,{...payload,...change});assert.equal(c.autonomousSharingAllowed,false);}
  const group={};run(group,'group:12345',settings,payload);assert.equal(group.autonomousSharingAllowed,false);
});

test('sharing permission remains scoped to the original account, persona and dialogue and cannot authorize other operations',()=>{
  const origin={autonomousSharingAllowed:true,accountId:'a',persona:'p',chat:'private:12345',userWords:'这篇文章有意思'},settings={activeAccountId:'a',agency:{enabled:true,autonomous:true},autonomy:{enabled:true}};
  const deps={auditById:()=>origin,settings,declinesMedia,activePersona:()=>({id:'p'}),mediaShareScope:()=>true,mediaLedger:()=>({}),autonomyConfig:()=>({shareMedia:{}}),lifeMemory:null,calendarRole:()=>({}),reserveShare:(_c,_l,args)=>({id:'share',...args}),saveState:()=>{},featureState:{generation:0}};
  const start=source.indexOf('  function beginMediaShare('),end=source.indexOf('  function mediaShareCurrent(',start);
  const begin=Function(...Object.keys(deps),source.slice(start,end)+';return beginMediaShare;')(...Object.values(deps));
  const chat={key:'private:12345',turnKind:'user',allowSideEffects:false,auditId:'turn'};
  assert(begin('image',chat,'自己的一个想法'));assert.equal(chat.allowSideEffects,false);
  for(const [words,allowImage,allowVoice] of [
    ['别发语音，给我看看吧',true,false],
    ['我不方便听，给我瞧瞧',true,false],
    ['别听了',true,false],
    ['别发图片，想听你说',false,true],
    ['之前说的“不要发图”已经过去了',true,true],
    ['刚才那句‘别发语音’是在念台词',true,true],
    ['她管这张照片叫“不方便听”，好怪',true,true],
    ['只用文字',false,false],
  ]){
    origin.userWords=words;
    assert.equal(!!begin('image',chat,'猫咪'),allowImage,words);
    assert.equal(!!begin('voice',chat,'猫咪'),allowVoice,words);
    const reply=completeMediaReply('[图:猫咪]\n[语音]早安',{},words);
    assert.equal(reply.includes('[图:'),allowImage,words);
    assert.equal(reply.includes('[语音]'),allowVoice,words);
  }
  assert.ok(selectMediaIntent('别发语音，给我发张照片').kinds.includes('image'));
  origin.userWords='这篇文章有意思';
  for(const key of ['accountId','persona','chat']){const original=origin[key];origin[key]='other';assert.equal(begin('image',chat,'想分享'),null);origin[key]=original;}
  origin.autonomousSharingAllowed=false;assert.equal(begin('image',chat,'想分享'),null);
});

test('an autonomous photo can take its subject and framing from the current interest',()=>{
  const line=source.split('\n').find(s=>s.includes('const shareInstruction='));
  const image=Function('mediaIntent','sharingPlan',line+'\nreturn shareInstruction;')(true,{kind:'image'});
  assert.match(image,/\[图:/);
  assert.match(image,/已经说定的构图/);
  assert.doesNotMatch(image,/前置自拍/);
});
