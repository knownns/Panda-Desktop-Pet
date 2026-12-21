'use strict';

/**
 * Focus timer (Pomodoro) and reminders, kept in the main process so they work
 * while the Control Center is closed. The panda announces phase changes and
 * reminders in its speech bubble; system notifications are optional.
 */
const { ipcMain } = require('electron');

function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function setupFocus({ store, t, notify, sendToPet, broadcast, isPetActive, isFullscreen, onWorkDone, testMode }) {
  const settings = () => store.get();
  const state = { phase: 'idle', endsAt: 0, remaining: 0, paused: false, cycle: 0, total: 0 };
  const last = { water: Date.now(), eyes: Date.now(), stretch: Date.now() };

  const snapshot = () => ({
    ...state,
    remaining: state.phase === 'idle' ? 0 : state.paused ? state.remaining : Math.max(0, state.endsAt - Date.now())
  });
  const push = () => broadcast('focus:state', snapshot());

  function begin(phase) {
    const f = settings().focus;
    const minutes = phase === 'work' ? f.work : phase === 'long' ? f.longBreak : f.shortBreak;
    state.phase = phase;
    state.total = minutes * 60000;
    state.endsAt = Date.now() + state.total;
    state.remaining = state.total;
    state.paused = false;
    push();
  }

  function stop() {
    state.phase = 'idle';
    state.paused = false;
    state.endsAt = 0;
    state.remaining = 0;
    push();
  }

  function announce(textKey, notifyKey, action) {
    const text = t(textKey);
    sendToPet({ type: 'aiSay', text });
    if (action) sendToPet({ type: 'play', name: action, fromChat: true });
    notify(notifyKey ? `${notifyKey}Title` : 'focus.title', notifyKey ? `${notifyKey}Body` : textKey, 'notifications');
  }

  function complete() {
    const f = settings().focus;
    if (state.phase === 'work') {
      state.cycle += 1;
      if (onWorkDone) onWorkDone(state.cycle);
      const long = state.cycle % f.longEvery === 0;
      announce(long ? 'focus.longBreakNow' : 'focus.breakNow', 'focus.notifyBreak', 'stretch');
      if (f.autoBreak) begin(long ? 'long' : 'short');
      else stop();
    } else if (state.phase === 'short' || state.phase === 'long') {
      announce('focus.backToWork', 'focus.notifyWork', 'wave');
      stop();
    }
  }

  function fireReminder(kind, text) {
    if (!isPetActive() || isFullscreen()) return false;
    const line = text || t(`reminders.say.${kind}`);
    sendToPet({ type: 'aiSay', text: line });
    sendToPet({ type: 'play', name: kind === 'stretch' ? 'stretch' : 'wave', fromChat: true, soft: true });
    notify('reminders.title', null, 'notifications', line);
    return true;
  }

  const timer = setInterval(() => {
    const now = Date.now();
    if (state.phase !== 'idle' && !state.paused && now >= state.endsAt) complete();
    else if (state.phase !== 'idle' && !state.paused && Math.floor(now / 1000) % 15 === 0) push();

    const r = settings().reminders;
    for (const kind of ['water', 'eyes', 'stretch']) {
      if (!r[kind]) { last[kind] = now; continue; }
      if (now - last[kind] >= r[`${kind}Every`] * 60000) {
        // Never interrupt a focus session with a stretch break; eyes/water are short and still useful.
        if (kind === 'stretch' && state.phase === 'work') continue;
        if (fireReminder(kind)) last[kind] = now;
      }
    }
    const d = new Date(now);
    const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const today = dayKey(d);
    let changed = false;
    const custom = r.custom.map((c) => {
      if (!c.enabled || c.time !== hhmm || c.lastFired === today) return c;
      fireReminder('custom', c.text);
      changed = true;
      return { ...c, lastFired: today, enabled: c.repeat === 'once' ? false : c.enabled };
    });
    if (changed) store.update({ reminders: { custom } });
  }, 1000);

  ipcMain.handle('focus:get', () => snapshot());
  ipcMain.handle('focus:start', () => { begin('work'); return snapshot(); });
  ipcMain.handle('focus:break', () => { begin('short'); return snapshot(); });
  ipcMain.handle('focus:stop', () => { stop(); return snapshot(); });
  ipcMain.handle('focus:pause', () => {
    if (state.phase !== 'idle' && !state.paused) {
      state.remaining = Math.max(0, state.endsAt - Date.now());
      state.paused = true;
      push();
    }
    return snapshot();
  });
  ipcMain.handle('focus:resume', () => {
    if (state.phase !== 'idle' && state.paused) {
      state.endsAt = Date.now() + state.remaining;
      state.paused = false;
      push();
    }
    return snapshot();
  });
  ipcMain.handle('focus:skip', () => {
    if (state.phase !== 'idle') complete();
    return snapshot();
  });
  ipcMain.handle('reminders:test', (_e, kind) => fireReminder(kind || 'water'));
  if (testMode) {
    ipcMain.handle('test:focusFinish', () => {
      state.endsAt = Date.now() - 1;
      state.paused = false;
      return true;
    });
  }

  return {
    isFocusing: () => state.phase === 'work' && !state.paused,
    snapshot,
    dispose() { clearInterval(timer); }
  };
}

module.exports = { setupFocus };
