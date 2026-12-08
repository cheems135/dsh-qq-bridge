import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {readFileSync} from 'node:fs';
import * as directives from '../long-directives.js';
import {segmentsOf} from '../bridge-features.js';
import {qqHumanWords} from '../qq-poke.js';

const source = readFileSync(new URL('../index.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const owner = 'private:10001';
const other = 'private:10002';
const now = Date.parse('2026-12-02T12:10:00+08:00');

function section(begin, end, start = 0) {
  const first = source.indexOf(begin, start);
  const last = source.indexOf(end, first + begin.length);
  assert.ok(first >= 0 && last > first, 'Missing production section ' + begin);
  return source.slice(first, last);
}

function fixture({local = false, confirm = false, trigger = {kind: 'event', note: '开饭'}} = {}) {
  const rule = {id: 'meal', name: '饭后散步', text: '去看看小树', scope: owner,
    updatedAt: now - 15 * 60000, requiresConfirm: confirm, trigger};
  const settings = {activeAccountId: 'bot-a', owners: ['10001'], localChat: {enabled: local}};
  const state = {directives: [rule]};
  const switches = {persona: 'p', standby: false, muted: false, allowed: true, receipt: true};
  const calls = [], chats = new Map();
  let route;
  const findRule = () => state.directives[0];
  const head = (key = owner) => findRule().runs?.[JSON.stringify([settings.activeAccountId, switches.persona, key])];
  const submit = async (backend, chat, cue, kind, options) => {
    assert.equal(options.directiveCurrent(), true);
    calls.push({backend, key: chat.key, kind, cue, stamp: head(chat.key)?.stamp});
    return switches.receipt;
  };
  const deps = {
    ...directives, segmentsOf, qqHumanWords, featureState: state, settings, chats, stopped: false, accountPaused: false,
    timeZone: 'Asia/Shanghai', socket: {ready: true}, cfg: {dataDir: 'fixture'}, join: () => '',
    readFileSync: () => '[]', log() {}, diagnosticFailure: String,
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [now])); }
      static now() { return now; }
    },
    activePersona: () => ({id: switches.persona}), recordsAllowed: () => switches.allowed,
    autonomousStandby: () => switches.standby, autonomyConfig: () => ({enabled: true}),
    inDnd: () => switches.muted, pausedConversation: () => false, featureProfile: () => ({proactive: true}),
    privateInitiativeAllowed: () => true, groupStopped: () => false, saveFeatures: () => true,
    ensureSession: async () => { if (switches.beforeSession) await switches.beforeSession(); return 'session'; },
    attachChat: (id, chat) => chats.set(id, chat),
    nudge: (...args) => submit('host', ...args), startLocalAutonomousTurn: (...args) => submit('local', ...args),
    effectiveUsers: () => ['10001'], effectiveGroups: () => [], chatKeyValid: () => true,
    bridgeWebServer: () => ({register: r => { route = r.handler; }}), ctx: {effect: fn => fn()},
    jsonResponse: (res, status, data) => res({status, data})
  };
  const branchStart = source.indexOf('  function enrichConversation(');
  assert.ok(branchStart >= 0);
  const consume = section('    try{\n      const words=payload._bridgeMemoryUserText??qqHumanWords', '    // Background diagnostics', branchStart);
  const code = section('  function directiveList()', '  const directiveTimer=') +
    section("  {const web=bridgeWebServer();if(web)ctx.effect(()=>web.register({kind:'exact',path:'/im-bridge/directives'", '  function effectiveServiceSources') +
    '\nreturn {tick:checkDueDirectives, capture:captureDirectiveEvent, claim(chat,payload){return claimIncomingDirective(chat,payload);}, enrich(chat,payload){const text=payload._bridgeMemoryUserText,content=[];\n' +
    consume + '\nreturn content;}};';
  const api = Function(...Object.keys(deps), code)(...Object.values(deps));
  const payload = (id, text, extras) => ({message_id: id, time: now / 1000, _bridgeMemoryUserText: text, ...extras});
  const capture = (id, text = '开饭') => api.capture({key: owner}, payload(id, text), text);
  const incoming = (key, id, text, extras = {}) => api.enrich({key}, payload(id, text, extras)).filter(part => part._bridgeContext === 'directiveDue');
  const claim = (key, id, text, extras = {}) => api.claim({key}, payload(id, text, extras));
  const post = body => new Promise(resolve => {
    const req = new EventEmitter();
    req.method = 'POST';
    route(req, resolve);
    req.emit('data', JSON.stringify(body));
    req.emit('end');
  });
  const approval = run => ({action: 'approve', id: rule.id, key: run.key, personaId: run.personaId,
    accountId: run.accountId, revision: run.revision, stamp: run.stamp});
  return {settings, switches, calls, rule, head, tick: api.tick, capture, incoming, post, approval, claim: api.claim, claimMessage: claim, enrich: api.enrich};
}

for (const local of [false, true]) {
  test((local ? 'local' : 'host') + ' scheduler submits each confirmed event once, including the one queued during approval', async () => {
    const f = fixture({local, confirm: true});
    f.capture('m1');
    const first = f.approval(f.head());
    f.capture('m2');
    f.capture('m2');
    await f.tick();
    assert.deepEqual(f.calls, []);
    f.switches.persona = 'different';
    assert.equal((await f.post(first)).status, 400);
    f.switches.persona = 'p';
    assert.equal((await f.post(first)).status, 200);
    await Promise.all([f.tick(), f.tick()]);
    assert.deepEqual(f.calls.map(c => [c.backend, c.key, c.kind, c.stamp]), [[local ? 'local' : 'host', owner, 'directive', 'event:m1']]);
    assert.match(f.calls[0].cue, /去看看小树/);
    await f.tick();
    assert.equal(f.head().stamp, 'event:m2');
    assert.equal(f.head().status, 'approval');
    assert.equal((await f.post(first)).status, 400);
    assert.equal((await f.post(f.approval(f.head()))).status, 200);
    await f.tick();
    f.capture('m1');
    f.capture('m2');
    await f.tick();
    assert.deepEqual(f.calls.map(c => c.stamp), ['event:m1', 'event:m2']);
  });
}

test('a standby timer records a due interval and only a genuine message in scope consumes the cue once', async () => {
  const f = fixture({trigger: {kind: 'hourly', time: '10m'}});
  f.switches.standby = true;
  await f.tick();
  assert.equal(f.head()?.status, 'ready');
  assert.equal(f.claimMessage(other, 'other', '好呀') ?? null, null);
  for (const extra of [{_sleepReview: true}, {_bridgePoke: true}, {_bridgeApiTaskDone: true}, {_bridgeWithdrawn: true}, {post_type: 'notice'}, {self_id: 123, user_id: 123}, {message_id: ''}])
    assert.equal(f.claimMessage(owner, 'system', '好呀', extra) ?? null, null);
  f.switches.allowed = false;
  assert.equal(f.claimMessage(owner, 'denied', '好呀') ?? null, null);
  f.switches.allowed = true;
  assert.equal(f.head().status, 'ready');
  assert.equal(f.incoming(owner, 'real', '好呀').length, 0);
  const claim = f.claimMessage(owner, 'real', '好呀');
  assert.match(claim.cue, /饭后散步/);
  assert.equal(f.head().status, 'submitting');
  assert.equal(f.claimMessage(owner, 'racing', '另外一句') ?? null, null);
  claim.finish('presented');
  assert.equal(f.head().status, 'presented');
  assert.equal(f.claimMessage(owner, 'next', '然后呢') ?? null, null);
  f.switches.standby = false;
  await f.tick();
  assert.deepEqual(f.calls, []);
});

test('host rechecks account after async session creation, and unknown delivery is never replayed for that event', async () => {
  const f = fixture();
  f.capture('m1');
  let release, started;
  const waiting = new Promise(resolve => { started = resolve; });
  f.switches.beforeSession = () => { started(); return new Promise(resolve => { release = resolve; }); };
  const pending = f.tick();
  await waiting;
  f.settings.activeAccountId = 'bot-b';
  release();
  await pending;
  assert.deepEqual(f.calls, []);
  f.settings.activeAccountId = 'bot-a';
  assert.equal(f.head().status, 'ready');
  delete f.switches.beforeSession;
  f.switches.receipt = null;
  await f.tick();
  assert.equal(f.head().status, 'unknown');
  f.capture('m1');
  await f.tick();
  assert.equal(f.calls.length, 1);
  f.switches.receipt = true;
  f.capture('m3');
  await f.tick();
  assert.deepEqual(f.calls.map(c => c.stamp), ['event:m1', 'event:m3']);
  assert.equal(f.head().status, 'submitted');
});

test('same interval stamp in two accounts cannot transfer approval, nor can a stale card approve a new rule revision', async () => {
  const f = fixture({confirm: true, trigger: {kind: 'hourly', time: '10m'}});
  await f.tick();
  const oldCard = f.approval(f.head());
  f.settings.activeAccountId = 'bot-b';
  await f.tick();
  const newCard = f.approval(f.head());
  assert.equal(oldCard.stamp, newCard.stamp);
  assert.equal((await f.post(oldCard)).status, 400);
  assert.equal(f.head().status, 'approval');
  f.rule.updatedAt++;
  await f.tick();
  assert.equal(newCard.stamp, f.head().stamp);
  assert.equal((await f.post(newCard)).status, 400);
  assert.equal(f.head().status, 'approval');
  assert.equal((await f.post(f.approval(f.head()))).status, 200);
  await f.tick();
  assert.equal(f.calls.length, 1);
});


test('ordinary host admission retains the event across preparation failure and puts it in exactly one accepted prompt', async () => {
  const f = fixture(), sessionId = 'session', sent = [];
  const chat = {key: owner, kind: 'private', userId: '10001', chatId: '10001'};
  const noop = () => {}, empty = () => '';
  let failPrepare = true, failPrompt = false;
  const deps = {
    runtimeStandby: empty, apiInvocationAllowed: () => true, featureState: {floors: {}},
    chats: new Map([[sessionId, {}]]), state: {chats: {[owner]: {sessionId}}},
    ctx: {get: () => null, sessionController: {prompt: async request => {
      sent.push(request);
      if (failPrompt) throw Error('host receipt interrupted');
    }}},
    ensureSession: async () => sessionId, rotateApiConversation: noop, configureModel: noop,
    installAgentContext: () => true, pinApprovalPolicy: noop, MAX_PARTIAL_LOG: 120,
    buildContent: async (payload, text) => [{type: 'text', text}], chatReplyAnchor: noop, replyAnchorHint: empty,
    turnReceiptHint: empty, messages: [], memories: {}, stickerAvailabilityHint: empty,
    enrichConversation: (chat, payload, content) => content.push(...f.enrich(chat, payload)),
    claimIncomingDirective: f.claim, prepareWalletContext: noop,
    prepareCalendarContext: () => { if (failPrepare) throw Error('calendar not ready'); },
    prepareWebsiteContext: noop, prepareVideoCards: noop, prepareMusicEvidence: noop,
    prepareMediaEvidence: noop, understandMediaRequest: async () => ({kinds: []}), generationCooldowns: new Map(),
    generationKey: empty, mediaIntentHint: empty, accountPaused: false, stopped: false,
    settings: {realism: {enabled: true}}, clockStamp: empty, mediaShareHint: empty, isSoloStickerTurn: () => false,
    personaPreamble: new Map(), sessionDigests: new Map(), featureProfile: () => ({}), auditForTurn: () => ({id: 'audit'}),
    singingReferenceFor: noop, saveFeatures: noop, residenceParts: () => [], conversationExecutionHint: empty,
    turnContextReady: new Set(), turnContexts: new Map(), promptBudget: {pack: () => ({})}, recipientIdentity: empty,
    sessionInstructions: new Map(), randomUUID: () => 'request', markSubmissionStarted: noop, timeZone: 'Asia/Shanghai',
    log: noop, diagnosticFailure: e => e.message, localIssueReply: e => { throw e; }, waitStyleForChat: empty,
    activePersona: () => ({}), sendText: noop, auditById: noop, mind: null, calendarMeta: noop
  };
  const admit = Function(...Object.keys(deps), 'return (' + section('  async function admit(chat, text, payload)', '  function isSoloStickerTurn(').trim() + ')')(...Object.values(deps));
  const say = (id, text) => admit(chat, text, {user_id: chat.userId, message_id: id, _bridgeMemoryUserText: text});
  await assert.rejects(say('m1', '开饭'), /calendar not ready/);
  assert.equal(f.head().status, 'ready');
  assert.equal(sent.length, 0);
  failPrepare = false;
  await say('m1', '开饭');
  assert.equal(f.head().status, 'presented');
  await say('m2', '那走吧');
  const due = request => request.content.filter(part => String(part.text).includes('本轮已触发的长期指令')).length;
  assert.deepEqual(sent.map(due), [1, 0]);
  failPrompt = true;
  await assert.rejects(say('m3', '开饭'), /host receipt interrupted/);
  assert.equal(f.head().status, 'unknown');
  failPrompt = false;
  await say('m3', '开饭');
  assert.deepEqual(sent.map(due), [1, 0, 1, 0]);
});

test('event matching excludes synthetic input and other conversations, and a new message after dismissal is eligible', async () => {
  const f = fixture({confirm: true});
  for (const extra of [{_sleepReview: true}, {_bridgePoke: true}, {_bridgeApiTaskDone: true}, {_bridgeWithdrawn: true}, {post_type: 'notice'}, {self_id: 123, user_id: 123}, {message_id: ''}, {time: (now - 7200000) / 1000}])
    f.incoming(owner, 'system', '开饭', extra);
  f.incoming(other, 'other', '开饭');
  f.incoming(owner, 'different', '还早');
  assert.equal(f.head(), undefined);
  f.incoming(owner, 'm1', '开饭');
  assert.equal(f.head().status, 'approval');
  const dismissed = {...f.approval(f.head()), action: 'dismiss'};
  assert.equal((await f.post(dismissed)).status, 200);
  f.incoming(owner, 'm1', '开饭');
  assert.equal(f.head().status, 'dismissed');
  await f.tick();
  assert.equal(f.calls.length, 0);
  f.incoming(owner, 'm2', '开饭');
  assert.equal(f.head().status, 'approval');
  assert.equal((await f.post(f.approval(f.head()))).status, 200);
  await f.tick();
  assert.deepEqual(f.calls.map(c => c.stamp), ['event:m2']);
});

test('local gateway only claims at /turn, releases verified connection refusal, and keeps an uncertain response from replaying', async () => {
  const f = fixture({local: true}), baseUrl = 'http://fixture.invalid', requests = [];
  const chat = {key: owner, kind: 'private', userId: '10001'};
  const scope = {active: true}, gatewayDeadline = new AbortController();
  const payload = {message_id: 'm1', user_id: chat.userId, _bridgeMemoryUserText: '开饭'};
  const options = {method: 'POST', body: {messages: [{role: 'user', content: '开饭'}]}};
  let failure;
  const deps = {
    baseUrl, chat, scope, payload, gatewayDeadline, localScopeCurrent: s => s.active, claimIncomingDirective: f.claim,
    requestLocalJson: async (address, options) => {
      requests.push({address, messages: options.body.messages});
      if (failure) throw Object.assign(Error(failure), {code: failure});
      return {ok: true, status: 200, body: {}};
    }
  };
  const gateway = Function(...Object.keys(deps), section('      const submitRequest=async(address,options)=>{', '      if(settings.agency?.enabled&&agencyTools?.localTools') + '\nreturn submitRequest;')(...Object.values(deps));
  f.incoming(owner, 'm1', '开饭');
  await gateway(baseUrl + '/v1/local/host-tools', options);
  assert.equal(f.head().status, 'ready');
  scope.active = false;
  await assert.rejects(gateway(baseUrl + '/v1/local/turn', options));
  assert.equal(requests.length, 1);
  assert.equal(f.head().status, 'ready');
  scope.active = true;
  failure = 'ECONNREFUSED';
  await assert.rejects(gateway(baseUrl + '/v1/local/turn', options));
  assert.equal(f.head().status, 'ready');
  failure = '';
  await gateway(baseUrl + '/v1/local/turn', options);
  assert.equal(f.head().status, 'presented');
  assert.deepEqual(options.body.messages.map(m => m.role), ['user']);
  assert.deepEqual(requests.at(-1).messages.map(m => m.role), ['system', 'user']);
  assert.match(requests.at(-1).messages[0].content, /去看看小树/);
  payload.message_id = 'm2';
  f.incoming(owner, 'm2', '开饭');
  failure = 'ECONNRESET';
  await assert.rejects(gateway(baseUrl + '/v1/local/turn', options));
  assert.equal(f.head().status, 'unknown');
  f.incoming(owner, 'm2', '开饭');
  failure = '';
  await gateway(baseUrl + '/v1/local/turn', options);
  assert.deepEqual(requests.at(-1).messages.map(m => m.role), ['user']);
  payload.message_id = 'm3';
  f.incoming(owner, 'm3', '开饭');
  await gateway(baseUrl + '/v1/local/turn', options);
  assert.equal(f.head().stamp, 'event:m3');
  assert.equal(f.head().status, 'presented');
});
