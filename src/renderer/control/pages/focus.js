import { t } from '../i18n.js';
import { esc, rangeHtml, bindRange, switchHtml, row } from '../ui.js';
import { icon, hydrateIcons } from '../icons.js';

const mins = (v) => `${v} ${t('focus.min')}`;

function fmt(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function mount(root, ctx) {
  const api = ctx.api;
  let state = { phase: 'idle', remaining: 0, total: 1, paused: false, cycle: 0 };
  let tick = null;

  function render() {
    const s = ctx.settings;
    const f = s.focus;
    const r = s.reminders;
    root.innerHTML = `
      <div class="page-head"><div><h1>${esc(t('focus.title'))}</h1><p>${esc(t('focus.subtitle'))}</p></div></div>
      <div class="settings-grid">
        <div class="card focus-card">
          <div class="focus-ring">
            <svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="52" class="ring-bg"/><circle cx="60" cy="60" r="52" class="ring-fg" id="fc-ring"/></svg>
            <div class="focus-center"><div class="focus-time" id="fc-time"></div><div class="focus-phase" id="fc-phase"></div></div>
          </div>
          <div class="focus-actions" id="fc-actions"></div>
          <div class="hint" id="fc-cycle" style="text-align:center"></div>
        </div>
        <div class="card">
          <h2 class="card-title">${esc(t('focus.settings'))}</h2>
          <div class="rows">
            ${row(esc(t('focus.work')), '', rangeHtml({ id: 'fc-work', min: 5, max: 120, step: 5, value: f.work, format: mins }))}
            ${row(esc(t('focus.shortBreak')), '', rangeHtml({ id: 'fc-shortBreak', min: 1, max: 30, step: 1, value: f.shortBreak, format: mins }))}
            ${row(esc(t('focus.longBreak')), '', rangeHtml({ id: 'fc-longBreak', min: 5, max: 60, step: 5, value: f.longBreak, format: mins }))}
            ${row(esc(t('focus.longEvery')), '', rangeHtml({ id: 'fc-longEvery', min: 2, max: 8, step: 1, value: f.longEvery, format: (v) => String(v) }))}
            ${row(esc(t('focus.autoBreak')), '', switchHtml('fc-autoBreak', f.autoBreak))}
            ${row(esc(t('focus.quietPanda')), esc(t('focus.quietPandaDesc')), switchHtml('fc-quietPanda', f.quietPanda))}
          </div>
        </div>
        <div class="card">
          <h2 class="card-title">${esc(t('reminders.title'))}</h2>
          <div class="rows">
            ${['water', 'eyes', 'stretch'].map((k) => `
              ${row(esc(t(`reminders.${k}`)), esc(t(`reminders.${k}Desc`)), switchHtml(`rm-${k}`, r[k]))}
              ${row(esc(t('reminders.every')), '', rangeHtml({ id: `rm-${k}Every`, min: k === 'eyes' ? 10 : k === 'water' ? 10 : 15, max: k === 'eyes' ? 120 : 240, step: 5, value: r[`${k}Every`], format: mins }))}`).join('')}
          </div>
        </div>
        <div class="card">
          <h2 class="card-title">${esc(t('reminders.custom'))}</h2>
          <div class="field-row">
            <input class="field" id="rm-text" style="flex:1;min-width:140px" maxlength="120" placeholder="${esc(t('reminders.textPlaceholder'))}">
            <input class="field" id="rm-time" type="time" value="15:00">
            <select class="field" id="rm-repeat"><option value="daily">${esc(t('reminders.daily'))}</option><option value="once">${esc(t('reminders.once'))}</option></select>
            <button class="btn accent" id="rm-add">${icon('plus')}${esc(t('reminders.add'))}</button>
          </div>
          <div class="facts" id="rm-list"></div>
        </div>
      </div>`;

    const $ = (q) => root.querySelector(q);
    for (const k of ['work', 'shortBreak', 'longBreak']) bindRange(root, `fc-${k}`, { format: mins, onCommit: (v) => ctx.update({ focus: { [k]: v } }) });
    bindRange(root, 'fc-longEvery', { format: (v) => String(v), onCommit: (v) => ctx.update({ focus: { longEvery: v } }) });
    $('#fc-autoBreak').addEventListener('change', (e) => ctx.update({ focus: { autoBreak: e.target.checked } }));
    $('#fc-quietPanda').addEventListener('change', (e) => ctx.update({ focus: { quietPanda: e.target.checked } }));
    for (const k of ['water', 'eyes', 'stretch']) {
      $(`#rm-${k}`).addEventListener('change', (e) => ctx.update({ reminders: { [k]: e.target.checked } }));
      bindRange(root, `rm-${k}Every`, { format: mins, onCommit: (v) => ctx.update({ reminders: { [`${k}Every`]: v } }) });
    }
    $('#rm-add').addEventListener('click', () => {
      const text = $('#rm-text').value.trim();
      const time = $('#rm-time').value;
      if (!text || !/^\d\d:\d\d$/.test(time)) { $('#rm-text').classList.add('invalid'); return; }
      const item = { id: `r${Date.now().toString(36)}`, text, time, repeat: $('#rm-repeat').value, enabled: true, lastFired: '' };
      ctx.update({ reminders: { custom: [...ctx.settings.reminders.custom, item] } });
    });
    renderList();
    renderTimer();
  }

  function renderList() {
    const box = root.querySelector('#rm-list');
    const list = ctx.settings.reminders.custom;
    box.innerHTML = list.length ? list.map((c) => `<div class="fact">
        <span><b>${esc(c.time)}</b> · ${esc(c.text)} <span class="badge">${esc(t(`reminders.${c.repeat}`))}</span></span>
        <span class="field-row">${switchHtml(`rmc-${c.id}`, c.enabled, `data-toggle="${esc(c.id)}"`)}<button class="icon-btn small" data-del="${esc(c.id)}">${icon('trash')}</button></span>
      </div>`).join('') : `<div class="hint">${esc(t('reminders.none'))}</div>`;
    box.querySelectorAll('[data-toggle]').forEach((el) => el.addEventListener('change', () => {
      const custom = ctx.settings.reminders.custom.map((c) => (c.id === el.dataset.toggle ? { ...c, enabled: el.checked, lastFired: '' } : c));
      ctx.update({ reminders: { custom } });
    }));
    box.querySelectorAll('[data-del]').forEach((el) => el.addEventListener('click', () => {
      ctx.update({ reminders: { custom: ctx.settings.reminders.custom.filter((c) => c.id !== el.dataset.del) } });
    }));
  }

  function renderTimer() {
    const $ = (q) => root.querySelector(q);
    if (!$('#fc-time')) return;
    const st = state;
    const remaining = st.phase === 'idle' ? ctx.settings.focus.work * 60000
      : st.paused ? st.remaining : Math.max(0, st.endsAt - Date.now());
    const total = st.phase === 'idle' ? remaining : st.total || 1;
    $('#fc-time').textContent = fmt(remaining);
    $('#fc-phase').textContent = t(`focus.phases.${st.phase}`) + (st.paused ? ` · ${t('focus.paused')}` : '');
    const C = 2 * Math.PI * 52;
    const ring = $('#fc-ring');
    ring.style.strokeDasharray = `${C}`;
    ring.style.strokeDashoffset = `${C * (1 - remaining / total)}`;
    ring.dataset.phase = st.phase;
    $('#fc-cycle').textContent = t('focus.cycles', { n: st.cycle || 0 });
    const actions = $('#fc-actions');
    const key = `${st.phase}:${st.paused}`;
    if (actions.dataset.key !== key) {
      actions.dataset.key = key;
      const btn = (id, ic, label, cls = '') => `<button class="btn ${cls}" data-act="${id}">${icon(ic)}${esc(t(label))}</button>`;
      actions.innerHTML = st.phase === 'idle'
        ? btn('start', 'play', 'focus.start', 'accent') + btn('break', 'leaf', 'focus.takeBreak')
        : (st.paused ? btn('resume', 'play', 'focus.resume', 'accent') : btn('pause', 'pause', 'focus.pause'))
          + btn('skip', 'arrowUp', 'focus.skip') + btn('stop', 'stop', 'focus.stop', 'danger');
      actions.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', async () => {
        const map = { start: api.focus.start, break: api.focus.startBreak, pause: api.focus.pause, resume: api.focus.resume, skip: api.focus.skip, stop: api.focus.stop };
        state = await map[b.dataset.act]();
        renderTimer();
      }));
    }
  }

  const off = api.focus.onState((s) => { state = s; renderTimer(); });
  api.focus.get().then((s) => { state = s; render(); });
  render();
  tick = setInterval(renderTimer, 500);
  hydrateIcons(root);

  return {
    onSettings(settings, changed) {
      const active = document.activeElement;
      if (active && active.type === 'range') return;
      if (changed.some((k) => k.startsWith('reminders.custom'))) renderList();
      else if (changed.some((k) => k.startsWith('focus') || k.startsWith('reminders'))) render();
    },
    unmount() { off(); clearInterval(tick); }
  };
}
