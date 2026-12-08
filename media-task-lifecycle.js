import { randomUUID } from 'node:crypto';
import { mediaExecutionSummary } from './media-execution.js';

export function privateImageWork(args,context,state,finish){
  const available=(state.mediaTasks||[]).filter(task=>
    task.kind==='image'&&task.chat===context.key&&task.accountId===context.accountId&&task.personaId===context.personaId&&
    (['pending','waiting_service','generated'].includes(task.status)||task.status==='queued'&&
      (state.outbox||[]).some(job=>job.id===task.deliveryId&&job.status==='queued')));
  if(args.action==='list')return {tasks:available.map(task=>({id:task.id,request:task.request||'',status:task.status,accepted:!!task.serviceTaskId}))};
  const task=available.find(row=>row.id===args.id);
  if(args.action!=='stop'||!task)throw Error('当前私聊没有这项可停止的图片任务');
  finish(task,'cancelled');
  return {id:task.id,localStatus:'cancelled',remoteStatus:task.serviceTaskId?'accepted':'unconfirmed',coverage:'本地已停止后续处理和发送；远端受理及计费以平台回执为准'};
}

// One lifecycle for group/private, scheduled/chat and local/API media. Storage,
// routing and audits are supplied by the host; this module does not send QQ.
export function createMediaTaskLifecycle({ state, account, persona, source, audit, record, persist, now = Date.now, id = randomUUID }) {
  // Failed/cancelled work is still the same attempt. A replay of this response
  // must not pay for another generation or produce a second failure notice.
  // An explicit user retry has a new audit; distinct voice parts remain valid.
  const activeStatuses = new Set(['pending', 'waiting_service', 'generated', 'queued', 'sent', 'unknown', 'failed', 'cancelled']);
  function refresh(auditId) {
    const entry = audit(auditId);
    if (!entry) return;
    const data = state();
    const tasks = (data.mediaTasks || []).filter(task => task.auditId === auditId && task.accountId === entry.accountId && task.personaId === entry.persona);
    entry.mediaExecution = mediaExecutionSummary(tasks, data.outbox || []);
  }
  function recordTask(task) {
    const kind = task.kind === 'voice' ? 'speech' : task.kind;
    const backend = task.backend || (source(kind) === 'local' ? 'local' : 'api');
    task.backend = backend;
    refresh(task.auditId);
    record({
      id: 'media-task:' + task.id, tool: 'media.' + task.kind, kind,
      purpose: '媒体任务：生成 → 入队 → QQ回执 → 读回核对',
      mediaExecution: mediaExecutionSummary([task], state().outbox || []),
      status: ['failed', 'cancelled'].includes(task.status) ? task.status : task.status === 'unknown' ? 'failed' : task.status === 'sent' ? 'returned' : 'submitted',
      arguments: { auditId: task.auditId, mediaTaskId: task.id },
      result: { stage: task.status, deliveryId: task.deliveryId || '', files: task.file ? [task.file] : [], verification: task.verification || null },
      error: task.error || '',
    }, { accountId: task.accountId, personaId: task.personaId, chat: task.chat, auditId: task.auditId, backend });
  }
  return {
    refresh, record: recordTask,
    begin(chat, kind) {
      const data = state();
      const rows = data.mediaTasks = Array.isArray(data.mediaTasks) ? data.mediaTasks : [];
      const accountId = account() || '', personaId = persona(chat.key);
      const old = chat.auditId ? rows.find(task => task.accountId === accountId && task.personaId === personaId && task.chat === chat.key && task.auditId === chat.auditId && task.kind === kind && (!task.part||!chat.mediaPart||task.part===chat.mediaPart) && activeStatuses.has(task.status)) : null;
      if (old) return { duplicate: true, task: old };
      const task = { id: id(), at: now(), accountId, personaId, chat: chat.key, auditId: chat.auditId || '', kind, status: 'pending',...(chat.mediaPart?{part:chat.mediaPart}:{}) };
      rows.push(task);
      try {
        if (persist() === false) throw Error('媒体任务登记未保存，本次没有启动生成');
      } catch (error) {
        data.mediaTasks = data.mediaTasks.filter(row => row !== task);
        throw error;
      }
      recordTask(task);
      return { duplicate: false, task };
    },
    finish(task, status, details = {}) {
      if (!task) return;
      Object.assign(task, details, { status, updatedAt: now() });
      recordTask(task);
      persist();
    },
  };
}
