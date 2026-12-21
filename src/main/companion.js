'use strict';

/**
 * Wires the companion systems into the main process: identity, AI chat (Ollama),
 * conversations, mood, friendship, journal, proactive conversation and music.
 * Everything here is optional and driven by settings.
 */
const { ipcMain, powerMonitor } = require('electron');
const { IdentityManager } = require('./identity');
const { OllamaClient, RECOMMENDED_MODELS } = require('./ai/ollama');
const { ChatMemory } = require('./ai/memory');
const { ChatService } = require('./ai/chat');
const { LifeState, dayKey } = require('./life');
const { createAudioMeter, MusicDetector } = require('./audio');

const PET_EVENTS = {
  feed: { mood: 'feed', friend: 'feed', stat: 'meals', milestone: 'firstMeal' },
  click: { mood: 'click', friend: 'click', stat: 'clicks' },
  play: { mood: 'play', friend: 'play' },
  caught: { mood: 'play', friend: 'play', milestone: 'firstCatch' },
  dragged: { mood: 'dragged', friend: 'pet' },
  surprise: { mood: 'surprise' },
  slept: { mood: 'slept' },
  dance: { mood: 'music', friend: 'music', stat: 'dances', milestone: 'firstDance' },
  windowTop: { mood: 'windowTop', milestone: 'firstWindow' },
  jump: { stat: 'jumps' },
  walk: { stat: 'walks' },
  hungry: { mood: 'hungry' },
  celebrate: { mood: 'celebrate' }
};

function inQuietHours(start, end, hour) {
  if (start === end) return false;
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

function setupCompanion({ app, store, t, locales, broadcast, sendToPet, sendToAllPets, sendToControl, isPetActive, isFullscreen, notify, isFocusing = () => false, testMode }) {
  const dir = app.getPath('userData');
  const settings = () => store.get();
  const identity = new IdentityManager(dir);
  const memory = new ChatMemory(dir);
  const life = new LifeState(dir);
  const ollama = new OllamaClient(() => ({ baseUrl: settings().ai.baseUrl, model: settings().ai.model }));
  identity.setLanguage(settings().language);

  const journal = (entry) => {
    const s = settings();
    if (!s.life.journal) return null;
    if (entry.auto && !s.life.autoJournal) return null;
    return life.addJournal(entry);
  };
  const milestones = new Set(life.journal().filter((e) => e.type === 'milestone').map((e) => e.key));
  const milestone = (key, params) => {
    if (milestones.has(key)) return;
    milestones.add(key);
    journal({ type: 'milestone', key, params, auto: true });
  };
  const onFriendship = (level) => {
    journal({ type: 'friendship', key: 'journal.friendshipLevel', params: { level }, auto: true });
    sendToPet({ type: 'play', name: 'celebrate', fromChat: true });
    sendToPet({ type: 'aiSay', text: t('life.levelUp', { level: t(`life.levels.${level}`) }) });
  };

  const chat = new ChatService({
    ollama,
    identity,
    memory,
    life,
    getSettings: settings,
    emit: (ev) => sendToControl('ai:event', ev),
    petCommand: (cmd) => sendToPet(cmd),
    t,
    onJournal: (e) => journal(e),
    onFriendship
  });

  // ------------------------------------------------------------------ change fan-out
  identity.onChange((id) => broadcast('identity:changed', id));
  life.onChange((snap) => broadcast('life:update', snap));
  store.onChange((next, changed) => {
    if (changed.includes('language')) identity.setLanguage(next.language);
    if (changed.some((k) => k.startsWith('ai.'))) chat.statusCache.at = 0;
    if (changed.includes('life.mood')) life.tickMood(next.life.mood);
  });

  // ------------------------------------------------------------------ IPC: identity
  ipcMain.handle('identity:get', () => identity.get());
  ipcMain.handle('identity:setName', (_e, name) => {
    const wasNamed = identity.get().named;
    const r = identity.setName(name);
    if (r.ok) {
      if (!wasNamed) {
        journal({ type: 'milestone', key: 'journal.named', params: { name: r.name } });
        const fr = life.interact('named', settings().life.friendship);
        if (fr.levelUp) onFriendship(fr.level);
      } else {
        journal({ type: 'milestone', key: 'journal.renamed', params: { name: r.name } });
      }
      sendToPet({ type: 'play', name: 'celebrate', fromChat: true });
      sendToPet({ type: 'aiSay', text: t('identity.thanks', { name: r.name }) });
      const c = memory.current();
      memory.add(c.id, 'assistant', t('identity.thanks', { name: r.name }));
      sendToControl('ai:event', { kind: 'refresh' });
    }
    return r;
  });
  ipcMain.handle('identity:setPersonality', (_e, style) => identity.setPersonality(style));

  // ------------------------------------------------------------------ IPC: AI chat
  ipcMain.handle('ai:status', (_e, force) => chat.status(!!force).catch(() => null));
  ipcMain.handle('ai:recommended', () => RECOMMENDED_MODELS);
  ipcMain.handle('ai:send', (_e, { text, chatId }) => {
    const p = chat.send(text, chatId);
    p.catch(() => {});
    return { ok: true };
  });
  ipcMain.on('ai:cancel', () => chat.cancel());
  ipcMain.handle('ai:startOllama', () => {
    const ok = ollama.start();
    chat.statusCache.at = 0;
    return ok;
  });
  ipcMain.handle('ai:chats', () => ({ list: memory.list(), currentId: memory.current().id }));
  ipcMain.handle('ai:chat', (_e, id) => memory.get(id));
  ipcMain.handle('ai:newChat', () => memory.newChat());
  ipcMain.handle('ai:selectChat', (_e, id) => memory.select(id));
  ipcMain.handle('ai:deleteChat', (_e, id) => {
    memory.remove(id);
    return memory.current();
  });
  ipcMain.handle('ai:facts', () => memory.facts());
  ipcMain.handle('ai:forget', (_e, id) => memory.forget(id));
  ipcMain.handle('ai:clearConversations', () => {
    const facts = memory.facts();
    memory.clearAll();
    for (const f of facts) memory.remember(f.text); // long-term memory is kept
    return memory.current();
  });

  // ------------------------------------------------------------------ IPC: life
  ipcMain.handle('life:get', () => ({ ...life.snapshot(), journal: life.journal() }));
  ipcMain.handle('life:deleteJournal', (_e, id) => life.deleteJournal(id));
  ipcMain.handle('life:clearJournal', () => life.clearJournal());
  ipcMain.handle('life:resetFriendship', () => life.resetFriendship());
  ipcMain.handle('life:addMilestone', (_e, { key, params }) => {
    if (!/^journal\.[a-zA-Z]+$/.test(String(key))) return null;
    return journal({ type: 'milestone', key, params: params || {}, auto: true });
  });
  ipcMain.handle('life:saveMoment', (_e, text) => journal({ type: 'moment', key: 'journal.moment', text: String(text).slice(0, 500) }));

  ipcMain.on('pet:event', (_e, name) => {
    const s = settings();
    const ev = PET_EVENTS[name];
    if (!ev) return;
    if (ev.mood) life.moodEvent(ev.mood, s.life.mood);
    if (ev.stat) life.count(ev.stat);
    if (ev.friend) {
      const fr = life.interact(ev.friend, s.life.friendship);
      if (fr.levelUp) onFriendship(fr.level);
    }
    if (ev.milestone) milestone(`journal.${ev.milestone}`);
  });

  // ------------------------------------------------------------------ mood & daily routine tick
  const moodTimer = setInterval(() => {
    const s = settings();
    life.tickMood(s.life.mood);
    life.count('__tick');
    const summary = life.takeDailySummary();
    if (summary) journal({ type: 'activity', key: 'journal.daily', params: summary, auto: true });
  }, 60000);
  life.tickMood(settings().life.mood);

  // ------------------------------------------------------------------ proactive conversation
  let lastIdle = 0;
  let busy = false;
  const localLine = (kind) => {
    const lang = settings().language;
    const pool = (locales[lang].proactive && locales[lang].proactive[kind]) || locales.en.proactive[kind] || [];
    const name = identity.get().name || 'Panda';
    const fresh = pool.filter((l) => !life.isRecent(l.replace('{name}', name)));
    const list = fresh.length ? fresh : pool;
    return list.length ? list[Math.floor(Math.random() * list.length)].replace('{name}', name) : null;
  };

  async function proactive(kind, { force = false } = {}) {
    const s = settings();
    if (busy) return null;
    if (!force) {
      if (!s.proactive.enabled || s.proactive.dnd || !identity.get().named) return null;
      if (s.proactive.quietHours && inQuietHours(s.proactive.quietStart, s.proactive.quietEnd, new Date().getHours())) return null;
      if (!isPetActive() || isFullscreen() || isFocusing()) return null;
      if (!life.proactiveAllowedToday(s.proactive.maxPerDay)) return null;
    }
    busy = true;
    try {
      let line = await chat.proactiveLine(kind, life.data.proactive.recent);
      if (!line || life.isRecent(line)) line = localLine(kind);
      if (!line) return null;
      life.recordProactive(line);
      const c = memory.current();
      const msg = memory.add(c.id, 'assistant', line, { proactive: true });
      sendToControl('ai:event', { kind: 'proactive', chatId: c.id, message: msg, text: line });
      sendToPet({ type: 'aiSay', text: line, proactive: true });
      sendToPet({ type: 'play', name: kind === 'welcomeBack' || kind === 'hello' ? 'wave' : 'lookAtUser', fromChat: true, soft: true });
      return line;
    } finally {
      busy = false;
    }
  }

  const proactiveTimer = setInterval(() => {
    const s = settings();
    let idle = 0;
    try { idle = powerMonitor.getSystemIdleTime(); } catch { idle = 0; }
    const returned = lastIdle >= 300 && idle < 10;
    lastIdle = idle;
    if (returned && s.proactive.welcomeBack) {
      proactive('welcomeBack');
      return;
    }
    if (s.mode === 'interactive') return;
    if (idle > 120) return; // nobody at the computer
    const gapMin = (120 - (s.proactive.frequency / 100) * 105) * (s.mode === 'autonomous' ? 0.7 : 1);
    if (Date.now() - life.data.proactive.lastAt < gapMin * 60000) return;
    const kinds = ['hello', 'howAreYou', 'funny', 'topic'];
    proactive(kinds[Math.floor(Math.random() * kinds.length)]);
  }, 30000);

  // ------------------------------------------------------------------ music → dance
  const meter = createAudioMeter();
  const detector = new MusicDetector();
  let musicPlaying = false;
  let lastSent = 0;
  let lastSample = Date.now();
  let injected = null; // test hook
  const musicTimer = setInterval(() => {
    const s = settings();
    const now = Date.now();
    const dt = (now - lastSample) / 1000;
    lastSample = now;
    if (!s.fun.musicDance || !isPetActive() || isFullscreen() || (!meter.available && !injected)) {
      if (musicPlaying) {
        musicPlaying = false;
        detector.reset();
        sendToAllPets({ type: 'music', playing: false });
      }
      return;
    }
    const peak = injected ? injected() : meter.peak();
    const r = detector.push(peak, dt, s.fun.musicSensitivity, now / 1000);
    if (r.changed) {
      musicPlaying = r.playing;
      sendToAllPets({ type: 'music', playing: r.playing, bpm: r.bpm, level: r.level });
      if (r.playing) {
        const fr = life.interact('music', s.life.friendship);
        if (fr.levelUp) onFriendship(fr.level);
      }
    } else if (musicPlaying && now - lastSent > 150) {
      lastSent = now;
      sendToAllPets({ type: 'music', playing: true, bpm: r.bpm, level: r.level });
    }
  }, 50);

  ipcMain.handle('ai:proactiveNow', () => proactive(['hello', 'howAreYou', 'funny', 'topic'][Math.floor(Math.random() * 4)], { force: true }));

  if (testMode) {
    ipcMain.handle('test:proactive', (_e, kind) => proactive(kind || 'hello', { force: true }));
    ipcMain.handle('test:music', (_e, on) => {
      let phase = 0;
      injected = on ? () => { phase += 0.05; return 0.25 + 0.2 * Math.max(0, Math.sin(phase * 9)); } : () => 0;
      return true;
    });
    ipcMain.handle('test:lifeEvent', (_e, name) => ipcMain.emit('pet:event', {}, name));
  }

  return {
    identity,
    life,
    memory,
    chat,
    meterAvailable: meter.available,
    dispose() {
      clearInterval(moodTimer);
      clearInterval(proactiveTimer);
      clearInterval(musicTimer);
      meter.dispose();
      life.saveNow();
      memory.saveNow();
    },
    bootstrap: () => ({ identity: identity.get(), life: life.snapshot() })
  };
}

module.exports = { setupCompanion, inQuietHours, dayKey };
