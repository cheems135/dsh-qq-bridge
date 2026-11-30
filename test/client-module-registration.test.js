import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

test('web client registers the package identity advertised to the host', () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
  const registrations = [];
  vm.runInNewContext(source, { window: { __ModuleLoader__: { load: entry => registrations.push(entry) } } });
  assert.equal(registrations.length, 1);
  assert.equal(registrations[0].id, manifest.name);
  const plugin = registrations[0].factory(name => {
    assert.equal(name, 'react');
    return { createElement: (...args) => args };
  });
  assert.equal(typeof plugin.apply, 'function');
  assert.deepEqual(Array.from(plugin.inject), ['slots']);
  const slots = [];
  plugin.apply({ slots: { inject: (_name, run) => run(), register: descriptor => slots.push(descriptor) } });
  assert.equal(slots[0].name, 'settings.section');
  assert.equal(slots[0].id, 'im-bridge-mobile');
});
