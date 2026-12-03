'use strict';
/* ============================================================
   NEON BASTION TD — a neon-grid tower defense.
   Pure vanilla JS + canvas. All art is code-drawn, all sound
   is synthesized live with WebAudio. No assets, no libraries.
   ============================================================ */

// ---------- Board geometry ----------
const CELL = 40, COLS = 24, ROWS = 15;
const W = COLS * CELL, H = ROWS * CELL; // 960 x 600

// Serpentine track in grid coords (col,row); enemies enter left, exit right into the core.
const PATH_GRID = [[-1, 2], [20, 2], [20, 5], [3, 5], [3, 8], [20, 8], [20, 11], [24, 11]];
const WAYPOINTS = PATH_GRID.map(([c, r]) => ({ x: (c + 0.5) * CELL, y: (r + 0.5) * CELL }));

const PATH_CELLS = new Set();
(function markPath() {
  for (let i = 0; i < PATH_GRID.length - 1; i++) {
    let [c1, r1] = PATH_GRID[i]; const [c2, r2] = PATH_GRID[i + 1];
    const dc = Math.sign(c2 - c1), dr = Math.sign(r2 - r1);
    let c = c1, r = r1, guard = 0;
    while ((c !== c2 || r !== r2) && guard++ < 64) {
      if (c >= 0 && c < COLS && r >= 0 && r < ROWS) PATH_CELLS.add(c + ',' + r);
      c += dc; r += dr;
    }
    if (c >= 0 && c < COLS && r >= 0 && r < ROWS) PATH_CELLS.add(c + ',' + r);
  }
})();
// Decorative blocked pads (vents / rocks) so the field is not a plain rectangle.
const DECOR_CELLS = new Set(['1,0', '7,0', '15,0', '22,0', '10,13', '5,14', '18,14', '22,13', '0,7', '23,4']);

// ---------- Tower definitions ----------
// stats per level (index 0..2). cost = build cost; up = [cost to L2, cost to L3].
const TOWERS = {
  blaster: {
    name: 'BLASTER', color: '#4de8ff', dark: '#0e7490', cost: 50, up: [45, 80],
    levels: [
      { dmg: 7,  range: 110, rate: 3.0 },
      { dmg: 11, range: 118, rate: 3.4 },
      { dmg: 17, range: 128, rate: 4.0 },
    ],
    desc: 'Rapid-fire turret. Reliable against everything.',
  },
  frost: {
    name: 'CRYO SPIRE', color: '#a5f3fc', dark: '#0369a1', cost: 60, up: [55, 95],
    levels: [
      { dmg: 2, range: 100, rate: 2.0, slow: 0.40, slowDur: 1.6 },
      { dmg: 3, range: 108, rate: 2.2, slow: 0.50, slowDur: 1.9 },
      { dmg: 5, range: 118, rate: 2.5, slow: 0.60, slowDur: 2.3 },
    ],
    desc: 'Chills enemies, slowing them. Shields block the slow until broken.',
  },
  sniper: {
    name: 'LANCE SNIPER', color: '#c4b5fd', dark: '#6d28d9', cost: 100, up: [90, 160],
    levels: [
      { dmg: 45,  range: 215, rate: 0.55 },
      { dmg: 80,  range: 228, rate: 0.60 },
      { dmg: 140, range: 245, rate: 0.68 },
    ],
    desc: 'Long-range lance. Hunts the toughest target in range.',
  },
  mortar: {
    name: 'MORTAR POD', color: '#fdba74', dark: '#c2410c', cost: 90, up: [80, 140],
    levels: [
      { dmg: 16, range: 135, rate: 0.8, splash: 48 },
      { dmg: 26, range: 143, rate: 0.85, splash: 56 },
      { dmg: 42, range: 152, rate: 0.9, splash: 66 },
    ],
    desc: 'Lobbed shells with splash damage. Shreds packed swarms.',
  },
};

// ---------- Enemy definitions ----------
const ENEMIES = {
  grunt:   { name: 'Stinger',    hp: 24,   speed: 56,  bounty: 4,   dmg: 1,  r: 12, color: '#ff5d5d' },
  runner:  { name: 'Dart',       hp: 15,   speed: 108, bounty: 4,   dmg: 1,  r: 10, color: '#ff9f43' },
  swarm:   { name: 'Mite',       hp: 9,    speed: 86,  bounty: 2,   dmg: 1,  r: 7,  color: '#ff6bda' },
  tank:    { name: 'Bulwark',    hp: 175,  speed: 30,  bounty: 13,  dmg: 3,  r: 17, color: '#e84118' },
  shield:  { name: 'Aegis',      hp: 58,   shield: 46, speed: 48, bounty: 9,  dmg: 1, r: 13, color: '#a29bfe' },
  boss:    { name: 'JUGGERNAUT', hp: 950,  speed: 23,  bounty: 320, dmg: 10, r: 26, color: '#ff2d55' },
};
function hpScale(wave) { return Math.pow(1.185, wave - 1); }          // regular hostiles
function bossScale(wave) { return 1 + (wave - 1) * 0.36; }            // bosses scale gentler

// ---------- Wave compositions ----------
// groups: [type, count, intervalSec, gapAfterSec]
const WAVES = [
  [['grunt', 8, 0.9, 0]],
  [['grunt', 12, 0.8, 0]],
  [['grunt', 9, 0.75, 1.2], ['runner', 5, 0.55, 0]],
  [['grunt', 14, 0.65, 1.0], ['runner', 7, 0.5, 0]],
  [['swarm', 20, 0.28, 1.0], ['grunt', 8, 0.7, 0]],
  [['tank', 2, 2.2, 1.0], ['grunt', 12, 0.6, 0]],
  [['runner', 10, 0.42, 0.8], ['swarm', 14, 0.25, 0.8], ['grunt', 8, 0.6, 0]],
  [['shield', 4, 1.3, 1.0], ['grunt', 14, 0.55, 0]],
  [['tank', 3, 2.0, 0.8], ['runner', 12, 0.4, 0.8], ['swarm', 12, 0.24, 0]],
  [['boss', 1, 1, 2.0], ['grunt', 10, 0.8, 2.0], ['runner', 8, 0.5, 0]],
  [['shield', 8, 1.0, 0.8], ['grunt', 16, 0.5, 0]],
  [['swarm', 38, 0.18, 0.8], ['runner', 12, 0.38, 0]],
  [['tank', 5, 1.8, 0.8], ['shield', 4, 1.1, 0.8], ['grunt', 10, 0.55, 0]],
  [['runner', 24, 0.3, 0.8], ['grunt', 16, 0.45, 0]],
  [['tank', 6, 1.7, 0.8], ['shield', 6, 1.0, 0.8], ['swarm', 20, 0.2, 0]],
  [['shield', 8, 0.9, 0.6], ['tank', 5, 1.8, 0.6], ['runner', 16, 0.32, 0]],
  [['swarm', 55, 0.14, 0.8], ['grunt', 18, 0.4, 0]],
  [['tank', 8, 1.6, 0.7], ['runner', 18, 0.3, 0.7], ['shield', 6, 1.0, 0]],
  [['shield', 9, 0.8, 0.5], ['tank', 6, 1.5, 0.5], ['swarm', 30, 0.16, 0.5], ['runner', 20, 0.26, 0]],
  [['boss', 1, 1, 2.5], ['tank', 4, 2.2, 1.5], ['shield', 8, 1.0, 1.5], ['swarm', 24, 0.2, 0]],
];
const TOTAL_WAVES = WAVES.length;
const BUILD_TIME = 25; // seconds of prep before a wave auto-starts

function wavePreviewText(n) {
  const counts = {};
  for (const [t, c] of WAVES[n - 1]) counts[t] = (counts[t] || 0) + c;
  const parts = Object.entries(counts).map(([t, c]) => c + ' ' + ENEMIES[t].name + (c > 1 ? 's' : ''));
  let s = 'Wave ' + n + ' incoming: ' + parts.join(', ') + '.';
  if (n === 10 || n === 20) s += ' Boss signature detected.';
  return s;
}

// ---------- Audio: everything synthesized ----------
const Snd = {
  ctx: null, master: null, muted: false,
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    } catch (e) { this.ctx = null; }
  },
  tone(freq, dur, type, vol, slideTo, delay) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + (delay || 0);
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type || 'square';
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(this.master);
    o.start(t0); o.stop(t0 + dur + 0.02);
  },
  noise(dur, vol, freq, delay) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + (delay || 0);
    const len = Math.max(1, (dur * this.ctx.sampleRate) | 0);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq || 900;
    const g = this.ctx.createGain(); g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t0);
  },
  shot(kind) {
    if (kind === 'blaster') this.tone(880 + Math.random() * 120, 0.07, 'square', 0.10, 320);
    else if (kind === 'frost') this.tone(1250, 0.14, 'sine', 0.10, 500);
    else if (kind === 'sniper') { this.tone(1600, 0.16, 'sawtooth', 0.13, 140); this.noise(0.08, 0.06, 2600); }
    else if (kind === 'mortar') this.tone(190, 0.18, 'sine', 0.16, 70);
  },
  explosion() { this.noise(0.28, 0.22, 700); this.tone(110, 0.22, 'sine', 0.14, 45); },
  coin() { this.tone(1320, 0.06, 'sine', 0.07); this.tone(1760, 0.09, 'sine', 0.07, null, 0.05); },
  leak() { this.tone(220, 0.25, 'sawtooth', 0.16, 70); },
  place() { this.tone(520, 0.08, 'triangle', 0.14); this.tone(780, 0.1, 'triangle', 0.12, null, 0.06); },
  upgrade() { [523, 659, 784].forEach((f, i) => this.tone(f, 0.1, 'triangle', 0.13, null, i * 0.06)); },
  error() { this.tone(160, 0.13, 'square', 0.1); },
  waveStart() { [392, 523, 659].forEach((f, i) => this.tone(f, 0.12, 'square', 0.1, null, i * 0.07)); },
  win() { [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.15, null, i * 0.11)); },
  lose() { [440, 349, 262, 196].forEach((f, i) => this.tone(f, 0.3, 'sawtooth', 0.12, null, i * 0.16)); },
};

// ---------- Game state ----------
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const $ = id => document.getElementById(id);

const G = {
  state: 'menu', // menu | playing | paused | won | lost
  gold: 0, lives: 20, wave: 0,
  towers: [], enemies: [], projs: [], parts: [], floats: [],
  spawnQueue: [], spawnTimer: 0, groupGap: 0,
  phase: 'build', // build | combat | done
  buildTimer: 0,
  speed: 1, time: 0,
  armed: null,        // tower type selected for placement
  selected: null,     // placed tower object selected
  hover: null,        // {c, r} cell under mouse
  mouse: { x: 0, y: 0, in: false },
  shake: 0, shakeMag: 0,
  kills: 0, earned: 0, leaked: 0,
  coreFlash: 0, portalPulse: 0,
};

function resetGame() {
  G.gold = 190; G.lives = 20; G.wave = 0;
  G.towers = []; G.enemies = []; G.projs = []; G.parts = []; G.floats = [];
  G.spawnQueue = []; G.phase = 'build'; G.buildTimer = BUILD_TIME;
  G.armed = null; G.selected = null; G.kills = 0; G.earned = 0; G.leaked = 0;
  G.shake = 0; G.coreFlash = 0;
}

function cellKey(c, r) { return c + ',' + r; }
function towerAt(c, r) { return G.towers.find(t => t.c === c && t.r === r) || null; }
function canBuild(c, r) {
  if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return false;
  if (PATH_CELLS.has(cellKey(c, r)) || DECOR_CELLS.has(cellKey(c, r))) return false;
  return !towerAt(c, r);
}
function towerStats(t) { return TOWERS[t.type].levels[t.level - 1]; }
function towerInvested(t) {
  const d = TOWERS[t.type];
  let sum = d.cost;
  for (let i = 0; i < t.level - 1; i++) sum += d.up[i];
  return sum;
}

// ---------- Spawning ----------
function buildSpawnQueue(wave) {
  const q = [];
  for (const [type, count, interval, gap] of WAVES[wave - 1]) {
    for (let i = 0; i < count; i++) q.push({ type, delay: interval });
    if (gap > 0 && q.length) q[q.length - 1].delay += gap;
  }
  return q;
}
function spawnEnemy(type) {
  const base = ENEMIES[type];
  const isBoss = type === 'boss';
  const hp = Math.round(base.hp * (isBoss ? bossScale(G.wave) : hpScale(G.wave)));
  G.enemies.push({
    type, x: WAYPOINTS[0].x, y: WAYPOINTS[0].y, wp: 1,
    hp, maxHp: hp, shield: base.shield ? Math.round(base.shield * hpScale(G.wave)) : 0,
    maxShield: base.shield ? Math.round(base.shield * hpScale(G.wave)) : 0,
    speed: base.speed, bounty: base.bounty, dmg: base.dmg, r: base.r,
    color: base.color, dist: 0, slowUntil: 0, slowFactor: 0, slowPower: 0,
    angle: 0, wob: Math.random() * Math.PI * 2, dead: false, reached: false,
  });
}
function startWave() {
  if (G.phase !== 'build' || G.wave >= TOTAL_WAVES) return;
  // Call-early bonus: 1 gold per unused prep second.
  if (G.wave > 0 && G.buildTimer > 0.5) {
    const bonus = Math.floor(G.buildTimer);
    if (bonus > 0) {
      G.gold += bonus; G.earned += bonus;
      addFloat(W - 70, WAYPOINTS[WAYPOINTS.length - 1].y - 30, '+' + bonus + ' EARLY', '#ffd94d', 15);
    }
  }
  G.wave++;
  G.spawnQueue = buildSpawnQueue(G.wave);
  G.spawnTimer = 0.4;
  G.phase = 'combat';
  Snd.waveStart();
  refreshPanel();
}

// ---------- Combat ----------
function damageEnemy(e, dmg, isFrost, slow, slowDur) {
  if (e.dead) return;
  let rest = dmg;
  if (e.shield > 0) {
    const absorbed = Math.min(e.shield, rest);
    e.shield -= absorbed; rest -= absorbed;
    if (e.shield <= 0) burst(e.x, e.y, '#a29bfe', 8, 90);
  } else if (isFrost && slow > 0) {
    // Slow applies only once the shield is down; strongest active slow wins.
    const active = G.time < e.slowUntil;
    if (!active || slow >= (e.appliedSlow || 0)) e.appliedSlow = slow;
    e.slowUntil = Math.max(e.slowUntil, G.time + slowDur);
  }
  if (rest > 0) e.hp -= rest;
  if (e.hp <= 0 && !e.dead) killEnemy(e);
}
function killEnemy(e) {
  e.dead = true;
  G.kills++;
  G.gold += e.bounty; G.earned += e.bounty;
  addFloat(e.x, e.y - e.r - 4, '+' + e.bounty, '#ffd94d', 12);
  burst(e.x, e.y, e.color, e.type === 'boss' ? 60 : 14, e.type === 'boss' ? 260 : 150);
  if (e.type === 'boss') { G.shake = 0.55; G.shakeMag = 9; Snd.explosion(); }
  else if (Math.random() < 0.3) Snd.coin();
}
function leakEnemy(e) {
  e.reached = true;
  G.lives -= e.dmg; G.leaked++;
  G.coreFlash = 0.6;
  G.shake = Math.max(G.shake, 0.25); G.shakeMag = Math.max(G.shakeMag, 5);
  addFloat(W - 26, e.y - 20, '-' + e.dmg + ' CORE', '#ff5d7a', 14);
  Snd.leak();
  if (G.lives <= 0) { G.lives = 0; endGame(false); }
}

function updateEnemies(dt) {
  for (const e of G.enemies) {
    if (e.dead || e.reached) continue;
    const slowed = G.time < e.slowUntil && e.shield <= 0;
    const sp = e.speed * (slowed ? (1 - (e.appliedSlow || 0)) : 1);
    let move = sp * dt;
    e.dist += move;
    while (move > 0) {
      const target = WAYPOINTS[e.wp];
      if (!target) { leakEnemy(e); break; }
      const dx = target.x - e.x, dy = target.y - e.y;
      const d = Math.hypot(dx, dy);
      e.angle = Math.atan2(dy, dx);
      if (d <= move) { e.x = target.x; e.y = target.y; e.wp++; move -= d; }
      else { e.x += dx / d * move; e.y += dy / d * move; move = 0; }
    }
    e.wob += dt * 6;
  }
  G.enemies = G.enemies.filter(e => !e.dead && !e.reached);
}

function acquireTarget(t, st) {
  let best = null;
  for (const e of G.enemies) {
    const d = Math.hypot(e.x - t.x, e.y - t.y);
    if (d > st.range + e.r) continue;
    if (t.type === 'sniper') { if (!best || e.hp + e.shield > best.hp + best.shield) best = e; }
    else if (!best || e.dist > best.dist) best = e;
  }
  return best;
}

function updateTowers(dt) {
  for (const t of G.towers) {
    const st = towerStats(t);
    t.cd -= dt;
    t.recoil = Math.max(0, t.recoil - dt * 6);
    const target = acquireTarget(t, st);
    if (target) {
      const want = Math.atan2(target.y - t.y, target.x - t.x);
      let diff = want - t.angle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      t.angle += diff * Math.min(1, dt * 14);
      if (t.cd <= 0 && Math.abs(diff) < 0.35) {
        fire(t, st, target);
        t.cd = 1 / st.rate;
      }
    }
  }
}
function fire(t, st, target) {
  t.recoil = 1;
  const mx = t.x + Math.cos(t.angle) * 16, my = t.y + Math.sin(t.angle) * 16;
  Snd.shot(t.type);
  if (t.type === 'mortar') {
    G.projs.push({
      kind: 'mortar', x: t.x, y: t.y - 6, sx: t.x, sy: t.y - 6,
      tx: target.x, ty: target.y, t: 0, dur: 0.55 + Math.hypot(target.x - t.x, target.y - t.y) / 900,
      dmg: st.dmg, splash: st.splash, color: TOWERS.mortar.color, trail: [],
    });
  } else {
    const speed = t.type === 'sniper' ? 950 : t.type === 'frost' ? 520 : 640;
    G.projs.push({
      kind: t.type, x: mx, y: my, target, speed, dmg: st.dmg,
      slow: st.slow || 0, slowDur: st.slowDur || 0, color: TOWERS[t.type].color, trail: [],
    });
  }
  // muzzle flash particles
  for (let i = 0; i < 3; i++) {
    G.parts.push({
      x: mx, y: my, vx: Math.cos(t.angle) * (60 + Math.random() * 90) + (Math.random() - 0.5) * 40,
      vy: Math.sin(t.angle) * (60 + Math.random() * 90) + (Math.random() - 0.5) * 40,
      life: 0.12, max: 0.12, color: TOWERS[t.type].color, size: 2.2,
    });
  }
}

function updateProjs(dt) {
  for (const p of G.projs) {
    p.trail.push({ x: p.x, y: p.y });
    if (p.trail.length > 7) p.trail.shift();
    if (p.kind === 'mortar') {
      p.t += dt;
      const k = Math.min(1, p.t / p.dur);
      p.x = p.sx + (p.tx - p.sx) * k;
      p.y = p.sy + (p.ty - p.sy) * k - Math.sin(k * Math.PI) * 52;
      if (k >= 1) {
        p.done = true;
        Snd.explosion();
        burst(p.tx, p.ty, '#fdba74', 16, 170);
        ringFx(p.tx, p.ty, p.splash, '#fdba74');
        for (const e of [...G.enemies]) {
          if (Math.hypot(e.x - p.tx, e.y - p.ty) <= p.splash + e.r) damageEnemy(e, p.dmg, false, 0, 0);
        }
      }
    } else {
      const tgt = p.target;
      if (!tgt || tgt.dead || tgt.reached) { p.done = true; continue; }
      const dx = tgt.x - p.x, dy = tgt.y - p.y, d = Math.hypot(dx, dy);
      const step = p.speed * dt;
      if (d <= step + tgt.r * 0.4) {
        p.done = true;
        damageEnemy(tgt, p.dmg, p.kind === 'frost', p.slow, p.slowDur);
        burst(tgt.x, tgt.y, p.color, p.kind === 'sniper' ? 10 : 4, 110);
      } else { p.x += dx / d * step; p.y += dy / d * step; }
    }
  }
  G.projs = G.projs.filter(p => !p.done);
}

// ---------- FX helpers ----------
function burst(x, y, color, n, spd) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = (0.25 + Math.random() * 0.75) * spd;
    G.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.35 + Math.random() * 0.3, max: 0.6, color, size: 1.6 + Math.random() * 2.2 });
  }
  if (G.parts.length > 900) G.parts.splice(0, G.parts.length - 900);
}
function ringFx(x, y, r, color) { G.parts.push({ ring: true, x, y, r: 6, maxR: r, life: 0.3, max: 0.3, color, size: 2 }); }
function addFloat(x, y, text, color, size) {
  G.floats.push({ x, y, text, color, size: size || 12, life: 1.0 });
  if (G.floats.length > 40) G.floats.shift();
}
function updateFx(dt) {
  for (const p of G.parts) {
    p.life -= dt;
    if (p.ring) { p.r = p.maxR * (1 - p.life / p.max); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= (1 - 2.4 * dt); p.vy *= (1 - 2.4 * dt);
  }
  G.parts = G.parts.filter(p => p.life > 0);
  for (const f of G.floats) { f.life -= dt * 0.9; f.y -= 34 * dt; }
  G.floats = G.floats.filter(f => f.life > 0);
  G.shake = Math.max(0, G.shake - dt);
  if (G.shake === 0) G.shakeMag = 0;
  G.coreFlash = Math.max(0, G.coreFlash - dt);
  G.portalPulse += dt;
}

// ---------- Main update ----------
function update(dt) {
  G.time += dt;
  if (G.state === 'playing') {
    if (G.phase === 'build') {
      G.buildTimer -= dt;
      if (G.buildTimer <= 0) startWave();
    } else if (G.phase === 'combat') {
      if (G.spawnQueue.length) {
        G.spawnTimer -= dt;
        if (G.spawnTimer <= 0) {
          const next = G.spawnQueue.shift();
          spawnEnemy(next.type);
          G.spawnTimer = next.delay;
        }
      } else if (G.enemies.length === 0) {
        // Wave cleared
        const bonus = 20 + G.wave * 2;
        G.gold += bonus; G.earned += bonus;
        addFloat(W / 2, 60, 'WAVE ' + G.wave + ' CLEAR  +' + bonus + 'G', '#4de8ff', 17);
        if (G.wave >= TOTAL_WAVES) { endGame(true); }
        else { G.phase = 'build'; G.buildTimer = BUILD_TIME; refreshPanel(); }
      }
    }
    updateEnemies(dt);
    updateTowers(dt);
    updateProjs(dt);
  }
  updateFx(dt);
}

function endGame(wonGame) {
  G.state = wonGame ? 'won' : 'lost';
  if (wonGame) Snd.win(); else Snd.lose();
  $('endTitle').textContent = wonGame ? 'VICTORY' : 'CORE BREACHED';
  $('endTitle').classList.toggle('lose', !wonGame);
  $('endSub').textContent = wonGame
    ? 'All twenty waves repelled. The bastion stands.'
    : 'The hostiles overran the core on wave ' + G.wave + '.';
  $('endStats').innerHTML =
    '<div class="es"><b>' + G.wave + '</b><span>WAVE</span></div>' +
    '<div class="es"><b>' + G.kills + '</b><span>KILLS</span></div>' +
    '<div class="es"><b>' + G.earned + '</b><span>GOLD EARNED</span></div>' +
    '<div class="es"><b>' + G.lives + '</b><span>CORE LEFT</span></div>';
  $('endOverlay').classList.remove('hidden');
  refreshPanel();
}

// ---------- Rendering ----------
function drawField() {
  // background grid
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#060a18'); bg.addColorStop(1, '#04060f');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(56, 130, 246, 0.07)'; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let c = 0; c <= COLS; c++) { ctx.moveTo(c * CELL + 0.5, 0); ctx.lineTo(c * CELL + 0.5, H); }
  for (let r = 0; r <= ROWS; r++) { ctx.moveTo(0, r * CELL + 0.5); ctx.lineTo(W, r * CELL + 0.5); }
  ctx.stroke();
  // soft pulse dots at intersections
  ctx.fillStyle = 'rgba(77, 232, 255, 0.05)';
  for (let c = 1; c < COLS; c += 2) for (let r = 1; r < ROWS; r += 2) ctx.fillRect(c * CELL - 1, r * CELL - 1, 2, 2);

  // track
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath();
  WAYPOINTS.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
  ctx.strokeStyle = '#0b1e3a'; ctx.lineWidth = 30; ctx.stroke();
  ctx.strokeStyle = 'rgba(0, 229, 255, 0.30)'; ctx.lineWidth = 32; ctx.globalAlpha = 0.25; ctx.stroke(); ctx.globalAlpha = 1;
  ctx.strokeStyle = 'rgba(77, 232, 255, 0.55)'; ctx.lineWidth = 2;
  ctx.setLineDash([14, 22]); ctx.lineDashOffset = -G.time * 46; ctx.stroke(); ctx.setLineDash([]);

  // decor pads
  for (const key of DECOR_CELLS) {
    const [c, r] = key.split(',').map(Number);
    const x = c * CELL, y = r * CELL;
    ctx.fillStyle = '#0a1224'; ctx.fillRect(x + 5, y + 5, CELL - 10, CELL - 10);
    ctx.strokeStyle = 'rgba(120, 160, 220, 0.25)'; ctx.strokeRect(x + 5.5, y + 5.5, CELL - 11, CELL - 11);
    ctx.beginPath(); ctx.arc(x + CELL / 2, y + CELL / 2, 4, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(120, 160, 220, 0.35)'; ctx.fill();
  }

  // spawn portal
  const sp = WAYPOINTS[0], bp = WAYPOINTS[WAYPOINTS.length - 1];
  const px = 14, py = sp.y;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.arc(px, py, 8 + i * 6 + Math.sin(G.portalPulse * 3 + i) * 1.6, G.portalPulse * (1 + i * 0.4), G.portalPulse * (1 + i * 0.4) + Math.PI * 1.35);
    ctx.strokeStyle = 'rgba(255, 93, 122,' + (0.75 - i * 0.2) + ')'; ctx.lineWidth = 2.4; ctx.stroke();
  }
  // core (base)
  const cx = W - 16, cy = bp.y;
  const flash = G.coreFlash > 0;
  ctx.beginPath(); ctx.arc(cx, cy, 19 + Math.sin(G.portalPulse * 2.4) * 1.8, 0, Math.PI * 2);
  ctx.strokeStyle = flash ? 'rgba(255,60,100,0.95)' : 'rgba(255, 93, 122, 0.55)'; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.save();
  ctx.translate(cx, cy); ctx.rotate(G.portalPulse * 0.7);
  ctx.fillStyle = flash ? '#ff3c64' : '#ff5d7a';
  ctx.shadowColor = '#ff5d7a'; ctx.shadowBlur = 16;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3, rr = i % 2 ? 8 : 13;
    ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ctx.closePath(); ctx.fill();
  ctx.restore(); ctx.shadowBlur = 0;
}

function drawRange(x, y, range, ok) {
  ctx.beginPath(); ctx.arc(x, y, range, 0, Math.PI * 2);
  ctx.fillStyle = ok ? 'rgba(77, 232, 255, 0.08)' : 'rgba(255, 60, 100, 0.10)';
  ctx.fill();
  ctx.strokeStyle = ok ? 'rgba(77, 232, 255, 0.5)' : 'rgba(255, 60, 100, 0.6)';
  ctx.lineWidth = 1.5; ctx.setLineDash([6, 6]); ctx.stroke(); ctx.setLineDash([]);
}

function drawTowerShape(t, ghost) {
  const d = TOWERS[t.type], st = towerStats(t);
  const x = t.x, y = t.y;
  ctx.save();
  if (ghost) ctx.globalAlpha = 0.65;
  // pad
  ctx.fillStyle = '#0c1830';
  ctx.strokeStyle = d.color; ctx.lineWidth = 1.4;
  roundRect(x - 17, y - 17, 34, 34, 7); ctx.fill(); ctx.stroke();
  ctx.shadowColor = d.color; ctx.shadowBlur = 10;
  const rec = t.recoil * 3;
  if (t.type === 'blaster') {
    ctx.translate(x, y); ctx.rotate(t.angle);
    ctx.fillStyle = d.dark;
    ctx.fillRect(2 - rec, -6, 15, 4); ctx.fillRect(2 - rec, 2, 15, 4);
    ctx.beginPath(); ctx.arc(0, 0, 10, 0, Math.PI * 2); ctx.fillStyle = d.color; ctx.fill();
    ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fillStyle = '#06222e'; ctx.fill();
  } else if (t.type === 'frost') {
    ctx.translate(x, y);
    ctx.rotate(G.time * 0.8);
    ctx.fillStyle = d.color;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3, rr = i % 2 ? 6 : 13;
      ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath(); ctx.fill();
    ctx.rotate(-G.time * 0.8);
    ctx.beginPath(); ctx.arc(0, 0, 4.5, 0, Math.PI * 2); ctx.fillStyle = '#e0fbff'; ctx.fill();
  } else if (t.type === 'sniper') {
    ctx.translate(x, y); ctx.rotate(t.angle);
    ctx.fillStyle = d.color;
    ctx.fillRect(0 - rec, -1.8, 26, 3.6);
    ctx.fillRect(8, -4.5, 4, 2.4);
    ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fillStyle = d.dark; ctx.fill();
    ctx.beginPath(); ctx.arc(0, 0, 4, 0, Math.PI * 2); ctx.fillStyle = d.color; ctx.fill();
  } else if (t.type === 'mortar') {
    ctx.translate(x, y);
    ctx.beginPath(); ctx.arc(0, 2, 12, Math.PI, 0); ctx.fillStyle = d.dark; ctx.fill();
    ctx.save(); ctx.rotate(t.angle); ctx.translate(-rec, 0);
    ctx.fillStyle = d.color; roundRect(2, -5, 13, 10, 3); ctx.fill();
    ctx.restore();
    ctx.beginPath(); ctx.arc(0, 2, 5, 0, Math.PI * 2); ctx.fillStyle = d.color; ctx.fill();
  }
  ctx.restore();
  // level pips
  if (!ghost) {
    for (let i = 0; i < t.level; i++) {
      ctx.fillStyle = '#ffd94d';
      ctx.fillRect(x - 9 + i * 7, y + 19, 5, 3);
    }
  }
}

function drawEnemy(e) {
  ctx.save();
  ctx.translate(e.x, e.y);
  const slowed = G.time < e.slowUntil && e.shield <= 0;
  ctx.shadowColor = e.color; ctx.shadowBlur = 9;
  ctx.fillStyle = e.color;
  const wobS = 1 + Math.sin(e.wob) * 0.05;
  ctx.scale(wobS, wobS);
  if (e.type === 'grunt') {
    ctx.rotate(e.angle);
    ctx.beginPath(); ctx.arc(0, 0, e.r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2b0606';
    ctx.beginPath(); ctx.arc(4, -4, 3, 0, Math.PI * 2); ctx.arc(4, 4, 3, 0, Math.PI * 2); ctx.fill();
  } else if (e.type === 'runner') {
    ctx.rotate(e.angle);
    ctx.beginPath(); ctx.moveTo(13, 0); ctx.lineTo(-9, -9); ctx.lineTo(-4, 0); ctx.lineTo(-9, 9); ctx.closePath(); ctx.fill();
  } else if (e.type === 'swarm') {
    ctx.beginPath(); ctx.arc(0, 0, e.r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#33001f'; ctx.beginPath(); ctx.arc(2, 0, 2.6, 0, Math.PI * 2); ctx.fill();
  } else if (e.type === 'tank') {
    ctx.rotate(e.angle + Math.PI / 6);
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3;
      ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * e.r, Math.sin(a) * e.r);
    }
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#3d0a00'; ctx.beginPath(); ctx.arc(0, 0, e.r * 0.5, 0, Math.PI * 2); ctx.fill();
  } else if (e.type === 'shield') {
    ctx.rotate(e.angle);
    ctx.beginPath(); ctx.moveTo(13, 0); ctx.lineTo(-8, -10); ctx.lineTo(-11, 0); ctx.lineTo(-8, 10); ctx.closePath(); ctx.fill();
  } else if (e.type === 'boss') {
    ctx.rotate(G.time * 0.5);
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4, rr = i % 2 ? e.r * 0.72 : e.r;
      ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath(); ctx.fill();
    ctx.rotate(-G.time * 0.5);
    ctx.fillStyle = '#40000f'; ctx.beginPath(); ctx.arc(0, 0, e.r * 0.52, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffd94d'; ctx.beginPath(); ctx.arc(0, 0, e.r * 0.2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  // shield ring
  if (e.shield > 0) {
    ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(162, 155, 254, 0.85)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (e.shield / e.maxShield));
    ctx.strokeStyle = 'rgba(220, 215, 255, 0.95)'; ctx.lineWidth = 3; ctx.stroke();
  }
  if (slowed) {
    ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(165, 243, 252, 0.30)'; ctx.fill();
  }
  // hp bar
  if (e.hp < e.maxHp || e.type === 'boss') {
    const wBar = e.type === 'boss' ? 58 : e.r * 2, pct = Math.max(0, e.hp / e.maxHp);
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(e.x - wBar / 2, e.y - e.r - 10, wBar, 4.5);
    ctx.fillStyle = pct > 0.5 ? '#4ade80' : pct > 0.25 ? '#facc15' : '#f87171';
    ctx.fillRect(e.x - wBar / 2, e.y - e.r - 10, wBar * pct, 4.5);
  }
}

function drawProjectiles() {
  for (const p of G.projs) {
    ctx.save();
    if (p.trail.length > 1) {
      ctx.beginPath();
      p.trail.forEach((q, i) => i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y));
      ctx.strokeStyle = p.color; ctx.globalAlpha = 0.35; ctx.lineWidth = 2; ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.shadowColor = p.color; ctx.shadowBlur = 8;
    ctx.fillStyle = p.color;
    if (p.kind === 'mortar') {
      ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff7dd'; ctx.beginPath(); ctx.arc(p.x, p.y, 2, 0, Math.PI * 2); ctx.fill();
      // target marker
      ctx.shadowBlur = 0;
      ctx.beginPath(); ctx.arc(p.tx, p.ty, 7 + Math.sin(G.time * 14) * 1.5, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(253, 186, 116, 0.8)'; ctx.lineWidth = 1.6; ctx.stroke();
    } else if (p.kind === 'sniper') {
      ctx.beginPath(); ctx.arc(p.x, p.y, 3.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(p.x, p.y, 1.4, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.beginPath(); ctx.arc(p.x, p.y, p.kind === 'frost' ? 4 : 3, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
}

function drawFx() {
  for (const p of G.parts) {
    const a = Math.max(0, p.life / p.max);
    if (p.ring) {
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.strokeStyle = p.color; ctx.globalAlpha = a * 0.8; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.globalAlpha = 1; continue;
    }
    ctx.globalAlpha = a;
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    ctx.globalAlpha = 1;
  }
  ctx.textAlign = 'center';
  for (const f of G.floats) {
    ctx.globalAlpha = Math.min(1, f.life * 1.6);
    ctx.font = '800 ' + f.size + 'px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = f.color;
    ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = 4;
    ctx.fillText(f.text, f.x, f.y);
    ctx.shadowBlur = 0; ctx.globalAlpha = 1;
  }
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function render() {
  ctx.save();
  if (G.shake > 0) {
    const m = G.shakeMag * (G.shake / 0.55);
    ctx.translate((Math.random() - 0.5) * 2 * m, (Math.random() - 0.5) * 2 * m);
  }
  drawField();
  // placement ghost + range
  if (G.armed && G.hover && G.state === 'playing') {
    const d = TOWERS[G.armed], ok = canBuild(G.hover.c, G.hover.r) && G.gold >= d.cost;
    const gx = G.hover.c * CELL + CELL / 2, gy = G.hover.r * CELL + CELL / 2;
    drawRange(gx, gy, d.levels[0].range, ok);
    drawTowerShape({ type: G.armed, x: gx, y: gy, level: 1, angle: -Math.PI / 2, recoil: 0 }, true);
    ctx.fillStyle = ok ? 'rgba(77,232,255,0.20)' : 'rgba(255,60,100,0.25)';
    ctx.fillRect(G.hover.c * CELL + 2, G.hover.r * CELL + 2, CELL - 4, CELL - 4);
  } else if (G.hover && G.state === 'playing' && !G.armed) {
    ctx.strokeStyle = 'rgba(160, 210, 255, 0.35)'; ctx.lineWidth = 1.2;
    ctx.strokeRect(G.hover.c * CELL + 1.5, G.hover.r * CELL + 1.5, CELL - 3, CELL - 3);
  }
  if (G.selected) drawRange(G.selected.x, G.selected.y, towerStats(G.selected).range, true);
  for (const t of G.towers) drawTowerShape(t, false);
  for (const e of G.enemies) drawEnemy(e);
  drawProjectiles();
  drawFx();
  ctx.restore();
}

// ---------- Shared actions (used by mouse, keys and the test hook) ----------
function doPlace(type, c, r) {
  const d = TOWERS[type];
  if (G.state !== 'playing' || !canBuild(c, r) || G.gold < d.cost) { Snd.error(); return false; }
  G.gold -= d.cost;
  G.towers.push({ type, c, r, x: c * CELL + CELL / 2, y: r * CELL + CELL / 2, level: 1, cd: 0, angle: -Math.PI / 2, recoil: 0 });
  Snd.place();
  burst(c * CELL + CELL / 2, r * CELL + CELL / 2, d.color, 8, 80);
  selectTower(towerAt(c, r));
  refreshPanel();
  return true;
}
function doUpgrade() {
  const t = G.selected;
  if (!t || t.level >= 3) return false;
  const cost = TOWERS[t.type].up[t.level - 1];
  if (G.gold < cost) { Snd.error(); return false; }
  G.gold -= cost; t.level++;
  Snd.upgrade();
  burst(t.x, t.y, '#4ade80', 14, 110);
  refreshPanel();
  return true;
}
function doSell() {
  const t = G.selected;
  if (!t) return false;
  const refund = Math.floor(towerInvested(t) * 0.7);
  G.gold += refund;
  addFloat(t.x, t.y - 24, '+' + refund + ' REFUND', '#ffd94d', 12);
  G.towers = G.towers.filter(x => x !== t);
  Snd.coin();
  selectTower(null);
  refreshPanel();
  return true;
}
function selectTower(t) {
  G.selected = t;
  refreshPanel();
}
function armType(type) {
  if (G.state !== 'playing') return;
  G.armed = G.armed === type ? null : type;
  if (G.armed) selectTower(null);
  refreshPanel();
}

// ---------- Panel / HUD refresh ----------
const hudCache = {};
function setText(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } }
function refreshHUD() {
  setText('hudGold', String(G.gold));
  setText('hudLives', String(G.lives));
  setText('hudWave', Math.max(1, G.wave) + ' / ' + TOTAL_WAVES);
  const foes = G.enemies.length + G.spawnQueue.length;
  setText('hudFoes', String(foes));
  // call timer / phase line
  if (G.state === 'playing' && G.phase === 'build' && G.wave > 0) setText('callTimer', 'auto in ' + Math.ceil(G.buildTimer) + 's');
  else if (G.state === 'playing' && G.phase === 'combat') setText('callTimer', foes + ' left');
  else setText('callTimer', '');
}
function refreshPanel() {
  // wave box
  const phaseEl = $('wavePhase'), prevEl = $('nextPreview'), callBtn = $('btnCall');
  if (G.state === 'menu') {
    phaseEl.textContent = 'STANDBY';
    prevEl.textContent = 'Press DEPLOY DEFENSE to begin.';
    callBtn.disabled = true; callBtn.textContent = 'CALL WAVE';
  } else if (G.state === 'won' || G.state === 'lost') {
    phaseEl.textContent = G.state === 'won' ? 'VICTORY' : 'OVERRUN';
    prevEl.textContent = 'Run complete. Play again from the end screen.';
    callBtn.disabled = true; callBtn.textContent = 'CALL WAVE';
  } else if (G.phase === 'build') {
    phaseEl.textContent = 'PREP — WAVE ' + (G.wave + 1);
    prevEl.textContent = wavePreviewText(G.wave + 1);
    callBtn.disabled = false;
    callBtn.textContent = G.wave === 0 ? 'CALL WAVE 1' : 'CALL WAVE ' + (G.wave + 1) + '  (+' + Math.floor(G.buildTimer) + 'G EARLY BONUS)';
  } else {
    phaseEl.textContent = 'WAVE ' + G.wave + ' — COMBAT';
    prevEl.textContent = G.wave < TOTAL_WAVES ? wavePreviewText(G.wave + 1) : 'Final wave. Hold the line.';
    callBtn.disabled = true; callBtn.textContent = 'WAVE IN PROGRESS';
  }
  // build cards
  document.querySelectorAll('.card').forEach(card => {
    const type = card.dataset.type;
    card.classList.toggle('armed', G.armed === type);
    card.classList.toggle('cant', G.gold < TOWERS[type].cost);
  });
  // selected tower box
  const t = G.selected;
  $('selEmpty').classList.toggle('hidden', !!t);
  $('selInfo').classList.toggle('hidden', !t);
  if (t) {
    const d = TOWERS[t.type], st = towerStats(t);
    $('selName').textContent = d.name;
    $('selName').style.color = d.color;
    $('selLevel').textContent = 'LV ' + t.level + (t.level >= 3 ? ' — MAX' : '');
    let rows = '<b>DMG</b> ' + st.dmg + ' &nbsp;<b>RANGE</b> ' + st.range + ' &nbsp;<b>RATE</b> ' + st.rate + '/s';
    if (st.slow) rows += '<br><b>SLOW</b> ' + Math.round(st.slow * 100) + '% for ' + st.slowDur + 's';
    if (st.splash) rows += '<br><b>SPLASH</b> ' + st.splash + 'px radius';
    if (t.level < 3) {
      const nx = d.levels[t.level];
      rows += '<br>Next: DMG ' + nx.dmg + ' &middot; RNG ' + nx.range + ' &middot; RATE ' + nx.rate + '/s';
    }
    rows += '<br><b>INVESTED</b> ' + towerInvested(t) + ' G';
    $('selStats').innerHTML = rows;
    const upBtn = $('btnUpgrade');
    if (t.level >= 3) { upBtn.disabled = true; upBtn.textContent = 'MAX LEVEL'; }
    else {
      const cost = d.up[t.level - 1];
      upBtn.disabled = G.gold < cost;
      upBtn.textContent = 'UPGRADE TO LV ' + (t.level + 1) + ' — ' + cost + ' G';
    }
    $('btnSell').textContent = 'SELL — ' + Math.floor(towerInvested(t) * 0.7) + ' G REFUND';
  }
  refreshHUD();
}

// ---------- Flow control ----------
function startRun() {
  resetGame();
  G.state = 'playing';
  $('menuOverlay').classList.add('hidden');
  $('endOverlay').classList.add('hidden');
  $('pauseOverlay').classList.add('hidden');
  refreshPanel();
}
function toMenu() {
  resetGame();
  G.state = 'menu';
  $('menuOverlay').classList.remove('hidden');
  $('endOverlay').classList.add('hidden');
  $('pauseOverlay').classList.add('hidden');
  refreshPanel();
}
function togglePause() {
  if (G.state === 'playing') { G.state = 'paused'; $('pauseOverlay').classList.remove('hidden'); }
  else if (G.state === 'paused') { G.state = 'playing'; $('pauseOverlay').classList.add('hidden'); }
  $('btnPause').classList.toggle('active', G.state === 'paused');
}
function syncSpeedBtn() { $('btnSpeed').innerHTML = G.speed + '&times;'; $('btnSpeed').classList.toggle('active', G.speed !== 1); }
function toggleSpeed() { G.speed = G.speed === 1 ? 2 : 1; syncSpeedBtn(); }
function toggleMute() {
  Snd.muted = !Snd.muted;
  $('btnMute').textContent = Snd.muted ? 'SOUND OFF' : 'SOUND ON';
  $('btnMute').classList.toggle('active', Snd.muted);
}

// ---------- Input ----------
function canvasPos(evt) {
  const rect = cv.getBoundingClientRect();
  return {
    x: (evt.clientX - rect.left) * (cv.width / rect.width),
    y: (evt.clientY - rect.top) * (cv.height / rect.height),
  };
}
cv.addEventListener('mousemove', evt => {
  const p = canvasPos(evt);
  G.mouse = { x: p.x, y: p.y, in: true };
  G.hover = { c: Math.floor(p.x / CELL), r: Math.floor(p.y / CELL) };
  // tooltip for placed towers
  const tip = $('tip');
  const t = (G.hover.c >= 0 && G.hover.r >= 0) ? towerAt(G.hover.c, G.hover.r) : null;
  if (t && !G.armed) {
    const d = TOWERS[t.type], st = towerStats(t);
    tip.innerHTML = '<b style="color:' + d.color + '">' + d.name + ' — LV ' + t.level + '</b><br>' +
      'DMG ' + st.dmg + ' &middot; RNG ' + st.range + ' &middot; RATE ' + st.rate + '/s<br>' + d.desc;
    tip.style.display = 'block';
    tip.style.left = Math.min(940, p.x + 16) + 'px';
    tip.style.top = Math.max(4, p.y - 10) + 'px';
  } else tip.style.display = 'none';
});
cv.addEventListener('mouseleave', () => { G.hover = null; G.mouse.in = false; $('tip').style.display = 'none'; });
cv.addEventListener('click', evt => {
  Snd.init();
  if (G.state !== 'playing' || !G.hover) return;
  const { c, r } = G.hover;
  if (G.armed) {
    if (doPlace(G.armed, c, r)) {
      if (G.gold < TOWERS[G.armed].cost) G.armed = null;
      refreshPanel();
    }
  } else {
    selectTower(towerAt(c, r));
  }
});
cv.addEventListener('contextmenu', evt => {
  evt.preventDefault();
  G.armed = null; selectTower(null); refreshPanel();
});
document.querySelectorAll('.card').forEach(card => {
  card.addEventListener('click', () => { Snd.init(); armType(card.dataset.type); });
});
$('btnCall').addEventListener('click', () => { Snd.init(); startWave(); });
$('btnStart').addEventListener('click', () => { Snd.init(); startRun(); });
$('btnAgain').addEventListener('click', () => { Snd.init(); startRun(); });
$('btnRestart').addEventListener('click', () => { if (G.state !== 'menu') startRun(); });
$('btnRestart2').addEventListener('click', () => startRun());
$('btnResume').addEventListener('click', () => togglePause());
$('btnMenu2').addEventListener('click', () => toMenu());
$('btnMenu3').addEventListener('click', () => toMenu());
$('btnPause').addEventListener('click', () => togglePause());
$('btnSpeed').addEventListener('click', () => toggleSpeed());
$('btnMute').addEventListener('click', () => { Snd.init(); toggleMute(); });
$('btnUpgrade').addEventListener('click', () => doUpgrade());
$('btnSell').addEventListener('click', () => doSell());
window.addEventListener('pointerdown', () => Snd.init(), { once: true });
window.addEventListener('keydown', evt => {
  if (evt.repeat) return;
  const k = evt.key.toLowerCase();
  if (k === '1') armType('blaster');
  else if (k === '2') armType('frost');
  else if (k === '3') armType('sniper');
  else if (k === '4') armType('mortar');
  else if (k === 'escape') {
    if (G.state === 'paused') togglePause();
    else { G.armed = null; selectTower(null); refreshPanel(); }
  }
  else if (k === ' ') { evt.preventDefault(); if (G.state === 'playing' && G.phase === 'build') startWave(); }
  else if (k === 'p') togglePause();
  else if (k === 'f') toggleSpeed();
  else if (k === 'm') { Snd.init(); toggleMute(); }
});

// ---------- Main loop ----------
let lastTs = 0;
function loop(ts) {
  requestAnimationFrame(loop);
  const rawDt = Math.min(0.05, (ts - lastTs) / 1000 || 0);
  lastTs = ts;
  if (G.state !== 'paused') update(rawDt * (G.state === 'playing' ? G.speed : 1));
  render();
  refreshHUD();
  // keep the early-bonus label / timers live without a full panel rebuild
  if (G.state === 'playing' && G.phase === 'build' && G.wave > 0) {
    const cb = $('btnCall');
    const label = 'CALL WAVE ' + (G.wave + 1) + '  (+' + Math.max(0, Math.floor(G.buildTimer)) + 'G EARLY BONUS)';
    if (cb.textContent !== label) cb.textContent = label;
  }
}
resetGame();
refreshPanel();
syncSpeedBtn();
requestAnimationFrame(loop);

// ---------- Test hook (only active with ?test=1; the game never depends on it) ----------
if (new URLSearchParams(location.search).has('test')) {
  window.NBTD = {
    G, TOWERS, ENEMIES, WAVES,
    start: startRun, menu: toMenu, callWave: startWave,
    place: doPlace, upgrade: doUpgrade, sell: doSell,
    select: t => selectTower(t), towerAt,
    setSpeed(n) { G.speed = n; syncSpeedBtn(); },
    pause: togglePause,
    winNow() { G.spawnQueue = []; G.enemies = []; G.wave = TOTAL_WAVES; G.phase = 'combat'; },
  };
}
