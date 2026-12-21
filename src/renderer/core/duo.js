/**
 * Duo activities between the panda (leader) and the koala companion (follower).
 * Both characters run in separate windows; they share positions (≈10 Hz) and
 * a small message protocol relayed by the main process. Timings use Date.now(),
 * which is shared by both windows on the same machine.
 *
 * Activities: race, tag, fight (playful pillow fight), hug.
 */

export const DUO_ACTIVITIES = ['race', 'tag', 'fight', 'hug'];
const ACTIVITY_ANIM = { race: 'duoRace', tag: 'duoTag', fight: 'duoFight', hug: 'duoHug' };
const FACING = 0.95;
const rand = (a, b) => a + Math.random() * (b - a);

export class DuoController {
  /**
   * @param {object} o
   * @param {'panda'|'koala'} o.me
   * @param {import('./behaviour.js').Brain} o.brain
   * @param {(msg:object) => void} o.send
   */
  constructor({ me, brain, send }) {
    this.me = me;
    this.other = me === 'panda' ? 'koala' : 'panda';
    this.brain = brain;
    this.send = send;
    this.peer = null;       // { x, y, onGround, state, scale, at }
    this.session = null;    // active activity
    this.nextInviteAt = Date.now() + 25000;
    this.greeted = false;
  }

  get leader() {
    return this.me === 'panda';
  }

  get s() {
    return this.brain.s;
  }

  setPeer(info) {
    this.peer = info ? { ...info, at: Date.now() } : null;
    if (!info && this.session) this.abort(false);
  }

  peerFresh() {
    return this.peer && Date.now() - this.peer.at < 1500;
  }

  enabledActivities() {
    const c = this.s.companion;
    return DUO_ACTIVITIES.filter((a) => c[a] && this.brain.enabled(ACTIVITY_ANIM[a]));
  }

  /** Both characters free, on the same floor, close enough. */
  canStart() {
    const b = this.brain;
    if (!this.s.companion.enabled || !this.peerFresh() || this.session || this.brain.focusQuiet) return false;
    if (!b.body.onGround || !['idle', 'walk', 'sit', 'lookAround'].includes(b.state)) return false;
    const p = this.peer;
    if (!p.onGround || !['idle', 'walk', 'sit', 'lookAround'].includes(p.state)) return false;
    if (Math.abs(p.y - b.body.y) > 4 || b.body.platform || p.platform) return false;
    return Math.abs(p.x - b.body.x) < 1600;
  }

  /** Leader: maybe start something on its own (called every frame, cheap). */
  tick() {
    if (!this.leader || this.session) return;
    const now = Date.now();
    if (now < this.nextInviteAt) return;
    const freq = this.s.companion.duoFrequency;
    const autoOk = this.s.behaviour.autonomous && this.s.mode !== 'interactive' && freq > 0;
    this.nextInviteAt = now + (6 * 60000 - (freq / 100) * 5.25 * 60000) * rand(0.7, 1.3);
    if (!autoOk || !this.canStart()) return;
    const list = this.enabledActivities();
    if (list.length) this.start(list[Math.floor(Math.random() * list.length)]);
  }

  // ------------------------------------------------------------------ planning (leader)

  /** Leader builds the plan and both sides run it. */
  start(activity) {
    if (!this.leader) {
      this.send({ type: 'request', activity });
      return false;
    }
    if (!this.peerFresh() || this.session) return false;
    const me = this.brain.body;
    const env = me.surroundings();
    const scale = this.brain.scale;
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const plan = { id, activity };
    const mid = (me.x + this.peer.x) / 2;
    if (activity === 'race') {
      const span = Math.min(1100 * scale, (env.right - env.left) * 0.75);
      const dir = mid < (env.left + env.right) / 2 ? 1 : -1;
      const startX = dir > 0 ? Math.max(env.left + 60, mid - span / 2) : Math.min(env.right - 60, mid + span / 2);
      plan.dir = dir;
      plan.start = { panda: startX, koala: startX - 70 * scale * dir };
      plan.finish = { panda: startX + span * dir, koala: startX + span * dir - 70 * scale * dir };
      plan.winner = Math.random() < 0.5 ? 'panda' : 'koala';
    } else if (activity === 'tag') {
      plan.chaser = Math.random() < 0.5 ? 'panda' : 'koala';
      plan.duration = 16000;
    } else {
      const gap = (activity === 'hug' ? 46 : 62) * scale;
      const center = Math.max(env.left + gap + 20, Math.min(env.right - gap - 20, mid));
      const pandaLeft = me.x <= this.peer.x;
      plan.meet = { panda: center + (pandaLeft ? -gap : gap), koala: center + (pandaLeft ? gap : -gap) };
      if (activity === 'fight') {
        const rounds = 4 + Math.floor(Math.random() * 3);
        plan.rounds = Array.from({ length: rounds }, (_, i) => ({ at: 600 + i * 900, attacker: Math.random() < 0.5 ? 'panda' : 'koala' }));
        plan.loser = Math.random() < 0.5 ? 'panda' : 'koala';
      }
    }
    this.send({ type: 'start', plan });
    this.begin(plan);
    return true;
  }

  // ------------------------------------------------------------------ protocol

  onMessage(msg) {
    if (!msg) return;
    switch (msg.type) {
      case 'start':
        if (!this.session && this.brain.body.onGround && !['dragged', 'carry', 'chase', 'eat', 'intro'].includes(this.brain.state)) this.begin(msg.plan);
        else this.send({ type: 'abort', id: msg.plan.id });
        break;
      case 'request':
        if (this.leader && this.canStart()) this.start(msg.activity);
        break;
      case 'ready':
        if (this.session && this.session.plan.id === msg.id) {
          this.session.peerReady = true;
          this.maybeGo();
        }
        break;
      case 'go':
        if (this.session && this.session.plan.id === msg.id) this.session.goAt = msg.at;
        break;
      case 'tag':
        if (this.session && this.session.plan.id === msg.id) this.swapTag(false);
        break;
      case 'abort':
        if (this.session && this.session.plan.id === msg.id) this.abort(false);
        break;
      case 'greet':
        this.greet(false);
        break;
      default:
        break;
    }
  }

  begin(plan) {
    this.session = { plan, phase: 'gather', ready: false, peerReady: false, goAt: 0, t: 0, done: false, events: new Set() };
    if (plan.activity === 'tag') this.session.chaser = plan.chaser;
    this.brain.setState('scripted', { controller: this });
    const say = { race: 'raceStart', tag: 'tagStart', fight: 'fightStart', hug: 'hug' }[plan.activity];
    if (this.leader) this.brain.say(say, { force: true });
  }

  maybeGo() {
    const s = this.session;
    if (!this.leader || !s || !s.ready || !s.peerReady || s.goAt) return;
    s.goAt = Date.now() + (s.plan.activity === 'race' ? 3300 : 500);
    this.send({ type: 'go', id: s.plan.id, at: s.goAt });
  }

  abort(notify = true) {
    const s = this.session;
    if (!s) return;
    this.session = null;
    if (notify) this.send({ type: 'abort', id: s.plan.id });
    if (this.brain.state === 'scripted') this.brain.setState('idle');
  }

  /** Activity completed normally. */
  finish() {
    this.session = null;
    this.nextInviteAt = Math.max(this.nextInviteAt, Date.now() + 60000);
  }

  /** Called by the brain when it leaves the scripted state for another reason (drag, click…). */
  exit() {
    const s = this.session;
    this.session = null;
    if (s) this.send({ type: 'abort', id: s.plan.id });
  }

  // ------------------------------------------------------------------ per-frame (brain 'scripted' state)

  /** Returns true when the activity is finished. */
  update(dt) {
    const s = this.session;
    if (!s) return true;
    s.t += dt;
    const b = this.brain;
    const body = b.body;
    if (!this.peerFresh() || s.t > 45) {
      this.abort(true);
      return true;
    }
    const plan = s.plan;
    const now = Date.now();
    const scale = b.scale;

    if (s.phase === 'gather') {
      if (plan.activity === 'tag') {
        s.ready = true;
      } else {
        const target = plan.activity === 'race' ? plan.start[this.me] : plan.meet[this.me];
        if (this.walkTo(target, b.runSpeedPx() * 0.8)) {
          if (!s.ready) {
            s.ready = true;
            this.send({ type: 'ready', id: plan.id });
            this.maybeGo();
          }
          this.faceForActivity();
          b.anim.play(plan.activity === 'race' ? 'ready' : 'idle', { fade: 0.25 });
        }
      }
      if (plan.activity === 'tag' && !s.sentReady) {
        s.sentReady = true;
        this.send({ type: 'ready', id: plan.id });
        this.maybeGo();
      }
      if (s.goAt && now >= s.goAt - (plan.activity === 'race' ? 3000 : 0)) s.phase = 'play';
      if (s.t > 14 && !s.goAt) {
        this.abort(true);
        return true;
      }
      return false;
    }

    switch (plan.activity) {
      case 'race': return this.updateRace(s, now, scale);
      case 'tag': return this.updateTag(s, now, scale);
      case 'fight': return this.updateFight(s, now, scale);
      case 'hug': return this.updateHug(s, now);
      default: return true;
    }
  }

  once(s, key, fn) {
    if (s.events.has(key)) return;
    s.events.add(key);
    fn();
  }

  walkTo(x, speed) {
    const b = this.brain;
    const dx = x - b.body.x;
    if (Math.abs(dx) < 6 * b.scale) {
      b.body.targetVx = 0;
      return true;
    }
    const dir = Math.sign(dx);
    b.body.targetVx = dir * Math.min(speed, Math.abs(dx) * 4 + 30);
    b.facingTarget = FACING * dir;
    const want = Math.abs(b.body.targetVx) > b.walkSpeedPx() * 1.4 ? 'run' : 'walk';
    if (b.anim.name !== want) b.anim.play(want, { fade: 0.15 });
    return false;
  }

  faceForActivity() {
    const b = this.brain;
    const plan = this.session.plan;
    if (plan.activity === 'race') b.facingTarget = FACING * plan.dir;
    else if (this.peer) b.facingTarget = FACING * (Math.sign(this.peer.x - b.body.x) || 1);
  }

  updateRace(s, now, scale) {
    const b = this.brain;
    const plan = s.plan;
    const go = s.goAt;
    if (now < go) {
      // Countdown 3-2-1 shown by the leader.
      const left = Math.ceil((go - now) / 1000);
      if (this.leader) this.once(s, `cd${left}`, () => b.sayText(String(left)));
      b.body.targetVx = 0;
      return false;
    }
    if (this.leader) this.once(s, 'go', () => b.say('go', { force: true }));
    const winner = plan.winner === this.me;
    const speed = b.runSpeedPx() * (winner ? 1.3 : 1.08) / Math.max(0.6, b.moodPace());
    const finish = plan.finish[this.me];
    const remaining = (finish - b.body.x) * plan.dir;
    if (!s.arrivedAt && remaining > 4) {
      b.body.targetVx = plan.dir * speed;
      b.facingTarget = FACING * plan.dir;
      if (b.anim.name !== 'run') b.anim.play('run', { fade: 0.15 });
      b.anim.setSpeed(Math.max(0.8, Math.min(2.2, Math.abs(b.body.vx) / (200 * scale))));
      return false;
    }
    if (!s.arrivedAt) {
      s.arrivedAt = now;
      b.body.targetVx = 0;
      if (winner) {
        b.anim.play('celebrate', { fade: 0.15, restart: true });
        b.model.emit('star', { count: 5, spread: 1.4 });
        b.say('raceWin', { force: true });
      } else {
        b.anim.play('sad', { fade: 0.3 });
        b.say('raceLose', { force: true });
      }
      b.event('play');
    }
    return now - s.arrivedAt > 2800;
  }

  swapTag(local) {
    const s = this.session;
    if (!s) return;
    s.chaser = s.chaser === 'panda' ? 'koala' : 'panda';
    s.freezeUntil = Date.now() + 900;
    if (local) this.send({ type: 'tag', id: s.plan.id });
    if (s.chaser === this.me) this.brain.say('tagIt', { force: true });
    this.brain.model.emit('star', { count: 2 });
  }

  updateTag(s, now, scale) {
    const b = this.brain;
    if (now - s.goAt > s.plan.duration) {
      this.once(s, 'end', () => {
        b.body.targetVx = 0;
        b.anim.play('clickReact', { fade: 0.15, restart: true });
        b.model.emit('heart', { count: 2 });
        b.say('tagEnd', { force: true });
        b.event('play');
        s.endAt = now;
      });
      return now - s.endAt > 1500;
    }
    const p = this.peer;
    const dx = p.x - b.body.x;
    if (s.freezeUntil && now < s.freezeUntil) {
      b.body.targetVx = 0;
      if (b.anim.name !== 'surprised' && s.chaser === this.me) b.anim.play('surprised', { fade: 0.1, restart: true });
      return false;
    }
    const env = b.body.surroundings();
    const run = b.runSpeedPx();
    let dir;
    if (s.chaser === this.me) {
      dir = Math.sign(dx) || 1;
      b.body.targetVx = dir * run * 1.12;
      if (Math.abs(dx) < 48 * scale && this.leaderTagAuthority(s)) this.swapTag(true);
    } else {
      dir = -(Math.sign(dx) || 1);
      // Cornered: dash past the chaser.
      if ((dir < 0 && b.body.x - env.left < 70 * scale) || (dir > 0 && env.right - b.body.x < 70 * scale)) dir = -dir;
      b.body.targetVx = dir * run;
    }
    b.facingTarget = FACING * dir;
    if (b.anim.name !== 'run') b.anim.play('run', { fade: 0.15 });
    return false;
  }

  /** Only the current chaser decides a tag, so both sides never tag at once. */
  leaderTagAuthority(s) {
    return s.chaser === this.me;
  }

  updateFight(s, now, scale) {
    const b = this.brain;
    const plan = s.plan;
    const t = now - s.goAt;
    if (t < 0) return false;
    this.faceForActivity();
    b.body.targetVx = 0;
    for (let i = 0; i < plan.rounds.length; i++) {
      const r = plan.rounds[i];
      if (t >= r.at) {
        this.once(s, `r${i}`, () => {
          if (r.attacker === this.me) {
            b.anim.play('punch', { fade: 0.08, restart: true });
          } else {
            setTimeout(() => {
              if (this.session !== s) return;
              b.anim.play('hit', { fade: 0.05, restart: true });
              b.model.emit('star', { count: 2, spread: 0.6 });
              const away = -(Math.sign(this.peer ? this.peer.x - b.body.x : 1) || 1);
              b.body.jump(220 * Math.sqrt(scale), away * 60 * scale);
            }, 160);
          }
        });
      }
    }
    const endAt = plan.rounds[plan.rounds.length - 1].at + 900;
    if (t >= endAt) {
      this.once(s, 'result', () => {
        if (plan.loser === this.me) {
          b.anim.play('dizzy', { fade: 0.2 });
          b.say('fightLose', { force: true });
        } else {
          b.anim.play('celebrate', { fade: 0.15, restart: true });
          b.say('fightWin', { force: true });
        }
      });
      if (plan.loser === this.me && Math.floor((t - endAt) / 600) !== Math.floor((t - endAt - 16) / 600)) b.model.emit('star', { count: 1, spread: 0.5 });
    }
    if (t >= endAt + 2600) {
      this.once(s, 'makeup', () => {
        b.anim.play('hug', { fade: 0.3 });
        b.model.emit('heart', { count: 2 });
        b.event('play');
      });
    }
    return t >= endAt + 4600;
  }

  updateHug(s, now) {
    const b = this.brain;
    if (now < s.goAt) return false;
    this.faceForActivity();
    b.body.targetVx = 0;
    this.once(s, 'hug', () => {
      b.anim.play('hug', { fade: 0.3 });
      b.model.emit('heart', { count: 3 });
      if (!this.leader) b.say('hug', { force: true });
      b.event('play');
    });
    return now - s.goAt > 3200;
  }

  /** First meeting after the koala arrives: both wave. */
  greet(local = true) {
    if (this.greeted) return;
    this.greeted = true;
    if (local) this.send({ type: 'greet' });
    const b = this.brain;
    if (b.body.onGround && ['idle', 'walk', 'sit', 'lookAround'].includes(b.state)) {
      if (this.peer) b.facingTarget = FACING * (Math.sign(this.peer.x - b.body.x) || 1);
      b.setState('wave');
      b.say(this.me === 'koala' ? 'koalaHello' : 'pandaHello', { force: true });
    }
  }
}
