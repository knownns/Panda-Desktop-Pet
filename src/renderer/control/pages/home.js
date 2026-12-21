import { t } from '../i18n.js';
import { esc } from '../ui.js';
import { hydrateIcons } from '../icons.js';

const QUICK = [
  { id: 'feed', icon: 'leaf', cmd: { type: 'feed' } },
  { id: 'chase', icon: 'cursor', cmd: { type: 'play', name: 'chaseCursor' } },
  { id: 'jump', icon: 'arrowUp', cmd: { type: 'play', name: 'jump' } },
  { id: 'sit', icon: 'chair', cmd: { type: 'play', name: 'sit' } },
  { id: 'sleep', icon: 'moon', cmd: { type: 'play', name: 'sleep' } },
  { id: 'celebrate', icon: 'party', cmd: { type: 'play', name: 'celebrate' } },
  { id: 'roll', icon: 'roll', cmd: { type: 'play', name: 'roll' } },
  { id: 'dropIn', icon: 'cloud', cmd: { type: 'dropIn' } },
  { id: 'race', icon: 'bolt', cmd: { type: 'duo', activity: 'race' }, duo: true },
  { id: 'tag', icon: 'roll', cmd: { type: 'duo', activity: 'tag' }, duo: true },
  { id: 'fight', icon: 'sparkle', cmd: { type: 'duo', activity: 'fight' }, duo: true },
  { id: 'hug', icon: 'heart', cmd: { type: 'duo', activity: 'hug' }, duo: true },
  { id: 'callHere', icon: 'cursor', cmd: { type: 'callHere' } }
];

export function mount(root, ctx) {
  root.innerHTML = `
    <div class="page-head">
      <div>
        <h1 data-i18n="home.title"></h1>
        <p data-i18n="home.subtitle"></p>
      </div>
    </div>
    <div class="home-grid">
      <div class="stage" id="home-stage">
        <div class="stage-overlay">
          <span class="badge accent" data-i18n="home.livePreview"></span>
          <span class="badge" id="home-fps"></span>
        </div>
      </div>
      <div class="col">
        <div class="card">
          <h2 class="card-title" data-i18n="home.status"></h2>
          <div class="stats">
            <div class="stat wide"><div class="stat-label" data-i18n="home.status"></div><div class="stat-value" id="st-status"></div></div>
            <div class="stat"><div class="stat-label" data-i18n="home.behaviour"></div><div class="stat-value" id="st-behaviour"></div></div>
            <div class="stat"><div class="stat-label" data-i18n="home.animation"></div><div class="stat-value" id="st-animation"></div></div>
          </div>
          <div class="hunger" id="hunger-box">
            <div class="hunger-head"><span class="stat-label" data-i18n="home.hunger"></span><span class="badge" id="hunger-mood"></span></div>
            <div class="meter"><i id="hunger-bar"></i></div>
          </div>
          <div class="controls-row">
            <button class="btn primary" id="btn-pause"></button>
            <button class="btn" id="btn-visible"></button>
          </div>
        </div>
        <div class="card" id="home-life">
          <div class="life-row">
            <div><div class="stat-label" data-i18n="home.moodLabel"></div><div class="stat-value" id="lf-mood"></div></div>
            <div style="flex:1;min-width:0"><div class="stat-label"><span data-i18n="home.friendship"></span> · <span id="lf-level"></span></div>
              <div class="meter" style="margin-top:8px"><i id="lf-bar"></i></div></div>
          </div>
        </div>
        <div class="card">
          <h2 class="card-title" style="display:flex;justify-content:space-between;align-items:center"><span data-i18n="home.favorites"></span>
            <button class="btn small" id="fav-random"><span data-icon="shuffle"></span><span data-i18n="home.randomFavorite"></span></button></h2>
          <div class="chips" id="fav-list"></div>
        </div>
        <div class="card">
          <h2 class="card-title" data-i18n="home.quickActions"></h2>
          <div class="quick-grid">
            ${QUICK.map((q) => `<button class="quick" data-quick="${q.id}"><span data-icon="${q.icon}"></span><span data-i18n="home.actions.${q.id}"></span></button>`).join('')}
          </div>
        </div>
      </div>
    </div>`;

  const stage = root.querySelector('#home-stage');
  ctx.preview.setAppearance(ctx.settings.appearance);
  ctx.preview.setMode({ autoSpin: false });
  ctx.preview.attach(stage);

  root.querySelector('#btn-pause').addEventListener('click', () => ctx.api.app.action('togglePause'));
  root.querySelector('#btn-visible').addEventListener('click', () => ctx.api.app.action('toggleVisible'));
  root.querySelectorAll('[data-quick]').forEach((b) => {
    const q = QUICK.find((x) => x.id === b.dataset.quick);
    b.addEventListener('click', () => ctx.command(q.cmd));
  });

  function render(status) {
    const key = ctx.statusKey();
    root.querySelector('#st-status').textContent = key === 'error' ? t('errors.webgl') : t(`status.${key}`);
    const stateName = status.state ? t(`state.${status.state}`) : '—';
    root.querySelector('#st-behaviour').textContent = stateName;
    const anim = status.animation;
    const animLabel = anim && ctx.catalog.animations.some((a) => a.id === anim) ? t(`anim.${anim}.name`)
      : anim ? t(`state.${anim}`) : '—';
    root.querySelector('#st-animation').textContent = animLabel;
    root.querySelector('#home-fps').textContent = `${esc(status.fps || 0)} ${t('common.fps')}${status.display ? ` · ${t('home.display')} ${status.display}` : ''}`;

    const paused = ctx.appState.paused;
    const hidden = ctx.appState.hidden;
    const pauseBtn = root.querySelector('#btn-pause');
    pauseBtn.innerHTML = `<span data-icon="${paused ? 'play' : 'pause'}"></span>${esc(paused ? t('home.resume') : t('home.pause'))}`;
    const visBtn = root.querySelector('#btn-visible');
    visBtn.innerHTML = `<span data-icon="${hidden ? 'eye' : 'eyeOff'}"></span>${esc(hidden ? t('home.show') : t('home.hide'))}`;
    root.querySelectorAll('[data-quick]').forEach((b) => { b.disabled = paused || hidden || ctx.appState.fullscreenHidden; });
    const fun = ctx.settings.fun;
    root.querySelector('#hunger-box').hidden = !fun.hunger;
    root.querySelector('[data-quick="feed"]').hidden = !fun.hunger;
    root.querySelector('[data-quick="chase"]').hidden = !fun.cursorCatch;
    for (const q of QUICK.filter((x) => x.duo)) root.querySelector(`[data-quick="${q.id}"]`).hidden = !ctx.settings.companion.enabled || !ctx.settings.companion[q.id];
    const hunger = status.hunger || 0;
    const mood = hunger < 25 ? 'full' : hunger < 55 ? 'peckish' : hunger < 85 ? 'hungry' : 'starving';
    const bar = root.querySelector('#hunger-bar');
    bar.style.width = `${Math.max(3, 100 - hunger)}%`;
    bar.dataset.mood = mood;
    const moodEl = root.querySelector('#hunger-mood');
    moodEl.textContent = `${t(`home.mood.${mood}`)}${status.onWindow ? ` · ${t('home.onWindow')}` : ''}`;
    moodEl.className = `badge ${mood === 'full' || mood === 'peckish' ? 'accent' : 'warn'}`;
    hydrateIcons(root);
    if (!paused && !hidden) ctx.preview.mirror(anim);
  }

  render(ctx.petStatus);

  function renderLife(snap) {
    const box = root.querySelector('#home-life');
    const s = ctx.settings;
    box.hidden = !s.life.mood && !s.life.friendship;
    if (!snap) return;
    root.querySelector('#lf-mood').textContent = s.life.mood ? t(`life.moods.${snap.mood}`) : '—';
    const f = snap.friendship;
    root.querySelector('#lf-level').textContent = s.life.friendship ? `${t(`life.levels.${f.level}`)} (${t('life.level', { n: f.level })})` : '—';
    const pct = f.nextAt ? ((f.points - f.prevAt) / (f.nextAt - f.prevAt)) * 100 : 100;
    root.querySelector('#lf-bar').style.width = `${Math.max(3, Math.min(100, pct))}%`;
  }
  function renderFavs() {
    const favs = ctx.settings.favorites;
    const box = root.querySelector('#fav-list');
    box.innerHTML = favs.length ? favs.map((id) => `<button class="chip" data-fav="${id}">${esc(t(`anim.${id}.name`))}</button>`).join('')
      : `<span class="hint">${esc(t('home.noFavorites'))}</span>`;
    root.querySelector('#fav-random').disabled = !favs.length;
  }
  root.querySelector('#fav-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-fav]');
    if (b) ctx.command({ type: 'play', name: b.dataset.fav });
  });
  root.querySelector('#fav-random').addEventListener('click', () => {
    const favs = ctx.settings.favorites;
    if (favs.length) ctx.command({ type: 'play', name: favs[Math.floor(Math.random() * favs.length)] });
  });
  renderLife(ctx.life);
  renderFavs();

  return {
    onStatus: render,
    onLife: renderLife,
    onSettings(settings, changed) {
      if (changed.some((k) => k.startsWith('appearance'))) ctx.preview.setAppearance(settings.appearance);
      if (changed.some((k) => k.startsWith('fun') || k.startsWith('companion'))) render(ctx.petStatus);
      if (changed.includes('favorites')) renderFavs();
      if (changed.some((k) => k.startsWith('life'))) renderLife(ctx.life);
    }
  };
}
