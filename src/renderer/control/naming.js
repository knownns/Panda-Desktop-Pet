import { t } from './i18n.js';
import { esc } from './ui.js';
import { pandaMark } from './icons.js';

/**
 * Naming card: Panda introduces itself without a name, the user types one
 * (a bare name or a sentence like "Sənin adın Miko olsun") and confirms it.
 * Saving goes only through the identity manager in the main process.
 */
const NAME_PATTERNS = [
  /(?:s[əe]nin\s+)?ad[ıi]n(?:ız)?\s+["«'“]?(.+?)["»'”]?\s+olsun/i,
  /(?:your name (?:is|will be)|call you|name you)\s+["“']?([^"”'.!?,]+)/i,
  /(?:тебя\s+зовут|тво[её]\s+имя(?:\s+будет)?|назову\s+тебя)\s+[«"“]?([^»"”.!?,]+)/i
];

export function guessName(text) {
  const raw = String(text || '').trim();
  for (const re of NAME_PATTERNS) {
    const m = raw.match(re);
    if (m && m[1]) return m[1].trim();
  }
  return raw.replace(/[.!?]+$/, '');
}

export function namingCardHtml({ allowLater = true, current = '' } = {}) {
  return `<div class="naming-card">
    <div class="naming-hero">
      <span class="mark">${pandaMark()}</span>
      <div class="naming-bubble">${esc(t('identity.intro'))}</div>
    </div>
    <h2>${esc(t('identity.namingTitle'))}</h2>
    <p class="hint">${esc(t('identity.namingSubtitle'))}</p>
    <div class="naming-row">
      <input class="field" id="name-input" maxlength="60" placeholder="${esc(t('identity.namePlaceholder'))}" value="${esc(current)}" autocomplete="off" spellcheck="false">
      <button class="btn accent" id="name-ok">${esc(t('identity.confirm'))}</button>
      ${allowLater ? `<button class="btn" id="name-later">${esc(t('identity.later'))}</button>` : ''}
    </div>
    <div class="error-text" id="name-err"></div>
  </div>`;
}

/** Wire the card; resolves the saved name through onDone(name). */
export function bindNamingCard(root, ctx, { onDone, onLater, confirmRename = false, noFocus = false } = {}) {
  const input = root.querySelector('#name-input');
  const err = root.querySelector('#name-err');
  const submit = async () => {
    const name = guessName(input.value);
    if (confirmRename && !(await ctx.api.app.confirm(t('identity.renameConfirm', { name })))) return;
    const r = await ctx.api.identity.setName(name);
    if (!r.ok) {
      input.classList.add('invalid');
      err.textContent = t(`identity.errors.${r.error}`);
      return;
    }
    input.classList.remove('invalid');
    err.textContent = '';
    ctx.identity = await ctx.api.identity.get();
    if (onDone) onDone(r.name);
  };
  root.querySelector('#name-ok').addEventListener('click', submit);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  const later = root.querySelector('#name-later');
  if (later) later.addEventListener('click', () => onLater && onLater());
  if (!noFocus) setTimeout(() => input.focus(), 50);
}
