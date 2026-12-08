import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {preserveLoginWindow} from '../local-login.js';
import {diagnosticFailure} from '../log-retention.js';
const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));

function heartbeatFixture(){
  const intervals=[],sockets=[],probes=[],logs=[];
  const deps={localLoginTarget:()=>null,deviceSync:null,cfg:{wsUrl:'ws://fixture'},settings:{activeAccountId:'one'},
    setTimeout:()=>({unref(){}}),clearTimeout(){},setInterval:fn=>{intervals.push(fn);return 1;},clearInterval(){},
    log:s=>logs.push(s),qzoneSessionManager:null,pendingCalls:new Map(),diagnosticFailure,
    observeRecipientReply(){},handlePayload(){},
    request(name){if(name==='get_status')return new Promise((resolve,reject)=>probes.push({resolve,reject}));return new Promise(()=>{});},
    MiniWebSocket:class{constructor(url,options){Object.assign(this,options);this.failed=0;sockets.push(this);}open(){this.ready=true;this.onOpen();}fail(error){this.failed++;this.error=error;this.ready=false;this.closed=true;this.onClose(error);}}
  };
  const body=source.match(/^  function connectSocket\(\) \{[^]*?^  \}/m)[0];
  const run=Function(...Object.keys(deps),`let socket,stopped=false,accountPaused=false,lastSelfId='',reconnectTimer,heartbeat,qzoneWarmTimer,qzoneConnectionRevision=0,lastDisconnectAt=1,reconnectDelay=1000;
    ${body};return {connect:connectSocket,detach:()=>{socket=null},pause:()=>{accountPaused=true}};`)(...Object.values(deps));
  run.connect();return{run,sockets,probes,logs,beat:()=>intervals[0]()};
}

test('a single unanswered heartbeat keeps the session; two consecutive silent probes reconnect transport',async()=>{
  const f=heartbeatFixture();f.beat();f.probes[0].reject(Error('timeout'));await tick();
  assert.equal(f.sockets[0].failed,0);
  f.beat();f.probes[1].reject(Error('timeout'));await tick();
  assert.equal(f.sockets[0].failed,1);assert.equal(f.sockets[0].error.code,'ONEBOT_HEARTBEAT_TIMEOUT');
});

test('traffic during a failed status request is evidence that transport is alive',async()=>{
  const f=heartbeatFixture();f.beat();f.probes[0].reject(Error('timeout'));await tick();
  f.beat();f.sockets[0].onMessage('{}');f.probes[1].reject(Error('timeout'));await tick();
  assert.equal(f.sockets[0].failed,0);
  f.beat();f.probes[2].reject(Error('timeout'));await tick();assert.equal(f.sockets[0].failed,0);
});

test('heartbeat probes do not overlap and a late failure cannot close a replaced connection',async()=>{
  const f=heartbeatFixture();f.beat();f.beat();assert.equal(f.probes.length,1);
  f.run.detach();f.probes[0].reject(Error('late'));await tick();assert.equal(f.sockets[0].failed,0);
});

test('successful status resets misses and still records actual QQ offline status',async()=>{
  const f=heartbeatFixture();f.beat();f.probes[0].reject(Error('timeout'));await tick();
  f.beat();f.probes[1].resolve({online:false});await tick();assert.equal(f.sockets[0].qqOnline,false);
  f.beat();f.probes[2].reject(Error('timeout'));await tick();assert.equal(f.sockets[0].failed,0);
});

function recoveryFixture({status,stats,probeError,statsError,force=false}={}){
  const events=[],timers=[];
  const deps={settings:{activeAccountId:'one',login:{autoRecover:true}},state:{},cfg:{napcat:{dir:'fixture'}},stopped:false,accountPaused:false,
    loginHold:()=>false,loginScopeKey:()=> 'scope',localLoginAccount:()=> '12345',preserveLoginWindow,
    guardConfig:()=>({}),join:()=>'',existsSync:()=>false,log:s=>events.push(s),
    currentLoginClient:()=>({getStatus:async()=>{if(probeError)throw probeError;return status;}}),
    localNapCat:{stats:async()=>{if(statsError)throw statsError;return stats;}},
    killNapCatProcesses:()=>events.push('STOP'),startNapCatLauncher:async()=>events.push('START'),
    setTimeout:fn=>{timers.push(fn);return 1;},clearTimeout(){}};
  const body=source.match(/^  async function recoverNapCat\([^]*?^  \}/m)[0];
  const call=Function(...Object.keys(deps),`let lastDisconnectAt=1,lastRecoverAt=0,recoverWindowStart=0,recoverCount=0,recoveryLaunchTimer=null,socket=null;${body};return force=>recoverNapCat('watchdog',force);`)(...Object.values(deps));
  return{run:()=>call(force),events,timers};
}

test('QQ reconnecting, online and login confirmation phases are not forcibly restarted',async()=>{
  for(const status of [{loginPhase:'reconnecting'},{isLogin:true,isOffline:false},{loginPhase:'qrcode_scanned'},{hasLoginError:true}]){
    const f=recoveryFixture({status,stats:{qqProcesses:0,napcatProcesses:0}});
    assert.equal(await f.run(),false);assert(!f.events.includes('STOP'));
  }
});

test('unreachable WebUI plus live or uninspectable process never becomes proof of crash',async()=>{
  for(const stats of [{qqProcesses:1,napcatProcesses:0},{qqProcesses:0,napcatProcesses:1},{qqProcesses:0,napcatProcesses:0,inspected:false},undefined]){
    const f=recoveryFixture({probeError:Error('timeout'),stats});assert.equal(await f.run(),false);assert(!f.events.includes('STOP'));
  }
  const f=recoveryFixture({statsError:Error('proc unavailable')});assert.equal(await f.run(),false);
});

test('confirmed missing process retains crash recovery and explicit restart remains available',async()=>{
  const f=recoveryFixture({probeError:Error('unavailable'),stats:{qqProcesses:0,napcatProcesses:0,inspected:true}});
  assert.equal(await f.run(),true);assert(f.events.includes('STOP'));f.timers[0]();await tick();assert(f.events.includes('START'));
  const manual=recoveryFixture({stats:{qqProcesses:1,napcatProcesses:1},force:true});assert.equal(await manual.run(),true);
});

test('connection diagnostics preserve only allowlisted codes and never raw reason or credentials',()=>{
  assert.equal(diagnosticFailure(Object.assign(Error('token=secret and private text'),{code:'ECONNRESET'})),'error ECONNRESET');
  assert.equal(diagnosticFailure({message:'private',code:'WS_PEER_CLOSED',closeCode:1008}),'error WS_PEER_CLOSED close=1008');
  assert.equal(diagnosticFailure({message:'private',code:'secret-token',closeCode:1008}),'error');
  assert.equal(diagnosticFailure({code:'WS_HANDSHAKE_REJECTED',statusCode:401}),'error WS_HANDSHAKE_REJECTED HTTP 401');
});
