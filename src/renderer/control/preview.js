import { Stage, createLoop, webglAvailable } from '../core/stage.js';
import { PandaModel } from '../core/panda-model.js';
import { Animator } from '../core/animator.js';
import { CLIPS } from '../core/clips.js';

/**
 * One shared WebGL preview (a single context) that is moved between pages.
 * Supports mirroring the desktop pet, demonstrating any animation in place,
 * and live colour/accessory previews before they are applied.
 */
export class PandaPreview {
  constructor({ quality = 'high' } = {}) {
    this.ok = webglAvailable();
    this.canvas = document.createElement('canvas');
    this.container = null;
    this.yaw = 0;
    this.yawTarget = 0;
    this.autoSpin = false;
    this.demo = null;
    this.mirrorName = null;
    this.onDemoEnd = null;
    if (!this.ok) return;

    this.stage = new Stage(this.canvas, { quality, framing: 'preview' });
    this.model = new PandaModel({ quality });
    this.stage.scene.add(this.model.object);
    this.animator = new Animator(this.model);
    this.loop = createLoop((dt) => this.tick(dt), () => 60);
    this.resizeObserver = new ResizeObserver(() => this.resize());

    this.drag = null;
    this.canvas.addEventListener('pointermove', (e) => this.onPointer(e));
    this.canvas.addEventListener('pointerleave', () => {
      this.animator.lookTarget.weight = 0;
      this.animator.eyeTarget.x = 0;
      this.animator.eyeTarget.y = 0;
    });
    this.canvas.addEventListener('pointerdown', (e) => {
      this.drag = { x: e.clientX, yaw: this.yawTarget };
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointerup', () => { this.drag = null; });
    document.addEventListener('visibilitychange', () => this.refresh());
  }

  attach(container) {
    if (!this.ok) {
      container.innerHTML = '';
      return;
    }
    if (this.container) this.resizeObserver.unobserve(this.container);
    this.container = container;
    container.prepend(this.canvas);
    this.resizeObserver.observe(container);
    this.resize();
    this.refresh();
  }

  detach() {
    if (this.container) this.resizeObserver.unobserve(this.container);
    this.container = null;
    this.canvas.remove();
    this.refresh();
  }

  refresh() {
    if (!this.ok) return;
    if (this.container && !document.hidden) this.loop.start();
    else this.loop.stop();
  }

  resize() {
    if (!this.container) return;
    const r = this.container.getBoundingClientRect();
    this.stage.resize(r.width, r.height);
  }

  setAppearance(appearance) {
    if (!this.ok) return;
    this.model.setColors(appearance.colors);
    this.model.setAccessories(appearance.accessories);
  }

  setLayers(settings) {
    if (!this.ok) return;
    this.animator.layers.breathe = settings.animations.breathe.enabled;
    this.animator.layers.blink = settings.animations.blink.enabled;
  }

  setMode({ autoSpin = false } = {}) {
    this.autoSpin = autoSpin;
    if (!autoSpin) this.yawTarget = 0;
  }

  onPointer(e) {
    if (!this.ok) return;
    const r = this.canvas.getBoundingClientRect();
    if (this.drag) {
      this.yawTarget = this.drag.yaw + (e.clientX - this.drag.x) * 0.012;
      this.autoSpin = false;
      return;
    }
    const nx = ((e.clientX - r.left) / r.width) * 2 - 1;
    const ny = ((e.clientY - r.top) / r.height) * 2 - 1;
    this.animator.lookTarget.yaw = nx * 0.55;
    this.animator.lookTarget.pitch = ny * 0.3;
    this.animator.lookTarget.weight = this.demo ? 0 : 1;
    this.animator.eyeTarget.x = nx * 0.3;
    this.animator.eyeTarget.y = -ny * 0.25;
  }

  /** Show the same animation the desktop pet is currently playing. */
  mirror(name) {
    if (!this.ok || this.demo || !name || !CLIPS[name] || name === this.mirrorName) return;
    this.mirrorName = name;
    this.animator.play(name, { fade: 0.3 });
    this.yawTarget = name === 'walk' || name === 'run' ? 0.7 : 0;
  }

  /** Demonstrate an animation in place. Returns the demo length in seconds. */
  play(name) {
    if (!this.ok) return 0;
    const a = this.animator;
    const m = this.model;
    const demo = { name, t: 0, duration: 2.6, y: 0, vy: 0, spin: 0 };
    this.mirrorName = null;
    a.lookTarget.weight = 0;
    switch (name) {
      case 'walk': case 'run':
        a.play(name, { fade: 0.2 });
        demo.duration = 3;
        this.yawTarget = 0.85;
        break;
      case 'jump':
        a.play('jump', { fade: 0.1, restart: true });
        demo.duration = 1.3;
        demo.jumpAt = 0.16;
        break;
      case 'windowHop':
        a.play('jump', { fade: 0.1, restart: true });
        demo.duration = 1.6;
        demo.jumpAt = 0.16;
        demo.big = true;
        break;
      case 'eat':
        a.play('eat', { fade: 0.3 });
        m.setProp('snack', true);
        demo.duration = 3.5;
        demo.prop = 'snack';
        break;
      case 'chaseCursor':
        a.play('run', { fade: 0.15 });
        demo.duration = 2.6;
        demo.reachAt = 1.4;
        this.yawTarget = 0.85;
        break;
      case 'fall':
        a.play('fall', { fade: 0.15 });
        demo.duration = 2;
        break;
      case 'land':
        a.play('land', { fade: 0.05, restart: true });
        demo.duration = 1;
        break;
      case 'roll':
        a.play('roll', { fade: 0.15 });
        demo.duration = 2;
        demo.spin = -Math.PI * 2;
        this.yawTarget = 0.85;
        break;
      case 'somersaultF': case 'somersaultB':
        a.play(name, { fade: 0.1, restart: true });
        demo.duration = 1.4;
        demo.vy = 3.4;
        demo.flip = name === 'somersaultF' ? -1 : 1;
        this.yawTarget = 0.85;
        break;
      case 'breathe':
        a.play('idle', { fade: 0.2 });
        demo.boostBreath = true;
        break;
      case 'blink':
        a.play('idle', { fade: 0.2 });
        demo.blinks = [0.2, 0.9, 1.25, 2.0];
        break;
      case 'lookAtMouse': case 'eyesFollow':
        a.play('idle', { fade: 0.2 });
        demo.circle = name;
        demo.duration = 3;
        break;
      case 'clickReact':
        a.play('clickReact', { fade: 0.1, restart: true });
        m.emit('heart', { count: 3 });
        demo.duration = 1.2;
        break;
      case 'surprised':
        a.play('surprised', { fade: 0.08, restart: true });
        m.emit('bang');
        demo.duration = 1.4;
        break;
      case 'celebrate':
        a.play('celebrate', { fade: 0.15, restart: true });
        m.emit('star', { count: 6, spread: 1.6 });
        break;
      case 'sleep':
        a.play('sleep', { fade: 0.5 });
        demo.duration = 4;
        demo.z = true;
        break;
      default:
        if (CLIPS[name]) {
          a.play(name, { fade: 0.2, restart: true });
          demo.duration = CLIPS[name].loop ? 3.2 : CLIPS[name].duration + 0.3;
        }
        break;
    }
    this.demo = demo;
    return demo.duration;
  }

  stopDemo() {
    if (!this.demo) return;
    if (this.demo.prop) this.model.setProp(this.demo.prop, false);
    this.demo = null;
    this.model.tumble.rotation.z = 0;
    this.model.object.position.y = 0;
    this.yawTarget = 0;
    this.animator.play('idle', { fade: 0.3 });
    if (this.onDemoEnd) this.onDemoEnd();
  }

  tick(dt) {
    const a = this.animator;
    const d = this.demo;
    if (d) {
      d.t += dt;
      if (d.jumpAt !== undefined && d.t >= d.jumpAt && !d.jumped) {
        d.jumped = true;
        d.vy = d.big ? 5.4 : 4.2;
      }
      if (d.vy || d.y > 0) {
        d.vy -= 9.8 * dt;
        d.y = Math.max(0, d.y + d.vy * dt);
        if (d.y === 0 && d.vy < 0) {
          d.vy = 0;
          if (d.flip) { this.model.tumble.rotation.z = 0; d.flip = 0; }
          if (d.jumped || d.name.startsWith('somersault')) a.play('land', { fade: 0.05, restart: true });
        }
        if (d.flip) this.model.tumble.rotation.z = d.flip * Math.min(1, d.t / 0.69) * Math.PI * 2;
      }
      this.model.object.position.y = d.y;
      if (d.spin) this.model.tumble.rotation.z += d.spin * dt;
      if (d.blinks && d.blinks.length && d.t >= d.blinks[0]) {
        d.blinks.shift();
        a.blinkPhase = 0;
      }
      if (d.circle) {
        const ang = d.t * 2.4;
        const x = Math.cos(ang);
        const y = Math.sin(ang);
        if (d.circle === 'lookAtMouse') {
          a.lookTarget.yaw = x * 0.6;
          a.lookTarget.pitch = y * 0.25;
          a.lookTarget.weight = 1;
        }
        a.eyeTarget.x = x * 0.38;
        a.eyeTarget.y = y * 0.28;
      }
      if (d.reachAt !== undefined && d.t >= d.reachAt) {
        d.reachAt = undefined;
        this.yawTarget = 0;
        a.play('reach', { fade: 0.08, restart: true });
        d.vy = 3;
      }
      if (d.z && Math.floor(d.t / 1.2) !== Math.floor((d.t - dt) / 1.2)) this.model.emit('z');
      if (d.t >= d.duration) this.stopDemo();
    }

    // Mirrored rolls / flips spin in place so the tucked pose reads correctly.
    if (!d && (this.mirrorName === 'roll' || this.mirrorName === 'somersaultF' || this.mirrorName === 'somersaultB')) {
      this.model.tumble.rotation.z -= dt * 7;
    } else if (!d && this.model.tumble.rotation.z !== 0) {
      this.model.tumble.rotation.z = 0;
    }
    if (this.autoSpin && !this.drag) this.yawTarget += dt * 0.45;
    this.yaw += (this.yawTarget - this.yaw) * (1 - Math.exp(-dt * 6));
    this.model.facing.rotation.y = this.yaw;

    a.update(dt * (d && d.boostBreath ? 1 : 1));
    if (d && d.boostBreath) {
      const b = Math.sin(d.t * 3.2);
      this.model.bones.spine.scale.y += 0.03 * b;
      this.model.bones.chest.scale.x += 0.02 * b;
    }
    this.model.updateParticles(dt);
    this.stage.render();
  }
}
