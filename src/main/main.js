'use strict';

const path = require('path');
const {
  app, BrowserWindow, Tray, Menu, ipcMain, screen, nativeImage, Notification, shell, dialog, globalShortcut
} = require('electron');
const { SettingsStore } = require('./store');
const { catalog } = require('./defaults');
const { loadLocales, createTranslator } = require('./i18n');
const { createFullscreenDetector } = require('./fullscreen');
const { createWin32, computePlatforms } = require('./win32');
const { setupCompanion } = require('./companion');
const { setupFocus } = require('./focus');

const ROOT = path.join(__dirname, '..', '..');
const ASSETS = path.join(ROOT, 'assets');
const PRELOAD = path.join(__dirname, '..', 'preload', 'preload.js');
const PET_BASE_SIZE = 240; // DIP, scaled by appearance.size
const PET_HEADROOM = 70;    // extra DIP above the panda for speech bubbles

const argv = process.argv.slice(1);
const STARTED_HIDDEN = argv.includes('--autostart');
const TEST_MODE = process.env.PANDA_TEST === '1';

if (TEST_MODE || process.env.PANDA_SOFTWARE_GL === '1') {
  // Headless CI / VMs without a GPU: render WebGL through SwiftShader.
  app.commandLine.appendSwitch('use-angle', 'swiftshader');
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
  app.commandLine.appendSwitch('ignore-gpu-blocklist');
}
if (process.env.PANDA_USER_DATA) app.setPath('userData', process.env.PANDA_USER_DATA);
app.setAppUserModelId('com.knownns.pandadesktoppet');

if (!TEST_MODE && !app.requestSingleInstanceLock()) {
  app.quit();
}

/** @type {SettingsStore} */
let store;
let t;
let locales;
let petWin = null;
let koalaWin = null; // companion character window
let controlWin = null;
let tray = null;
let quitting = false;
let cursorTimer = null;
let topmostTimer = null;
let fullscreenTimer = null;
let fullscreenHidden = false;
let petStatus = { status: 'starting', state: 'intro', animation: 'fall', fps: 0, display: 0 };
const fullscreen = createFullscreenDetector();
const win32 = createWin32();
let platformTimer = null;
let lastPlatformsJson = '';
let holding = null; // cursor currently carried by the panda
let companion = null;
let focus = null;
const testLog = { held: [], released: [] };
if (TEST_MODE) global.__pandaTest = { testLog, get holding() { return holding; } };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function settings() {
  return store.get();
}

function displaysPayload() {
  const primary = screen.getPrimaryDisplay();
  return screen.getAllDisplays().map((d) => ({
    id: d.id,
    primary: d.id === primary.id,
    bounds: d.bounds,
    workArea: d.workArea,
    scaleFactor: d.scaleFactor
  }));
}

function broadcast(channel, payload) {
  for (const win of [petWin, koalaWin, controlWin]) {
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  }
}

function petSize() {
  const s = settings().appearance.size;
  const side = Math.round(PET_BASE_SIZE * s);
  return { width: side, height: side + Math.round(PET_HEADROOM * s) };
}

function appState() {
  const st = settings().state;
  return { paused: st.paused, hidden: st.hidden, fullscreenHidden };
}

function pushAppState() {
  broadcast('app:state', appState());
  rebuildTrayMenu();
}

function notify(titleKey, bodyKey, typeKey, bodyText) {
  const sys = settings().system;
  if (!sys.notifications || (typeKey && !sys[typeKey])) return;
  if (!Notification.isSupported()) return;
  const n = new Notification({
    title: t(titleKey),
    body: bodyText || t(bodyKey),
    icon: path.join(ASSETS, 'icon.png'),
    silent: true
  });
  n.show();
}

// ---------------------------------------------------------------------------
// Pet overlay window
// ---------------------------------------------------------------------------

function allPets() {
  return [petWin, koalaWin].filter((w) => w && !w.isDestroyed());
}

function sendToPets(channel, payload) {
  for (const w of allPets()) w.webContents.send(channel, payload);
}

function companionEnabled() {
  return settings().companion.enabled;
}

function createPetWindow(character = 'panda') {
  const { width, height } = petSize();
  const sys = settings().system;
  const startDisplay = sys.startDisplay === 'cursor'
    ? screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    : screen.getPrimaryDisplay();
  const wa = startDisplay.workArea;

  const win = new BrowserWindow({
    width,
    height,
    x: Math.round(wa.x + wa.width / 2 - width / 2),
    y: wa.y - height,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: false,
    hasShadow: false,
    thickFrame: false,
    alwaysOnTop: sys.alwaysOnTop,
    title: 'Panda',
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      spellcheck: false
    }
  });

  if (sys.alwaysOnTop) win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true, { forward: true });
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'pet', 'index.html'), { query: { character } });
  win.character = character;
  if (character === 'koala') {
    koalaWin = win;
    win.on('closed', () => { if (koalaWin === win) koalaWin = null; });
  } else {
    petWin = win;
    win.on('closed', () => { if (petWin === win) petWin = null; });
  }
  win.webContents.on('render-process-gone', () => {
    if (quitting) return;
    setTimeout(() => {
      if (character === 'panda' && !petWin) createPetWindow('panda');
      if (character === 'koala' && !koalaWin && companionEnabled()) createPetWindow('koala');
    }, 1000);
  });
  return win;
}

function syncCompanionWindow() {
  if (companionEnabled() && !koalaWin) createPetWindow('koala');
  if (!companionEnabled() && koalaWin) {
    koalaWin.destroy();
    koalaWin = null;
    if (petWin) petWin.webContents.send('pet:peer', null);
  }
}

function setPetVisible(visible, only) {
  const shouldShow = visible && !settings().state.hidden && !fullscreenHidden;
  for (const w of only ? [only] : allPets()) {
    if (!w.ready) continue;
    if (shouldShow && !w.isVisible()) w.showInactive();
    if (!shouldShow && w.isVisible()) w.hide();
  }
}

function startCursorFeed() {
  clearInterval(cursorTimer);
  cursorTimer = setInterval(() => {
    if (!petWin || petWin.isDestroyed() || !petWin.isVisible() || settings().state.paused) return;
    const p = screen.getCursorScreenPoint();
    sendToPets('pet:cursor', p);
  }, 33);
}

function startTopmostKeeper() {
  clearInterval(topmostTimer);
  topmostTimer = setInterval(() => {
    const sys = settings().system;
    if (!sys.alwaysOnTop || !sys.reassertTopmost) return;
    for (const w of allPets()) {
      if (!w.isVisible()) continue;
      w.setAlwaysOnTop(true, 'screen-saver');
      w.moveTop();
    }
  }, 4000);
}

function startFullscreenWatcher() {
  clearInterval(fullscreenTimer);
  if (!fullscreen.available) return;
  fullscreenTimer = setInterval(() => {
    const want = settings().system.hideOnFullscreen && fullscreen.isFullscreen();
    if (want === fullscreenHidden) return;
    fullscreenHidden = want;
    setPetVisible(true);
    sendToPets('pet:command', { type: fullscreenHidden ? 'suspend' : 'unsuspend' });
    if (fullscreenHidden) notify('notify.fullscreenTitle', 'notify.fullscreenBody', 'notifyFullscreen');
    pushAppState();
  }, 1500);
}

// ---------------------------------------------------------------------------
// Window platforms (the panda can walk on top edges of other windows)
// ---------------------------------------------------------------------------

function petHandles() {
  return allPets().map((w) => {
    const buf = w.getNativeWindowHandle();
    return buf.length >= 8 ? buf.readBigUInt64LE(0) : BigInt(buf.readUInt32LE(0));
  });
}

function startPlatformWatcher() {
  clearInterval(platformTimer);
  if (!win32.available) return;
  platformTimer = setInterval(() => {
    if (!petWin || petWin.isDestroyed() || !petWin.isVisible()) return;
    const s = settings();
    let platforms = [];
    if (s.fun.windowWalking && !s.state.paused) {
      const exclude = petHandles();
      const wins = win32.listWindows(exclude).map((w) => ({
        ...w,
        handle: String(w.handle),
        rect: screen.screenToDipRect(null, w.rect)
      }));
      platforms = computePlatforms(wins, displaysPayload());
    }
    const json = JSON.stringify(platforms);
    if (json === lastPlatformsJson) return;
    lastPlatformsJson = json;
    sendToPets('pet:platforms', platforms);
  }, 150);
}

// ---------------------------------------------------------------------------
// Cursor carrying (safe by design: shake free, Esc, click the panda, timeouts)
// ---------------------------------------------------------------------------

const HOLD_MAX_MS = 15000;
const HOLD_STALE_MS = 450;
const STRUGGLE_LIMIT = 420;
let holdWatchdog = null;

function setCursorDip(p) {
  if (!win32.available) return false;
  const phys = screen.dipToScreenPoint ? screen.dipToScreenPoint(p) : p;
  return win32.setCursorPos(phys.x, phys.y);
}

function releaseCursor(reason) {
  if (!holding) return;
  holding = null;
  clearInterval(holdWatchdog);
  try { globalShortcut.unregister('Escape'); } catch { /* not registered */ }
  testLog.released.push(reason);
  if (reason !== 'pet' && petWin && !petWin.isDestroyed()) petWin.webContents.send('pet:cursorReleased', { reason });
}

function holdCursor(p) {
  const now = Date.now();
  if (!holding) {
    holding = { started: now, last: now, lastSet: null, struggle: 0 };
    try { globalShortcut.register('Escape', () => releaseCursor('escape')); } catch { /* in use */ }
    clearInterval(holdWatchdog);
    holdWatchdog = setInterval(() => {
      if (!holding) return;
      const t0 = Date.now();
      if (t0 - holding.last > HOLD_STALE_MS) releaseCursor('stale');
      else if (t0 - holding.started > HOLD_MAX_MS) releaseCursor('timeout');
    }, 100);
  }
  holding.last = now;
  // Struggle detection only makes sense where the cursor can really be moved (Windows).
  if (holding.lastSet && win32.available) {
    const cur = screen.getCursorScreenPoint();
    const dev = Math.hypot(cur.x - holding.lastSet.x, cur.y - holding.lastSet.y);
    holding.struggle = holding.struggle * 0.9 + (dev > 6 ? dev : 0);
    if (holding.struggle > STRUGGLE_LIMIT) {
      releaseCursor('escaped');
      return;
    }
  }
  const target = { x: Math.round(p.x), y: Math.round(p.y) };
  setCursorDip(target);
  holding.lastSet = target;
  if (TEST_MODE) testLog.held.push(target);
}

// ---------------------------------------------------------------------------
// Control Center window
// ---------------------------------------------------------------------------

function createControlWindow(page) {
  if (controlWin && !controlWin.isDestroyed()) {
    if (controlWin.isMinimized()) controlWin.restore();
    controlWin.show();
    controlWin.focus();
    if (page) controlWin.webContents.send('nav:go', page);
    return controlWin;
  }
  controlWin = new BrowserWindow({
    width: 1200,
    height: 780,
    minWidth: 940,
    minHeight: 640,
    show: false,
    frame: false,
    backgroundColor: '#F3F1EC',
    title: 'PANDA DESKTOP PET',
    icon: path.join(ASSETS, 'icon.png'),
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });
  controlWin.loadFile(path.join(__dirname, '..', 'renderer', 'control', 'index.html'),
    page ? { hash: page } : undefined);
  controlWin.once('ready-to-show', () => controlWin && controlWin.show());
  controlWin.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    controlWin.hide();
    const st = settings().state;
    if (!st.trayHintShown) {
      notify('notify.trayTitle', 'notify.trayBody', 'notifyTray');
      store.update({ state: { trayHintShown: true } });
    }
  });
  controlWin.on('maximize', () => controlWin.webContents.send('window:maximized', true));
  controlWin.on('unmaximize', () => controlWin.webContents.send('window:maximized', false));
  controlWin.on('closed', () => { controlWin = null; });
  return controlWin;
}

// ---------------------------------------------------------------------------
// Tray
// ---------------------------------------------------------------------------

function trayIcon() {
  const file = process.platform === 'win32' ? 'tray.ico' : 'tray.png';
  const img = nativeImage.createFromPath(path.join(ASSETS, file));
  return img.isEmpty() ? nativeImage.createFromPath(path.join(ASSETS, 'icon.png')).resize({ width: 16 }) : img;
}

function petName() {
  const id = companion && companion.identity.get();
  return (id && id.name) || 'Panda';
}

function rebuildTrayMenu() {
  if (!tray) return;
  const st = settings().state;
  const menu = Menu.buildFromTemplate([
    { label: t('tray.open'), click: () => createControlWindow() },
    { label: t('tray.talk', { name: petName() }), click: () => createControlWindow('chat') },
    { type: 'separator' },
    { label: t('tray.show'), enabled: st.hidden, click: () => runAction('show') },
    { label: t('tray.hide'), enabled: !st.hidden, click: () => runAction('hide') },
    { label: t('tray.feed'), enabled: !st.paused && !st.hidden && settings().fun.hunger, click: () => runAction('feed') },
    { label: t('tray.pause'), enabled: !st.paused, click: () => runAction('pause') },
    { label: t('tray.resume'), enabled: st.paused, click: () => runAction('resume') },
    { type: 'separator' },
    { label: t('tray.settings'), click: () => createControlWindow('settings') },
    { type: 'separator' },
    { label: t('tray.exit'), click: () => runAction('exit') }
  ]);
  tray.setContextMenu(menu);
  tray.setToolTip(t('tray.tooltip'));
}

function createTray() {
  tray = new Tray(trayIcon());
  tray.on('click', () => createControlWindow());
  tray.on('double-click', () => createControlWindow());
  rebuildTrayMenu();
}

// ---------------------------------------------------------------------------
// Actions & settings side effects
// ---------------------------------------------------------------------------

function runAction(action) {
  switch (action) {
    case 'pause':
      store.update({ state: { paused: true } });
      break;
    case 'resume':
      store.update({ state: { paused: false } });
      break;
    case 'togglePause':
      store.update({ state: { paused: !settings().state.paused } });
      break;
    case 'show':
      store.update({ state: { hidden: false } });
      break;
    case 'hide':
      store.update({ state: { hidden: true } });
      break;
    case 'toggleVisible':
      store.update({ state: { hidden: !settings().state.hidden } });
      break;
    case 'open':
      createControlWindow();
      break;
    case 'feed':
      if (petWin) petWin.webContents.send('pet:command', { type: 'feed' });
      break;
    case 'exit':
      quitting = true;
      app.quit();
      break;
    default:
      break;
  }
}

function applyAutostart(enabled) {
  if (process.platform !== 'win32' && process.platform !== 'darwin') return true;
  if (!app.isPackaged) return true;
  try {
    app.setLoginItemSettings({ openAtLogin: enabled, path: process.execPath, args: ['--autostart'], name: 'com.knownns.pandadesktoppet' });
    return true;
  } catch {
    return false;
  }
}

function onSettingsChanged(next, changed) {
  const has = (prefix) => changed.some((k) => k === prefix || k.startsWith(`${prefix}.`));
  broadcast('settings:changed', { settings: next, changed });

  if (has('language') || has('state') || has('fun')) rebuildTrayMenu();
  if (has('state') && (next.state.paused || next.state.hidden)) releaseCursor('main');
  if (has('fun.cursorCatch') && !next.fun.cursorCatch) releaseCursor('main');
  if (has('state')) {
    setPetVisible(true);
    broadcast('app:state', appState());
  }
  if (has('appearance.size')) {
    const { width, height } = petSize();
    for (const w of allPets()) {
      const b = w.getBounds();
      w.setBounds({ x: b.x + Math.round((b.width - width) / 2), y: b.y + (b.height - height), width, height });
    }
  }
  if (has('system.alwaysOnTop')) {
    for (const w of allPets()) {
      if (next.system.alwaysOnTop) w.setAlwaysOnTop(true, 'screen-saver');
      else w.setAlwaysOnTop(false);
    }
  }
  if (has('companion.enabled')) syncCompanionWindow();
  if (has('system.startWithWindows')) {
    if (!applyAutostart(next.system.startWithWindows)) broadcast('app:error', 'errors.autostartFailed');
  }
  if (has('system.renderQuality')) for (const w of allPets()) w.webContents.reload();
  if (store.lastError === 'saveFailed') broadcast('app:error', 'errors.saveFailed');
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------

function registerIpc() {
  ipcMain.handle('app:bootstrap', (e) => ({
    settings: settings(),
    catalog,
    locales,
    version: app.getVersion(),
    platform: process.platform,
    displays: displaysPayload(),
    cursor: screen.getCursorScreenPoint(),
    appState: appState(),
    petStatus,
    dataPath: app.getPath('userData'),
    versions: { electron: process.versions.electron, chrome: process.versions.chrome },
    loadError: store.lastError === 'loadFailed' ? 'errors.loadFailed' : null,
    testMode: TEST_MODE,
    ...(companion ? companion.bootstrap() : {}),
    focus: focus ? focus.snapshot() : null,
    isPet: petWin && e.sender === petWin.webContents,
    character: koalaWin && e.sender === koalaWin.webContents ? 'koala' : 'panda',
    companionEnabled: companionEnabled()
  }));

  ipcMain.handle('settings:update', (_e, patch) => store.update(patch).settings);
  ipcMain.handle('settings:reset', () => {
    const r = store.reset();
    applyAutostart(r.settings.system.startWithWindows);
    return r.settings;
  });

  ipcMain.on('app:action', (_e, action) => runAction(action));
  ipcMain.on('app:openDataFolder', () => shell.openPath(app.getPath('userData')));
  ipcMain.on('app:openExternal', (_e, url) => {
    // Only well-known pages the app links to.
    if (/^https:\/\/(www\.)?ollama\.com\//.test(String(url))) shell.openExternal(url);
  });
  ipcMain.handle('app:confirm', async (_e, { message }) => {
    const res = await dialog.showMessageBox(controlWin || undefined, {
      type: 'question',
      buttons: [t('common.confirm'), t('common.cancel')],
      defaultId: 1,
      cancelId: 1,
      title: t('app.name'),
      message
    });
    return res.response === 0;
  });

  ipcMain.on('window:control', (_e, cmd) => {
    if (!controlWin) return;
    if (cmd === 'minimize') controlWin.minimize();
    if (cmd === 'maximize') (controlWin.isMaximized() ? controlWin.unmaximize() : controlWin.maximize());
    if (cmd === 'close') controlWin.close();
  });

  // Pet renderer -> main
  ipcMain.on('pet:ready', (e) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (!w) return;
    w.ready = true;
    setPetVisible(true, w);
  });
  ipcMain.on('pet:move', (e, pos) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (!w || !pos) return;
    const { width, height } = petSize();
    w.setBounds({ x: Math.round(pos.x), y: Math.round(pos.y), width, height });
  });
  ipcMain.on('pet:interactive', (e, interactive) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (!w) return;
    if (interactive) w.setIgnoreMouseEvents(false);
    else w.setIgnoreMouseEvents(true, { forward: true });
  });
  // Companion coordination: positions and duo-activity messages are relayed to the other character.
  ipcMain.on('pet:peer', (e, info) => {
    const other = petWin && e.sender === petWin.webContents ? koalaWin : petWin;
    if (other && !other.isDestroyed()) other.webContents.send('pet:peer', info);
  });
  ipcMain.on('duo:msg', (e, msg) => {
    const other = petWin && e.sender === petWin.webContents ? koalaWin : petWin;
    if (other && !other.isDestroyed()) other.webContents.send('duo:msg', msg);
  });
  ipcMain.on('pet:status', (e, status) => {
    if (!petWin || e.sender !== petWin.webContents) return;
    petStatus = { ...petStatus, ...status };
    if (controlWin && !controlWin.isDestroyed()) controlWin.webContents.send('pet:status', petStatus);
  });
  ipcMain.on('pet:contextmenu', (e) => {
    const senderWin = BrowserWindow.fromWebContents(e.sender);
    const st = settings().state;
    Menu.buildFromTemplate([
      { label: t('tray.open'), click: () => createControlWindow() },
      { label: t('tray.talk', { name: petName() }), click: () => createControlWindow('chat') },
      { type: 'separator' },
      { label: t('tray.feed'), enabled: settings().fun.hunger, click: () => runAction('feed') },
      { label: st.paused ? t('tray.resume') : t('tray.pause'), click: () => runAction('togglePause') },
      { label: t('tray.hide'), click: () => runAction('hide') },
      { type: 'separator' },
      { label: t('tray.settings'), click: () => createControlWindow('settings') },
      { label: t('tray.exit'), click: () => runAction('exit') }
    ]).popup({ window: senderWin || undefined });
  });

  ipcMain.on('pet:holdCursor', (e, p) => {
    if (!p || !settings().fun.cursorCatch || fullscreenHidden) return;
    if (!petWin || e.sender !== petWin.webContents) return; // only the panda carries the cursor
    holdCursor(p);
  });
  ipcMain.on('pet:releaseCursor', () => releaseCursor('pet'));
  ipcMain.on('pet:notify', (_e, { title, body, type }) => notify(title, body, type));

  // Control -> pet commands (preview on desktop, quick actions)
  ipcMain.on('pet:command', (_e, cmd) => {
    if (cmd && cmd.type === 'callHere') cmd.cursor = screen.getCursorScreenPoint();
    if (cmd && cmd.target === 'koala') {
      if (koalaWin) koalaWin.webContents.send('pet:command', cmd);
      return;
    }
    if (petWin) petWin.webContents.send('pet:command', cmd);
  });

  if (TEST_MODE) {
    ipcMain.handle('test:petEval', async (_e, code) => (petWin ? petWin.webContents.executeJavaScript(code) : null));
    ipcMain.handle('test:koalaEval', async (_e, code) => (koalaWin ? koalaWin.webContents.executeJavaScript(code) : null));
    ipcMain.handle('test:holdState', () => ({ holding: !!holding, held: testLog.held.length, released: testLog.released }));
    ipcMain.handle('test:petCapture', async () => (petWin ? (await petWin.webContents.capturePage()).toPNG().toString('base64') : null));
  }
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

app.on('second-instance', () => createControlWindow());

app.whenReady().then(() => {
  store = new SettingsStore(app.getPath('userData'));
  locales = loadLocales();
  t = createTranslator(locales, () => settings().language);
  store.onChange(onSettingsChanged);
  registerIpc();
  companion = setupCompanion({
    app,
    store,
    t,
    locales,
    broadcast,
    sendToPet: (cmd) => { if (petWin && !petWin.isDestroyed()) petWin.webContents.send('pet:command', cmd); },
    sendToAllPets: (cmd) => sendToPets('pet:command', cmd),
    sendToControl: (ch, payload) => { if (controlWin && !controlWin.isDestroyed()) controlWin.webContents.send(ch, payload); },
    isPetActive: () => !!petWin && petWin.isVisible() && !settings().state.paused && !settings().state.hidden,
    isFullscreen: () => fullscreenHidden,
    notify,
    isFocusing: () => !!focus && focus.isFocusing(),
    testMode: TEST_MODE
  });
  companion.identity.onChange(() => rebuildTrayMenu());
  focus = setupFocus({
    store,
    t,
    notify,
    sendToPet: (cmd) => { if (petWin && !petWin.isDestroyed()) petWin.webContents.send('pet:command', cmd); },
    broadcast,
    isPetActive: () => !!petWin && petWin.isVisible() && !settings().state.paused && !settings().state.hidden,
    isFullscreen: () => fullscreenHidden,
    onWorkDone: () => companion.life.interact('play', settings().life.friendship),
    testMode: TEST_MODE
  });

  createTray();
  createPetWindow('panda');
  syncCompanionWindow();
  startCursorFeed();
  startTopmostKeeper();
  startFullscreenWatcher();
  startPlatformWatcher();

  const s = settings();
  if (!s.firstRunComplete || !STARTED_HIDDEN) createControlWindow();

  const sendDisplays = () => broadcast('pet:displays', displaysPayload());
  screen.on('display-added', sendDisplays);
  screen.on('display-removed', sendDisplays);
  screen.on('display-metrics-changed', sendDisplays);
});

app.on('before-quit', () => {
  quitting = true;
  clearInterval(cursorTimer);
  clearInterval(topmostTimer);
  clearInterval(fullscreenTimer);
  clearInterval(platformTimer);
  releaseCursor('quit');
  if (companion) companion.dispose();
  if (focus) focus.dispose();
  globalShortcut.unregisterAll();
  if (store) store.saveNow();
});

// Keep running in the tray when every window is closed.
app.on('window-all-closed', () => {
  if (quitting) app.quit();
});

module.exports = { PET_BASE_SIZE };
