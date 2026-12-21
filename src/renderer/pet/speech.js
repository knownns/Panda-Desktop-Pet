/**
 * Speech bubbles above the panda's head, in the user's language.
 * Phrases live in the locale files under `speech.<category>` (arrays).
 */
export class Speech {
  constructor(el, locales, getSettings) {
    this.el = el;
    this.text = el.querySelector('span');
    this.locales = locales;
    this.getSettings = getSettings;
    this.lastAt = -Infinity;
    this.lastPhrase = '';
    this.hideTimer = null;
    this.visible = false;
  }

  phrases(category) {
    const lang = this.getSettings().language;
    const pick = (l) => (this.locales[l] && this.locales[l].speech && this.locales[l].speech[category]) || null;
    return pick(lang) || pick('en') || [];
  }

  /**
   * @param {string} category
   * @param {{force?: boolean}} opts force skips the rate limit (event lines), never the user's on/off switch
   */
  say(category, { force = false } = {}) {
    const fun = this.getSettings().fun;
    if (!fun.speech) return false;
    const now = performance.now();
    const gap = 5000 + (100 - fun.speechFrequency) * 120;
    if (!force && now - this.lastAt < gap) return false;
    const list = this.phrases(category).filter((p) => p !== this.lastPhrase);
    const all = list.length ? list : this.phrases(category);
    if (!all.length) return false;
    const phrase = all[Math.floor(Math.random() * all.length)];
    this.lastPhrase = phrase;
    this.lastAt = now;
    this.show(phrase);
    return true;
  }

  show(text) {
    this.text.textContent = text;
    this.el.classList.add('show');
    this.visible = true;
    clearTimeout(this.hideTimer);
    this.hideTimer = setTimeout(() => this.hide(), 2200 + text.length * 55);
  }

  hide() {
    this.el.classList.remove('show');
    this.visible = false;
  }

  /** Keep the bubble above the head, inside the window. */
  place(headX, headY, winW, scale) {
    const fs = Math.max(11, Math.min(15, 12.5 * scale));
    this.el.style.fontSize = `${fs}px`;
    this.el.style.maxWidth = `${Math.max(90, winW - 10)}px`;
    const w = this.el.offsetWidth;
    const left = Math.max(5, Math.min(winW - w - 5, headX - w / 2));
    this.el.style.left = `${left}px`;
    this.el.style.top = `${Math.max(2, headY - this.el.offsetHeight - 8)}px`;
    this.el.style.setProperty('--tail', `${Math.max(14, Math.min(w - 14, headX - left))}px`);
  }
}

export function timeOfDay(date = new Date()) {
  const h = date.getHours();
  if (h >= 5 && h < 12) return 'morning';
  if (h >= 12 && h < 17) return 'afternoon';
  if (h >= 17 && h < 23) return 'evening';
  return 'night';
}

export function isLateNight(date = new Date()) {
  const h = date.getHours();
  return h >= 0 && h < 5;
}

export function hungerLevel(lastFedAt, hungerHours, now = Date.now()) {
  if (!lastFedAt) return 0;
  return Math.max(0, Math.min(100, ((now - lastFedAt) / (hungerHours * 3600000)) * 100));
}
