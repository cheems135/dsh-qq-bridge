import {calendarNow} from './life-memory.js';

import {CONVERSATION_PAUSE_MS} from './conversation-care.js';

const hour = 60 * 60_000;

const greeting = /^(?:早|早安|早上好|上午好|中午好|午安|下午好|晚上好)[呀啊哦喔啦呢～~]*$/u;
const goodnight = /^晚安[呀啊哦喔啦呢～~]*$/u;
const waking = /^(?:(?:我)?(?:刚刚?|才|这才)(?:睡醒|醒来|醒|起床)(?:了)?|(?:我)?(?:睡醒|醒|起床)了)[呀啊哦啦呢～~]*$/u;
const routines = [
  {
    activity: '休息',
    says: /^(?:我)?(?:先|要|得|准备|打算|马上|这就)?(?:去)?(?:睡(?:觉|会儿)?|补个觉|午睡|午休|休息)(?:了|啦|一会儿|一下)?[呀啊哦啦呢～~]*$/u,
    asks: /(?:睡醒|起床|醒|睡着)(?:了)?(?:没|吗|嘛|了[？?])|还没睡[吗嘛？?]/u,
  },
  {
    activity: '洗澡',
    says: /^(?:我)?(?:先|要|得|准备|打算|这就)?(?:去)?洗(?:个|一下)?澡(?:了|去)?[呀啊哦啦呢～~]*$/u,
    asks: /(?:澡?洗完|洗好)(?:澡)?(?:了)?(?:没|吗|嘛|了[？?])/u,
  },
  {
    activity: '吃饭',
    says: /^(?:我)?(?:先|要|得|准备|打算|这就|马上)?(?:去)?吃(?:早饭|早餐|午饭|午餐|晚饭|晚餐|饭)(?:了|去)?[呀啊哦啦呢～~]*$/u,
    asks: /(?:吃完|吃好)(?:早饭|午饭|晚饭|饭)?(?:了)?(?:没|吗|嘛|了[？?])/u,
  },
  {
    activity: '修东西',
    says: /^(?:等(?:一下|一会儿)?我(?:先|再)?|我(?:先|再|去|要|得|这就))修|^我修(?:修|一下|一会儿)/u,
    asks: /(?:修好|修完)(?:了)?(?:没|吗|嘛|了[？?])|修到哪(?:里|儿|一步)|修得怎么样/u,
  },
];

export const conversationTime = at => calendarNow(at, 'Asia/Shanghai');

function withoutQuotes(value) {
  return String(value ?? '').replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"\n]*"/gu, ' ').trim();
}

function clauses(words) {
  return withoutQuotes(words).split(/[，,。！!；;\n]/u)
    .map(clause => clause.trim().replace(/^(?:得了\s*){1,2}/u, ''))
    .filter(clause => clause && !/[？?]/u.test(clause));
}

function routineDeparture(words, turns) {
  if (/提醒我|问我|叫醒我|催我/u.test(withoutQuotes(words))) return null;
  const last = turns.at(-1) || '';
  if (goodnight.test(last)) return routines[0];
  return routines.find(({says}) => says.test(last)) || null;
}

export function conversationTimingHint(words, {now = Date.now(), receivedAt = now} = {}) {
  const turns = clauses(words);
  // clauses() omits questions for routine detection. Keep the actual final clause
  // here so a sign-off followed by a question cannot close the conversation.
  const finalClause = withoutQuotes(words).split(/[，,。！!；;\n]/u).map(part => part.trim()).filter(Boolean).at(-1) || '';
  let guidance = '';
  if (turns.some(turn => waking.test(turn))) {
    guidance = '对方说自己刚醒。顺着这句话问候或接个轻松的梗。入睡时间、醒来的原因、睡了多久和是否吃过饭都未知。钟点已给出，留作背景，不用再问几点。';
  } else if (goodnight.test(finalClause)) {
    guidance = '晚安用于休息或道别。顺着回句晚安，留出结束聊天的空间。省去自己的离线状态、接下来的计划和续聊问题。';
  } else if (greeting.test(finalClause) && turns.length === 1) {
    guidance = '顺着对方回个招呼。早安也可以接刚醒的人，晚上好用于开场。简单问好可以就此停住，自己的近况只提已有依据的，省掉无话找话的追问。';
  } else if (routineDeparture(words, clauses(finalClause))) {
    guidance = '对方提到接下来要做的事。若话在收尾，接一句就够了。让对方去忙，休息时顺着道别，不布置任务或催他回来。';
  }
  if (!guidance) return '';
  const current = conversationTime(now);
  const sent = Number(receivedAt) > 0 && now - Number(receivedAt) >= hour ? conversationTime(Number(receivedAt)) : null;
  return '【问候与收尾】现在 '+current.clock+'。'+(sent?'这句话发于 '+sent.day+' '+sent.clock+'，按当时的语境接。':'')+guidance;
}

function recentDeparture(lastUser, now) {
  const at = Number(lastUser?.at);
  if (!(at > 0 && at <= now && now - at < CONVERSATION_PAUSE_MS)) return null;
  const words = withoutQuotes(lastUser.text);
  const last = words.split(/[，,。！!；;\n]/u).map(part => part.trim()).filter(Boolean).at(-1);
  return routineDeparture(words, clauses(last));
}

export function initiativeTimingHint(lastUser, now = Date.now()) {
  if (!(Number(lastUser?.at) > 0)) return '';
  const elapsed = now - Number(lastUser.at);
  const earlierDay = elapsed >= hour && conversationTime(Number(lastUser.at)).day !== conversationTime(now).day;
  const routine = recentDeparture(lastUser, now);
  return [
    (earlierDay || elapsed >= 6 * hour) && '上次对方发言已隔了很久。旧话当背景，开场贴合当前时段。是否已醒、已吃饭或正在忙都未知。',
    routine && '对方之前说要'+routine.activity+'，进度未知。让这段话自然收尾，有具体的新想法可照常分享。',
  ].filter(Boolean).join('');
}

// Only a draft entirely about checking progress can be held. Classify the full
// draft before delivery splits it, so line breaks do not change its meaning.
export function routineQuestionActivity(words) {
  const original = withoutQuotes(words);
  if (/\[(?:图|图片|照片|视频|表情包)[:：][^\]\n]+\]/u.test(original)) return '';
  const plain = original.replace(/\[[^\]\n]*\]/gu, ' ').trim();
  const text = plain || original.match(/^\[(?:语音|声音)[:：]([^\]\n]+)\]$/u)?.[1] || '';
  const parts = text.split(/[，,。！!；;…\n]+|(?<=[？?])/u).map(part => part.trim()).filter(Boolean);
  const questions = parts.filter(part => !/^(?:没催你|(?:我)?(?:就|只)?(?:是)?想问(?:你)?(?:一下|一声)?)[哦呀啊啦～~]*$/u.test(part));
  if (!questions.length) return '';
  const asksOnly = (part, asks) => {
    const match = asks.exec(part.replace(/^(?:(?:我)?(?:就|只)?(?:是)?想问(?:你)?(?:一下|一声)?)[：:]?/u, ''));
    if (!match) return false;
    const prefix = match.input.slice(0, match.index);
    const suffix = match.input.slice(match.index + match[0].length);
    return /^(?:你(?:那边)?|现在|已经|还|(?:早|午|晚)?(?:餐|饭)|澡)*$/u.test(prefix)
      && /^[呀啊哦呢啦嘛么没～~？?]*$/u.test(suffix);
  };
  return routines.find(({asks}) => questions.every(part => asksOnly(part, asks)))?.activity || '';
}

export function routineFollowupDenial(words, lastUser, now = Date.now(), activity = routineQuestionActivity(words)) {
  if (!activity) return '';
  const routine = recentDeparture(lastUser, now);
  return routine?.activity === activity ? '对方说要'+routine.activity+'，未要求追问进度' : '';
}
