import * as THREE from '../vendor/three.js';

const FRAMINGS = {
  // Desktop overlay: feet near the bottom of the window, headroom for jumps & particles.
  pet: { fov: 30, position: [0, 1.85, 6.9], target: [0, 1.55, 0] },
  // Control Center preview: panda centred.
  preview: { fov: 30, position: [0, 1.7, 7.4], target: [0, 1.25, 0] }
};

export function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

export class Stage {
  constructor(canvas, { quality = 'high', framing = 'pet' } = {}) {
    this.canvas = canvas;
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: quality !== 'low',
      premultipliedAlpha: true,
      powerPreference: quality === 'high' ? 'high-performance' : 'low-power',
      preserveDrawingBuffer: false
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    this.framing = framing;
    const f = FRAMINGS[framing] || FRAMINGS.pet;
    this.camera = new THREE.PerspectiveCamera(f.fov, 1, 0.1, 100);
    this.camera.position.set(...f.position);
    this.target = new THREE.Vector3(...f.target);
    this.camera.lookAt(this.target);

    const hemi = new THREE.HemisphereLight(0xffffff, 0x9a948c, 1.5);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xfff4e6, 2.4);
    key.position.set(3, 6, 7);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xdfe9ff, 1.4);
    rim.position.set(-5, 4, -4);
    this.scene.add(rim);
    const fill = new THREE.DirectionalLight(0xffffff, 0.6);
    fill.position.set(-4, 1, 5);
    this.scene.add(fill);

    this.raycaster = new THREE.Raycaster();
    this.ndc = new THREE.Vector2();
    this.width = 1;
    this.height = 1;
  }

  pixelRatio() {
    const dpr = window.devicePixelRatio || 1;
    const q = this.quality === 'low' ? 0.75 : this.quality === 'medium' ? 1 : 1.5;
    return Math.min(2.5, dpr * q);
  }

  resize(width, height) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.renderer.setPixelRatio(this.pixelRatio());
    this.renderer.setSize(this.width, this.height, false);
    if (this.framing === 'pet' && this.height > this.width) {
      // Keep the square framing and extend the view upward (headroom for speech bubbles).
      this.camera.aspect = 1;
      this.camera.setViewOffset(this.width, this.width, 0, -(this.height - this.width), this.width, this.height);
    } else {
      this.camera.clearViewOffset();
      this.camera.aspect = this.width / this.height;
      // Tall, narrow previews: zoom out so the panda always fits horizontally.
      this.camera.zoom = this.framing === 'preview' ? Math.min(1, this.camera.aspect / 0.8) : 1;
    }
    this.camera.updateProjectionMatrix();
  }

  /** Project a world point to CSS pixels inside the canvas. */
  project(v) {
    const p = v.clone().project(this.camera);
    return { x: (p.x * 0.5 + 0.5) * this.width, y: (-p.y * 0.5 + 0.5) * this.height };
  }

  /** World units per CSS pixel at the z = 0 plane. */
  unitsPerPixel() {
    const dist = this.camera.position.distanceTo(new THREE.Vector3(this.target.x, this.target.y, 0));
    const viewH = 2 * dist * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    return viewH / this.height;
  }

  hit(px, py, meshes) {
    this.ndc.set((px / this.width) * 2 - 1, -(py / this.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    return this.raycaster.intersectObjects(meshes, false).length > 0;
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.renderer.dispose();
  }
}

/**
 * requestAnimationFrame loop with an FPS cap. `tick(dt)` returns nothing;
 * `getFps()` is read every frame so limits apply immediately.
 */
export function createLoop(tick, getFps) {
  let running = false;
  let last = 0;
  let acc = 0;
  let raf = 0;
  let frames = 0;
  let fpsWindow = 0;
  const stats = { fps: 0 };

  const frame = (now) => {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const limit = Math.max(1, getFps());
    const minDt = 1000 / limit;
    if (!last) last = now;
    const elapsed = now - last;
    acc += elapsed;
    last = now;
    if (acc + 0.5 < minDt) return;
    const dt = Math.min(0.1, acc / 1000);
    acc = limit >= 200 ? 0 : acc % minDt;
    frames++;
    fpsWindow += dt;
    if (fpsWindow >= 1) {
      stats.fps = Math.round(frames / fpsWindow);
      frames = 0;
      fpsWindow = 0;
    }
    tick(dt);
  };

  return {
    stats,
    start() {
      if (running) return;
      running = true;
      last = 0;
      acc = 0;
      raf = requestAnimationFrame(frame);
    },
    stop() {
      running = false;
      cancelAnimationFrame(raf);
    },
    get running() { return running; }
  };
}
