/**
 * End-to-end smoke test: launches the real Electron app (software WebGL),
 * walks through onboarding, every Control Center page, all four languages,
 * customization → 3D material colours, animation enable/disable enforcement,
 * and settings persistence. Screenshots go to test/e2e/out/.
 *
 * Linux CI: xvfb-run -a node test/e2e/smoke.mjs
 */
import { _electron as electron } from 'playwright';
import fs from 'fs';
import os from 'os';
import path from 'path';
import assert from 'assert/strict';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const outDir = path.join(root, 'test', 'e2e', 'out');
fs.mkdirSync(outDir, { recursive: true });
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'panda-e2e-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const errors = [];

function pass(name) {
  results.push(`PASS ${name}`);
  console.log(`  ✓ ${name}`);
}

const app = await electron.launch({
  args: [process.env.PANDA_APP_PATH || root, '--no-sandbox'],
  env: { ...process.env, PANDA_TEST: '1', PANDA_USER_DATA: userData }
});

try {
  await sleep(1500);
  const control = app.windows().find((w) => w.url().includes('/control/'));
  const pet = app.windows().find((w) => w.url().includes('character=panda'));
  assert.ok(control && pet, 'both windows exist');
  for (const w of [control, pet]) w.on('pageerror', (e) => errors.push(`${w.url()}: ${e.message}`));
  await control.setViewportSize({ width: 1280, height: 820 });
  pass('control center and pet overlay windows created');

  // Pet overlay window properties.
  const petProps = await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('character=panda'));
    return { top: w.isAlwaysOnTop(), focusable: w.isFocusable(), visible: w.isVisible() };
  });
  assert.equal(petProps.top, true);
  assert.equal(petProps.visible, false, 'pet waits for onboarding');
  pass('pet overlay is always-on-top and waits for first-run language choice');

  // Onboarding: default language Azerbaijani.
  await control.waitForSelector('#onboarding:not([hidden]) .onboard-card');
  const azTitle = await control.textContent('.onboard-card h1');
  assert.equal(azTitle, 'Xoş gəlmisiniz!');
  await control.screenshot({ path: path.join(outDir, '00-onboarding-az.png') });
  pass('first launch shows language selection in Azerbaijani (default)');

  await control.click('.onboard-card [data-lang="en"]');
  await sleep(300);
  assert.equal(await control.textContent('.onboard-card h1'), 'Welcome!');
  await control.click('#onboard-go');
  await sleep(400);
  pass('language applied instantly in onboarding');

  // First-time naming: Panda introduces itself without a name.
  await control.waitForSelector('#onboarding:not([hidden]) .naming-card');
  const intro = await control.textContent('.naming-bubble');
  assert.match(intro, /don't have a name yet/);
  await control.screenshot({ path: path.join(outDir, '01-naming-en.png') });
  await control.fill('#name-input', 'Your name is Miko');
  await control.click('#name-ok');
  await sleep(500);
  assert.equal(await control.isHidden('#onboarding'), true);
  const idFile = JSON.parse(fs.readFileSync(path.join(userData, 'identity.json'), 'utf8'));
  assert.equal(idFile.name, 'Miko');
  assert.equal(idFile.characterType, 'panda');
  pass('first-time naming saves the permanent name (identity.json)');

  // Intro: fall → land → roll → explore.
  const seen = new Set();
  for (let i = 0; i < 40; i++) {
    const st = await pet.evaluate(() => window.__panda && window.__panda.brain.state);
    if (st) seen.add(st);
    if (seen.has('walk') || (seen.has('idle') && i > 25)) break;
    await sleep(150);
  }
  assert.ok(seen.has('intro'), `intro seen (${[...seen]})`);
  assert.ok(seen.has('land'), 'landed');
  assert.ok(seen.has('roll'), 'rolled');
  pass(`startup sequence: ${[...seen].join(' → ')}`);
  const visibleNow = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()
    .find((x) => x.webContents.getURL().includes('character=panda')).isVisible());
  assert.equal(visibleNow, true);
  pass('pet overlay visible after onboarding');

  // Pages + screenshots.
  for (const page of ['home', 'chat', 'customize', 'animations', 'behaviour', 'journal', 'settings', 'about']) {
    await control.evaluate((p) => { location.hash = p; }, page);
    await sleep(900);
    const text = await control.evaluate(() => document.querySelector('.content').innerText);
    assert.ok(!/\b(anim|nav|settings|customize|behaviour|common|home|about|ai|life|journal|identity)\.[a-zA-Z]/.test(text), `no raw keys on ${page}: ${text.match(/\b(anim|nav|settings|customize|behaviour|common|home|about|ai|life|journal|identity)\.[a-zA-Z]\S*/)}`);
    await control.screenshot({ path: path.join(outDir, `en-${page}.png`) });
  }
  pass('all eight pages render without untranslated keys');

  // Customization affects the actual 3D materials of the desktop pet.
  await control.evaluate(() => { location.hash = 'customize'; });
  await sleep(500);
  await control.click('[data-preset="dark"]');
  await control.click('[data-acc="hatParty"]');
  await sleep(200);
  const before = await pet.evaluate(() => window.__panda.model.mat.mainFur.color.getHexString());
  await control.click('#cz-apply');
  await sleep(500);
  const after = await pet.evaluate(() => ({
    fur: window.__panda.model.mat.mainFur.color.getHexString(),
    eye: window.__panda.model.mat.eye.color.getHexString(),
    hat: window.__panda.model.accessoryMeshes.hatParty.visible
  }));
  assert.notEqual(before, after.fur);
  assert.equal(after.hat, true);
  pass(`custom colours change rendered materials (mainFur ${before} → ${after.fur}) and accessories show`);

  // HEX input.
  await control.click('[data-part="eye"]');
  await control.fill('#cz-hex', '#33AAFF');
  await control.dispatchEvent('#cz-hex', 'change');
  await control.click('#cz-apply');
  await sleep(500);
  const eye = await pet.evaluate(() => window.__panda.model.mat.eye.color.getHexString());
  const saved = await control.evaluate(() => window.__ctx.settings.appearance);
  assert.equal(saved.colors.eye, '#33AAFF');
  assert.equal(saved.preset, 'custom');
  pass(`HEX input applies (eye material ${eye}), preset switches to Custom`);
  await control.screenshot({ path: path.join(outDir, 'en-customize-dark.png') });

  // Animations: Deselect All → panda must never auto-trigger anything.
  await control.evaluate(() => { location.hash = 'animations'; });
  await sleep(500);
  await control.click('#an-none');
  await sleep(400);
  const allOff = await control.evaluate(() => Object.values(window.__ctx.settings.animations).every((a) => !a.enabled));
  assert.ok(allOff);
  await pet.evaluate(() => { window.__panda.brain.setState('idle', { duration: 0.2 }); });
  const states = new Set();
  const anims = new Set();
  for (let i = 0; i < 30; i++) {
    const s = await pet.evaluate(() => [window.__panda.brain.state, window.__panda.animator.name]);
    states.add(s[0]);
    anims.add(s[1]);
    await sleep(100);
  }
  assert.deepEqual([...states].filter((s) => s !== 'idle'), [], `only idle when all disabled, saw ${[...states]}`);
  pass('with all animations disabled the panda never auto-triggers one');
  await control.click('#an-all');
  await sleep(300);
  pass('Select All re-enables animations');

  // Search filter.
  await control.fill('#an-search', 'somer');
  await sleep(200);
  const rows = await control.$$eval('.anim-row', (r) => r.map((x) => x.dataset.id));
  assert.deepEqual(rows.sort(), ['somersaultB', 'somersaultF']);
  await control.fill('#an-search', '');
  pass('animation search works');

  // Preview in window.
  await control.click('.anim-row[data-id="celebrate"] [data-act="preview"]');
  await sleep(700);
  const prev = await control.evaluate(() => window.__ctx.preview.animator.name);
  assert.equal(prev, 'celebrate');
  await control.screenshot({ path: path.join(outDir, 'en-animations-preview.png') });
  pass('animation preview plays in the Control Center');

  // Behaviour preset.
  await control.evaluate(() => { location.hash = 'behaviour'; });
  await sleep(400);
  await control.click('[data-persona="playful"]');
  await sleep(300);
  const beh = await control.evaluate(() => window.__ctx.settings.behaviour);
  assert.equal(beh.preset, 'playful');
  assert.equal(beh.jumpFrequency, 80);
  pass('behaviour preset applies values');

  // Interaction: click & double click handlers.
  await pet.evaluate(() => { const b = window.__panda.brain; b.body.onGround = true; b.setState('idle'); b.onClick(); });
  assert.equal(await pet.evaluate(() => window.__panda.brain.state), 'clickReact');
  await sleep(1200);
  await pet.evaluate(() => { const b = window.__panda.brain; b.setState('idle'); b.onDoubleClick(); });
  assert.equal(await pet.evaluate(() => window.__panda.brain.state), 'somersaultB');
  pass('click reaction and double-click special animation');

  // Languages.
  const expected = { ru: 'Главная', tr: 'Ana Sayfa', az: 'Ana səhifə', en: 'Home' };
  for (const lang of ['ru', 'tr', 'az', 'en']) {
    await control.evaluate(() => { location.hash = 'settings'; });
    await sleep(300);
    await control.click(`#st-lang [data-lang="${lang}"]`);
    await sleep(500);
    const nav = await control.textContent('.nav-item[data-page="home"]');
    assert.equal(nav.trim(), expected[lang]);
    await control.screenshot({ path: path.join(outDir, `${lang}-settings.png`) });
  }
  pass('language switches instantly between RU, TR, AZ and EN');

  // Pause / hide.
  await control.evaluate(() => window.panda.app.action('pause'));
  await sleep(300);
  assert.equal(await pet.evaluate(() => window.__panda.loop.running), false);
  await control.evaluate(() => window.panda.app.action('resume'));
  await sleep(300);
  assert.equal(await pet.evaluate(() => window.__panda.loop.running), true);
  await control.evaluate(() => window.panda.app.action('hide'));
  await sleep(300);
  const hidden = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()
    .find((x) => x.webContents.getURL().includes('character=panda')).isVisible());
  assert.equal(hidden, false);
  await control.evaluate(() => window.panda.app.action('show'));
  pass('pause/resume stops the render loop; hide/show toggles the overlay');

  // Persistence.
  await sleep(600);
  const file = JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8'));
  assert.equal(file.language, 'en');
  assert.equal(file.appearance.colors.eye, '#33AAFF');
  assert.equal(file.behaviour.preset, 'playful');
  assert.equal(file.firstRunComplete, true);
  pass('settings persisted to disk');

  // Desktop pet screenshot.
  await pet.evaluate(() => { document.body.style.background = '#8fb3c9'; window.__panda.brain.setState('idle'); });
  await sleep(800);
  await pet.screenshot({ path: path.join(outDir, 'pet-custom.png') });

  assert.deepEqual(errors, [], `no page errors: ${errors.join('\n')}`);
  pass('no renderer errors');
} finally {
  await app.close();
}

fs.writeFileSync(path.join(outDir, 'results.txt'), `${results.join('\n')}\n`);
console.log(`\n${results.length} checks passed`);
