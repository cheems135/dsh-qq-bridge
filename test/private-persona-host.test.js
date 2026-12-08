import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {qqPersonaSection,qqRuntimeSection} from '../dialogue-persona.js';

function agentContextHost(){
  const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
  const start=source.indexOf('  function disposeAgentContext(');
  const end=source.indexOf("  ctx.on('llm/stream'",start);
  assert.ok(start>=0&&end>start);
  const profiles=new Map(),chats=new Map(),agents=new Map(),instructions=new Map();
  const handlers=new Map(),turnContextReady=new Set(),turnContexts=new Map();
  let unload;
  const deps={
    ctx:{get:()=>agents,on:(name,handler)=>handlers.set(name,handler),effect:fn=>{unload=fn();}},
    chats,sessionInstructions:instructions,activePersona:key=>profiles.get(key),
    buildSessionInstructions(chat,profile,id){instructions.set(id,profile.text+'\n接口');},
    uniqueRules:parts=>parts.filter(Boolean).join('\n'),BUDGET_MARKER:'bridge',settings:{memory:{enabled:true}},
    mobileRule:(_key,text)=>text,OPERATION_CONTEXT_RULES:'操作依据',SOCIAL_SPEECH_RULES:'社交规则',isDesktop:true,
    installedAgentContexts:new Map(),currentOwnerToolDenial:(_chat,exec)=>exec.authorized?undefined:'denied',
    personaPromptText:profile=>profile.text||'空卡',qqPersonaSection,qqRuntimeSection,personaPreamble:new Map(),
    turnContextReady,turnContexts
  };
  const install=Function(...Object.keys(deps),source.slice(start,end)+'\nreturn installAgentContext;')(...Object.values(deps));
  return {install,agents,chats,profiles,instructions,turnContextReady,turnContexts,
    dispose:agent=>handlers.get('agent/disposed')({agent}),unload};
}

// The registry has a shared layer and a layer per agent.
test('new and resumed QQ sessions register their own sections alongside configured host prompts',()=>{
  const {install,agents,chats,profiles,instructions,unload}=agentContextHost();
  const shared=new Map([['dsh-purge-boost',{text:'宿主附加段。'}],['host:tool',{text:'确认操作结果。'}]]);
  const fixtures=[
    {id:'personal',kind:'private',text:'我会给没翻过身的甲虫投一票。'},
    {id:'empty',kind:'private',text:''},
    {id:'group',kind:'group',text:'有自己的爱好。'},
    {id:'life',kind:'private',lifeOnly:true,text:'有自己的爱好。'}
  ];
  for(const f of fixtures){
    const layer=new Map();
    let failRuntime=f.id==='personal',guards=0;
    const registry={section(def){
      if(failRuntime&&def.name==='dsh-purge:qq-runtime')throw Error('registry temporarily unavailable');
      assert.ok(!shared.has(def.name), 'QQ registration would override host section '+def.name);
      assert.ok(!layer.has(def.name));
      layer.set(def.name,def);
      return ()=>layer.delete(def.name);
    }};
    let guard;
    const tools={guard(fn){guards++;guard=fn;return ()=>{guards--;guard=undefined;};}};
    agents.set(f.id,{ctx:{get:key=>key==='tools'?tools:registry}});
    chats.set(f.id,{kind:f.kind,key:f.id,lifeOnly:f.lifeOnly,isOwner:true});
    profiles.set(f.id,{text:f.text});instructions.set(f.id,'');
    if(failRuntime){
      assert.throws(()=>install(f.id),/registry temporarily unavailable/);
      assert.equal(guards,0);
      assert.equal(layer.size,0);
      failRuntime=false;
    }
    assert.equal(install(f.id),true);
    assert.equal(install(f.id),true);
    assert.equal(guards,1);
    const effective=new Map([...shared,...layer]);
    assert.equal(effective.get('dsh-purge-boost').text,'宿主附加段。');
    assert.equal(effective.get('host:tool').text,'确认操作结果。');
    assert.ok(layer.get('dsh-purge:qq-persona').text.includes(f.text||'空卡'));
    assert.ok(layer.get('dsh-purge:qq-runtime').text.includes('操作依据'));
    assert.equal(guard({authorized:false}),'denied');
    assert.equal(guard({authorized:true}),undefined);
    profiles.set(f.id,{text:'换卡后的内容。'});
    assert.equal(install(f.id),true);
    assert.ok(layer.get('dsh-purge:qq-persona').text.includes('换卡后的内容。'));
  }
  unload();
  assert.equal(shared.get('dsh-purge-boost').text,'宿主附加段。');
});

test('replacing an agent releases the old registrations before reusing the session registry',()=>{
  const {install,agents,chats,profiles,instructions,turnContextReady,turnContexts,dispose,unload}=agentContextHost();
  const sections=new Map(),contexts=new Map(),guards=new Set();
  let sectionCalls=0;
  const register=(entries,def)=>{
    if(entries.has(def.name))throw Error('duplicate section or context: '+def.name);
    entries.set(def.name,def);
    return ()=>{if(entries.get(def.name)===def)entries.delete(def.name);};
  };
  const systemPrompt={
    section(def){sectionCalls++;return register(sections,def);},
    context:def=>register(contexts,def)
  };
  const tools={guard(fn){guards.add(fn);return ()=>guards.delete(fn);}};
  const makeAgent=()=>({id:'session',ctx:{get:key=>key==='tools'?tools:systemPrompt}});
  const first=makeAgent(),second=makeAgent();
  chats.set(first.id,{kind:'private',key:'contact',isOwner:true});
  profiles.set('contact',{text:'同一个角色'});
  instructions.set(first.id,'');
  agents.set(first.id,first);
  assert.equal(install(first.id),true);
  assert.equal(install(first.id),true);
  assert.equal(sectionCalls,2);
  assert.equal(guards.size,1);
  const oldSection=sections.get('dsh-purge:qq-persona');
  const oldContext=contexts.get('qq-bridge:turn-context');
  const [oldGuard]=guards;
  turnContexts.set(first.id,'previous turn');

  agents.set(second.id,second);
  assert.equal(install(second.id),true);
  assert.equal(sectionCalls,4);
  assert.equal(sections.size,2);
  assert.notEqual(sections.get('dsh-purge:qq-persona'),oldSection);
  assert.equal(guards.size,1);
  assert.ok(!guards.has(oldGuard));
  assert.ok(!turnContexts.has(second.id));
  assert.notEqual(contexts.get('qq-bridge:turn-context'),oldContext);

  dispose(first);
  turnContexts.set(second.id,'current turn');
  assert.ok(turnContextReady.has(second.id));
  assert.equal(contexts.get('qq-bridge:turn-context').text(),'current turn');
  assert.equal(install(second.id),true);
  assert.equal(sectionCalls,4);
  dispose(second);
  assert.equal(sections.size,0);
  assert.equal(contexts.size,0);
  assert.equal(guards.size,0);
  assert.ok(!turnContextReady.has(second.id));
  assert.ok(!turnContexts.has(second.id));

  const third=makeAgent();
  agents.set(third.id,third);
  assert.equal(install(third.id),true);
  unload();
  assert.equal(sections.size,0);
  assert.equal(contexts.size,0);
  assert.equal(guards.size,0);
});

test('loading two copies of the bridge keeps host and per-agent service lookups independent',()=>{
  const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
  const setup=source.slice(source.indexOf('  const localRequestRefusal'),source.indexOf('  const bridgeStorage='));
  const routes=new Map();
  const server={register(route){routes.set(route.path,route);return ()=>routes.delete(route.path);}};
  const registry={get(name){return name==='webServer'?server:this.scope;}};
  const lookup=registry.get,register=server.register;
  const load=Function('ctx',setup+'\nreturn bridgeWebServer();');
  for(let i=0;i<2;i++){
    const web=load(registry),agent=Object.assign(Object.create(registry),{scope:{}});
    assert.equal(agent.get('systemPrompt'),agent.scope);
    assert.equal(registry.get,lookup);
    assert.equal(server.register,register);
    const dispose=web.register({path:'/im-bridge/status',handler:(_req,res)=>res.end('ok')});
    let body='',statusCode;
    const res={setHeader(){},end(value){body=value;},set statusCode(value){statusCode=value;}};
    const {handler}=routes.get('/im-bridge/status');
    handler({headers:{host:'127.0.0.1'}},res);
    assert.equal(body,'ok');
    handler({headers:{host:'127.0.0.1','sec-fetch-site':'cross-site'}},res);
    assert.equal(statusCode,403);
    dispose();
    assert.equal(routes.size,0);
  }
});
