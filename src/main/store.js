'use strict';

const fs = require('fs');
const path = require('path');
const { createDefaults, SETTINGS_VERSION, catalog } = require('./defaults');

const HEX = /^#[0-9a-fA-F]{6}$/;

// Numeric ranges, keyed by dotted path. Values outside are clamped.
const RANGES = {
  'appearance.size': [0.5, 1.8],
  'appearance.colors.tintStrength': [0, 1],
  'animationGlobal.movementSpeed': [0.3, 2.5],
  'animationGlobal.jumpIntensity': [0.3, 2],
  'behaviour.walkSpeed': [0.3, 2.5],
  'behaviour.runSpeed': [0.3, 2.5],
  'behaviour.jumpFrequency': [0, 100],
  'behaviour.randomMovementFrequency': [0, 100],
  'behaviour.sleepFrequency': [0, 100],
  'behaviour.idleDuration': [1, 30],
  'behaviour.mouseSensitivity': [0, 100],
  'behaviour.reactionIntensity': [0, 100],
  'system.fpsLimit': [15, 240],
  'fun.speechFrequency': [0, 100],
  'fun.catchChance': [5, 100],
  'fun.carryDuration': [2, 10],
  'fun.hungerHours': [0.5, 12],
  'pet.lastFedAt': [0, 8.64e15],
  'ai.temperature': [0, 1.5],
  'proactive.frequency': [0, 100],
  'proactive.quietStart': [0, 23],
  'proactive.quietEnd': [0, 23],
  'proactive.maxPerDay': [0, 30],
  'desktop.avoidLeft': [0, 800],
  'desktop.avoidRight': [0, 800],
  'fun.musicSensitivity': [0, 100],
  'companion.duoFrequency': [0, 100],
  'focus.work': [5, 120],
  'focus.shortBreak': [1, 30],
  'focus.longBreak': [5, 60],
  'focus.longEvery': [2, 8],
  'reminders.waterEvery': [10, 240],
  'reminders.eyesEvery': [10, 120],
  'reminders.stretchEvery': [15, 240],
  'games.catchBest': [0, 1e6],
  'games.memoryBest': [0, 1e6],
  'games.reactionBest': [0, 1e6],
  'games.ballBest': [0, 1e6]
};

const ENUMS = {
  language: catalog.languages.map((l) => l.code),
  theme: ['system', 'light', 'dark'],
  'appearance.preset': ['classic', 'snow', 'dark', 'cream', 'pastel', 'custom'],
  'behaviour.preset': ['calm', 'normal', 'playful', 'custom'],
  'system.startDisplay': ['primary', 'cursor'],
  'system.renderQuality': ['low', 'medium', 'high'],
  mode: ['balanced', 'autonomous', 'interactive']
};

const ANIMATION_IDS = new Set(catalog.animations.map((a) => a.id));

// Array-valued settings are validated item by item.
const ARRAYS = {
  'reminders.custom': (arr) => arr
    .filter((r) => r && typeof r.text === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.time || ''))
    .slice(0, 30)
    .map((r) => ({
      id: String(r.id || Math.random().toString(36).slice(2)).slice(0, 40),
      text: r.text.trim().slice(0, 120),
      time: r.time,
      repeat: r.repeat === 'once' ? 'once' : 'daily',
      enabled: r.enabled !== false,
      lastFired: typeof r.lastFired === 'string' ? r.lastFired.slice(0, 20) : ''
    })),
  favorites: (arr) => [...new Set(arr.filter((id) => typeof id === 'string' && ANIMATION_IDS.has(id)))],
  animPresets: (arr) => arr
    .filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string' && p.enabled && typeof p.enabled === 'object')
    .slice(0, 20)
    .map((p) => ({
      id: p.id.slice(0, 40),
      name: p.name.trim().slice(0, 40) || 'Preset',
      enabled: Object.fromEntries(Object.entries(p.enabled).filter(([k, v]) => ANIMATION_IDS.has(k) && typeof v === 'boolean'))
    }))
};

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Recursively sanitizes `input` against the shape of `template`.
 * Unknown keys are dropped, wrong types fall back to the template value.
 */
function sanitize(template, input, prefix = '') {
  if (Array.isArray(template)) {
    const fn = ARRAYS[prefix];
    return Array.isArray(input) && fn ? fn(input) : template.slice();
  }
  if (isPlainObject(template)) {
    const src = isPlainObject(input) ? input : {};
    const out = {};
    for (const key of Object.keys(template)) {
      out[key] = sanitize(template[key], src[key], prefix ? `${prefix}.${key}` : key);
    }
    return out;
  }
  if (typeof template === 'number') {
    let n = typeof input === 'number' && Number.isFinite(input) ? input : template;
    const range = RANGES[prefix] || (prefix.endsWith('.frequency') ? [0, 100] : null);
    if (range) n = Math.min(range[1], Math.max(range[0], n));
    return n;
  }
  if (typeof template === 'string') {
    if (typeof input !== 'string') return template;
    if (HEX.test(template)) return HEX.test(input) ? input.toUpperCase() : template;
    if (ENUMS[prefix]) return ENUMS[prefix].includes(input) ? input : template;
    return input;
  }
  if (typeof template === 'boolean') {
    return typeof input === 'boolean' ? input : template;
  }
  return template;
}

function deepMerge(target, patch) {
  if (!isPlainObject(patch)) return target;
  const out = { ...target };
  for (const [k, v] of Object.entries(patch)) {
    out[k] = isPlainObject(v) && isPlainObject(target[k]) ? deepMerge(target[k], v) : v;
  }
  return out;
}

function collectChangedKeys(a, b, prefix = '', acc = []) {
  if (isPlainObject(a) && isPlainObject(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      collectChangedKeys(a[k], b[k], prefix ? `${prefix}.${k}` : k, acc);
    }
  } else if (Array.isArray(a) && Array.isArray(b)) {
    if (JSON.stringify(a) !== JSON.stringify(b)) acc.push(prefix);
  } else if (a !== b) {
    acc.push(prefix);
  }
  return acc;
}

class SettingsStore {
  constructor(dir, { debounceMs = 250 } = {}) {
    this.file = path.join(dir, 'settings.json');
    this.dir = dir;
    this.debounceMs = debounceMs;
    this.timer = null;
    this.listeners = new Set();
    this.lastError = null;
    this.data = this.load();
  }

  load() {
    const defaults = createDefaults();
    try {
      const raw = fs.readFileSync(this.file, 'utf8');
      const parsed = JSON.parse(raw);
      const clean = sanitize(defaults, parsed);
      clean.version = SETTINGS_VERSION;
      return clean;
    } catch (err) {
      if (err.code !== 'ENOENT') {
        this.lastError = 'loadFailed';
        try { fs.copyFileSync(this.file, `${this.file}.corrupt`); } catch { /* ignore */ }
      }
      return defaults;
    }
  }

  get() {
    return this.data;
  }

  update(patch) {
    const before = this.data;
    const merged = deepMerge(before, patch);
    const next = sanitize(createDefaults(), merged);
    next.version = SETTINGS_VERSION;
    const changed = collectChangedKeys(before, next);
    if (changed.length === 0) return { settings: this.data, changed };
    this.data = next;
    this.scheduleSave();
    for (const fn of this.listeners) fn(this.data, changed);
    return { settings: this.data, changed };
  }

  reset(keep = ['firstRunComplete', 'language']) {
    const defaults = createDefaults();
    const patch = {};
    for (const k of keep) patch[k] = this.data[k];
    const before = this.data;
    this.data = sanitize(defaults, deepMerge(defaults, patch));
    const changed = collectChangedKeys(before, this.data);
    this.scheduleSave();
    for (const fn of this.listeners) fn(this.data, changed);
    return { settings: this.data, changed };
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  scheduleSave() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.saveNow(), this.debounceMs);
  }

  saveNow() {
    clearTimeout(this.timer);
    this.timer = null;
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
      fs.renameSync(tmp, this.file);
      this.lastError = null;
      return true;
    } catch (err) {
      this.lastError = 'saveFailed';
      return false;
    }
  }
}

module.exports = { SettingsStore, sanitize, deepMerge, collectChangedKeys };
