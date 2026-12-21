import { t } from '../i18n.js';
import { esc, rangeHtml, bindRange, switchHtml, row, toast } from '../ui.js';
import { hydrateIcons } from '../icons.js';
import { applyI18n } from '../i18n.js';
import { bindNamingCard } from '../naming.js';

const fps = (v) => `${v} ${t('common.fps')}`;

export function mount(root, ctx) {
  const render = () => {
    const s = ctx.settings;
    const sys = s.system;
    const seg = (id, options, value) => `<div class="segmented" id="${id}">${options.map(([v, label]) => `<button data-v="${v}" class="${v === value ? 'active' : ''}">${esc(label)}</button>`).join('')}</div>`;
    root.innerHTML = `
      <div class="page-head">
        <div>
          <h1 data-i18n="settings.title"></h1>
          <p data-i18n="settings.subtitle"></p>
        </div>
      </div>
      <div class="settings-grid">
        <div class="card">
          <h2 class="card-title" data-i18n="settings.sectionGeneral"></h2>
          <div class="rows">
            <div class="row" style="flex-direction:column;align-items:stretch">
              <div class="row-text"><div class="row-title">${esc(t('settings.language'))}</div><div class="row-desc">${esc(t('settings.languageDesc'))}</div></div>
              <div class="lang-grid" id="st-lang">
                ${ctx.catalog.languages.map((l) => `<button class="lang ${l.code === s.language ? 'active' : ''}" data-lang="${l.code}"><b>${l.flag}</b>${esc(l.name)}</button>`).join('')}
              </div>
            </div>
            ${row(esc(t('settings.theme')), '', seg('st-theme', [['system', t('settings.themes.system')], ['light', t('settings.themes.light')], ['dark', t('settings.themes.dark')]], s.theme))}
            ${row(esc(t('settings.startWithWindows')), esc(t('settings.startWithWindowsDesc')), switchHtml('st-autostart', sys.startWithWindows))}
          </div>
        </div>

        <div class="card">
          <h2 class="card-title" data-i18n="settings.sectionMonitors"></h2>
          <div class="rows">
            ${row(esc(t('settings.roam')), esc(t('settings.roamDesc')), switchHtml('st-roam', sys.multiMonitorRoam))}
            ${row(esc(t('settings.startDisplay')), esc(t('settings.displaysFound', { n: ctx.boot.displays.length })), seg('st-display', [['primary', t('settings.startDisplays.primary')], ['cursor', t('settings.startDisplays.cursor')]], sys.startDisplay))}
          </div>
        </div>

        <div class="card">
          <h2 class="card-title" data-i18n="settings.sectionPerformance"></h2>
          <div class="rows">
            ${row(esc(t('settings.fpsLimit')), '', rangeHtml({ id: 'st-fps', min: 15, max: 144, step: 1, value: sys.fpsLimit, format: fps }))}
            ${row(esc(t('settings.renderQuality')), '', seg('st-quality', [['low', t('settings.qualities.low')], ['medium', t('settings.qualities.medium')], ['high', t('settings.qualities.high')]], sys.renderQuality))}
            ${row(esc(t('settings.idleFpsSaver')), esc(t('settings.idleFpsSaverDesc')), switchHtml('st-idlefps', sys.idleFpsSaver))}
          </div>
        </div>

        <div class="card">
          <h2 class="card-title" data-i18n="settings.sectionOverlay"></h2>
          <div class="rows">
            ${row(esc(t('settings.alwaysOnTop')), '', switchHtml('st-top', sys.alwaysOnTop))}
            ${row(esc(t('settings.reassertTopmost')), '', switchHtml('st-reassert', sys.reassertTopmost, sys.alwaysOnTop ? '' : 'disabled'))}
            ${row(esc(t('settings.hideOnFullscreen')), esc(t('settings.hideOnFullscreenDesc')), switchHtml('st-fullscreen', sys.hideOnFullscreen))}
          </div>
        </div>

        <div class="card">
          <h2 class="card-title" data-i18n="settings.sectionNotifications"></h2>
          <div class="rows">
            ${row(esc(t('settings.notifications')), '', switchHtml('st-notify', sys.notifications))}
            ${row(esc(t('settings.notifyTray')), '', switchHtml('st-notify-tray', sys.notifyTray, sys.notifications ? '' : 'disabled'))}
            ${row(esc(t('settings.notifyFullscreen')), '', switchHtml('st-notify-fs', sys.notifyFullscreen, sys.notifications ? '' : 'disabled'))}
            ${row(esc(t('settings.notifyHungry')), '', switchHtml('st-notify-hungry', sys.notifyHungry, sys.notifications ? '' : 'disabled'))}
          </div>
        </div>

        <div class="card" id="st-ai-card">
          <h2 class="card-title">AI · Ollama</h2>
          <div class="rows">
            ${row(esc(t('ai.enabled')), esc(t('ai.enabledDesc')), switchHtml('st-ai-on', s.ai.enabled))}
            ${row(esc(t('ai.provider')), '', `<span class="badge accent">${esc(t('ai.providerName'))}</span>`)}
            ${row(esc(t('ai.status')), '<span id="st-ai-hint"></span>', `<span class="badge" id="st-ai-status">${esc(t('ai.states.checking'))}</span>`)}
            ${row(esc(t('ai.model')), '', `<div class="field-row"><select class="field" id="st-ai-model" style="min-width:180px"></select><button class="icon-btn small" id="st-ai-refresh" data-icon="reset" title="${esc(t('ai.refresh'))}"></button></div>`)}
            ${row(esc(t('ai.server')), '', `<input class="field" id="st-ai-url" style="width:220px" value="${esc(s.ai.baseUrl)}" spellcheck="false">`)}
            ${row(esc(t('ai.temperature')), '', rangeHtml({ id: 'st-ai-temp', min: 0, max: 1.5, step: 0.05, value: s.ai.temperature, format: (v) => Number(v).toFixed(2) }))}
            ${row(esc(t('ai.bubbleReplies')), '', switchHtml('st-ai-bubble', s.ai.bubbleReplies))}
            ${row(esc(t('ai.memory')), '', switchHtml('st-ai-memory', s.ai.memory))}
            <div class="row" style="justify-content:flex-start;gap:8px;flex-wrap:wrap">
              <button class="btn small" id="st-ai-install"><span data-icon="globe"></span>${esc(t('ai.install'))}</button>
              <button class="btn small" id="st-ai-start"><span data-icon="play"></span>${esc(t('ai.start'))}</button>
            </div>
          </div>
        </div>

        <div class="card">
          <h2 class="card-title">${esc(t('identity.character'))}</h2>
          <div class="rows">
            ${row(esc(t('identity.character')), '', `<span class="badge">${esc(t('identity.characterPanda'))} 🐼</span>`)}
            ${row(esc(t('identity.nameLabel')), '', `<b id="st-id-name">${esc(ctx.identity && ctx.identity.named ? ctx.identity.name : t('identity.unnamed'))}</b>`)}
            <div class="row" style="flex-direction:column;align-items:stretch">
              <div class="field-row"><input class="field" id="name-input" style="flex:1" maxlength="60" placeholder="${esc(t('identity.namePlaceholder'))}"><button class="btn" id="name-ok">${esc(t('identity.rename'))}</button></div>
              <div class="error-text" id="name-err"></div>
            </div>
            ${row(esc(t('identity.personality')), '', seg('st-id-style', [['playful', t('identity.styles.playful')], ['gentle', t('identity.styles.gentle')], ['witty', t('identity.styles.witty')]], (ctx.identity && ctx.identity.personality && ctx.identity.personality.style) || 'playful'))}
            <div class="row" style="flex-direction:column;align-items:stretch">
              <div class="row-text"><div class="row-title">${esc(t('ai.facts'))}</div><div class="row-desc">${esc(t('ai.factsDesc', { name: (ctx.identity && ctx.identity.name) || 'Panda' }))}</div></div>
              <div id="st-facts" class="facts"></div>
            </div>
            ${row(esc(t('ai.clearChats')), '', `<button class="btn danger small" id="st-clear-chats"><span data-icon="trash"></span>${esc(t('common.delete'))}</button>`)}
          </div>
        </div>

        <div class="card">
          <h2 class="card-title" data-i18n="settings.sectionReset"></h2>
          <div class="rows">
            ${row(esc(t('settings.reset')), esc(t('settings.resetDesc')), `<button class="btn danger" id="st-reset"><span data-icon="reset"></span>${esc(t('common.reset'))}</button>`)}
            ${row(esc(t('about.dataTitle')), esc(t('about.dataDesc')), `<button class="btn" id="st-folder"><span data-icon="folder"></span>${esc(t('settings.openDataFolder'))}</button>`)}
          </div>
        </div>
      </div>`;

    const $ = (q) => root.querySelector(q);
    const sysPatch = (k) => (e) => ctx.update({ system: { [k]: e.target.checked } });
    root.querySelectorAll('#st-lang [data-lang]').forEach((b) => b.addEventListener('click', () => ctx.update({ language: b.dataset.lang })));
    const bindSeg = (id, fn) => $(id).addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]');
      if (b) fn(b.dataset.v);
    });
    bindSeg('#st-theme', (v) => ctx.update({ theme: v }));
    bindSeg('#st-display', (v) => ctx.update({ system: { startDisplay: v } }));
    bindSeg('#st-quality', (v) => ctx.update({ system: { renderQuality: v } }));
    $('#st-autostart').addEventListener('change', sysPatch('startWithWindows'));
    $('#st-roam').addEventListener('change', sysPatch('multiMonitorRoam'));
    $('#st-idlefps').addEventListener('change', sysPatch('idleFpsSaver'));
    $('#st-top').addEventListener('change', sysPatch('alwaysOnTop'));
    $('#st-reassert').addEventListener('change', sysPatch('reassertTopmost'));
    $('#st-fullscreen').addEventListener('change', sysPatch('hideOnFullscreen'));
    $('#st-notify').addEventListener('change', sysPatch('notifications'));
    $('#st-notify-tray').addEventListener('change', sysPatch('notifyTray'));
    $('#st-notify-fs').addEventListener('change', sysPatch('notifyFullscreen'));
    $('#st-notify-hungry').addEventListener('change', sysPatch('notifyHungry'));
    bindRange(root, 'st-fps', { format: fps, onCommit: (v) => ctx.update({ system: { fpsLimit: v } }) });
    $('#st-folder').addEventListener('click', () => ctx.api.app.openDataFolder());

    // ---- AI
    $('#st-ai-on').addEventListener('change', (e) => ctx.update({ ai: { enabled: e.target.checked } }));
    $('#st-ai-bubble').addEventListener('change', (e) => ctx.update({ ai: { bubbleReplies: e.target.checked } }));
    $('#st-ai-memory').addEventListener('change', (e) => ctx.update({ ai: { memory: e.target.checked } }));
    $('#st-ai-url').addEventListener('change', (e) => ctx.update({ ai: { baseUrl: e.target.value.trim() || 'http://127.0.0.1:11434' } }));
    $('#st-ai-model').addEventListener('change', (e) => ctx.update({ ai: { model: e.target.value } }));
    bindRange(root, 'st-ai-temp', { format: (v) => Number(v).toFixed(2), onCommit: (v) => ctx.update({ ai: { temperature: v } }) });
    $('#st-ai-refresh').addEventListener('click', () => loadAi(true));
    $('#st-ai-install').addEventListener('click', () => ctx.api.app.openExternal('https://ollama.com/download'));
    $('#st-ai-start').addEventListener('click', async () => {
      await ctx.api.ai.startOllama();
      setTimeout(() => loadAi(true), 2500);
    });

    // ---- Identity
    bindNamingCard(root, ctx, {
      confirmRename: true,
      noFocus: true,
      onDone: (name) => {
        $('#st-id-name').textContent = name;
        $('#name-input').value = '';
        toast(t('identity.thanks', { name }));
      }
    });
    $('#st-id-style').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-v]');
      if (!b) return;
      await ctx.api.identity.setPersonality(b.dataset.v);
      ctx.identity = await ctx.api.identity.get();
      $('#st-id-style').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    });
    $('#st-clear-chats').addEventListener('click', async () => {
      if (await ctx.api.app.confirm(t('ai.clearChatsConfirm'))) await ctx.api.ai.clearConversations();
    });
    loadFacts();
    loadAi(false);
    $('#st-reset').addEventListener('click', async () => {
      const ok = await ctx.api.app.confirm(t('settings.resetConfirm'));
      if (!ok) return;
      ctx.settings = await ctx.api.settings.reset();
      ctx.drafts = {};
      ctx.preview.setAppearance(ctx.settings.appearance);
      render();
      hydrateIcons(root);
      applyI18n(root);
      toast(t('settings.resetDone'));
    });
  };
  async function loadFacts() {
    const box = root.querySelector('#st-facts');
    if (!box) return;
    const facts = await ctx.api.ai.facts();
    box.innerHTML = facts.length ? facts.map((f) => `<div class="fact"><span>${esc(f.text)}</span><button class="icon-btn small" data-fact="${f.id}" data-icon="trash"></button></div>`).join('')
      : `<div class="hint">${esc(t('ai.noFacts'))}</div>`;
    hydrateIcons(box);
    box.querySelectorAll('[data-fact]').forEach((b) => b.addEventListener('click', async () => {
      await ctx.api.ai.forget(b.dataset.fact);
      loadFacts();
    }));
  }

  async function loadAi(force) {
    const st = await ctx.api.ai.status(force);
    const badge = root.querySelector('#st-ai-status');
    const sel = root.querySelector('#st-ai-model');
    const hint = root.querySelector('#st-ai-hint');
    if (!badge) return;
    if (!st) return;
    const key = st.ready ? 'ready' : (st.error || 'notRunning');
    badge.textContent = `${t(`ai.states.${key}`)}${st.version ? ` · v${st.version}` : ''}`;
    badge.className = `badge ${st.ready ? 'accent' : 'warn'}`;
    const rec = await ctx.api.ai.recommended();
    hint.textContent = st.ready ? '' : (key === 'noModel' || key === 'notRunning' || key === 'notInstalled' ? t('ai.pullHint', { model: rec[0] }) : '');
    const models = st.models.length ? st.models : [];
    sel.innerHTML = models.length ? models.map((m) => `<option value="${esc(m)}" ${m === st.model ? 'selected' : ''}>${esc(m)}</option>`).join('')
      : `<option value="">—</option>`;
    sel.disabled = !models.length;
    root.querySelector('#st-ai-start').hidden = st.running || !st.installed;
    root.querySelector('#st-ai-install').hidden = st.installed;
  }

  render();

  return {
    onSettings(settings, changed) {
      const active = document.activeElement;
      if (active && active.id === 'st-fps') return;
      if (active && active.id && active.id.startsWith('st-ai')) return;
      if (changed.some((k) => k.startsWith('system') || k === 'theme' || k.startsWith('ai.'))) {
        render();
        hydrateIcons(root);
        applyI18n(root);
      }
    }
  };
}
