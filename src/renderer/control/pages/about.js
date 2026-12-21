import { t } from '../i18n.js';
import { esc } from '../ui.js';
import { icon } from '../icons.js';

export function mount(root, ctx) {
  const features = t('about.features');
  root.innerHTML = `
    <div class="page-head">
      <div>
        <h1 data-i18n="about.title"></h1>
      </div>
    </div>
    <div class="card" style="margin-bottom:20px">
      <div class="about-hero">
        <div class="stage" id="ab-stage"></div>
        <div>
          <h2>${esc(t('app.name'))}</h2>
          <div class="badge accent" style="margin-bottom:12px">${esc(t('about.version', { v: ctx.boot.version }))}</div>
          <p style="color:var(--ink-2);margin:0;max-width:62ch">${esc(t('about.description'))}</p>
        </div>
      </div>
    </div>
    <div class="settings-grid">
      <div class="card">
        <h2 class="card-title" data-i18n="about.featuresTitle"></h2>
        <ul class="feature-list">${(Array.isArray(features) ? features : []).map((f) => `<li>${icon('check')}<span>${esc(f)}</span></li>`).join('')}</ul>
      </div>
      <div class="card">
        <h2 class="card-title" data-i18n="about.techTitle"></h2>
        <dl class="kv">
          <dt>Electron</dt><dd>${esc(ctx.boot.versions.electron)}</dd>
          <dt>Chromium</dt><dd>${esc(ctx.boot.versions.chrome)}</dd>
          <dt>three.js</dt><dd>r180 · WebGL 2</dd>
          <dt>${esc(t('about.dataTitle'))}</dt><dd>${esc(ctx.boot.dataPath)}</dd>
          <dt>©</dt><dd>${esc(t('about.licence'))}</dd>
        </dl>
      </div>
    </div>`;
  ctx.preview.setMode({ autoSpin: true });
  ctx.preview.attach(root.querySelector('#ab-stage'));
  return {};
}
