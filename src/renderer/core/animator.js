import { CLIPS, BONE_FIELDS } from './clips.js';

/**
 * Skeletal animation engine: plays clips with cross-fading and composes
 * procedural layers on top (breathing, blinking, head look-at, eye tracking).
 */
export class Animator {
  constructor(model) {
    this.model = model;
    this.current = null; // { name, clip, time, speed }
    this.previous = null;
    this.fade = 1;
    this.fadeDuration = 0.25;
    this.onFinish = null;

    // Layer state
    this.layers = { breathe: true, blink: true, look: true, eyes: true };
    this.time = 0;
    this.blinkTimer = 2 + Math.random() * 3;
    this.blinkPhase = -1;
    this.lookTarget = { yaw: 0, pitch: 0, weight: 0 };
    this.look = { yaw: 0, pitch: 0 };
    this.eyeTarget = { x: 0, y: 0 };
    this.eye = { x: 0, y: 0 };
    this.expression = { lid: 0, mouthOpen: 0, smile: 1 };
    this.forcedFace = null;
    this.play('idle', { fade: 0 });
  }

  has(name) {
    return !!CLIPS[name];
  }

  play(name, { fade = 0.25, speed = 1, onFinish = null, restart = false } = {}) {
    const clip = CLIPS[name];
    if (!clip) return false;
    if (!restart && this.current && this.current.name === name) {
      this.current.speed = speed;
      this.onFinish = onFinish;
      return true;
    }
    this.previous = fade > 0 && this.current ? this.current : null;
    this.fade = fade > 0 ? 0 : 1;
    this.fadeDuration = fade;
    this.current = { name, clip, time: 0, speed, done: false };
    this.onFinish = onFinish;
    return true;
  }

  setSpeed(speed) {
    if (this.current) this.current.speed = speed;
  }

  get name() {
    return this.current ? this.current.name : null;
  }

  get progress() {
    const c = this.current;
    return c ? Math.min(1, c.time / c.clip.duration) : 0;
  }

  step(entry, dt) {
    entry.time += dt * entry.speed;
    if (entry.clip.loop) return;
    if (entry.time >= entry.clip.duration) {
      entry.time = entry.clip.duration;
      entry.done = true;
    }
  }

  update(dt) {
    this.time += dt;
    const cur = this.current;
    const wasDone = cur.done;
    this.step(cur, dt);
    if (this.previous) {
      this.step(this.previous, dt);
      this.fade = Math.min(1, this.fade + dt / Math.max(0.001, this.fadeDuration));
      if (this.fade >= 1) this.previous = null;
    }

    const a = cur.clip.pose(cur.time);
    let pose = a;
    if (this.previous) {
      const b = this.previous.clip.pose(this.previous.time);
      pose = blend(b, a, easeInOut(this.fade));
    }

    this.applyLayers(pose, dt);
    this.applyPose(pose);

    if (!wasDone && cur.done && this.onFinish) {
      const fn = this.onFinish;
      this.onFinish = null;
      fn(cur.name);
    }
  }

  applyLayers(pose, dt) {
    const L = this.layers;
    const bone = (n) => (pose[n] = pose[n] || {});

    if (L.breathe) {
      const b = Math.sin(this.time * (Math.PI * 2 / 3.2));
      const sp = bone('spine');
      sp.sy = (sp.sy || 0) + 0.014 * b;
      sp.sx = (sp.sx || 0) + 0.008 * b;
      const ch = bone('chest');
      ch.py = (ch.py || 0) + 0.006 * b;
    }

    // Facial expression: clip face values blend toward targets.
    const f = pose.face || {};
    const target = {
      lid: f.lid ?? 0,
      mouthOpen: f.mouthOpen ?? 0,
      smile: f.smile ?? 1
    };
    if (this.forcedFace) Object.assign(target, this.forcedFace);
    const k = 1 - Math.exp(-dt * 14);
    for (const key of Object.keys(target)) {
      this.expression[key] += (target[key] - this.expression[key]) * k;
    }

    let lid = this.expression.lid;
    if (L.blink) {
      this.blinkTimer -= dt;
      if (this.blinkTimer <= 0 && this.blinkPhase < 0) {
        this.blinkPhase = 0;
        this.blinkTimer = Math.random() < 0.18 ? 0.25 : 2 + Math.random() * 4;
      }
    }
    if (this.blinkPhase >= 0) {
      this.blinkPhase += dt / 0.16;
      const v = this.blinkPhase < 0.5 ? this.blinkPhase * 2 : 2 - this.blinkPhase * 2;
      lid = Math.max(lid, v);
      if (this.blinkPhase >= 1) this.blinkPhase = -1;
    }

    // Head look-at.
    const lt = this.lookTarget;
    const lk = 1 - Math.exp(-dt * 6);
    const wantYaw = L.look ? lt.yaw * lt.weight : 0;
    const wantPitch = L.look ? lt.pitch * lt.weight : 0;
    this.look.yaw += (wantYaw - this.look.yaw) * lk;
    this.look.pitch += (wantPitch - this.look.pitch) * lk;
    const hd = bone('head');
    hd.ry = (hd.ry || 0) + this.look.yaw;
    hd.rx = (hd.rx || 0) + this.look.pitch;
    const ne = bone('neck');
    ne.ry = (ne.ry || 0) + this.look.yaw * 0.3;

    // Eyes.
    const ek = 1 - Math.exp(-dt * 18);
    let ex = 0;
    let ey = 0;
    if (pose.gaze) {
      ex = pose.gaze.x;
      ey = pose.gaze.y;
    }
    if (L.eyes) {
      ex += this.eyeTarget.x;
      ey += this.eyeTarget.y;
    }
    this.eye.x += (ex - this.eye.x) * ek;
    this.eye.y += (ey - this.eye.y) * ek;

    this.model.setFace({ lid, mouthOpen: this.expression.mouthOpen, smile: this.expression.smile });
    this.model.setGaze(clampAbs(this.eye.x, 0.42), clampAbs(this.eye.y, 0.32));
  }

  applyPose(pose) {
    const { bones, rest } = this.model;
    for (const [name, b] of Object.entries(bones)) {
      const r = rest[name];
      const p = pose[name];
      if (!p) {
        b.position.copy(r.p);
        b.rotation.copy(r.r);
        b.scale.copy(r.s);
        continue;
      }
      b.position.set(r.p.x + (p.px || 0), r.p.y + (p.py || 0), r.p.z + (p.pz || 0));
      b.rotation.set(r.r.x + (p.rx || 0), r.r.y + (p.ry || 0), r.r.z + (p.rz || 0));
      b.scale.set(r.s.x + (p.sx || 0), r.s.y + (p.sy || 0), r.s.z + (p.sz || 0));
    }
  }
}

function clampAbs(v, m) {
  return Math.max(-m, Math.min(m, v));
}

function easeInOut(x) {
  return x * x * (3 - 2 * x);
}

function blend(a, b, w) {
  const out = { face: {} };
  const names = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const n of names) {
    if (n === 'face' || n === 'gaze') continue;
    const pa = a[n] || {};
    const pb = b[n] || {};
    const o = {};
    for (const f of BONE_FIELDS) {
      const va = pa[f] || 0;
      const vb = pb[f] || 0;
      if (va || vb) o[f] = va + (vb - va) * w;
    }
    out[n] = o;
  }
  const fa = a.face || {};
  const fb = b.face || {};
  out.face = {
    lid: (fa.lid ?? 0) + ((fb.lid ?? 0) - (fa.lid ?? 0)) * w,
    mouthOpen: (fa.mouthOpen ?? 0) + ((fb.mouthOpen ?? 0) - (fa.mouthOpen ?? 0)) * w,
    smile: (fa.smile ?? 1) + ((fb.smile ?? 1) - (fa.smile ?? 1)) * w
  };
  if (a.gaze || b.gaze) {
    const ga = a.gaze || { x: 0, y: 0 };
    const gb = b.gaze || { x: 0, y: 0 };
    out.gaze = { x: ga.x + (gb.x - ga.x) * w, y: ga.y + (gb.y - ga.y) * w };
  }
  return out;
}

export { blend };
