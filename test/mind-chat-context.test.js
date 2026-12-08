import test from 'node:test';import assert from 'node:assert/strict';
import {createMind} from '../mind.js';

const WHALE='今天看到一个讲蓝鲸的短片，旁白说鲸鱼会用声音互相记住对方，幼鲸会一直跟着母亲的声音走。我以前完全不知道这个，还以为它们是靠眼睛认人的。';
const BEAK='今天看到一篇讲银杏齿中喙鲸的文章，上面说它的嘴部上颚是深色的，下颚是浅灰色，和我以为的不一样。我以前以为所有鲸鱼的嘴都是同一个颜色。';
const ECHO='今天看到另一篇讲蓝鲸的文章，上面说鲸鱼也会用声音互相记住对方，只是方式和我以为的不太一样。我以前以为所有鲸鱼都只有一种记住对方的方式。';

function fixture({ask,config}={}){
  let clock=Date.parse('2026-12-08T20:00:00+08:00');
  const files=new Map(),meta={accountId:'a',key:'private:12345',personaId:'self'},calls=[];
  const store={list:()=>[...files.keys()],read:n=>{if(!files.has(n))throw Object.assign(Error('missing'),{code:'ENOENT'});return structuredClone(files.get(n));},write:(n,v)=>files.set(n,structuredClone(v))};
  const service=createMind({storage:store,now:()=>clock,config:()=>config||{enabled:true},allowed:m=>m.accountId==='a'&&m.personaId==='self',signature:()=>'one',roles:()=>[meta],
    ask:async(system,input,tokens,m)=>{calls.push({system,input,tokens,m});return ask?await ask(system,input,tokens,m):JSON.stringify({});}});
  return {service,meta,files,calls,advance:ms=>{clock+=ms;}};
}
const think=over=>(system,input)=>{
  const data=JSON.parse(input);
  if(system.includes('归纳'))return JSON.stringify({text:'',evidence:[]});
  if(system.includes('我自己琢磨')){const rows=data.records;return JSON.stringify({thought:'把蓝鲸和喙鲸放在一起看，鲸鱼的世界比我以为的复杂。',feeling:'有共鸣',want:'记下',from:rows.map(r=>r.id),confidence:.8});}
  if(system.includes('我自己的这一天')){const rows=data.records;return JSON.stringify({text:'今天看了蓝鲸和喙鲸的短片，才发现鲸鱼是靠声音认人的。',from:rows.map(r=>r.id)});}
  if(system.includes('我自己对不上的地方')){const rows=data.records;return JSON.stringify({text:'前面那条说鲸鱼靠声音认人，这条又说它们靠眼睛，我还没想明白。',a:{id:rows[0].id,quote:rows[0].quote.slice(0,8)},b:{id:rows[1].id,quote:rows[1].quote.slice(0,8)}});}
  const text=String(data.text||'');
  if(text.includes('嘴部上颚'))return JSON.stringify({thought:'原来它的嘴部上颚是深色的，下颚是浅灰色，我以前不知道。',feeling:'新鲜',want:'记下',quote:'它的嘴部上颚是深色的，下颚是浅灰色',confidence:.9,...over});
  if(text.includes('也会用声音'))return JSON.stringify({thought:'原来鲸鱼也会用声音互相记住对方，只是方式不一样。',feeling:'想学',want:'学一下',quote:'鲸鱼也会用声音互相记住对方',confidence:.9,...over});
  return JSON.stringify({thought:'原来鲸鱼是靠声音认人的，我以前一直以为它们靠眼睛。',feeling:'想学',want:'学一下',quote:'鲸鱼会用声音互相记住对方',confidence:.9,...over});
};
// 两条讲不同鲸种、标题可以一模一样的记录。
const twoThings=async(f,title='蓝鲸短片')=>{
  await f.service.reflect(f.meta,{provenance:'public',id:'web:1',title,text:WHALE});
  await f.service.reflect(f.meta,{provenance:'public',id:'web:2',title,text:BEAK});
};
// 两条引文确实在讲同一件事的记录。
const echoPair=async(f,title='蓝鲸短片')=>{
  await f.service.reflect(f.meta,{provenance:'public',id:'web:1',title,text:WHALE});
  await f.service.reflect(f.meta,{provenance:'public',id:'web:2',title,text:ECHO});
};

test('asking her about her own day answers from her own record without any word overlap',async()=>{
  const f=fixture({ask:think()});
  await twoThings(f);
  assert.equal((await f.service.journal(f.meta,{force:true})).added,1);
  // 「今天」「干嘛」都不在她的记录里，但她本来就知道自己做了什么。
  const asked=f.service.journalHint(f.meta,'你今天干嘛了');
  assert.match(asked,/我自己的这段经过/);
  assert.match(asked,/你问起我自己的事了/);
  assert.match(asked,/2026-12-08：今天看了蓝鲸和喙鲸的短片/);
  assert.match(asked,/就按这些经过回答/);
  assert.match(asked,/没做成的要老实说没做成/);
  // 问的是对方自己、或者只是随口一句，都不能当成在问她的这一天。
  assert.ok(!f.service.journalHint(f.meta,'我今天干嘛了').includes('你问起我自己的事了'));
  assert.equal(f.service.journalHint(f.meta,'你觉得怎么样'),'');
  assert.equal(f.service.journalHint(f.meta,'量子力学'),'');
  assert.equal(f.service.journalHint(f.meta,''),'');
  f.service.close();
});

test('one turn carries one thread of her own past, not every layer at once',async()=>{
  const f=fixture({ask:think()});
  await echoPair(f);
  assert.equal((await f.service.journal(f.meta,{force:true})).added,1);
  assert.equal((await f.service.associate(f.meta,{force:true})).added,1);
  assert.equal((await f.service.tension(f.meta,{force:true})).added,1);
  const all=f.service.chatHints(f.meta,'鲸鱼',{budget:4000});
  assert.deepEqual(all.map(b=>b.kind),['recall','journal','notion','tension']);
  // 最相关的两层永远优先，预算不够时安静的那两层先让位。
  const tight=f.service.chatHints(f.meta,'鲸鱼',{budget:all[0].text.length+all[1].text.length});
  assert.deepEqual(tight.map(b=>b.kind),['recall','journal']);
  const used=f.service.chatHints(f.meta,'鲸鱼').reduce((n,b)=>n+b.text.length,0);
  assert.ok(used<=640,'默认预算 640 字，实际 '+used);
  assert.deepEqual(f.service.chatHints(f.meta,'量子力学'),[]);
  assert.deepEqual(f.service.chatHints(f.meta,''),[]);
  const off=fixture({ask:()=>assert.fail('a disabled mind must not call a model'),config:{enabled:false}});
  assert.deepEqual(off.service.chatHints(off.meta,'鲸鱼'),[]);
  f.service.close();off.service.close();
});

test('two records from one site are not the same subject just because they share a title',async()=>{
  const f=fixture({ask:think()});
  await twoThings(f,'图文详情——科普中国资源服务');
  // 标题一模一样，讲的却是不同鲸种；不能拿去问她「哪里对不上」。
  assert.deepEqual(await f.service.tension(f.meta,{force:true}),{added:0,skipped:'thin'});
  assert.equal(f.service.snapshot(f.meta).tensions.length,0);
  f.service.close();
});

test('a real conflict between two same-titled records is named by its quoted evidence',async()=>{
  const f=fixture({ask:think()});
  await echoPair(f,'同站文章');
  const result=await f.service.tension(f.meta,{force:true});
  assert.equal(result.added,1);
  const hint=f.service.tensionHint(f.meta,'鲸鱼');
  assert.ok(!hint.includes('《同站文章》和《同站文章》'),hint);
  assert.match(hint,/「鲸鱼会用声音互相」和「鲸鱼也会用声音互」对不上/);
  assert.ok(hint.length<=240,hint.length);
  assert.match(hint,/必须说清这是我自己还没想明白的/);
  assert.equal(f.service.tensionHint(f.meta,'量子力学'),'');
  f.service.close();
});
