/**
 * End-to-end checks for the interactive features: window platforms, cursor chase & carry,
 * feeding, speech bubbles, greetings. Linux CI: xvfb-run -a node test/e2e/features.mjs
 */
import { _electron as electron } from 'playwright';
import fs from 'fs';
import os from 'os';
import path from 'path';
import assert from 'assert/strict';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const outDir = path.join(root, 'test', 'e2e', 'out');
fs.mkdirSync(outDir, { recursive: true });
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'panda-feat-'));
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ firstRunComplete: true, language: 'az' }));
fs.writeFileSync(path.join(userData, 'identity.json'), JSON.stringify({ named: true, name: 'Miko', characterType: 'panda' }));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const errors = [];
const pass = (n) => { results.push(`PASS ${n}`); console.log(`  ✓ ${n}`); };
async function waitFor(page, fn, arg, ms = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await page.evaluate(fn, arg)) return true;
    await sleep(100);
  }
  return false;
}

const app = await electron.launch({
  args: [process.env.PANDA_APP_PATH || root, '--no-sandbox'],
  env: { ...process.env, PANDA_TEST: '1', PANDA_USER_DATA: userData }
});
try {
  await sleep(1500);
  const control = app.windows().find((w) => w.url().includes('/control/'));
  const pet = app.windows().find((w) => w.url().includes('character=panda'));
  for (const w of [control, pet]) w.on('pageerror', (e) => errors.push(`${w.url()}: ${e.message}`));
  await control.setViewportSize({ width: 1280, height: 820 });
  const upd = (patch) => control.evaluate((p) => window.__ctx.update(p), patch);
  await upd({ behaviour: { autonomous: false }, fun: { catchChance: 100, carryDuration: 2 } });
  assert.ok(await waitFor(pet, () => ['idle', 'walk', 'sit', 'stretch', 'lookAround'].includes(window.__panda.brain.state) && window.__panda.body.onGround, null, 20000));
  await sleep(1500);
  await pet.evaluate(() => { window.__panda.brain.setState('idle', { duration: 999 }); });

  // Window platforms.
  const floor = await pet.evaluate(() => window.__panda.body.y);
  await pet.evaluate(() => {
    const P = window.__panda;
    P.body.x = 900;
    P.body.setPlatforms([{ id: 'w1:0', win: 'w1', x1: 650, x2: 1250, y: 650, wx: 650 }]);
    P.brain.setState('windowHop');
  });
  assert.ok(await waitFor(pet, () => window.__panda.body.platform && window.__panda.body.platform.id === 'w1:0' && window.__panda.body.onGround, null, 15000),
    `landed on window: ${await pet.evaluate(() => { const P = window.__panda; return JSON.stringify({ s: P.brain.state, x: P.body.x, y: P.body.y, plan: P.brain.plan, pl: P.body.platforms }); })}`);
  assert.equal(await pet.evaluate(() => window.__panda.body.y), 650);
  pass('panda hops onto a window top edge');
  const x0 = await pet.evaluate(() => window.__panda.body.x);
  await pet.evaluate(() => { window.__panda.brain.setState('idle', { duration: 999 }); });
  await pet.evaluate(() => {
    const P = window.__panda;
    const p = P.body.platform;
    P.body.setPlatforms([{ ...p, x1: p.x1 + 120, x2: p.x2 + 120, wx: p.wx + 120, y: 600 }]);
  });
  const moved = await pet.evaluate(() => ({ x: window.__panda.body.x, y: window.__panda.body.y }));
  assert.equal(Math.round(moved.x - x0), 120);
  assert.equal(moved.y, 600);
  pass('panda rides along when the window is moved');
  await pet.evaluate(() => window.__panda.body.setPlatforms([]));
  assert.ok(await waitFor(pet, (f) => window.__panda.body.onGround && Math.abs(window.__panda.body.y - f) < 1, floor));
  pass('panda falls back to the floor when the window closes');

  // Speech bubble.
  await pet.evaluate(() => { document.body.style.background = '#8fb3c9'; window.__panda.speech.say('idle', { force: true }); });
  await sleep(400);
  const bubble = await pet.evaluate(() => {
    const el = document.getElementById('bubble');
    const r = el.getBoundingClientRect();
    return { text: el.textContent, show: el.classList.contains('show'), top: r.top, left: r.left, right: r.right, w: innerWidth };
  });
  assert.ok(bubble.show && bubble.text.length > 0);
  assert.ok(bubble.top >= 0 && bubble.left >= 0 && bubble.right <= bubble.w, JSON.stringify(bubble));
  await pet.screenshot({ path: path.join(outDir, 'pet-bubble-az.png') });
  pass(`speech bubble shows inside the overlay ("${bubble.text}")`);

  // Cursor shake -> chase -> catch -> carry -> release.
  const start = await pet.evaluate(() => ({ x: window.__panda.body.x, y: window.__panda.body.y }));
  const cy = start.y - 120;
  // A burst of cursor samples 60 ms apart (as the 30 Hz cursor feed would deliver them).
  await pet.evaluate(({ x, y }) => {
    const P = window.__panda;
    P.setCursor({ x, y });
    const t0 = performance.now() / 1000;
    for (let i = 0; i < 12; i++) P.brain.onCursorSample({ x: x + (i % 2 ? 70 : -70), y }, t0 + i * 0.06);
  }, { x: start.x + 160, y: cy });
  assert.ok(await waitFor(pet, () => ['chase', 'carry'].includes(window.__panda.brain.state), null, 3000),
    `shake starts chase: ${await pet.evaluate(() => { const b = window.__panda.brain; return JSON.stringify({ s: b.state, g: b.body.onGround, cd: b.cooldowns, sh: b.shake }); })}`);
  pass('shaking the mouse starts a chase');
  await pet.evaluate((p) => window.__panda.setCursor(p), { x: start.x + 160, y: cy });
  assert.ok(await waitFor(pet, () => window.__panda.brain.state === 'carry', null, 8000), 'caught the cursor');
  await sleep(500);
  let hold = await control.evaluate(() => window.panda.test.holdState());
  assert.ok(hold.holding && hold.held >= 1, JSON.stringify(hold));
  await pet.screenshot({ path: path.join(outDir, 'pet-carry.png') });
  pass(`panda catches the cursor and carries it (${hold.held} cursor moves sent)`);
  assert.ok(await waitFor(pet, () => window.__panda.brain.state !== 'carry', null, 5000));
  hold = await control.evaluate(() => window.panda.test.holdState());
  assert.equal(hold.holding, false);
  assert.ok(hold.released.includes('pet'));
  pass('cursor is released after the carry time');

  // Click the panda while carrying -> release.
  await pet.evaluate(() => window.__panda.brain.setState('carry'));
  await sleep(400);
  await pet.evaluate(() => window.__panda.brain.onClick());
  await sleep(300);
  hold = await control.evaluate(() => window.panda.test.holdState());
  assert.equal(hold.holding, false);
  pass('clicking the panda frees the cursor');
  await pet.evaluate(() => window.__panda.unlockCursor());

  // Feeding.
  await pet.evaluate(() => window.__panda.brain.setState('idle', { duration: 999 }));
  await sleep(300);
  await control.evaluate(() => window.panda.app.action('feed'));
  await sleep(300);
  assert.equal(await pet.evaluate(() => window.__panda.brain.state), 'headShake');
  pass('a full panda refuses food');
  await upd({ pet: { lastFedAt: Date.now() - 4 * 3600 * 1000 } });
  await sleep(300);
  const hg = await pet.evaluate(() => ({ h: window.__panda.getHunger(), pet: window.__panda.settings.pet, fun: window.__panda.settings.fun }));
  assert.ok(hg.h > 95, JSON.stringify(hg));
  await control.evaluate(() => { location.hash = 'home'; });
  await sleep(1200);
  await control.screenshot({ path: path.join(outDir, 'az-home-hungry.png') });
  await pet.evaluate(() => window.__panda.brain.setState('idle', { duration: 999 }));
  await control.click('[data-quick="feed"]');
  await sleep(500);
  const eating = await pet.evaluate(() => ({ s: window.__panda.brain.state, prop: window.__panda.model.props.snack.visible }));
  assert.equal(eating.s, 'eat');
  assert.equal(eating.prop, true);
  await pet.screenshot({ path: path.join(outDir, 'pet-eat.png') });
  assert.ok(await waitFor(pet, () => window.__panda.brain.state !== 'eat', null, 25000));
  await sleep(400);
  assert.ok(await pet.evaluate(() => window.__panda.getHunger()) < 5);
  pass('hungry panda eats bamboo and hunger resets');

  // Greeting once per day part.
  await upd({ pet: { lastGreetDate: '' } });
  assert.ok(await waitFor(control, () => !!window.__ctx.settings.pet.lastGreetDate, null, 12000));
  pass('time-of-day greeting recorded');

  // Behaviour page fun card.
  await control.evaluate(() => { location.hash = 'behaviour'; });
  await sleep(800);
  await control.evaluate(() => document.querySelector('#fn-cursorCatch').closest('.card').scrollIntoView());
  await sleep(300);
  await control.screenshot({ path: path.join(outDir, 'az-behaviour-fun.png') });
  await control.click('#fn-cursorCatch');
  await sleep(300);
  assert.equal(await control.evaluate(() => window.__ctx.settings.fun.cursorCatch), false);
  pass('fun settings toggle');

  assert.deepEqual(errors, []);
  pass('no renderer errors');
} finally {
  await app.close();
}
fs.writeFileSync(path.join(outDir, 'features-results.txt'), `${results.join('\n')}\n`);
console.log(`\n${results.length} feature checks passed`);
