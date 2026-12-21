import { t } from '../i18n.js';
import { esc, rangeHtml, bindRange, switchHtml, row, mult, pct, secs } from '../ui.js';

const PERSONAS = [
  { id: 'calm', icon: 'moon' },
  { id: 'normal', icon: 'leaf' },
  { id: 'playful', icon: 'bolt' }
];

const SLIDERS = {
  sectionMovement: [
    { key: 'walkSpeed', min: 0.3, max: 2.5, step: 0.05, fmt: mult },
    { key: 'runSpeed', min: 0.3, max: 2.5, step: 0.05, fmt: mult }
  ],
  sectionRhythm: [
    { key: 'jumpFrequency', min: 0, max: 100, step: 1, fmt: pct },
    { key: 'randomMovementFrequency', min: 0, max: 100, step: 1, fmt: pct },
    { key: 'sleepFrequency', min: 0, max: 100, step: 1, fmt: pct },
    { key: 'idleDuration', min: 1, max: 30, step: 0.5, fmt: secs }
  ],
  sectionInteraction: [
    { key: 'mouseSensitivity', min: 0, max: 100, step: 1, fmt: pct },
    { key: 'reactionIntensity', min: 0, max: 100, step: 1, fmt: pct }
  ]
};

export function mount(root, ctx) {
  const hrs = (v) => `${Number(v).toFixed(1)} ${t('common.hours')}`;
  const render = () => {
    const b = ctx.settings.behaviour;
    const f = ctx.settings.fun;
    root.innerHTML = `
      <div class="page-head">
        <div>
          <h1 data-i18n="behaviour.title"></h1>
          <p data-i18n="behaviour.subtitle"></p>
        </div>
        <span class="badge ${b.preset === 'custom' ? 'warn' : 'accent'}">${esc(t(`behaviour.preset.${b.preset}`))}</span>
      </div>
      <h2 class="card-title">${esc(t('behaviour.modeTitle'))}</h2>
      <div class="preset-cards" id="bh-modes">
        ${[['balanced', 'leaf'], ['autonomous', 'sparkle'], ['interactive', 'chat']].map(([m, ic]) => `<button class="persona ${ctx.settings.mode === m ? 'active' : ''}" data-mode="${m}">
          <span class="persona-icon" data-icon="${ic}"></span>
          <h3>${esc(t(`behaviour.modes.${m}`))}</h3>
          <p>${esc(t(`behaviour.modeDesc.${m}`))}</p>
        </button>`).join('')}
      </div>
      <h2 class="card-title" data-i18n="behaviour.presets"></h2>
      <div class="preset-cards">
        ${PERSONAS.map((p) => `<button class="persona ${b.preset === p.id ? 'active' : ''}" data-persona="${p.id}">
          <span class="persona-icon" data-icon="${p.icon}"></span>
          <h3>${esc(t(`behaviour.preset.${p.id}`))}</h3>
          <p>${esc(t(`behaviour.presetDesc.${p.id}`))}</p>
        </button>`).join('')}
      </div>
      <div class="card" style="margin-bottom:20px">
        <div class="rows">${row(esc(t('behaviour.autonomous')), esc(t('behaviour.autonomousDesc')), switchHtml('bh-auto', b.autonomous))}</div>
      </div>
      <div class="settings-grid">
        ${Object.entries(SLIDERS).map(([section, items]) => `
          <div class="card">
            <h2 class="card-title">${esc(t(`behaviour.${section}`))}</h2>
            <div class="rows">
              ${items.map((s) => row(esc(t(`behaviour.${s.key}`)), '', rangeHtml({ id: `bh-${s.key}`, min: s.min, max: s.max, step: s.step, value: b[s.key], format: s.fmt }))).join('')}
            </div>
          </div>`).join('')}
      </div>
      <div class="card" style="margin-top:20px">
        <h2 class="card-title">${esc(t('behaviour.sectionFun'))}</h2>
        <div class="settings-grid" style="gap:0 36px">
          <div class="rows">
            ${row(esc(t('behaviour.cursorCatch')), esc(t('behaviour.cursorCatchDesc')), switchHtml('fn-cursorCatch', f.cursorCatch))}
            ${row(esc(t('behaviour.catchChance')), '', rangeHtml({ id: 'fn-catchChance', min: 5, max: 100, step: 5, value: f.catchChance, format: pct }))}
            ${row(esc(t('behaviour.carryDuration')), '', rangeHtml({ id: 'fn-carryDuration', min: 2, max: 10, step: 0.5, value: f.carryDuration, format: secs }))}
            ${row(esc(t('behaviour.windowWalking')), esc(t('behaviour.windowWalkingDesc')), switchHtml('fn-windowWalking', f.windowWalking))}
            ${row(esc(t('behaviour.timeOfDay')), esc(t('behaviour.timeOfDayDesc')), switchHtml('fn-timeOfDay', f.timeOfDay))}
          </div>
          <div class="rows">
            ${row(esc(t('behaviour.speech')), esc(t('behaviour.speechDesc')), switchHtml('fn-speech', f.speech))}
            ${row(esc(t('behaviour.speechFrequency')), '', rangeHtml({ id: 'fn-speechFrequency', min: 0, max: 100, step: 5, value: f.speechFrequency, format: pct }))}
            ${row(esc(t('behaviour.hunger')), esc(t('behaviour.hungerDesc')), switchHtml('fn-hunger', f.hunger))}
            ${row(esc(t('behaviour.hungerHours')), '', rangeHtml({ id: 'fn-hungerHours', min: 0.5, max: 12, step: 0.5, value: f.hungerHours, format: hrs }))}
          </div>
        </div>
      </div>`;

    root.querySelectorAll('[data-mode]').forEach((el) => el.addEventListener('click', () => ctx.update({ mode: el.dataset.mode })));
    const L = ctx.settings.life;
    const P = ctx.settings.proactive;
    const hours = (id, v) => `<select class="field" id="${id}">${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${h === v ? 'selected' : ''}>${String(h).padStart(2, '0')}:00</option>`).join('')}</select>`;
    root.insertAdjacentHTML('beforeend', `
      <div class="settings-grid" style="margin-top:20px">
        <div class="card">
          <h2 class="card-title">${esc(t('behaviour.sectionLife'))}</h2>
          <div class="rows">
            ${row(esc(t('behaviour.mood')), esc(t('behaviour.moodDesc')), switchHtml('lf-mood', L.mood))}
            ${row(esc(t('behaviour.friendship')), esc(t('behaviour.friendshipDesc')), switchHtml('lf-friendship', L.friendship))}
            ${row('', '', `<button class="btn small" id="lf-reset-friendship"><span data-icon="reset"></span>${esc(t('behaviour.resetFriendship'))}</button>`)}
            ${row(esc(t('behaviour.journal')), esc(t('behaviour.journalDesc')), switchHtml('lf-journal', L.journal))}
            ${row(esc(t('behaviour.autoJournal')), '', switchHtml('lf-autoJournal', L.autoJournal, L.journal ? '' : 'disabled'))}
            ${row(esc(t('behaviour.musicDance')), esc(t('behaviour.musicDanceDesc')), switchHtml('fn-musicDance', f.musicDance))}
            ${row(esc(t('behaviour.musicSensitivity')), '', rangeHtml({ id: 'fn-musicSensitivity', min: 0, max: 100, step: 5, value: f.musicSensitivity, format: pct }))}
          </div>
        </div>
        <div class="card">
          <h2 class="card-title">${esc(t('behaviour.sectionProactive'))}</h2>
          <div class="rows">
            ${row(esc(t('behaviour.proactive')), esc(t('behaviour.proactiveDesc')), switchHtml('pr-enabled', P.enabled))}
            ${row(esc(t('behaviour.proactiveFrequency')), '', rangeHtml({ id: 'pr-frequency', min: 0, max: 100, step: 5, value: P.frequency, format: pct }))}
            ${row(esc(t('behaviour.maxPerDay')), '', rangeHtml({ id: 'pr-maxPerDay', min: 0, max: 30, step: 1, value: P.maxPerDay, format: (v) => String(v) }))}
            ${row(esc(t('behaviour.quietHours')), '', `<div class="field-row">${switchHtml('pr-quietHours', P.quietHours)}<span class="hint">${esc(t('behaviour.quietFrom'))}</span>${hours('pr-quietStart', P.quietStart)}<span class="hint">${esc(t('behaviour.quietTo'))}</span>${hours('pr-quietEnd', P.quietEnd)}</div>`)}
            ${row(esc(t('behaviour.dnd')), esc(t('behaviour.dndDesc')), switchHtml('pr-dnd', P.dnd))}
            ${row(esc(t('behaviour.welcomeBack')), '', switchHtml('pr-welcomeBack', P.welcomeBack))}
            ${row('', '', `<button class="btn small" id="pr-test"><span data-icon="chat"></span>${esc(t('behaviour.testProactive'))}</button>`)}
          </div>
        </div>
        <div class="card">
          <h2 class="card-title">${esc(t('companion.title'))}</h2>
          <div class="rows">
            ${row(esc(t('companion.enabled')), esc(t('companion.desc')), switchHtml('cp-enabled', ctx.settings.companion.enabled))}
            ${row(esc(t('companion.frequency')), '', rangeHtml({ id: 'cp-duoFrequency', min: 0, max: 100, step: 5, value: ctx.settings.companion.duoFrequency, format: pct }))}
            ${['race', 'tag', 'fight', 'hug'].map((k) => row(esc(t(`companion.${k}`)), '', switchHtml(`cp-${k}`, ctx.settings.companion[k]))).join('')}
          </div>
        </div>
        <div class="card">
          <h2 class="card-title">${esc(t('behaviour.sectionDrag'))}</h2>
          <div class="rows">
            ${row(esc(t('behaviour.drag')), '', switchHtml('dg-enabled', ctx.settings.drag.enabled))}
            ${row(esc(t('behaviour.dragReactions')), '', switchHtml('dg-reactions', ctx.settings.drag.reactions))}
          </div>
        </div>
        <div class="card">
          <h2 class="card-title">${esc(t('behaviour.sectionDesktop'))}</h2>
          <p class="hint" style="margin:0 0 6px">${esc(t('behaviour.desktopDesc'))}</p>
          <div class="rows">
            ${row(esc(t('behaviour.avoidLeft')), '', rangeHtml({ id: 'dk-avoidLeft', min: 0, max: 800, step: 10, value: ctx.settings.desktop.avoidLeft, format: (v) => `${v} px` }))}
            ${row(esc(t('behaviour.avoidRight')), '', rangeHtml({ id: 'dk-avoidRight', min: 0, max: 800, step: 10, value: ctx.settings.desktop.avoidRight, format: (v) => `${v} px` }))}
          </div>
        </div>
      </div>`);
    for (const k of ['mood', 'friendship', 'journal', 'autoJournal']) {
      root.querySelector(`#lf-${k}`).addEventListener('change', (e) => ctx.update({ life: { [k]: e.target.checked } }));
    }
    root.querySelector('#lf-reset-friendship').addEventListener('click', async () => {
      if (await ctx.api.app.confirm(t('behaviour.resetFriendshipConfirm'))) await ctx.api.life.resetFriendship();
    });
    root.querySelector('#fn-musicDance').addEventListener('change', (e) => ctx.update({ fun: { musicDance: e.target.checked } }));
    bindRange(root, 'fn-musicSensitivity', { format: pct, onCommit: (v) => ctx.update({ fun: { musicSensitivity: v } }) });
    for (const k of ['enabled', 'quietHours', 'dnd', 'welcomeBack']) {
      root.querySelector(`#pr-${k}`).addEventListener('change', (e) => ctx.update({ proactive: { [k]: e.target.checked } }));
    }
    for (const k of ['quietStart', 'quietEnd']) {
      root.querySelector(`#pr-${k}`).addEventListener('change', (e) => ctx.update({ proactive: { [k]: Number(e.target.value) } }));
    }
    bindRange(root, 'pr-frequency', { format: pct, onCommit: (v) => ctx.update({ proactive: { frequency: v } }) });
    bindRange(root, 'pr-maxPerDay', { format: (v) => String(v), onCommit: (v) => ctx.update({ proactive: { maxPerDay: v } }) });
    root.querySelector('#pr-test').addEventListener('click', () => ctx.api.ai.proactiveNow());
    for (const k of ['enabled', 'race', 'tag', 'fight', 'hug']) {
      root.querySelector(`#cp-${k}`).addEventListener('change', (e) => ctx.update({ companion: { [k]: e.target.checked } }));
    }
    bindRange(root, 'cp-duoFrequency', { format: pct, onCommit: (v) => ctx.update({ companion: { duoFrequency: v } }) });
    for (const k of ['enabled', 'reactions']) {
      root.querySelector(`#dg-${k}`).addEventListener('change', (e) => ctx.update({ drag: { [k]: e.target.checked } }));
    }
    for (const k of ['avoidLeft', 'avoidRight']) {
      bindRange(root, `dk-${k}`, { format: (v) => `${v} px`, onCommit: (v) => ctx.update({ desktop: { [k]: v } }) });
    }

    for (const k of ['cursorCatch', 'windowWalking', 'timeOfDay', 'speech', 'hunger']) {
      root.querySelector(`#fn-${k}`).addEventListener('change', (e) => ctx.update({ fun: { [k]: e.target.checked } }));
    }
    for (const [k, fmt] of [['catchChance', pct], ['carryDuration', secs], ['speechFrequency', pct], ['hungerHours', hrs]]) {
      bindRange(root, `fn-${k}`, { format: fmt, onCommit: (v) => ctx.update({ fun: { [k]: v } }) });
    }

    root.querySelectorAll('[data-persona]').forEach((el) => el.addEventListener('click', () => {
      const id = el.dataset.persona;
      const p = ctx.catalog.behaviourPresets[id];
      const patch = { preset: id };
      for (const k of Object.keys(p)) if (k !== 'weights') patch[k] = p[k];
      ctx.update({ behaviour: patch });
    }));
    root.querySelector('#bh-auto').addEventListener('change', (e) => ctx.update({ behaviour: { autonomous: e.target.checked } }));
    for (const items of Object.values(SLIDERS)) {
      for (const s of items) {
        bindRange(root, `bh-${s.key}`, {
          format: s.fmt,
          onCommit: (v) => ctx.update({ behaviour: { [s.key]: v, preset: 'custom' } })
        });
      }
    }
  };
  render();

  return {
    onSettings(settings, changed) {
      if (!changed.some((k) => ['behaviour', 'fun', 'mode', 'life', 'proactive', 'drag', 'desktop', 'companion'].some((p) => k === p || k.startsWith(`${p}.`)))) return;
      const active = document.activeElement;
      if (active && active.id && /^(bh|fn|pr|dk|cp)-/.test(active.id) && active.type === 'range') {
        // Keep the slider being dragged; refresh only the preset badges.
        root.querySelectorAll('[data-persona]').forEach((el) => el.classList.toggle('active', el.dataset.persona === settings.behaviour.preset));
        return;
      }
      render();
      import('../icons.js').then(({ hydrateIcons }) => hydrateIcons(root));
      import('../i18n.js').then(({ applyI18n }) => applyI18n(root));
    }
  };
}
