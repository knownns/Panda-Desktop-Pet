import { t } from '../i18n.js';
import { esc, toast, rangeHtml, bindRange, hexToRgb, rgbToHex, normalizeHex, mult, pct } from '../ui.js';
import { icon } from '../icons.js';

const PARTS = ['mainFur', 'secondaryFur', 'eye', 'nose', 'paw', 'ear', 'belly', 'tint'];
const PRESETS = ['classic', 'snow', 'dark', 'cream', 'pastel', 'custom'];
const clone = (o) => JSON.parse(JSON.stringify(o));

export function mount(root, ctx) {
  const presets = ctx.catalog.appearancePresets;
  if (!ctx.drafts.appearance) ctx.drafts.appearance = clone(ctx.settings.appearance);
  if (!ctx.drafts.custom) {
    ctx.drafts.custom = ctx.settings.appearance.preset === 'custom'
      ? clone(ctx.settings.appearance.colors) : clone(presets.classic);
  }
  if (!ctx.drafts.part) ctx.drafts.part = 'mainFur';
  const draft = ctx.drafts.appearance;

  root.innerHTML = `
    <div class="page-head">
      <div>
        <h1 data-i18n="customize.title"></h1>
        <p data-i18n="customize.subtitle"></p>
      </div>
    </div>
    <div class="split">
      <div class="sticky">
        <div class="stage" id="cz-stage">
          <div class="stage-overlay">
            <span class="badge" id="cz-preset-badge"></span>
            <span class="badge warn" id="cz-dirty" hidden data-i18n="common.unsaved"></span>
          </div>
        </div>
        <div class="apply-bar">
          <button class="btn" id="cz-reset"><span data-icon="reset"></span><span data-i18n="customize.resetOriginal"></span></button>
          <button class="btn accent" id="cz-apply"><span data-icon="check"></span><span data-i18n="common.apply"></span></button>
        </div>
      </div>
      <div class="stack">
        <div class="card">
          <h2 class="card-title" data-i18n="customize.presets"></h2>
          <div class="presets" id="cz-presets"></div>
        </div>
        <div class="card">
          <h2 class="card-title" data-i18n="customize.colors"></h2>
          <div class="parts" id="cz-parts"></div>
          <div class="color-editor">
            <div class="color-big" id="cz-big" data-i18n-title="customize.picker"><input type="color" id="cz-picker"></div>
            <div class="color-fields">
              <div class="field-row">
                <span class="field-label" data-i18n="customize.hex"></span>
                <input class="field hex-field" id="cz-hex" maxlength="7" spellcheck="false">
              </div>
              <div class="field-row">
                <span class="field-label" data-i18n="customize.rgb"></span>
                <input class="field rgb-field" type="number" min="0" max="255" id="cz-r" aria-label="R">
                <input class="field rgb-field" type="number" min="0" max="255" id="cz-g" aria-label="G">
                <input class="field rgb-field" type="number" min="0" max="255" id="cz-b" aria-label="B">
              </div>
              <div class="error-text" id="cz-err"></div>
              <div>
                <div class="hint" data-i18n="customize.palette" style="margin-bottom:6px"></div>
                <div class="palette" id="cz-palette">
                  ${ctx.catalog.palettes.map((c) => `<button style="background:${c}" data-color="${c}" title="${c}"></button>`).join('')}
                </div>
              </div>
            </div>
          </div>
          <div id="cz-tint-row" style="margin-top:16px"></div>
        </div>
        <div class="card">
          <h2 class="card-title" data-i18n="customize.size"></h2>
          ${rangeHtml({ id: 'cz-size', min: 0.5, max: 1.8, step: 0.05, value: draft.size, format: mult })}
        </div>
        <div class="card">
          <h2 class="card-title" data-i18n="customize.accessories"></h2>
          <div id="cz-acc"></div>
          <div class="hint" data-i18n="customize.slotNote"></div>
        </div>
      </div>
    </div>`;

  const $ = (s) => root.querySelector(s);
  ctx.preview.setMode({ autoSpin: true });
  ctx.preview.attach($('#cz-stage'));

  function dirty() {
    return JSON.stringify(draft) !== JSON.stringify(ctx.settings.appearance);
  }

  function refreshPreview() {
    ctx.preview.setAppearance(draft);
    $('#cz-dirty').hidden = !dirty();
    $('#cz-apply').disabled = !dirty();
    $('#cz-preset-badge').textContent = t(`customize.preset.${draft.preset}`);
  }

  function renderPresets() {
    $('#cz-presets').innerHTML = PRESETS.map((id) => {
      const c = id === 'custom' ? ctx.drafts.custom : presets[id];
      return `<button class="preset ${draft.preset === id ? 'active' : ''}" data-preset="${id}">
        <span class="swatches">${['mainFur', 'secondaryFur', 'eye', 'nose'].map((k) => `<i style="background:${c[k]}"></i>`).join('')}</span>
        <span>${esc(t(`customize.preset.${id}`))}</span>
      </button>`;
    }).join('');
  }

  function renderParts() {
    $('#cz-parts').innerHTML = PARTS.map((p) => `<button class="part ${ctx.drafts.part === p ? 'active' : ''}" data-part="${p}">
      <i style="background:${draft.colors[p]}"></i>${esc(t(`customize.parts.${p}`))}</button>`).join('');
    const tintRow = $('#cz-tint-row');
    tintRow.innerHTML = ctx.drafts.part === 'tint'
      ? `<div class="hint" style="margin-bottom:6px">${esc(t('customize.tintStrength'))}</div>${rangeHtml({ id: 'cz-tint', min: 0, max: 100, step: 1, value: Math.round(draft.colors.tintStrength * 100), format: pct })}`
      : '';
    if (ctx.drafts.part === 'tint') {
      bindRange(root, 'cz-tint', {
        format: pct,
        onInput: (v) => {
          draft.colors.tintStrength = v / 100;
          markCustom();
          refreshPreview();
        }
      });
    }
  }

  function renderEditor() {
    const hex = draft.colors[ctx.drafts.part];
    $('#cz-picker').value = hex.toLowerCase();
    $('#cz-big').style.background = hex;
    if (document.activeElement !== $('#cz-hex')) $('#cz-hex').value = hex;
    const { r, g, b } = hexToRgb(hex);
    for (const [k, v] of [['r', r], ['g', g], ['b', b]]) {
      if (document.activeElement !== $(`#cz-${k}`)) $(`#cz-${k}`).value = v;
    }
    $('#cz-hex').classList.remove('invalid');
    $('#cz-err').textContent = '';
  }

  // Some items unlock with friendship (all items are available when the friendship system is off).
  function isLocked(a) {
    if (!a.unlock || !ctx.settings.life.friendship) return false;
    const level = ctx.life && ctx.life.friendship ? ctx.life.friendship.level : 0;
    return level < a.unlock;
  }

  function renderAccessories() {
    const groups = {};
    for (const a of ctx.catalog.accessories) (groups[a.group] = groups[a.group] || []).push(a);
    $('#cz-acc').innerHTML = Object.entries(groups).map(([g, items]) => `
      <div class="acc-group">
        <h4>${esc(t(`customize.accGroup.${g}`))}</h4>
        <div class="chips">${items.map((a) => {
          const locked = isLocked(a);
          return `<button class="chip ${draft.accessories[a.id] ? 'on' : ''} ${locked ? 'locked' : ''}" data-acc="${a.id}" aria-pressed="${!!draft.accessories[a.id]}" ${locked ? `disabled title="${esc(t('customize.locked', { n: a.unlock }))}"` : ''}>
          ${locked ? icon('lock') : draft.accessories[a.id] ? icon('check') : ''}${esc(t(`customize.acc.${a.id}`))}</button>`;
        }).join('')}</div>
      </div>`).join('');
  }

  function markCustom() {
    if (draft.preset !== 'custom') draft.preset = 'custom';
    ctx.drafts.custom = clone(draft.colors);
    renderPresets();
  }

  function setColor(hex, { fromHex = false } = {}) {
    draft.colors[ctx.drafts.part] = hex;
    markCustom();
    renderParts();
    if (!fromHex) $('#cz-hex').value = hex;
    renderEditor();
    refreshPreview();
  }

  // Events
  $('#cz-presets').addEventListener('click', (e) => {
    const b = e.target.closest('[data-preset]');
    if (!b) return;
    const id = b.dataset.preset;
    draft.preset = id;
    draft.colors = clone(id === 'custom' ? ctx.drafts.custom : presets[id]);
    renderPresets();
    renderParts();
    renderEditor();
    refreshPreview();
  });
  $('#cz-parts').addEventListener('click', (e) => {
    const b = e.target.closest('[data-part]');
    if (!b) return;
    ctx.drafts.part = b.dataset.part;
    renderParts();
    renderEditor();
  });
  $('#cz-picker').addEventListener('input', (e) => setColor(e.target.value.toUpperCase()));
  $('#cz-hex').addEventListener('input', (e) => {
    const v = normalizeHex(e.target.value);
    if (v && e.target.value.replace('#', '').length === 6) {
      setColor(v, { fromHex: true });
    }
  });
  $('#cz-hex').addEventListener('change', (e) => {
    const v = normalizeHex(e.target.value);
    if (!v) {
      e.target.classList.add('invalid');
      $('#cz-err').textContent = t('customize.invalidHex');
      return;
    }
    e.target.value = v;
    setColor(v);
  });
  for (const k of ['r', 'g', 'b']) {
    $(`#cz-${k}`).addEventListener('input', () => {
      const rgb = { r: Number($('#cz-r').value), g: Number($('#cz-g').value), b: Number($('#cz-b').value) };
      if ([rgb.r, rgb.g, rgb.b].some((v) => !Number.isFinite(v))) return;
      setColor(rgbToHex(rgb));
    });
  }
  $('#cz-palette').addEventListener('click', (e) => {
    const b = e.target.closest('[data-color]');
    if (b) setColor(b.dataset.color);
  });
  bindRange(root, 'cz-size', {
    format: mult,
    onInput: (v) => {
      draft.size = v;
      refreshPreview();
    }
  });
  $('#cz-acc').addEventListener('click', (e) => {
    const b = e.target.closest('[data-acc]');
    if (!b) return;
    const id = b.dataset.acc;
    const on = !draft.accessories[id];
    if (on) {
      const slot = ctx.catalog.accessories.find((a) => a.id === id).slot;
      for (const a of ctx.catalog.accessories) if (a.slot === slot) draft.accessories[a.id] = false;
    }
    draft.accessories[id] = on;
    renderAccessories();
    refreshPreview();
  });
  $('#cz-reset').addEventListener('click', () => {
    draft.preset = 'classic';
    draft.colors = clone(presets.classic);
    for (const k of Object.keys(draft.accessories)) draft.accessories[k] = false;
    draft.size = 1;
    const size = $('#cz-size');
    size.value = 1;
    size.dispatchEvent(new Event('input'));
    renderPresets();
    renderParts();
    renderEditor();
    renderAccessories();
    refreshPreview();
  });
  $('#cz-apply').addEventListener('click', async () => {
    await ctx.update({ appearance: clone(draft) });
    ctx.drafts.appearance = clone(ctx.settings.appearance);
    Object.assign(draft, ctx.drafts.appearance);
    ctx.drafts.appearance = draft;
    refreshPreview();
    toast(t('common.applied'));
  });

  renderPresets();
  renderParts();
  renderEditor();
  renderAccessories();
  refreshPreview();

  return {
    onSettings(settings, changed) {
      if (changed.some((k) => k.startsWith('appearance')) && !dirty()) refreshPreview();
      else $('#cz-dirty').hidden = !dirty();
    },
    unmount() {
      // Leaving the page drops unapplied preview changes from the shared preview.
      ctx.preview.setAppearance(ctx.settings.appearance);
      if (!dirty()) ctx.drafts.appearance = null;
    }
  };
}
