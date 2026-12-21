let locales = {};
let lang = 'az';

export function initI18n(all, current) {
  locales = all;
  lang = current;
  document.documentElement.lang = current;
}

export function setLanguage(code) {
  lang = code;
  document.documentElement.lang = code;
}

export function getLanguage() {
  return lang;
}

function lookup(dict, key) {
  return key.split('.').reduce((n, p) => (n && typeof n === 'object' ? n[p] : undefined), dict);
}

/** Translate a key; never mixes languages except as a last-resort English fallback. */
export function t(key, vars) {
  let v = lookup(locales[lang], key);
  if (v === undefined) v = lookup(locales.en, key);
  if (v === undefined) return key;
  if (typeof v === 'string' && vars) v = v.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return v;
}

/** Apply translations to every element with i18n data attributes. */
export function applyI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-title]').forEach((el) => {
    el.title = t(el.dataset.i18nTitle);
    el.setAttribute('aria-label', el.title);
  });
  root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => { el.placeholder = t(el.dataset.i18nPlaceholder); });
}
