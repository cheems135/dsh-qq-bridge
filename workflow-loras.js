// Detect LoRA loader nodes in an imported workflow and turn the chosen ones
// into explicit on/off switches. Only plain numeric strength fields can be
// switched; a linked strength is never touched, so an authored graph cannot be
// broken by a saved switch. Unswitched LoRA nodes keep their authored values.
const LORA_CLASS = /lora/i;
const LORA_NAME_FIELD = /^lora(?:_name)?(?:_\d+)?$/i;
const LORA_STRENGTH_FIELD = /^strength(?:_[a-z0-9]+)*$/i;
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_ROWS = 64;
const flat = (value, max) => String(value ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const lines = (value, max) => String(value ?? '').replace(/[\u0000-\u0009\u000b-\u001f]/g, '').slice(0, max);

function strengthFields(inputs = {}) {
  const strengths = {};
  for (const [field, value] of Object.entries(inputs)) {
    if (LORA_STRENGTH_FIELD.test(field) && typeof value === 'number' && Number.isFinite(value)) strengths[field] = value;
  }
  return strengths;
}

function nameField(inputs = {}) {
  const field = Object.keys(inputs).find(key => LORA_NAME_FIELD.test(key) && typeof inputs[key] === 'string' && inputs[key].trim());
  return field ? flat(inputs[field], 300) : '';
}

/** LoRA nodes of an API graph, optionally limited to the nodes feeding an output. */
export function detectWorkflowLoras(api = {}, included = null) {
  const rows = [];
  for (const [id, item] of Object.entries(api || {})) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const inputs = item.inputs && typeof item.inputs === 'object' && !Array.isArray(item.inputs) ? item.inputs : {};
    const classType = flat(item.class_type, 120);
    if (!LORA_CLASS.test(classType) && !nameField(inputs)) continue;
    if (included && !included.has(String(id))) continue;
    const strengths = strengthFields(inputs);
    rows.push({
      node: String(id),
      classType,
      label: flat(item._meta?.title || classType, 160),
      name: nameField(inputs),
      strengths,
      switchable: Object.keys(strengths).length > 0,
    });
  }
  return rows;
}

/**
 * A LoRA that still applies without any trigger word. Nothing in the prompt has to
 * ask for it, so the bridge cannot tell the user what it will add to the picture.
 */
export function autoLora(row = {}) {
  return !(row.switch === true && row.enabled === false) && !lines(row.triggerWords, 4000).trim();
}

/** Merge a user selection over freshly detected nodes; unknown nodes are rejected. */
export function selectWorkflowLoras(detected = [], chosen) {
  const rows = detected.map(row => ({...row, switch: false, enabled: true, triggerWords: ''}));
  if (chosen !== undefined && chosen !== null) {
    if (!Array.isArray(chosen) || chosen.length > MAX_ROWS) throw Error('LoRA 开关选择应是最多 ' + MAX_ROWS + ' 项的列表');
    const byNode = new Map(rows.map(row => [row.node, row]));
    for (const pick of chosen) {
      if (!pick || typeof pick !== 'object' || Array.isArray(pick)) throw Error('LoRA 开关选择项必须是对象');
      const row = byNode.get(String(pick.node || ''));
      if (!row) throw Error('所选 LoRA 节点不在这个工作流中：' + flat(pick.node, 100));
      if (pick.switch === true && !row.switchable) throw Error('这个 LoRA 节点没有可关闭的强度字段：' + row.node);
      row.switch = pick.switch === true;
      row.enabled = pick.enabled !== false;
      row.triggerWords = lines(pick.triggerWords, 4000);
    }
  }
  return rows.map(row => ({...row, auto: autoLora(row)}));
}

/** Detected nodes annotated with the saved switch state, for the editor. */
export function describeWorkflowLoras(api = {}, saved = []) {
  const kept = new Map(normalizeWorkflowLoras(saved).map(row => [row.node, row]));
  return detectWorkflowLoras(api).map(row => {
    const row2 = kept.get(row.node);
    const merged = row2 ? {...row, switch: row2.switch, enabled: row2.enabled, triggerWords: row2.triggerWords} : {...row, switch: false, enabled: true, triggerWords: ''};
    return {...merged, auto: autoLora(merged)};
  });
}

/** Validate persisted rows. Throws instead of silently dropping a saved switch. */
export function normalizeWorkflowLoras(rows) {
  if (rows === undefined || rows === null) return [];
  if (!Array.isArray(rows) || rows.length > MAX_ROWS) throw Error('LoRA 开关应是最多 ' + MAX_ROWS + ' 项的列表');
  const seen = new Set();
  return rows.map(row => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw Error('LoRA 开关项必须是对象');
    const node = flat(row.node, 100);
    if (!node || FORBIDDEN.has(node) || seen.has(node)) throw Error('LoRA 开关节点无效或重复');
    seen.add(node);
    const source = row.strengths && typeof row.strengths === 'object' && !Array.isArray(row.strengths) ? row.strengths : {};
    const strengths = {};
    for (const [field, value] of Object.entries(source)) {
      if (LORA_STRENGTH_FIELD.test(field) && typeof value === 'number' && Number.isFinite(value)) strengths[field] = value;
    }
    const switched = row.switch === true;
    if (switched && !Object.keys(strengths).length) throw Error('这个 LoRA 节点没有可关闭的强度字段：' + node);
    return {
      node,
      classType: flat(row.classType, 120),
      label: flat(row.label, 160),
      name: flat(row.name, 300),
      strengths,
      switch: switched,
      enabled: row.enabled !== false,
      triggerWords: lines(row.triggerWords, 4000),
    };
  });
}

/** Zero the strength of every switched-off LoRA on the submitted copy. */
export function applyWorkflowLoras(api, spec = {}) {
  for (const row of normalizeWorkflowLoras(spec.loras)) {
    if (!row.switch || row.enabled) continue;
    const node = api?.[row.node];
    if (!node || typeof node.inputs !== 'object' || !node.inputs) throw Error('保存的 LoRA 开关已失效，请重新读取：' + row.node);
    for (const field of Object.keys(row.strengths)) {
      if (Array.isArray(node.inputs[field])) throw Error('LoRA 强度已改为连线，无法关闭，请重新读取：' + row.node);
      node.inputs[field] = 0;
    }
  }
  return api;
}

/** Trigger words of the LoRA nodes that are still on, one per line. */
export function activeLoraTriggerWords(spec = {}) {
  return normalizeWorkflowLoras(spec.loras)
    .filter(row => !(row.switch && !row.enabled))
    .map(row => row.triggerWords)
    .filter(Boolean)
    .join('\n');
}
