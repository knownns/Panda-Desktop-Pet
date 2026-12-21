'use strict';

/**
 * Panda's simulated "life" state, persisted in life.json:
 *  - mood: a gradual, simulated character mood (not a claim of real feelings);
 *  - friendship: a level that reflects interaction history;
 *  - journal: user-visible entries (milestones, approved memories, activity);
 *  - proactive: bookkeeping for proactive messages (daily cap, no repeats).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MOODS = ['happy', 'curious', 'sleepy', 'excited', 'relaxed', 'surprised', 'playful', 'neutral'];

const FRIENDSHIP_LEVELS = [0, 30, 100, 250, 500, 1000]; // points needed for level 0..5
const POINTS = {
  chat: 2, feed: 3, click: 1, play: 3, named: 10, dailyVisit: 5, music: 1, pet: 1
};
const DAILY_POINT_CAP = 120;

// Event → mood nudges: joy, energy, curiosity, arousal (excitement), surprise flag.
const MOOD_EVENTS = {
  chat: { joy: 0.05, curiosity: 0.08, arousal: 0.05 },
  click: { joy: 0.04, arousal: 0.06 },
  feed: { joy: 0.15, energy: 0.12 },
  play: { joy: 0.1, energy: -0.05, arousal: 0.25 },
  dragged: { arousal: 0.15, surprise: true },
  surprise: { arousal: 0.2, surprise: true },
  slept: { energy: 0.45, arousal: -0.3 },
  music: { joy: 0.05, arousal: 0.12 },
  hungry: { joy: -0.08, energy: -0.05 },
  ignored: { joy: -0.03, curiosity: 0.05 },
  celebrate: { joy: 0.12, arousal: 0.2 },
  windowTop: { curiosity: 0.1, joy: 0.03 }
};

const clamp = (v) => Math.max(0, Math.min(1, v));

function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function levelFor(points) {
  let lvl = 0;
  FRIENDSHIP_LEVELS.forEach((need, i) => { if (points >= need) lvl = i; });
  return lvl;
}

/** Energy baseline follows a simple daily rhythm (sleepier late at night). */
function energyBaseline(hour) {
  if (hour >= 0 && hour < 6) return 0.2;
  if (hour < 9) return 0.5;
  if (hour < 13) return 0.75;
  if (hour < 15) return 0.55; // after-lunch dip
  if (hour < 20) return 0.7;
  if (hour < 23) return 0.45;
  return 0.3;
}

function deriveMood(m, now = Date.now()) {
  if (m.surpriseUntil && now < m.surpriseUntil) return 'surprised';
  if (m.energy < 0.25) return 'sleepy';
  if (m.joy > 0.78 && m.arousal > 0.55) return 'excited';
  if (m.joy > 0.6 && m.energy > 0.6 && m.arousal > 0.3) return 'playful';
  if (m.curiosity > 0.65) return 'curious';
  if (m.joy > 0.62) return 'happy';
  if (m.energy < 0.5 && m.joy >= 0.45) return 'relaxed';
  return 'neutral';
}

function defaults() {
  return {
    mood: { joy: 0.6, energy: 0.65, curiosity: 0.45, arousal: 0.2, surpriseUntil: 0, current: 'happy', updatedAt: Date.now() },
    friendship: { points: 0, level: 0, since: Date.now(), lastVisit: '', dayPoints: 0, day: '' },
    journal: [],
    proactive: { day: '', count: 0, lastAt: 0, recent: [] },
    stats: { day: '', walks: 0, jumps: 0, meals: 0, chats: 0, dances: 0, clicks: 0 }
  };
}

class LifeState {
  constructor(dir) {
    this.file = path.join(dir, 'life.json');
    this.dir = dir;
    this.data = this.load();
    this.listeners = new Set();
    this.timer = null;
  }

  load() {
    const d = defaults();
    try {
      const p = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return {
        mood: { ...d.mood, ...(p.mood || {}) },
        friendship: { ...d.friendship, ...(p.friendship || {}) },
        journal: Array.isArray(p.journal) ? p.journal.slice(-500) : [],
        proactive: { ...d.proactive, ...(p.proactive || {}) },
        stats: { ...d.stats, ...(p.stats || {}) }
      };
    } catch {
      return d;
    }
  }

  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.saveNow(), 400);
  }

  saveNow() {
    clearTimeout(this.timer);
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1), 'utf8');
      fs.renameSync(tmp, this.file);
    } catch { /* keep in memory */ }
  }

  onChange(fn) {
    this.listeners.add(fn);
  }

  emit() {
    const snap = this.snapshot();
    for (const fn of this.listeners) fn(snap);
  }

  snapshot() {
    const f = this.data.friendship;
    const next = FRIENDSHIP_LEVELS[f.level + 1];
    return {
      mood: this.data.mood.current,
      moodValues: { joy: this.data.mood.joy, energy: this.data.mood.energy, curiosity: this.data.mood.curiosity, arousal: this.data.mood.arousal },
      friendship: {
        points: Math.round(f.points),
        level: f.level,
        since: f.since,
        nextAt: next ?? null,
        prevAt: FRIENDSHIP_LEVELS[f.level],
        days: Math.max(1, Math.round((Date.now() - f.since) / 86400000))
      },
      stats: { ...this.data.stats }
    };
  }

  // ------------------------------------------------------------------ mood

  /** Gradual drift toward baselines; call about once a minute. */
  tickMood(enabled, now = Date.now(), hour = new Date(now).getHours()) {
    const m = this.data.mood;
    if (!enabled) {
      if (m.current !== 'neutral') { m.current = 'neutral'; this.save(); this.emit(); }
      return m.current;
    }
    const k = 0.08;
    m.energy = clamp(m.energy + (energyBaseline(hour) - m.energy) * k);
    m.joy = clamp(m.joy + (0.58 - m.joy) * k * 0.6);
    m.curiosity = clamp(m.curiosity + (0.4 - m.curiosity) * k);
    m.arousal = clamp(m.arousal + (0.2 - m.arousal) * k * 1.5);
    m.updatedAt = now;
    return this.refreshMood(now);
  }

  refreshMood(now = Date.now()) {
    const m = this.data.mood;
    const next = deriveMood(m, now);
    if (next !== m.current) {
      m.current = next;
      this.save();
      this.emit();
    }
    return m.current;
  }

  moodEvent(name, enabled = true, now = Date.now()) {
    if (!enabled) return;
    const e = MOOD_EVENTS[name];
    if (!e) return;
    const m = this.data.mood;
    m.joy = clamp(m.joy + (e.joy || 0));
    m.energy = clamp(m.energy + (e.energy || 0));
    m.curiosity = clamp(m.curiosity + (e.curiosity || 0));
    m.arousal = clamp(m.arousal + (e.arousal || 0));
    if (e.surprise) m.surpriseUntil = now + 15000;
    this.save();
    this.refreshMood(now);
  }

  // ------------------------------------------------------------------ friendship

  /** Adds interaction points; returns { levelUp, level } . */
  interact(kind, enabled = true) {
    if (!enabled) return { levelUp: false, level: this.data.friendship.level };
    const f = this.data.friendship;
    const today = dayKey();
    if (f.day !== today) { f.day = today; f.dayPoints = 0; }
    let pts = POINTS[kind] || 0;
    if (f.lastVisit !== today) {
      f.lastVisit = today;
      pts += POINTS.dailyVisit;
    }
    pts = Math.min(pts, Math.max(0, DAILY_POINT_CAP - f.dayPoints));
    if (pts <= 0) return { levelUp: false, level: f.level };
    f.points += pts;
    f.dayPoints += pts;
    const lvl = levelFor(f.points);
    const levelUp = lvl > f.level;
    f.level = lvl;
    this.save();
    this.emit();
    return { levelUp, level: lvl };
  }

  resetFriendship() {
    this.data.friendship = { ...defaults().friendship };
    this.save();
    this.emit();
  }

  // ------------------------------------------------------------------ stats & journal

  count(stat) {
    const s = this.data.stats;
    const today = dayKey();
    if (s.day !== today) {
      if (s.day) this.pendingSummary = { ...s };
      Object.assign(s, defaults().stats, { day: today });
    }
    if (stat in s && stat !== 'day') s[stat] += 1;
    this.save();
  }

  /** Yesterday's activity, produced once when the day rolls over. */
  takeDailySummary() {
    const p = this.pendingSummary;
    this.pendingSummary = null;
    return p;
  }

  /**
   * Journal entries store a translation key + params so they follow the UI language.
   * @param {{type:string, key:string, params?:object, text?:string}} entry
   */
  addJournal(entry) {
    const e = { id: crypto.randomUUID(), at: Date.now(), type: entry.type, key: entry.key || null, params: entry.params || {}, text: entry.text || null };
    this.data.journal.push(e);
    if (this.data.journal.length > 500) this.data.journal.shift();
    this.save();
    this.emit();
    return e;
  }

  journal() {
    return this.data.journal.slice().reverse();
  }

  deleteJournal(id) {
    this.data.journal = this.data.journal.filter((e) => e.id !== id);
    this.save();
    this.emit();
  }

  clearJournal() {
    this.data.journal = [];
    this.save();
    this.emit();
  }

  // ------------------------------------------------------------------ proactive bookkeeping

  proactiveAllowedToday(max) {
    const p = this.data.proactive;
    if (p.day !== dayKey()) { p.day = dayKey(); p.count = 0; }
    return p.count < max;
  }

  isRecent(line) {
    const key = String(line).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    return this.data.proactive.recent.includes(key);
  }

  recordProactive(line) {
    const p = this.data.proactive;
    const key = String(line).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    p.count += 1;
    p.lastAt = Date.now();
    p.recent.push(key);
    if (p.recent.length > 40) p.recent.shift();
    this.save();
  }
}

module.exports = { LifeState, MOODS, FRIENDSHIP_LEVELS, deriveMood, levelFor, energyBaseline, dayKey };
