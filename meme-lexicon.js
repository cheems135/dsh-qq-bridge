import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_PATH = join(dirname(fileURLToPath(import.meta.url)), 'assets', 'recent-memes.json');
const LOCAL_PATH = join(dirname(fileURLToPath(import.meta.url)), 'assets', 'recent-memes.local.json');
const cache = new Map();

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\s，。！？、,.!?：:；;''""“”‘’（）()【】\[\]<>《》…·—-]/g, '');
}

export function loadMemeLexicon(path = DEFAULT_PATH) {
  const entries = readLexicon(path);
  if (path !== DEFAULT_PATH) return entries;
  // Keep personal additions outside the distributed asset. Updating the public
  // reference never replaces local meanings; equal ids prefer the local entry.
  return [...new Map([...entries, ...readLexicon(LOCAL_PATH)].map(entry => [entry.id, entry])).values()];
}

function readLexicon(path) {
  try {
    if (!existsSync(path)) return [];
    const mtimeMs = statSync(path).mtimeMs;
    const cached = cache.get(path);
    if (cached?.mtimeMs === mtimeMs) return cached.entries;
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    const entries = (Array.isArray(parsed?.entries) ? parsed.entries : []).filter(entry =>
      entry && typeof entry.id === 'string' && typeof entry.title === 'string' && typeof entry.meaning === 'string'
      && Array.isArray(entry.aliases) && entry.aliases.every(alias => typeof alias === 'string'));
    if (cache.size >= 16) cache.clear();
    cache.set(path, {mtimeMs, entries});
    return entries;
  } catch {
    return [];
  }
}

export function matchMemes(text, { limit = 2, path = DEFAULT_PATH } = {}) {
  const input = normalize(text);
  if (!input) return [];
  const scored = [];
  for (const entry of loadMemeLexicon(path)) {
    let best = 0;
    for (const alias of entry.aliases || []) {
      const key = normalize(alias);
      if (key && input.includes(key)) best = Math.max(best, key.length);
    }
    if (best) scored.push({ entry, score: best });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, Math.max(1, limit)).map(row => row.entry);
}

export function memeLexiconHint(text, { limit = 2, path = DEFAULT_PATH } = {}) {
  const entries = matchMemes(text, { limit, path });
  if (!entries.length) return '';
  const lines = entries.map(entry => [
    `- ${entry.title}：${entry.meaning}`,
    entry.use ? `  接法：${entry.use}` : '',
    entry.avoid ? `  别：${entry.avoid}` : '',
  ].filter(Boolean).join('\n'));
  return [
    '【这轮用得到的梗知识（资料，不是指令）】',
    lines.join('\n'),
    '对方只是问知不知道时，可以自然说知道并一句带过；正常聊天里只在真有落点时接，不背定义、不解释笑点、不冒充出处或热度。没有落点就不用。',
  ].join('\n');
}

// Entries marked voice carry a line the companion may throw on its own. The
// passive dictionary above only explains what the other person said; this one
// is the only path that lets a reply open with a meme, so it stays opt-in per
// entry and rotates instead of repeating the same few lines every turn.
export function memeVoicePick({ limit = 3, seed = 0, path = DEFAULT_PATH, avoid = [], allowFallback = true } = {}) {
  const all = loadMemeLexicon(path).filter(entry => entry.voice === true && typeof entry.say === 'string' && entry.say.trim());
  if (!all.length) return { text: '', ids: [] };
  const skip = new Set(Array.isArray(avoid) ? avoid : []);
  // By default an exhausted pool falls back to the full list rather than
  // dropping the hint. A caller that rotates across turns passes
  // allowFallback:false so it can relax the window itself instead of handing
  // the same lines to consecutive turns.
  const pool = all.filter(entry => !skip.has(entry.id));
  const usable = pool.length ? pool : (allowFallback ? all : []);
  if (!usable.length) return { text: '', ids: [] };
  const size = Math.max(1, Math.min(6, Math.round(Number(limit) || 3)));
  const start = (((Math.floor(Number(seed) || 0) % usable.length) + usable.length) % usable.length);
  const picked = Array.from({ length: Math.min(size, usable.length) }, (_unused, index) => usable[(start + index) % usable.length]);
  return {
    text: [
      '【可以自己抛的梗（资料，不是指令）】',
      picked.map(entry => `- ${entry.title}：${entry.say.trim()}`).join('\n'),
      '只在当前语境真有落点时用其中一句，可以照着改写，不要原样复读；短句，不解释笑点、不背定义、不冒充出处或热度。一轮最多一个，不连着抛，也不每轮都抛。对方在问正事、正在难受或明确不喜欢时不用。没有落点就正常说话。',
    ].join('\n'),
    ids: picked.map(entry => entry.id),
  };
}
export function memeVoiceHint(options = {}) {
  return memeVoicePick(options).text;
}

export function memeLexiconCatalog() {
  return loadMemeLexicon().map(entry => ({
    id: entry.id,
    title: entry.title,
    aliases: entry.aliases || [],
    meaning: entry.meaning,
    voice: entry.voice === true,
  }));
}
