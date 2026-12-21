import { initI18n, setLanguage, applyI18n, t } from './i18n.js';
import { hydrateIcons, pandaMark, icon } from './icons.js';
import { PandaPreview } from './preview.js';
import { toast, esc } from './ui.js';
import * as home from './pages/home.js';
import * as customize from './pages/customize.js';
import * as animations from './pages/animations.js';
import * as behaviour from './pages/behaviour.js';
import * as settingsPage from './pages/settings.js';
import * as about from './pages/about.js';
import * as chatPage from './pages/chat.js';
import * as journal from './pages/journal.js';
import * as games from './pages/games.js';
import * as focusPage from './pages/focus.js';
import { namingCardHtml, bindNamingCard } from './naming.js';

const api = window.panda;
const PAGES = { home, chat: chatPage, customize, animations, behaviour, focus: focusPage, games, journal, settings: settingsPage, about };

const boot = await api.bootstrap();
initI18n(boot.locales, boot.settings.language);

const ctx = {
  api,
  boot,
  catalog: boot.catalog,
  settings: boot.settings,
  petStatus: boot.petStatus,
  identity: boot.identity || { named: false, name: null },
  life: boot.life || null,
  appState: boot.appState,
  preview: new PandaPreview({ quality: boot.settings.system.renderQuality === 'low' ? 'medium' : 'high' }),
  drafts: {},
  async update(patch) {
    try {
      ctx.settings = await api.settings.update(patch);
    } catch {
      toast(t('errors.saveFailed'), { type: 'error' });
    }
    return ctx.settings;
  },
  command(cmd) {
    api.pet.command(cmd);
  },
  navigate(page) {
    location.hash = page;
  }
};
window.__ctx = boot.testMode ? ctx : undefined;

ctx.preview.setAppearance(ctx.settings.appearance);
ctx.preview.setLayers(ctx.settings);

// ------------------------------------------------------------------ theme
const media = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const pref = ctx.settings.theme;
  const dark = pref === 'dark' || (pref === 'system' && media.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
media.addEventListener('change', applyTheme);
applyTheme();

// ------------------------------------------------------------------ shell
document.getElementById('title-mark').innerHTML = pandaMark();
hydrateIcons();
applyI18n();

document.querySelectorAll('[data-win]').forEach((b) => {
  b.addEventListener('click', () => api.window.control(b.dataset.win));
});
document.getElementById('sb-pause').addEventListener('click', () => api.app.action('togglePause'));
document.getElementById('sb-visible').addEventListener('click', () => api.app.action('toggleVisible'));

function statusKey() {
  const s = ctx.appState;
  if (ctx.petStatus.status === 'error') return 'error';
  if (s.hidden) return 'hidden';
  if (s.fullscreenHidden) return 'fullscreen';
  if (s.paused) return 'paused';
  return ctx.petStatus.status || 'active';
}
ctx.statusKey = statusKey;

function renderSidebarStatus() {
  const key = statusKey();
  const pill = document.getElementById('sidebar-status');
  pill.dataset.status = key;
  const text = key === 'error' ? t('errors.webgl') : t(`status.${key}`);
  pill.querySelector('.status-text').textContent = text;
  pill.title = text;
  const pauseBtn = document.getElementById('sb-pause');
  pauseBtn.dataset.icon = ctx.appState.paused ? 'play' : 'pause';
  pauseBtn.title = ctx.appState.paused ? t('home.resume') : t('home.pause');
  pauseBtn.classList.toggle('active', ctx.appState.paused);
  const visBtn = document.getElementById('sb-visible');
  visBtn.dataset.icon = ctx.appState.hidden ? 'eyeOff' : 'eye';
  visBtn.title = ctx.appState.hidden ? t('home.show') : t('home.hide');
  visBtn.classList.toggle('active', ctx.appState.hidden);
  hydrateIcons(document.querySelector('.sidebar'));
}

// ------------------------------------------------------------------ router
const content = document.getElementById('content');
let current = null;
let currentName = null;

function mount(name) {
  if (!PAGES[name]) name = 'home';
  if (current && current.unmount) current.unmount();
  ctx.preview.detach();
  currentName = name;
  content.innerHTML = '';
  content.scrollTop = 0;
  const root = document.createElement('section');
  root.className = 'page';
  root.dataset.page = name;
  content.appendChild(root);
  current = PAGES[name].mount(root, ctx) || {};
  hydrateIcons(root);
  applyI18n(root);
  document.querySelectorAll('.nav-item').forEach((a) => a.classList.toggle('active', a.dataset.page === name));
}

function route() {
  mount((location.hash || '#home').slice(1));
}
window.addEventListener('hashchange', route);
api.app.onNavigate((page) => { if (location.hash.slice(1) === page) route(); else location.hash = page; });

// ------------------------------------------------------------------ live updates
api.settings.onChange(({ settings, changed }) => {
  const prevLang = ctx.settings.language;
  ctx.settings = settings;
  if (changed.includes('theme')) applyTheme();
  if (changed.some((k) => k.startsWith('animations.breathe') || k.startsWith('animations.blink'))) ctx.preview.setLayers(settings);
  if (settings.language !== prevLang) {
    setLanguage(settings.language);
    applyI18n();
    renderSidebarStatus();
    mount(currentName);
    return;
  }
  if (current && current.onSettings) current.onSettings(settings, changed);
});

api.pet.onStatus((status) => {
  ctx.petStatus = status;
  renderSidebarStatus();
  if (current && current.onStatus) current.onStatus(status);
});

api.app.onState((state) => {
  ctx.appState = state;
  renderSidebarStatus();
  if (current && current.onStatus) current.onStatus(ctx.petStatus);
});

api.app.onError((key) => toast(t(key), { type: 'error', ms: 4200 }));
api.identity.onChange((id) => { ctx.identity = id; });
api.life.onUpdate((snap) => {
  ctx.life = snap;
  if (current && current.onLife) current.onLife(snap);
});

/** Naming step: shown after the language choice and whenever Panda still has no name. */
function showNaming({ allowLater = true } = {}) {
  const el = document.getElementById('onboarding');
  el.innerHTML = `<div class="onboard-card" role="dialog" aria-modal="true">${namingCardHtml({ allowLater })}</div>`;
  el.hidden = false;
  bindNamingCard(el, ctx, {
    onDone: () => { el.hidden = true; if (currentName === 'chat' || currentName === 'home') mount(currentName); },
    onLater: () => { el.hidden = true; }
  });
}

// ------------------------------------------------------------------ onboarding
function showOnboarding() {
  const el = document.getElementById('onboarding');
  let chosen = ctx.settings.language;
  const render = () => {
    el.innerHTML = `<div class="onboard-card" role="dialog" aria-modal="true">
      <span class="mark">${pandaMark()}</span>
      <h1>${esc(t('onboarding.title'))}</h1>
      <p>${esc(t('onboarding.subtitle'))}</p>
      <div class="lang-grid">
        ${ctx.catalog.languages.map((l) => `<button class="lang ${l.code === chosen ? 'active' : ''}" data-lang="${l.code}"><b>${l.flag}</b>${esc(l.name)}</button>`).join('')}
      </div>
      <div class="onboard-foot">
        <span class="hint">${esc(t('onboarding.hint'))}</span>
        <button class="btn accent" id="onboard-go">${esc(t('onboarding.continue'))} ${icon('arrowUp', 'style="transform:rotate(90deg)"')}</button>
      </div>
    </div>`;
    el.querySelectorAll('[data-lang]').forEach((b) => b.addEventListener('click', async () => {
      chosen = b.dataset.lang;
      await ctx.update({ language: chosen });
      render();
    }));
    el.querySelector('#onboard-go').addEventListener('click', async () => {
      await ctx.update({ language: chosen, firstRunComplete: true });
      el.hidden = true;
      if (!ctx.identity.named) showNaming({ allowLater: true });
    });
  };
  render();
  el.hidden = false;
}

// ------------------------------------------------------------------ start
renderSidebarStatus();
route();
if (!ctx.settings.firstRunComplete) showOnboarding();
else if (!ctx.identity.named) showNaming({ allowLater: true });
if (boot.loadError) toast(t(boot.loadError), { type: 'error', ms: 5000 });
