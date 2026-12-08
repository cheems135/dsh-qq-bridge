import {GUILD_ACTIONS} from './qq-guild.js';
import {QQ_SIGNATURE_GUIDANCE} from './profile-expression.js';

const freezeEntry = entry => Object.freeze({
  ...entry,
  required: Object.freeze([...entry.required]),
});

export const QQ_NATIVE_CATALOG = Object.freeze([
  ...GUILD_ACTIONS,
  {action: 'get_login_info', title: '获取登录账号信息', scope: 'self', write: false, required: []},
  {action: 'get_status', title: '获取运行状态', scope: 'self', write: false, required: []},
  {action: 'get_version_info', title: '获取版本信息', scope: 'self', write: false, required: []},
  {action: 'set_self_longnick', title: '修改自己的个性签名', scope: 'self', write: true, required: ['longNick']},
  {action: 'set_qq_profile', title: '修改自己的昵称和资料', scope: 'self', write: true, required: []},
  {action: 'set_qq_avatar', title: '用已准备的真实图片修改自己的头像', scope: 'self', write: true, required: ['file']},
  {action: 'set_online_status', title: '修改自己的在线状态', scope: 'self', write: true, required: ['status', 'ext_status', 'battery_status']},
  {action: 'set_diy_online_status', title: '修改自己的自定义状态', scope: 'self', write: true, required: ['face_id', 'face_type', 'wording']},
  {action: 'get_friend_list', title: '获取好友列表', scope: 'self', write: false, required: []},
  {action: 'get_group_list', title: '获取群列表', scope: 'self', write: false, required: []},
  {action: 'get_stranger_info', title: '获取陌生人信息', scope: 'private', write: false, required: ['user_id']},
  {action: 'send_like', title: '给好友点赞', scope: 'private', write: true, required: ['user_id']},
  {action: 'friend_poke', title: '私聊戳一戳', scope: 'private', write: true, required: ['user_id']},
  {action: 'get_group_info', title: '获取群信息', scope: 'group', write: false, required: ['group_id']},
  {action: 'get_group_member_list', title: '获取群成员列表', scope: 'group', write: false, required: ['group_id']},
  {action: 'get_group_member_info', title: '获取群成员信息', scope: 'group', write: false, required: ['group_id', 'user_id']},
  {action: 'get_group_honor_info', title: '获取群荣誉信息', scope: 'group', write: false, required: ['group_id']},
  {action: 'get_essence_msg_list', title: '获取群精华消息列表', scope: 'group', write: false, required: ['group_id']},
  {action: '_get_group_notice', title: '获取群公告', scope: 'group', write: false, required: ['group_id']},
  {action: 'get_group_file_system_info', title: '获取群文件系统信息', scope: 'group', write: false, required: ['group_id']},
  {action: 'get_group_root_files', title: '获取群根目录文件', scope: 'group', write: false, required: ['group_id']},
  {action: 'get_group_files_by_folder', title: '获取群文件夹文件', scope: 'group', write: false, required: ['group_id', 'folder_id']},
  {action: 'upload_private_file', title: '上传私聊作品文件', scope: 'private', write: true, required: ['user_id','file','name']},
  {action: 'upload_group_file', title: '上传群作品文件', scope: 'group', write: true, required: ['group_id','file','name']},
  {action: 'get_group_file_url', title: '获取群文件地址', scope: 'group', write: false, required: ['group_id', 'file_id']},
  {action: 'group_poke', title: '群聊戳一戳', scope: 'group', write: true, required: ['group_id', 'user_id']},
  {action: 'set_group_card', title: '设置群名片', scope: 'group', write: true, required: ['group_id', 'user_id', 'card']},
  {action: 'set_group_name', title: '设置群名称', scope: 'group', write: true, required: ['group_id', 'group_name']},
  {action: 'set_group_ban', title: '禁言群成员', scope: 'group', write: true, required: ['group_id', 'user_id', 'duration']},
  {action: 'set_group_whole_ban', title: '设置全员禁言', scope: 'group', write: true, required: ['group_id', 'enable']},
  {action: 'set_group_special_title', title: '设置群专属头衔', scope: 'group', write: true, required: ['group_id', 'user_id', 'special_title']},
  {action: '_send_group_notice', title: '发送群公告', scope: 'group', write: true, required: ['group_id', 'content']},
  // —— SnowCat / NapCat 扩展能力 ——
  // 只收录参数为标量的 action：本目录的参数校验只接受 string/number/boolean。
  // 需要传数组的（send_forward_msg、translate_en2zh 等）不在此列，避免半吊子支持。
  {action: 'delete_msg', title: '撤回一条消息', scope: 'self', write: true, required: ['message_id']},
  {action: 'get_msg', title: '读取单条消息', scope: 'self', write: false, required: ['message_id']},
  {action: 'set_msg_emoji_like', title: '给消息加表情回应', scope: 'self', write: true, required: ['message_id', 'emoji_id']},
  {action: 'fetch_ptt_text', title: '把语音消息转成文字', scope: 'self', write: false, required: ['message_id']},
  {action: 'set_essence_msg', title: '设为群精华消息', scope: 'self', write: true, required: ['message_id']},
  {action: 'delete_essence_msg', title: '移除群精华消息', scope: 'self', write: true, required: ['message_id']},
  {action: 'get_friends_with_category', title: '获取好友分组', scope: 'self', write: false, required: []},
  {action: 'get_recent_contact', title: '获取最近联系人', scope: 'self', write: false, required: []},
  {action: 'get_profile_like', title: '获取自己的点赞列表', scope: 'self', write: false, required: []},
  {action: 'get_online_clients', title: '获取当前在线客户端', scope: 'self', write: false, required: []},
  {action: 'get_group_system_msg', title: '获取群系统消息', scope: 'self', write: false, required: []},
  {action: 'fetch_custom_face', title: '获取自己的表情包列表', scope: 'self', write: false, required: []},
  {action: 'add_custom_face', title: '把已准备的真实图片加入表情包', scope: 'self', write: true, required: ['file']},
  {action: 'set_group_sign', title: '群签到', scope: 'group', write: true, required: ['group_id']},
  {action: 'get_group_signed_list', title: '获取群签到列表', scope: 'group', write: false, required: ['group_id']},
  {action: 'get_group_album_list', title: '获取群相册列表', scope: 'group', write: false, required: ['group_id']},
  {action: 'get_group_album_media_list', title: '获取群相册内容', scope: 'group', write: false, required: ['group_id', 'album_id']},
  {action: 'get_group_at_all_remain', title: '查询剩余@全体次数', scope: 'group', write: false, required: ['group_id']},
  {action: 'get_group_shut_list', title: '获取群禁言列表', scope: 'group', write: false, required: ['group_id']},
  {action: 'set_group_remark', title: '设置群备注', scope: 'group', write: true, required: ['group_id', 'remark']},
  {action: 'set_friend_remark', title: '设置好友备注', scope: 'private', write: true, required: ['user_id', 'remark']},
  {action: 'set_group_admin', title: '设置或取消群管理员', scope: 'group', write: true, required: ['group_id', 'user_id', 'enable']},
  {action: 'set_group_kick', title: '移出群成员', scope: 'group', write: true, required: ['group_id', 'user_id']},
  {action: 'set_group_leave', title: '退出群聊', scope: 'group', write: true, required: ['group_id']},
  // 合并转发：node 数组由 validateForwardNodes 逐项校验，只放行文本/表情/远程图片
  {action: 'send_group_forward_msg', title: '向群发送合并转发', scope: 'group', write: true, required: ['group_id', 'messages']},
  {action: 'send_private_forward_msg', title: '向好友发送合并转发', scope: 'private', write: true, required: ['user_id', 'messages']},
  {action: 'forward_friend_single_msg', title: '把单条消息转发给好友', scope: 'private', write: true, required: ['message_id', 'user_id']},
  {action: 'forward_group_single_msg', title: '把单条消息转发到群', scope: 'group', write: true, required: ['message_id', 'group_id']},
  {action: 'get_forward_msg', title: '读取合并转发内容', scope: 'self', write: false, required: ['message_id']},
].map(freezeEntry));

const HONOR_TYPES = new Set(['all', 'talkative', 'performer', 'legend', 'strong_newbie', 'emotion']);
const OWNER_ONLY = new Set(['get_friend_list', 'get_group_list']);
const WRITE_ACTIONS = new Set(QQ_NATIVE_CATALOG.filter(entry => entry.write).map(entry => entry.action));
const CATALOG_BY_ACTION = new Map(QQ_NATIVE_CATALOG.map(entry => [entry.action, entry]));
const SENSITIVE_KEY = /password|passwd|pwd|passphrase|cookie|token|secret|credential|authorization|api[_-]?key|session[_-]?key|access[_-]?key|refresh[_-]?key|csrf|(?:^|[_-])s?key(?:$|[_-])|(?:^|[_-])qrsig(?:$|[_-])|(?:^|[_-])bkn(?:$|[_-])/i;
const SENSITIVE_TEXT = /(?:^|[;\s])(?:cookie|set-cookie|authorization|password|passwd|pwd|passphrase|token|secret|api[_-]?key|csrf|p_skey|skey|qrsig|bkn)\s*[:=]\s*\S+|bearer\s+[a-z0-9._~+/=-]{8,}/i;

const schema = (required, keys) => ({required, keys});
const SCHEMAS = new Map([
  ['get_login_info', schema([], {})],
  ['get_status', schema([], {})],
  ['get_version_info', schema([], {})],
  ['set_self_longnick', schema(['longNick'], {longNick:'signature'})],
  ['set_qq_profile', schema([], {nickname:'profile_text',company:'profile_text',email:'profile_text',college:'profile_text',personal_note:'signature'})],
  ['set_qq_avatar', schema(['file'], {file:'upload_file'})],
  ['set_online_status', schema(['status','ext_status','battery_status'], {status:'unsigned_integer',ext_status:'unsigned_integer',battery_status:'unsigned_integer'})],
  ['set_diy_online_status', schema(['face_id','face_type','wording'], {face_id:'unsigned_integer',face_type:'unsigned_integer',wording:'profile_text'})],
  ['get_friend_list', schema([], {no_cache: 'boolean'})],
  ['get_group_list', schema([], {no_cache: 'boolean'})],
  ['get_stranger_info', schema(['user_id'], {user_id: 'user_id', no_cache: 'boolean'})],
  ['send_like', schema(['user_id'], {user_id: 'user_id', times: 'like_times'})],
  ['friend_poke', schema(['user_id'], {user_id: 'user_id'})],
  ['get_group_info', schema(['group_id'], {group_id: 'group_id', no_cache: 'boolean'})],
  ['get_group_member_list', schema(['group_id'], {group_id: 'group_id'})],
  ['get_group_member_info', schema(['group_id', 'user_id'], {group_id: 'group_id', user_id: 'user_id', no_cache: 'boolean'})],
  ['get_group_honor_info', schema(['group_id'], {group_id: 'group_id', type: 'honor_type'})],
  ['get_essence_msg_list', schema(['group_id'], {group_id: 'group_id'})],
  ['_get_group_notice', schema(['group_id'], {group_id: 'group_id'})],
  ['get_group_file_system_info', schema(['group_id'], {group_id: 'group_id'})],
  ['get_group_root_files', schema(['group_id'], {group_id: 'group_id'})],
  ['get_group_files_by_folder', schema(['group_id', 'folder_id'], {group_id: 'group_id', folder_id: 'file_id'})],
  ['upload_private_file', schema(['user_id','file','name'], {user_id:'user_id',file:'upload_file',name:'upload_name'})],
  ['upload_group_file', schema(['group_id','file','name'], {group_id:'group_id',file:'upload_file',name:'upload_name'})],
  ['get_group_file_url', schema(['group_id', 'file_id'], {group_id: 'group_id', file_id: 'file_id', busid: 'unsigned_integer'})],
  ['group_poke', schema(['group_id', 'user_id'], {group_id: 'group_id', user_id: 'user_id'})],
  ['set_group_card', schema(['group_id', 'user_id', 'card'], {group_id: 'group_id', user_id: 'user_id', card: 'card'})],
  ['set_group_name', schema(['group_id', 'group_name'], {group_id: 'group_id', group_name: 'group_name'})],
  ['set_group_ban', schema(['group_id', 'user_id', 'duration'], {group_id: 'group_id', user_id: 'user_id', duration: 'duration'})],
  ['set_group_whole_ban', schema(['group_id', 'enable'], {group_id: 'group_id', enable: 'boolean'})],
  ['set_group_special_title', schema(['group_id', 'user_id', 'special_title'], {group_id: 'group_id', user_id: 'user_id', special_title: 'special_title', duration: 'duration'})],
  ['_send_group_notice', schema(['group_id', 'content'], {group_id: 'group_id', content: 'notice'})],
  ['delete_msg', schema(['message_id'], {message_id: 'message_id'})],
  ['get_msg', schema(['message_id'], {message_id: 'message_id'})],
  ['set_msg_emoji_like', schema(['message_id', 'emoji_id'], {message_id: 'message_id', emoji_id: 'emoji_id', set: 'boolean'})],
  ['fetch_ptt_text', schema(['message_id'], {message_id: 'message_id'})],
  ['set_essence_msg', schema(['message_id'], {message_id: 'message_id'})],
  ['delete_essence_msg', schema(['message_id'], {message_id: 'message_id'})],
  ['get_friends_with_category', schema([], {})],
  ['get_recent_contact', schema([], {count: 'count'})],
  ['get_profile_like', schema([], {})],
  ['get_online_clients', schema([], {})],
  ['get_group_system_msg', schema([], {})],
  ['fetch_custom_face', schema([], {count: 'count'})],
  ['add_custom_face', schema(['file'], {file: 'upload_file'})],
  ['set_group_sign', schema(['group_id'], {group_id: 'group_id'})],
  ['get_group_signed_list', schema(['group_id'], {group_id: 'group_id'})],
  ['get_group_album_list', schema(['group_id'], {group_id: 'group_id'})],
  ['get_group_album_media_list', schema(['group_id', 'album_id'], {group_id: 'group_id', album_id: 'album_id'})],
  ['get_group_at_all_remain', schema(['group_id'], {group_id: 'group_id'})],
  ['get_group_shut_list', schema(['group_id'], {group_id: 'group_id'})],
  ['set_group_remark', schema(['group_id', 'remark'], {group_id: 'group_id', remark: 'remark'})],
  ['set_friend_remark', schema(['user_id', 'remark'], {user_id: 'user_id', remark: 'remark'})],
  ['set_group_admin', schema(['group_id', 'user_id', 'enable'], {group_id: 'group_id', user_id: 'user_id', enable: 'boolean'})],
  ['set_group_kick', schema(['group_id', 'user_id'], {group_id: 'group_id', user_id: 'user_id', reject_add_request: 'boolean'})],
  ['set_group_leave', schema(['group_id'], {group_id: 'group_id'})],
  ['send_group_forward_msg', schema(['group_id', 'messages'], {group_id: 'group_id', messages: 'node_list'})],
  ['send_private_forward_msg', schema(['user_id', 'messages'], {user_id: 'user_id', messages: 'node_list'})],
  ['forward_friend_single_msg', schema(['message_id', 'user_id'], {message_id: 'message_id', user_id: 'user_id'})],
  ['forward_group_single_msg', schema(['message_id', 'group_id'], {message_id: 'message_id', group_id: 'group_id'})],
  ['get_forward_msg', schema(['message_id'], {message_id: 'message_id'})],
]);

function activeContext(context) {
  if (!context || typeof context !== 'object' || Array.isArray(context)) {
    return null;
  }
  const accountId = contextId(context.accountId) || (context.accountId===''&&numericId(context.receiverId)?'onebot:'+numericId(context.receiverId):'');
  const personaId = contextId(context.personaId);
  const key = typeof context.key === 'string' ? context.key.trim() : '';
  if (!accountId || !personaId || !key) return null;
  return {accountId, personaId, key};
}

function contextId(value) {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (Number.isSafeInteger(value) && value > 0) return String(value);
  return '';
}

function contextScope(context) {
  const value = context?.scope ?? context?.kind ?? context?.type ?? context?.chatType ?? context?.chat?.type;
  const normalized = String(value ?? '').toLowerCase();
  if (['group', 'group_message', 'groupmessage'].includes(normalized)) return 'group';
  if (['private', 'friend', 'c2c', 'direct', 'private_message', 'privatemessage'].includes(normalized)) {
    return 'private';
  }
  return '';
}

function numericId(value) {
  if (Number.isSafeInteger(value) && value > 0) return String(value);
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return '';
  return value;
}

function currentGroupId(context) {
  return numericId(
    context?.groupId
      ?? context?.group_id
      ?? context?.chat?.groupId
      ?? context?.chat?.group_id
      ?? (contextScope(context) === 'group' ? context?.chatId : undefined),
  );
}

function currentPrivateUserId(context) {
  if (contextScope(context) !== 'private') return '';
  return numericId(
    context?.userId
      ?? context?.user_id
      ?? context?.peerId
      ?? context?.peer_id
      ?? context?.targetId
      ?? context?.target_id
      ?? context?.chat?.userId
      ?? context?.chat?.user_id
      ?? context?.chatId,
  );
}

function idSet(value) {
  const values = value instanceof Set ? value : Array.isArray(value) ? value : [];
  return new Set([...values].map(numericId).filter(Boolean));
}

async function callbackValue(callback, context, fallback) {
  if (typeof callback !== 'function') return fallback;
  try {
    return await callback(context);
  } catch {
    return fallback;
  }
}

function plainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function primitive(value) {
  return (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
    && (typeof value !== 'number' || Number.isFinite(value));
}

function boundedText(value, max) {
  return primitive(value)
    && (typeof value === 'string' || typeof value === 'number')
    && String(value).length <= max;
}

const FORWARD_SEGMENTS = new Set(['text', 'face', 'image']);

/**
 * 合并转发的 node 数组。只放行能核实内容的三类片段：
 * 文本、内置表情、远程图片。本地路径一律拒绝，避免把机器上的文件转发出去。
 */
function validateForwardNodes(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 100) return null;
  const nodes = [];
  for (const item of value) {
    if (!plainObject(item) || item.type !== 'node' || !plainObject(item.data)) return null;
    const data = item.data;
    const uin = numericId(data.uin);
    if (!uin) return null;
    const name = boundedText(data.name, 64) ? String(data.name) : '';
    if (!Array.isArray(data.content) || data.content.length < 1 || data.content.length > 50) return null;
    const content = [];
    for (const segment of data.content) {
      if (!plainObject(segment) || !plainObject(segment.data)) return null;
      const type = String(segment.type ?? '');
      if (!FORWARD_SEGMENTS.has(type)) return null;
      if (type === 'text') {
        const text = boundedText(segment.data.text, 2000) ? String(segment.data.text) : '';
        if (!text) return null;
        content.push({type: 'text', data: {text}});
      } else if (type === 'face') {
        const id = numericId(segment.data.id);
        if (!id) return null;
        content.push({type: 'face', data: {id}});
      } else {
        const file = typeof segment.data.file === 'string' && /^https?:\/\/\S{1,1500}$/i.test(segment.data.file)
          ? segment.data.file
          : '';
        if (!file) return null;
        content.push({type: 'image', data: {file}});
      }
    }
    nodes.push({type: 'node', data: {uin, name, content}});
  }
  return nodes;
}

function validateValue(kind, value) {
  switch (kind) {
    case 'group_id':
    case 'user_id':
      return numericId(value);
    case 'upload_file':return typeof value==='string'&&value.length>0&&value.length<2000&&!/^(?:https?:|base64:)/i.test(value)&&!/[\x00-\x1f]/.test(value)?value:null;
    case 'upload_name':return typeof value==='string'&&value.length>0&&value.length<=255&&!/[\\/\x00-\x1f]/.test(value)?value:null;
    case 'file_id':
      if (!boundedText(value, 512)) return null;
      return String(value);
    case 'unsigned_integer':
      if (
        (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
        || (typeof value === 'string' && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)))
      ) {
        return Number(value);
      }
      return null;
    case 'like_times':
      if (
        (typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= 10)
        || (typeof value === 'string' && /^[1-9]\d*$/.test(value) && Number(value) <= 10)
      ) {
        return Number(value);
      }
      return null;
    case 'duration':
      if (
        (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
        || (typeof value === 'string' && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)))
      ) {
        return Number(value);
      }
      return null;
    case 'boolean':
      return typeof value === 'boolean' ? value : null;
    case 'honor_type': {
      const text = typeof value === 'string' ? value.toLowerCase() : '';
      return HONOR_TYPES.has(text) ? text : null;
    }
    case 'card':
      return boundedText(value, 128) ? String(value) : null;
    case 'profile_text':
      return typeof value==='string'&&value.length<=255&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)?value:null;
    case 'signature':
      return typeof value==='string'&&value.length<=512&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)?value:null;
    case 'group_name':
      return boundedText(value, 128) && String(value).trim() ? String(value) : null;
    case 'special_title':
      return boundedText(value, 128) ? String(value) : null;
    case 'notice':
      return boundedText(value, 10000) && String(value).trim() ? String(value) : null;
    case 'message_id':
      // QQ 的 message_id 可能是超出 2^53 的整数，字符串形式要原样透传
      if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return value;
      if (typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value)) return value;
      return null;
    case 'emoji_id':
      if (typeof value === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(value)) return value;
      if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return String(value);
      return null;
    case 'remark':
      return boundedText(value, 128) ? String(value) : null;
    case 'album_id':
      return boundedText(value, 64) && String(value).trim() ? String(value) : null;
    case 'count':
      if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= 100) return value;
      if (typeof value === 'string' && /^[1-9]\d{0,2}$/.test(value) && Number(value) <= 100) return Number(value);
      return null;
    case 'node_list':
      return validateForwardNodes(value);
    default:
      return null;
  }
}

function validateParams(def, params) {
  if (!plainObject(params)) return null;
  const schemaDefinition = SCHEMAS.get(def.action);
  if (!schemaDefinition) return null;
  if(def.action==='set_qq_profile'&&Object.keys(params).length===0)return null;

  const normalized = {};
  for (const key of Object.keys(params)) {
    if (!Object.hasOwn(schemaDefinition.keys, key)) return null;
    const value = params[key];
    // 不再一律要求标量：node_list 这类复合参数由各自的 kind 严格校验，
    // 其余 kind 仍然是原样的大小写与类型检查。
    if (value === undefined || value === null) return null;
    const checked = validateValue(schemaDefinition.keys[key], value);
    if (checked === null) return null;
    normalized[key] = checked;
  }

  for (const key of schemaDefinition.required) {
    if (params[key] === undefined || !Object.hasOwn(params, key)) return null;
  }
  return normalized;
}

// The local agent calls this before dispatch; repeated reads must still reach QQ.
export function nativeWriteIdentity(args) {
  const def = CATALOG_BY_ACTION.get(args?.name);
  if (args?.action !== 'call' || !def?.write) return null;
  const params = args.params ?? {};
  return {action:def.action, params:validateParams(def, params) ?? params};
}

function listId(item, keys) {
  if (typeof item === 'number' || typeof item === 'string') return numericId(item);
  if (!item || typeof item !== 'object' || Array.isArray(item)) return '';
  for (const key of keys) {
    const id = numericId(item[key]);
    if (id) return id;
  }
  return '';
}

function filterList(action, value, allowed) {
  if (!Array.isArray(value)) return [];
  const keys = action === 'get_friend_list'
    ? ['user_id', 'uin', 'id']
    : ['group_id', 'group', 'id'];
  return value.filter(item => {
    const id = listId(item, keys);
    return Boolean(id && allowed.has(id));
  });
}

function sanitize(value, depth = 0) {
  if (depth > 20) return null;
  if (typeof value === 'string') return SENSITIVE_TEXT.test(value) ? '[redacted]' : value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean' || value === null) return value;
  if (Array.isArray(value)) return value.map(item => sanitize(item, depth + 1));
  if (!value || typeof value !== 'object') return null;

  const output = {};
  for (const [key, item] of Object.entries(value)) {
    if (SENSITIVE_KEY.test(key)) output[key] = '[redacted]';
    else output[key] = sanitize(item, depth + 1);
  }
  return output;
}

function resultData(response) {
  if (response && typeof response === 'object' && !Array.isArray(response) && Object.hasOwn(response, 'data')) {
    return response.data;
  }
  return response;
}

function failureCode(response) {
  const values = [
    response?.retcode,
    response?.code,
    response?.error?.retcode,
    response?.error?.code,
  ];
  const value = values.find(item => item !== undefined && item !== null);
  return value === undefined ? '' : String(value);
}

function explicitlyUnsupported(response) {
  const code = failureCode(response);
  if (code === '1404') return true;
  const status = String(response?.status ?? response?.error?.status ?? '').toLowerCase();
  const message = String(response?.message ?? response?.error?.message ?? response?.wording ?? '');
  return ['unsupported', 'not_supported', 'unknown_action'].includes(status)
    || /(?:unsupported|not[_ ]supported|unknown[_ ]action|action[_ ]not[_ ]found)/i.test(message);
}

function requestFailed(response) {
  if (response === undefined) return true;
  if (response === null || typeof response !== 'object' || Array.isArray(response)) return false;
  if (response.ok === false || response.unsupported === true) return true;
  const status = String(response.status ?? '').toLowerCase();
  if (['failed', 'error', 'unsupported', 'not_supported'].includes(status)) return true;
  const code = failureCode(response);
  return Boolean(code && code !== '0');
}

function safeFailure(action, kind) {
  const messages = {
    context: '需要有效的账号、角色和调用上下文',
    denied: '当前上下文不允许执行此 QQ 能力',
    params: 'QQ 能力参数无效',
    failed: 'QQ 平台请求失败，未返回可信结果',
    unknown: 'QQ 操作已经提交，平台结果未知。核对原操作后再决定下一步。',
    unsupported: 'QQ 平台明确表示不支持此能力',
  };
  return {
    ok: false,
    action: typeof action === 'string'
      && action.length <= 128
      && !/https?:\/\//i.test(action)
      && !SENSITIVE_TEXT.test(action)
      ? action
      : null,
    error: messages[kind],
    status: ['unknown','unsupported','failed'].includes(kind) ? kind : 'rejected',
    ...(kind === 'unknown' ? {deliveryUnknown:true} : {}),
    verified: false,
  };
}

export function createQqNativeCapabilities({
  request,
  guildAccess,
  allowedUsers = () => [],
  allowedGroups = () => [],
  isOwner = () => false,
  allowCrossConversation = () => false,
  now = Date.now,
} = {}) {
  const statuses = new Map();

  const identity = context => {
    const active = activeContext(context);
    if (!active) return '';
    return JSON.stringify([active.accountId, context.receiverId||'', active.personaId, context.personaVersion||'', active.key]);
  };

  const statusFor = (context, action) => {
    const scoped = statuses.get(identity(context));
    return scoped?.get(action) ?? {status: 'unknown', checkedAt: null};
  };

  const setStatus = (context, action, status) => {
    const scope = identity(context);
    if (!scope) return;
    let scoped = statuses.get(scope);
    if (!scoped) {
      scoped = new Map();
      statuses.set(scope, scoped);
    }
    const timestamp = typeof now === 'function' ? now() : Date.now();
    scoped.set(action, {
      status,
      checkedAt: Number.isFinite(timestamp) ? timestamp : Date.now(),
    });
  };

  return {
    catalog(context) {
      if (!activeContext(context)) throw new Error('需要有效的 QQ 调用上下文');
      return QQ_NATIVE_CATALOG.map(entry => ({
        ...entry,
        required: [...entry.required],
        ...(['set_self_longnick','set_qq_profile'].includes(entry.action)?{signatureGuidance:QQ_SIGNATURE_GUIDANCE}:{}),
        ...(SCHEMAS.has(entry.action)?{parameters:Object.keys(SCHEMAS.get(entry.action).keys)}:{}),
        ...statusFor(context, entry.action),
      }));
    },

    async call({action, params = {}} = {}, context) {
      if (!activeContext(context)) return safeFailure(action, 'context');
      const def = CATALOG_BY_ACTION.get(action);
      if (!def) return safeFailure(action, 'denied');
      if(def.scope==='guild'){
        if(contextScope(context)!=='private'||await callbackValue(isOwner,context,false)!==true)return safeFailure(action,'denied');
        if(!guildAccess)return safeFailure(action,'unsupported');
        const outcome=await guildAccess(action,params,context);
        setStatus(context,action,{read:'supported',accepted:'supported',empty:'empty'}[outcome.status]||outcome.status);
        return {...outcome,result:sanitize(outcome.result)};
      }

      const normalized = validateParams(def, params);
      if (!normalized) return safeFailure(action, 'params');

      const users = idSet(await callbackValue(allowedUsers, context, []));
      const groups = idSet(await callbackValue(allowedGroups, context, []));

      let owner = await callbackValue(isOwner, context, false);
      owner = owner === true;
      const cross=owner||await callbackValue(allowCrossConversation,context,false)===true;

      if (OWNER_ONLY.has(action) && !owner) return safeFailure(action, 'denied');

      if (def.scope === 'group') {
        const groupId = normalized.group_id;
        if (!groups.has(groupId)) return safeFailure(action, 'denied');

        const origin = contextScope(context);
        if (origin === 'group') {
          if (currentGroupId(context) !== groupId&&!cross) return safeFailure(action, 'denied');
        } else if (origin === 'private') {
          if (!owner) return safeFailure(action, 'denied');
        } else {
          return safeFailure(action, 'denied');
        }
      }

      if (def.scope === 'private') {
        const userId = normalized.user_id;
        const readingSelf=action==='get_stranger_info'&&userId===numericId(context?.receiverId);
        if (!readingSelf&&!users.has(userId)) return safeFailure(action, 'denied');
        const origin = contextScope(context);
        if (origin === 'group'&&!cross&&!readingSelf) return safeFailure(action, 'denied');
        if (origin !== 'private'&&origin !== 'group') return safeFailure(action, 'denied');
        if (!owner && !readingSelf && currentPrivateUserId(context) !== userId) return safeFailure(action, 'denied');
      }

      if (WRITE_ACTIONS.has(action) && !owner) return safeFailure(action, 'denied');
      if (typeof request !== 'function') return safeFailure(action, 'failed');

      let response;
      try {
        response = await request(action, normalized, context);
      } catch (error) {
        const kind = def.write && error?.deliveryUnknown === true ? 'unknown' : explicitlyUnsupported(error) ? 'unsupported' : 'failed';
        setStatus(context, action, kind);
        return safeFailure(action, kind);
      }

      if (def.write && (response?.status === 'unknown' || response?.deliveryUnknown === true)) {
        setStatus(context, action, 'unknown');
        return safeFailure(action, 'unknown');
      }
      if (explicitlyUnsupported(response)) {
        setStatus(context, action, 'unsupported');
        return safeFailure(action, 'unsupported');
      }
      if (requestFailed(response)) {
        setStatus(context, action, 'failed');
        return safeFailure(action, 'failed');
      }

      setStatus(context, action, response?.data?.queued?'unknown':'supported');
      let result = resultData(response);
      if (action === 'get_friend_list') result = filterList(action, result, users);
      if (action === 'get_group_list') result = filterList(action, result, groups);
      result = sanitize(result);

      // A governed write may decline to submit. The receipt has to say so instead
      // of reporting a platform acceptance that never happened.
      if (result && typeof result === 'object' && result.status === 'skipped') {
        return {
          ok: false,
          action,
          result,
          verified: false,
          skipped: true,
          coverage: String(result.coverage || '本次未提交，平台未收到任何写入'),
        };
      }

      if (def.write) {
        return {
          ok: true,
          action,
          result,
          verified: false,
          coverage: response?.data?.queued?'操作已进入持久队列，平台支持及送达尚未核对':'平台已接收普通操作，未作读回',
        };
      }
      return {
        ok: true,
        action,
        result,
        verified: true,
        coverage: '平台已返回普通只读结果',
      };
    },
  };
}
