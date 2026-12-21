/**
 * Skeletal animation clips. Each clip produces a pose (bone offsets relative
 * to the rest pose) for a given local time. Poses are blended by the animator
 * with cross-fades, so any clip can transition smoothly into any other.
 *
 * Pose format: { boneName: { rx, ry, rz, px, py, pz, sx, sy, sz }, face: { lid, mouthOpen, smile } }
 */

const TAU = Math.PI * 2;
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (v) => { const x = clamp01(v); return x * x * (3 - 2 * x); };
/** 0→1 over [a,b], then 1, then 1→0 over [c,d]. */
const envelope = (t, a, b, c, d) => (t < b ? smooth((t - a) / (b - a)) : t < c ? 1 : 1 - smooth((t - c) / (d - c)));

function pose() {
  return { face: {} };
}
function set(p, bone, vals) {
  p[bone] = Object.assign(p[bone] || {}, vals);
  return p;
}

const SIT = (p, k = 1) => {
  set(p, 'hips', { py: -0.31 * k });
  set(p, 'legL', { rx: -1.38 * k, rz: 0.12 * k });
  set(p, 'legR', { rx: -1.38 * k, rz: -0.12 * k });
  set(p, 'footL', { rx: 0.85 * k });
  set(p, 'footR', { rx: 0.85 * k });
  set(p, 'shoulderL', { rx: -0.45 * k, rz: -0.06 * k });
  set(p, 'shoulderR', { rx: -0.45 * k, rz: 0.06 * k });
  set(p, 'spine', { rx: -0.06 * k });
  return p;
};

const TUCK = (p) => {
  set(p, 'hips', { py: 0.1 });
  set(p, 'spine', { rx: 0.5 });
  set(p, 'chest', { rx: 0.25 });
  set(p, 'head', { rx: 0.45 });
  set(p, 'shoulderL', { rx: -1.3, rz: -0.25 });
  set(p, 'shoulderR', { rx: -1.3, rz: 0.25 });
  set(p, 'legL', { rx: -1.5 });
  set(p, 'legR', { rx: -1.5 });
  set(p, 'footL', { rx: 0.6 });
  set(p, 'footR', { rx: 0.6 });
  p.face = { lid: 0.85, smile: 1.2 };
  return p;
};

export const CLIPS = {
  idle: {
    loop: true,
    duration: 4,
    pose(t) {
      const p = pose();
      const w = Math.sin((t / 4) * TAU);
      set(p, 'spine', { rz: 0.018 * w });
      set(p, 'head', { rz: 0.035 * Math.sin((t / 4) * TAU + 1) });
      set(p, 'shoulderL', { rz: 0.03 * w });
      set(p, 'shoulderR', { rz: 0.03 * w });
      return p;
    }
  },

  walk: {
    loop: true,
    duration: 0.9,
    pose(t) {
      const p = pose();
      const f = (t / 0.9) * TAU;
      const s = Math.sin(f);
      set(p, 'legL', { rx: 0.55 * s });
      set(p, 'legR', { rx: -0.55 * s });
      set(p, 'footL', { rx: -0.25 * Math.max(0, s) });
      set(p, 'footR', { rx: -0.25 * Math.max(0, -s) });
      set(p, 'shoulderL', { rx: -0.42 * s });
      set(p, 'shoulderR', { rx: 0.42 * s });
      set(p, 'hips', { py: 0.035 * Math.abs(Math.cos(f)), rz: 0.07 * s });
      set(p, 'spine', { rz: -0.035 * s, rx: 0.05 });
      set(p, 'head', { rz: 0.045 * s, rx: -0.04 });
      set(p, 'earL', { rz: 0.06 * s });
      set(p, 'earR', { rz: 0.06 * s });
      return p;
    }
  },

  run: {
    loop: true,
    duration: 0.44,
    pose(t) {
      const p = pose();
      const f = (t / 0.44) * TAU;
      const s = Math.sin(f);
      set(p, 'legL', { rx: 0.95 * s });
      set(p, 'legR', { rx: -0.95 * s });
      set(p, 'footL', { rx: -0.5 * Math.max(0, s) });
      set(p, 'footR', { rx: -0.5 * Math.max(0, -s) });
      set(p, 'shoulderL', { rx: -0.9 * s, rz: 0.15 });
      set(p, 'shoulderR', { rx: 0.9 * s, rz: -0.15 });
      set(p, 'hips', { py: 0.07 * Math.abs(Math.cos(f)), rz: 0.05 * s });
      set(p, 'spine', { rx: 0.22 });
      set(p, 'head', { rx: -0.16, rz: 0.04 * s });
      set(p, 'earL', { rx: -0.25 });
      set(p, 'earR', { rx: -0.25 });
      p.face = { smile: 1.3 };
      return p;
    }
  },

  jump: {
    loop: false,
    duration: 0.9,
    /** Anticipation crouch, launch at 0.16 s, then an airborne pose. */
    launchAt: 0.16,
    pose(t) {
      const p = pose();
      const crouch = t < 0.16 ? smooth(t / 0.16) : 1 - smooth((t - 0.16) / 0.12);
      const air = smooth((t - 0.16) / 0.2);
      set(p, 'hips', { py: -0.14 * crouch, sy: -0.12 * crouch, sx: 0.06 * crouch, sz: 0.06 * crouch });
      set(p, 'legL', { rx: -0.5 * crouch - 0.35 * air });
      set(p, 'legR', { rx: -0.5 * crouch + 0.25 * air });
      set(p, 'shoulderL', { rz: 2.2 * air, rx: 0.5 * crouch });
      set(p, 'shoulderR', { rz: -2.2 * air, rx: 0.5 * crouch });
      set(p, 'spine', { rx: 0.2 * crouch - 0.1 * air });
      set(p, 'head', { rx: -0.15 * air });
      set(p, 'earL', { rx: -0.3 * air });
      set(p, 'earR', { rx: -0.3 * air });
      p.face = { smile: 1 + 0.4 * air, mouthOpen: 0.35 * air };
      return p;
    }
  },

  fall: {
    loop: true,
    duration: 0.5,
    pose(t) {
      const p = pose();
      const f = (t / 0.5) * TAU;
      set(p, 'shoulderL', { rz: 2.1 + 0.35 * Math.sin(f), rx: 0.2 * Math.sin(f * 0.5) });
      set(p, 'shoulderR', { rz: -2.1 - 0.35 * Math.sin(f + 1.3), rx: 0.2 * Math.cos(f * 0.5) });
      set(p, 'legL', { rx: 0.4 * Math.sin(f) });
      set(p, 'legR', { rx: -0.4 * Math.sin(f) });
      set(p, 'head', { rx: -0.2 });
      set(p, 'earL', { rx: -0.5, rz: 0.2 });
      set(p, 'earR', { rx: -0.5, rz: -0.2 });
      set(p, 'hips', { sy: 0.06, sx: -0.03, sz: -0.03 });
      p.face = { mouthOpen: 0.75, lid: 0 };
      return p;
    }
  },

  land: {
    loop: false,
    duration: 0.5,
    pose(t) {
      const p = pose();
      const e = Math.pow(1 - clamp01(t / 0.5), 2);
      const wob = Math.sin(t * 28) * e;
      set(p, 'hips', { py: -0.12 * e, sy: -0.22 * e + 0.05 * wob, sx: 0.12 * e, sz: 0.12 * e });
      set(p, 'legL', { rx: -0.3 * e, rz: 0.2 * e });
      set(p, 'legR', { rx: -0.3 * e, rz: -0.2 * e });
      set(p, 'shoulderL', { rz: 0.7 * e });
      set(p, 'shoulderR', { rz: -0.7 * e });
      set(p, 'head', { rx: 0.15 * e });
      p.face = { lid: 0.5 * e };
      return p;
    }
  },

  roll: {
    loop: true,
    duration: 1,
    pose() { return TUCK(pose()); }
  },

  somersaultF: {
    loop: false,
    duration: 0.95,
    pose() { return TUCK(pose()); }
  },

  somersaultB: {
    loop: false,
    duration: 0.95,
    pose() { return TUCK(pose()); }
  },

  sit: {
    loop: true,
    duration: 5,
    pose(t) {
      const p = SIT(pose());
      const w = Math.sin((t / 5) * TAU);
      set(p, 'head', { rz: 0.06 * w, ry: 0.1 * Math.sin((t / 5) * TAU * 0.5) });
      set(p, 'footL', { rx: 0.85 + 0.08 * Math.max(0, Math.sin(t * 2.4)) });
      set(p, 'footR', { rx: 0.85 + 0.08 * Math.max(0, Math.sin(t * 2.4 + 2)) });
      p.face = { smile: 1.1 };
      return p;
    }
  },

  sleep: {
    loop: true,
    duration: 3.6,
    pose(t) {
      const p = SIT(pose());
      const b = Math.sin((t / 3.6) * TAU);
      set(p, 'spine', { rx: 0.22, sy: 0.025 * b });
      set(p, 'chest', { rx: 0.08 });
      set(p, 'head', { rx: 0.3 + 0.03 * b, rz: 0.16 });
      set(p, 'shoulderL', { rx: -0.25, rz: -0.12 });
      set(p, 'shoulderR', { rx: -0.25, rz: 0.12 });
      set(p, 'earL', { rz: 0.12 });
      set(p, 'earR', { rz: -0.12 });
      p.face = { lid: 1, smile: 0.7, mouthOpen: 0 };
      return p;
    }
  },

  stretch: {
    loop: false,
    duration: 2.6,
    pose(t) {
      const p = pose();
      const k = envelope(t, 0, 0.6, 1.9, 2.6);
      const wob = Math.sin(t * 9) * 0.06 * k;
      set(p, 'shoulderL', { rz: 2.75 * k + wob, rx: -0.1 * k });
      set(p, 'shoulderR', { rz: -2.75 * k - wob, rx: -0.1 * k });
      set(p, 'spine', { rx: -0.22 * k, sy: 0.05 * k });
      set(p, 'chest', { rx: -0.1 * k });
      set(p, 'head', { rx: -0.32 * k });
      set(p, 'hips', { py: 0.02 * k });
      set(p, 'footL', { rx: -0.2 * k });
      set(p, 'footR', { rx: -0.2 * k });
      p.face = { lid: 0.75 * k, mouthOpen: 0.95 * envelope(t, 0.3, 0.8, 1.6, 2.1), smile: 1 };
      return p;
    }
  },

  wakeUp: {
    loop: false,
    duration: 2.2,
    pose(t) {
      const p = pose();
      const sitK = 1 - smooth((t - 1.5) / 0.7);
      SIT(p, sitK);
      const rub = envelope(t, 0.2, 0.5, 1.2, 1.5);
      set(p, 'shoulderL', { rx: -0.45 * sitK - 1.9 * rub, rz: 0.55 * rub + 0.18 * Math.sin(t * 22) * rub });
      set(p, 'shoulderR', { rx: -0.45 * sitK - 1.9 * rub, rz: -0.55 * rub - 0.18 * Math.sin(t * 22 + 1) * rub });
      const shake = envelope(t, 1.4, 1.55, 1.85, 2.0);
      set(p, 'head', { ry: 0.28 * Math.sin(t * 26) * shake, rx: 0.3 * (1 - smooth(t / 0.6)) });
      p.face = { lid: 1 - smooth((t - 0.1) / 1.3), smile: 0.8 + 0.4 * smooth((t - 1.6) / 0.5) };
      return p;
    }
  },

  lookAround: {
    loop: false,
    duration: 3.4,
    pose(t) {
      const p = pose();
      let yaw;
      if (t < 0.6) yaw = 0.75 * smooth(t / 0.6);
      else if (t < 1.4) yaw = 0.75;
      else if (t < 2.2) yaw = 0.75 - 1.5 * smooth((t - 1.4) / 0.8);
      else if (t < 2.8) yaw = -0.75;
      else yaw = -0.75 * (1 - smooth((t - 2.8) / 0.6));
      set(p, 'head', { ry: yaw, rx: -0.06 * Math.abs(yaw) });
      set(p, 'spine', { ry: yaw * 0.25 });
      p.gaze = { x: yaw * 0.4, y: 0.05 };
      p.face = { smile: 1 };
      return p;
    }
  },

  clickReact: {
    loop: false,
    duration: 0.85,
    pose(t) {
      const p = pose();
      const e = Math.pow(1 - clamp01(t / 0.85), 1.5);
      const b = Math.sin(t * 18) * e;
      set(p, 'hips', { sy: -0.1 * b, sx: 0.06 * b, sz: 0.06 * b, py: 0.04 * Math.abs(b) });
      set(p, 'shoulderL', { rz: 0.9 * e });
      set(p, 'shoulderR', { rz: -0.9 * e });
      set(p, 'head', { rz: 0.15 * Math.sin(t * 12) * e });
      set(p, 'earL', { rz: -0.2 * b });
      set(p, 'earR', { rz: 0.2 * b });
      p.face = { lid: 0.45 * e, smile: 1 + 0.6 * e };
      return p;
    }
  },

  surprised: {
    loop: false,
    duration: 1.1,
    pose(t) {
      const p = pose();
      const k = envelope(t, 0, 0.08, 0.6, 1.1);
      set(p, 'hips', { py: 0.06 * k, sy: 0.08 * k });
      set(p, 'shoulderL', { rz: 1.5 * k, rx: -0.3 * k });
      set(p, 'shoulderR', { rz: -1.5 * k, rx: -0.3 * k });
      set(p, 'head', { rx: -0.18 * k });
      set(p, 'spine', { rx: -0.12 * k });
      set(p, 'earL', { sx: 0.25 * k, sy: 0.25 * k, rz: 0.15 * k });
      set(p, 'earR', { sx: 0.25 * k, sy: 0.25 * k, rz: -0.15 * k });
      p.face = { mouthOpen: 0.85 * k, lid: 0 };
      return p;
    }
  },

  playful: {
    loop: false,
    duration: 2.8,
    pose(t) {
      const p = pose();
      const k = envelope(t, 0, 0.25, 2.4, 2.8);
      const f = t * TAU * 1.6;
      set(p, 'hips', { rz: 0.2 * Math.sin(f) * k, py: 0.05 * Math.abs(Math.sin(f)) * k });
      set(p, 'spine', { rz: -0.1 * Math.sin(f) * k });
      set(p, 'head', { rz: -0.18 * Math.sin(f) * k, ry: 0.2 * Math.sin(f * 0.5) * k });
      set(p, 'shoulderL', { rz: (1.4 + 0.7 * Math.sin(f)) * k });
      set(p, 'shoulderR', { rz: -(1.4 + 0.7 * Math.sin(f + Math.PI)) * k });
      set(p, 'legL', { rx: -0.35 * Math.max(0, Math.sin(f)) * k });
      set(p, 'legR', { rx: -0.35 * Math.max(0, -Math.sin(f)) * k });
      set(p, 'earL', { rz: 0.15 * Math.sin(f * 2) * k });
      set(p, 'earR', { rz: -0.15 * Math.sin(f * 2) * k });
      p.face = { smile: 1 + 0.5 * k, lid: 0.35 * k };
      return p;
    }
  },

  celebrate: {
    loop: false,
    duration: 2.4,
    pose(t) {
      const p = pose();
      const k = envelope(t, 0, 0.2, 2.0, 2.4);
      const f = t * TAU * 2;
      const hop = Math.abs(Math.sin(f * 0.5));
      set(p, 'hips', { py: 0.16 * hop * k, sy: 0.05 * hop * k });
      set(p, 'shoulderL', { rz: (2.55 + 0.25 * Math.sin(f)) * k, rx: 0.2 * Math.sin(f) * k });
      set(p, 'shoulderR', { rz: -(2.55 + 0.25 * Math.sin(f + 1)) * k, rx: 0.2 * Math.cos(f) * k });
      set(p, 'legL', { rx: -0.25 * hop * k });
      set(p, 'legR', { rx: -0.25 * hop * k });
      set(p, 'head', { rx: -0.15 * k, rz: 0.1 * Math.sin(f * 0.5) * k });
      p.face = { smile: 1.6 * k + (1 - k), lid: 0.4 * k, mouthOpen: 0.45 * k };
      return p;
    }
  },

  eat: {
    loop: true,
    duration: 1.4,
    pose(t) {
      const p = SIT(pose());
      const f = (t / 1.4) * TAU;
      const chew = (Math.sin(t * 13) + 1) / 2;
      set(p, 'shoulderR', { rx: -2.05 + 0.15 * Math.sin(f), rz: 0.55 });
      set(p, 'shoulderL', { rx: -1.7 + 0.12 * Math.sin(f + 0.6), rz: -0.6 });
      set(p, 'head', { rx: 0.08 + 0.05 * Math.sin(t * 13), rz: 0.05 * Math.sin(f) });
      set(p, 'footL', { rx: 0.85 + 0.1 * Math.max(0, Math.sin(t * 3)) });
      set(p, 'footR', { rx: 0.85 + 0.1 * Math.max(0, Math.sin(t * 3 + 2)) });
      p.face = { mouthOpen: 0.15 + 0.3 * chew, lid: 0.35, smile: 1.3 };
      return p;
    }
  },

  carry: {
    loop: true,
    duration: 0.9,
    pose(t) {
      const p = CLIPS.walk.pose(t);
      const f = (t / 0.9) * TAU;
      set(p, 'shoulderL', { rz: 2.8 + 0.06 * Math.sin(f), rx: -0.25 });
      set(p, 'shoulderR', { rz: -2.8 - 0.06 * Math.sin(f), rx: -0.25 });
      set(p, 'head', { rx: -0.22, rz: 0.04 * Math.sin(f) });
      p.face = { smile: 1.45, lid: 0.3 };
      return p;
    }
  },

  reach: {
    loop: false,
    duration: 0.7,
    pose(t) {
      const p = pose();
      const k = envelope(t, 0, 0.12, 0.4, 0.7);
      const close = smooth((t - 0.25) / 0.15) * (1 - smooth((t - 0.45) / 0.2));
      set(p, 'shoulderL', { rz: (2.9 - 0.35 * close) * k, rx: -0.2 * k });
      set(p, 'shoulderR', { rz: -(2.9 - 0.35 * close) * k, rx: -0.2 * k });
      set(p, 'hips', { py: 0.1 * k, sy: 0.06 * k });
      set(p, 'spine', { rx: -0.12 * k });
      set(p, 'head', { rx: -0.3 * k });
      set(p, 'legL', { rx: 0.2 * k });
      set(p, 'legR', { rx: -0.15 * k });
      p.face = { mouthOpen: 0.45 * k, lid: 0 };
      return p;
    }
  },

  sad: {
    loop: true,
    duration: 3,
    pose(t) {
      const p = pose();
      const b = Math.sin((t / 3) * TAU);
      set(p, 'spine', { rx: 0.14 });
      set(p, 'head', { rx: 0.38 + 0.03 * b, rz: 0.06 });
      set(p, 'shoulderL', { rz: -0.1, rx: -0.15 });
      set(p, 'shoulderR', { rz: 0.1, rx: -0.15 });
      set(p, 'earL', { rz: 0.35 });
      set(p, 'earR', { rz: -0.35 });
      p.face = { smile: 0.3, lid: 0.4 };
      return p;
    }
  },

  headShake: {
    loop: false,
    duration: 1.1,
    pose(t) {
      const p = pose();
      const k = envelope(t, 0, 0.1, 0.8, 1.1);
      set(p, 'head', { ry: 0.38 * Math.sin(t * 17) * k });
      set(p, 'shoulderL', { rz: 0.25 * k, rx: -0.6 * k });
      set(p, 'shoulderR', { rz: -0.25 * k, rx: -0.6 * k });
      p.face = { smile: 0.9, lid: 0.3 * k };
      return p;
    }
  },

  wave: {
    loop: false,
    duration: 1.8,
    pose(t) {
      const p = pose();
      const k = envelope(t, 0, 0.25, 1.45, 1.8);
      const w = Math.sin(t * 13);
      set(p, 'shoulderR', { rz: -(2.55 * k), rx: -0.15 * k });
      set(p, 'handR', { rz: 0.45 * w * k });
      set(p, 'shoulderL', { rz: 0.1 * k });
      set(p, 'head', { rz: -0.12 * k, rx: -0.05 * k });
      set(p, 'spine', { rz: 0.05 * k });
      set(p, 'hips', { py: 0.02 * Math.abs(w) * k });
      p.face = { smile: 1 + 0.5 * k, lid: 0.15 * k };
      return p;
    }
  },

  dance: {
    loop: true,
    duration: 1, // one bar = two beats at speed 1 (120 BPM)
    pose(t) {
      const p = pose();
      const ph = (t % 1) * TAU;       // bar phase
      const beat = Math.abs(Math.sin(ph)); // bounce on every beat
      const sway = Math.sin(ph);
      const bar = Math.floor(t) % 4;  // vary the move every bar
      set(p, 'hips', { py: -0.07 + 0.09 * beat, rz: 0.16 * sway, sy: -0.04 * (1 - beat) });
      set(p, 'spine', { rz: -0.1 * sway, ry: bar === 2 ? 0.35 * sway : 0 });
      set(p, 'head', { rz: 0.14 * sway, rx: -0.06 + 0.08 * beat });
      if (bar === 1 || bar === 3) {
        // arms up, waving side to side
        set(p, 'shoulderL', { rz: 2.4 + 0.3 * sway, rx: -0.1 });
        set(p, 'shoulderR', { rz: -2.4 + 0.3 * sway, rx: -0.1 });
      } else {
        // pumping arms
        set(p, 'shoulderL', { rz: 0.9 + 0.6 * beat, rx: -0.6 * beat });
        set(p, 'shoulderR', { rz: -0.9 - 0.6 * (1 - beat), rx: -0.6 * (1 - beat) });
      }
      set(p, 'legL', { rx: -0.3 * Math.max(0, sway), rz: 0.08 * sway });
      set(p, 'legR', { rx: -0.3 * Math.max(0, -sway), rz: 0.08 * sway });
      set(p, 'earL', { rz: 0.12 * sway });
      set(p, 'earR', { rz: 0.12 * sway });
      p.face = { smile: 1.45, lid: 0.3 };
      return p;
    }
  },

  lookAtUser: {
    loop: false,
    duration: 2.6,
    pose(t) {
      const p = pose();
      const k = envelope(t, 0, 0.3, 2.2, 2.6);
      set(p, 'head', { rx: -0.12 * k, rz: 0.12 * Math.sin(t * 2) * k });
      set(p, 'shoulderL', { rx: -0.2 * k });
      set(p, 'shoulderR', { rx: -0.2 * k });
      p.gaze = { x: 0, y: 0.05 * k };
      p.face = { smile: 1.25, lid: 0 };
      return p;
    }
  },

  ready: {
    loop: true,
    duration: 0.8,
    pose(t) {
      const p = pose();
      const b = Math.sin((t / 0.8) * TAU);
      set(p, 'hips', { py: -0.1 + 0.015 * b, sy: -0.05 });
      set(p, 'spine', { rx: 0.32 });
      set(p, 'head', { rx: -0.3 });
      set(p, 'legL', { rx: -0.55 });
      set(p, 'legR', { rx: 0.35 });
      set(p, 'footL', { rx: 0.3 });
      set(p, 'shoulderL', { rx: 0.7, rz: 0.2 });
      set(p, 'shoulderR', { rx: -0.9, rz: -0.2 });
      p.face = { smile: 1.2, lid: 0.25 };
      return p;
    }
  },

  punch: {
    loop: false,
    duration: 0.55,
    pose(t) {
      const p = pose();
      const wind = t < 0.15 ? smooth(t / 0.15) : 0;
      const hit = t >= 0.15 ? 1 - smooth((t - 0.2) / 0.35) : 0;
      set(p, 'shoulderR', { rx: 0.5 * wind - 1.65 * hit, rz: -0.25 });
      set(p, 'shoulderL', { rx: -0.6, rz: 0.4 });
      set(p, 'spine', { ry: 0.3 * wind - 0.35 * hit, rx: 0.15 * hit });
      set(p, 'hips', { pz: 0.12 * hit });
      set(p, 'head', { rx: -0.1 });
      p.face = { smile: 1.2, mouthOpen: 0.35 * hit };
      return p;
    }
  },

  hit: {
    loop: false,
    duration: 0.6,
    pose(t) {
      const p = pose();
      const k = envelope(t, 0, 0.06, 0.2, 0.6);
      set(p, 'spine', { rx: -0.35 * k });
      set(p, 'head', { rx: -0.4 * k, rz: 0.15 * Math.sin(t * 25) * k });
      set(p, 'shoulderL', { rz: 1.1 * k });
      set(p, 'shoulderR', { rz: -1.1 * k });
      set(p, 'hips', { pz: -0.12 * k });
      set(p, 'earL', { rz: 0.3 * k });
      set(p, 'earR', { rz: -0.3 * k });
      p.face = { mouthOpen: 0.6 * k, lid: 0.4 * k };
      return p;
    }
  },

  hug: {
    loop: true,
    duration: 1.6,
    pose(t) {
      const p = pose();
      const sway = Math.sin((t / 1.6) * TAU);
      set(p, 'shoulderL', { rx: -1.35, rz: -0.55 });
      set(p, 'shoulderR', { rx: -1.35, rz: 0.55 });
      set(p, 'spine', { rx: 0.18, rz: 0.06 * sway });
      set(p, 'head', { rx: 0.12, rz: 0.12 * sway });
      set(p, 'hips', { rz: 0.04 * sway });
      p.face = { smile: 1.45, lid: 0.75 };
      return p;
    }
  },

  dizzy: {
    loop: true,
    duration: 1.2,
    pose(t) {
      const p = SIT(pose());
      const a = (t / 1.2) * TAU;
      set(p, 'head', { rz: 0.22 * Math.sin(a), rx: 0.15 + 0.12 * Math.cos(a) });
      set(p, 'spine', { rz: 0.08 * Math.sin(a + 1) });
      set(p, 'shoulderL', { rx: -0.2, rz: 0.4 });
      set(p, 'shoulderR', { rx: -0.2, rz: -0.4 });
      p.face = { lid: 0.55, mouthOpen: 0.25, smile: 0.8 };
      p.gaze = { x: 0.3 * Math.sin(a * 2), y: 0.2 * Math.cos(a * 2) };
      return p;
    }
  },

  dragged: {
    loop: true,
    duration: 1.2,
    pose(t) {
      const p = pose();
      const f = (t / 1.2) * TAU;
      set(p, 'shoulderL', { rz: 2.4 + 0.12 * Math.sin(f) });
      set(p, 'shoulderR', { rz: -2.4 - 0.12 * Math.sin(f) });
      set(p, 'legL', { rx: 0.3 * Math.sin(f) });
      set(p, 'legR', { rx: -0.3 * Math.sin(f) });
      set(p, 'hips', { sy: 0.06 });
      set(p, 'head', { rz: 0.1 * Math.sin(f * 0.5) });
      p.face = { smile: 1.25, mouthOpen: 0.2 };
      return p;
    }
  }
};

export const BONE_FIELDS = ['rx', 'ry', 'rz', 'px', 'py', 'pz', 'sx', 'sy', 'sz'];
export { smooth, envelope, clamp01 };
