import { t } from '../i18n.js';
import { esc, rangeHtml, bindRange, switchHtml, checkHtml, row, mult, secs, toast } from '../ui.js';
import { hydrateIcons, icon } from '../icons.js';

const CATS = ['all', 'favorites', 'movement', 'idle', 'reactions'];

export function mount(root, ctx) {
  const state = ctx.drafts.animUi || (ctx.drafts.animUi = { q: '', cat: 'all' });
  let previewing = null;

  root.innerHTML = `
    <div class="page-head">
      <div>
        <h1 data-i18n="animations.title"></h1>
        <p data-i18n="animations.subtitle"></p>
      </div>
      <div class="head-actions">
        <span class="badge accent" id="an-count"></span>
      </div>
    </div>
    <div class="toolbar">
      <label class="search"><span data-icon="search"></span>
        <input class="field" id="an-search" type="search" data-i18n-placeholder="animations.searchPlaceholder" value="${esc(state.q)}">
      </label>
      <div class="segmented" id="an-cats">
        ${CATS.map((c) => `<button data-cat="${c}" class="${state.cat === c ? 'active' : ''}" data-i18n="${c === 'favorites' ? 'animations.favorites' : `category.${c}`}"></button>`).join('')}
      </div>
      <button class="btn" id="an-all"><span data-icon="check"></span><span data-i18n="common.selectAll"></span></button>
      <button class="btn" id="an-none"><span data-icon="x"></span><span data-i18n="common.deselectAll"></span></button>
    </div>
    <div class="anim-layout">
      <div id="an-list"></div>
      <div class="side-panel">
        <div class="stage" id="an-stage">
          <div class="stage-overlay"><span class="badge accent" id="an-prev-label" hidden></span></div>
        </div>
        <div class="card">
          <h2 class="card-title" data-i18n="animations.globalTitle"></h2>
          <div class="rows" id="an-global"></div>
        </div>
        <div class="card">
          <h2 class="card-title" data-i18n="animations.presets"></h2>
          <div id="an-presets"></div>
          <div class="field-row" style="margin-top:10px">
            <input class="field" id="an-preset-name" style="flex:1;min-width:0" data-i18n-placeholder="animations.presetName" maxlength="40">
            <button class="btn small" id="an-preset-save"><span data-icon="plus"></span><span data-i18n="animations.savePreset"></span></button>
          </div>
        </div>
      </div>
    </div>`;

  const $ = (s) => root.querySelector(s);
  ctx.preview.setMode({ autoSpin: false });
  ctx.preview.attach($('#an-stage'));
  ctx.preview.onDemoEnd = () => {
    previewing = null;
    $('#an-prev-label').hidden = true;
    root.querySelectorAll('.anim-row.previewing').forEach((r) => r.classList.remove('previewing'));
  };

  function visible() {
    const q = state.q.trim().toLowerCase();
    return ctx.catalog.animations.filter((a) => {
      if (state.cat === 'favorites') return ctx.settings.favorites.includes(a.id);
      if (state.cat !== 'all' && a.category !== state.cat) return false;
      if (!q) return true;
      const hay = `${t(`anim.${a.id}.name`)} ${t(`anim.${a.id}.desc`)} ${t(`category.${a.category}`)} ${a.id}`.toLowerCase();
      return hay.includes(q);
    });
  }

  function rowHtml(a) {
    const s = ctx.settings.animations[a.id];
    const isAction = a.kind === 'action';
    return `<div class="anim-row ${s.enabled ? '' : 'disabled'} ${previewing === a.id ? 'previewing' : ''}" data-id="${a.id}">
      <span data-i18n-title="animations.enabledTooltip">${checkHtml(s.enabled, `data-act="enabled" aria-label="${esc(t(`anim.${a.id}.name`))}"`)}</span>
      <div style="min-width:0">
        <div class="anim-name">${esc(t(`anim.${a.id}.name`))}</div>
        <div class="anim-desc">${esc(t(`anim.${a.id}.desc`))}</div>
        <div class="anim-meta"><span class="badge">${esc(t(`category.${a.category}`))}</span><span class="badge">${esc(t(`kind.${a.kind}`))}</span></div>
      </div>
      <div class="anim-freq">
        ${isAction ? `<span>${esc(t('animations.colFrequency'))}</span>
          <div class="range"><input type="range" min="0" max="100" step="5" value="${s.frequency}" data-act="frequency" style="--fill:${s.frequency}%" ${s.enabled ? '' : 'disabled'}>
          <span class="range-value" style="min-width:36px">${s.frequency}</span></div>` : '<span class="dash">—</span>'}
      </div>
      <div class="anim-auto" data-i18n-title="animations.autoTooltip">
        ${isAction ? `${switchHtml(`auto-${a.id}`, s.auto, `data-act="auto" ${s.enabled ? '' : 'disabled'}`)}` : '<span class="dash">—</span>'}
      </div>
      <div class="anim-actions">
        <button class="icon-btn small fav ${ctx.settings.favorites.includes(a.id) ? 'active' : ''}" data-act="fav" title="${esc(t(ctx.settings.favorites.includes(a.id) ? 'animations.unfavorite' : 'animations.favorite'))}">${icon(ctx.settings.favorites.includes(a.id) ? 'starFill' : 'star')}</button>
        <button class="icon-btn small" data-act="preview" data-i18n-title="animations.previewTooltip" data-icon="play"></button>
        <button class="icon-btn small" data-act="desktop" data-i18n-title="animations.desktopTooltip" data-icon="desktop"></button>
      </div>
    </div>`;
  }

  function renderList() {
    const items = visible();
    const list = $('#an-list');
    if (!items.length) {
      list.innerHTML = `<div class="anim-list"><div class="empty">${esc(t('animations.noResults'))}</div></div>`;
    } else {
      const cats = state.cat === 'all' || state.cat === 'favorites' ? ['movement', 'idle', 'reactions'] : [state.cat];
      list.innerHTML = cats.map((c) => {
        const rows = items.filter((a) => a.category === c);
        if (!rows.length) return '';
        return `<div class="anim-group">
          <div class="anim-group-head"><h3>${esc(t(`category.${c}`))}</h3><span class="badge">${rows.length}</span></div>
          <div class="anim-list">${rows.map(rowHtml).join('')}</div>
        </div>`;
      }).join('');
    }
    hydrateIcons(list);
    list.querySelectorAll('[data-i18n-title]').forEach((el) => {
      el.title = t(el.dataset.i18nTitle);
      el.setAttribute('aria-label', el.title);
    });
    renderCount();
  }

  function renderCount() {
    const all = ctx.catalog.animations;
    const enabled = all.filter((a) => ctx.settings.animations[a.id].enabled).length;
    $('#an-count').textContent = t('animations.count', { enabled, total: all.length });
  }

  function renderGlobal() {
    const g = ctx.settings.animationGlobal;
    const b = ctx.settings.behaviour;
    $('#an-global').innerHTML = [
      row(esc(t('animations.movementSpeed')), '', rangeHtml({ id: 'ag-speed', min: 0.3, max: 2.5, step: 0.05, value: g.movementSpeed, format: mult })),
      row(esc(t('animations.jumpIntensity')), '', rangeHtml({ id: 'ag-jump', min: 0.3, max: 2, step: 0.05, value: g.jumpIntensity, format: mult })),
      row(esc(t('animations.idleDuration')), '', rangeHtml({ id: 'ag-idle', min: 1, max: 30, step: 0.5, value: b.idleDuration, format: secs })),
      row(esc(t('animations.randomBehaviour')), esc(t('animations.randomBehaviourDesc')), switchHtml('ag-random', g.randomBehaviour))
    ].join('');
    bindRange(root, 'ag-speed', { format: mult, onCommit: (v) => ctx.update({ animationGlobal: { movementSpeed: v } }) });
    bindRange(root, 'ag-jump', { format: mult, onCommit: (v) => ctx.update({ animationGlobal: { jumpIntensity: v } }) });
    bindRange(root, 'ag-idle', { format: secs, onCommit: (v) => ctx.update({ behaviour: { idleDuration: v, preset: 'custom' } }) });
    $('#ag-random').addEventListener('change', (e) => ctx.update({ animationGlobal: { randomBehaviour: e.target.checked } }));
    $('#an-global').querySelectorAll('.row .range').forEach((r) => { r.style.width = '100%'; });
    $('#an-global').querySelectorAll('.row').forEach((r) => { if (r.querySelector('.range')) { r.style.flexDirection = 'column'; r.style.alignItems = 'stretch'; r.style.gap = '6px'; } });
  }

  function preview(id) {
    previewing = id;
    root.querySelectorAll('.anim-row').forEach((r) => r.classList.toggle('previewing', r.dataset.id === id));
    const label = $('#an-prev-label');
    label.hidden = false;
    label.textContent = t('animations.previewing', { name: t(`anim.${id}.name`) });
    ctx.preview.play(id);
  }

  // Events
  $('#an-search').addEventListener('input', (e) => {
    state.q = e.target.value;
    renderList();
  });
  $('#an-cats').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]');
    if (!b) return;
    state.cat = b.dataset.cat;
    root.querySelectorAll('#an-cats button').forEach((x) => x.classList.toggle('active', x === b));
    renderList();
  });
  const setAll = (enabled) => {
    const patch = {};
    for (const a of visible()) patch[a.id] = { enabled };
    ctx.update({ animations: patch });
  };
  $('#an-all').addEventListener('click', () => setAll(true));
  $('#an-none').addEventListener('click', () => setAll(false));

  const list = $('#an-list');
  list.addEventListener('change', (e) => {
    const el = e.target;
    const rowEl = el.closest('.anim-row');
    if (!rowEl) return;
    const id = rowEl.dataset.id;
    if (el.dataset.act === 'enabled') ctx.update({ animations: { [id]: { enabled: el.checked } } });
    if (el.dataset.act === 'auto') ctx.update({ animations: { [id]: { auto: el.checked } } });
    if (el.dataset.act === 'frequency') ctx.update({ animations: { [id]: { frequency: Number(el.value) } } });
  });
  list.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.act !== 'frequency') return;
    el.style.setProperty('--fill', `${el.value}%`);
    el.nextElementSibling.textContent = el.value;
  });
  list.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const id = btn.closest('.anim-row').dataset.id;
    if (btn.dataset.act === 'preview') preview(id);
    if (btn.dataset.act === 'fav') {
      const favs = ctx.settings.favorites.includes(id) ? ctx.settings.favorites.filter((x) => x !== id) : [...ctx.settings.favorites, id];
      ctx.update({ favorites: favs });
    }
    if (btn.dataset.act === 'desktop') {
      if (ctx.appState.paused || ctx.appState.hidden) {
        toast(t(ctx.appState.hidden ? 'status.hidden' : 'status.paused'), { type: 'error' });
        return;
      }
      ctx.command({ type: 'play', name: id });
    }
  });

  function renderPresets() {
    const box = $('#an-presets');
    const list = ctx.settings.animPresets;
    box.innerHTML = list.length ? list.map((p) => `<div class="fact"><span>${esc(p.name)}</span>
      <span class="field-row"><button class="btn small" data-preset-apply="${esc(p.id)}">${esc(t('animations.applyPreset'))}</button>
      <button class="icon-btn small" data-preset-del="${esc(p.id)}">${icon('trash')}</button></span></div>`).join('')
      : `<div class="hint">${esc(t('animations.noPresets'))}</div>`;
  }
  $('#an-presets').addEventListener('click', (e) => {
    const apply = e.target.closest('[data-preset-apply]');
    const del = e.target.closest('[data-preset-del]');
    if (apply) {
      const p = ctx.settings.animPresets.find((x) => x.id === apply.dataset.presetApply);
      if (p) ctx.update({ animations: Object.fromEntries(Object.entries(p.enabled).map(([k, v]) => [k, { enabled: v }])) });
    }
    if (del) ctx.update({ animPresets: ctx.settings.animPresets.filter((x) => x.id !== del.dataset.presetDel) });
  });
  $('#an-preset-save').addEventListener('click', () => {
    const name = $('#an-preset-name').value.trim() || `${t('animations.presets')} ${ctx.settings.animPresets.length + 1}`;
    const enabled = Object.fromEntries(Object.entries(ctx.settings.animations).map(([k, v]) => [k, v.enabled]));
    ctx.update({ animPresets: [...ctx.settings.animPresets, { id: `p${Date.now().toString(36)}`, name, enabled }] });
    $('#an-preset-name').value = '';
  });

  renderList();
  renderGlobal();
  renderPresets();

  return {
    onSettings(settings, changed) {
      if (changed.includes('animPresets')) renderPresets();
      if (changed.some((k) => k.startsWith('animations.') || k === 'favorites')) {
        const focused = document.activeElement;
        const keepScroll = root.parentElement.scrollTop;
        renderList();
        root.parentElement.scrollTop = keepScroll;
        if (focused && focused.dataset && focused.dataset.act) {
          const id = focused.closest && focused.closest('.anim-row') ? focused.closest('.anim-row').dataset.id : null;
          const again = id && root.querySelector(`.anim-row[data-id="${id}"] [data-act="${focused.dataset.act}"]`);
          if (again) again.focus();
        }
      }
      if (changed.some((k) => k.startsWith('animationGlobal') || k === 'behaviour.idleDuration')) {
        if (!root.contains(document.activeElement) || !document.activeElement.id.startsWith('ag-')) renderGlobal();
      }
    },
    unmount() {
      ctx.preview.onDemoEnd = null;
      ctx.preview.stopDemo();
    }
  };
}
