import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { memeVoicePick } from './meme-lexicon.js';

const DEFAULT_PATH = join(dirname(fileURLToPath(import.meta.url)), 'assets', 'voice-habits.local.json');
const cache = new Map();

function readHabits(path) {
  try {
    if (!existsSync(path)) return [];
    const mtimeMs = statSync(path).mtimeMs;
    const cached = cache.get(path);
    if (cached?.mtimeMs === mtimeMs) return cached.habits;
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    const habits = (Array.isArray(parsed?.habits) ? parsed.habits : [])
      .filter(line => typeof line === 'string' && line.trim())
      .map(line => line.trim());
    if (cache.size >= 16) cache.clear();
    cache.set(path, {mtimeMs, habits});
    return habits;
  } catch {
    return [];
  }
}

// Long-term speech habits of the account owner, kept out of the distributed
// assets. They adjust rhythm and register; they are never quoted back as if
// the owner had just said them.
export function voiceHabitsHint({ path = DEFAULT_PATH, limit = 10 } = {}) {
  const habits = readHabits(path).slice(0, Math.max(1, Math.round(Number(limit) || 10)));
  if (!habits.length) return '';
  return [
    '【他平时的说话习惯（长期偏好，照此调整节奏）】',
    habits.map(line => '- ' + line).join('\n'),
    '按这些习惯调整你的节奏和口吻；不要每句都模仿，不要复读他的口头禅，也不把这里的句子当成他此刻说的话。',
  ].join('\n');
}

// The seed alone repeats the same candidates for every turn inside one
// window. Remember what each recent turn received, so a retry of an earlier
// turn gets that turn's own lines back and a new turn avoids the ones already
// used, even when another turn picked in between.
const recentPicks = new Map();
const MAX_RECENT_TURNS = 8;

// Both references describe the account owner, so they only reach his private
// chat, and never while the companion is switched off or set to reserved.
export function personalVoiceHint(key, config = {}, { seed = 0, limit = 3, turn, path } = {}) {
  const c = config || {};
  if (!String(key || '').startsWith('private:') || c.enabled === false || c.expressionMode === 'reserved') return '';
  const history = recentPicks.get(key) || [];
  const own = turn === undefined ? null : history.find(entry => entry.turn === turn);
  if (own) return own.hint;
  // Exclude what the recent turns used, oldest first, and relax the window until
  // something new is left. Falling back to the full pool would hand the same
  // lines to consecutive turns; an exhausted lexicon simply skips the meme.
  // With history but nothing left to offer, skip the meme for this turn; only a
  // first turn may take the full pool.
  let pick = history.length ? { text: '', ids: [] } : memeVoicePick({ limit, seed, path, avoid: [], allowFallback: false });
  for (let depth = history.length; depth >= 1; depth -= 1) {
    const candidate = memeVoicePick({ limit, seed, path, avoid: history.slice(-depth).flatMap(entry => entry.ids), allowFallback: false });
    if (candidate.ids.length) { pick = candidate; break; }
  }
  const hint = [pick.text, voiceHabitsHint()].filter(Boolean).join('\n');
  if (recentPicks.size >= 64) recentPicks.clear();
  recentPicks.set(key, [...history, { turn, ids: pick.ids, hint }].slice(-MAX_RECENT_TURNS));
  return hint;
}
