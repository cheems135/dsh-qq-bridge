import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeQqPoke,createPokeBursts,withPokeCount,POKE_GATHER_MS,POKE_BURST_MS} from '../qq-poke.js';

const pokeEvent=(actor='12345',group='',time=100)=>({post_type:'notice',notice_type:'notify',sub_type:'poke',self_id:'99999',user_id:actor,target_id:'99999',...(group?{group_id:group}:{}),time});
const bodyOf=event=>event.message.at(-1).data.text;

function clock(){
  const timers=new Map();let at=1000,id=0;
  return {
    now:()=>at,
    setTimer:(fn,ms)=>{const t=++id;timers.set(t,{fn,at:at+ms});return t;},
    clearTimer:t=>{timers.delete(t);},
    advance(ms){at+=ms;for(const [t,row] of [...timers])if(row.at<=at){timers.delete(t);row.fn();}},
    pending:()=>timers.size
  };
}
const burstsFor=(c,seen)=>createPokeBursts({now:c.now,setTimer:c.setTimer,clearTimer:c.clearTimer,flush:(event,approved)=>seen.push({event,approved})});

test('a single poke keeps its original wording and reaches her exactly once',()=>{
  const c=clock(),seen=[],bursts=burstsFor(c,seen);
  bursts.hold(normalizeQqPoke(pokeEvent()),false);
  assert.equal(seen.length,0);
  c.advance(POKE_GATHER_MS);
  assert.equal(seen.length,1);
  assert.match(bodyOf(seen[0].event),/当前发言者刚戳了你一下/);
  assert.equal(seen[0].approved,false);
  assert.equal(bursts.pending(),0);
});
test('consecutive pokes from one person collapse into one reply that says how many',()=>{
  const c=clock(),seen=[],bursts=burstsFor(c,seen);
  for(let i=0;i<5;i++){bursts.hold(normalizeQqPoke(pokeEvent('12345','',100+i)),true);c.advance(500);}
  assert.equal(seen.length,0);
  c.advance(POKE_GATHER_MS);
  assert.equal(seen.length,1);
  assert.match(bodyOf(seen[0].event),/当前发言者刚连着戳了你 5 下/);
  assert.match(bodyOf(seen[0].event),/不是他说出的文字/);
  assert.equal(seen[0].approved,true);
});
test('something that is not a poke at her never reaches her',()=>{
  const c=clock(),seen=[],bursts=burstsFor(c,seen);
  assert.equal(normalizeQqPoke({post_type:'notice',notice_type:'notify',sub_type:'poke',self_id:'99999',user_id:'12345',target_id:'54321',time:1}),null);
  assert.equal(normalizeQqPoke({post_type:'message',message_type:'private',self_id:'99999',user_id:'12345',message:[]}),null);
  assert.equal(normalizeQqPoke(pokeEvent('99999')),null);
  c.advance(POKE_BURST_MS);
  assert.equal(seen.length,0);
  assert.equal(bursts.pending(),0);
});
test('other people and other chats keep their own pokes',()=>{
  const c=clock(),seen=[],bursts=burstsFor(c,seen);
  bursts.hold(normalizeQqPoke(pokeEvent('12345')),false);
  bursts.hold(normalizeQqPoke(pokeEvent('54321')),false);
  bursts.hold(normalizeQqPoke(pokeEvent('12345','777777')),false);
  c.advance(POKE_GATHER_MS);
  assert.equal(seen.length,3);
  assert.ok(seen.every(row=>bodyOf(row.event).includes('戳了你一下')));
});
test('poking without a pause still only answers once per burst window',()=>{
  const c=clock(),seen=[],bursts=burstsFor(c,seen);
  for(let i=0;i<80;i++){bursts.hold(normalizeQqPoke(pokeEvent('12345','',100+i)),false);c.advance(500);}
  assert.equal(seen.length,1);
  assert.ok(Number(/连着戳了你 (\d+) 下/.exec(bodyOf(seen[0].event))[1])>=60);
  c.advance(POKE_BURST_MS);
  assert.equal(seen.length,2);
});
test('clearing drops pending pokes without replying',()=>{
  const c=clock(),seen=[],bursts=burstsFor(c,seen);
  bursts.hold(normalizeQqPoke(pokeEvent()),false);
  bursts.clear();
  c.advance(POKE_BURST_MS);
  assert.equal(seen.length,0);
  assert.equal(bursts.pending(),0);
});
test('the count is only added when there was more than one poke',()=>{
  const one=normalizeQqPoke(pokeEvent());
  assert.equal(withPokeCount(one,1),one);
  const many=withPokeCount(one,3);
  assert.match(bodyOf(many),/连着戳了你 3 下/);
  assert.equal(many.message.at(-1).data._bridgeEvent,'poke');
  assert.equal(many._bridgePoke.actorId,'12345');
});