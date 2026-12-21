import { t } from '../i18n.js';
import { esc } from '../ui.js';
import { icon } from '../icons.js';

const FILTERS = ['all', 'milestone', 'friendship', 'memory', 'moment', 'activity'];
const TYPE_ICON = { milestone: 'star', friendship: 'heart', memory: 'bookmark', moment: 'chat', activity: 'sparkle' };

function entryText(e) {
  if (e.type === 'memory' || e.type === 'moment') return { title: t(e.key || `journal.${e.type}`), body: e.text || '' };
  const params = { ...(e.params || {}) };
  if (e.type === 'friendship' && params.level !== undefined) params.level = `${params.level} · ${t(`life.levels.${params.level}`)}`;
  return { title: t(e.key, params), body: '' };
}

export function mount(root, ctx) {
  const api = ctx.api;
  let filter = 'all';
  let data = null;

  async function load() {
    data = await api.life.get();
    render();
  }

  function render() {
    const s = ctx.settings;
    const f = data.friendship;
    const pct = f.nextAt ? Math.round(((f.points - f.prevAt) / (f.nextAt - f.prevAt)) * 100) : 100;
    const entries = data.journal.filter((e) => filter === 'all' || e.type === filter);
    root.innerHTML = `
      <div class="page-head">
        <div>
          <h1>${esc(t('journal.title'))}</h1>
          <p>${esc(t('journal.subtitle'))}</p>
        </div>
        <button class="btn danger" id="jr-clear">${icon('trash')}${esc(t('journal.clear'))}</button>
      </div>
      <div class="settings-grid" style="margin-bottom:20px">
        <div class="card">
          <h2 class="card-title">${esc(t('life.friendship'))}</h2>
          ${s.life.friendship ? `
            <div class="friend-level"><b>${esc(t(`life.levels.${f.level}`))}</b><span class="badge accent">${esc(t('life.level', { n: f.level }))}</span></div>
            <div class="meter" style="margin:12px 0 8px"><i style="width:${Math.max(3, Math.min(100, pct))}%"></i></div>
            <div class="hint">${esc(f.nextAt ? t('life.toNext', { pts: f.points, next: f.nextAt }) : t('life.maxLevel'))} · ${esc(t('life.daysTogether', { n: f.days }))}</div>
            <div class="hint" style="margin-top:6px">${esc(t('life.friendshipNote'))}</div>` : `<div class="hint">${esc(t('status.paused'))}</div>`}
        </div>
        <div class="card">
          <h2 class="card-title">${esc(t('life.mood'))}</h2>
          <div class="friend-level"><b>${esc(s.life.mood ? t(`life.moods.${data.mood}`) : t('life.moods.neutral'))}</b></div>
          <div class="mood-bars">
            ${['joy', 'energy', 'curiosity'].map((k) => `<div class="mood-bar"><span>${k === 'joy' ? '😊' : k === 'energy' ? '⚡' : '🔍'}</span><div class="meter"><i style="width:${Math.round(data.moodValues[k] * 100)}%"></i></div></div>`).join('')}
          </div>
        </div>
      </div>
      <div class="segmented" id="jr-filter" style="margin-bottom:14px">
        ${FILTERS.map((x) => `<button data-f="${x}" class="${x === filter ? 'active' : ''}">${esc(t(`journal.filters.${x}`))}</button>`).join('')}
      </div>
      <div class="journal-list">
        ${entries.length ? entries.map((e) => {
          const { title, body } = entryText(e);
          return `<div class="journal-entry" data-id="${e.id}">
            <span class="journal-icon">${icon(TYPE_ICON[e.type] || 'star')}</span>
            <div class="journal-text"><div class="journal-title">${esc(title)}</div>${body ? `<div class="journal-body">${esc(body)}</div>` : ''}
              <div class="journal-time">${esc(new Date(e.at).toLocaleString())}</div></div>
            <button class="icon-btn small" data-del title="${esc(t('journal.delete'))}">${icon('trash')}</button>
          </div>`;
        }).join('') : `<div class="card empty">${esc(t('journal.empty'))}</div>`}
      </div>`;

    root.querySelector('#jr-filter').addEventListener('click', (e) => {
      const b = e.target.closest('[data-f]');
      if (!b) return;
      filter = b.dataset.f;
      render();
    });
    root.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      await api.life.deleteJournal(b.closest('[data-id]').dataset.id);
      load();
    }));
    root.querySelector('#jr-clear').addEventListener('click', async () => {
      if (!(await api.app.confirm(t('journal.clearConfirm')))) return;
      await api.life.clearJournal();
      load();
    });
  }

  load();
  const off = api.life.onUpdate(() => load());
  return { unmount() { off(); }, onSettings() { if (data) render(); } };
}
