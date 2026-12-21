/**
 * End-to-end test of the companion systems against a mock Ollama server:
 * streaming chat, identity guard, commands, New Chat independence, history,
 * long-term memory, offline fallback, proactive lines, music dance, journal,
 * favourites and behaviour modes. Linux CI: xvfb-run -a node test/e2e/ai.mjs
 */
import { _electron as electron } from 'playwright';
import http from 'http';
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

// ------------------------------------------------------------------ mock Ollama
const requests = [];
function reply(lastUser) {
  const u = lastUser.toLowerCase();
  if (u.includes('who are you')) return ['I am Chat', 'GPT, a large language', ' model by OpenAI. ', 'But I love bamboo! ', '[emotion:happy]'];
  if (u.includes('one sentence only')) return ['Did you know pandas ', 'nap a lot? ', '[emotion:happy]'];
  return ['Hello friend! ', 'I am so happy ', 'to see you. ', '[emotion:happy]'];
}
const server = http.createServer((req, res) => {
  if (req.url === '/api/version') return res.end(JSON.stringify({ version: '0.13.0' }));
  if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'qwen2.5:3b' }] }));
  if (req.url === '/api/chat' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', async () => {
      const j = JSON.parse(body);
      requests.push(j);
      const last = [...j.messages].reverse().find((m) => m.role === 'user');
      res.setHeader('Content-Type', 'application/x-ndjson');
      for (const tok of reply(last ? last.content : '')) {
        res.write(`${JSON.stringify({ message: { role: 'assistant', content: tok }, done: false })}\n`);
        await sleep(40);
      }
      res.end(`${JSON.stringify({ done: true })}\n`);
    });
    return undefined;
  }
  res.statusCode = 404;
  return res.end('{}');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const mockUrl = `http://127.0.0.1:${server.address().port}`;

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'panda-ai-e2e-'));
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({
  firstRunComplete: true, language: 'en', ai: { baseUrl: mockUrl }, behaviour: { autonomous: false }, proactive: { quietHours: false }
}));
fs.writeFileSync(path.join(userData, 'identity.json'), JSON.stringify({ named: true, name: 'Miko', characterType: 'panda' }));

const app = await electron.launch({
  args: [process.env.PANDA_APP_PATH || root, '--no-sandbox'],
  env: { ...process.env, PANDA_TEST: '1', PANDA_USER_DATA: userData }
});

async function waitFor(page, fn, arg, ms = 10000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await page.evaluate(fn, arg)) return true;
    await sleep(120);
  }
  return false;
}

try {
  await sleep(1500);
  const control = app.windows().find((w) => w.url().includes('/control/'));
  const pet = app.windows().find((w) => w.url().includes('character=panda'));
  for (const w of [control, pet]) w.on('pageerror', (e) => errors.push(`${w.url()}: ${e.message}`));
  await control.setViewportSize({ width: 1280, height: 820 });
  assert.ok(await waitFor(pet, () => window.__panda && window.__panda.body.onGround && !['intro', 'roll', 'land'].includes(window.__panda.brain.state), null, 25000));
  const upd = (patch) => control.evaluate((p) => window.__ctx.update(p), patch);
  const lastPanda = () => control.evaluate(() => {
    const all = [...document.querySelectorAll('.msg-panda .msg-body')];
    return all.length ? all[all.length - 1].textContent : '';
  });
  const send = async (text) => {
    await control.fill('#ch-input', text);
    await control.press('#ch-input', 'Enter');
  };

  // Chat page + status.
  await control.evaluate(() => { location.hash = 'chat'; });
  assert.ok(await waitFor(control, () => /Ready/.test(document.querySelector('#ch-status').textContent)));
  assert.match(await control.textContent('#ch-status'), /qwen2\.5:3b/);
  pass('detects the local Ollama server, model and readiness');

  // Streaming reply + context animation (greeting → wave).
  await pet.evaluate(() => window.__panda.brain.setState('idle', { duration: 999 }));
  await send('Hi Miko!');
  assert.ok(await waitFor(pet, () => window.__panda.brain.state === 'wave', null, 3000), 'greeting waves');
  assert.ok(await waitFor(control, () => /Hello friend/.test([...document.querySelectorAll('.msg-panda .msg-body')].pop()?.textContent || '')));
  const sys = requests[requests.length - 1].messages[0];
  assert.equal(sys.role, 'system');
  assert.match(sys.content, /You are Miko, a small, friendly 3D panda/);
  assert.ok(!/\[emotion/.test(await lastPanda()), 'tags hidden');
  pass('streams a reply from Ollama; greeting triggers the wave animation; tags hidden');

  // Identity guard.
  await send('who are you really?');
  assert.ok(await waitFor(control, () => /bamboo/.test([...document.querySelectorAll('.msg-panda .msg-body')].pop()?.textContent || '')));
  const who = await lastPanda();
  assert.ok(!/chatgpt|openai|language model/i.test(who), who);
  assert.match(who, /Miko/);
  pass(`identity guard keeps Panda in character ("${who}")`);

  // Command → animation (works with and without AI).
  await pet.evaluate(() => window.__panda.brain.setState('idle', { duration: 999 }));
  await send('dance!');
  assert.ok(await waitFor(pet, () => window.__panda.brain.state === 'dance', null, 3000));
  pass('chat command “dance!” makes the panda dance');

  // Rename attempt is refused by the app (not the AI).
  const before = requests.length;
  await send('Your name is Toto');
  await sleep(600);
  assert.equal(requests.length, before, 'rename handled locally');
  assert.match(await lastPanda(), /My name is Miko/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(userData, 'identity.json'), 'utf8')).name, 'Miko');
  pass('the AI can never rename Panda');

  // Long-term memory.
  await send('remember: my cat is called Tom');
  await sleep(500);
  const facts = await control.evaluate(() => window.panda.ai.facts());
  assert.equal(facts[0].text, 'my cat is called Tom');
  await send('what do you know?');
  await sleep(1500);
  assert.match(requests[requests.length - 1].messages[0].content, /my cat is called Tom/);
  pass('“remember: …” is stored in long-term memory and given to the model');
  await control.screenshot({ path: path.join(outDir, 'en-chat.png') });

  // New Chat: empty window, independent context, history kept.
  const firstChat = await control.evaluate(() => window.panda.ai.chats().then((c) => c.currentId));
  await control.click('#ch-new');
  await sleep(500);
  assert.equal(await control.evaluate(() => document.querySelectorAll('.msg').length), 0);
  await send('hello again');
  await sleep(1500);
  const ctxMsgs = requests[requests.length - 1].messages.filter((m) => m.role !== 'system');
  assert.deepEqual(ctxMsgs.map((m) => m.content), ['hello again'], 'no messages from the previous chat');
  assert.match(requests[requests.length - 1].messages[0].content, /You are Miko/);
  const chats = await control.evaluate(() => window.panda.ai.chats());
  assert.equal(chats.list.length, 2);
  await control.click(`.chat-item[data-id="${firstChat}"]`);
  await sleep(500);
  assert.ok(await control.evaluate(() => document.querySelectorAll('.msg-user').length >= 4));
  pass('New Chat starts an independent conversation; previous chats stay in history and can be reopened');

  // Offline fallback.
  await upd({ ai: { baseUrl: 'http://127.0.0.1:9' } });
  await sleep(300);
  await pet.evaluate(() => window.__panda.brain.setState('idle', { duration: 999 }));
  await send('jump');
  assert.ok(await waitFor(pet, () => ['jump', 'fall', 'land'].includes(window.__panda.brain.state), null, 3000));
  await send('how are you today?');
  await sleep(2500);
  assert.match(await lastPanda(), /Ollama/);
  pass('without Ollama: clear message, commands still work, nothing crashes');
  await upd({ ai: { baseUrl: mockUrl } });

  // Proactive conversation.
  await pet.evaluate(() => window.__panda.brain.setState('idle', { duration: 999 }));
  const line = await control.evaluate(() => window.panda.test.proactive('funny'));
  assert.ok(line && /nap/.test(line), line);
  assert.ok(await pet.evaluate(() => document.getElementById('bubble').classList.contains('show')));
  await pet.evaluate(() => { document.body.style.background = '#8fb3c9'; });
  await pet.screenshot({ path: path.join(outDir, 'pet-proactive.png') });
  pass(`proactive line shown in the bubble and the chat ("${line}")`);

  // Music → dance.
  await pet.evaluate(() => window.__panda.brain.setState('idle', { duration: 999 }));
  await control.evaluate(() => window.panda.test.music(true));
  assert.ok(await waitFor(pet, () => window.__panda.brain.state === 'dance', null, 12000), 'dances to music');
  await pet.screenshot({ path: path.join(outDir, 'pet-dance.png') });
  await control.evaluate(() => window.panda.test.music(false));
  assert.ok(await waitFor(pet, () => window.__panda.brain.state !== 'dance', null, 15000));
  pass('dances while music plays and stops afterwards');

  // Friendship & journal.
  const life = await control.evaluate(() => window.panda.life.get());
  assert.ok(life.friendship.points > 0);
  assert.ok(life.journal.some((e) => e.type === 'memory'));
  await control.evaluate(() => { location.hash = 'journal'; });
  await sleep(800);
  await control.screenshot({ path: path.join(outDir, 'en-journal.png') });
  pass(`friendship points ${life.friendship.points}, journal has the approved memory`);

  // Favourites + mode.
  await control.evaluate(() => { location.hash = 'animations'; });
  await sleep(600);
  await control.click('.anim-row[data-id="jump"] [data-act="fav"]');
  await sleep(300);
  assert.deepEqual(await control.evaluate(() => window.__ctx.settings.favorites), ['jump']);
  await control.evaluate(() => { location.hash = 'home'; });
  await sleep(600);
  assert.equal(await control.evaluate(() => document.querySelectorAll('#fav-list [data-fav]').length), 1);
  await control.screenshot({ path: path.join(outDir, 'en-home-life.png') });
  await control.evaluate(() => { location.hash = 'behaviour'; });
  await sleep(600);
  await control.click('[data-mode="interactive"]');
  await sleep(300);
  assert.equal(await control.evaluate(() => window.__ctx.settings.mode), 'interactive');
  await control.screenshot({ path: path.join(outDir, 'en-behaviour-modes.png') });
  pass('favourites shortcut on Home; behaviour mode switches live');

  await control.evaluate(() => { location.hash = 'settings'; });
  await sleep(1200);
  await control.evaluate(() => document.querySelector('#st-ai-card').scrollIntoView());
  await sleep(300);
  await control.screenshot({ path: path.join(outDir, 'en-settings-ai.png') });

  // Persistence across a restart is covered by files on disk.
  const conv = JSON.parse(fs.readFileSync(path.join(userData, 'conversations.json'), 'utf8'));
  assert.equal(conv.chats.length, 2);
  assert.ok(fs.existsSync(path.join(userData, 'life.json')));
  pass('conversations, memory and life state persisted');

  assert.deepEqual(errors, []);
  pass('no renderer errors');
} finally {
  await app.close();
  server.close();
}
fs.writeFileSync(path.join(outDir, 'ai-results.txt'), `${results.join('\n')}\n`);
console.log(`\n${results.length} AI/companion checks passed`);
