import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { computeWeights, pickWeighted, Brain, AUTONOMOUS_ACTIONS } from '../../src/renderer/core/behaviour.js';
import { PhysicsBody } from '../../src/renderer/core/physics.js';

const require = createRequire(import.meta.url);
const { createDefaults } = require('../../src/main/defaults.js');
const catalog = JSON.parse(fs.readFileSync(path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../src/shared/catalog.json'), 'utf8'));

test('disabled or non-autonomous animations get no weight', () => {
  const s = createDefaults();
  s.animations.run.enabled = false;
  s.animations.jump.auto = false;
  s.animations.sleep.frequency = 0;
  const w = computeWeights(s, catalog, null);
  assert.equal(w.run, undefined);
  assert.equal(w.jump, undefined);
  assert.equal(w.sleep, undefined);
  assert.ok(w.walk > 0);
});

test('presets shape the weights (calm sleeps more, playful runs more)', () => {
  const calm = createDefaults(); calm.behaviour.preset = 'calm';
  const play = createDefaults(); play.behaviour.preset = 'playful';
  const wc = computeWeights(calm, catalog, null);
  const wp = computeWeights(play, catalog, null);
  assert.ok(wc.sleep > wp.sleep);
  assert.ok(wp.run > wc.run);
});

test('pickWeighted respects weights', () => {
  assert.equal(pickWeighted({ a: 0, b: 1 }, () => 0.5), 'b');
  assert.equal(pickWeighted({}), null);
});

function makeBrain(settings) {
  const played = [];
  const anim = {
    name: 'idle', current: { time: 0, done: false }, layers: {}, lookTarget: {}, eyeTarget: {}, look: { yaw: 0 },
    play(n) { this.name = n; played.push(n); this.current = { time: 0, done: false }; return true; },
    setSpeed() {}
  };
  const model = { emit() {} };
  const body = new PhysicsBody();
  body.setDisplays([{ id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } }]);
  body.place(900, 1040);
  body.onGround = true;
  const brain = new Brain({ body, animator: anim, model, getSettings: () => settings, catalog });
  return { brain, played, body };
}

test('with every animation disabled the brain only idles', () => {
  const s = createDefaults();
  for (const a of Object.values(s.animations)) a.enabled = false;
  const { brain, played } = makeBrain(s);
  brain.setState('idle', { duration: 0.01 });
  for (let i = 0; i < 2000; i++) brain.update(0.05, []);
  const auto = played.filter((n) => AUTONOMOUS_ACTIONS.includes(n));
  assert.deepEqual(auto, []);
});

test('only the enabled subset is ever chosen autonomously', () => {
  const s = createDefaults();
  for (const [id, a] of Object.entries(s.animations)) a.enabled = id === 'sit' || id === 'lookAround';
  const { brain, played } = makeBrain(s);
  brain.setState('idle', { duration: 0.01 });
  for (let i = 0; i < 4000; i++) {
    brain.update(0.05, []);
    if (brain.anim.current) brain.anim.current.done = true;
  }
  const chosen = new Set(played.filter((n) => AUTONOMOUS_ACTIONS.includes(n)));
  assert.ok(chosen.size > 0);
  for (const n of chosen) assert.ok(['sit', 'lookAround'].includes(n), n);
});

test('autonomous toggle off keeps the panda idle', () => {
  const s = createDefaults();
  s.behaviour.autonomous = false;
  const { brain, played } = makeBrain(s);
  brain.setState('idle', { duration: 0.01 });
  for (let i = 0; i < 500; i++) brain.update(0.05, []);
  assert.deepEqual(played.filter((n) => AUTONOMOUS_ACTIONS.includes(n)), []);
});

test('click reacts only when enabled; sleeping panda wakes up', () => {
  const s = createDefaults();
  const { brain } = makeBrain(s);
  brain.setState('idle');
  brain.onClick();
  assert.equal(brain.state, 'clickReact');
  s.animations.clickReact.enabled = false;
  brain.setState('idle');
  brain.onClick();
  assert.equal(brain.state, 'idle');
  brain.setState('sleep');
  brain.onClick();
  assert.equal(brain.state, 'wakeUp');
});
