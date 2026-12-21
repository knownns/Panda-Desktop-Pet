import { Stage, createLoop, webglAvailable } from '../core/stage.js';
import { PandaModel } from '../core/panda-model.js';
import { Animator } from '../core/animator.js';
import { PhysicsBody } from '../core/physics.js';
import { Brain } from '../core/behaviour.js';
import { Vector3 } from '../vendor/three.js';
import { Speech, timeOfDay, isLateNight, hungerLevel } from './speech.js';
import { DuoController } from '../core/duo.js';

const character = new URLSearchParams(location.search).get('character') === 'koala' ? 'koala' : 'panda';
const isKoala = character === 'koala';

const api = window.panda;
const canvas = document.getElementById('stage');

const boot = await api.bootstrap();
let settings = boot.settings;
let appState = boot.appState;
const catalog = boot.catalog;

if (!webglAvailable()) {
  api.pet.status({ status: 'error', error: 'errors.webgl' });
  throw new Error('WebGL unavailable');
}

// ------------------------------------------------------------------ scene
const stage = new Stage(canvas, { quality: settings.system.renderQuality, framing: 'pet' });
const model = new PandaModel({ quality: settings.system.renderQuality, species: character });
stage.scene.add(model.object);
const animator = new Animator(model);
const body = new PhysicsBody();
// The koala companion shares most settings but never carries the cursor, gets hungry or greets by time.
let koalaView = null;
let koalaViewFor = null;
function effectiveSettings() {
  if (!isKoala) return settings;
  if (koalaViewFor !== settings) {
    koalaViewFor = settings;
    koalaView = { ...settings, fun: { ...settings.fun, cursorCatch: false, hunger: false, timeOfDay: false, windowWalking: settings.fun.windowWalking } };
  }
  return koalaView;
}
const speech = new Speech(document.getElementById('bubble'), boot.locales, effectiveSettings);
const getHunger = () => (settings.fun.hunger ? hungerLevel(settings.pet.lastFedAt, settings.fun.hungerHours) : 0);
const brain = new Brain({
  body,
  animator,
  model,
  getSettings: effectiveSettings,
  catalog,
  say: (cat, opts) => speech.say(cat, opts),
  holdCursor: (x, y) => api.pet.holdCursor(x, y),
  releaseCursor: () => api.pet.releaseCursor(),
  onFed: () => api.settings.update({ pet: { lastFedAt: Date.now() } }),
  getHunger,
  isNight: () => isLateNight(),
  event: (name) => api.pet.event(name),
  sayText: (text) => speech.show(text)
});
const duo = new DuoController({ me: character, brain, send: (msg) => api.pet.duoSend(msg) });
api.pet.onPeer((info) => duo.setPeer(info));
const applyFocus = (f) => { brain.focusQuiet = !!(f && f.phase === 'work' && !f.paused && settings.focus.quietPanda); };
applyFocus(boot.focus);
api.focus.onState(applyFocus);
api.pet.onDuo((msg) => duo.onMessage(msg));
setInterval(() => {
  if (!started || !settings.companion.enabled) return;
  api.pet.peer({ x: body.x, y: body.y, onGround: body.onGround, state: brain.state, platform: !!body.platform });
  duo.tick();
  if (isKoala && !duo.greeted && duo.peerFresh() && body.onGround && ['idle', 'walk', 'lookAround'].includes(brain.state)) duo.greet(true);
}, 100);
let identity = boot.identity || { named: false, name: null };
if (boot.life) brain.setMood(boot.life.mood);
api.life.onUpdate((snap) => brain.setMood(snap.mood));
api.identity.onChange((id) => { identity = id; });

let feetPx = 0;      // distance from window top to the feet point
let winW = 0;
let winH = 0;

function layout() {
  winW = window.innerWidth;
  winH = window.innerHeight;
  stage.resize(winW, winH);
  feetPx = stage.project(model.object.position.clone()).y;
  const scale = settings.appearance.size;
  body.cfg.halfWidth = 40 * scale;
  body.cfg.rollRadius = 34 * scale;
}

function applyAppearance() {
  model.setColors(isKoala ? catalog.companionColors.koala : settings.appearance.colors);
  model.setAccessories(isKoala ? {} : settings.appearance.accessories);
  animator.layers.breathe = settings.animations.breathe.enabled;
  animator.layers.blink = settings.animations.blink.enabled;
  animator.layers.look = settings.animations.lookAtMouse.enabled;
  body.roam = settings.system.multiMonitorRoam;
  body.margins = { left: settings.desktop.avoidLeft, right: settings.desktop.avoidRight };
}

applyAppearance();
layout();
window.addEventListener('resize', layout);
matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener('change', layout);
body.setDisplays(boot.displays);

// ------------------------------------------------------------------ placement
function displayForStart(cursor) {
  const ds = boot.displays;
  if (settings.system.startDisplay === 'cursor' && cursor) {
    const d = ds.find((x) => cursor.x >= x.bounds.x && cursor.x < x.bounds.x + x.bounds.width
      && cursor.y >= x.bounds.y && cursor.y < x.bounds.y + x.bounds.height);
    if (d) return d;
  }
  return ds.find((d) => d.primary) || ds[0];
}

function dropIn(display, x) {
  const wa = display.workArea;
  const px = x ?? wa.x + wa.width * (0.3 + Math.random() * 0.4);
  body.place(px, wa.y - 8);
  body.vx = 0;
  body.angle = 0;
  body.spin = 0;
  brain.facing = 0;
  brain.startIntro();
}

let lastSent = { x: NaN, y: NaN };
function syncWindow(force = false) {
  const x = Math.round(body.x - winW / 2);
  const y = Math.round(body.y - feetPx);
  if (force || x !== lastSent.x || y !== lastSent.y) {
    lastSent = { x, y };
    api.pet.move(x, y);
  }
}

// ------------------------------------------------------------------ input
let cursor = boot.cursor || null;
let cursorLocked = false; // test hook: ignore the real cursor feed
api.pet.onCursor((p) => {
  if (cursorLocked) return;
  cursor = p;
  if (shouldRun()) brain.onCursorSample(p);
});

let interactive = false;
let lastHitCheck = 0;
function setInteractive(on) {
  if (on === interactive) return;
  interactive = on;
  api.pet.setInteractive(on);
  document.body.classList.toggle('grab', on);
}

function hitAt(clientX, clientY) {
  return stage.hit(clientX, clientY, model.getHitMeshes());
}

const drag = { down: false, active: false, startX: 0, startY: 0, offX: 0, offY: 0, samples: [] };
let clickTimer = null;
let lastClickAt = 0;

canvas.addEventListener('pointermove', (e) => {
  if (!drag.down) return;
  {
    const moved = Math.hypot(e.screenX - drag.startX, e.screenY - drag.startY);
    if (drag.locked) return;
    if (!drag.active && moved > 5) {
      drag.active = true;
      document.body.classList.add('dragging');
      brain.startDrag();
    }
    if (drag.active) {
      body.x = e.screenX - drag.offX;
      body.y = e.screenY - drag.offY;
      const now = performance.now();
      drag.samples.push({ x: e.screenX, y: e.screenY, t: now });
      while (drag.samples.length > 2 && now - drag.samples[0].t > 90) drag.samples.shift();
    }
  }
});

canvas.addEventListener('mousemove', (e) => {
  if (drag.down) return;
  const now = performance.now();
  if (now - lastHitCheck < 30) return;
  lastHitCheck = now;
  setInteractive(hitAt(e.clientX, e.clientY));
});

canvas.addEventListener('mouseleave', () => {
  if (!drag.down) setInteractive(false);
});

canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !hitAt(e.clientX, e.clientY)) return;
  if (!settings.drag.enabled) {
    // Dragging disabled: a press is still a click.
    drag.down = true;
    drag.locked = true;
    return;
  }
  drag.locked = false;
  canvas.setPointerCapture(e.pointerId);
  drag.down = true;
  drag.active = false;
  drag.startX = e.screenX;
  drag.startY = e.screenY;
  drag.offX = e.screenX - body.x;
  drag.offY = e.screenY - body.y;
  drag.samples = [{ x: e.screenX, y: e.screenY, t: performance.now() }];
});

canvas.addEventListener('pointerup', (e) => {
  if (e.button !== 0 || !drag.down) return;
  drag.down = false;
  try { canvas.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
  document.body.classList.remove('dragging');
  if (drag.active) {
    drag.active = false;
    const s = drag.samples;
    let vx = 0;
    let vy = 0;
    if (s.length >= 2) {
      const a = s[0];
      const b = s[s.length - 1];
      const dt = Math.max(16, b.t - a.t) / 1000;
      vx = (b.x - a.x) / dt;
      vy = (b.y - a.y) / dt;
    }
    brain.endDrag(vx * 0.8, vy * 0.8);
    setInteractive(hitAt(e.clientX, e.clientY));
    return;
  }
  // Click vs double-click.
  const now = performance.now();
  if (now - lastClickAt < 320) {
    clearTimeout(clickTimer);
    clickTimer = null;
    lastClickAt = 0;
    brain.onDoubleClick();
  } else {
    lastClickAt = now;
    clickTimer = setTimeout(() => { clickTimer = null; brain.onClick(); }, 260);
  }
});

canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (hitAt(e.clientX, e.clientY)) api.pet.contextMenu();
});

// ------------------------------------------------------------------ loop
let suspended = false;
const headVec = new Vector3();
const RESTING = new Set(['idle', 'sit', 'sleep']);

function targetFps() {
  const limit = settings.system.fpsLimit;
  if (settings.system.idleFpsSaver && RESTING.has(brain.state) && body.onGround
    && !model.hasParticles() && Math.abs(body.vx) < 1 && !interactive && !drag.down && !speech.visible) {
    return Math.min(limit, brain.state === 'sleep' ? 20 : 30);
  }
  return limit;
}

const loop = createLoop((dt) => {
  const events = body.step(dt);
  const center = { x: body.x, y: body.y - 70 * settings.appearance.size };
  if (cursor) brain.setCursor(cursor, center, dt);
  brain.update(dt, events);
  animator.update(dt);
  model.updateParticles(dt);
  model.facing.rotation.y = brain.facing;
  model.tumble.rotation.z = body.angle;
  syncWindow();
  if (speech.visible) {
    const hp = stage.project(model.headTop(headVec));
    speech.place(hp.x, hp.y, winW, settings.appearance.size);
  }
  stage.render();
}, targetFps);

function shouldRun() {
  return !appState.paused && !appState.hidden && !suspended && settings.firstRunComplete;
}

function refreshRunning() {
  if (shouldRun()) loop.start();
  else {
    loop.stop();
    stage.render();
  }
}

// ------------------------------------------------------------------ status
let lastStatusJson = '';
setInterval(() => {
  const display = body.surroundings().display;
  const status = {
    status: appState.hidden ? 'hidden' : appState.fullscreenHidden ? 'fullscreen' : appState.paused ? 'paused' : brain.statusName(),
    state: brain.state === 'preview' ? 'preview' : brain.state,
    animation: animator.name,
    fps: loop.running ? loop.stats.fps : 0,
    display: display ? boot.displays.findIndex((d) => d.id === display.id) + 1 : 0,
    hunger: Math.round(getHunger()),
    onWindow: !!body.platform
  };
  const json = JSON.stringify(status);
  if (json !== lastStatusJson) {
    lastStatusJson = json;
    api.pet.status(status);
  }
}, 250);

// ------------------------------------------------------------------ hunger & time of day
let hungryNotified = false;
setInterval(() => {
  if (isKoala) return;
  const h = getHunger();
  if (h >= 80 && !hungryNotified && shouldRun()) {
    hungryNotified = true;
    api.pet.notify('notify.hungryTitle', 'notify.hungryBody', 'notifyHungry');
    speech.say('starving', { force: true });
  }
  if (h < 50) hungryNotified = false;
}, 15000);

function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

/** Greets once per day (and again when the part of the day changes). */
function maybeGreet() {
  if (isKoala || !settings.fun.timeOfDay || !shouldRun()) return;
  const key = `${todayKey()}:${timeOfDay()}`;
  if (settings.pet.lastGreetDate === key) return;
  if (!body.onGround || !['idle', 'walk', 'sit', 'lookAround'].includes(brain.state)) return;
  const part = timeOfDay();
  const said = speech.say(`greet${part[0].toUpperCase()}${part.slice(1)}`, { force: true });
  if (!said && settings.fun.speech) return;
  api.settings.update({ pet: { lastGreetDate: key } });
  if (part === 'morning' && brain.enabled('stretch')) brain.setState('stretch');
  if (part === 'night' && brain.enabled('stretch')) brain.setState('stretch');
}
setInterval(maybeGreet, 4000);

// A panda without a name introduces itself (once per launch) and asks for one.
let introduced = false;
setInterval(() => {
  if (isKoala || introduced || identity.named || !shouldRun() || !body.onGround) return;
  if (!['idle', 'walk', 'sit', 'lookAround'].includes(brain.state)) return;
  introduced = true;
  const lang = settings.language;
  const line = (boot.locales[lang] && boot.locales[lang].identity && boot.locales[lang].identity.intro) || '';
  if (line) speech.show(line);
  if (brain.enabled('wave')) brain.setState('wave');
}, 3000);

// Hunger nudges the simulated mood now and then.
setInterval(() => { if (!isKoala && getHunger() >= 70 && shouldRun()) api.pet.event('hungry'); }, 5 * 60000);

// ------------------------------------------------------------------ ipc
api.settings.onChange(({ settings: next, changed }) => {
  const wasFirstRun = settings.firstRunComplete;
  settings = next;
  applyAppearance();
  if (changed.some((k) => k.startsWith('appearance.size'))) requestAnimationFrame(layout);
  if (!wasFirstRun && next.firstRunComplete) start();
  refreshRunning();
});

api.app.onState((s) => {
  appState = s;
  refreshRunning();
});

api.pet.onPlatforms((list) => body.setPlatforms(list));
api.pet.onCursorReleased(({ reason }) => brain.onCursorReleased(reason));

api.pet.onDisplays((ds) => {
  boot.displays = ds;
  body.setDisplays(ds);
  body.clampToScreens();
});

api.pet.onCommand((cmd) => {
  if (!cmd) return;
  switch (cmd.type) {
    case 'play':
      if (/^duo[A-Z]/.test(cmd.name)) {
        if (!isKoala) duo.start(cmd.name.slice(3).toLowerCase());
        break;
      }
      if (cmd.fromChat) brain.chatCommand(cmd.name, cmd.soft);
      else brain.command(cmd.name);
      break;
    case 'dropIn':
      dropIn(body.surroundings().display || displayForStart(cursor));
      break;
    case 'callHere': {
      const p = cmd.cursor || cursor;
      const d = boot.displays.find((x) => p && p.x >= x.bounds.x && p.x < x.bounds.x + x.bounds.width
        && p.y >= x.bounds.y && p.y < x.bounds.y + x.bounds.height) || displayForStart(p);
      dropIn(d, p ? p.x : undefined);
      break;
    }
    case 'feed':
      if (!isKoala) brain.feed();
      break;
    case 'duo':
      if (!isKoala) duo.start(cmd.activity);
      break;
    case 'aiSay':
      speech.show(String(cmd.text || '').length > 150 ? `${String(cmd.text).slice(0, 147)}…` : String(cmd.text || ''));
      break;
    case 'aiThinking':
      if (cmd.on) speech.show('💭 …');
      else if (speech.text.textContent === '💭 …') speech.hide();
      break;
    case 'music':
      brain.setMusic(cmd);
      break;
    case 'say':
      speech.say(cmd.category, { force: true });
      break;
    case 'suspend':
      suspended = true;
      refreshRunning();
      break;
    case 'unsuspend':
      suspended = false;
      refreshRunning();
      break;
    default:
      break;
  }
});

// ------------------------------------------------------------------ start
let started = false;
function start() {
  if (started) return;
  started = true;
  if (!isKoala && !settings.pet.lastFedAt) api.settings.update({ pet: { lastFedAt: Date.now() } });
  const display = displayForStart(cursor);
  if (isKoala && !appState.paused) {
    // The companion arrives a little after the panda.
    setTimeout(() => {
      dropIn(display);
      syncWindow(true);
      stage.render();
      requestAnimationFrame(() => { api.pet.ready(); refreshRunning(); });
    }, 3500);
    return;
  }
  if (appState.paused) {
    const wa = display.workArea;
    body.place(wa.x + wa.width / 2, wa.y + wa.height);
    body.onGround = true;
    brain.setState('idle');
    animator.update(0.016);
  } else {
    dropIn(display);
  }
  syncWindow(true);
  stage.render();
  requestAnimationFrame(() => {
    api.pet.ready();
    refreshRunning();
  });
}

if (settings.firstRunComplete) start();

// Test hook (only used by the automated smoke test).
if (boot.testMode) {
  window.__panda = {
    brain, body, model, animator, loop, speech, getHunger, duo, character,
    get settings() { return settings; },
    setCursor(p) { cursorLocked = true; cursor = p; brain.onCursorSample(p); },
    unlockCursor() { cursorLocked = false; }
  };
}
