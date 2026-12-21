/**
 * Behaviour state machine ("brain") for the desktop panda.
 *
 * Every animation the brain triggers on its own goes through `canAuto()`;
 * disabled animations are never started automatically. Physics-required
 * poses (falling, landing) fall back to a neutral pose when disabled.
 */

export const AUTONOMOUS_ACTIONS = [
  'walk', 'run', 'jump', 'roll', 'somersaultF', 'somersaultB',
  'lookAround', 'sit', 'sleep', 'stretch', 'playful', 'celebrate', 'windowHop'
];

const ONE_SHOTS = new Set(['stretch', 'lookAround', 'playful', 'celebrate', 'clickReact', 'surprised', 'wakeUp', 'headShake', 'wave', 'lookAtUser']);

// Simulated mood → face baseline, walking pace and action preferences.
const MOOD_FACE = {
  happy: { smile: 1.25 }, excited: { smile: 1.45, lid: 0 }, playful: { smile: 1.35 }, sleepy: { lid: 0.45, smile: 0.9 },
  relaxed: { lid: 0.2, smile: 1.1 }, curious: { smile: 1.05 }, surprised: { mouthOpen: 0.25 }, neutral: null
};
const MOOD_SPEED = { sleepy: 0.75, relaxed: 0.9, excited: 1.25, playful: 1.15 };
const MOOD_WEIGHTS = {
  sleepy: { sleep: 2.2, sit: 1.8, run: 0.3, jump: 0.4, playful: 0.4 },
  relaxed: { sit: 1.6, lookAround: 1.3, run: 0.6 },
  excited: { run: 1.7, jump: 1.6, playful: 1.8, celebrate: 1.6, somersaultF: 1.5, sleep: 0.3 },
  playful: { playful: 1.7, roll: 1.5, jump: 1.4, windowHop: 1.4, sleep: 0.4 },
  curious: { lookAround: 1.8, walk: 1.4, windowHop: 1.6 },
  happy: { walk: 1.2, playful: 1.2 }
};
const MODE_ACTIONS = { interactive: new Set(['sit', 'lookAround', 'stretch']) };
const CALM_STATES = new Set(['idle', 'walk', 'sit', 'lookAround']);
const noop = () => {};
const FACING = 0.95;

const rand = (a, b) => a + Math.random() * (b - a);

export function computeWeights(settings, catalog, lastAction, ctx = {}) {
  const b = settings.behaviour;
  const presetName = catalog.behaviourPresets[b.preset] ? b.preset : 'normal';
  const presetW = catalog.behaviourPresets[presetName].weights;
  const out = {};
  for (const id of AUTONOMOUS_ACTIONS) {
    const a = settings.animations[id];
    if (!a || !a.enabled || !a.auto || a.frequency <= 0) continue;
    let w = (presetW[id] ?? 0.5) * (a.frequency / 50);
    if (id === 'walk' || id === 'run' || id === 'roll') w *= b.randomMovementFrequency / 50;
    if (id === 'jump' || id === 'somersaultF' || id === 'somersaultB') w *= b.jumpFrequency / 50;
    if (id === 'sleep') w *= b.sleepFrequency / 50;
    if (id === 'windowHop') {
      if (!settings.fun || !settings.fun.windowWalking || !ctx.hopTargets) continue;
      w *= Math.max(0.2, b.jumpFrequency / 50);
      if (ctx.onPlatform) w *= 1.6;
    }
    if (ctx.night && (id === 'sleep' || id === 'sit')) w *= id === 'sleep' ? 3 : 1.5;
    if (ctx.night && (id === 'run' || id === 'playful')) w *= 0.4;
    if (ctx.hungry && (id === 'run' || id === 'jump' || id === 'playful' || id === 'somersaultF' || id === 'somersaultB')) w *= 0.5;
    if (ctx.hungry && id === 'sit') w *= 1.6;
    if (ctx.mood && MOOD_WEIGHTS[ctx.mood] && MOOD_WEIGHTS[ctx.mood][id]) w *= MOOD_WEIGHTS[ctx.mood][id];
    if (MODE_ACTIONS[settings.mode] && !MODE_ACTIONS[settings.mode].has(id)) continue;
    if (id === lastAction) w *= 0.35;
    if (w > 0) out[id] = w;
  }
  return out;
}

export function pickWeighted(weights, rnd = Math.random) {
  const entries = Object.entries(weights);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  if (total <= 0) return null;
  let r = rnd() * total;
  for (const [id, w] of entries) {
    r -= w;
    if (r <= 0) return id;
  }
  return entries[entries.length - 1][0];
}

export class Brain {
  /**
   * @param {object} deps
   * @param {import('./physics.js').PhysicsBody} deps.body
   * @param {import('./animator.js').Animator} deps.animator
   * @param {object} deps.model PandaModel
   * @param {() => object} deps.getSettings
   * @param {object} deps.catalog
   */
  constructor({ body, animator, model, getSettings, catalog, say = noop, holdCursor = noop, releaseCursor = noop,
    onFed = noop, getHunger = () => 0, isNight = () => false, event = noop, sayText = noop }) {
    this.event = event;
    this.sayText = sayText;
    this.mood = 'neutral';
    this.music = { playing: false, bpm: 112, level: 0 };
    this.say = say;
    this.holdCursorFn = holdCursor;
    this.releaseCursorFn = releaseCursor;
    this.onFed = onFed;
    this.getHunger = getHunger;
    this.isNight = isNight;
    this.clock = 0;
    this.shake = { sign: 0, reversals: [] };
    this.holding = false;
    this.chatter = 4 + Math.random() * 6;
    this.body = body;
    this.anim = animator;
    this.model = model;
    this.getSettings = getSettings;
    this.catalog = catalog;
    this.state = 'idle';
    this.t = 0;
    this.plan = {};
    this.dir = 1;
    this.facing = 0;
    this.facingTarget = 0;
    this.lastAction = null;
    this.robinIndex = 0;
    this.cooldowns = { surprised: 0, react: 0, chase: 0, attempt: 0, chaseJump: 0 };
    this.cursor = null;
    this.cursorPrev = null;
    this.cursorSpeed = 0;
    this.zTimer = 0;
    this.listeners = new Set();
  }

  // ------------------------------------------------------------ settings helpers

  get s() { return this.getSettings(); }

  enabled(id) {
    const a = this.s.animations[id];
    return !!(a && a.enabled);
  }

  canAuto(id) {
    const a = this.s.animations[id];
    return !!(a && a.enabled && a.auto && a.frequency > 0);
  }

  get scale() { return this.s.appearance.size; }

  moodPace() {
    return this.s.life && this.s.life.mood ? (MOOD_SPEED[this.mood] || 1) : 1;
  }

  walkSpeedPx() {
    return 72 * this.s.behaviour.walkSpeed * this.s.animationGlobal.movementSpeed * this.scale * this.moodPace();
  }

  runSpeedPx() {
    return 200 * this.s.behaviour.runSpeed * this.s.animationGlobal.movementSpeed * this.scale;
  }

  jumpVy(base = 780) {
    return base * this.s.animationGlobal.jumpIntensity * Math.sqrt(this.scale);
  }

  reaction() {
    return 0.3 + (this.s.behaviour.reactionIntensity / 100) * 0.9;
  }

  onChange(fn) {
    this.listeners.add(fn);
  }

  notify() {
    for (const fn of this.listeners) fn(this.state, this.anim.name);
  }

  /** Play a clip, honouring the user's enabled list unless forced. */
  playClip(name, opts = {}, { force = false, fallback = 'idle' } = {}) {
    if (!force && this.catalogHas(name) && !this.enabled(name)) {
      this.anim.play(fallback, { fade: opts.fade ?? 0.25 });
      return false;
    }
    this.anim.play(name, opts);
    return true;
  }

  catalogHas(id) {
    return this.catalog.animations.some((a) => a.id === id);
  }

  // ------------------------------------------------------------ state machine

  setState(state, plan = {}) {
    const prev = this.state;
    this.exitState(prev);
    this.state = state;
    this.t = 0;
    this.plan = plan;
    this.enterState(state, plan);
    this.notify();
  }

  enterState(state, plan) {
    const body = this.body;
    body.targetVx = null;
    const EV = { clickReact: 'click', chase: 'play', carry: 'caught', dragged: 'dragged', surprised: 'surprise',
      wakeUp: 'slept', dance: 'dance', jump: 'jump', windowHop: 'jump', walk: 'walk', celebrate: 'celebrate', playful: 'play' };
    if (EV[state]) this.event(EV[state]);
    switch (state) {
      case 'intro':
        this.playClip('fall', { fade: 0 }, { fallback: 'idle' });
        this.plan.phase = 'fall';
        break;
      case 'idle':
        this.facingTarget = 0;
        this.anim.play('idle', { fade: 0.35 });
        this.plan.duration = plan.duration ?? this.idleDuration() * rand(0.7, 1.3);
        break;
      case 'walk': {
        this.dir = plan.dir ?? this.chooseDirection();
        this.facingTarget = FACING * this.dir;
        this.anim.play('walk', { fade: 0.3 });
        body.targetVx = this.dir * this.walkSpeedPx();
        this.plan.duration = plan.duration ?? rand(2.5, 6.5);
        break;
      }
      case 'run': {
        this.dir = plan.dir ?? this.chooseDirection();
        this.facingTarget = FACING * this.dir;
        this.anim.play('run', { fade: 0.2 });
        body.targetVx = this.dir * this.runSpeedPx();
        this.plan.duration = plan.duration ?? rand(1.4, 3.2);
        break;
      }
      case 'jump': {
        this.dir = plan.dir ?? (Math.random() < 0.5 ? -1 : 1);
        this.facingTarget = plan.inPlace ? 0 : FACING * this.dir;
        this.anim.play('jump', { fade: 0.12, restart: true });
        this.plan.launched = false;
        break;
      }
      case 'fall':
        this.playClip('fall', { fade: 0.15 }, { fallback: 'idle' });
        break;
      case 'land':
        body.targetVx = null;
        this.playClip('land', { fade: 0.06, restart: true }, { fallback: 'idle' });
        this.plan.duration = 0.5;
        break;
      case 'roll': {
        this.dir = plan.dir ?? this.chooseDirection();
        this.facingTarget = FACING * this.dir;
        this.anim.play('roll', { fade: 0.15 });
        body.rolling = true;
        body.targetVx = this.dir * 210 * this.s.animationGlobal.movementSpeed * this.scale;
        this.plan.duration = plan.duration ?? rand(1.1, 2.0);
        this.plan.finishing = false;
        break;
      }
      case 'somersaultF':
      case 'somersaultB': {
        this.dir = plan.dir ?? (Math.random() < 0.5 ? -1 : 1);
        this.facingTarget = FACING * this.dir;
        this.anim.play(state, { fade: 0.1, restart: true });
        const vy = this.jumpVy(640);
        const flight = (2 * vy) / body.cfg.gravity;
        const forward = state === 'somersaultF' ? 1 : -1;
        body.jump(vy, forward * this.dir * 110 * this.scale);
        body.spin = (-forward * this.dir * Math.PI * 2) / flight;
        this.plan.duration = flight;
        break;
      }
      case 'sit':
        this.facingTarget = 0;
        this.anim.play('sit', { fade: 0.45 });
        this.plan.duration = plan.duration ?? this.s.behaviour.idleDuration * rand(1.2, 2.5) + 2;
        break;
      case 'sleep':
        this.facingTarget = 0;
        this.anim.play('sleep', { fade: 0.8 });
        this.plan.duration = plan.duration ?? rand(18, 40);
        this.zTimer = 0.8;
        break;
      case 'windowHop': {
        const target = plan.target || this.pickHopTarget();
        if (!target) {
          this.anim.play('idle', { fade: 0.3 });
          this.plan.abort = true;
          break;
        }
        const tx = Math.max(target.x1 + 30 * this.scale, Math.min(target.x2 - 30 * this.scale,
          target.floor ? body.x + (Math.random() < 0.5 ? -1 : 1) * 140 * this.scale : target.x1 + Math.random() * (target.x2 - target.x1)));
        const dy = body.y - target.y; // > 0 when the target is above
        const g = body.cfg.gravity;
        const apex = Math.max(dy, 0) + 60 * this.scale;
        const vy = Math.sqrt(2 * g * apex);
        const tUp = vy / g;
        const tDown = Math.sqrt((2 * (apex - dy)) / g);
        this.plan.tx = tx;
        this.plan.vy = vy;
        this.plan.vx = (tx - body.x) / (tUp + tDown);
        this.plan.launched = false;
        this.plan.target = target;
        this.dir = tx >= body.x ? 1 : -1;
        this.facingTarget = FACING * this.dir;
        this.anim.play('jump', { fade: 0.12, restart: true });
        break;
      }
      case 'chase':
        this.plan.duration = plan.duration ?? 8;
        this.anim.play('run', { fade: 0.15 });
        this.cooldowns.attempt = 0.3;
        if (!plan.silent) this.say('chaseStart');
        break;
      case 'carry':
        this.dir = Math.random() < 0.5 ? -1 : 1;
        this.facingTarget = FACING * this.dir;
        this.anim.play('carry', { fade: 0.15 });
        body.targetVx = this.dir * this.walkSpeedPx() * 1.15;
        this.plan.duration = this.s.fun.carryDuration;
        this.plan.turnAt = rand(1.2, 2.5);
        this.holding = true;
        this.say('caught', { force: true });
        break;
      case 'eat':
        this.facingTarget = 0;
        this.anim.play('eat', { fade: 0.4 });
        this.model.setProp('snack', true);
        this.plan.duration = plan.duration ?? 5;
        this.say('fed', { force: true });
        break;
      case 'sad':
        this.facingTarget = 0;
        this.anim.play('sad', { fade: 0.4 });
        this.plan.duration = plan.duration ?? 3;
        break;
      case 'dance':
        this.facingTarget = 0;
        this.anim.play('dance', { fade: 0.3, speed: this.music.bpm / 120 });
        this.plan.duration = plan.duration ?? (plan.music ? Infinity : 8);
        if (plan.music) this.say('dance');
        break;
      case 'scripted':
        // Driven by an external controller (duo activities).
        break;
      case 'dragged':
        this.facingTarget = 0;
        this.anim.play('dragged', { fade: 0.15 });
        body.frozen = true;
        body.rolling = false;
        body.spin = 0;
        break;
      case 'preview':
        this.facingTarget = plan.facing ?? 0;
        this.runPreview(plan.name);
        break;
      default:
        if (ONE_SHOTS.has(state)) {
          this.facingTarget = 0;
          this.anim.play(state, { fade: 0.2, restart: true, speed: plan.speed ?? 1 });
          if (state === 'celebrate') this.model.emit('star', { count: Math.round(3 + this.reaction() * 4), spread: 1.4 });
          if (state === 'clickReact') this.model.emit('heart', { count: Math.max(1, Math.round(this.reaction() * 3)) });
          if (state === 'surprised') {
            this.model.emit('bang');
            if (body.onGround) body.jump(260 * this.reaction() * Math.sqrt(this.scale));
          }
        }
        break;
    }
  }

  exitState(state) {
    const body = this.body;
    if (state === 'roll') {
      body.rolling = false;
      body.angle = 0;
    }
    if (state === 'somersaultF' || state === 'somersaultB') {
      body.spin = 0;
      body.angle = 0;
    }
    if (state === 'dragged') body.frozen = false;
    if (state === 'carry' && this.holding) {
      this.holding = false;
      this.releaseCursorFn();
    }
    if (state === 'eat') this.model.setProp('snack', false);
    if (state === 'scripted' && this.plan.controller && !this.plan.finished) this.plan.controller.exit();
    if (state === 'chase') this.cooldowns.chase = 5;
  }

  /** Idle duration adjusted by the behaviour mode. */
  idleDuration() {
    const m = this.s.mode;
    return this.s.behaviour.idleDuration * (m === 'interactive' ? 3 : m === 'autonomous' ? 0.6 : 1);
  }

  /** A random platform the panda can hop to, or null. */
  pickHopTarget() {
    const reach = 900 * this.s.animationGlobal.jumpIntensity * this.scale;
    const list = this.body.hopTargets({ maxUp: Math.max(200, reach), maxDx: 700 * this.scale });
    return list.length ? list[Math.floor(Math.random() * list.length)] : null;
  }

  chooseDirection() {
    const env = this.body.surroundings();
    const span = env.right - env.left;
    if (span <= 0) return 1;
    const rel = (this.body.x - env.left) / span;
    if (rel < 0.15) return 1;
    if (rel > 0.85) return -1;
    return Math.random() < 0.5 ? -1 : 1;
  }

  /** Choose and start the next autonomous action. */
  next() {
    const s = this.s;
    if (!s.behaviour.autonomous) {
      this.setState('idle', { duration: 8 });
      return;
    }
    if (this.state !== 'idle' && this.state !== 'intro') {
      // Rest between actions; sitting may turn into a nap.
      if (this.state === 'sit' && this.canAuto('sleep') && Math.random() < s.behaviour.sleepFrequency / 140) {
        this.lastAction = 'sleep';
        this.setState('sleep');
        return;
      }
      if (this.state === 'sleep') {
        if (this.enabled('wakeUp')) this.setState('wakeUp');
        else this.setState('idle');
        return;
      }
      this.setState('idle');
      return;
    }
    const weights = computeWeights(this.focusQuiet ? { ...s, mode: 'interactive' } : s, this.catalog, this.lastAction, {
      hopTargets: s.fun.windowWalking ? this.pickHopTarget() !== null : false,
      onPlatform: !!this.body.platform,
      night: s.fun.timeOfDay && this.isNight(),
      hungry: s.fun.hunger && this.getHunger() >= 70,
      mood: s.life && s.life.mood ? this.mood : null
    });
    let action;
    if (s.animationGlobal.randomBehaviour) {
      action = pickWeighted(weights);
    } else {
      const ids = AUTONOMOUS_ACTIONS.filter((id) => weights[id]);
      action = ids.length ? ids[this.robinIndex++ % ids.length] : null;
    }
    if (!action) {
      this.setState('idle', { duration: s.behaviour.idleDuration });
      return;
    }
    this.lastAction = action;
    this.setState(action);
  }

  // ------------------------------------------------------------ per-frame

  update(dt, events) {
    this.t += dt;
    this.clock += dt;
    const hungry = this.s.fun.hunger && this.getHunger() >= 70;
    const calm = CALM_STATES.has(this.state);
    const moodFace = this.s.life && this.s.life.mood ? MOOD_FACE[this.mood] : null;
    this.anim.forcedFace = calm ? (hungry ? { smile: 0.5 } : moodFace) : null;
    if ((CALM_STATES.has(this.state) || this.state === 'sit') && !this.focusQuiet) {
      this.chatter -= dt * (this.s.fun.speechFrequency / 50);
      if (this.chatter <= 0) {
        this.chatter = 18 + Math.random() * 30;
        const night = this.s.fun.timeOfDay && this.isNight();
        const hunger = this.s.fun.hunger ? this.getHunger() : 0;
        if (hunger >= 90) this.say('starving');
        else if (hunger >= 70) this.say('hungry');
        else if (night && Math.random() < 0.6) this.say('sleepy');
        else if (this.body.platform && Math.random() < 0.5) this.say('windowTop');
        else this.say('idle');
      }
    }
    for (const k of Object.keys(this.cooldowns)) this.cooldowns[k] = Math.max(0, this.cooldowns[k] - dt);
    const body = this.body;

    for (const ev of events) this.onPhysics(ev);

    switch (this.state) {
      case 'intro':
        this.updateIntro(dt);
        break;
      case 'idle':
      case 'sit':
        if (this.t >= this.plan.duration) {
          if (this.plan.introExplore && this.s.behaviour.autonomous && this.canAuto('walk')) {
            this.lastAction = 'walk';
            this.setState('walk');
          } else {
            this.next();
          }
        }
        break;
      case 'sleep':
        this.zTimer -= dt;
        if (this.zTimer <= 0) {
          this.model.emit('z');
          this.zTimer = 1.4;
        }
        if (this.t >= this.plan.duration) this.next();
        break;
      case 'walk':
      case 'run': {
        const cycleBase = (this.state === 'walk' ? 72 : 200) * this.scale;
        this.anim.setSpeed(Math.max(0.4, Math.min(2.2, Math.abs(body.vx) / cycleBase)));
        if (this.t >= this.plan.duration) this.next();
        else if (body.platform && body.onGround) {
          // Near a window edge: usually turn around, sometimes hop off.
          const p = body.platform;
          const edge = this.dir > 0 ? p.x2 - body.x : body.x - p.x1;
          if (edge < 22 * this.scale && !this.plan.edgeDecided) {
            this.plan.edgeDecided = true;
            if (Math.random() < 0.65) {
              this.dir = -this.dir;
              this.facingTarget = FACING * this.dir;
              body.targetVx = -body.targetVx;
            }
          } else if (edge > 40 * this.scale) {
            this.plan.edgeDecided = false;
          }
        }
        if (!body.onGround && this.t > 0.2) this.setState('fall');
        break;
      }
      case 'windowHop':
        if (this.plan.abort) {
          if (this.t > 0.3) this.next();
          break;
        }
        if (!this.plan.launched && this.anim.current.time >= 0.16) {
          this.plan.launched = true;
          body.targetVx = null;
          body.jump(this.plan.vy, this.plan.vx);
        }
        if (this.plan.launched && body.vy > 150 && this.enabled('fall') && this.anim.name !== 'fall') {
          this.anim.play('fall', { fade: 0.25 });
        }
        if (this.t > 4) this.setState('fall');
        break;
      case 'chase':
        this.updateChase(dt);
        break;
      case 'carry':
        this.updateCarry(dt);
        break;
      case 'eat':
        if (this.t >= this.plan.duration) {
          this.onFed();
          this.event('feed');
          this.model.emit('heart', { count: 3 });
          this.setState('idle');
        }
        break;
      case 'sad':
        if (this.t >= this.plan.duration) this.next();
        break;
      case 'scripted':
        if (this.plan.controller.update(dt)) {
          this.plan.finished = true;
          if (this.plan.controller.finish) this.plan.controller.finish();
          this.next();
        }
        break;
      case 'dance':
        if (this.plan.music) {
          this.anim.setSpeed(Math.max(0.6, Math.min(1.6, this.music.bpm / 120)));
          if (!this.music.playing) {
            this.say('danceEnd');
            this.setState(this.enabled('celebrate') ? 'celebrate' : 'idle');
          }
        } else if (this.t >= this.plan.duration) this.next();
        break;
      case 'jump':
        if (!this.plan.launched && this.anim.current.time >= 0.16) {
          this.plan.launched = true;
          const vx = this.plan.inPlace ? 0 : this.dir * 90 * this.scale;
          body.jump(this.jumpVy(), vx);
        }
        if (this.plan.launched && body.vy > 150 && this.enabled('fall') && this.anim.name !== 'fall') {
          this.anim.play('fall', { fade: 0.25 });
        }
        break;
      case 'fall':
        break;
      case 'land':
        if (this.t >= this.plan.duration) {
          const then = this.plan.then;
          if (then === 'introRoll') this.setIntroPhase('roll');
          else if (then === 'introStand') this.setState('idle', { duration: 0.8, introExplore: true });
          else if (then && (!this.catalogHas(then) || this.enabled(then))) this.setState(then);
          else this.next();
        }
        break;
      case 'roll':
        if (!this.plan.finishing && this.t >= this.plan.duration) {
          this.plan.finishing = true;
          const full = Math.PI * 2;
          const a = body.angle;
          this.plan.stopAt = this.dir > 0 ? Math.floor(a / full) * full : Math.ceil(a / full) * full;
        }
        if (this.plan.finishing) {
          const reached = this.dir > 0 ? body.angle <= this.plan.stopAt : body.angle >= this.plan.stopAt;
          if (reached) {
            body.vx *= 0.3;
            this.setState('land', { then: this.plan.then });
          }
        }
        break;
      case 'somersaultF':
      case 'somersaultB':
        // Ends on landing (see onPhysics).
        if (this.t > this.plan.duration + 1.5) this.setState('idle');
        break;
      case 'dragged':
        break;
      case 'preview':
        if (this.plan.until && this.t >= this.plan.until) this.setState('idle');
        break;
      default:
        if (ONE_SHOTS.has(this.state) && this.anim.current.done) {
          if (this.plan.then) this.setState(this.plan.then, this.plan.thenPlan || {});
          else this.next();
        }
        break;
    }

    // Smoothly rotate toward facing target.
    const k = 1 - Math.exp(-dt * 7);
    this.facing += (this.facingTarget - this.facing) * k;
  }

  onPhysics(ev) {
    if (ev.type === 'wall') {
      if (this.state === 'carry') {
        this.dir = ev.side === 'left' ? 1 : -1;
        this.facingTarget = FACING * this.dir;
        this.body.targetVx = this.dir * this.walkSpeedPx() * 1.15;
        return;
      }
      if (this.state === 'walk' || this.state === 'run' || this.state === 'roll') {
        this.dir = ev.side === 'left' ? 1 : -1;
        this.facingTarget = FACING * this.dir;
        const sp = this.state === 'walk' ? this.walkSpeedPx() : this.state === 'run' ? this.runSpeedPx()
          : 210 * this.s.animationGlobal.movementSpeed * this.scale;
        this.body.targetVx = this.dir * sp;
        if (this.state === 'roll') this.plan.finishing = false;
      }
      return;
    }
    if (ev.type === 'impact' || ev.type === 'bounce') {
      if (this.state === 'intro') this.plan.bounced = true;
      return;
    }
    if (ev.type === 'land') {
      switch (this.state) {
        case 'intro':
          if (this.plan.phase === 'fall') this.setState('land', { then: 'introRoll' });
          break;
        case 'jump':
        case 'fall':
        case 'windowHop':
          this.setState('land');
          break;
        case 'somersaultF':
        case 'somersaultB':
          this.body.angle = 0;
          this.body.spin = 0;
          this.setState('land', { then: this.plan.afterLand });
          break;
        case 'surprised':
          break;
        default:
          break;
      }
    }
    if (ev.type === 'leftGround' && ['idle', 'sit', 'sleep', 'eat', 'sad', 'lookAround', 'stretch'].includes(this.state)) {
      this.setState('fall');
    }
    if (ev.type === 'platform' && (this.state === 'windowHop' || this.state === 'fall')) {
      this.event('windowTop');
      if (Math.random() < 0.35) this.say('windowTop');
    }
  }

  // ------------------------------------------------------------ intro

  startIntro() {
    this.setState('intro');
  }

  setIntroPhase(phase) {
    if (phase === 'roll') {
      if (this.enabled('roll')) {
        this.setState('roll', { dir: this.chooseDirection(), duration: 0.9, then: 'introStand' });
        this.plan.then = 'introStand';
      } else {
        this.setState('idle', { duration: 0.8 });
      }
    }
  }

  updateIntro() {
    // Falling phase: physics handles motion, land event advances.
  }

  // ------------------------------------------------------------ interaction

  setCursor(p, bodyCenter, dt) {
    if (!p) {
      this.cursor = null;
      return;
    }
    if (this.cursorPrev && dt > 0) {
      const d = Math.hypot(p.x - this.cursorPrev.x, p.y - this.cursorPrev.y);
      const sp = d / dt;
      this.cursorSpeed += (sp - this.cursorSpeed) * Math.min(1, dt * 10);
    }
    this.cursorPrev = { ...p };
    this.cursor = p;

    const s = this.s;
    const sens = s.behaviour.mouseSensitivity / 100;
    const dx = p.x - bodyCenter.x;
    const dy = p.y - bodyCenter.y;
    const dist = Math.hypot(dx, dy);
    const radius = (140 + 700 * sens) * this.scale;
    const busy = ['roll', 'somersaultF', 'somersaultB', 'sleep', 'dragged', 'intro', 'carry', 'scripted'].includes(this.state)
      || (this.state === 'preview');

    // Head look-at (relative to current facing).
    const near = dist < radius && !busy;
    const lookWeight = near && this.enabled('lookAtMouse') ? Math.min(1, 1.4 - dist / radius) : 0;
    const desiredYaw = Math.max(-1.1, Math.min(1.1, dx / (160 * this.scale)));
    this.anim.lookTarget.yaw = Math.max(-0.85, Math.min(0.85, desiredYaw - this.facing)) * 0.8;
    this.anim.lookTarget.pitch = Math.max(-0.35, Math.min(0.4, dy / (320 * this.scale))) * 0.7;
    this.anim.lookTarget.weight = lookWeight;

    // Eyes follow the cursor.
    this.anim.layers.eyes = this.enabled('eyesFollow') && !busy && dist < radius * 1.6;
    this.anim.eyeTarget.x = Math.max(-0.42, Math.min(0.42, dx / (260 * this.scale))) - this.anim.look.yaw * 0.5;
    this.anim.eyeTarget.y = Math.max(-0.3, Math.min(0.3, -dy / (300 * this.scale)));

    // Surprise when the cursor rushes in close.
    const rushRadius = (60 + 80 * sens) * this.scale;
    const rushSpeed = 2200 - 1400 * sens;
    if (dist < rushRadius && this.cursorSpeed > rushSpeed && this.cooldowns.surprised <= 0
      && this.enabled('surprised') && this.body.onGround
      && ['idle', 'walk', 'sit', 'lookAround'].includes(this.state)) {
      this.cooldowns.surprised = 6;
      this.setState('surprised');
    }
  }

  onClick() {
    if (this.state === 'dragged') return;
    if (this.state === 'carry') {
      this.say('release', { force: true });
      this.setState('surprised');
      return;
    }
    if (this.state === 'eat' || this.state === 'scripted') return;
    if (this.state === 'sleep') {
      if (this.enabled('wakeUp')) this.setState('wakeUp');
      else this.setState('idle');
      return;
    }
    if (!this.body.onGround) return;
    if (this.enabled('clickReact') && this.cooldowns.react <= 0) {
      this.cooldowns.react = 0.4;
      this.setState('clickReact');
    }
  }

  onDoubleClick() {
    if (this.state === 'dragged' || !this.body.onGround) return;
    if (this.enabled('somersaultB')) {
      this.setState('somersaultB', { dir: this.dir || 1 });
      this.plan.afterLand = 'celebrate';
    } else if (this.enabled('celebrate')) {
      this.setState('celebrate');
    }
  }

  startDrag() {
    this.setState('dragged');
    if (this.s.drag.reactions) this.say('dragged');
  }

  endDrag(vx, vy) {
    if (this.state !== 'dragged') return;
    this.body.frozen = false;
    this.body.clampToScreens();
    this.body.vx = Math.max(-1600, Math.min(1600, vx));
    this.body.vy = Math.max(-1600, Math.min(1600, vy));
    this.body.onGround = false;
    this.body.platform = null;
    this.setState('fall');
  }

  // ------------------------------------------------------------ cursor chase & carry

  /**
   * Raw cursor samples (independent of the frame rate).
   * Several quick left-right reversals of the mouse = "shaking" it.
   */
  onCursorSample(p, now = performance.now() / 1000) {
    const sh = this.shake;
    const prev = sh.prev;
    sh.prev = p;
    if (!prev) return false;
    const dx = p.x - prev.x;
    if (Math.abs(dx) < 14) return false;
    const sign = Math.sign(dx);
    if (sh.sign && sign !== sh.sign) sh.reversals.push(now);
    sh.sign = sign;
    while (sh.reversals.length && now - sh.reversals[0] > 1.1) sh.reversals.shift();
    if (sh.reversals.length < 4) return false;
    sh.reversals = [];
    const c = { x: this.body.x, y: this.body.y - 70 * this.scale };
    if (Math.hypot(p.x - c.x, p.y - c.y) > 1600) return false;
    this.onShake();
    return true;
  }

  canChase() {
    return this.s.fun.cursorCatch && this.enabled('chaseCursor') && this.cooldowns.chase <= 0
      && this.body.onGround && !['chase', 'carry', 'dragged', 'intro', 'preview', 'eat', 'scripted'].includes(this.state);
  }

  onShake() {
    if (this.state === 'sleep') {
      if (this.enabled('wakeUp')) this.setState('wakeUp', { then: this.canChase() ? 'chase' : null });
      return;
    }
    if (this.canChase()) this.setState('chase');
  }

  handPoint() {
    return { x: this.body.x, y: this.body.y - 168 * this.scale };
  }

  touchingCursor() {
    const c = this.cursor;
    if (!c) return false;
    const s = this.scale;
    const h = this.handPoint();
    if (Math.hypot(c.x - h.x, c.y - h.y) < 55 * s) return true;
    return Math.abs(c.x - this.body.x) < 38 * s && c.y > this.body.y - 175 * s && c.y < this.body.y + 4;
  }

  updateChase(dt) {
    const body = this.body;
    const c = this.cursor;
    if (!c || this.t >= this.plan.duration) {
      this.say('gaveUp');
      this.setState('sad', { duration: 2.5 });
      return;
    }
    const s = this.scale;
    const dx = c.x - body.x;
    const dir = Math.sign(dx) || this.dir;
    if (Math.abs(dx) > 8 * s) {
      this.dir = dir;
      this.facingTarget = FACING * dir;
    }
    const speed = Math.min(this.runSpeedPx() * 1.15, Math.abs(dx) * 5);
    body.targetVx = Math.abs(dx) < 6 * s ? 0 : dir * speed;
    if (body.onGround) {
      const want = speed > this.walkSpeedPx() * 1.3 ? 'run' : 'walk';
      if (this.anim.name !== want && this.anim.name !== 'reach') this.anim.play(want, { fade: 0.15 });
      if (this.anim.name === 'reach' && this.anim.current.done) this.anim.play(want, { fade: 0.15 });
      const cycleBase = (want === 'walk' ? 72 : 200) * s;
      if (this.anim.name === want) this.anim.setSpeed(Math.max(0.5, Math.min(2.2, Math.abs(body.vx) / cycleBase)));
    }

    // Jump toward a cursor that is above the panda.
    const above = body.y - 175 * s - c.y;
    if (above > 10 && Math.abs(dx) < 110 * s && body.onGround && this.cooldowns.chaseJump <= 0) {
      this.cooldowns.chaseJump = 0.9;
      const h = Math.min(above + 20 * s, 460 * s * this.s.animationGlobal.jumpIntensity);
      body.jump(Math.sqrt(2 * body.cfg.gravity * Math.max(40, h)), body.vx * 0.7);
      this.anim.play('reach', { fade: 0.08, restart: true });
    }

    if (this.cooldowns.attempt <= 0 && this.touchingCursor()) {
      this.cooldowns.attempt = 0.8;
      if (Math.random() * 100 < this.s.fun.catchChance) {
        body.targetVx = null;
        this.setState('carry');
        return;
      }
      this.say('missed');
      if (body.onGround) this.anim.play('reach', { fade: 0.08, restart: true });
    }
  }

  updateCarry(dt) {
    const body = this.body;
    const h = this.handPoint();
    if (this.holding) this.holdCursorFn(h.x, h.y - 4 * this.scale);
    if (this.t >= this.plan.turnAt) {
      this.plan.turnAt = this.t + rand(1.2, 2.5);
      this.dir = -this.dir;
      this.facingTarget = FACING * this.dir;
      body.targetVx = this.dir * this.walkSpeedPx() * 1.15;
    }
    if (this.t >= this.plan.duration) {
      this.holding = false;
      this.releaseCursorFn();
      this.say('release', { force: true });
      body.targetVx = null;
      if (this.enabled('celebrate')) this.setState('celebrate');
      else this.setState('idle');
    }
  }

  /** Main process released the cursor (user shook free, pressed Esc, timeout). */
  onCursorReleased(reason) {
    if (this.state !== 'carry') return;
    this.holding = false;
    this.say(reason === 'escaped' ? 'escaped' : 'release', { force: true });
    if (this.enabled('surprised')) this.setState('surprised');
    else this.setState('idle');
  }

  // ------------------------------------------------------------ music & mood

  setMood(mood) {
    this.mood = mood || 'neutral';
  }

  /** System audio says music is playing (or stopped). */
  setMusic({ playing, bpm, level }) {
    this.music = { playing: !!playing, bpm: bpm || this.music.bpm, level: level || 0 };
    if (!playing) return;
    if (this.state === 'dance' || !this.s.fun.musicDance || !this.enabled('dance')) return;
    if (!this.body.onGround || !['idle', 'walk', 'sit', 'lookAround', 'stretch', 'playful'].includes(this.state)) return;
    this.setState('dance', { music: true });
  }

  /** Commands from chat: soft ones never interrupt busy states. */
  chatCommand(name, soft) {
    if (soft && !CALM_STATES.has(this.state) && this.state !== 'sit') return;
    this.command(name);
  }

  // ------------------------------------------------------------ feeding

  feed() {
    if (!this.s.fun.hunger || ['dragged', 'intro', 'eat'].includes(this.state)) return false;
    if (!this.body.onGround) return false;
    if (this.state === 'carry') this.releaseCursorFn();
    if (this.getHunger() < 15) {
      this.say('full', { force: true });
      this.setState('headShake');
      return false;
    }
    this.setState('eat');
    return true;
  }

  // ------------------------------------------------------------ commands & preview

  /** Commands from the Control Center (quick actions & desktop previews). */
  command(name) {
    if (this.state === 'dragged') return;
    const onGround = this.body.onGround;
    switch (name) {
      case 'jump':
        if (onGround) this.setState('jump', { inPlace: true });
        break;
      case 'sit':
      case 'sleep':
      case 'celebrate':
      case 'roll':
      case 'playful':
      case 'stretch':
      case 'lookAround':
      case 'walk':
      case 'run':
      case 'clickReact':
      case 'surprised':
      case 'wakeUp':
        if (onGround) this.setState(name);
        break;
      case 'somersaultF':
      case 'somersaultB':
      case 'windowHop':
      case 'eat':
      case 'sad':
      case 'headShake':
        if (onGround) this.setState(name);
        break;
      case 'chaseCursor':
        if (onGround) this.setState('chase', { duration: 6 });
        break;
      case 'dance':
        if (onGround) this.setState('dance', { duration: 8 });
        break;
      case 'wave':
      case 'lookAtUser':
        if (onGround) this.setState(name);
        break;
      default:
        this.setState('preview', { name });
        break;
    }
  }

  /** Demonstrations for layer/physics animations. */
  runPreview(name) {
    switch (name) {
      case 'fall':
        this.anim.play('fall', { fade: 0.15 });
        this.plan.until = 2;
        break;
      case 'land':
        this.anim.play('land', { fade: 0.05, restart: true });
        this.plan.until = 0.8;
        break;
      case 'blink':
        this.anim.play('idle', { fade: 0.2 });
        this.anim.blinkTimer = 0;
        this.plan.until = 1.2;
        break;
      case 'breathe':
      case 'lookAtMouse':
      case 'eyesFollow':
      default:
        this.anim.play('idle', { fade: 0.2 });
        this.plan.until = 2.5;
        break;
    }
  }

  statusName() {
    if (this.state === 'sleep') return 'sleeping';
    if (this.state === 'dragged') return 'dragging';
    if (this.state === 'intro') return 'starting';
    if (this.state === 'carry') return 'carrying';
    return 'active';
  }
}

export { ONE_SHOTS };
