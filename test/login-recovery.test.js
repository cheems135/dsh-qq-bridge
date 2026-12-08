import test from 'node:test';import assert from 'node:assert/strict';
import {ensureLocalListener,localOneBotAccount,prepareScannedOneBot} from '../local-onebot.js';import {performLocalLogin} from '../local-login.js';
test('account recovery requires unique local endpoint and exact credential match',()=>{
 const options={wsUrl:'ws://127.0.0.1:3001',napcatDir:'/test',token:'fixture'};
 const io={readdirSync:()=>['onebot11_123456.json','onebot11_234567.json'],readFileSync:p=>JSON.stringify({network:{websocketServers:[{enable:true,port:p.includes('123456')?3001:3002,token:'fixture'}]}})};
 assert.equal(localOneBotAccount(options,io),'123456');assert.equal(localOneBotAccount({...options,token:'wrong'},io),'');assert.equal(localOneBotAccount({...options,wsUrl:'ws://example.com:3001'},io),'');
 io.readFileSync=()=>JSON.stringify({network:{websocketServers:[{enable:true,port:3001,token:'fixture'}]}});assert.equal(localOneBotAccount(options,io),'');
});
test('online management without QQ core cannot claim QR readiness or start extra process', async()=>{
 let called=0;await assert.rejects(performLocalLogin({action:'start',qq:'123456',readStatus:async()=>({webuiReachable:true,coreReady:false}),napcat:{start:()=>called++},client:{getQuickLoginList:()=>called++},getQr:()=>called++,refreshQr:()=>called++}),/QQ 登录服务尚未就绪/);assert.equal(called,0);
});
test('refresh rejection is visible rather than false login scheduled',async()=>{
 await assert.rejects(performLocalLogin({action:'start',qq:'123456',readStatus:async()=>({webuiReachable:true,coreReady:true}),napcat:{},client:{getQuickLoginList:async()=>[]},getQr:async()=>({available:false}),refreshQr:async()=>{throw Object.assign(Error('二维码未就绪'),{code:'QR_NOT_READY'});}}),/未就绪/);
});

test('an empty target account can reuse its configured token on the same local port after login',async()=>{
 const port=3001,expectedQQ='22222',preferredToken='second-profile-token';
 let online='11111',saved=0,config={network:{websocketServers:[]}};
 const client={getStatus:async()=>({isLogin:true}),getLoginInfo:async()=>({uin:online}),
  getOneBotConfig:async()=>config,saveOneBotConfig:async value=>{saved++;config=value;}};
 const args={wsUrl:'ws://127.0.0.1:'+port,client,expectedQQ,preferredToken,current:()=>true,available:async()=>true};
 assert.equal(await ensureLocalListener(args),null);assert.equal(saved,0);
 online=expectedQQ;assert.deepEqual(await ensureLocalListener(args),{qq:expectedQQ,created:true});
 assert.equal(config.network.websocketServers[0].token,preferredToken);assert.equal(saved,1);
 assert.deepEqual(await ensureLocalListener(args),{qq:expectedQQ,created:false});
 await assert.rejects(ensureLocalListener({...args,preferredToken:'first-profile-token'}),/凭据/);assert.equal(saved,1);
});
test('explicit account switch rechecks the authenticated identity before changing processes',async()=>{
 const calls=[];
 let online='11111';
 const attempt=switchFrom=>performLocalLogin({action:'switch',qq:'22222',switchFrom,
  readStatus:async()=>({status:'account_mismatch',localQQ:'11111'}),
  client:{webuiPort:()=>6099,getStatus:async()=>({isLogin:true,coreReady:true}),
   getLoginInfo:async()=>({uin:online}),clear:()=>calls.push('clear')},
  napcat:{switchAccount:async({port,confirmCurrent})=>{
   assert.equal(port,6099);await confirmCurrent();calls.push('switch');return{scheduled:true};
  }}});
 await assert.rejects(attempt('33333'),/刷新连接页/);
 online='33333';
 await assert.rejects(attempt('11111'),/重新核对/);
 assert.deepEqual(calls,[]);
 online='11111';
 assert.equal((await attempt('11111')).scheduled,true);
 assert.deepEqual(calls,['switch','clear']);
});

function scannedOneBotFixture(config={network:{websocketServers:[]}}){
 const state={qq:'22222',current:true,saves:0,config};
 const client={getStatus:async()=>({isLogin:true,coreReady:true}),getLoginInfo:async()=>({uin:state.qq}),
  getOneBotConfig:async()=>structuredClone(state.config),
  saveOneBotConfig:async value=>{state.saves++;state.config=value;}};
 const prepare=overrides=>prepareScannedOneBot({client,expectedQQ:'22222',preferredWsUrl:'ws://127.0.0.1:3001',
  current:()=>state.current,available:async()=>true,allocatePort:async()=>4321,...overrides});
 return {state,client,prepare};
}

test('scanned QQ reuses the preferred running loopback listener and its own token',async()=>{
 const {state,prepare}=scannedOneBotFixture({network:{websocketServers:[
  {name:'other',host:'127.0.0.1',port:3002,token:'other-token',enable:true},
  {name:'preferred',host:'127.0.0.1',port:3001,token:'scanned-token',enable:true}
 ]}});
 const probes=[];
 const result=await prepare({verifyListener:async binding=>{probes.push(binding);return true;}});
 assert.deepEqual(probes,[{qq:'22222',wsUrl:'ws://127.0.0.1:3001',token:'scanned-token'}]);
 assert.deepEqual(result,{...probes[0],created:false});
 assert.equal(state.saves,0);
});

test('scanned QQ adds a loopback listener without changing inactive or externally bound adapters',async()=>{
 const config={custom:'retained',network:{
  websocketServers:[
   {name:'inactive',host:'127.0.0.1',port:3001,token:'inactive-token',enable:true},
   {name:'wildcard',host:'0.0.0.0',port:3002,token:'external-token',enable:true}
  ],
  httpServers:[{name:'local-http',port:4321,enable:true}],
  websocketClients:[{name:'remote',url:'wss://example.test/reverse',enable:true}]
 }};
 const {state,prepare}=scannedOneBotFixture(config);
 const probes=[],ports=[4321,4322];
 const result=await prepare({
  verifyListener:async binding=>{probes.push(binding.wsUrl);return false;},
  allocatePort:async()=>ports.shift()
 });
 assert.deepEqual(probes,['ws://127.0.0.1:3001']);
 assert.equal(result.qq,'22222');
 assert.equal(result.wsUrl,'ws://127.0.0.1:4322');
 assert.match(result.token,/^[a-f0-9]{64}$/);
 assert.equal(result.created,true);
 assert.equal(state.saves,1);
 const {network:{websocketServers},...rest}=state.config;
 assert.equal(websocketServers.length,3);
 assert.deepEqual(websocketServers.slice(0,2),config.network.websocketServers);
 assert.deepEqual(state.config.network.httpServers,config.network.httpServers);
 assert.deepEqual(state.config.network.websocketClients,config.network.websocketClients);
 assert.deepEqual(rest,{custom:'retained'});
 assert.equal(websocketServers[2].token,result.token);
});

test('scanned QQ moves its own inactive listener to a free port without duplicating it',async()=>{
 const {state,prepare}=scannedOneBotFixture();
 const first=await prepare();
 const repaired=await prepare();
 assert.equal(first.wsUrl,'ws://127.0.0.1:3001');
 assert.equal(repaired.wsUrl,'ws://127.0.0.1:4321');
 assert.equal(repaired.token,first.token);
 assert.equal(repaired.created,false);
 assert.equal(state.config.network.websocketServers.length,1);
});

test('scanned QQ rechecks the account and scope before saving and before using the readback',async()=>{
 const changed=scannedOneBotFixture();
 assert.equal(await changed.prepare({available:async()=>{changed.state.qq='33333';return true;}}),null);
 assert.equal(changed.state.saves,0);

 const stale=scannedOneBotFixture();
 assert.equal(await stale.prepare({available:async()=>{stale.state.current=false;return true;}}),null);
 assert.equal(stale.state.saves,0);

 const switchedAfterSave=scannedOneBotFixture();
 const save=switchedAfterSave.client.saveOneBotConfig;
 switchedAfterSave.client.saveOneBotConfig=async config=>{await save(config);switchedAfterSave.state.qq='33333';};
 assert.equal(await switchedAfterSave.prepare(),null);
 assert.equal(switchedAfterSave.state.saves,1);
});
