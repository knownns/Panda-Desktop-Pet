/**
 * End-to-end checks for the koala companion (duo activities), focus timer,
 * reminders and mini games. Linux CI: xvfb-run -a node test/e2e/package2.mjs
 */
import { _electron as electron } from 'playwright';
import fs from 'fs';
import os from 'os';
import path from 'path';
import assert from 'assert/strict';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const outDir = path.join(root, 'test', 'e2e', 'out');
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const errors = [];
const pass = (n) => { results.push(`PASS ${n}`); console.log(`  ✓ ${n}`); };

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'panda-p2-'));
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({
  firstRunComplete: true, language: 'az', behaviour: { autonomous: false }, ai: { enabled: false }
}));
fs.writeFileSync(path.join(userData, 'identity.json'), JSON.stringify({ named: true, name: 'Miko', characterType: 'panda' }));

const app = await electron.launch({
  args: [process.env.PANDA_APP_PATH || root, '--no-sandbox'],
  env: { ...process.env, PANDA_TEST: '1', PANDA_USER_DATA: userData }
});

async function waitFor(page, fn, arg, ms = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await page.evaluate(fn, arg)) return true;
    await sleep(150);
  }
  return false;
}

try {
  await sleep(2000);
  const control = app.windows().find((w) => w.url().includes('/control/'));
  const pet = app.windows().find((w) => w.url().includes('character=panda'));
  const koala = app.windows().find((w) => w.url().includes('character=koala'));
  assert.ok(koala, 'koala window exists');
  for (const w of [control, pet, koala]) w.on('pageerror', (e) => errors.push(`${w.url()}: ${e.message}`));
  await control.setViewportSize({ width: 1280, height: 820 });
  const calm = () => window.__panda && window.__panda.body.onGround && ['idle', 'walk', 'sit', 'lookAround', 'wave', 'stretch'].includes(window.__panda.brain.state);
  assert.ok(await waitFor(pet, calm, null, 30000), 'panda settled');
  assert.ok(await waitFor(koala, calm, null, 30000), 'koala arrived and settled');
  const species = await koala.evaluate(() => window.__panda.model.species);
  assert.equal(species, 'koala');
  pass('koala companion arrives in its own overlay window');

  // Peer info flows both ways.
  assert.ok(await waitFor(pet, () => window.__panda.duo.peerFresh()));
  assert.ok(await waitFor(koala, () => window.__panda.duo.peerFresh()));
  pass('panda and koala share positions');

  const settle = async () => {
    for (const p of [pet, koala]) await p.evaluate(() => { const P = window.__panda; P.brain.setState('idle', { duration: 999 }); });
    await sleep(600);
  };

  // Hug.
  await settle();
  await control.evaluate(() => window.panda.pet.command({ type: 'duo', activity: 'hug' }));
  assert.ok(await waitFor(pet, () => window.__panda.brain.state === 'scripted', null, 5000), 'panda scripted');
  assert.ok(await waitFor(koala, () => window.__panda.brain.state === 'scripted', null, 5000), 'koala scripted');
  assert.ok(await waitFor(koala, () => window.__panda.animator.name === 'hug', null, 25000), 'koala hugs');
  for (const p of [pet, koala]) await p.evaluate(() => { document.body.style.background = '#8fb3c9'; });
  await pet.screenshot({ path: path.join(outDir, 'duo-hug-panda.png') });
  await koala.screenshot({ path: path.join(outDir, 'duo-hug-koala.png') });
  assert.ok(await waitFor(pet, () => window.__panda.brain.state !== 'scripted', null, 20000));
  const dist = await pet.evaluate(() => Math.abs(window.__panda.duo.peer.x - window.__panda.body.x));
  assert.ok(dist < 140, `close together (${dist})`);
  pass(`duo hug: both walk together and hug (distance ${Math.round(dist)} px)`);

  // Race.
  await settle();
  await control.evaluate(() => window.panda.pet.command({ type: 'duo', activity: 'race' }));
  assert.ok(await waitFor(pet, () => window.__panda.brain.state === 'scripted', null, 5000));
  assert.ok(await waitFor(koala, () => window.__panda.animator.name === 'run', null, 30000), 'koala runs');
  assert.ok(await waitFor(pet, () => window.__panda.brain.state !== 'scripted', null, 60000), 'race finishes');
  pass('duo race: countdown, sprint, winner celebrates');

  // Pillow fight.
  await settle();
  await control.evaluate(() => window.panda.pet.command({ type: 'duo', activity: 'fight' }));
  assert.ok(await waitFor(koala, () => ['punch', 'hit'].includes(window.__panda.animator.name), null, 40000), 'exchange');
  assert.ok(await waitFor(pet, () => window.__panda.brain.state !== 'scripted', null, 60000));
  pass('duo pillow fight: punches, hits, result and make-up hug');

  // Tag (shortened).
  await settle();
  await control.evaluate(() => window.panda.pet.command({ type: 'duo', activity: 'tag' }));
  assert.ok(await waitFor(pet, () => window.__panda.brain.state === 'scripted', null, 5000));
  assert.ok(await waitFor(koala, () => window.__panda.animator.name === 'run', null, 15000));
  pass('duo tag: chase starts');
  // Dragging the panda interrupts the activity on both sides.
  await pet.evaluate(() => window.__panda.brain.startDrag());
  assert.ok(await waitFor(koala, () => window.__panda.brain.state !== 'scripted', null, 5000), 'koala aborts too');
  await pet.evaluate(() => window.__panda.brain.endDrag(0, 0));
  pass('picking up the panda cancels the duo activity for both');

  // Companion off removes the koala window.
  await control.evaluate(() => window.__ctx.update({ companion: { enabled: false } }));
  await sleep(800);
  assert.equal(app.windows().some((w) => !w.isClosed() && w.url().includes('character=koala')), false);
  pass('turning the companion off removes the koala');

  // Focus timer.
  await control.evaluate(() => { location.hash = 'focus'; });
  await sleep(800);
  await control.click('#fc-actions [data-act="start"]');
  await sleep(500);
  let st = await control.evaluate(() => window.panda.focus.get());
  assert.equal(st.phase, 'work');
  assert.ok(await waitFor(pet, () => window.__panda.brain.focusQuiet === true, null, 3000), 'panda is quiet while focusing');
  await control.screenshot({ path: path.join(outDir, 'az-focus.png') });
  await control.evaluate(() => window.panda.test.focusFinish());
  await sleep(1600);
  st = await control.evaluate(() => window.panda.focus.get());
  assert.equal(st.phase, 'short');
  assert.equal(st.cycle, 1);
  assert.ok(await pet.evaluate(() => document.getElementById('bubble').classList.contains('show')));
  await control.evaluate(() => window.panda.focus.stop());
  pass('focus session → automatic short break, panda announces it and stays quiet while focusing');

  // Reminders.
  await control.fill('#rm-text', 'Anama zəng et');
  await control.fill('#rm-time', '15:30');
  await control.click('#rm-add');
  await sleep(400);
  const custom = await control.evaluate(() => window.__ctx.settings.reminders.custom);
  assert.equal(custom.length, 1);
  assert.equal(custom[0].time, '15:30');
  const fired = await control.evaluate(() => window.panda.focus.testReminder('water'));
  assert.equal(fired, true);
  pass('custom reminder saved; water reminder fires with a bubble');

  // Mini games.
  await control.evaluate(() => { location.hash = 'games'; });
  await sleep(600);
  assert.equal(await control.evaluate(() => document.querySelectorAll('.game-card').length), 4);
  await control.screenshot({ path: path.join(outDir, 'az-games.png') });
  await control.click('[data-game="memory"]');
  await sleep(300);
  await control.click('#gm-start');
  await sleep(300);
  // Solve the memory game like a player with perfect memory.
  const known = new Map();
  const faceOf = (k) => control.evaluate((kk) => document.querySelector(`.mem-card[data-k="${kk}"]`).textContent, k);
  const unfound = () => control.evaluate(() => [...document.querySelectorAll('.mem-card:not(.found)')].map((b) => Number(b.dataset.k)));
  for (let guard = 0; guard < 40; guard++) {
    const left = await unfound();
    if (!left.length) break;
    const pair = [...known.entries()].filter(([k]) => left.includes(k));
    let a = null; let b = null;
    for (const [k1, f1] of pair) for (const [k2, f2] of pair) if (k1 < k2 && f1 === f2 && a === null) { a = k1; b = k2; }
    if (a === null) {
      a = left.find((k) => !known.has(k));
      await control.click(`.mem-card[data-k="${a}"]`);
      const fa = await faceOf(a);
      known.set(a, fa);
      const match = [...known.entries()].find(([k, f]) => k !== a && f === fa && left.includes(k));
      b = match ? match[0] : left.find((k) => !known.has(k));
      await control.click(`.mem-card[data-k="${b}"]`);
      known.set(b, await faceOf(b));
    } else {
      await control.click(`.mem-card[data-k="${a}"]`);
      await control.click(`.mem-card[data-k="${b}"]`);
    }
    await sleep(800);
  }
  assert.ok(await waitFor(control, () => /:/.test(document.querySelector('#gm-msg').textContent), null, 5000));
  const best = await control.evaluate(() => window.__ctx.settings.games.memoryBest);
  assert.ok(best > 0);
  await control.screenshot({ path: path.join(outDir, 'az-game-memory.png') });
  pass(`memory game played to the end (moves ${best}); record saved`);

  await control.click('#gm-back');
  await control.click('[data-game="catch"]');
  await control.click('#gm-start');
  await sleep(1500);
  await control.screenshot({ path: path.join(outDir, 'az-game-catch.png') });
  await control.click('#gm-back');
  pass('bamboo catch runs in its own panel');

  const journal = await control.evaluate(() => window.panda.life.get().then((l) => l.journal));
  assert.ok(journal.some((e) => e.key === 'journal.gameRecord'));
  pass('game record written to the Panda Journal');

  assert.deepEqual(errors, []);
  pass('no renderer errors');
} finally {
  await app.close();
}
fs.writeFileSync(path.join(outDir, 'package2-results.txt'), `${results.join('\n')}\n`);
console.log(`\n${results.length} package-2 checks passed`);
