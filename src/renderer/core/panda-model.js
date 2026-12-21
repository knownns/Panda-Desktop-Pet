import * as THREE from '../vendor/three.js';

/**
 * Procedurally built, bone-rigged 3D panda.
 *
 * Hierarchy:
 *   object (facing / placement)
 *    └ tumble (rotation pivot at body centre, used for rolls & flips)
 *       └ rig (offset so the feet sit at y = 0)
 *          └ hips ─ spine ─ chest ─ neck ─ head ─ (ears, eyes, face)
 *                     │        └ shoulderL/R ─ armL/R ─ handL/R
 *                     └ legL/R ─ footL/R
 *
 * Every body part is bound to a bone, so the skeleton drives the whole
 * character. Materials are split per region so colours can be customised.
 */

const BODY_CENTER_Y = 1.05;

function hexToColor(hex) {
  return new THREE.Color(hex);
}

/** Fine fur strand height map used as a bump map on every fur material. */
function createFurTexture(size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  ctx.lineCap = 'round';
  for (let i = 0; i < 5200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 3 + rand() * 7;
    const ang = Math.PI / 2 + (rand() - 0.5) * 0.9;
    const v = Math.floor(90 + rand() * 140);
    ctx.strokeStyle = `rgb(${v},${v},${v})`;
    ctx.lineWidth = 0.6 + rand() * 0.9;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 3);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

function createStripeTexture(a, b, stripes = 8) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 16;
  const ctx = canvas.getContext('2d');
  const w = canvas.width / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 ? b : a;
    ctx.fillRect(i * w, 0, w, canvas.height);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

function createGlyphTexture(kind) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (kind === 'heart') {
    ctx.fillStyle = '#FF6F91';
    ctx.beginPath();
    ctx.moveTo(64, 108);
    ctx.bezierCurveTo(10, 70, 14, 22, 44, 22);
    ctx.bezierCurveTo(56, 22, 62, 30, 64, 38);
    ctx.bezierCurveTo(66, 30, 72, 22, 84, 22);
    ctx.bezierCurveTo(114, 22, 118, 70, 64, 108);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.ellipse(44, 44, 10, 6, -0.6, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'z') {
    ctx.font = 'bold 96px "Segoe UI", Arial, sans-serif';
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.strokeText('Z', 64, 66);
    ctx.fillStyle = '#5B7DB1';
    ctx.fillText('Z', 64, 66);
  } else if (kind === 'bang') {
    ctx.font = 'bold 110px "Segoe UI", Arial, sans-serif';
    ctx.lineWidth = 12;
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.strokeText('!', 64, 66);
    ctx.fillStyle = '#F2A93B';
    ctx.fillText('!', 64, 66);
  } else if (kind === 'star') {
    ctx.fillStyle = '#FFD45C';
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 22 : 54;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      ctx.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class PandaModel {
  /**
   * @param {{quality?: 'low'|'medium'|'high'}} opts
   */
  constructor({ quality = 'high', species = 'panda' } = {}) {
    this.quality = quality;
    this.species = species;
    this.segments = quality === 'low' ? 18 : quality === 'medium' ? 26 : 36;
    this.disposables = [];
    this.colors = null;
    this.accessoryMeshes = {};
    this.particles = [];
    this.particleTextures = {};
    this.face = { lid: 0, mouthOpen: 0, smile: 1 };
    this.gaze = { x: 0, y: 0 };

    this.object = new THREE.Group();
    this.object.name = 'Panda';
    this.tumble = new THREE.Group();
    this.tumble.position.y = BODY_CENTER_Y;
    // Facing (yaw) sits inside the tumble pivot so flips always happen in the screen plane.
    this.facing = new THREE.Group();
    this.rig = new THREE.Group();
    this.rig.position.y = -BODY_CENTER_Y;
    this.object.add(this.tumble);
    this.tumble.add(this.facing);
    this.facing.add(this.rig);
    this.fx = new THREE.Group();
    this.object.add(this.fx);

    this.createMaterials();
    this.createSkeleton();
    this.createBody();
    this.createFace();
    this.createAccessories();
    this.captureRestPose();
  }

  // ---------------------------------------------------------------- materials

  createMaterials() {
    const furTex = createFurTexture(this.quality === 'low' ? 128 : 256);
    this.disposables.push(furTex);
    const useSheen = this.quality !== 'low';
    const fur = (name) => {
      const m = useSheen
        ? new THREE.MeshPhysicalMaterial({
          roughness: 0.92,
          metalness: 0,
          sheen: 1,
          sheenRoughness: 0.55,
          bumpMap: furTex,
          bumpScale: 1.6
        })
        : new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, bumpMap: furTex, bumpScale: 1.2 });
      m.name = name;
      this.disposables.push(m);
      return m;
    };
    const solid = (name, params) => {
      const m = new THREE.MeshStandardMaterial(params);
      m.name = name;
      this.disposables.push(m);
      return m;
    };
    this.mat = {
      mainFur: fur('mainFur'),
      secondaryFur: fur('secondaryFur'),
      belly: fur('belly'),
      ear: fur('ear'),
      paw: fur('paw'),
      patch: fur('patch'),
      eye: solid('eye', { roughness: 0.18, metalness: 0.05 }),
      nose: solid('nose', { roughness: 0.3, metalness: 0 }),
      mouth: solid('mouth', { color: 0x2a1a1a, roughness: 0.6 }),
      mouthInside: solid('mouthInside', { color: 0x7a2f3a, roughness: 0.7 }),
      sclera: solid('sclera', { color: 0xffffff, roughness: 0.2, emissive: 0x222222 }),
      pupil: solid('pupil', { color: 0x050505, roughness: 0.15 }),
      highlight: new THREE.MeshBasicMaterial({ color: 0xffffff }),
      claw: solid('claw', { color: 0xd9d2c3, roughness: 0.5 })
    };
    this.disposables.push(this.mat.highlight);
  }

  // ---------------------------------------------------------------- skeleton

  createSkeleton() {
    const b = (name, x, y, z, parent) => {
      const bone = new THREE.Bone();
      bone.name = name;
      bone.position.set(x, y, z);
      if (parent) parent.add(bone);
      return bone;
    };
    const hips = b('hips', 0, 0.52, 0, null);
    const spine = b('spine', 0, 0.22, 0, hips);
    const chest = b('chest', 0, 0.30, 0, spine);
    const neck = b('neck', 0, 0.18, 0, chest);
    const head = b('head', 0, 0.10, 0, neck);
    const shoulderL = b('shoulderL', 0.44, 0.02, 0, chest);
    const shoulderR = b('shoulderR', -0.44, 0.02, 0, chest);
    const handL = b('handL', 0.05, -0.5, 0.05, shoulderL);
    const handR = b('handR', -0.05, -0.5, 0.05, shoulderR);
    const legL = b('legL', 0.25, -0.02, 0, hips);
    const legR = b('legR', -0.25, -0.02, 0, hips);
    const footL = b('footL', 0, -0.39, 0, legL);
    const footR = b('footR', 0, -0.39, 0, legR);
    const koala = this.species === 'koala';
    const earL = b('earL', koala ? 0.56 : 0.43, koala ? 0.74 : 0.86, -0.04, head);
    const earR = b('earR', koala ? -0.56 : -0.43, koala ? 0.74 : 0.86, -0.04, head);
    const tail = b('tail', 0, 0.06, -0.44, spine);

    shoulderL.rotation.z = 0.16;
    shoulderR.rotation.z = -0.16;
    earL.rotation.z = -0.25;
    earR.rotation.z = 0.25;

    this.rig.add(hips);
    this.bones = {
      hips, spine, chest, neck, head, shoulderL, shoulderR, handL, handR,
      legL, legR, footL, footR, earL, earR, tail
    };
    this.skeleton = new THREE.Skeleton(Object.values(this.bones));
  }

  captureRestPose() {
    this.rest = {};
    for (const [name, bone] of Object.entries(this.bones)) {
      this.rest[name] = {
        p: bone.position.clone(),
        r: new THREE.Euler().copy(bone.rotation),
        s: bone.scale.clone()
      };
    }
  }

  // ---------------------------------------------------------------- geometry

  sphere(radius, material, parent, pos, scale, rot, seg = this.segments) {
    const geo = new THREE.SphereGeometry(radius, seg, Math.max(10, Math.round(seg * 0.75)));
    this.disposables.push(geo);
    const mesh = new THREE.Mesh(geo, material);
    if (pos) mesh.position.set(...pos);
    if (scale) mesh.scale.set(...scale);
    if (rot) mesh.rotation.set(...rot);
    parent.add(mesh);
    return mesh;
  }

  capsule(radius, length, material, parent, pos, rot) {
    const geo = new THREE.CapsuleGeometry(radius, length, 8, Math.max(12, this.segments));
    this.disposables.push(geo);
    const mesh = new THREE.Mesh(geo, material);
    if (pos) mesh.position.set(...pos);
    if (rot) mesh.rotation.set(...rot);
    parent.add(mesh);
    return mesh;
  }

  createBody() {
    const { mat, bones } = this;
    // Torso (spine): white body, black shoulder band, belly patch, tail.
    this.sphere(0.54, mat.mainFur, bones.spine, [0, 0.07, -0.02], [1, 0.95, 0.88]);
    this.sphere(0.6, mat.secondaryFur, bones.chest, [0, 0.0, -0.02], [1, 0.5, 0.84]);
    this.sphere(0.4, mat.belly, bones.spine, [0, 0.0, 0.16], [1.05, 1.0, 0.9]);
    this.sphere(0.11, mat.mainFur, bones.tail, [0, 0, 0]);

    // Arms + paws.
    for (const side of ['L', 'R']) {
      const sx = side === 'L' ? 1 : -1;
      const shoulder = bones[`shoulder${side}`];
      this.sphere(0.2, mat.secondaryFur, shoulder, [0, -0.02, 0]);
      this.capsule(0.15, 0.32, mat.secondaryFur, shoulder, [0.025 * sx, -0.25, 0.02], [0, 0, 0.06 * sx]);
      const hand = bones[`hand${side}`];
      this.sphere(0.155, mat.paw, hand, [0, 0, 0], [1, 0.92, 1]);
      for (let i = -1; i <= 1; i++) {
        this.sphere(0.022, mat.claw, hand, [i * 0.05, -0.1, 0.11], [1, 1.4, 1], null, 8);
      }
    }

    // Legs + feet.
    for (const side of ['L', 'R']) {
      const leg = bones[`leg${side}`];
      this.capsule(0.19, 0.2, mat.secondaryFur, leg, [0, -0.17, 0]);
      const foot = bones[`foot${side}`];
      this.sphere(0.18, mat.paw, foot, [0, 0.01, 0.05], [1, 0.66, 1.22]);
      for (let i = -1; i <= 1; i++) {
        this.sphere(0.024, mat.claw, foot, [i * 0.06, -0.03, 0.26], [1, 0.8, 1.3], null, 8);
      }
    }

    // Head.
    const head = bones.head;
    this.headMesh = this.sphere(0.62, mat.mainFur, head, [0, 0.44, 0], [1.05, 0.93, 0.98]);
    this.sphere(0.235, mat.mainFur, head, [0, 0.31, 0.4], [1.05, 0.74, 0.86]);
    for (const side of ['L', 'R']) {
      const ear = bones[`ear${side}`];
      if (this.species === 'koala') {
        // Big fluffy koala ears with a pale inner tuft.
        this.sphere(0.2, mat.ear, ear, [0, 0, 0], [1.6, 1.5, 0.62]);
        this.sphere(0.2, mat.belly, ear, [0, -0.02, 0.07], [1.05, 1.0, 0.35]);
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          this.sphere(0.07, mat.belly, ear, [Math.cos(a) * 0.27, Math.sin(a) * 0.25, 0.02], [1, 1, 0.6], null, 10);
        }
      } else {
        this.sphere(0.2, mat.ear, ear, [0, 0, 0], [1, 1, 0.55]);
      }
    }
  }

  createFace() {
    const { mat, bones } = this;
    const head = bones.head;

    const koala = this.species === 'koala';
    // Eye patches (pandas only).
    if (!koala) {
      for (const sx of [1, -1]) {
        this.sphere(0.16, mat.patch, head, [0.235 * sx, 0.49, 0.5], [1, 1.3, 0.62], [0, 0.38 * sx, 0.48 * sx]);
      }
    }

    // Eyes: sclera + iris + pupil rotate for gaze; highlights stay put.
    this.eyes = [];
    for (const sx of [1, -1]) {
      const socket = new THREE.Group();
      if (koala) {
        socket.position.set(0.24 * sx, 0.55, 0.555);
        socket.scale.setScalar(0.72);
      } else {
        socket.position.set(0.222 * sx, 0.5, 0.585);
      }
      head.add(socket);
      const ball = new THREE.Group();
      socket.add(ball);
      // Big glossy cartoon eye: coloured iris ball, dark pupil, thin white rim.
      this.sphere(0.087, mat.sclera, ball, [0, 0, -0.004]);
      const iris = this.sphere(0.084, mat.eye, ball, [0, 0, 0.004]);
      this.sphere(0.05, mat.pupil, ball, [0, 0, 0.05], [1, 1, 0.55]);
      const hl = new THREE.Group();
      socket.add(hl);
      this.sphere(0.02, mat.highlight, hl, [0.03, 0.032, 0.08], null, null, 10);
      this.sphere(0.01, mat.highlight, hl, [-0.022, -0.026, 0.083], null, null, 8);

      const lidGeo = new THREE.SphereGeometry(0.093, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
      this.disposables.push(lidGeo);
      const lid = new THREE.Mesh(lidGeo, mat.patch);
      socket.add(lid);
      this.eyes.push({ socket, ball, iris, highlight: hl, lid });
    }

    // Nose (a koala has a big spoon-shaped one), philtrum, smile, open mouth.
    if (koala) this.sphere(0.12, mat.nose, head, [0, 0.4, 0.6], [0.95, 1.25, 0.75]);
    else this.sphere(0.085, mat.nose, head, [0, 0.38, 0.615], [1, 0.68, 0.7]);
    const philGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.05, 8);
    this.disposables.push(philGeo);
    const phil = new THREE.Mesh(philGeo, mat.mouth);
    phil.position.set(0, 0.315, 0.63);
    head.add(phil);

    const smileGeo = new THREE.TorusGeometry(0.06, 0.011, 8, 24, Math.PI);
    this.disposables.push(smileGeo);
    this.smile = new THREE.Group();
    this.smile.position.set(0, 0.3, 0.618);
    this.smile.rotation.x = -0.28;
    head.add(this.smile);
    for (const sx of [1, -1]) {
      const m = new THREE.Mesh(smileGeo, mat.mouth);
      m.rotation.z = Math.PI;
      m.position.x = 0.058 * sx;
      m.scale.set(0.95, 0.85, 1);
      this.smile.add(m);
    }
    this.mouthOpen = this.sphere(0.06, mat.mouthInside, head, [0, 0.255, 0.6], [1, 1, 0.45], null, 16);
    this.mouthOpen.visible = false;
    if (koala) {
      phil.visible = false;
      this.smile.position.set(0, 0.215, 0.6);
      this.mouthOpen.position.set(0, 0.19, 0.585);
    }
  }

  // ---------------------------------------------------------------- accessories

  createAccessories() {
    const { bones } = this;
    const m = (params) => {
      const mat = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.05, ...params });
      this.disposables.push(mat);
      return mat;
    };
    const add = (id, parent, build) => {
      const g = new THREE.Group();
      g.name = `acc:${id}`;
      g.visible = false;
      build(g);
      parent.add(g);
      // An accessory can span several bones (e.g. hoodie body + sleeves).
      const prev = this.accessoryMeshes[id];
      this.accessoryMeshes[id] = prev ? [].concat(prev, g) : g;
    };
    const torus = (g, r, tube, mat, pos, rot, arc = Math.PI * 2) => {
      const geo = new THREE.TorusGeometry(r, tube, 12, 40, arc);
      this.disposables.push(geo);
      const mesh = new THREE.Mesh(geo, mat);
      if (pos) mesh.position.set(...pos);
      if (rot) mesh.rotation.set(...rot);
      g.add(mesh);
      return mesh;
    };
    const cyl = (g, rt, rb, h, mat, pos, rot, seg = 24) => {
      const geo = new THREE.CylinderGeometry(rt, rb, h, seg);
      this.disposables.push(geo);
      const mesh = new THREE.Mesh(geo, mat);
      if (pos) mesh.position.set(...pos);
      if (rot) mesh.rotation.set(...rot);
      g.add(mesh);
      return mesh;
    };
    const sph = (g, r, mat, pos, scale) => this.sphere(r, mat, g, pos, scale, null, 16);

    // Collars sit on the neck crease (chest bone space, crease at y≈+0.18).
    const red = m({ color: 0xd64545 });
    add('collarRed', bones.chest, (g) => {
      torus(g, 0.43, 0.045, red, [0, 0.17, 0.02], [Math.PI / 2 - 0.12, 0, 0]);
      sph(g, 0.045, m({ color: 0xe8c15a, metalness: 0.6, roughness: 0.3 }), [0, 0.13, 0.46]);
    });
    add('collarBell', bones.chest, (g) => {
      torus(g, 0.43, 0.045, m({ color: 0x3b6fd1 }), [0, 0.17, 0.02], [Math.PI / 2 - 0.12, 0, 0]);
      sph(g, 0.085, m({ color: 0xf1c34a, metalness: 0.75, roughness: 0.25 }), [0, 0.06, 0.48]);
      sph(g, 0.02, m({ color: 0x5b4210 }), [0, 0.01, 0.55]);
    });
    add('collarBamboo', bones.chest, (g) => {
      const green = m({ color: 0x6fa86a });
      const dark = m({ color: 0x3e6b3a });
      torus(g, 0.43, 0.05, green, [0, 0.17, 0.02], [Math.PI / 2 - 0.12, 0, 0]);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        torus(g, 0.052, 0.012, dark, [Math.sin(a) * 0.43, 0.17 + Math.cos(a) * 0.05, 0.02 + Math.cos(a) * 0.43],
          [0, a, 0]);
      }
    });

    // Hats (head bone space; head top ≈ y 1.0).
    add('hatParty', bones.head, (g) => {
      const tex = createStripeTexture('#FF7FA8', '#FFD45C', 10);
      this.disposables.push(tex);
      const cone = cyl(g, 0.0, 0.2, 0.42, m({ map: tex }), [0, 0.2, 0]);
      cone.rotation.y = 0.4;
      sph(g, 0.06, m({ color: 0xffffff }), [0, 0.43, 0]);
      torus(g, 0.19, 0.025, m({ color: 0x7fc8ff }), [0, 0.0, 0], [Math.PI / 2, 0, 0]);
      g.position.set(0.14, 0.92, 0.02);
      g.rotation.z = -0.32;
    });
    add('hatBeanie', bones.head, (g) => {
      const wool = m({ color: 0xe3a33b, roughness: 0.95 });
      const geo = new THREE.SphereGeometry(0.5, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2);
      this.disposables.push(geo);
      const cap = new THREE.Mesh(geo, wool);
      cap.scale.set(1.1, 0.72, 1.06);
      g.add(cap);
      torus(g, 0.53, 0.07, m({ color: 0xc8841f, roughness: 0.95 }), [0, 0.02, 0], [Math.PI / 2, 0, 0]);
      sph(g, 0.11, m({ color: 0xfff3d9, roughness: 1 }), [0, 0.38, 0]);
      g.position.set(0, 0.74, -0.02);
      g.rotation.x = -0.12;
    });
    add('hatTop', bones.head, (g) => {
      const black = m({ color: 0x1d1d22, roughness: 0.4 });
      cyl(g, 0.26, 0.26, 0.025, black, [0, 0, 0], null, 32);
      cyl(g, 0.16, 0.17, 0.26, black, [0, 0.14, 0], null, 32);
      cyl(g, 0.172, 0.172, 0.05, m({ color: 0xc83b4a }), [0, 0.05, 0], null, 32);
      g.position.set(-0.16, 0.98, 0.04);
      g.rotation.z = 0.22;
    });

    // Glasses (head space, eyes at z≈0.585, y 0.5).
    add('glassesRound', bones.head, (g) => {
      const gold = m({ color: 0x9c7a2c, metalness: 0.8, roughness: 0.3 });
      const glass = m({ color: 0xbfe4ff, transparent: true, opacity: 0.18, roughness: 0.05 });
      for (const sx of [1, -1]) {
        torus(g, 0.11, 0.014, gold, [0.225 * sx, 0.5, 0.69]);
        cyl(g, 0.105, 0.105, 0.006, glass, [0.225 * sx, 0.5, 0.69], [Math.PI / 2, 0, 0]);
        cyl(g, 0.01, 0.01, 0.2, gold, [0.335 * sx, 0.5, 0.6], [Math.PI / 2, 0, 0], 6);
      }
      torus(g, 0.06, 0.012, gold, [0, 0.52, 0.7], [0, 0, 0], Math.PI);
    });
    add('sunglasses', bones.head, (g) => {
      const frame = m({ color: 0x111114, roughness: 0.25 });
      const lens = m({ color: 0x15151c, metalness: 0.6, roughness: 0.08 });
      for (const sx of [1, -1]) {
        const l = cyl(g, 0.12, 0.12, 0.02, lens, [0.225 * sx, 0.49, 0.69], [Math.PI / 2, 0, 0], 28);
        l.scale.set(1.12, 1, 0.92);
        cyl(g, 0.012, 0.012, 0.2, frame, [0.345 * sx, 0.5, 0.6], [Math.PI / 2, 0, 0], 6);
      }
      cyl(g, 0.014, 0.014, 0.14, frame, [0, 0.53, 0.7], [0, 0, Math.PI / 2], 6);
    });

    // Scarves (chest space).
    const scarf = (id, mat) => add(id, bones.chest, (g) => {
      torus(g, 0.45, 0.085, mat, [0, 0.17, 0.02], [Math.PI / 2 - 0.15, 0, 0]);
      const tail = this.capsule(0.07, 0.3, mat, g, [0.2, -0.08, 0.45], [0.25, 0, 0.18]);
      tail.scale.set(1.3, 1, 0.5);
      sph(g, 0.09, mat, [0.17, 0.12, 0.45]);
    });
    scarf('scarfRed', m({ color: 0xc8363f, roughness: 0.9 }));
    const stripe = createStripeTexture('#2F5DA8', '#F4F1E8', 12);
    stripe.repeat.set(1, 1);
    this.disposables.push(stripe);
    scarf('scarfStriped', m({ map: stripe, roughness: 0.9 }));

    // Decorations.
    add('bow', bones.head, (g) => {
      const pink = m({ color: 0xff6fa0 });
      const l = sph(g, 0.1, pink, [0.09, 0, 0], [1, 0.7, 0.45]);
      l.rotation.z = 0.3;
      const r = sph(g, 0.1, pink, [-0.09, 0, 0], [1, 0.7, 0.45]);
      r.rotation.z = -0.3;
      sph(g, 0.045, m({ color: 0xe0457f }), [0, 0, 0.01]);
      g.position.set(0.32, 0.86, 0.16);
      g.rotation.set(-0.2, 0.3, -0.4);
    });
    add('flower', bones.head, (g) => {
      const petal = m({ color: 0xffffff, roughness: 0.6 });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        sph(g, 0.055, petal, [Math.cos(a) * 0.065, Math.sin(a) * 0.065, 0], [1, 1, 0.45]);
      }
      sph(g, 0.04, m({ color: 0xffc83d }), [0, 0, 0.02]);
      g.position.set(-0.34, 0.8, 0.2);
      g.rotation.set(-0.15, -0.45, 0.2);
    });
    // Clothing & unlockable items.
    add('bowtie', bones.chest, (g) => {
      const red = m({ color: 0xc8303f, roughness: 0.5 });
      const l = sph(g, 0.08, red, [0.07, 0, 0], [1, 0.75, 0.4]);
      l.rotation.z = 0.35;
      const r = sph(g, 0.08, red, [-0.07, 0, 0], [1, 0.75, 0.4]);
      r.rotation.z = -0.35;
      sph(g, 0.035, m({ color: 0x9e1f2c }), [0, 0, 0.02]);
      g.position.set(0, 0.12, 0.47);
      g.rotation.x = -0.3;
    });
    const hoodieMat = m({ color: 0x6fa86a, roughness: 0.92 });
    const hoodieDark = m({ color: 0x4f8a4b, roughness: 0.92 });
    add('hoodie', bones.spine, (g) => {
      sph(g, 0.575, hoodieMat, [0, 0.1, -0.02], [1.02, 0.98, 0.92]);
      sph(g, 0.3, hoodieDark, [0, -0.06, 0.36], [1.05, 0.62, 0.55]);
    });
    add('hoodie', bones.chest, (g) => {
      sph(g, 0.615, hoodieMat, [0, 0.01, -0.02], [1, 0.52, 0.86]);
      const hood = sph(g, 0.36, hoodieDark, [0, 0.22, -0.4], [1.1, 0.8, 0.6]);
      hood.rotation.x = 0.4;
    });
    for (const side of ['L', 'R']) {
      add('hoodie', bones[`shoulder${side}`], (g) => {
        sph(g, 0.215, hoodieMat, [0, -0.02, 0]);
        this.capsule(0.163, 0.16, hoodieMat, g, [0, -0.2, 0.02]);
        torus(g, 0.15, 0.03, hoodieDark, [0, -0.34, 0.02], [Math.PI / 2, 0, 0]);
      });
    }
    add('cape', bones.chest, (g) => {
      const geo = new THREE.CylinderGeometry(0.5, 0.72, 0.95, 28, 1, true, Math.PI * 0.6, Math.PI * 0.8);
      this.disposables.push(geo);
      const cape = new THREE.Mesh(geo, m({ color: 0xc62f3c, roughness: 0.6, side: THREE.DoubleSide }));
      cape.position.set(0, -0.38, -0.08);
      g.add(cape);
      sph(g, 0.06, m({ color: 0xf1c34a, metalness: 0.7, roughness: 0.3 }), [0.36, 0.1, 0.3]);
      sph(g, 0.06, m({ color: 0xf1c34a, metalness: 0.7, roughness: 0.3 }), [-0.36, 0.1, 0.3]);
    });
    add('crown', bones.head, (g) => {
      const gold = m({ color: 0xf2c94c, metalness: 0.85, roughness: 0.25 });
      cyl(g, 0.24, 0.26, 0.12, gold, [0, 0, 0], null, 32);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        cyl(g, 0, 0.05, 0.14, gold, [Math.sin(a) * 0.23, 0.12, Math.cos(a) * 0.23], null, 8);
        sph(g, 0.025, m({ color: i % 2 ? 0xd63a4a : 0x3a7bd6, roughness: 0.2 }), [Math.sin(a) * 0.25, 0.03, Math.cos(a) * 0.25]);
      }
      g.position.set(0, 0.98, 0);
    });
    add('headphones', bones.head, (g) => {
      const dark = m({ color: 0x2b2d33, roughness: 0.4 });
      const accent = m({ color: 0x55b3e8, roughness: 0.35 });
      torus(g, 0.64, 0.035, dark, [0, 0.44, -0.02], null, Math.PI);
      for (const sx of [1, -1]) {
        cyl(g, 0.14, 0.14, 0.1, dark, [0.64 * sx, 0.42, -0.02], [0, 0, Math.PI / 2], 24);
        cyl(g, 0.1, 0.1, 0.11, accent, [0.66 * sx, 0.42, -0.02], [0, 0, Math.PI / 2], 24);
      }
    });

    // Internal prop (not a user accessory): a bamboo snack held across the mouth while eating.
    {
      const g = new THREE.Group();
      g.name = 'prop:snack';
      g.visible = false;
      const green = m({ color: 0x86bd72, roughness: 0.6 });
      const node = m({ color: 0x4f8a43 });
      const stick = cyl(g, 0.045, 0.045, 0.5, green, [0, 0, 0], [0, 0, Math.PI / 2], 12);
      stick.position.set(-0.12, 0.02, 0.12);
      torus(g, 0.047, 0.012, node, [-0.02, 0.02, 0.12], [0, Math.PI / 2, 0]);
      torus(g, 0.047, 0.012, node, [-0.24, 0.02, 0.12], [0, Math.PI / 2, 0]);
      const leaf = sph(g, 0.07, m({ color: 0x5fae4f, side: THREE.DoubleSide }), [-0.4, 0.08, 0.12], [1.3, 0.35, 0.08]);
      leaf.rotation.z = 0.5;
      bones.handR.add(g);
      this.props = { snack: g };
    }

    add('bamboo', bones.handR, (g) => {
      const green = m({ color: 0x79b26a, roughness: 0.6 });
      const node = m({ color: 0x4f8a43 });
      cyl(g, 0.04, 0.04, 0.62, green, [0, 0.12, 0.08], null, 12);
      for (const y of [-0.08, 0.12, 0.32]) torus(g, 0.042, 0.012, node, [0, y, 0.08], [Math.PI / 2, 0, 0]);
      const leaf = sph(g, 0.08, m({ color: 0x5fae4f, side: THREE.DoubleSide }), [0.07, 0.4, 0.08], [0.4, 1.2, 0.08]);
      leaf.rotation.z = -0.7;
      g.rotation.z = 0.25;
    });
  }

  // ---------------------------------------------------------------- public API

  /** Apply appearance colours to the actual 3D materials. */
  setColors(colors) {
    this.colors = { ...colors };
    const tint = hexToColor(colors.tint || '#FFFFFF');
    const strength = Math.max(0, Math.min(1, colors.tintStrength || 0));
    const apply = (mat, hex) => {
      const c = hexToColor(hex);
      if (strength > 0) c.lerp(c.clone().multiply(tint), strength);
      mat.color.copy(c);
      if (mat.sheenColor) mat.sheenColor.copy(c).lerp(new THREE.Color(1, 1, 1), 0.25);
    };
    apply(this.mat.mainFur, colors.mainFur);
    apply(this.mat.secondaryFur, colors.secondaryFur);
    apply(this.mat.patch, colors.secondaryFur);
    apply(this.mat.belly, colors.belly);
    apply(this.mat.ear, colors.ear);
    apply(this.mat.paw, colors.paw);
    apply(this.mat.eye, colors.eye);
    apply(this.mat.nose, colors.nose);
  }

  setAccessories(map) {
    for (const [id, entry] of Object.entries(this.accessoryMeshes)) {
      for (const g of [].concat(entry)) g.visible = !!(map && map[id]);
    }
  }

  setProp(name, visible) {
    if (this.props && this.props[name]) this.props[name].visible = !!visible;
  }

  /** Head-top position in world space (for speech bubbles). */
  headTop(target) {
    this.bones.head.updateWorldMatrix(true, false);
    return this.bones.head.localToWorld(target.set(0, 1.08, 0));
  }

  /** face: { lid 0..1, mouthOpen 0..1, smile 0..1.5 } */
  setFace(face) {
    Object.assign(this.face, face);
    const lid = Math.max(0, Math.min(1, this.face.lid));
    for (const e of this.eyes) {
      e.lid.rotation.x = -Math.PI / 2 + lid * Math.PI;
      e.lid.visible = lid > 0.02;
      const h = Math.max(0, 1 - lid * 1.6);
      e.highlight.scale.setScalar(Math.max(0.001, h));
    }
    const open = Math.max(0, Math.min(1, this.face.mouthOpen));
    this.mouthOpen.visible = open > 0.03;
    this.mouthOpen.scale.set(0.7 + open * 0.5, 0.25 + open * 1.0, 0.45);
    this.smile.visible = open < 0.5;
    const s = Math.max(0.2, this.face.smile);
    this.smile.scale.set(1, s, 1);
  }

  /** gaze in radians: x = yaw, y = pitch. */
  setGaze(x, y) {
    this.gaze.x = x;
    this.gaze.y = y;
    for (const e of this.eyes) {
      e.ball.rotation.y = x;
      e.ball.rotation.x = -y;
    }
  }

  /** Spawn a floating glyph (heart, z, bang, star) above the head. */
  emit(kind, { count = 1, spread = 0.6 } = {}) {
    if (!this.particleTextures[kind]) {
      this.particleTextures[kind] = createGlyphTexture(kind);
      this.disposables.push(this.particleTextures[kind]);
    }
    for (let i = 0; i < count; i++) {
      const mat = new THREE.SpriteMaterial({ map: this.particleTextures[kind], transparent: true, depthWrite: false });
      const sprite = new THREE.Sprite(mat);
      const size = kind === 'z' ? 0.32 : kind === 'bang' ? 0.42 : 0.26;
      sprite.scale.set(size, size, 1);
      sprite.position.set((Math.random() - 0.5) * spread + (kind === 'z' ? 0.45 : 0), 2.15 + Math.random() * 0.2, 0.3);
      this.fx.add(sprite);
      this.particles.push({
        sprite,
        life: 0,
        max: kind === 'z' ? 2.4 : 1.4,
        vx: kind === 'z' ? 0.18 : (Math.random() - 0.5) * 0.6,
        vy: kind === 'bang' ? 0.15 : 0.55 + Math.random() * 0.3,
        wobble: Math.random() * Math.PI * 2,
        size
      });
    }
  }

  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      const k = p.life / p.max;
      p.sprite.position.x += (p.vx + Math.sin(p.life * 4 + p.wobble) * 0.15) * dt;
      p.sprite.position.y += p.vy * dt;
      const grow = Math.min(1, p.life * 6);
      p.sprite.scale.setScalar(p.size * grow * (1 + k * 0.3));
      p.sprite.material.opacity = 1 - k * k;
      if (p.life >= p.max) {
        this.fx.remove(p.sprite);
        p.sprite.material.dispose();
        this.particles.splice(i, 1);
      }
    }
  }

  hasParticles() {
    return this.particles.length > 0;
  }

  /** Meshes used for mouse hit-testing. */
  getHitMeshes() {
    const out = [];
    this.rig.traverse((o) => { if (o.isMesh && o.visible) out.push(o); });
    return out;
  }

  dispose() {
    for (const p of this.particles) p.sprite.material.dispose();
    this.particles = [];
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
  }
}

export { BODY_CENTER_Y };
