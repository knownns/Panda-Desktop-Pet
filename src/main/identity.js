'use strict';

/**
 * Panda's permanent identity, stored separately from settings and from the
 * conversation memory. Only this manager writes it — never the AI engine.
 */
const fs = require('fs');
const path = require('path');

const IDENTITY_VERSION = 1;
const PERSONALITY_STYLES = ['playful', 'gentle', 'witty'];
const NAME_MAX = 24;

function defaultIdentity() {
  return {
    version: IDENTITY_VERSION,
    characterType: 'panda',
    name: null,
    named: false,
    createdAt: Date.now(),
    namedAt: null,
    personality: {
      style: 'playful',
      traits: ['friendly', 'curious', 'playful', 'positive', 'humorous', 'expressive']
    },
    language: 'az'
  };
}

/** Accepts letters (any script), digits, spaces, apostrophes and hyphens. */
function validateName(raw) {
  if (typeof raw !== 'string') return { ok: false, error: 'empty' };
  const name = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!name) return { ok: false, error: 'empty' };
  if ([...name].length > NAME_MAX) return { ok: false, error: 'tooLong' };
  if (!/^[\p{L}\p{N}][\p{L}\p{N}\p{M} '’-]*$/u.test(name)) return { ok: false, error: 'invalid' };
  return { ok: true, name };
}

class IdentityManager {
  constructor(dir) {
    this.file = path.join(dir, 'identity.json');
    this.dir = dir;
    this.listeners = new Set();
    this.data = this.load();
  }

  load() {
    const base = defaultIdentity();
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      const name = parsed && parsed.named ? validateName(parsed.name) : { ok: false };
      return {
        ...base,
        createdAt: Number(parsed.createdAt) || base.createdAt,
        name: name.ok ? name.name : null,
        named: !!name.ok,
        namedAt: name.ok ? Number(parsed.namedAt) || Date.now() : null,
        personality: {
          ...base.personality,
          style: PERSONALITY_STYLES.includes(parsed.personality && parsed.personality.style) ? parsed.personality.style : 'playful'
        },
        language: typeof parsed.language === 'string' ? parsed.language : base.language,
        characterType: 'panda'
      };
    } catch {
      return base;
    }
  }

  save() {
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmp, this.file);
  }

  get() {
    return { ...this.data, personality: { ...this.data.personality } };
  }

  emit() {
    for (const fn of this.listeners) fn(this.get());
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Sets the permanent name. Called only from the naming UI / rename flow. */
  setName(raw) {
    const v = validateName(raw);
    if (!v.ok) return v;
    this.data.name = v.name;
    this.data.named = true;
    this.data.namedAt = Date.now();
    this.save();
    this.emit();
    return { ok: true, name: v.name };
  }

  setPersonality(style) {
    if (!PERSONALITY_STYLES.includes(style)) return false;
    this.data.personality.style = style;
    this.save();
    this.emit();
    return true;
  }

  setLanguage(code) {
    if (this.data.language === code) return;
    this.data.language = code;
    this.save();
    this.emit();
  }
}

module.exports = { IdentityManager, validateName, defaultIdentity, PERSONALITY_STYLES, NAME_MAX };
