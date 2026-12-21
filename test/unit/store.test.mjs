import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { SettingsStore, sanitize } = require('../../src/main/store.js');
const { createDefaults } = require('../../src/main/defaults.js');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'panda-store-'));

test('defaults: Azerbaijani language, classic look, all animations enabled', () => {
  const d = createDefaults();
  assert.equal(d.language, 'az');
  assert.equal(d.appearance.preset, 'classic');
  assert.ok(Object.values(d.animations).every((a) => a.enabled));
});

test('sanitize clamps numbers, rejects bad enums, colours and types', () => {
  const s = sanitize(createDefaults(), {
    language: 'xx',
    behaviour: { walkSpeed: 99, jumpFrequency: -5, autonomous: 'yes' },
    appearance: { colors: { eye: 'red', nose: '#abcdef' } },
    animations: { walk: { frequency: 500 } },
    system: { fpsLimit: 5 },
    unknown: 1
  });
  assert.equal(s.language, 'az');
  assert.equal(s.behaviour.walkSpeed, 2.5);
  assert.equal(s.behaviour.jumpFrequency, 0);
  assert.equal(s.behaviour.autonomous, true);
  assert.equal(s.appearance.colors.eye, createDefaults().appearance.colors.eye);
  assert.equal(s.appearance.colors.nose, '#ABCDEF');
  assert.equal(s.animations.walk.frequency, 100);
  assert.equal(s.system.fpsLimit, 15);
  assert.equal('unknown' in s, false);
});

test('update persists, reports changed keys and survives reload', () => {
  const dir = tmp();
  const store = new SettingsStore(dir, { debounceMs: 1 });
  const seen = [];
  store.onChange((_s, changed) => seen.push(...changed));
  store.update({ language: 'ru', animations: { sleep: { enabled: false } } });
  assert.ok(seen.includes('language'));
  assert.ok(seen.includes('animations.sleep.enabled'));
  store.saveNow();
  const again = new SettingsStore(dir);
  assert.equal(again.get().language, 'ru');
  assert.equal(again.get().animations.sleep.enabled, false);
});

test('corrupt settings file falls back to defaults and is backed up', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'settings.json'), '{oops');
  const store = new SettingsStore(dir);
  assert.equal(store.lastError, 'loadFailed');
  assert.equal(store.get().language, 'az');
  assert.ok(fs.existsSync(path.join(dir, 'settings.json.corrupt')));
});

test('reset keeps the language', () => {
  const store = new SettingsStore(tmp(), { debounceMs: 1 });
  store.update({ language: 'tr', behaviour: { walkSpeed: 2 } });
  store.reset();
  assert.equal(store.get().language, 'tr');
  assert.equal(store.get().behaviour.walkSpeed, 1);
});
