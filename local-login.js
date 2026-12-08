// NapCat constructs bot_offline from QQ's onKickedOffLine(tipsTitle, tipsDesc).
// Other notices, chat content, WebUI errors and transport failures have no such authority.
export function manualLoginNotice(payload, receiver) {
  if (!/^\d{5,20}$/.test(String(receiver || '')) || payload?.post_type !== 'notice' ||
      payload.notice_type !== 'bot_offline' || String(payload.self_id) !== String(receiver) ||
      String(payload.user_id) !== String(receiver) || typeof payload.message !== 'string' ||
      typeof payload.tag !== 'string' || !Number.isSafeInteger(payload.time) || payload.time <= 0) return '';
  const reason = payload.tag.slice(0,100) + ' ' + payload.message.slice(0,1000);
  if (/(?:[帐账]号|账户)(?:目前|当前|现)?(?:已被|已|被暂时|暂被)(?:冻结|封禁|限制登录)/u.test(reason)) return 'QQ 通知当前账号已受限';
  if (/(?<![不无])(?:请|需要|必须)(?:您|你)?(?:先)?(?:在手机(?:QQ|上))?(?:进行|完成|通过)?(?:身份验证|安全验证|安全校验)/u.test(reason)) return 'QQ 要求完成账号验证';
  if (/(?<![不无])(?:请|需要|必须)(?:您|你)?重新登[录陆]/u.test(reason)) return 'QQ 要求重新登录';
  return '';
}

export function loginHold(state, accountId) {
  return Array.isArray(state.qqLoginHolds) && state.qqLoginHolds.find(row => row?.accountId === accountId && row.active);
}

export function recordLoginHold(state, accountId, receiver, time, reason) {
  const rows = Array.isArray(state.qqLoginHolds) ? state.qqLoginHolds.filter(row => row && typeof row === 'object') : [];
  const prior = rows.find(row => row.accountId === accountId);
  if (prior?.active && prior.source === 'user') return false;
  const previousReceiver=prior?.source==='user'?prior.noticeReceiver:prior?.receiver;
  if (previousReceiver === receiver && prior.time >= time) return false;
  state.qqLoginHolds = [...rows.filter(row => row.accountId !== accountId), {accountId,receiver,time,reason,active:true}];
  return true;
}

export function recordUserLoginHold(state, accountId, receiver='') {
  const rows = Array.isArray(state.qqLoginHolds) ? state.qqLoginHolds : [];
  const prior = rows.find(row => row?.accountId === accountId);
  if (prior?.active && prior.source === 'user') return false;
  const noticeReceiver=prior?.source==='user'?prior.noticeReceiver:prior?.receiver;
  state.qqLoginHolds = [...rows.filter(row => row && row.accountId !== accountId),
    {accountId,...(/^\d{5,20}$/.test(receiver)?{receiver}:{}),...(noticeReceiver&&prior.time?{noticeReceiver,time:prior.time}:{}),
      source:'user',reason:'已手动标记此 QQ 账号受限',active:true}];
  return true;
}

export function preserveLoginWindow(status) {
  if (!status || status.isLogin && !status.isOffline) return false;
  return status.hasLoginError === true || status.qrLoginAccepted === true ||
    ['waiting_qrcode','generating_qrcode','qrcode_scanned','initializing','reconnecting'].includes(status.loginPhase);
}

export function loginControlRequestStatus(req) {
  if (req.method !== 'POST') return 405;
  if (req.headers?.origin === undefined) return 200;
  try {
    const origin=new URL(req.headers.origin);
    const expected=new URL((req.socket?.encrypted?'https://':'http://')+req.headers.host);
    return origin.origin===expected.origin?200:403;
  } catch { return 403; }
}

export function releaseLoginHold(state, accountId) {
  const hold = loginHold(state, accountId);
  if (hold) hold.active = false;
}

// A WebSocket upgrade alone does not identify the QQ receiving messages.
export function hasQQReceiver(socket, accountId) {
  return socket?.ready === true && socket.qqOnline !== false &&
    socket.qqAccountId === accountId && /^\d{5,20}$/.test(socket.qqSenderId || '');
}

export function hasActiveLoginWindow(state) {
  return state.webuiReachable && state.qqLoggedIn !== true &&
    (state.hasLiveQr === true || ['waiting_qrcode','generating_qrcode','qrcode_scanned','initializing'].includes(state.status));
}

export function currentQQLoginView({state, qr, verified, transportOpen, processFault, startupPhase, local}) {
  const mismatch=!verified&&state.status==='account_mismatch';
  const switching=!verified&&state.switchingLocal===true;
  const activeLogin=!mismatch&&hasActiveLoginWindow(state);
  const qqLoggedIn=verified?true:state.qqLoggedIn;
  const canRefreshQr=local&&!switching&&!mismatch&&!verified&&qqLoggedIn!==true&&state.webuiReachable===true&&
    (activeLogin||state.status==='login_error');
  const startupError=verified||state.qqLoggedIn===true||activeLogin?'':processFault||'';
  const loginPhase=verified?'ready':switching?'switching_account':mismatch?'account_mismatch':['login_error','receiver_mismatch'].includes(state.status)?state.status:activeLogin?(state.status==='offline'?'waiting_qrcode':state.status):
    state.qqLoggedIn===true?'waiting_bridge':transportOpen?'verifying_receiver':
    startupError==='QQ_FILE_DAMAGED'?'qq_files_reported_damaged':
    startupError==='QQ_PROCESS_ENDED'?'qq_process_ended':startupPhase||state.status;
  return {qqLoggedIn,loginPhase,startupError,
    canRefreshQr,
    canScan:canRefreshQr&&activeLogin&&!['qrcode_scanned','initializing','login_error'].includes(state.status),
    qrAvailable:canRefreshQr&&qr.available===true&&!['qrcode_scanned','initializing','login_error'].includes(state.status)};
}

export async function startDesktopIfNeeded({canStart, transportReady, readStatus, start,quickLogin,delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))}) {
  if (!canStart() || transportReady()) return false;
  let status = await readStatus(),started=false;
  if (!canStart() || transportReady() || status.qqLoggedIn === true) return false;
  if(!status.webuiReachable){await start();started=true;}
  if(typeof quickLogin!=='function')return started;
  // One saved-account attempt per startup. Never interrupt a scanned QR,
  // account verification or another account's already active login.
  for(let attempt=0;attempt<8;attempt++){
    if(!canStart()||transportReady()||status.qqLoggedIn===true||status.status==='account_mismatch'||status.hasLoginError||['qrcode_scanned','initializing'].includes(status.status))return started;
    if(status.webuiReachable&&(status.coreReady!==false||hasActiveLoginWindow(status))){await quickLogin({started});return started;}
    await delay(1000);if(!canStart()||transportReady())return started;
    status=await readStatus();
  }
  return started;
}

// Local QQ authentication is independent of which device owns the chat bridge.
export async function performLocalLogin({action,qq,switchFrom,readStatus,napcat,client,getQr,refreshQr,isStopped=()=>false,delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))}){
  if(!['start','restart','switch'].includes(action))throw Error('不支持的本机登录操作');
  const hasAccount=/^\d{5,12}$/.test(String(qq||''));
  const check=()=>{if(isStopped())throw Error('插件已停止，本次登录操作已取消');};
  check();
  const current=await readStatus();check();
  if(action==='switch'){
    if(!hasAccount||!/^\d{5,12}$/.test(switchFrom||'')||switchFrom===String(qq)||!napcat.switchAccount){
      throw Error('请先确认当前和目标机器人 QQ 号，再切换本机登录。');
    }
    if(current.status!=='account_mismatch'||current.localQQ!==switchFrom){
      throw Error('本机登录账号已经改变，请刷新连接页后再操作。');
    }
    const confirmCurrent=async()=>{
      check();
      const status=await client.getStatus();check();
      if(!status.isLogin||status.isOffline||!status.coreReady||(await client.getLoginInfo()).uin!==switchFrom){
        throw Error('本机 QQ 登录状态已改变，请重新核对。');
      }
      check();
    };
    const result=await napcat.switchAccount({port:client.webuiPort(),confirmCurrent,check});
    check();
    client.clear?.();
    return {...result,via:'switch',message:'已提交登录请求。二维码出现后，请先在手机 QQ 切到 '+qq+' 再扫码。'};
  }
  if(current.status==='account_mismatch')throw Error(current.error||'请先切换到当前配置对应的机器人账号。');
  if(action==='restart'){
    if(!hasAccount)throw Error('无法确认当前机器人账号，未停止任何 QQ 进程；请先扫码登录或配置账号');
    await napcat.stop();await delay(900);check();
    const result=await napcat.start({manualVerification:true});
    return{...result,via:'restart',message:'已重新启动本机QQ登录服务。是否登录成功以QQ状态为准。'};
  }
  if(current.qqLoggedIn===true)return{already:true,started:false,scheduled:false,message:'本机QQ已登录。'};
  if(!current.webuiReachable){if(!hasAccount)throw Error('请先在 NapCat 启动 QQ 登录窗口，或配置机器人账号后再启动');return napcat.start({manualVerification:true});}
  if(current.status==='qrcode_scanned'||current.status==='initializing')return{scheduled:true,started:false,message:'QQ 正在完成登录，请在手机 QQ 查看确认提示。'};
  if((current.coreReady===false||current.status==='core_not_ready')&&!hasActiveLoginWindow(current)){
    throw Error('QQ 登录服务尚未就绪，请重启当前账号的登录服务。');
  }
  let history=[];
  try{history=await client.getQuickLoginList();}catch(error){if(['WEBUI_2FA','WEBUI_AUTH','AUTH_EXPIRED'].includes(error.code))throw error;}
  check();
  if(hasAccount&&history.includes(String(qq))&&current.status!=='qrcode_scanned'){
    try{await client.setQuickLogin(String(qq));check();let remembered=false;
      if(typeof client.setQuickLoginAccount==='function')try{await client.setQuickLoginAccount(String(qq));remembered=true;}catch{}
      check();return{scheduled:true,started:false,remembered,message:'已请求使用本机历史登录记录；'+(remembered?'已保存下次启动使用的账号。':'')+'需要验证时请在QQ完成。'};}
    catch(error){check();const latest=await readStatus();if(latest.qqLoggedIn===true)return{already:true,started:false,scheduled:false,message:'本机QQ已登录。'};if(['WEBUI_2FA','WEBUI_AUTH','AUTH_EXPIRED'].includes(error.code))throw error;}
  }
  const latest=await readStatus();check();
  if(latest.qqLoggedIn===true)return{already:true,started:false,scheduled:false,message:'本机QQ已登录。'};
  if(latest.status==='account_mismatch')throw Error(latest.error||'本机登录账号已改变，请核对。');
  if(latest.status==='qrcode_scanned'||latest.status==='initializing')return{scheduled:true,started:false,
    message:latest.status==='initializing'?'QQ 正在初始化，消息连接尚未接通。':'请在手机 QQ 确认登录。'};
  const qr=await getQr();check();
  if(!qr.available){await refreshQr();check();const fresh=await getQr();if(!fresh.available)throw Error('QQ 尚未生成可用二维码，不能确认登录已准备好，请稍后检查或重启本机 QQ / NapCat。');}
  return{scheduled:true,started:false,message:hasAccount?'请先在手机 QQ 切到 '+qq+'，再扫描当前二维码。':'请用机器人账号的手机 QQ 扫码并确认。'};
}
