/**
 * 2D desktop physics in screen DIP coordinates (y grows downward).
 * The body is tracked by its feet point: (x = horizontal centre, y = ground contact).
 * Pure module with no DOM or THREE dependency so it can be unit tested in Node.
 */

export const DEFAULT_PHYSICS = {
  gravity: 2600,        // px/s²
  groundAccel: 1100,    // px/s² toward target speed on ground
  airAccel: 260,        // px/s² air control
  friction: 1600,       // px/s² deceleration when no target speed
  restitution: 0.3,     // vertical bounce factor
  bounceMin: 260,       // min impact speed to bounce
  wallRestitution: 0.45,
  maxFall: 3200,
  halfWidth: 40,
  rollRadius: 34        // px, used to convert distance to roll angle
};

export class PhysicsBody {
  constructor(config = {}) {
    this.cfg = { ...DEFAULT_PHYSICS, ...config };
    this.x = 0;
    this.y = 0;
    this.vx = 0;
    this.vy = 0;
    this.targetVx = null;  // null = apply friction
    this.onGround = false;
    this.angle = 0;        // tumble rotation (radians, screen plane)
    this.spin = 0;         // angular velocity (rad/s) for flips
    this.rolling = false;  // when true, angle follows horizontal travel
    this.frozen = false;   // dragging / paused
    this.displays = [];
    this.roam = true;
    this.platforms = [];   // window top edges: { id, win, x1, x2, y, wx }
    this.platform = null;  // platform currently stood on
    this.margins = { left: 0, right: 0 }; // user safe zones at the screen edges
  }

  /** Replace platforms; a body standing on a moved window travels with it. */
  setPlatforms(list) {
    const prev = this.platform;
    this.platforms = Array.isArray(list) ? list : [];
    if (!prev) return;
    const same = this.platforms.filter((p) => p.win === prev.win);
    if (!same.length) {
      this.platform = null; // window closed, minimised or covered
      this.onGround = false;
      return;
    }
    const dx = same[0].wx - prev.wx;
    const x = this.x + dx;
    const p = same.find((q) => x >= q.x1 - 2 && x <= q.x2 + 2);
    if (!p) {
      this.platform = null;
      this.onGround = false;
      return;
    }
    this.x = x;
    if (this.onGround) this.y = p.y;
    this.platform = p;
  }

  setDisplays(displays) {
    this.displays = displays || [];
  }

  /** Display that contains the given point (or nearest). */
  displayAt(x, y) {
    let best = null;
    let bestD = Infinity;
    for (const d of this.displays) {
      const b = d.bounds;
      const dx = x < b.x ? b.x - x : x > b.x + b.width ? x - (b.x + b.width) : 0;
      const dy = y < b.y ? b.y - y : y > b.y + b.height ? y - (b.y + b.height) : 0;
      const dist = dx * dx + dy * dy;
      if (dist < bestD) {
        bestD = dist;
        best = d;
      }
    }
    return best;
  }

  /**
   * Floor and walls for the current position.
   * Floors: the work-area bottom of the display under x (first one at/below feet).
   * Walls: edges of the contiguous run of displays the body may roam across.
   */
  surroundings(x = this.x, y = this.y) {
    const hw = this.cfg.halfWidth;
    const probeY = y - 8;
    const candidates = this.displays.filter((d) => {
      const wa = d.workArea;
      return probeY <= wa.y + wa.height && probeY >= wa.y - 6000;
    });
    const home = this.displayAt(x, probeY);
    if (!home) return { ground: y, left: x - 1e6, right: x + 1e6, display: null };

    let floorDisplay = null;
    for (const d of candidates) {
      const wa = d.workArea;
      if (x >= wa.x && x < wa.x + wa.width) {
        const g = wa.y + wa.height;
        if (g >= y - 1 && (!floorDisplay || g < floorDisplay.workArea.y + floorDisplay.workArea.height)) {
          floorDisplay = d;
        }
      }
    }
    const base = floorDisplay || home;
    let left = base.workArea.x;
    let right = base.workArea.x + base.workArea.width;
    if (this.roam) {
      let grew = true;
      while (grew) {
        grew = false;
        for (const d of candidates) {
          const wa = d.workArea;
          const dl = wa.x;
          const dr = wa.x + wa.width;
          const groundD = wa.y + wa.height;
          // Only connect to neighbours whose floor is not above the feet.
          if (groundD < y - 1) continue;
          if (dr >= left - 2 && dl < left) { left = dl; grew = true; }
          if (dl <= right + 2 && dr > right) { right = dr; grew = true; }
        }
      }
    }
    return {
      ground: base.workArea.y + base.workArea.height,
      left: left + hw + (this.margins.left || 0),
      right: right - hw - (this.margins.right || 0),
      display: base
    };
  }

  /** Advance the simulation in small sub-steps (stable jumps even at low frame rates). */
  step(dt) {
    const events = [];
    let left = dt;
    while (left > 1e-6) {
      const h = Math.min(left, 1 / 120);
      events.push(...this.substep(h));
      left -= h;
    }
    return events;
  }

  substep(dt) {
    const events = [];
    if (this.frozen) return events;
    const c = this.cfg;
    const env = this.surroundings();

    // Horizontal control.
    const accel = this.onGround ? c.groundAccel : c.airAccel;
    if (this.targetVx !== null) {
      const diff = this.targetVx - this.vx;
      const stepV = Math.sign(diff) * Math.min(Math.abs(diff), accel * dt);
      this.vx += stepV;
    } else if (this.onGround) {
      const dec = Math.min(Math.abs(this.vx), c.friction * dt);
      this.vx -= Math.sign(this.vx) * dec;
    }

    // Gravity.
    this.vy = Math.min(c.maxFall, this.vy + c.gravity * dt);

    const prevY = this.y;
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    // Walls.
    if (this.x < env.left) {
      this.x = env.left;
      if (this.vx < 0) {
        events.push({ type: 'wall', side: 'left', impact: -this.vx });
        this.vx = -this.vx * c.wallRestitution;
      }
    } else if (this.x > env.right) {
      this.x = env.right;
      if (this.vx > 0) {
        events.push({ type: 'wall', side: 'right', impact: this.vx });
        this.vx = -this.vx * c.wallRestitution;
      }
    }

    // Ground: the work-area floor or a window top edge crossed from above.
    let ground = this.surroundings().ground;
    let support = null;
    if (this.vy >= 0) {
      for (const p of this.platforms) {
        if (this.x < p.x1 || this.x > p.x2 || p.y >= ground) continue;
        if (prevY <= p.y + 1 && this.y >= p.y - 0.01) {
          ground = p.y;
          support = p;
        }
      }
    }
    const wasGround = this.onGround;
    if (this.y >= ground) {
      this.y = ground;
      if (support && (!this.platform || this.platform.id !== support.id)) events.push({ type: 'platform', platform: support });
      this.platform = support;
      if (this.vy > c.bounceMin) {
        const impact = this.vy;
        this.vy = -this.vy * c.restitution;
        this.onGround = false;
        events.push({ type: wasGround ? 'bounce' : 'impact', impact });
      } else {
        if (!wasGround) events.push({ type: 'land', impact: this.vy });
        this.vy = 0;
        this.onGround = true;
      }
    } else if (this.y < ground - 0.5) {
      if (wasGround) events.push({ type: 'leftGround' });
      this.onGround = false;
      this.platform = null;
    }

    // Tumble.
    if (this.rolling) this.angle -= (this.vx * dt) / c.rollRadius;
    this.angle += this.spin * dt;

    const disp = env.display;
    if (disp && disp.id !== this.lastDisplayId) {
      if (this.lastDisplayId !== undefined) events.push({ type: 'display', id: disp.id });
      this.lastDisplayId = disp.id;
    }
    return events;
  }

  /** Platforms the body could hop to from here (window tops or back to the floor). */
  hopTargets({ maxUp = 900, maxDx = 650 } = {}) {
    const floor = this.surroundings().ground;
    const out = [];
    for (const p of this.platforms) {
      if (this.platform && p.id === this.platform.id) continue;
      const dy = this.y - p.y;
      if (dy < 40 || dy > maxUp) continue;
      const nearest = Math.max(p.x1, Math.min(p.x2, this.x));
      if (Math.abs(nearest - this.x) > maxDx) continue;
      out.push(p);
    }
    if (this.platform && floor - this.y > 40) out.push({ id: 'floor', floor: true, x1: this.x - 300, x2: this.x + 300, y: floor });
    return out;
  }

  jump(vy, vx) {
    this.platform = null;
    this.vy = -Math.abs(vy);
    if (typeof vx === 'number') this.vx = vx;
    this.onGround = false;
  }

  place(x, y) {
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.onGround = false;
  }

  /** Clamp a free position (e.g. after dragging) into the reachable area. */
  clampToScreens() {
    const env = this.surroundings();
    this.x = Math.max(env.left, Math.min(env.right, this.x));
    if (this.y > env.ground) this.y = env.ground;
  }
}
