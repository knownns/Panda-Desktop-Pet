import test from 'node:test';
import assert from 'node:assert/strict';
import { PhysicsBody } from '../../src/renderer/core/physics.js';

const display = (id, x, y, w, h, taskbar = 48) => ({ id, bounds: { x, y, width: w, height: h }, workArea: { x, y, width: w, height: h - taskbar } });
const run = (b, secs, dt = 1 / 120) => { const ev = []; for (let t = 0; t < secs; t += dt) ev.push(...b.step(dt)); return ev; };

test('falls under gravity, bounces, then settles on the work-area floor', () => {
  const b = new PhysicsBody();
  b.setDisplays([display(1, 0, 0, 1920, 1080)]);
  b.place(500, -100);
  const ev = run(b, 3);
  assert.equal(b.y, 1032);
  assert.ok(b.onGround);
  assert.ok(ev.some((e) => e.type === 'impact'), 'bounced');
  assert.ok(ev.some((e) => e.type === 'land'), 'landed');
});

test('screen-edge collision keeps the body on screen and reflects velocity', () => {
  const b = new PhysicsBody({ halfWidth: 40 });
  b.setDisplays([display(1, 0, 0, 1920, 1080)]);
  b.place(100, 1032);
  b.onGround = true;
  b.targetVx = -400;
  const ev = run(b, 1);
  assert.ok(b.x >= 40);
  assert.ok(ev.some((e) => e.type === 'wall' && e.side === 'left'));
});

test('acceleration toward target speed and friction to rest', () => {
  const b = new PhysicsBody();
  b.setDisplays([display(1, 0, 0, 1920, 1080)]);
  b.place(900, 1032);
  run(b, 0.2);
  b.targetVx = 100;
  run(b, 0.05);
  assert.ok(b.vx > 0 && b.vx < 100, 'accelerating');
  run(b, 1);
  assert.ok(Math.abs(b.vx - 100) < 1, 'reached target');
  b.targetVx = null;
  run(b, 1);
  assert.equal(b.vx, 0);
});

test('roams across side-by-side monitors only when enabled', () => {
  const ds = [display(1, 0, 0, 1920, 1080), display(2, 1920, 0, 2560, 1440)];
  const b = new PhysicsBody();
  b.setDisplays(ds);
  b.place(1800, 1032);
  run(b, 0.1);
  b.targetVx = 300;
  run(b, 2);
  assert.ok(b.x > 1920, 'crossed to the second display');
  assert.equal(b.y, 1392, 'fell to the taller monitor floor');

  const c = new PhysicsBody();
  c.roam = false;
  c.setDisplays(ds);
  c.place(1800, 1032);
  run(c, 0.1);
  c.targetVx = 300;
  run(c, 2);
  assert.ok(c.x <= 1920 - c.cfg.halfWidth + 0.01, 'stopped at the edge');
});

test('rolling converts travel distance to rotation', () => {
  const b = new PhysicsBody({ rollRadius: 34 });
  b.setDisplays([display(1, 0, 0, 1920, 1080)]);
  b.place(500, 1032);
  run(b, 0.1);
  b.rolling = true;
  const x0 = b.x;
  const a0 = b.angle;
  b.vx = 200;
  b.targetVx = 200;
  run(b, 0.5);
  assert.ok(Math.abs((a0 - b.angle) - (b.x - x0) / 34) < 0.05);
});
