import test from 'node:test';
import {formScope} from '../ui/form-state.js';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const source = readFileSync(new URL('../ui/console-controller.js', import.meta.url), 'utf8');
function fixture(failing = '') {
  const calls = [];
  const nodes = {pane: {}, retryLoad: {}, modal:{hidden:true}};
  const core = {settings: {}, status: {edition: 'desktop'}};
  const ctx = vm.createContext({
    formScope,newFormScope(){ctx.resetScope=true;},
    api: async (_, path) => {
      const key = path.split('/').at(-1);
      calls.push(key);
      if (key === failing) throw Error('HTTP 503');
      return {settings: core, models: {groups: []}, presets: {presets: []}}[key] || {};
    },
    data: null, renderedTab: '', tab: 'overview', models: null, presets: [], thoughts: null, storage: null, login: null, monitor: null,
    featureData: null, deviceProfileData: null, lastSnapshotAt: 0, hubPreview: null, hubSelection: null, hubSearchResult: '',
    alignHomeQQProfile() {}, mobileUiPolicy() {}, initNavigation() {}, renderPill() {}, renderPane() {ctx.renderedTab = ctx.tab;},
    maybeShowOnboarding() {ctx.onboarded = true;}, $: key => nodes[key], toast() {}, esc: String,
  });
  const start = source.indexOf('  var pageResourceLabels');
  vm.runInContext(source.slice(start >= 0 ? start : source.indexOf('  function load(options)'), source.indexOf('  // Open policy values')), ctx);
  return {ctx, calls, nodes, recover() {failing = '';}};
}

test('unavailable model list does not participate in homepage startup', async () => {
  const {ctx, calls} = fixture('models');
  await ctx.load();
  assert.equal(ctx.renderedTab, 'overview');
  assert.equal(calls.includes('models'), false);
  assert.equal(calls.includes('storage'), false);
});

test('critical startup failure leaves retry available and the guide unopened', async () => {
  const f = fixture('settings');
  assert.equal(await f.ctx.load(), false);
  assert.equal(f.ctx.onboarded, undefined);
  assert.match(f.nodes.pane.innerHTML, /retryLoad/);
  f.recover();
  await f.nodes.retryLoad.onclick();
  assert.equal(f.ctx.renderedTab, 'overview');
  assert.equal(f.ctx.onboarded, true);
});

test('parallel consumers share one model read and a failed read cannot populate an editable catalog', async () => {
  const {ctx, calls, recover} = fixture('models');
  const failed = ctx.readPageResource('models');
  assert.equal(ctx.readPageResource('models'), failed);
  await failed.promise;
  assert.equal(failed.status, 'failed');
  assert.equal(ctx.models, null);
  recover();
  ctx.pageResources.delete('models');
  const valid = ctx.readPageResource('models');
  await valid.promise;
  assert.equal(valid.status, 'ready');
  assert.deepEqual(ctx.models.groups, []);
  assert.deepEqual(calls, ['models','models']);
});

test('late response from an old snapshot cannot replace a new account catalog', async () => {
  const {ctx} = fixture();
  let finish;
  ctx.api = () => new Promise(resolve => { finish = resolve; });
  const previous = ctx.readPageResource('presets');
  ctx.pageResources.clear();
  ctx.api = async () => ({presets:[{id:'current'}]});
  await ctx.readPageResource('presets').promise;
  finish({presets:[{id:'old'}]});
  await previous.promise;
  assert.equal(ctx.presets[0].id, 'current');
});

test('switching devices on the same account reloads page resources and ignores the former device response', async () => {
  const {ctx} = fixture();
  Object.assign(ctx, {document:{hidden:false}, syncPending:false, mutationEpoch:0, uiDevice:'desktop', tab:'model'});
  const runtimeStart = source.indexOf('  function runtimeDevice(');
  vm.runInContext(source.slice(runtimeStart, source.indexOf('\n',runtimeStart)),ctx);
  const syncStart = source.indexOf('  async function syncLiveSnapshot(');
  vm.runInContext(source.slice(syncStart, source.indexOf('  function bindEnhancements(',syncStart)),ctx);
  let edition = 'desktop', finishDesktop;
  const modelReads = [];
  ctx.api = async (_,path) => {
    if(path.endsWith('/settings')) return {settings:{activeAccountId:'same'},status:{edition}};
    if(path.endsWith('/models')){
      modelReads.push(edition);
      return edition === 'desktop' ? new Promise(resolve => {finishDesktop=resolve;}) : {groups:['phone catalog']};
    }
    return {};
  };
  await ctx.load();
  const desktop = ctx.readPageResource('models');
  edition='mobile';
  await ctx.syncLiveSnapshot();
  assert.equal(ctx.data.status.edition,'mobile');
  assert.equal(ctx.resetScope,true);
  assert.equal(ctx.pageResources.has('models'),false);
  await ctx.readPageResource('models').promise;
  finishDesktop({groups:['late desktop catalog']});
  await desktop.promise;
  assert.deepEqual(ctx.models.groups,['phone catalog']);
  assert.deepEqual(modelReads,['desktop','mobile']);
});

test('home recent conversation loads on expansion and distinguishes failed history from an empty account', async () => {
  const {ctx,calls,nodes,recover}=fixture('messages');
  const details={open:false},button={},box={isConnected:true,closest:()=>details,querySelector:()=>button};
  nodes.homeRecent=box;
  Object.assign(ctx,{data:{status:{}},icon:()=>'',notesLabel:()=>''});
  vm.runInContext(source.slice(source.indexOf('  async function paintHomeRecent('),source.indexOf('  function viewOverview(')),ctx);
  await ctx.paintHomeRecent();
  assert.deepEqual(calls,[]);
  details.open=true;
  await ctx.paintHomeRecent();
  assert.match(box.innerHTML,/读取失败/);
  assert.doesNotMatch(box.innerHTML,/第一句/);
  recover();
  ctx.api=async()=>({messages:[{text:'fixture message',time:1000}]});
  await button.onclick();
  assert.match(box.innerHTML,/fixture message/);
});

test('home status prioritises a paused connection and pending decisions stay distinct from an unread snapshot',()=>{
  const ctx=vm.createContext({});
  vm.runInContext(source.slice(source.indexOf('  function homeConnection('),source.indexOf('  function homeAction(')),ctx);
  assert.equal(ctx.homeConnection({connected:true}).page,'monitor');
  const paused=ctx.homeConnection({connected:true,accountPaused:true});
  assert.equal(paused.state,'paused');
  assert.equal(paused.page,'connection');
  const guard=ctx.homeConnection({connected:true,accountPaused:true,accountNeedsAttention:true});
  assert.equal(guard.online,false);
  assert.equal(guard.title,'桥接会话需要恢复');
  assert.equal(guard.page,'connection');
  assert.equal(ctx.homeConnection({connected:false}).state,'offline');
  assert.equal(ctx.homePending({}).ready,false);
  const pending=ctx.homePending({decisions:{pending:[{id:'a'}]},life:{waiting:[
    {question:{details:{operationDecisionId:'a'}}},{id:'b',question:{id:'b'}}]}});
  assert.equal(pending.count,2);
  assert.equal(pending.ready,true);
  const empty=ctx.homePending({decisions:{pending:[]},life:{waiting:[]}});
  assert.equal(empty.count,0);
  assert.equal(empty.ready,true);
});

test('connection page reserves an explicit resume action for an account notice', async () => {
  const status = {accountPaused:true,accountNeedsAttention:true};
  const actions = [];
  const buttons = {btnReconnect:{},btnPause:{dataset:{guardAccount:'example'}},btnHoldAccount:{dataset:{guardAccount:'example'}}};
  const ctx = vm.createContext({
    data:{settings:{activeAccountId:'example'},status}, switchingAccount:false, login:{requiresDeviceSwitch:true}, qzoneStateLabel:()=>'离线',
    esc:String, $:id=>buttons[id], toast(){}, load:async()=>{},
    api:async (_method,_path,body)=>{actions.push([body.kind,body.accountId]);return {};},
  });
  vm.runInContext(source.slice(source.indexOf('  function viewConnection('),source.indexOf('  function viewSessions(')),ctx);
  const pane = ctx.viewConnection();
  assert.match(pane,/id="btnReconnect" disabled/);
  assert.match(pane,/id="btnTest" disabled/);
  assert.match(pane,/我已处理，恢复连接/);
  assert.match(pane,/id="btnStart"/);
  assert.match(pane,/id="btnHoldAccount" data-guard-account="example"/);
  const binding = source.slice(source.indexOf("    if ((el = $('btnReconnect')))"),source.indexOf("    if ((el = $('btnTest')))"));
  vm.runInContext('var el;\n'+binding,ctx);
  await buttons.btnReconnect.onclick();
  assert.deepEqual(actions,[]);
  await buttons.btnPause.onclick();
  assert.deepEqual(actions,[['resume','example']]);
  assert.equal(buttons.btnPause.disabled,false);
  ctx.data.settings.activeAccountId = 'switched-since-render';
  await buttons.btnHoldAccount.onclick();
  assert.deepEqual(actions.at(-1),['hold-account','example']);
  status.loginGuard = {userHold:true,manualReason:'当前账号已手动标记受限'};
  const held = ctx.viewConnection();
  assert.match(held,/当前账号已手动标记受限/);
  assert.doesNotMatch(held,/id="(?:btnStart|btnQrRefresh|btnRestartNapCat|btnHoldAccount|qrBox)"/);
  assert.match(held,/我已处理，恢复连接/);
  status.loginGuard.holdSavePending = true;
  const unsaved = ctx.viewConnection();
  assert.match(unsaved,/id="btnHoldAccount"[^>]*>重新保存暂停状态/);
  assert.doesNotMatch(unsaved,/id="btnStart"/);
  status.loginGuard = {};
  status.accountNeedsAttention = false;
  const ordinary = ctx.viewConnection();
  assert.doesNotMatch(ordinary,/id="btnReconnect" disabled|我已处理，恢复连接/);
  assert.match(ordinary,/在本机启用桥接/);
});

test('connection page gives each login state its own primary action and keeps operational controls reachable',()=>{
  const ctx=vm.createContext({URL,esc:String,switchingAccount:false,qzoneStateLabel:()=> '待验证',login:{},data:{settings:{activeAccountId:'a',
    accounts:[{id:'a',name:'日常',wsUrl:'ws://user:secret@host:3001/onebot?access_token=sensitive'}]},status:{}}});
  vm.runInContext(source.slice(source.indexOf('  function viewConnection('),source.indexOf('  function viewSessions(')),ctx);
  const render=(status,login)=>{ctx.data.status=status;ctx.login=login;return ctx.viewConnection();};
  const primary=page=>page.match(/<div class="connection-primary">([\s\S]*?)<\/div>/)[1];
  const online=render({connected:true},{qqLoggedIn:true,connected:true,canManageQQWindow:true});
  assert.match(online,/id="connectionHeadline">已连接/);
  assert.equal(primary(online),'');
  assert.match(online,/机器人 QQ/);
  ctx.data.settings.accounts.push({id:'b',name:'备用',wsUrl:'ws://localhost:3001'});
  assert.match(render({connected:true},{qqLoggedIn:true,connected:true}),/id="connectionAccount"/);
  assert.match(online,/id="connectionAdvanced"[\s\S]*?id="btnQQWindow"/);
  assert.doesNotMatch(online,/secret|sensitive|QQ 空间|id="qrBox"/);
  const offline=render({}, {qqLoggedIn:false});
  assert.match(primary(offline),/id="btnStart"/);
  const qr=render({}, {qq:'22222',qqLoggedIn:false,canScan:true,qrAvailable:true});
  assert.match(qr,/id="qrBox"/);
  assert.match(qr,/先在手机 QQ 切到 22222/);
  assert.equal(primary(qr),'');
  const scanned=render({}, {qqLoggedIn:false,loginPhase:'qrcode_scanned'});
  assert.match(scanned,/请在手机 QQ 确认/);
  assert.equal(primary(scanned),'');
  assert.doesNotMatch(scanned,/id="qrBox"/);
  const held=render({accountPaused:true,accountNeedsAttention:true,loginGuard:{userHold:true,holdSavePending:true}}, {});
  assert.match(primary(held),/id="btnPause"/);
  assert.match(held,/重新保存暂停状态/);
  const mismatch=render({accountPaused:true}, {qq:'22222',selectedAccountId:'a',loginPhase:'account_mismatch',switchFrom:'11111',detectedAccountId:'b',qrAvailable:true});
  assert.match(primary(mismatch),/id="btnSwitchLocal"/);
  assert.doesNotMatch(mismatch,/id="qrBox"/);
  assert.match(mismatch,/刚才登录的是 11111/);
  assert.match(primary(mismatch),/id="btnUseDetectedAccount"/);
  const rejected=render({}, {loginPhase:'login_error',error:'QQ 报告登录失败',canRefreshQr:true,canManageQQWindow:true});
  assert.match(rejected,/QQ 报告登录失败/);
  assert.match(primary(rejected),/id="btnQrRefresh"[\s\S]*id="btnQQWindow"/);
  const initializing=render({}, {loginPhase:'initializing',canRefreshQr:true});
  assert.match(initializing,/QQ 正在初始化/);
  assert.match(primary(initializing),/id="btnQrRefresh"/);
  assert.doesNotMatch(initializing,/请在手机 QQ 确认|id="qrBox"/);
  const heldMismatch=render({loginGuard:{userHold:true}}, {selectedAccountId:'a',loginPhase:'account_mismatch',switchFrom:'11111'});
  assert.doesNotMatch(heldMismatch,/id="btnSwitchLocal"/);
  const stale=render({}, {selectedAccountId:'old',qqLoggedIn:true,identity:{nickname:'前一个账号'}});
  assert.match(stale,/正在读取连接/);
  assert.equal(primary(stale),'');
  assert.doesNotMatch(stale,/前一个账号|id="qrBox"/);
  for(const page of [online,offline,qr,scanned,held,mismatch]){
    const ids=Array.from(page.matchAll(/\bid="([^"]+)"/g),match=>match[1]);
    assert.equal(new Set(ids).size,ids.length);
  }
});

test('a switch in flight hides old login controls and admits only one account change',async()=>{
  const picker={value:'b'},current={},posted=[],frames=[];
  let finish;
  const ctx=vm.createContext({switchingAccount:false,connectionLoginBusy:false,el:null,login:{detectedAccountId:'c'},$:id=>id==='connectionAccount'?picker:current,toast(){},
    api:(_verb,_url,body)=>{posted.push(body.activeAccountId);return new Promise(resolve=>{finish=resolve;});},
    renderPane:()=>frames.push(ctx.switchingAccount),load:async()=>frames.push(ctx.switchingAccount)});
  const begin=source.indexOf("    async function selectConnectionAccount(");
  const end=source.indexOf("    Array.prototype.forEach.call(document.querySelectorAll('[data-accdel]')",begin);
  vm.runInContext(source.slice(begin,end),ctx);
  const pending=picker.onchange();picker.value='c';await picker.onchange();
  assert.deepEqual(posted,['b']);assert.deepEqual(frames,[true]);
  finish();await pending;assert.deepEqual(frames,[true,false]);
  const useCurrent=current.onclick();assert.deepEqual(posted,['b','c']);finish();await useCurrent;
  const form=source.slice(source.indexOf('  function formKey('),source.indexOf('  function formKey(')+500);
  assert.match(form,/if\(el.id==='connectionAccount'\|\|/);
});

test('scan-first login uses the scanned identity and offers one explicit bridge action',()=>{
  const status={accountNeedsAttention:true,loginGuard:{userHold:true}};
  const ctx=vm.createContext({URL,esc:String,switchingAccount:false,qzoneStateLabel:()=>'',login:null,
    data:{status,settings:{activeAccountId:'old',accounts:[{id:'old',name:'旧配置'},{id:'another',name:'其他配置'}]}}});
  vm.runInContext(source.slice(source.indexOf('  function viewConnection('),source.indexOf('  function viewSessions(')),ctx);
  const render=state=>{
    ctx.login={loginMode:'scan-first',selectedAccountId:'old',canStartScan:true,...state};
    return ctx.viewConnection().split('<div class="connection-settings">')[0];
  };
  const start=render({qqLoggedIn:false});
  assert.match(start,/id="btnScan" class="primary"/);
  assert.doesNotMatch(start,/旧配置|connectionAccount|btnStart|btnBridge/);
  const qr=render({qqLoggedIn:false,canScan:true,qrAvailable:true,canRefreshQr:true});
  assert.match(qr,/id="qrBox"/);
  assert.doesNotMatch(qr,/class="primary"/);
  const accepted=render({loginPhase:'qrcode_scanned',qqLoggedIn:false,canScan:true,qrAvailable:true,canRefreshQr:true});
  assert.match(accepted,/请在手机 QQ 确认/);
  assert.doesNotMatch(accepted,/btnQrRefresh|btnBridge|btnScan|qrBox/);
  const initializing=render({loginPhase:'initializing',qqLoggedIn:false,canScan:true,qrAvailable:true,canRefreshQr:true});
  assert.match(initializing,/QQ 正在完成登录/);
  assert.doesNotMatch(initializing,/btnQrRefresh|btnBridge|btnScan|qrBox/);
  const actual={loginPhase:'waiting_bridge',qqLoggedIn:true,canBridge:true,canStartScan:false,canSwitchScan:true,identity:{id:'22222',nickname:'本次扫码'}};
  const authenticated=render(actual);
  assert.match(authenticated,/本次扫码 · 22222/);
  assert.match(authenticated,/id="btnBridge" class="primary"[^>]+data-expected-qq="22222"/);
  assert.match(authenticated,/id="btnSwitchScan" data-guard-account="old"/);
  assert.doesNotMatch(authenticated,/已连接|btnReconnect/);
  const retry=render({...actual,bridgeError:'消息接口未就绪，请重试。'});
  assert.match(retry,/消息接口未就绪，请重试。[\s\S]*id="btnBridge"/);
  const pending=render({...actual,bridgePending:true});
  assert.match(pending,/正在接通消息/);
  assert.doesNotMatch(pending,/btnBridge|btnSwitchScan/);
  const ready=render({...actual,connected:true,loginPhase:'ready'});
  assert.match(ready,/已连接/);
  assert.doesNotMatch(ready,/btnBridge/);
  const standby=render({...actual,requiresDeviceSwitch:true});
  assert.match(standby,/本机待机[\s\S]*data-go="devices" data-go-target="deviceLocal"/);
  assert.doesNotMatch(standby,/btnBridge|btnPause/);
});

test('scan-first actions guard the shown account and survive login card replacement',async()=>{
  const button=(id,qq)=>({id,disabled:false,dataset:{guardAccount:'old',expectedQq:qq},
    hasAttribute(){return 'loginBusy' in this.dataset;},removeAttribute(){delete this.dataset.loginBusy;}});
  const posts=[];
  const nodes={};
  let finish,notifyPost,approved=false;
  const ctx=vm.createContext({connectionLoginBusy:false,switchingAccount:false,tab:'connection',
    $:id=>nodes[id],document:{querySelectorAll:()=>Object.values(nodes)},askConfirm:async()=>approved,
    api:(method,path,input)=>{posts.push([method,path,{...input}]);notifyPost?.();return new Promise(resolve=>{finish=resolve;});},
    loginHint(){},load(){},syncLiveSnapshot(){},paintQr(){}});
  vm.runInContext(source.slice(source.indexOf('  function updateConnectionLoginButtons('),source.indexOf('  function showQrMeta(')),ctx);
  const bind=(id,action,qq,switching)=>{
    nodes[id]=button(id,qq);
    ctx.bindConnectionLoginButton(id,element=>ctx.submitScanFirstAction(element,action,switching));
    ctx.updateConnectionLoginButtons();
    return nodes[id];
  };
  const bridge=bind('btnBridge','bridge','22222',false);
  const pending=bridge.onclick();
  const replacement=bind('btnBridge','bridge','22222',false);
  assert.equal(replacement.disabled,true);
  await replacement.onclick();
  assert.deepEqual(posts,[['POST','/im-bridge/login',{action:'bridge',accountId:'old',expectedQQ:'22222'}]]);
  finish({});await pending;
  assert.equal(replacement.disabled,false);
  const change=bind('btnSwitchScan','scan','22222',true);
  await change.onclick();
  assert.equal(posts.length,1);
  approved=true;
  const submitted=new Promise(resolve=>{notifyPost=resolve;});
  const confirmed=change.onclick();await submitted;
  assert.deepEqual(posts[1],['POST','/im-bridge/login',{action:'scan',accountId:'old',expectedQQ:'22222',confirmSwitch:true}]);
  finish({});await confirmed;
});

test('connection polling renders an online update deferred while the modal was open',async()=>{
  const modal={hidden:false};
  const settings={activeAccountId:'fixture'};
  const online={loginMode:'scan-first',selectedAccountId:'fixture',loginPhase:'ready',qqLoggedIn:true,connected:true};
  let renders=0;
  const ctx=vm.createContext({tab:'connection',document:{hidden:false},$:(id)=>id==='modal'?modal:null,
    data:{settings,status:{connected:false}},login:{loginPhase:'waiting_qrcode'},pageDrafts:{},syncPending:false,
    mutationEpoch:0,loadRevision:0,uiDevice:'desktop',alignHomeQQProfile(){},formScope:()=> 'fixture',
    api:async(_method,path)=>path.endsWith('/login')?online:path.endsWith('/settings')?{settings,status:{connected:true}}:null,
    mobileUiPolicy(){},renderPill(){},updateHomeNumbers(){},renderPane(){renders++;ctx.renderedConnectionSignature=ctx.connectionViewSignature();}});
  vm.runInContext(source.slice(source.indexOf('  function connectionViewSignature('),source.indexOf('  function bindEnhancements(')),ctx);
  ctx.renderedConnectionSignature=ctx.connectionViewSignature();
  await ctx.syncLiveSnapshot();
  assert.equal(ctx.login.loginPhase,'ready');
  assert.equal(renders,0);
  modal.hidden=true;
  await ctx.syncLiveSnapshot();
  assert.equal(renders,1);
  await ctx.syncLiveSnapshot();
  assert.equal(renders,1);
});

test('a partial device profile keeps its retry instead of opening an unpopulated editor', () => {
  const {ctx}=fixture();
  vm.runInContext(source.slice(source.indexOf('  function viewDeviceProfiles('),source.indexOf('  function bindDeviceProfiles(')),ctx);
  for(const profile of [null,{}, {runtimeDevice:'phone',profiles:{}}, {runtimeDevice:'phone',profiles:{phone:{}}}]){
    ctx.deviceProfileData=profile;
    assert.match(ctx.viewDeviceProfiles(),/retryDeviceProfile/);
    assert.doesNotMatch(ctx.viewDeviceProfiles(),/id="profileSave"/);
  }
});
