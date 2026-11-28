import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_PATH = join(dirname(fileURLToPath(import.meta.url)), 'assets', 'recent-memes.json');
let cached = { path: '', mtimeMs: 0, entries: [] };

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\s，。！？、,.!?：:；;''""“”‘’（）()【】\[\]<>《》…·—-]/g, '');
}

export function loadMemeLexicon(path = DEFAULT_PATH) {
  try {
    if (!existsSync(path)) return [];
    const mtimeMs = statSync(path).mtimeMs;
    if (cached.path === path && cached.mtimeMs === mtimeMs) return cached.entries;
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    cached = { path, mtimeMs, entries: Array.isArray(parsed?.entries) ? parsed.entries : [] };
    return cached.entries;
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

export function memeLexiconCatalog() {
  return loadMemeLexicon().map(entry => ({
    id: entry.id,
    title: entry.title,
    aliases: entry.aliases || [],
    meaning: entry.meaning,
  }));
}
