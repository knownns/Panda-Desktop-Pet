import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';

const dir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../src/locales');
const load = (c) => JSON.parse(fs.readFileSync(path.join(dir, `${c}.json`), 'utf8'));
const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? keys(v, `${p}${k}.`) : [`${p}${k}`]));
const catalog = JSON.parse(fs.readFileSync(path.join(dir, '../shared/catalog.json'), 'utf8'));

test('all four locales have identical key sets', () => {
  const en = keys(load('en')).sort();
  for (const c of ['az', 'tr', 'ru']) assert.deepEqual(keys(load(c)).sort(), en, c);
});

test('no empty strings and placeholders preserved', () => {
  const en = load('en');
  for (const c of ['az', 'tr', 'ru', 'en']) {
    const d = load(c);
    for (const k of keys(d)) {
      const v = k.split('.').reduce((n, x) => n[x], d);
      const ev = k.split('.').reduce((n, x) => n[x], en);
      if (Array.isArray(v)) {
        assert.ok(v.length > 0 && v.every((x) => String(x).trim()), `${c}:${k} empty list`);
        if (!k.startsWith('speech.') && !k.startsWith('proactive.')) assert.equal(v.length, ev.length, `${c}:${k}`);
        continue;
      }
      assert.ok(String(v).trim().length > 0, `${c}:${k} empty`);
      const ph = (s) => (String(s).match(/\{\w+\}/g) || []).sort().join();
      assert.equal(ph(v), ph(ev), `${c}:${k} placeholders`);
    }
  }
});

test('every catalog animation and accessory is translated', () => {
  for (const c of ['az', 'tr', 'ru', 'en']) {
    const d = load(c);
    for (const a of catalog.animations) {
      assert.ok(d.anim[a.id]?.name && d.anim[a.id]?.desc, `${c} anim ${a.id}`);
      assert.ok(d.category[a.category], `${c} category ${a.category}`);
      assert.ok(d.kind[a.kind], `${c} kind ${a.kind}`);
    }
    for (const a of catalog.accessories) {
      assert.ok(d.customize.acc[a.id], `${c} acc ${a.id}`);
      assert.ok(d.customize.accGroup[a.group], `${c} group ${a.group}`);
    }
  }
});
