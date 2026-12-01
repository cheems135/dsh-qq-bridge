import test from 'node:test';
import assert from 'node:assert/strict';
import {createLifeExecution} from '../life-execution.js';

for(const scenario of [
  {name:'within the original window',start:'09:00',end:'12:00',expected:true},
  {name:'exactly at the start',start:'10:00',end:'12:00',expected:true},
  {name:'exactly at the end',start:'09:00',end:'10:00',expected:false},
  {name:'before the start',start:'11:00',end:'12:00',expected:false},
  {name:'from yesterday',start:'09:00',end:'12:00',date:'2026-11-30',expected:false},
  {name:'stale plan and task from yesterday',start:'09:00',end:'12:00',date:'2026-11-30',planDate:'2026-11-30',expected:false},
  {name:'unknown send receipt',start:'09:00',end:'12:00',unknown:true,expected:false},
])test('idle schedule resume: '+scenario.name,async t=>{
  const at=Date.parse('2026-12-01T10:00:00+08:00'),meta={accountId:'test',personaId:'test'};
  const original={id:'original-checkpoint',meta,kind:'browse',status:'paused',resumeOnIdle:true,at:at-60000,
    scene:{date:scenario.date||'2026-12-01',start:scenario.start,end:scenario.end,activity:'原任务',taskKind:'browse'},
    steps:scenario.unknown?[{effect:'send',idempotent:false,status:'unknown'}]:[]};
  const dispatched=[];
  const engine=createLifeExecution({now:()=>at,storage:{read:()=>({version:2,jobs:[original],wake:{},sleep:{}}),write:()=>{}},
    config:()=>({execute:true,minGapMinutes:0}),roles:()=>[{meta}],allowed:()=>true,
    sceneFor:()=>({date:scenario.planDate||'2026-12-01',start:'09:30',end:'12:00',activity:'更新后的计划',taskKind:'browse'}),
    dispatch:async(_role,job)=>{dispatched.push(job.id);return 'synthetic-session';}});
  t.after(()=>engine.close());await engine.tick();
  assert.equal(dispatched.includes(original.id),scenario.expected);
  if(scenario.expected)assert.equal(dispatched.length,1);
});
