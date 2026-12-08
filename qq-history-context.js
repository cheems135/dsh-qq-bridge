// Offline catch-up appends older QQ events to the same ledger as live delivery.
// Keep the stored rows intact; order and scope them when reading dialogue history.
import {isProgressDelivery} from './delivery-outbox.js';
export function dialogueHistoryRows(rows, {key, accountId='', personaId='', sharedPersona=false, floor=0, now=Date.now(), excludeIds=[]}={}) {
  if (!key || !Array.isArray(rows)) return [];
  const excluded = new Set(excludeIds.filter(id => id != null && id !== '').map(String));
  const selected = [];
  const readOtherAccounts = sharedPersona && !!personaId && /^(private|group):\d{5,20}$/.test(key);
  for (let row of rows) {
    if (row.chat !== key || (row.personaId || '') !== personaId) continue;
    const otherAccount = (row.accountId || '') !== accountId;
    if (otherAccount && (!readOtherAccounts || typeof row.accountId !== 'string' || row.dir === 'out' && row.delivery !== 'sent')) continue;
    if (!(row.time > floor)) continue;
    if (row.dir === 'out' && row.delivery === 'sent') {
      const time = outgoingDeliveryTime(row);
      if (time !== row.time) row = {...row, time};
    }
    if (!(row.time > floor && row.time <= now) || row.retracted || isProgressDelivery(row)) continue;
    if (!['in','out'].includes(row.dir) || (row.delivery && row.delivery !== 'sent')) continue;
    if (!otherAccount && (excluded.has(String(row.messageId)) || row.sourceMessageIds?.some(id => excluded.has(String(id))))) continue;
    selected.push(row);
  }
  return selected.sort((a,b) => a.time - b.time || (a.batchOrder || 0) - (b.batchOrder || 0));
}

export function outgoingDeliveryTime(row) {
  const verified = row.verification;
  for (const value of [verified?.acceptedAt, row.shareContext?.deliveredAt, (!verified?.state || verified.state === 'observed') && verified?.checkedAt, row.time]) {
    const time = Number(value);
    if (Number.isSafeInteger(time) && time > 0) return time;
  }
  return 0;
}

// The display copy can include other people's forwarded words and a shared
// card's title. Preserve that reference without assigning it to the sender.
export function dialogueHistoryText(row) {
  const display = String(row.text ?? '').trim();
  if (row.dir !== 'in' || typeof row.userText !== 'string') return display;
  const words = row.userText.trim();
  if (!display || words === display) return words;
  // Only carry a difference as a reference if the QQ renderer identified it.
  // Older records can have a stale display copy alongside the correct words.
  if (!/^(?:\[(?:转发|合并转发|分享卡片|引用消息|语音|视频|文件|表情|图片|离线附件)\]|@\d+\s*$)/m.test(display)) return words;
  const lines = new Set(words.split('\n'));
  const reference = display.split('\n').filter(line => !lines.has(line)).join('\n').trim();
  if (!reference) return words;
  return [words, '【QQ附带资料】\n' + reference].filter(Boolean).join('\n');
}
