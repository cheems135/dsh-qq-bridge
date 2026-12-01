import {readFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {homedir} from 'node:os';

// Expand parsed values, never JSON source: Windows backslashes and quotes must
// remain path characters, not become invalid JSON or escape sequences.
export function loadMediaRuntime(file, {
  projectsRoot = process.env.QQ_BRIDGE_PROJECTS || join(homedir(), 'projects'),
  pluginRoot = resolve(dirname(file), '..'),
  localFile = join(dirname(file), 'media-runtime-local.json'),
  onError = () => {},
} = {}) {
  const expand = value => {
    if (typeof value === 'string') return value.replaceAll('${QQ_BRIDGE_PROJECTS}', projectsRoot).replaceAll('${QQ_BRIDGE_ROOT}', pluginRoot);
    if (Array.isArray(value)) return value.map(expand);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, expand(v)]));
    return value;
  };
  const read = path => {
    try {
      const value = JSON.parse(readFileSync(path, 'utf8'));
      if (!value || Array.isArray(value) || typeof value !== 'object') throw Error('配置应为 JSON 对象');
      return expand(value);
    } catch (error) {
      if (error.code !== 'ENOENT') onError(path, error);
      return {};
    }
  };
  return {...read(file), ...read(localFile)};
}
