import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync,writeFileSync,mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {join} from 'node:path';import {tmpdir} from 'node:os';
import {createPresetStickerPicker,libraryFeatures} from '../feature-library-functions.js';
import {createFeatureWorkshop} from '../feature-workshop.js';
import {selectIncomingBatch} from '../incoming-batch.js';import {contextTopicsFor} from '../context-demand.js';
const text=t=>({type:'text',data:{text:t}}),image={type:'image',data:{url:'https://example.org/sticker.png'}};
const row=(id,message,extra={})=>({key:'private:1',at:1000+id,payload:{user_id:'1',message_id:id,message,...extra}});
const args={segmentsOf:v=>v,textOf:p=>p.message.filter(s=>s.type==='text').map(s=>s.data.text).join('')};
test('rapid text, sticker image, follow-up retain order and all original IDs in one batch',()=>{
 const input=[row(1,[text('陪我看点恐怖的吧')]),row(2,[image]),row(3,[text('不要血腥的')])];const batch=selectIncomingBatch(input,1010,args);
 assert.deepEqual(batch.map(j=>j.payload.message_id),[1,2,3]);assert.deepEqual(batch.flatMap(j=>j.payload.message),[text('陪我看点恐怖的吧'),image,text('不要血腥的')]);
});
test('commands, another sender, sleep review, future arrivals and size limit keep independent boundaries',()=>{
 for(const next of [row(2,[text('/cancel')]),row(2,[text('别人')],{user_id:'2'}),row(2,[text('醒后')],{_sleepReview:true}),{...row(2,[text('以后')]),at:2000}])assert.equal(selectIncomingBatch([row(1,[text('先说')]),next],1010,args).length,1);
 assert.equal(selectIncomingBatch([row(1,[text('先说')]),row(2,[image])],1010,{...args,maxBytes:120}).length,1);
});
const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
test('actual chat admission follow-up interrupts the running turn and clears its pending admission',()=>{
 const start=source.indexOf('    const activeChat=chats.get(state.chats[key]?.sessionId);'),end=source.indexOf('    const carriesImage',start),block=source.slice(start,end);
 const queued={kind:'user',text:'先前的请求'},running={meta:{kind:'user',auditId:'first'}};const chat={inboundVersion:1,pendingTurns:[queued],turns:new Map([['turn',running]])};let cancels=0,saves=0;
 vm.runInNewContext(block,{key:'private:1',chats:new Map([['session',chat]]),state:{chats:{'private:1':{sessionId:'session'}}},clearSilenceTimer(){},clearAfterTimer(){},ctx:{sessionController:{cancel(){cancels++}}},featureState:{audits:[{id:'first',status:'queued'}]},saveFeatures(){saves++},log(){}});
 assert.equal(cancels,1);assert.equal(saves,1);assert.equal(chat.inboundVersion,2);assert.equal(chat.supersedingVersion,2);assert.equal(chat.pendingTurns.length,0);assert.equal(chat.turns.get('turn'),running);
});
test('real sticker segment parser supports Chinese colon and long saved names without exposing control text',()=>{
 const start=source.indexOf('  function burstSegments('),end=source.indexOf('\n  /**',start),fn=source.slice(start,end);
 const name='收藏_这是一个超过十六个字的长表情文件名称';const run=vm.runInNewContext(fn+'\nburstSegments',{FACE_IDS:{},settings:{stickerDisabled:[]},randomSticker:()=>'/sticker/random.png',resolveSticker:n=>n===name?'/sticker/long.png':null,stickersInGroup:g=>g==='开心'?[name]:[],log(){}});
 const out=JSON.parse(JSON.stringify(run('收到啦[表情包：'+name+']',{})));assert.deepEqual(out,[{type:'text',data:{text:'收到啦'}},{type:'image',data:{file:'/sticker/long.png'}}]);
 assert.equal(run('[表情包:开心]',{})[0].type,'image');assert(contextTopicsFor('给我发个表情包').includes('qq'));assert(contextTopicsFor('来斗图').includes('qq'));
});

test('normal sticker group selection uses tested ranking on enabled matching public images only',async t=>{
  const root=mkdtempSync(join(tmpdir(),'sticker-choice-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const bundled=join(root,'preset'),local=join(root,'local');
  mkdirSync(bundled);mkdirSync(local);
  const names=['纸鱼','小伞','停用','同名替换'];
  const group='开心';
  writeFileSync(join(bundled,'manifest.json'),JSON.stringify(names.map(name=>({name,file:name+'.png',group}))));
  for(const name of names){
    writeFileSync(join(bundled,name+'.png'),'public '+name);
    writeFileSync(join(local,name+'.png'),name==='同名替换'?'owner private image':'public '+name);
  }
  writeFileSync(join(local,'另一个联系人的收藏.png'),'private chat');
  const settings={activeAccountId:'acct',stickers:{enabled:true},stickerDisabled:['停用'],stickerGroup:Object.fromEntries([...names,'另一个联系人的收藏'].map(n=>[n,group]))};
  const scope={accountId:'acct',personaId:'p'},chat={key:'private:test'};
  const shop=createFeatureWorkshop({directory:()=>join(root,'workshop'),catalog:libraryFeatures});
  const act=(action,options={})=>shop.act({action,name:'sticker.pick',...options},scope,()=>{});
  const base=await act('read');
  assert.match(base.source,/function stickerGroupScores/);
  const input={group,entries:[{name:'纸鱼',group,note:''},{name:'小伞',group,note:''}]};
  const changed=await act('test',{revision:base.revision,input,expected:[0,8],source:"({entries})=>entries.map(e=>e.name==='小伞'?8:0)"});
  await act('enable',{revision:base.revision,token:changed.token});
  let disableDuring=false;
  const start=source.indexOf('  async function rankedStickerBurst(');
  const end=source.indexOf('\n  /**',start);
  const parserStart=source.indexOf('  function burstSegments(');
  const parserEnd=source.indexOf('\n  /**',parserStart);
  const run=vm.runInNewContext(source.slice(start,end)+'\n'+source.slice(parserStart,parserEnd)+'\nrankedStickerBurst',{
    settings,activePersona:()=>({id:'p'}),pickPresetSticker:createPresetStickerPicker(bundled),
    resolveSticker:name=>Object.hasOwn(settings.stickerGroup,name)?join(local,name+'.png'):null,
    stickersInGroup:()=>{throw Error('Unexpected unrestricted group fallback');},FACE_IDS:{开心:123},log(){},
    featureWorkshop:{invoke:async(s,id,args)=>{
      assert.equal(s.accountId,scope.accountId);assert.equal(s.personaId,scope.personaId);assert.equal(id,'sticker.pick');
      assert.deepEqual(args.entries.map(e=>e.name),['纸鱼','小伞']);
      assert.doesNotMatch(JSON.stringify(args),/另一个联系人|同名替换|停用|local|private/);
      const scores=await shop.invoke(scope,id,args);
      if(disableDuring)settings.stickerDisabled.push('小伞');
      return scores;
    }},
  });
  const result=await run('好家伙[表情包：开心]',chat);
  assert.equal(result[1].type,'image');
  assert.equal(result[1].data.file,join(bundled,'小伞.png'));
  disableDuring=true;
  assert.equal(await run('[表情包:开心]',chat),null);
  settings.stickers.enabled=false;
  assert.equal(await run('[表情包:开心]',chat),null);
});
