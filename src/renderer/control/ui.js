import { t } from './i18n.js';
import { icon } from './icons.js';

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function switchHtml(id, checked, attrs = '') {
  return `<label class="switch"><input type="checkbox" id="${id}" ${checked ? 'checked' : ''} ${attrs}><span></span></label>`;
}

export function checkHtml(checked, attrs = '') {
  return `<label class="check"><input type="checkbox" ${checked ? 'checked' : ''} ${attrs}><span></span></label>`;
}

/** Range slider with live value label. */
export function rangeHtml({ id, min, max, step = 1, value, format }) {
  const pct = ((value - min) / (max - min)) * 100;
  return `<div class="range">
    <input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}" style="--fill:${pct}%">
    <span class="range-value" data-for="${id}">${esc(format ? format(value) : value)}</span>
  </div>`;
}

/** Wire a range input: updates fill & label, calls onInput (debounced commit on change). */
export function bindRange(root, id, { format, onInput, onCommit }) {
  const input = root.querySelector(`#${CSS.escape(id)}`);
  if (!input) return;
  const label = root.querySelector(`[data-for="${CSS.escape(id)}"]`);
  const sync = () => {
    const v = Number(input.value);
    const min = Number(input.min);
    const max = Number(input.max);
    input.style.setProperty('--fill', `${((v - min) / (max - min)) * 100}%`);
    if (label) label.textContent = format ? format(v) : v;
    return v;
  };
  let timer = null;
  input.addEventListener('input', () => {
    const v = sync();
    if (onInput) onInput(v);
    if (onCommit) {
      clearTimeout(timer);
      timer = setTimeout(() => onCommit(v), 140);
    }
  });
}

export function row(title, desc, control) {
  return `<div class="row"><div class="row-text"><div class="row-title">${title}</div>${desc ? `<div class="row-desc">${desc}</div>` : ''}</div>${control}</div>`;
}

export const pct = (v) => `${Math.round(v)}%`;
export const mult = (v) => `${Number(v).toFixed(2)}×`;
export const secs = (v) => `${Number(v).toFixed(1)} ${t('common.seconds')}`;

let toastRoot = null;
export function toast(message, { type = 'info', ms = 2600 } = {}) {
  toastRoot = toastRoot || document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = `toast ${type === 'error' ? 'error' : ''}`;
  el.innerHTML = `${icon(type === 'error' ? 'alert' : 'check')}<span>${esc(message)}</span>`;
  toastRoot.appendChild(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 260);
  }, ms);
}

export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function rgbToHex({ r, g, b }) {
  const c = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`.toUpperCase();
}

export function normalizeHex(input) {
  let s = String(input || '').trim().replace(/^#?/, '#');
  if (/^#[0-9a-fA-F]{3}$/.test(s)) s = `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toUpperCase() : null;
}
