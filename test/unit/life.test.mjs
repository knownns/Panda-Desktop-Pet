import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { LifeState, deriveMood, levelFor, energyBaseline } = require('../../src/main/life.js');
const { inQuietHours } = require('../../src/main/companion.js');
const { MusicDetector } = require('../../src/main/audio.js');
const { computePlatforms } = require('../../src/main/win32.js');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'panda-life-'));

test('mood: derived states and gradual drift', () => {
  assert.equal(deriveMood({ joy: 0.6, energy: 0.1, curiosity: 0.4, arousal: 0.1 }), 'sleepy');
  assert.equal(deriveMood({ joy: 0.9, energy: 0.8, curiosity: 0.4, arousal: 0.8 }), 'excited');
  assert.equal(deriveMood({ joy: 0.5, energy: 0.7, curiosity: 0.8, arousal: 0.2 }), 'curious');
  assert.equal(deriveMood({ joy: 0.5, energy: 0.7, curiosity: 0.2, arousal: 0.2, surpriseUntil: Date.now() + 1000 }), 'surprised');
  assert.ok(energyBaseline(2) < energyBaseline(10));
  const life = new LifeState(tmp());
  const e0 = life.data.mood.energy;
  life.tickMood(true, Date.now(), 2);
  assert.ok(life.data.mood.energy < e0 && life.data.mood.energy > e0 - 0.1, 'changes gradually');
  life.moodEvent('feed');
  assert.ok(life.data.mood.joy > 0.6);
});

test('friendship: levels grow with interactions, daily cap, reset', () => {
  assert.equal(levelFor(0), 0);
  assert.equal(levelFor(100), 2);
  assert.equal(levelFor(5000), 5);
  const life = new LifeState(tmp());
  let ups = 0;
  for (let i = 0; i < 200; i++) if (life.interact('chat').levelUp) ups++;
  assert.ok(ups >= 1);
  assert.ok(life.data.friendship.points <= 120, 'daily cap');
  assert.equal(life.interact('chat', false).levelUp, false);
  life.resetFriendship();
  assert.equal(life.data.friendship.points, 0);
});

test('journal: add, delete, clear; proactive cap & repeats', () => {
  const life = new LifeState(tmp());
  const e = life.addJournal({ type: 'milestone', key: 'journal.named', params: { name: 'Miko' } });
  assert.equal(life.journal().length, 1);
  life.deleteJournal(e.id);
  assert.equal(life.journal().length, 0);
  life.addJournal({ type: 'memory', text: 'x' });
  life.clearJournal();
  assert.equal(life.journal().length, 0);
  assert.ok(life.proactiveAllowedToday(2));
  life.recordProactive('Hello there!');
  life.recordProactive('How are you?');
  assert.ok(!life.proactiveAllowedToday(2));
  assert.ok(life.isRecent('hello THERE'));
});

test('quiet hours wrap around midnight', () => {
  assert.ok(inQuietHours(23, 8, 2));
  assert.ok(inQuietHours(23, 8, 23));
  assert.ok(!inQuietHours(23, 8, 12));
  assert.ok(inQuietHours(13, 15, 14));
  assert.ok(!inQuietHours(9, 9, 9));
});

test('music detector: sustained beat → playing with tempo; silence → stops', () => {
  const d = new MusicDetector();
  let t = 0;
  let r;
  for (let i = 0; i < 160; i++) { // 8 s at 20 Hz, beat every 0.5 s (120 BPM)
    t += 0.05;
    const beat = (i % 10) < 2 ? 0.6 : 0.15;
    r = d.push(beat, 0.05, 50, t);
  }
  assert.equal(r.playing, true);
  assert.ok(r.bpm >= 100 && r.bpm <= 140, `bpm ${r.bpm}`);
  for (let i = 0; i < 100; i++) { t += 0.05; r = d.push(0, 0.05, 50, t); }
  assert.equal(r.playing, false);
});

test('window platforms: only visible top edges, own windows excluded', () => {
  const displays = [{ id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } }];
  const wins = [
    { handle: 'A', own: false, rect: { x: 300, y: 300, width: 400, height: 300 } }, // top-most
    { handle: 'B', own: false, rect: { x: 200, y: 400, width: 800, height: 400 } },
    { handle: 'C', own: true, rect: { x: 1200, y: 500, width: 300, height: 300 } },
    { handle: 'D', own: false, rect: { x: 0, y: 0, width: 1920, height: 1040 } } // maximised: no headroom
  ];
  const p = computePlatforms(wins, displays);
  const a = p.filter((x) => x.win === 'A');
  const b = p.filter((x) => x.win === 'B');
  assert.equal(a.length, 1);
  assert.deepEqual(b.map((x) => [x.x1, x.x2]), [[200, 300], [700, 1000]], 'part under A is hidden');
  assert.equal(p.some((x) => x.win === 'C' || x.win === 'D'), false);
});
