import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { IdentityManager, validateName } = require('../../src/main/identity.js');
const { parseCommand, extractName, isRenameRequest, extractRemember } = require('../../src/main/ai/commands.js');
const { guardText, parseTags, StreamFilter, buildSystemPrompt } = require('../../src/main/ai/persona.js');
const { ChatMemory } = require('../../src/main/ai/memory.js');
const { contextAction } = require('../../src/main/ai/chat.js');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'panda-ai-'));

test('identity: unnamed by default, name persists, survives reload', () => {
  const dir = tmp();
  const id = new IdentityManager(dir);
  assert.equal(id.get().named, false);
  assert.equal(id.get().characterType, 'panda');
  assert.deepEqual(id.setName('  Miko  '), { ok: true, name: 'Miko' });
  const again = new IdentityManager(dir);
  assert.equal(again.get().name, 'Miko');
  assert.equal(again.get().named, true);
});

test('identity: tampered file cannot change the character type or inject bad names', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'identity.json'), JSON.stringify({ named: true, name: '<script>', characterType: 'human' }));
  const id = new IdentityManager(dir);
  assert.equal(id.get().characterType, 'panda');
  assert.equal(id.get().named, false);
  assert.equal(validateName('Ə'.repeat(30)).ok, false);
  assert.equal(validateName('Мико').ok, true);
  assert.equal(validateName('').error, 'empty');
});

test('commands: short commands in four languages', () => {
  assert.equal(parseCommand('tullan'), 'jump');
  assert.equal(parseCommand('Rəqs et!'), 'dance');
  assert.equal(parseCommand('zıpla'), 'jump');
  assert.equal(parseCommand('dans et'), 'dance');
  assert.equal(parseCommand('прыгни'), 'jump');
  assert.equal(parseCommand('сделай сальто назад'), 'backflip');
  assert.equal(parseCommand('please sit'), 'sit');
  assert.equal(parseCommand('geri mayallaq at'), 'backflip');
  assert.equal(parseCommand('Do you like to jump around when you are happy?'), null);
  assert.equal(parseCommand('what is the weather'), null);
});

test('naming: names from sentences and bare names', () => {
  assert.equal(extractName('Sənin adın Miko olsun'), 'Miko');
  assert.equal(extractName('adın "Bambi" olsun'), 'Bambi');
  assert.equal(extractName('Your name is Luna'), 'Luna');
  assert.equal(extractName('Тебя зовут Пушок'), 'Пушок');
  assert.equal(extractName('miko'), 'Miko');
  assert.ok(isRenameRequest('Sənin adın Toto olsun'));
  assert.ok(!isRenameRequest('necəsən?'));
  assert.equal(extractRemember('Yadda saxla: çayı şəkərsiz içirəm'), 'çayı şəkərsiz içirəm');
  assert.equal(extractRemember('remember that my cat is called Tom'), 'my cat is called Tom');
});

test('persona: identity guard replaces out-of-character sentences', () => {
  const g = guardText('As an AI language model, I cannot eat. But I like you!', 'Miko', 'en');
  assert.ok(g.replaced);
  assert.match(g.text, /Miko/);
  assert.ok(!/language model/i.test(g.text));
  for (const bad of ['Mən ChatGPT-yəm.', 'Я языковая модель.', 'Ben bir yapay zeka asistanıyım.', 'I am Simon Ghost Riley.', 'I run on Ollama with llama3.']) {
    assert.ok(guardText(bad, 'Miko', 'az').replaced, bad);
  }
  assert.ok(!guardText('Bambuk çox dadlıdır!', 'Miko', 'az').replaced);
  const p = buildSystemPrompt({ name: 'Miko', personality: { style: 'witty' } }, 'az');
  assert.match(p, /You are Miko/);
  assert.match(p, /Azerbaijani/);
});

test('persona: tags parsed and hidden; stream filter never leaks', () => {
  const r = parseTags('Salam! [emotion:happy] [action:dance]');
  assert.equal(r.clean, 'Salam!');
  assert.equal(r.emotion, 'happy');
  assert.equal(r.action, 'dance');
  const f = new StreamFilter('Miko', 'en');
  const out = [];
  for (const tok of ['<think>plan</think>Hi', '! I am Chat', 'GPT by Open', 'AI. Bamboo ', 'time! [emo', 'tion:excited]']) {
    const o = f.push(tok);
    if (o) out.push(o);
  }
  const tail = f.flush();
  if (tail) out.push(tail);
  const all = out.join(' ');
  assert.ok(!/ChatGPT|OpenAI|think|emotion/.test(all), all);
  assert.match(all, /Miko/);
  assert.equal(f.emotion, 'excited');
});

test('memory: new chat has an independent context, history and facts are kept', () => {
  const m = new ChatMemory(tmp());
  const a = m.current();
  m.add(a.id, 'user', 'Mənim itim var');
  m.add(a.id, 'assistant', 'Əla!');
  m.remember('itin adı Rex');
  const b = m.newChat();
  assert.notEqual(a.id, b.id);
  assert.deepEqual(m.context(b.id), []);
  m.add(b.id, 'user', 'Salam');
  assert.equal(m.context(b.id).length, 1);
  assert.equal(m.list().length, 2);
  assert.equal(m.context(a.id).length, 2);
  assert.equal(m.facts()[0].text, 'itin adı Rex');
  assert.equal(m.newChat().id, m.newChat().id, 'an empty chat is reused');
  m.select(a.id);
  assert.equal(m.current().id, a.id);
});

test('context-aware animations from the message', () => {
  assert.equal(contextAction('Salam, necəsən?'), 'wave');
  assert.equal(contextAction('Hello there'), 'wave');
  assert.equal(contextAction('görüşərik!'), 'wave');
  assert.equal(contextAction('hahaha çox gülməli'), 'laugh');
  assert.equal(contextAction('bir az dincəl'), 'sit');
  assert.equal(contextAction('Great news, I passed!'), 'celebrate');
  assert.equal(contextAction('mənə bax'), 'lookAtUser');
  assert.equal(contextAction('bu gün hava necədir'), null);
});
