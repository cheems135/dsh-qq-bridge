import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../ui/console-controller.js',import.meta.url),'utf8');
function between(start,end){
  const first=source.indexOf(start),last=source.indexOf(end,first+start.length);
  assert.ok(first>=0&&last>first);
  return source.slice(first,last);
}

test('the preset editor and copy action display the wording saved from QQ',async()=>{
  const old='原来的预设正文',edit='我换了个想法，今天想试试别的。';
  for(const [override,expected] of [[edit,edit],['  ',old]]){
    const fields={pName:{},pPrompt:{},pAdd:{}};
    const button={getAttribute:()=> 'whale'};
    const context=vm.createContext({editingId:'whale',pageResources:new Map(),data:{settings:{activePersonaId:'whale'}},
      presets:[],esc:String,api:async()=>({presets:[{id:'whale',name:'测试卡',prompt:old,override}]}),
      document:{getElementById:id=>fields[id],querySelectorAll:()=>[button],body:{scrollHeight:0}},
      renderPane:()=>{},window:{scrollTo:()=>{}},toast:()=>{}});
    vm.runInContext(between('  function readPageResource(', '  function load(')
      +between('  function viewPersonaContent(', '  function viewWhitelist('),context);
    await context.readPageResource('presets').promise;
    const edited=context.viewPersonaContent().match(/<textarea id="pPrompt"[^>]*>([\s\S]*?)<\/textarea>/);
    assert.equal(edited?.[1],expected);
    vm.runInContext(between("    Array.prototype.forEach.call(document.querySelectorAll('[data-copy]')",
      "    Array.prototype.forEach.call(document.querySelectorAll('[data-use]')"),context);
    await button.onclick();
    assert.equal(fields.pPrompt.value,expected);
  }
});

test('a custom card shows both of its saved parts for editing and portable export',async()=>{
  const card={id:'p1',name:'小舟',prompt:'我收藏船票。',preset:'whale'};
  const settings={personae:[card],basePersona:'自我卡私有文字',presetPrompts:{p1:'喜欢沿河走。'}};
  let json;
  const context=vm.createContext({data:{settings},editingId:card.id,presets:[],esc:String,el:null,
    $:()=>context.button,button:{},Blob,URL:{createObjectURL:b=>{json=b.text();return 'blob:preview';}},
    document:{createElement:()=>({click:()=>{}})},setTimeout:()=>{}});
  vm.runInContext(between('  function customCardDraft(', '  function viewWhitelist('),context);
  const draft='喜欢沿河走。\n\n我收藏船票。';
  assert.equal(context.viewPersonaContent().match(/<textarea id="pPrompt"[^>]*>([\s\S]*?)<\/textarea>/)[1],draft);
  vm.runInContext(between("    if ((el = $('pExport')))","    if ((el = $('pImportBtn')))"),context);
  await context.button.onclick();
  assert.deepEqual(JSON.parse(await json),[{...card,prompt:draft}]);
  assert.equal(card.prompt,'我收藏船票。');
});
