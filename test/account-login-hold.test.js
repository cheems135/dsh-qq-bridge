import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {currentQQLoginView,performLocalLogin,manualLoginNotice,loginHold,recordLoginHold,recordUserLoginHold,releaseLoginHold,preserveLoginWindow,loginControlRequestStatus} from '../local-login.js';
import {bindQueuedSenders,knownUnsentRetry} from '../delivery-outbox.js';

const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
const offline={post_type:'notice',notice_type:'bot_offline',time:100,self_id:12345,user_id:12345,
  tag:'下线通知',message:'你的帐号当前登录已失效，请重新登录。'};

test('only a bound bot_offline notice with explicit instructions requires human attention',()=>{
  for(const message of ['你的帐号当前登录已失效，请重新登录。','当前账号已被冻结','请先在手机上完成安全验证']){
    assert.ok(manualLoginNotice({...offline,message},'12345'));
  }
  for(const event of [{...offline,post_type:'message'},{...offline,notice_type:'group_ban'},{...offline,self_id:88888},
    {...offline,user_id:88888},{...offline,time:undefined},{...offline,message:'网络连接中断'},{...offline,message:'您的帐号在别处登录'},
    {...offline,message:'该群暂时禁止发言'},{...offline,message:'账号未被冻结，无需重新登录'},{...offline,message:'不需要重新登录或进行身份验证'},
    {retcode:1,message:offline.message}]){
    assert.equal(manualLoginNotice(event,'12345'),'');
  }
  assert.equal(manualLoginNotice(offline,undefined),'');
});

function connectionFixture(target=null,login=null){
  const body=source.match(/^  function connectSocket\(\) \{[\s\S]*?^  \}/m)[0];
  const action=kind=>{
    const mark="case '"+kind+"':";
    const switchAt=source.indexOf("case 'activate-local':"),start=source.indexOf(mark,switchAt);
    return source.slice(start,source.indexOf("case '",start+mark.length));
  };
  const sockets=[],effects=[],timers=[],issues=[],state={};
  const pendingCalls=new Map();
  const settings={activeAccountId:'one'},disk={ok:true};
  const jobs=['queued','sending','unknown'].map((status,i)=>({id:'job'+i,status,accountId:'one',qqSenderId:'12345'}));
  const deps={
    currentLoginClient:()=>login,localLoginTarget:()=>target,deviceSync:null, cfg:{wsUrl:'ws://fixture'}, settings,state,qzoneSessionManager:null,
    featureState:{outbox:jobs},bindQueuedSenders,manualLoginNotice,recordLoginHold,recordUserLoginHold,loginHold,releaseLoginHold,
    loginControlRequestStatus,jsonResponse:(_res,status)=>status,pendingCalls,repairLocalOneBotBinding(){},saveFeatures(){},saveState:()=>disk.ok,refreshInitiativeTimers(){},log(){},
    setTimeout(fn){timers.push(fn);return{unref(){}};},setInterval(){return 1;},clearTimeout(){},clearInterval(){},
    armDeliveryVerification(){},captureQQRuntime(){},requeueSupersededAdmissions:()=>0,flushOutbox(){},observeRecipientReply(){},handlePayload(){},
    request:()=>new Promise(()=>{}),recoverUncertainInbox(){effects.push('recover');},resumeQueuedInbox(){},catchUpMissedMessages:async()=>{},
    reportBridgeIssue(event){issues.push(event);},
    diagnosticFailure:error=>String(error?.message||error),
    bridgeQQReady:()=>true,
    localNapCat:{start:async()=>false,stop:async()=>false,startupFailure:async()=>false},
    MiniWebSocket:class{constructor(url,opts){Object.assign(this,opts);sockets.push(this);}
      open(){this.ready=true;this.closed=false;this.onOpen();}close(){this.ready=false;this.closed=true;}
      fail(error){this.ready=false;this.closed=true;this.onClose(error);}},
  };
  const startCheck=source.indexOf("if(['hold-account','resume'].includes(action.kind)");
  const check=source.slice(startCheck,source.indexOf("if (action.kind === 'switchLevel')",startCheck));
  const bridge=Function(...Object.keys(deps),`
    let socket,lastSelfId='',stopped=false,accountPaused=false,loginActionRevision=0,reconnectTimer=null,heartbeat,qzoneWarmTimer,qzoneConnectionRevision=0,lastDisconnectAt,reconnectDelay;
    `+body+`;return {connectSocket,paused:()=>accountPaused,act:(action,req={method:'POST',headers:{}})=>{const res={};`+check+";switch(action.kind){"+['resume','reconnect','hold-account','test'].map(action).join('\n')+"}}};")(...Object.values(deps));
  return {bridge,sockets,effects,timers,issues,state,disk,jobs,settings,pendingCalls};
}

test('active socket pauses only the current profile, keeps pending jobs, and cannot replay ambiguous sends', async()=>{
  let submittedError;
  const {bridge,sockets,effects,timers,issues,state,jobs,pendingCalls}=connectionFixture();
  const deliver=(socket,payload)=>socket.onMessage(JSON.stringify(payload));
  const bind=socket=>deliver(socket,{post_type:'meta_event',self_id:12345});
  bridge.connectSocket();const socket=sockets[0];
  deliver(socket,offline);assert.deepEqual(effects,[]);assert.equal(bridge.paused(),false);
  socket.open();
  bind(socket);assert.deepEqual(effects,['recover']);
  deliver(socket,{...offline,self_id:98765,user_id:98765});
  deliver(socket,{...offline,post_type:'message'});deliver(socket,{...offline,message:'普通掉线'});
  assert.equal(bridge.paused(),false);assert.equal(socket.qqSenderId,'12345');
  const priorTimers=timers.length;
  pendingCalls.set('send',{name:'send_msg',reject:error=>submittedError=error});
  deliver(socket,offline);
  assert.equal(bridge.paused(),true);assert.equal(socket.ready,false);
  assert.equal(issues.length,1);assert.equal(timers.length,priorTimers);
  assert.equal(submittedError.deliveryUnknown,true);assert.equal(knownUnsentRetry({at:Date.now()},submittedError),null);
  assert.deepEqual(jobs.map(job=>job.status),['queued','sending','unknown']);
  assert.ok(loginHold(JSON.parse(JSON.stringify(state)),'one'));assert.ok(!loginHold(state,'other'));
  assert.throws(()=>bridge.act({kind:'reconnect'}),/处理/);bridge.connectSocket();assert.equal(sockets.length,1);
  bridge.act({kind:'resume'});assert.equal(bridge.paused(),false);assert.ok(!loginHold(state,'one'));assert.equal(sockets.length,2);
  sockets[1].open();bind(sockets[1]);deliver(sockets[1],offline);assert.equal(bridge.paused(),false);
  deliver(socket,{...offline,time:101});assert.equal(bridge.paused(),false);
  deliver(sockets[1],{...offline,time:102});assert.equal(bridge.paused(),true);
});

test('operator can stop an offline account, without borrowing another receiver or claiming persistence on disk failure',()=>{
  const {bridge,sockets,state,disk,settings}=connectionFixture();
  const hold={kind:'hold-account',accountId:'one'},resume={kind:'resume',accountId:'one'};
  assert.equal(bridge.act(hold,{method:'GET'}),405);
  assert.equal(bridge.act(hold,{method:'POST',headers:{origin:'http://other',host:'localhost:1234'}}),403);
  assert.equal(bridge.act(hold,{method:'POST',headers:{origin:'null',host:'localhost:1234'}}),403);
  assert.throws(()=>bridge.act({...hold,accountId:'stale'}),/账号已改变/);
  disk.ok=false;
  assert.throws(()=>bridge.act(hold),/未能持久化/);
  assert.equal(bridge.paused(),true);
  assert.equal(loginHold(state,'one').source,'user');
  assert.equal(loginHold(state,'one').receiver,undefined);
  assert.throws(()=>bridge.act(resume),/保留暂停/);
  bridge.connectSocket();assert.equal(sockets.length,0);
  disk.ok=true;bridge.act(hold,{method:'POST',headers:{origin:'http://localhost:1234',host:'localhost:1234'}});
  assert.equal(loginHold(JSON.parse(JSON.stringify(state)),'one').source,'user');
  settings.activeAccountId='two';assert.ok(!loginHold(state,'two'));assert.throws(()=>bridge.act(resume),/账号已改变/);
  settings.activeAccountId='one';assert.throws(()=>bridge.act({kind:'reconnect'}),/处理/);
  assert.throws(()=>bridge.act({kind:'test'}),/未加入测试消息/);
  bridge.act(resume);assert.equal(sockets.length,1);assert.ok(!loginHold(state,'one'));
});

test('manual hold on a bound connection records its receiver and submitted calls are not eligible for replay',()=>{
  const {bridge,sockets,state,pendingCalls}=connectionFixture();
  bridge.connectSocket();
  sockets[0].onMessage(JSON.stringify({post_type:'meta_event',self_id:12345}));
  let error;pendingCalls.set('send',{reject:value=>error=value});
  bridge.act({kind:'hold-account',accountId:'one'});
  assert.equal(loginHold(state,'one').receiver,'12345');
  assert.equal(error.deliveryUnknown,true);assert.equal(knownUnsentRetry({at:Date.now()},error),null);
});

test('watchdog preserves explicit login work, retains normal crash recovery and rechecks account and connection after waiting', async()=>{
  const body=source.match(/^  async function recoverNapCat\([^]*?^  \}/m)[0];
  function fixture(read){
    const environment={scope:'one',status:read,socket:null};
    const effects=[],timers=[];
    const deps={settings:{activeAccountId:'one'},cfg:{napcat:{dir:'test'}},state:{},stopped:false,accountPaused:false,
      loginHold,loginScopeKey:()=>environment.scope,currentLoginClient:()=>({getStatus:()=>environment.status()}),
      localLoginAccount:()=> '12345',preserveLoginWindow,guardConfig:()=>({}),join:()=>'',existsSync:()=>false,log(){},
      localNapCat:{stats:async()=>({inspected:true,qqProcesses:0,napcatProcesses:0})},
      clearTimeout(){},setTimeout:fn=>{timers.push(fn);return 1;},killNapCatProcesses:()=>effects.push('stop'),
      startNapCatLauncher:async()=>effects.push('start')};
    const runtime=Function(...Object.keys(deps),`let lastDisconnectAt=1,lastRecoverAt=0,recoverWindowStart=0,recoverCount=0,recoveryLaunchTimer=null,socket=null;`+
      body+`;return {run:()=>recoverNapCat('watchdog'),changeConnection:()=>{lastDisconnectAt++}};`)(...Object.values(deps));
    return {runtime,effects,timers,environment};
  }
  for(const status of [{loginPhase:'waiting_qrcode'},{loginPhase:'generating_qrcode'},{loginPhase:'qrcode_scanned'},
      {qrLoginAccepted:true},{loginPhase:'offline',hasLoginError:true}]){
    let probes=0;const {runtime,effects}=fixture(async()=>{probes++;return status;});
    assert.equal(await runtime.run(),false);assert.equal(await runtime.run(),false);
    assert.equal(probes,1);assert.deepEqual(effects,[]);
  }
  for(const read of [async()=>({loginPhase:'offline'}),async()=>{throw Object.assign(Error('down'),{code:'WEBUI_UNAVAILABLE'});}]){
    const {runtime,effects,timers}=fixture(read);assert.equal(await runtime.run(),true);timers[0]();assert.deepEqual(effects,['stop','start']);
  }
  let complete;const pending=fixture(()=>new Promise(resolve=>complete=resolve)),waiting=pending.runtime.run();
  pending.environment.scope='other';complete({loginPhase:'offline'});assert.equal(await waiting,false);assert.deepEqual(pending.effects,[]);
  const delayed=fixture(async()=>({loginPhase:'offline'}));await delayed.runtime.run();delayed.runtime.changeConnection();delayed.timers[0]();
  assert.deepEqual(delayed.effects,['stop']);
});

test('every manual login mutation rejects an operator hold before any request, and a hold arriving during status prevents starting',async()=>{
  const start=source.indexOf("const input = JSON.parse(body || '{}'), action=input.action;");
  const body=source.slice(start,source.indexOf('const standby=',start));
  const check=source.match(/^  function assertLoginAction\([^]*?^  \}/m)[0];
  const state={},settings={activeAccountId:'one'},effects=[];
  let revision=0,onRead=()=>{};
  const deps={settings,state,loginHold,stopped:false,loginScopeKey:()=>String(revision),jsonResponse(){},res:{},
    readLoginState:async()=>{effects.push('read');onRead();},requestFreshQr:async()=>effects.push('qr'),
    localLoginAccount:()=> '12345',performLocalLogin:async({readStatus,isStopped})=>{
      await readStatus();if(isStopped())throw Error('当前登录已改变');effects.push('start');
    },isDesktop:true,desktopScanFirst:()=>false,localNapCat:{switchAccount(){}},currentLoginClient:()=>({})};
  const run=Function(...Object.keys(deps),check+';let loginOperation=null,loginActionRevision=0;return async body=>{let operation;try{'+body+'}finally{loginOperation=null}};')(...Object.values(deps));
  recordUserLoginHold(state,'one');
  for(const action of ['start','restart','qr-refresh','switch'])await assert.rejects(run(JSON.stringify({action,accountId:'one'})),/手动标记/);
  assert.deepEqual(effects,[]);
  releaseLoginHold(state,'one');onRead=()=>{recordUserLoginHold(state,'one');revision++;};
  await assert.rejects(run('{"action":"start"}'),/已改变/);assert.deepEqual(effects,['read']);
});

test('an outstanding old WebUI identity lookup cannot overwrite the active account or its cached status', async()=>{
  const body=source.match(/^  async function readLoginState\([^]*?^  \}/m)[0];
  let profile='one',finish;
  const client={getStatus:async()=>({isLogin:true,coreReady:true,loginPhase:'ready'}),
    getLoginInfo:()=>profile==='one'?new Promise(resolve=>finish=resolve):Promise.resolve({uin:'22222'})};
  const deps={loginScopeKey:()=>profile,currentLoginClient:()=>client,localLoginAccount:()=>'',localLoginTarget:()=>({qq:'',unbound:false}),socket:null,bridgeQQReady:()=>false};
  const run=Function(...Object.keys(deps),`let loginSnapshotScope='',loginSnapshot=null,loginSnapshotPending=null,loginSnapshotAt=0,qrMemory={},lastSelfId='';`+
    body+`;return {read:readLoginState,id:()=>lastSelfId};`)(...Object.values(deps));
  const old=run.read(true);await new Promise(resolve=>setImmediate(resolve));profile='two';
  assert.equal((await run.read()).qqLoggedIn,true);assert.equal(run.id(),'22222');
  finish({uin:'11111'});await assert.rejects(old,/账号已改变/);
  assert.equal(run.id(),'22222');assert.equal((await run.read()).qqLoggedIn,true);
});

test('a local connection with the wrong receiver never admits messages or starts the old queue',()=>{
  const {bridge,sockets,effects}=connectionFixture({qq:'67890',unbound:false});
  bridge.connectSocket();const client=sockets[0];
  client.onMessage(JSON.stringify({post_type:'message',self_id:'12345'}));
  assert.equal(client.qqReceiverMismatch,true);
  assert.equal(client.qqSenderId,undefined);
  assert.deepEqual(effects,[]);
  client.onMessage(JSON.stringify({post_type:'meta_event',self_id:'67890'}));
  assert.equal(client.qqReceiverMismatch,false);
  assert.equal(client.qqSenderId,'67890');
  assert.deepEqual(effects,['recover']);
});

test('saved local profiles use their own credential or confirmed identity before the legacy QQ',()=>{
  const body=source.match(/^  function localLoginTarget\(\)\{[^]*?^  \}/m)[0];
  const cfg={wsUrl:'ws://127.0.0.1:3001',accessToken:'second',napcat:{dir:'fixture',qq:'12345'}};
  const settings={activeAccountId:'second',accounts:[{id:'first'},{id:'second'}]};
  const featureState={qqSenders:{}};
  const localOneBotAccount=({token})=>token==='second'?'67890':'';
  const target=Function('cfg','settings','featureState','localOneBotAccount','configuredLoginWsUrl','configuredLoginToken',body+';return localLoginTarget')(
    cfg,settings,featureState,localOneBotAccount,cfg.wsUrl,'first');
  assert.deepEqual(target(),{qq:'67890',unbound:false,provisional:false});
  cfg.accessToken='unrecognized';assert.deepEqual(target(),{qq:'',unbound:true,provisional:false});
  settings.accounts[1].name='77889'; assert.deepEqual(target(),{qq:'77889',unbound:false,provisional:true});
  featureState.qqSenders.second='67890';assert.deepEqual(target(),{qq:'67890',unbound:false,provisional:false});
  settings.accounts=[];delete featureState.qqSenders.second;assert.deepEqual(target(),{qq:'12345',unbound:false,provisional:false});
});

test('online status cannot replace an account mismatch with a ready login or a QR',async()=>{
  const body=source.match(/^  async function readLoginState\([^]*?^  \}/m)[0];
  const client={getStatus:async()=>({isLogin:true,qrcodeurl:'test',coreReady:true}),getLoginInfo:async()=>({uin:'12345'})};
  const run=Function('currentLoginClient','localLoginTarget','request',`let loginSnapshotScope='',loginSnapshot=null,loginSnapshotPending=null,loginSnapshotAt=0,qrMemory={},lastSelfId='';
    const loginScopeKey=()=>'second',localLoginAccount=()=> '67890',bridgeQQReady=()=>false,socket={ready:true};`+body+';return readLoginState')(
    ()=>client,()=>({qq:'67890',unbound:false}),()=>assert.fail('socket online has no identity'));
  const state=await run();assert.equal(state.status,'account_mismatch');
  assert.notEqual(state.qqLoggedIn,true);
  const view=currentQQLoginView({state,qr:{available:true},local:true,transportOpen:true});
  assert.equal(view.loginPhase,'account_mismatch');assert.equal(view.canScan,false);assert.equal(view.qrAvailable,false);
  await assert.rejects(performLocalLogin({action:'restart',qq:'67890',readStatus:async()=>state,napcat:{stop:()=>assert.fail('other session must stay up')}}),/其他账号|不匹配/);
});

test('a numeric profile waits for matching live WebUI and transport identities',async()=>{
  let webQQ='11111';
  const login={getStatus:async()=>({isLogin:true,isOffline:false}),getLoginInfo:async()=>({uin:webQQ})};
  const {bridge,sockets,effects}=connectionFixture({qq:'22222',unbound:false,provisional:true},login);
  bridge.connectSocket();const client=sockets[0];const event=()=>client.onMessage(JSON.stringify({post_type:'meta_event',self_id:'22222'}));
  event();await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(effects,[]);assert.equal(client.qqReceiverMismatch,true);assert.equal(client.qqSenderId,undefined);
  webQQ='22222';event();await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(effects,['recover']);assert.equal(client.qqSenderId,'22222');
});
test('a late WebUI identity confirmation cannot override a newer receiver on the same socket',async()=>{
  let complete;
  const login={getStatus:async()=>({isLogin:true}),getLoginInfo:()=>new Promise(resolve=>complete=resolve)};
  const {bridge,sockets,effects}=connectionFixture({qq:'22222',unbound:false,provisional:true},login);
  bridge.connectSocket();const client=sockets[0];
  const event=id=>client.onMessage(JSON.stringify({post_type:'meta_event',self_id:id}));
  event('22222');await new Promise(resolve=>setImmediate(resolve));
  event('11111');complete({uin:'22222'});await new Promise(resolve=>setImmediate(resolve));
  assert.equal(client.qqReceiverMismatch,true);assert.equal(client.qqSenderId,undefined);assert.deepEqual(effects,[]);
});

test('phone authorization, QR failure and the wrong account stay distinct on the real login status path',async()=>{
  const code=source.match(/^  async function readLoginState\([^]*?^  \}/m)[0];
  let phase='qrcode_scanned',rejected=false,online=false,actual='11111';
  const client={getStatus:async()=>({isLogin:online,isOffline:false,coreReady:online,loginPhase:phase,
    qrLoginAccepted:true,qrcodeurl:'https://fixture.test/qq',hasLoginError:rejected}),
    getLoginInfo:async()=>({uin:actual})};
  const read=Function('client','hasActiveLoginWindow',`let loginSnapshotScope='',loginSnapshot=null,loginSnapshotPending=null,
    loginSnapshotAt=0,qrMemory={},lastSelfId='',socket=null;
    const qrFileInfo=()=>({exists:false}),localLoginAccount=()=> '22222',localLoginTarget=()=>({qq:'22222'}),
    bridgeQQReady=()=>false,loginScopeKey=()=> 'selected-two',currentLoginClient=()=>client;`+code+';return readLoginState')(client,
      state=>state.webuiReachable&&(state.hasLiveQr||['qrcode_scanned','initializing'].includes(state.status)));
  const view=async()=>currentQQLoginView({state:await read(true),qr:{available:true},local:true});
  assert.equal((await view()).loginPhase,'qrcode_scanned');
  phase='initializing';assert.equal((await view()).loginPhase,'initializing');
  rejected=true;
  const failure=await view();
  assert.equal(failure.loginPhase,'login_error');
  assert.equal(failure.canRefreshQr,true);
  assert.equal(failure.qrAvailable,false);
  online=true;phase='ready';rejected=false;
  const mismatch=await view();
  assert.equal(mismatch.loginPhase,'account_mismatch');
  assert.equal(mismatch.canRefreshQr,false);
  actual='22222';assert.equal((await view()).loginPhase,'waiting_bridge');
  const scan=await read(true,true);
  assert.equal(scan.status,'ready');
  assert.equal(scan.account.id,'22222');
  actual='11111';
  assert.equal((await read(true,true)).account.id,'11111');
  assert.equal((await read(true,false)).status,'account_mismatch');
});

test('one-click bridge commits the QQ returned by login and waits for the same OneBot sender',async()=>{
  const code=source.match(/^  async function bridgeScannedQQ\([^]*?^  \}/m)[0];
  const settings={activeAccountId:'old',accounts:[{id:'old',name:'11111',wsUrl:'ws://127.0.0.1:3001',token:'old-token'}]};
  const effects=[];
  let expected,prepared=null,hold=false,verified=false,liveSocket=null;
  const deps={settings,featureState:{},cfg:{wsUrl:'ws://127.0.0.1:3001'},deviceSync:null,loginScopeKey:()=>settings.activeAccountId,
    assertLoginAction:scope=>assert.equal(scope,settings.activeAccountId),scannedConnectionProfiles:()=>[],scannedAccountHeld:()=>hold,
    currentLoginClient:()=>({}),verifyScannedListener:()=>false,
    prepareScannedOneBot:async options=>{expected=options.expectedQQ;return prepared;},
    randomUUID:()=> 'new',saveSettings:args=>effects.push(['save',args]),activateConnectionProfile:id=>{settings.activeAccountId=id;effects.push(['connect',id]);},
    profilesReloading:false,deviceProfiles:null,monitorReady:false,bridgeQQReady:()=>verified,log(){}};
  const fixture=Function(...Object.keys(deps),`let bridgeAttempt,socket;${code};return {run:(qq,scope,value)=>{socket=value;return bridgeScannedQQ(qq,scope);},attempt:()=>bridgeAttempt}`)(...Object.values(deps));
  await assert.rejects(fixture.run('22222','old'),/发生变化/);
  assert.deepEqual(effects,[]);
  hold=true;
  await assert.rejects(fixture.run('22222','old'),/已暂停/);
  hold=false;
  prepared={qq:'22222',wsUrl:'ws://127.0.0.1:3002',token:'new-token'};
  const result=await fixture.run('22222','old');
  assert.equal(expected,'22222');
  assert.equal(result.connected,false);
  assert.equal(fixture.attempt().qq,'22222');
  assert.deepEqual(effects.map(([type])=>type),['save','connect']);
  assert.deepEqual(settings.accounts.map(({id,name,token})=>[id,name,token]),[['old','11111','old-token'],['new','22222','new-token']]);
  verified=true;
  liveSocket={qqSenderId:'11111'};
  assert.equal((await fixture.run('22222','new',liveSocket)).connected,false);
  liveSocket.qqSenderId='22222';
  assert.equal((await fixture.run('22222','new',liveSocket)).connected,true);
});
