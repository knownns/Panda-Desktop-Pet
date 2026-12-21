import { t } from '../i18n.js';
import { esc, toast } from '../ui.js';
import { icon } from '../icons.js';

/**
 * Mini games played inside the Control Center (never on top of the desktop).
 * The desktop panda reacts: it cheers you on, celebrates records and earns friendship.
 */
const GAMES = [
  { id: 'catch', icon: 'leaf', bestKey: 'catchBest', higher: true },
  { id: 'memory', icon: 'sparkle', bestKey: 'memoryBest', higher: false },
  { id: 'reaction', icon: 'bolt', bestKey: 'reactionBest', higher: false },
  { id: 'ball', icon: 'roll', bestKey: 'ballBest', higher: true }
];

function pandaFace(ctx2, x, y, r) {
  ctx2.save();
  ctx2.translate(x, y);
  ctx2.fillStyle = '#1C1C20';
  ctx2.beginPath(); ctx2.arc(-r * 0.68, -r * 0.7, r * 0.36, 0, Math.PI * 2); ctx2.fill();
  ctx2.beginPath(); ctx2.arc(r * 0.68, -r * 0.7, r * 0.36, 0, Math.PI * 2); ctx2.fill();
  ctx2.fillStyle = '#FFFFFF';
  ctx2.strokeStyle = '#1C1C20';
  ctx2.lineWidth = Math.max(1.5, r * 0.08);
  ctx2.beginPath(); ctx2.arc(0, 0, r, 0, Math.PI * 2); ctx2.fill(); ctx2.stroke();
  ctx2.fillStyle = '#1C1C20';
  for (const sx of [-1, 1]) {
    ctx2.save(); ctx2.translate(sx * r * 0.38, -r * 0.05); ctx2.rotate(sx * 0.45);
    ctx2.beginPath(); ctx2.ellipse(0, 0, r * 0.24, r * 0.32, 0, 0, Math.PI * 2); ctx2.fill(); ctx2.restore();
    ctx2.fillStyle = '#7A4524';
    ctx2.beginPath(); ctx2.arc(sx * r * 0.36, -r * 0.08, r * 0.12, 0, Math.PI * 2); ctx2.fill();
    ctx2.fillStyle = '#FFFFFF';
    ctx2.beginPath(); ctx2.arc(sx * r * 0.33, -r * 0.12, r * 0.045, 0, Math.PI * 2); ctx2.fill();
    ctx2.fillStyle = '#1C1C20';
  }
  ctx2.beginPath(); ctx2.ellipse(0, r * 0.28, r * 0.14, r * 0.09, 0, 0, Math.PI * 2); ctx2.fill();
  ctx2.restore();
}

function bamboo(ctx2, x, y, h, gold) {
  ctx2.save();
  ctx2.translate(x, y);
  ctx2.fillStyle = gold ? '#E8B931' : '#6FA86A';
  ctx2.fillRect(-6, -h / 2, 12, h);
  ctx2.fillStyle = gold ? '#B98A12' : '#3E6B3A';
  for (const yy of [-h / 2 + h / 3, -h / 2 + (2 * h) / 3]) ctx2.fillRect(-7, yy - 2, 14, 4);
  ctx2.fillStyle = gold ? '#F4D46B' : '#5FAE4F';
  ctx2.beginPath(); ctx2.ellipse(10, -h / 2 + 6, 10, 4, -0.6, 0, Math.PI * 2); ctx2.fill();
  ctx2.restore();
}

export function mount(root, ctx) {
  const api = ctx.api;
  let current = null; // running game { stop() }

  const best = (g) => ctx.settings.games[g.bestKey];
  const fmtBest = (g) => {
    const v = best(g);
    if (!v) return '—';
    return g.id === 'reaction' ? `${v} ms` : String(v);
  };

  function renderMenu() {
    root.innerHTML = `
      <div class="page-head"><div><h1>${esc(t('games.title'))}</h1><p>${esc(t('games.subtitle'))}</p></div></div>
      <div class="games-grid">
        ${GAMES.map((g) => `<button class="game-card" data-game="${g.id}">
          <span class="persona-icon">${icon(g.icon)}</span>
          <h3>${esc(t(`games.${g.id}.name`))}</h3>
          <p>${esc(t(`games.${g.id}.desc`))}</p>
          <span class="badge">${esc(t('games.best'))}: ${esc(fmtBest(g))}</span>
        </button>`).join('')}
      </div>`;
    root.querySelectorAll('[data-game]').forEach((b) => b.addEventListener('click', () => open(b.dataset.game)));
  }

  function open(id) {
    const g = GAMES.find((x) => x.id === id);
    root.innerHTML = `
      <div class="page-head">
        <div><h1>${esc(t(`games.${id}.name`))}</h1><p>${esc(t(`games.${id}.how`))}</p></div>
        <div class="head-actions">
          <span class="badge accent" id="gm-score"></span>
          <span class="badge">${esc(t('games.best'))}: <b id="gm-best">${esc(fmtBest(g))}</b></span>
          <button class="btn" id="gm-back">${icon('x')}${esc(t('games.back'))}</button>
        </div>
      </div>
      <div class="game-stage" id="gm-stage"></div>
      <div class="apply-bar"><span class="hint" id="gm-msg"></span><button class="btn accent" id="gm-start">${icon('play')}${esc(t('games.start'))}</button></div>`;
    root.querySelector('#gm-back').addEventListener('click', () => { stopGame(); renderMenu(); });
    root.querySelector('#gm-start').addEventListener('click', () => startGame(g));
    preview(g);
  }

  function preview(g) {
    const stage = root.querySelector('#gm-stage');
    stage.innerHTML = `<div class="game-idle">${esc(t(`games.${g.id}.desc`))}</div>`;
    root.querySelector('#gm-score').textContent = t('games.ready');
  }

  function stopGame() {
    if (current) current.stop();
    current = null;
  }

  async function finish(g, score) {
    current = null;
    root.querySelector('#gm-start').disabled = false;
    const prev = best(g);
    const record = score > 0 && (!prev || (g.higher ? score > prev : score < prev));
    api.life.event('play');
    if (record) {
      await ctx.update({ games: { [g.bestKey]: score } });
      root.querySelector('#gm-best').textContent = fmtBest(g);
      api.life.addMilestone('journal.gameRecord', { game: t(`games.${g.id}.name`), score: g.id === 'reaction' ? `${score} ms` : score });
      ctx.command({ type: 'play', name: 'celebrate' });
      ctx.command({ type: 'say', category: 'gameRecord' });
      toast(t('games.newRecord'));
    } else {
      ctx.command({ type: 'play', name: 'clickReact' });
      ctx.command({ type: 'say', category: 'gameEnd' });
    }
    root.querySelector('#gm-msg').textContent = t('games.final', { score: g.id === 'reaction' ? `${score} ms` : score });
  }

  function startGame(g) {
    stopGame();
    root.querySelector('#gm-start').disabled = true;
    root.querySelector('#gm-msg').textContent = '';
    ctx.command({ type: 'say', category: 'gameStart' });
    ctx.command({ type: 'play', name: 'lookAtUser' });
    const stage = root.querySelector('#gm-stage');
    const setScore = (v) => { root.querySelector('#gm-score').textContent = `${t('games.score')}: ${v}`; };
    const done = (score) => finish(g, score);
    if (g.id === 'catch') current = catchGame(stage, setScore, done);
    if (g.id === 'memory') current = memoryGame(stage, setScore, done);
    if (g.id === 'reaction') current = reactionGame(stage, setScore, done);
    if (g.id === 'ball') current = ballGame(stage, setScore, done);
  }

  // ------------------------------------------------------------------ games

  function canvasIn(stage) {
    stage.innerHTML = '<canvas class="game-canvas"></canvas>';
    const c = stage.querySelector('canvas');
    const dpr = window.devicePixelRatio || 1;
    const r = stage.getBoundingClientRect();
    c.width = Math.round(r.width * dpr);
    c.height = Math.round(r.height * dpr);
    const g2 = c.getContext('2d');
    g2.scale(dpr, dpr);
    return { c, g2, W: r.width, H: r.height };
  }

  function loop(fn) {
    let raf = 0;
    let last = performance.now();
    let alive = true;
    const step = (now) => {
      if (!alive) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (fn(dt) === false) { alive = false; return; }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => { alive = false; cancelAnimationFrame(raf); };
  }

  function catchGame(stage, setScore, done) {
    const { c, g2, W, H } = canvasIn(stage);
    let px = W / 2;
    let score = 0;
    let lives = 3;
    let time = 45;
    let spawn = 0;
    const items = [];
    const move = (e) => { const r = c.getBoundingClientRect(); px = e.clientX - r.left; };
    const keys = {};
    const kd = (e) => { keys[e.key] = true; };
    const ku = (e) => { keys[e.key] = false; };
    c.addEventListener('pointermove', move);
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    setScore(0);
    const stop = loop((dt) => {
      time -= dt;
      if (keys.ArrowLeft) px -= 420 * dt;
      if (keys.ArrowRight) px += 420 * dt;
      px = Math.max(30, Math.min(W - 30, px));
      spawn -= dt;
      const speed = 150 + (45 - time) * 6;
      if (spawn <= 0) {
        spawn = Math.max(0.35, 0.9 - (45 - time) * 0.012);
        const r = Math.random();
        items.push({ x: 20 + Math.random() * (W - 40), y: -30, kind: r < 0.12 ? 'gold' : r < 0.32 ? 'rock' : 'bamboo', vy: speed * (0.8 + Math.random() * 0.4) });
      }
      g2.clearRect(0, 0, W, H);
      const grd = g2.createLinearGradient(0, 0, 0, H);
      grd.addColorStop(0, '#EAF4EC'); grd.addColorStop(1, '#CFE6D4');
      g2.fillStyle = grd; g2.fillRect(0, 0, W, H);
      for (let i = items.length - 1; i >= 0; i--) {
        const it = items[i];
        it.y += it.vy * dt;
        if (it.kind === 'rock') {
          g2.fillStyle = '#8D8B90';
          g2.beginPath(); g2.ellipse(it.x, it.y, 16, 13, 0.3, 0, Math.PI * 2); g2.fill();
        } else bamboo(g2, it.x, it.y, 40, it.kind === 'gold');
        if (it.y > H - 70 && it.y < H - 20 && Math.abs(it.x - px) < 38) {
          if (it.kind === 'rock') lives -= 1; else score += it.kind === 'gold' ? 3 : 1;
          items.splice(i, 1);
          setScore(score);
        } else if (it.y > H + 30) items.splice(i, 1);
      }
      pandaFace(g2, px, H - 42, 30);
      g2.fillStyle = '#1C1C20';
      g2.font = '600 15px "Segoe UI", sans-serif';
      g2.fillText(`⏱ ${Math.ceil(time)}   ${'❤'.repeat(Math.max(0, lives))}`, 14, 24);
      if (time <= 0 || lives <= 0) {
        cleanup();
        done(score);
        return false;
      }
      return true;
    });
    function cleanup() {
      c.removeEventListener('pointermove', move);
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
    }
    return { stop() { stop(); cleanup(); } };
  }

  function memoryGame(stage, setScore, done) {
    const faces = ['🎋', '🐼', '🐨', '🍎', '⭐', '🌸', '🎵', '🍪'];
    const deck = [...faces, ...faces].map((f, i) => ({ f, i, open: false, found: false }));
    for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    let moves = 0;
    let first = null;
    let lock = false;
    stage.innerHTML = '<div class="memory-grid"></div>';
    const grid = stage.querySelector('.memory-grid');
    const draw = () => {
      grid.innerHTML = deck.map((card, k) => `<button class="mem-card ${card.open || card.found ? 'open' : ''} ${card.found ? 'found' : ''}" data-k="${k}">${card.open || card.found ? card.f : ''}</button>`).join('');
    };
    draw();
    setScore(0);
    grid.addEventListener('click', (e) => {
      const b = e.target.closest('[data-k]');
      if (!b || lock) return;
      const card = deck[Number(b.dataset.k)];
      if (card.open || card.found) return;
      card.open = true;
      if (!first) { first = card; draw(); return; }
      moves += 1;
      setScore(moves);
      if (first.f === card.f) {
        first.found = true; card.found = true;
        first = null;
        draw();
        if (deck.every((x) => x.found)) done(moves);
      } else {
        lock = true;
        draw();
        const a = first;
        first = null;
        setTimeout(() => { a.open = false; card.open = false; lock = false; draw(); }, 700);
      }
    });
    return { stop() { lock = true; } };
  }

  function reactionGame(stage, setScore, done) {
    stage.innerHTML = '<button class="reaction-box wait"></button>';
    const box = stage.querySelector('.reaction-box');
    const times = [];
    let state = 'wait';
    let shownAt = 0;
    let timer = null;
    const round = () => {
      state = 'wait';
      box.className = 'reaction-box wait';
      box.textContent = t('games.reaction.wait');
      timer = setTimeout(() => {
        state = 'go';
        shownAt = performance.now();
        box.className = 'reaction-box go';
        box.innerHTML = `<span class="react-panda">🐼</span>${esc(t('games.reaction.now'))}`;
      }, 1200 + Math.random() * 2300);
    };
    box.addEventListener('pointerdown', () => {
      if (state === 'wait') {
        clearTimeout(timer);
        box.className = 'reaction-box foul';
        box.textContent = t('games.reaction.early');
        state = 'foul';
        setTimeout(round, 1100);
      } else if (state === 'go') {
        const ms = Math.round(performance.now() - shownAt);
        times.push(ms);
        setScore(`${ms} ms (${times.length}/5)`);
        state = 'between';
        box.className = 'reaction-box between';
        box.textContent = `${ms} ms`;
        if (times.length >= 5) {
          const avg = Math.round(times.reduce((a, b) => a + b, 0) / times.length);
          setTimeout(() => done(avg), 600);
        } else setTimeout(round, 900);
      }
    });
    setScore('—');
    round();
    return { stop() { clearTimeout(timer); state = 'stopped'; } };
  }

  function ballGame(stage, setScore, done) {
    const { c, g2, W, H } = canvasIn(stage);
    const ball = { x: W / 2, y: H / 3, vx: 0, vy: 0, r: 26 };
    let kicks = 0;
    let started = false;
    setScore(0);
    c.addEventListener('pointerdown', (e) => {
      const r = c.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      if (Math.hypot(x - ball.x, y - ball.y) < ball.r + 22) {
        started = true;
        ball.vy = -520 - Math.min(260, kicks * 6);
        ball.vx += (ball.x - x) * 9 + (Math.random() - 0.5) * 60;
        kicks += 1;
        setScore(kicks);
      }
    });
    const stop = loop((dt) => {
      if (started) {
        ball.vy += 900 * dt;
        ball.x += ball.vx * dt;
        ball.y += ball.vy * dt;
        if (ball.x < ball.r || ball.x > W - ball.r) { ball.vx *= -0.8; ball.x = Math.max(ball.r, Math.min(W - ball.r, ball.x)); }
        if (ball.y < ball.r) { ball.y = ball.r; ball.vy = Math.abs(ball.vy) * 0.5; }
      } else {
        ball.y = H / 3 + Math.sin(performance.now() / 300) * 6;
      }
      g2.clearRect(0, 0, W, H);
      const grd = g2.createLinearGradient(0, 0, 0, H);
      grd.addColorStop(0, '#E9F1FA'); grd.addColorStop(1, '#D7E6F5');
      g2.fillStyle = grd; g2.fillRect(0, 0, W, H);
      g2.fillStyle = '#9FC59A';
      g2.fillRect(0, H - 18, W, 18);
      g2.fillStyle = 'rgba(0,0,0,0.12)';
      g2.beginPath(); g2.ellipse(ball.x, H - 16, ball.r * 0.9, 5, 0, 0, Math.PI * 2); g2.fill();
      pandaFace(g2, ball.x, ball.y, ball.r);
      if (!started) {
        g2.fillStyle = '#1C1C20';
        g2.font = '600 15px "Segoe UI", sans-serif';
        g2.textAlign = 'center';
        g2.fillText(t('games.ball.tap'), W / 2, H / 3 + 60);
        g2.textAlign = 'left';
      }
      if (started && ball.y > H - 18 - ball.r) {
        done(kicks);
        return false;
      }
      return true;
    });
    return { stop };
  }

  renderMenu();
  return { unmount: stopGame };
}
