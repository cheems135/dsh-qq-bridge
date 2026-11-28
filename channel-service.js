const HOME = 'https://pd.qq.com/';
const COMMENT_MAX = 2000;
const CHANNEL_COOKIE_NAMES = new Set(['p_skey', 'p_uin', 'uin', 'skey', 'pt4_token', 'daid']);

function channelUrl(value) {
  const text = String(value || '').trim();
  if (!text) throw Error('需要腾讯频道页面地址');
  let url;
  try { url = new URL(text); } catch { throw Error('频道地址无效'); }
  if (url.protocol !== 'https:' || url.hostname !== 'pd.qq.com') throw Error('只支持 https://pd.qq.com 的频道页面');
  return url.href;
}

function pageText(snapshot) {
  return String(snapshot?.text || '');
}

function findButton(snapshot, pattern) {
  const rows = Array.isArray(snapshot?.elements) ? snapshot.elements : [];
  return rows.find((row) => row?.type === 'button' && pattern.test(String(row.label || ''))) || null;
}

function findRow(snapshot, predicate) {
  const rows = Array.isArray(snapshot?.elements) ? snapshot.elements : [];
  return rows.find(predicate) || null;
}

function findJoinRow(snapshot) {
  return findRow(snapshot, (row) => row?.joinButton === true || /^加入频道$/.test(String(row?.label || '')));
}

function findLeaveRow(snapshot) {
  return findRow(snapshot, (row) => row?.leaveButton === true || /^(退出频道|已加入)$/.test(String(row?.label || '')));
}

function loginRequired(snapshot) {
  const text = pageText(snapshot);
  return /登录后评论|登录腾讯频道|请先登录/.test(text) || (!/发言要友善/.test(text) && !!findButton(snapshot, /登录|登入|sign.?in|log.?in/i));
}

function commentCount(text) {
  const match = String(text || '').match(/评论\s*(\d+)/);
  return match ? Number(match[1]) : null;
}

function shortSnapshot(snapshot) {
  return {
    url: snapshot?.url || '',
    title: snapshot?.title || '',
    text: pageText(snapshot).slice(0, 6000),
    elements: (snapshot?.elements || []).slice(0, 100),
  };
}

function cookieFields(value) {
  const fields = {};
  for (const item of String(value || '').split(';')) {
    const index = item.indexOf('=');
    if (index < 1) continue;
    const name = item.slice(0, index).trim();
    const cookieValue = item.slice(index + 1).trim();
    if (name && cookieValue) fields[name] = cookieValue;
  }
  return fields;
}

function channelCookieObjects(credentials) {
  const fields = cookieFields(credentials?.cookies ?? credentials);
  if (!fields.p_skey) return [];
  const now = Math.floor(Date.now() / 1000);
  return Object.entries(fields)
    .filter(([name]) => CHANNEL_COOKIE_NAMES.has(name))
    .map(([name, value]) => ({
      name,
      value,
      domain: '.pd.qq.com',
      path: '/',
      secure: true,
      httpOnly: false,
      sameSite: 'Lax',
      expires: now + 30 * 24 * 60 * 60,
    }));
}

export function createChannelService({ browser, getQQCookies } = {}) {
  if (!browser || typeof browser.act !== 'function') throw Error('频道服务需要浏览器控制器');

  async function act(args = {}, context = {}) {
    const action = String(args.action || 'status');
    if (['status', 'login', 'read', 'join', 'comment', 'like'].includes(action) === false) throw Error('不支持的频道动作');
    if (action === 'status') return status(args, context);
    if (action === 'login') return login(args, context);
    if (action === 'read') return read(args, context);
    if (action === 'join') return join(args, context);
    if (action === 'comment') return comment(args, context);
    return like(args, context);
  }

  async function open(url, context) {
    const snap = await browser.act({ action: 'navigate', url: channelUrl(url) }, context);
    await browser.act({ action: 'wait', milliseconds: 1800 }, context);
    return browser.act({ action: 'snapshot' }, context);
  }

  async function wait(context, milliseconds = 500) {
    return browser.act({ action: 'wait', milliseconds }, context);
  }

  async function syncFromQQ(context) {
    if (typeof getQQCookies !== 'function' || typeof browser.addCookies !== 'function') {
      return { ok: false, reason: '当前 QQ 登录未接入频道同步' };
    }
    let credentials;
    try {
      credentials = await getQQCookies('pd.qq.com');
    } catch {
      return { ok: false, reason: 'QQ 聊天当前未登录或未取得频道凭据' };
    }
    const cookies = channelCookieObjects(credentials);
    if (!cookies.length) return { ok: false, reason: 'QQ 登录没有返回可用的频道凭据' };
    try {
      await browser.addCookies(cookies, context);
    } catch {
      return { ok: false, reason: '频道凭据写入浏览器失败' };
    }
    return { ok: true, count: cookies.length };
  }

  async function openWithQQ(url, context) {
    const sync = await syncFromQQ(context);
    let snap = await open(url, context);
    let stillRequired = loginRequired(snap);
    if (stillRequired && sync.ok) {
      snap = await open(url, context);
      stillRequired = loginRequired(snap);
    }
    return { snap, loginRequired: stillRequired, syncedFromQQ: sync.ok && !stillRequired, sync };
  }

  async function status(args, context) {
    const url = channelUrl(args.url || HOME);
    const result = await openWithQQ(url, context);
    const snap = result.snap;
    const text = pageText(snap);
    const joinButton = findJoinRow(snap);
    const leaveButton = findLeaveRow(snap);
    const joined = !joinButton && (!!leaveButton || /退出频道|频道成员|已加入|加入成功|去频道/.test(text) || (!/未加入的频道/.test(text) && /我的频道/.test(text)));
    return {
      ok: true,
      action: 'status',
      url: snap?.url || url,
      title: snap?.title || '',
      loggedIn: !result.loginRequired,
      loginRequired: result.loginRequired,
      syncedFromQQ: result.syncedFromQQ,
      joined,
      hasJoinButton: !!joinButton,
      commentCount: commentCount(text),
      text: text.slice(0, 1200),
      ...(result.sync?.reason ? { syncReason: result.sync.reason } : {}),
    };
  }

  async function login(args, context) {
    const result = await openWithQQ(args.url || HOME, context);
    const snap = result.snap;
    if (!result.loginRequired) {
      return {
        ok: true,
        action: 'login',
        alreadyLoggedIn: true,
        syncedFromQQ: result.syncedFromQQ,
        loginRequired: false,
        url: snap?.url || HOME,
        text: pageText(snap).slice(0, 800),
      };
    }
    const loginButton = findButton(snap, /登录|登入|sign.?in|log.?in/i);
    if (!loginButton) {
      return {
        ok: false,
        action: 'login',
        alreadyLoggedIn: false,
        syncedFromQQ: false,
        loginRequired: true,
        url: snap?.url || HOME,
        text: pageText(snap).slice(0, 1000),
        ...(result.sync?.reason ? { syncReason: result.sync.reason } : {}),
        next: '如果 QQ 聊天还没登录，先在“登录 QQ”里扫一次；当前显示的是频道自己的兜底二维码，只在 QQ 同步失败时使用。',
      };
    }
    await browser.act({ action: 'click', ref: loginButton.ref }, context);
    const after = await wait(context, 4000);
    const shot = await browser.act({ action: 'screenshot' }, context);
    return {
      ok: true,
      action: 'login',
      alreadyLoggedIn: false,
      syncedFromQQ: false,
      loginRequired: true,
      url: after?.url || snap?.url || HOME,
      title: after?.title || '',
      file: shot?.file || '',
      text: pageText(after).slice(0, 1000),
      ...(result.sync?.reason ? { syncReason: result.sync.reason } : {}),
      next: '如果 QQ 聊天还没登录，先在“登录 QQ”里扫一次；当前显示的是频道自己的兜底二维码，只在 QQ 同步失败时使用。',
    };
  }

  async function read(args, context) {
    const result = await openWithQQ(args.url, context);
    return { ok: true, action: 'read', ...shortSnapshot(result.snap), syncedFromQQ: result.syncedFromQQ };
  }

  async function join(args, context) {
    const url = args.url || (args.guild ? `https://pd.qq.com/g/${String(args.guild).replace(/[^A-Za-z0-9_-]/g, '')}` : '');
    if (!url) throw Error('加入频道需要 url 或 guild');
    let result = await openWithQQ(url, context);
    let snap = result.snap;
    if (result.loginRequired) {
      return { ok: false, action: 'join', loginRequired: true, joined: false, url: snap?.url || url, text: pageText(snap).slice(0, 1000), next: 'QQ 聊天登录后频道会自动同步；同步失败才需要再扫频道二维码。' };
    }
    const joinButton = findJoinRow(snap);
    if (!joinButton) {
      return {
        ok: true,
        action: 'join',
        alreadyJoined: true,
        joined: true,
        blocked: false,
        url: snap?.url || url,
        text: pageText(snap).slice(0, 1200),
      };
    }
    await browser.act({ action: 'click', ref: joinButton.ref }, context);
    snap = await wait(context, 700);
    const confirm = findRow(snap, (row) => /^(确认|确定|加入|确认加入)$/.test(String(row?.label || '')));
    if (confirm) {
      await browser.act({ action: 'click', ref: confirm.ref }, context);
    }
    snap = await wait(context, 1800);
    const still = findJoinRow(snap);
    const joinedText = /加入成功|已加入|退出频道|频道成员/.test(pageText(snap));
    const blocked = !!still && /答题|审核|申请|验证|无法加入|暂不/.test(pageText(snap));
    const joined = (!still || joinedText) && !blocked;
    return {
      ok: joined,
      action: 'join',
      joined,
      joinedText,
      blocked,
      needsAttention: !joined && !!still,
      url: snap?.url || url,
      text: pageText(snap).slice(0, 1200),
    };
  }

  async function comment(args, context) {
    const text = String(args.text || '').trim();
    if (!text) throw Error('评论内容为空');
    if (text.length > COMMENT_MAX) throw Error('评论超过 ' + COMMENT_MAX + ' 字');
    let result = await openWithQQ(args.url, context);
    let snap = result.snap;
    const before = pageText(snap);
    if (result.loginRequired) {
      return { ok: false, action: 'comment', loginRequired: true, posted: false, text: before.slice(0, 1000), next: 'QQ 聊天登录后频道会自动同步；同步失败才需要再扫频道二维码。' };
    }
    let input = findRow(snap, (row) => row?.channelInput === true);
    if (!input) input = findRow(snap, (row) => /发言要友善|说点什么|写下你的评论/.test(String(row?.label || '')));
    if (!input) throw Error('找不到频道评论输入框');
    await browser.act({ action: 'click', ref: input.ref }, context);
    snap = await wait(context, 300);
    let editor = findRow(snap, (row) => row?.editable === true);
    if (!editor) throw Error('评论编辑器未打开');
    await browser.act({ action: 'fill', ref: editor.ref, text }, context);
    snap = await wait(context, 250);
    const send = findButton(snap, /^发送$/);
    if (send) await browser.act({ action: 'click', ref: send.ref }, context);
    else await browser.act({ action: 'press', ref: editor.ref, key: 'Enter' }, context);
    snap = await wait(context, 1200);
    const after = pageText(snap);
    const beforeCount = commentCount(before);
    const afterCount = commentCount(after);
    const editorAfter = findRow(snap, (row) => row?.editable === true);
    const editorText = String(editorAfter?.label || '');
    const countChanged = beforeCount !== null && afterCount !== null && afterCount > beforeCount;
    const echoedInEditor = editorText.includes(text);
    const posted = countChanged || (beforeCount === null && after.includes(text) && !echoedInEditor);
    return {
      ok: posted,
      action: 'comment',
      posted,
      beforeCount,
      afterCount,
      echoedInEditor,
      syncedFromQQ: result.syncedFromQQ,
      url: snap?.url || args.url,
      text: after.slice(0, 1200),
      ...(!posted ? { next: echoedInEditor ? '内容仍停在编辑器，没有确认发出；先读取页面，不要重复提交。' : '没有看到评论数增加；不要重试发送，先读取页面确认是否登录或触发验证。' } : {}),
    };
  }

  async function like(args, context) {
    let result = await openWithQQ(args.url, context);
    let snap = result.snap;
    if (result.loginRequired) {
      return { ok: false, action: 'like', loginRequired: true, changed: false, next: 'QQ 聊天登录后频道会自动同步；同步失败才需要再扫频道二维码。' };
    }
    const row = findRow(snap, (item) => item?.likeContainer === true);
    if (!row) throw Error('找不到帖子点赞按钮');
    const before = String(row.label || '');
    await browser.act({ action: 'click', ref: row.ref }, context);
    snap = await wait(context, 600);
    const afterRow = findRow(snap, (item) => item?.likeContainer === true);
    const after = String(afterRow?.label || '');
    const beforeCount = Number(before);
    const afterCount = Number(after);
    const changed = before !== after;
    return {
      ok: true,
      action: 'like',
      changed,
      before,
      after,
      liked: changed && Number.isFinite(beforeCount) && Number.isFinite(afterCount) ? afterCount > beforeCount : undefined,
      syncedFromQQ: result.syncedFromQQ,
      url: snap?.url || args.url,
      text: pageText(snap).slice(0, 800),
    };
  }

  return { act };
}
