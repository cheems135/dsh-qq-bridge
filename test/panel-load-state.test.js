import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

function panelFixture(fetch){
 let factory,Panel,cursor=0,effects=[];const states=[];
 const React={createElement:(type,props,children)=>({type,props,children}),
  useState:initial=>{const i=cursor++;if(!(i in states))states[i]=initial;return[states[i],value=>{states[i]=typeof value==='function'?value(states[i]):value;}];},
  useRef:()=>({current:null}),useEffect:fn=>effects.push(fn)};
 const window={__ModuleLoader__:{load:value=>{factory=value.factory;}}};
 vm.runInNewContext(readFileSync(new URL('../client.js',import.meta.url),'utf8'),{window,fetch,AbortController,setTimeout,clearTimeout});
 factory(()=>React).apply({slots:{inject:(_name,fn)=>fn(),register:(_descriptor,render)=>{Panel=render().type;}}});
 return {render:()=>{cursor=0;effects=[];return Panel();},load:async()=>{const cleanup=effects[0]();await new Promise(resolve=>setImmediate(resolve));return cleanup;}};
}
const text=view=>JSON.stringify(view);

test('failed console service shows an actionable retry instead of a blank iframe, then recovers',async()=>{
 let healthy=false;const p=panelFixture(async()=>healthy?{ok:true,headers:new Headers({'content-type':'text/html'}),text:async()=>'<html><body>bridge</body></html>'}:{ok:false,status:404});
 assert.match(text(p.render()),/正在加载/);
 let cleanup=await p.load();let view=p.render();
 assert.match(text(view),/HTTP 404/);assert.match(text(view),/不需要重新扫码/);
 assert.equal(view.children.some(e=>e?.type==='iframe'),false);
 const button=view.children.find(e=>e?.props?.role==='status').children.find(e=>e?.type==='button');
 button.props.onClick();healthy=true;cleanup();p.render();cleanup=await p.load();view=p.render();
 assert.equal(view.children.find(e=>e?.type==='iframe').props.src,'/im-bridge/console');cleanup();
});

test('an authentication or fallback JSON page is not treated as a working console',async()=>{
 const p=panelFixture(async()=>({ok:true,headers:new Headers({'content-type':'application/json'}),text:async()=>'{}'}));
 p.render();const cleanup=await p.load();assert.match(text(p.render()),/页面内容无效/);cleanup();
});
