import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../ui/console-controller.js',import.meta.url),'utf8');

test('the growth panel follows a card switch and reverts the displayed item in its own scope',async()=>{
  const archive={id:'month:2026-10-01',month:'2026-10',changes:[
    {text:'已回退的观察',reverted:true},
    {text:'偏爱看潮汐',evidence:[{quote:'先去海边'},{quote:'这次还去海边'}]},
  ]};
  const named={meta:{key:'',personaId:'a'},effective:[{text:'角色自身的兴趣'}],history:[]};
  const privateScope={meta:{key:'private:11111',personaId:'a'},history:[archive]};
  const other={meta:{key:'',personaId:'b'},effective:[{text:'另一张卡的兴趣'}],history:[]};
  const calls=[],button={dataset:{growthRevert:archive.id,growthIndex:'1',growthText:archive.changes[1].text}};
  const ctx=vm.createContext({data:{settings:{activePersonaId:'a'}},featureData:{personaGrowth:{scopes:[privateScope,other,named]}},
    notesLabel:v=>v,personaLabel:v=>v,document:{querySelectorAll:()=>[button]},api:async(...args)=>calls.push(args),load:async()=>{},toast:()=>{}});
  const slice=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)));
  vm.runInContext(slice('  function esc(s)','\n')+'\n'+slice('  var growthSelection=', '  var visualPanelTimer='),ctx);
  assert.match(ctx.growthMarkup(),/角色自身的兴趣/);
  ctx.growthSelection='private:11111|a';
  const html=ctx.growthMarkup();
  assert.match(html,/先去海边/);
  assert.match(html,/这次还去海边/);
  assert.match(html,/data-growth-index="1"/);
  assert.doesNotMatch(html,/data-growth-index="0"|另一张卡的兴趣/);
  const bind=slice("    document.querySelectorAll('[data-growth-revert]')","\n    });");
  assert.ok(bind.includes('button.onclick'));
  vm.runInContext(bind+'\n    });',ctx);
  await button.onclick();
  const [method,route,body]=calls[0];
  assert.deepEqual([method,route],['POST','/im-bridge/features/persona-growth']);
  assert.deepEqual({...body},{action:'revert',id:archive.id,changeIndex:1,expectedText:'偏爱看潮汐',key:'private:11111',personaId:'a'});
  ctx.data.settings.activePersonaId='b';
  const switched=ctx.growthMarkup();
  assert.match(switched,/另一张卡的兴趣/);
  assert.doesNotMatch(switched,/偏爱看潮汐|这次还去海边/);
});
