/* ============================================================
   界痕·零式 / RIFT ZERO  —  赛璐璐动漫渲染引擎
   分层骨骼关键帧动画 / 武器刀光轨迹 / 主题视差场景 / 立绘 / 特效
   ============================================================ */
window.RZ = window.RZ || {};

(function (RZ) {
  'use strict';

  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOut = t => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
  const easeInOut = t => { t = clamp(t, 0, 1); return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; };
  const easeBack = (t, s) => {
    t = clamp(t, 0, 1); s = s == null ? 1.55 : s;
    const q = t - 1;
    return 1 + (s + 1) * q * q * q + s * q * q;
  };
  function hash(n) { const s = Math.sin(n * 127.1 + 19.19) * 43758.5453; return s - Math.floor(s); }

  /* ---------------- 颜色工具（带缓存） ---------------- */
  const _rgbCache = Object.create(null);
  function hexToRgb(h) {
    if (typeof h !== 'string' || !h) return [255, 255, 255];
    const cached = _rgbCache[h];
    if (cached) return cached;
    let c;
    if (h[0] === '#') {
      let s = h.slice(1);
      if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
      const n = parseInt(s, 16);
      c = isNaN(n) ? [255, 255, 255] : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    } else {
      const m = h.match(/rgba?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*[, ]\s*([\d.]+)/i);
      c = m ? [+m[1], +m[2], +m[3]] : [255, 255, 255];
    }
    _rgbCache[h] = c;
    return c;
  }
  function rgba(h, a) {
    const c = hexToRgb(h);
    return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + clamp(a, 0, 1) + ')';
  }
  function shade(h, n) {
    const c = hexToRgb(h).map(v => clamp(Math.round(v + n), 0, 255));
    return 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')';
  }
  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    if (ctx.roundRect) { ctx.roundRect(x, y, w, h, r); return; }
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  /* ============================================================
     关键帧姿态表
     字段：hipY 重心高度 / tilt 躯干倾角 / headTilt 头部补偿
           ltB,lkB 后腿大腿角与膝相对角；ltF,lkF 前腿
           auB,efB 后臂上臂角与肘相对角；auF,efF 前臂
           cape 披风惯性 / glow 武器辉光 / swing 挥击进度 / squash 压缩
     角度约定：0 向下，+PI/2 朝前水平，±PI 朝上
     ============================================================ */
  const P = (hipY, tilt, headTilt, ltB, lkB, ltF, lkF, auB, efB, auF, efF, ex) =>
    Object.assign({
      hipY, tilt, headTilt, ltB, lkB, ltF, lkF, auB, efB, auF, efF,
      cape: 0, glow: 0, swing: 0, squash: 0, spin: 0, crouch: 0, weapon: 0
    }, ex || {});

  const IDLE_K = [
    P(-48, 0.015, -0.01, 0.10, -0.18, -0.12, -0.16, 0.24, 0.42, -0.22, 0.52, { cape: -0.08 }),
    P(-47.1, -0.02, 0.025, 0.13, -0.24, -0.09, -0.22, 0.19, 0.38, -0.17, 0.48, { cape: 0.10 }),
    P(-46.4, 0.025, -0.015, 0.11, -0.26, -0.14, -0.13, 0.27, 0.46, -0.27, 0.56, { cape: 0.14 }),
    P(-47.4, 0.005, 0.0, 0.10, -0.19, -0.12, -0.16, 0.24, 0.42, -0.22, 0.52, { cape: -0.06 })
  ];
  const RUN_K = [
    P(-45, 0.20, -0.10, -0.62, -0.85, 0.56, -0.32, -0.55, 1.05, 0.72, 1.10, { cape: 0.55, squash: 0.18 }),
    P(-48, 0.22, -0.12, -0.05, -0.55, 0.12, -0.95, -0.12, 0.95, 0.28, 1.00, { cape: 0.38 }),
    P(-45, 0.20, -0.10, 0.56, -0.32, -0.62, -0.85, 0.72, 1.10, -0.55, 1.05, { cape: 0.55, squash: 0.18 }),
    P(-48, 0.22, -0.12, 0.12, -0.95, -0.05, -0.55, 0.28, 1.00, -0.12, 0.95, { cape: 0.38 })
  ];
  const JUMP_K = [
    P(-50, -0.13, 0.06, 0.30, -1.25, -0.45, -1.20, -1.25, 0.55, -1.60, 0.45, { cape: 0.85 }),
    P(-47, 0.02, 0, 0.05, -0.80, -0.15, -0.85, -0.55, 0.75, -0.90, 0.70, { cape: 0.45 }),
    P(-48, 0.16, -0.07, -0.25, -0.45, 0.32, -0.60, 0.55, 0.65, 0.80, 0.60, { cape: -0.25, squash: 0.10 })
  ];
  const CROUCH_K = [
    P(-31, 0.22, -0.14, 0.92, -1.42, -0.62, -1.36, 0.75, 1.05, -0.72, 1.15, { crouch: 1, cape: 0.30, squash: 0.16 }),
    P(-30.2, 0.24, -0.13, 0.95, -1.46, -0.64, -1.38, 0.78, 1.08, -0.75, 1.18, { crouch: 1, cape: 0.34, squash: 0.16 })
  ];
  const GUARD_K = [
    P(-43, -0.12, 0.08, 0.44, -0.70, -0.46, -0.72, 0.95, 1.35, 1.05, 1.50, { cape: -0.20, glow: 0.50, squash: 0.08 }),
    P(-42, -0.17, 0.11, 0.48, -0.74, -0.50, -0.76, 1.02, 1.40, 1.12, 1.55, { cape: -0.26, glow: 0.62, squash: 0.12 })
  ];
  const HIT_K = [
    P(-46, -0.42, -0.30, -0.22, -0.35, 0.34, -0.50, -1.30, 0.25, -1.55, 0.30, { cape: -0.85 }),
    P(-44, -0.30, -0.22, -0.12, -0.48, 0.22, -0.62, -1.05, 0.45, -1.25, 0.42, { cape: -0.55, squash: 0.10 }),
    P(-47, -0.12, -0.08, 0.05, -0.30, -0.05, -0.35, 0.10, 0.55, -0.15, 0.60, { cape: -0.15 })
  ];
  const STUN_K = [
    P(-45, -0.26, -0.34, 0.16, -0.45, -0.18, -0.40, -0.95, 0.40, -1.10, 0.35, { cape: -0.30, squash: 0.10 }),
    P(-44, 0.16, -0.48, 0.20, -0.50, -0.22, -0.45, -0.60, 0.55, -0.75, 0.50, { cape: 0.25, squash: 0.12 }),
    P(-45, -0.26, -0.30, 0.16, -0.45, -0.18, -0.40, -1.00, 0.40, -1.15, 0.35, { cape: -0.30, squash: 0.10 })
  ];
  const DOWN_K = [
    P(-20, -0.95, -0.35, 0.70, -1.05, -0.35, -0.95, -2.10, 0.30, -2.35, 0.25, { spin: -1.25, cape: -0.40 }),
    P(-16, -1.18, -0.30, 0.85, -1.15, -0.45, -1.00, -2.30, 0.20, -2.50, 0.20, { spin: -1.48, cape: -0.20, squash: 0.14 }),
    P(-17, -1.15, -0.28, 0.82, -1.12, -0.42, -0.98, -2.25, 0.22, -2.45, 0.22, { spin: -1.46, cape: -0.15 })
  ];
  const KO_K = [
    P(-44, -0.55, -0.40, -0.30, -0.70, 0.38, -0.80, -1.80, 0.30, -2.00, 0.25, { cape: -0.90 }),
    P(-22, -1.05, -0.30, 0.55, -1.10, -0.40, -0.95, -2.20, 0.20, -2.40, 0.18, { spin: -1.35, cape: -0.50 }),
    P(-15, -1.30, -0.20, 0.88, -1.20, -0.50, -1.05, -2.35, 0.15, -2.50, 0.15, { spin: -1.55, cape: -0.15, squash: 0.18 })
  ];
  const WIN_K = [
    P(-48, -0.05, -0.04, 0.14, -0.22, -0.16, -0.20, 0.30, 0.40, -2.65, -0.15, { cape: 0.25, glow: 0.55 }),
    P(-49, -0.08, -0.06, 0.16, -0.24, -0.18, -0.22, 0.32, 0.42, -2.78, -0.10, { cape: 0.35, glow: 0.70 })
  ];

  /* ---- 动作关键帧：预备 → 蓄力 → 挥出(overshoot) → 命中 → 收招 ---- */
  const ACT_SLASH = [
    P(-47, -0.04, 0, 0.12, -0.22, -0.16, -0.20, 0.30, 0.55, -0.35, 0.70, { glow: 0.10, swing: 0.0 }),
    P(-44, -0.26, 0.08, 0.45, -0.55, -0.42, -0.45, -0.75, 0.85, -2.25, 0.55, { glow: 0.35, swing: 0.0, cape: -0.45 }),
    P(-45, 0.34, -0.18, -0.35, -0.30, 0.52, -0.38, 1.10, 0.25, 2.25, -0.10, { glow: 1.0, swing: 1.0, cape: 0.95 }),
    P(-46, 0.28, -0.14, -0.28, -0.35, 0.44, -0.42, 0.95, 0.35, 1.95, 0.15, { glow: 0.75, swing: 0.92, cape: 0.70 }),
    P(-47, 0.10, -0.05, 0.02, -0.25, -0.02, -0.28, 0.45, 0.50, 0.40, 0.65, { glow: 0.22, swing: 0.65, cape: 0.20 }),
    P(-48, 0.01, 0, 0.10, -0.18, -0.12, -0.16, 0.24, 0.42, -0.22, 0.52, { glow: 0, swing: 0.5 })
  ];
  const ACT_PUNCH = [
    P(-47, -0.04, 0, 0.12, -0.22, -0.16, -0.20, 0.30, 0.55, -0.35, 0.70, { glow: 0.10, swing: 0 }),
    P(-43, -0.34, 0.10, 0.52, -0.65, -0.48, -0.55, -1.10, 1.15, -1.65, 1.30, { glow: 0.45, swing: 0, cape: -0.55, squash: 0.12 }),
    P(-46, 0.40, -0.22, -0.42, -0.30, 0.62, -0.42, 1.05, 0.35, 2.10, -0.08, { glow: 1.0, swing: 1.0, cape: 1.05 }),
    P(-45, 0.34, -0.18, -0.36, -0.32, 0.55, -0.45, 0.90, 0.40, 2.00, 0.02, { glow: 0.85, swing: 0.95, cape: 0.80 }),
    P(-47, 0.12, -0.04, 0.05, -0.24, -0.04, -0.26, 0.40, 0.55, 0.45, 0.58, { glow: 0.25, swing: 0.55, cape: 0.22 }),
    P(-48, 0.01, 0, 0.10, -0.18, -0.12, -0.16, 0.24, 0.42, -0.22, 0.52, { glow: 0, swing: 0.45 })
  ];
  const ACT_CAST = [
    P(-47, -0.04, 0, 0.12, -0.22, -0.16, -0.20, 0.30, 0.55, -0.35, 0.70, { glow: 0.15, swing: 0 }),
    P(-49, -0.16, 0.06, 0.20, -0.35, -0.20, -0.30, -0.95, 0.95, -1.35, 1.05, { glow: 0.65, swing: 0, cape: -0.30 }),
    P(-47, 0.18, -0.08, -0.15, -0.30, 0.26, -0.35, 1.25, 0.55, 1.95, 0.10, { glow: 1.0, swing: 1.0, cape: 0.55 }),
    P(-47, 0.14, -0.06, -0.12, -0.30, 0.22, -0.34, 1.18, 0.60, 1.85, 0.15, { glow: 0.90, swing: 0.95, cape: 0.42 }),
    P(-48, 0.03, 0, 0.06, -0.24, -0.06, -0.24, 0.55, 0.65, 0.30, 0.70, { glow: 0.35, swing: 0.55, cape: 0.12 }),
    P(-48, 0.01, 0, 0.10, -0.18, -0.12, -0.16, 0.24, 0.42, -0.22, 0.52, { glow: 0, swing: 0.45 })
  ];
  const ACT_UPPER = [
    P(-47, -0.04, 0, 0.12, -0.22, -0.16, -0.20, 0.30, 0.55, -0.35, 0.70, { glow: 0.10, swing: 0 }),
    P(-34, 0.30, -0.14, 0.95, -1.45, -0.68, -1.35, 0.65, 1.10, 0.45, 1.15, { glow: 0.50, swing: 0, crouch: 1, squash: 0.30, cape: 0.30 }),
    P(-52, -0.24, 0.12, 0.25, -0.60, -0.40, -0.95, -0.85, 0.40, -2.70, -0.10, { glow: 1.0, swing: 1.0, cape: -0.75 }),
    P(-50, -0.16, 0.08, 0.20, -0.55, -0.35, -0.85, -0.65, 0.45, -2.50, 0.05, { glow: 0.80, swing: 0.92, cape: -0.55 }),
    P(-48, 0.06, -0.02, 0.10, -0.25, -0.10, -0.25, 0.35, 0.50, -0.20, 0.60, { glow: 0.25, swing: 0.55, cape: 0.10 }),
    P(-48, 0.01, 0, 0.10, -0.18, -0.12, -0.16, 0.24, 0.42, -0.22, 0.52, { glow: 0, swing: 0.45 })
  ];
  const ACT_SHIELD = [
    P(-47, -0.04, 0, 0.12, -0.22, -0.16, -0.20, 0.30, 0.55, -0.35, 0.70, { glow: 0.10, swing: 0 }),
    P(-42, -0.28, 0.10, 0.50, -0.70, -0.45, -0.70, 1.10, 1.30, 0.65, 1.45, { glow: 0.50, swing: 0, crouch: 0.6, squash: 0.16, cape: -0.45 }),
    P(-46, 0.36, -0.18, -0.38, -0.32, 0.58, -0.40, 0.90, 0.20, 1.95, 0.05, { glow: 1.0, swing: 1.0, cape: 0.90 }),
    P(-45, 0.30, -0.14, -0.30, -0.35, 0.48, -0.45, 0.85, 0.30, 1.85, 0.10, { glow: 0.80, swing: 0.92, cape: 0.65 }),
    P(-47, 0.08, -0.03, 0.04, -0.24, -0.02, -0.26, 0.45, 0.55, 0.35, 0.65, { glow: 0.25, swing: 0.55, cape: 0.15 }),
    P(-48, 0.01, 0, 0.10, -0.18, -0.12, -0.16, 0.24, 0.42, -0.22, 0.52, { glow: 0, swing: 0.45 })
  ];
  const ACT_ULT = [
    P(-47, -0.06, 0, 0.14, -0.24, -0.16, -0.22, -0.80, 1.10, -1.05, 1.20, { glow: 0.65, swing: 0, cape: -0.35 }),
    P(-42, -0.32, 0.12, 0.52, -0.70, -0.48, -0.65, -1.35, 0.75, -2.15, 0.60, { glow: 1.0, swing: 0, squash: 0.20, cape: -0.70 }),
    P(-50, 0.38, -0.22, -0.45, -0.35, 0.65, -0.45, 1.35, 0.15, 2.35, -0.12, { glow: 1.4, swing: 1.0, cape: 1.25 }),
    P(-48, 0.26, -0.14, -0.32, -0.40, 0.50, -0.50, 1.05, 0.35, 2.05, 0.10, { glow: 1.1, swing: 0.92, cape: 0.85 }),
    P(-47, 0.04, -0.02, 0.05, -0.25, -0.05, -0.28, 0.35, 0.55, 0.15, 0.60, { glow: 0.45, swing: 0.55, cape: 0.20 }),
    P(-48, 0.01, 0, 0.10, -0.18, -0.12, -0.16, 0.24, 0.42, -0.22, 0.52, { glow: 0.2, swing: 0.45 })
  ];
  const ACT_KEYS = [0, 0.30, 0.47, 0.62, 0.84, 1.0];

  const POSE_TABLES = {
    idle: IDLE_K, run: RUN_K, jump: JUMP_K, crouch: CROUCH_K, guard: GUARD_K,
    hit: HIT_K, stun: STUN_K, down: DOWN_K, ko: KO_K, win: WIN_K
  };

  function sampleKeys(keys, phase, loop, overshoot) {
    const n = keys.length;
    let ph = loop ? ((phase % 1) + 1) % 1 : clamp(phase, 0, 1);
    let i = 0;
    while (i < n - 2 && ph > keys[i + 1].t) i++;
    const a = keys[i], b = keys[i + 1];
    const span = Math.max(0.0001, b.t - a.t);
    let u = clamp((ph - a.t) / span, 0, 1);
    u = overshoot && i === 1 ? easeBack(u, 1.45) : (loop ? easeInOut(u) : easeOut(u));
    const p = {};
    for (const k in a) {
      if (k === 't') continue;
      p[k] = typeof a[k] === 'number' ? lerp(a[k], b[k], u) : a[k];
    }
    return p;
  }
  function tagKeys(arr, ts) { for (let i = 0; i < arr.length; i++) arr[i].t = ts[i]; return arr; }
  tagKeys(ACT_SLASH, ACT_KEYS); tagKeys(ACT_PUNCH, ACT_KEYS); tagKeys(ACT_CAST, ACT_KEYS);
  tagKeys(ACT_UPPER, ACT_KEYS); tagKeys(ACT_SHIELD, ACT_KEYS); tagKeys(ACT_ULT, ACT_KEYS);
  [IDLE_K, RUN_K, JUMP_K, CROUCH_K, GUARD_K, HIT_K, STUN_K, DOWN_K, KO_K, WIN_K].forEach((k, idx) =>
    tagKeys(k, k.map((_, i) => i / k.length)));

  function chooseActionTable(f, A) {
    if ((A.type === 'ult') || (A.kind || '').indexOf('ult_') === 0) return ACT_ULT;
    const kind = A.kind || '';
    if (kind === 'uppercut') return ACT_UPPER;
    if (kind === 'projectile' || kind === 'thunder_pillar' || kind === 'chain' || f.char.weapon === 'rings') return ACT_CAST;
    if (f.char.weapon === 'shield' || kind === 'shield_charge' || kind === 'shield_bash') return ACT_SHIELD;
    if (f.char.weapon === 'gauntlet' || kind === 'charge_punch' || A.sfx === 'punch' || A.sfx === 'impact') return ACT_PUNCH;
    return ACT_SLASH;
  }

  function getPose(f, t) {
    const st = f.state || 'idle';
    const fr = f.stateFrame || 0;
    const uid = f.uid || 1;
    let pose;

    if (st === 'attack' || st === 'skill' || st === 'ult') {
      const A = f.currentAction || {};
      const su = A.startup || 6, ac = A.active || 6, rc = A.recovery || 14;
      const total = su + ac + rc;
      const keys = chooseActionTable(f, A);
      // 关键帧 0..0.30 预备 / 0.30..0.47 挥出 / 0.47..0.62 命中 / 0.62..1 收招
      let ph;
      if (fr < su) ph = 0.30 * (fr / Math.max(1, su));
      else if (fr < su + ac) ph = 0.30 + 0.32 * ((fr - su) / Math.max(1, ac));
      else ph = 0.62 + 0.38 * clamp((fr - su - ac) / Math.max(1, rc), 0, 1);
      pose = sampleKeys(keys, ph, false, true);
      // 奥义连打：以短周期叠加冲刺感
      if (st === 'ult') {
        const beat = Math.sin(fr * 0.65) * 0.06;
        pose.tilt += beat;
        pose.glow = Math.max(pose.glow, 0.65 + beat);
      }
      pose.cape += Math.abs(f.vx || 0) * 0.025;
    } else {
      const table = POSE_TABLES[st] || IDLE_K;
      let ph;
      if (st === 'idle' || st === 'win') ph = (t * 0.028 + uid * 0.27) % 1;
      else if (st === 'run') ph = (t * (0.13 + Math.min(0.09, Math.abs(f.vx || 0) * 0.011)) + uid * 0.13) % 1;
      else if (st === 'jump') ph = f.vy < -3 ? 0.05 : (f.vy > 4 ? 0.92 : 0.50);
      else if (st === 'crouch' || st === 'guard') ph = (t * 0.035 + uid * 0.3) % 1;
      else if (st === 'stun') ph = (t * 0.09 + uid * 0.2) % 1;
      else ph = clamp(fr / (st === 'ko' ? 34 : 26), 0, 1);
      pose = sampleKeys(table, ph, true, false);
      if (st === 'guard' && f.guardFlash > 0) {
        pose.tilt -= 0.10 * (f.guardFlash / 12);
        pose.hipY += 2 * (f.guardFlash / 12);
      }
      if (st === 'run') pose.cape += Math.min(0.6, Math.abs(f.vx || 0) * 0.035);
    }

    // 落地压缩：由空中转地面的前 9 帧
    const cache = Art._land || (Art._land = Object.create(null));
    let L = cache[uid];
    if (!L) L = cache[uid] = { air: false, landT: -999 };
    if (!f.onGround) L.air = true;
    else if (L.air) { L.air = false; L.landT = t; }
    const since = t - L.landT;
    if (since >= 0 && since < 10) {
      const k = (1 - since / 10) * (1 - since / 10);
      pose.squash = Math.max(pose.squash, 0.30 * k);
      pose.hipY += 4 * k;
      pose.lkB -= 0.28 * k; pose.lkF -= 0.28 * k;
    }
    return pose;
  }

  /* ============================================================
     赛璐璐绘制原语（Q 版斗士重制）
     ============================================================ */
  // 角色配色：明亮饱和的手游赛璐璐色板（按 id 覆写，缺省由角色字段推导）
  const LOOKS = {
    rin: {
      hair: '#f7fbff', hairS: '#c2e3f8', hairD: '#7fb4e0', skin: '#ffe9dc', skinS: '#f2bfa8',
      coat: '#f8fcff', coatS: '#c5e1f5', coatHi: '#ffffff', suit: '#2b8ce6', suitS: '#1858a8',
      accent: '#8cebff', glow: '#66dcff', metal: '#cfeaff', metalS: '#6ea9dc', ink: '#123a5e',
      eye: '#1f8cff', eyeHi: '#b8f2ff', mouth: '#a84a5c', blush: '#ffa2b8',
      legs: '#2378d4', legsS: '#154a94', greave: '#d6efff', greaveS: '#7fb4e2',
      boot: '#3188e2', bootS: '#1a57a2', upper: '#f8fcff', upperS: '#c5e1f5',
      fore: '#2f8ce8', foreS: '#1b5aaa', glove: '#bfe4ff', gloveS: '#6ea9dc',
      cape: '#2c84de', capeS: '#1a56a0', lining: '#a6e6ff'
    },
    rengai: {
      hair: '#d93a2a', hairS: '#8f1f1c', hairD: '#561214', skin: '#f3c8a6', skinS: '#cf916d',
      coat: '#e23c22', coatS: '#94221a', coatHi: '#ff8a56', suit: '#3b2d3a', suitS: '#221a26',
      accent: '#ffc44d', glow: '#ff9440', metal: '#6c585a', metalS: '#3a2c30', ink: '#2b1010',
      eye: '#ff7d1e', eyeHi: '#ffd36a', mouth: '#7c2a26', blush: '#ff8f76',
      legs: '#3b2a32', legsS: '#20161b', greave: '#604a4a', greaveS: '#382a2c',
      boot: '#d83a22', bootS: '#801d15', upper: '#e23c22', upperS: '#94221a',
      fore: '#4a3638', foreS: '#2b1e22', glove: '#33262a', gloveS: '#1a1216',
      cape: '#8f2018', capeS: '#561010', lining: '#ffb347'
    },
    yalan: {
      hair: '#cfaeff', hairS: '#9673e6', hairD: '#5e3aac', skin: '#fce8e0', skinS: '#e5b8ab',
      coat: '#8c4cea', coatS: '#5a2cb0', coatHi: '#d0a8ff', suit: '#f3ebff', suitS: '#c6b4e4',
      accent: '#f2e2ff', glow: '#cf9bff', metal: '#f6f1ff', metalS: '#b3a3d8', ink: '#241243',
      eye: '#a55cff', eyeHi: '#f0dcff', mouth: '#b05268', blush: '#ffa2c0',
      legs: '#3a2170', legsS: '#221244', greave: '#e9ddff', greaveS: '#a794d2',
      boot: '#6a3cc0', bootS: '#3d2182', upper: '#8c4cea', upperS: '#5a2cb0',
      fore: '#f3ebff', foreS: '#c6b4e4', glove: '#f3ebff', gloveS: '#c6b4e4',
      cape: '#3c1f80', capeS: '#22104e', lining: '#e6d2ff'
    },
    zero: {
      hair: '#f0f5fc', hairS: '#bfcfe4', hairD: '#8298bb', skin: '#f6d6ba', skinS: '#d6a583',
      coat: '#3e6fb8', coatS: '#274a86', coatHi: '#7fb0f2', suit: '#1f3252', suitS: '#131f36',
      accent: '#ffd45c', glow: '#ffe07a', metal: '#f0f4fb', metalS: '#9db1cc', ink: '#0e2140',
      eye: '#ffb81f', eyeHi: '#fff0a8', mouth: '#a8514e', blush: '#ffa48c',
      legs: '#1f3252', legsS: '#121d33', greave: '#d3dff0', greaveS: '#7f95b4',
      boot: '#3562a8', bootS: '#1e3a6e', upper: '#3e74c4', upperS: '#274a86',
      fore: '#c7d6ea', foreS: '#7f95b4', glove: '#eef2f9', gloveS: '#9db1cc',
      cape: '#28518f', capeS: '#16305c', lining: '#ffd45c'
    },
    wisp: {
      hair: '#45d9c1', hairS: '#1f9a90', hairD: '#0f6a6c', skin: '#d6f7ee', skinS: '#9bd8cc',
      coat: '#2f948a', coatS: '#185c5a', coatHi: '#72e0cd', suit: '#143c3e', suitS: '#0c2528',
      accent: '#9cffe8', glow: '#5fffd8', metal: '#c2f0e8', metalS: '#66a8a0', ink: '#0b3a3a',
      eye: '#2fffd2', eyeHi: '#e0fff8', mouth: '#2f6a6a', blush: '#7fe8d8',
      legs: '#143c3e', legsS: '#0a2426', greave: '#226466', greaveS: '#123c40',
      boot: '#0f3038', bootS: '#081c22', upper: '#2f948a', upperS: '#185c5a',
      fore: '#1c5456', foreS: '#0f3336', glove: '#bfeee6', gloveS: '#6aa8a0',
      cape: '#1d5c60', capeS: '#0d3438', lining: '#7dffe4'
    },
    puppet: {
      hair: '#f0e2ff', hairS: '#b898e6', hairD: '#7c58b8', skin: '#e9dcf8', skinS: '#bba4dc',
      coat: '#7a3fd0', coatS: '#4a2490', coatHi: '#b98cff', suit: '#2a1a4e', suitS: '#180e30',
      accent: '#e2c8ff', glow: '#c78cff', metal: '#d8c8f0', metalS: '#8a70b0', ink: '#1e0f3c',
      eye: '#c77dff', eyeHi: '#f2e2ff', mouth: '#7a4a8a', blush: '#d8a8ff',
      legs: '#2a1a4e', legsS: '#160d2c', greave: '#5a34a8', greaveS: '#37206e',
      boot: '#3a2080', bootS: '#22124e', upper: '#7a3fd0', upperS: '#4a2490',
      fore: '#4a2a94', foreS: '#2c1860', glove: '#d8c8f0', gloveS: '#8a70b0',
      cape: '#3b1f78', capeS: '#231049', lining: '#d0b0ff'
    },
    molten: {
      hair: '#4a2418', hairS: '#2a120c', hairD: '#180a08', skin: '#d98a5a', skinS: '#a05432',
      coat: '#c2541c', coatS: '#7e2c0e', coatHi: '#ff9a4a', suit: '#2e1a14', suitS: '#1a0e0a',
      accent: '#ffd27a', glow: '#ff8a32', metal: '#6a3a26', metalS: '#3d2016', ink: '#2a0e06',
      eye: '#ffd23a', eyeHi: '#fff2b0', mouth: '#5a1e14', blush: '#ff7a3a',
      legs: '#2e1a14', legsS: '#180c08', greave: '#643422', greaveS: '#3a1c12',
      boot: '#42200f', bootS: '#24100a', upper: '#c2541c', upperS: '#7e2c0e',
      fore: '#4a2a1c', foreS: '#2a160e', glove: '#5c2e1c', gloveS: '#3a1c10',
      cape: '#5a2412', capeS: '#33120a', lining: '#ff9a3c'
    },
    shade: {
      hair: '#5a48b8', hairS: '#37297c', hairD: '#1f1750', skin: '#c8c0e8', skinS: '#958cc0',
      coat: '#3c2f86', coatS: '#231a56', coatHi: '#7a68d8', suit: '#171230', suitS: '#0d0a20',
      accent: '#c8bcff', glow: '#9a84ff', metal: '#8a80c8', metalS: '#4e4788', ink: '#0c0a24',
      eye: '#ff6fb5', eyeHi: '#ffd0e8', mouth: '#4a3a72', blush: '#9a84ff',
      legs: '#171230', legsS: '#0c091e', greave: '#43379a', greaveS: '#261e62',
      boot: '#261e62', bootS: '#130e36', upper: '#3c2f86', upperS: '#231a56',
      fore: '#261e62', foreS: '#151038', glove: '#8a80c8', gloveS: '#4e4788',
      cape: '#221a58', capeS: '#120d34', lining: '#9a84ff'
    },
    forge: {
      hair: '#c85a1a', hairS: '#7a2c0e', hairD: '#45160a', skin: '#c2703e', skinS: '#8a4422',
      coat: '#b84e1c', coatS: '#70290f', coatHi: '#ff9a4a', suit: '#2a1410', suitS: '#170a08',
      accent: '#ffe08a', glow: '#ff8a2a', metal: '#5a3020', metalS: '#32180e', ink: '#1c0a05',
      eye: '#ffe14a', eyeHi: '#fff6c0', mouth: '#3a120a', blush: '#ff7a2a',
      legs: '#2a1410', legsS: '#160a07', greave: '#5e3220', greaveS: '#35190e',
      boot: '#3a1c10', bootS: '#1e0d08', upper: '#b84e1c', upperS: '#70290f',
      fore: '#4a2618', foreS: '#2a140c', glove: '#5a2e1c', gloveS: '#341a10',
      cape: '#451c0e', capeS: '#240d06', lining: '#ff8a2a'
    },
    moon: {
      hair: '#f8f0ff', hairS: '#d2bced', hairD: '#9d80cc', skin: '#fdeae4', skinS: '#e8bfb6',
      coat: '#7a41c8', coatS: '#4c2490', coatHi: '#c69aff', suit: '#f7f1ff', suitS: '#cdbce8',
      accent: '#f6ecff', glow: '#d9a8ff', metal: '#fff6ff', metalS: '#c0aade', ink: '#2a1350',
      eye: '#c48aff', eyeHi: '#f6e8ff', mouth: '#b05268', blush: '#ffa8c2',
      legs: '#5a2e9c', legsS: '#381a66', greave: '#f7f1ff', greaveS: '#c2b0e0',
      boot: '#7a41c8', bootS: '#4a2588', upper: '#7a41c8', upperS: '#4c2490',
      fore: '#f3ecff', foreS: '#c9b6e8', glove: '#f7f1ff', gloveS: '#c2b0e0',
      cape: '#3a1a70', capeS: '#1f0e42', lining: '#e8d4ff'
    },
    abyss: {
      hair: '#8a1e66', hairS: '#53103e', hairD: '#2e0822', skin: '#f2dce8', skinS: '#c79ab8',
      coat: '#c22a76', coatS: '#7a1448', coatHi: '#ff8cc0', suit: '#2a0c24', suitS: '#170612',
      accent: '#ffd0e4', glow: '#ff4d8d', metal: '#4a2040', metalS: '#2a1026', ink: '#1e0616',
      eye: '#ff4d8d', eyeHi: '#ffd6e8', mouth: '#6a1838', blush: '#ff6aa8',
      legs: '#2a0c24', legsS: '#15050f', greave: '#6e1a4a', greaveS: '#3e0e2a',
      boot: '#4a1034', bootS: '#28081c', upper: '#c22a76', upperS: '#7a1448',
      fore: '#53103e', foreS: '#300a24', glove: '#4a2040', gloveS: '#2a1026',
      cape: '#5c0f38', capeS: '#32071e', lining: '#ff6aa8'
    }
  };
  const _lookCache = Object.create(null);
  function lookOf(c) {
    let L = _lookCache[c.id];
    if (L) return L;
    L = {
      hair: shade(c.hair, 30), hairS: shade(c.hair, 2), hairD: shade(c.hair, -30),
      skin: shade(c.skin, 10), skinS: shade(c.skin, -26),
      coat: shade(c.cloth, 30), coatS: shade(c.cloth, -8), coatHi: shade(c.cloth, 74),
      suit: shade(c.cloth2, 40), suitS: shade(c.cloth2, 4),
      accent: c.accent || '#ffffff', glow: c.color || '#ffffff',
      metal: '#e2ecf8', metalS: '#93aacb', ink: '#131b2e',
      eye: c.color || '#4fc3ff', eyeHi: shade(c.accent || '#ffffff', 24),
      mouth: '#83394a', blush: '#ff9ab2'
    };
    if (LOOKS[c.id]) Object.assign(L, LOOKS[c.id]);
    L.legs = L.legs || L.suit; L.legsS = L.legsS || shade(L.legs, -30);
    L.upper = L.upper || L.coat; L.upperS = L.upperS || L.coatS;
    L.fore = L.fore || shade(L.suit, 18); L.foreS = L.foreS || L.suitS;
    L.greave = L.greave || L.metal; L.greaveS = L.greaveS || L.metalS;
    L.boot = L.boot || L.coatS; L.bootS = L.bootS || shade(L.boot, -32);
    L.upper = L.upper || L.coat; L.upperS = L.upperS || L.coatS;
    L.glove = L.glove || L.suit; L.gloveS = L.gloveS || shade(L.glove, -32);
    L.cape = L.cape || L.coatS; L.capeS = L.capeS || shade(L.cape, -28); L.lining = L.lining || L.accent;
    return (_lookCache[c.id] = L);
  }

  // 赛璐璐分件：填充 → 硬边阴影 → 亮边 → 深色系描边（非纯黑）
  function celShape(ctx, path, base, shadow, hi, ink, lw, C) {
    const ghost = C && C.ghost;
    ctx.beginPath(); path();
    ctx.fillStyle = C ? C(base) : base; ctx.fill();
    if (ghost) return;
    if (shadow) {
      ctx.save(); ctx.clip();
      if (typeof shadow === 'function') {
        ctx.beginPath(); shadow();
        ctx.fillStyle = C ? C(shade(base, -30)) : shade(base, -30);
        ctx.fill();
      } else {
        // 字符串阴影色：沿左下边缘生成硬边赛璐璐阴影带
        ctx.strokeStyle = C ? C(shadow) : shadow;
        ctx.lineWidth = 7; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        ctx.translate(-3.2, 3.2);
        ctx.beginPath(); path(); ctx.stroke();
      }
      ctx.restore();
    }
    if (hi) {
      ctx.save();
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      if (typeof hi === 'function') {
        ctx.beginPath(); hi();
        ctx.strokeStyle = rgba('#ffffff', 0.72); ctx.lineWidth = 2;
      } else {
        ctx.beginPath(); path();
        ctx.strokeStyle = hi; ctx.lineWidth = 1.8;
      }
      ctx.stroke(); ctx.restore();
    }
    if (ink) {
      ctx.beginPath(); path();
      ctx.strokeStyle = C ? C(ink, true) : ink; ctx.lineWidth = lw || 2.2;
      ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
    }
  }

  // 锥形肢体轮廓：粗壮 Q 版比例，带硬边暗部、受光亮边与元素色饰条
  function taperedLimb(ctx, x1, y1, x2, y2, w1, w2, base, C, lw, L, accent) {
    const dx = x2 - x1, dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, wm = (w1 + w2) * 0.5;
    // 受光方向：优先朝向 +x（面朝方向）与上方
    let px = dy / len, py = -dx / len;
    if (px < -0.05) { px = -px; py = -py; }
    const path = () => {
      ctx.moveTo(x1 + nx * w1, y1 + ny * w1);
      ctx.quadraticCurveTo(mx + nx * wm * 1.02, my + ny * wm * 1.02, x2 + nx * w2, y2 + ny * w2);
      ctx.arc(x2, y2, w2, Math.atan2(ny, nx), Math.atan2(-ny, -nx), true);
      ctx.quadraticCurveTo(mx - nx * wm * 1.02, my - ny * wm * 1.02, x1 - nx * w1, y1 - ny * w1);
      ctx.arc(x1, y1, w1, Math.atan2(-ny, -nx), Math.atan2(ny, nx), true);
      ctx.closePath();
    };
    ctx.beginPath(); path();
    ctx.fillStyle = C(base); ctx.fill();
    if (C.ghost) return;
    // 背光侧硬边暗部
    ctx.beginPath();
    ctx.moveTo(x1 - px * w1 * 0.98, y1 - py * w1 * 0.98);
    ctx.quadraticCurveTo(mx - px * wm * 1.02, my - py * wm * 1.02, x2 - px * w2 * 0.98, y2 - py * w2 * 0.98);
    ctx.lineTo(x2 - px * w2 * 0.08 + dx * 0.03, y2 - py * w2 * 0.08 + dy * 0.03);
    ctx.quadraticCurveTo(mx - px * wm * 0.16, my - py * wm * 0.16, x1 - px * w1 * 0.04 + dx * 0.02, y1 - py * w1 * 0.04 + dy * 0.02);
    ctx.closePath();
    ctx.fillStyle = C(shade(base, -34)); ctx.fill();
    // 受光侧亮边
    ctx.strokeStyle = rgba(L.accent, 0.62); ctx.lineWidth = Math.max(1.4, w2 * 0.22); ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1 + px * w1 * 0.6 + dx * 0.05, y1 + py * w1 * 0.6 + dy * 0.05);
    ctx.quadraticCurveTo(mx + px * wm * 0.68, my + py * wm * 0.68, x2 + px * w2 * 0.58 - dx * 0.04, y2 + py * w2 * 0.58 - dy * 0.04);
    ctx.stroke();
    if (accent) {
      ctx.strokeStyle = C(L.accent); ctx.lineWidth = Math.max(1.2, w2 * 0.15);
      ctx.beginPath();
      ctx.moveTo(lerp(x1, x2, 0.16), lerp(y1, y2, 0.16));
      ctx.lineTo(lerp(x1, x2, 0.84), lerp(y1, y2, 0.84));
      ctx.stroke();
    }
    ctx.beginPath(); path();
    ctx.strokeStyle = C(L.ink, true); ctx.lineWidth = lw || 2.4;
    ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
  }

  function jointAt(x, y, len, ang) { return { x: x + Math.sin(ang) * len, y: y + Math.cos(ang) * len }; }

  /* ---- 骨架：Q 版比例（头身比约 1:4，肩宽约 44，四肢短粗） ---- */
  function buildSkeleton(f, pose) {
    const hip = { x: 0, y: pose.hipY };
    const torso = 33;
    const sh = { x: Math.sin(pose.tilt) * torso, y: pose.hipY - Math.cos(pose.tilt) * torso };
    const neck = { x: sh.x + Math.sin(pose.tilt * 0.8) * 3.6, y: sh.y - Math.cos(pose.tilt * 0.8) * 3.6 };
    const head = { x: neck.x + Math.sin(pose.tilt * 0.6 + pose.headTilt) * 6.5, y: neck.y - 10.6 };

    const thigh = 24, shin = 24;
    const lb = jointAt(hip.x - 5.6, hip.y + 2, thigh, pose.ltB);
    const lk = jointAt(lb.x, lb.y, shin, pose.ltB + pose.lkB);
    const lf = jointAt(hip.x + 5.6, hip.y + 2, thigh, pose.ltF);
    const fk = jointAt(lf.x, lf.y, shin, pose.ltF + pose.lkF);

    const auLen = 15.5, afLen = 14;
    const armX = 18.5;
    const ab = jointAt(sh.x - armX, sh.y + 4, auLen, pose.auB);
    const eb = jointAt(ab.x, ab.y, afLen, pose.auB + pose.efB);
    const af = jointAt(sh.x + armX, sh.y + 4, auLen, pose.auF);
    const ef = jointAt(af.x, af.y, afLen, pose.auF + pose.efF);

    const wKind = f.char.weapon;
    const swing = pose.swing || 0;
    let wAng = 0;
    if (wKind === 'twinblade' || wKind === 'claw') wAng = lerp(-0.95, 2.05, swing);
    else if (wKind === 'void') wAng = lerp(-1.05, 1.85, swing);
    else if (wKind === 'rings') wAng = lerp(-0.50, 0.35, swing);
    else if (wKind === 'shield') wAng = lerp(-0.35, 0.25, swing);
    else wAng = lerp(-0.20, 0.15, swing);

    const tipLen = wKind === 'void' ? 70 : wKind === 'shield' ? 38 : wKind === 'gauntlet' ? 32
      : wKind === 'rings' ? 20 : wKind === 'claw' ? 38 : 52;
    const tip = {
      x: ef.x + Math.sin(wAng) * tipLen,
      y: ef.y - Math.cos(wAng) * tipLen * (wKind === 'void' ? 0.7 : 1)
    };
    return { hip, sh, neck, head, lb, lk, lf, fk, ab, eb, af, ef, tip, wAng, swing };
  }

  /* ---------------- 披风 / 衣摆（二次缓动） ---------------- */
  function updateCloth(f, pose, t) {
    const uid = f.uid;
    if (uid == null || uid < 0) return { sway: pose.cape * 12, ribbon: pose.cape * 9 };
    const cache = Art._cloth || (Art._cloth = Object.create(null));
    let st = cache[uid];
    if (!st) st = cache[uid] = { sway: 0, vel: 0, ribbon: 0, rvel: 0, lastX: f.x };
    const dx = clamp((f.x || 0) - st.lastX, -22, 22);
    st.lastX = f.x || 0;
    const wind = Math.sin(t * 0.075 + uid * 1.3) * 3.2 + Math.sin(t * 0.031 + uid) * 2;
    const target = -dx * 1.35 - (f.vx || 0) * 0.85 - pose.cape * 17 + wind - pose.tilt * 14;
    st.vel = (st.vel + (target - st.sway) * 0.24) * 0.76;
    st.sway += st.vel;
    const rTarget = target * 0.75 + Math.sin(t * 0.11 + uid) * 3;
    st.rvel = (st.rvel + (rTarget - st.ribbon) * 0.30) * 0.72;
    st.ribbon += st.rvel;
    return { sway: clamp(st.sway, -42, 52), ribbon: clamp(st.ribbon, -38, 46) };
  }

  /* ---------------- 后发（披散在披风之前，随头部朝向摆动） ---------------- */
  function hairStyleOf(c) {
    switch (c.id) {
      case 'rin': return 'long';
      case 'yalan': case 'moon': return 'straight';
      case 'zero': return 'short';
      case 'rengai': case 'shade': return 'spiky';
      case 'wisp': case 'forge': case 'abyss': return 'flame';
      case 'puppet': return 'twin';
      case 'molten': return 'bald';
    }
    return c.weapon === 'rings' ? 'straight' : c.weapon === 'shield' ? 'short' : 'spiky';
  }

  function drawHairBack(ctx, sk, pose, C, c, f, t) {
    const L = lookOf(c), style = hairStyleOf(c);
    if (style === 'bald' || style === 'short') return;
    const ghost = C.ghost, uid = f.uid || 0;
    const rot = pose.tilt * 0.45 + pose.headTilt;
    const w1 = Math.sin(t * 0.07 + uid * 0.9), w2 = Math.sin(t * 0.055 + uid * 1.7 + 1.2);
    const big = c.boss ? 1.18 : 1;
    ctx.save(); ctx.translate(sk.head.x, sk.head.y); ctx.rotate(rot * 0.55 + pose.tilt * 0.25);

    if (style === 'long') {
      // 银白长发：向左后方飘散的大束发流
      const mass = () => {
        ctx.moveTo(-7, -17);
        ctx.bezierCurveTo(-22, -21, -35, -13 + w1 * 2, -45 * big, -1 + w2 * 2.5);
        ctx.quadraticCurveTo(-35, -2, -30, 1.5);
        ctx.quadraticCurveTo(-32, 12 + w1 * 2, -38, 26 + w2 * 3);
        ctx.quadraticCurveTo(-28, 20, -22, 25 + w1 * 2);
        ctx.quadraticCurveTo(-22, 33, -17, 41 + w2 * 2);
        ctx.quadraticCurveTo(-11, 27, -6, 20);
        ctx.quadraticCurveTo(-1, 29, 6, 36 + w1 * 2);
        ctx.quadraticCurveTo(8, 21, 7, 10);
        ctx.lineTo(13, -6);
        ctx.closePath();
      };
      ctx.beginPath(); mass(); ctx.fillStyle = C(L.hairS); ctx.fill();
      if (!ghost) {
        ctx.save(); ctx.beginPath(); mass(); ctx.clip();
        ctx.fillStyle = rgba(L.hairD, 0.50);
        ctx.beginPath(); ctx.moveTo(-48, -2); ctx.lineTo(-38, 32); ctx.lineTo(-8, 36); ctx.lineTo(-13, 12); ctx.lineTo(-21, -12); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = rgba('#ffffff', 0.85); ctx.lineWidth = 2.6; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-14, -14); ctx.bezierCurveTo(-26, -14, -34, -8, -41, -1 + w2 * 1.5); ctx.stroke();
        ctx.strokeStyle = rgba(L.glow, 0.85); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(-18, -8); ctx.bezierCurveTo(-27, 2, -30, 14, -34, 23 + w2 * 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-8, 12); ctx.quadraticCurveTo(-9, 22, -13, 31 + w1 * 2); ctx.stroke();
        ctx.restore();
        ctx.beginPath(); mass(); ctx.strokeStyle = C(L.ink, true); ctx.lineWidth = 2.6; ctx.lineJoin = 'round'; ctx.stroke();
        // 右侧垂落的长发束
        celShape(ctx, () => {
          ctx.moveTo(5, 0); ctx.quadraticCurveTo(12, 14, 5, 32 + w1 * 2);
          ctx.quadraticCurveTo(17, 23, 17.5, 8); ctx.quadraticCurveTo(16, -3, 10, -9); ctx.closePath();
        }, L.hair, L.hairS, null, L.ink, 2.4, C);
        ctx.strokeStyle = rgba('#ffffff', 0.8); ctx.lineWidth = 2; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(12, 2); ctx.quadraticCurveTo(14, 14, 10, 25); ctx.stroke();
      }
    } else if (style === 'straight') {
      // 长直发：垂至腰际的公主切
      const len = (c.boss ? 74 : 62) * big;
      const p = () => {
        ctx.moveTo(-15, -13);
        ctx.bezierCurveTo(-25, 0, -27 + w1 * 2, len * 0.55, -22 + w2 * 3, len);
        ctx.lineTo(-15 + w2 * 2, len - 7);
        ctx.lineTo(-8 + w2 * 2, len + 2);
        ctx.lineTo(-1 + w2 * 2, len - 6);
        ctx.lineTo(6 + w2 * 2, len + 1);
        ctx.lineTo(13 + w2 * 2, len - 8);
        ctx.quadraticCurveTo(18, len * 0.5, 15, 4);
        ctx.closePath();
      };
      ctx.beginPath(); p(); ctx.fillStyle = C(L.hairS); ctx.fill();
      if (!ghost) {
        ctx.save(); ctx.beginPath(); p(); ctx.clip();
        ctx.fillStyle = rgba(L.hairD, 0.45);
        ctx.beginPath(); ctx.moveTo(-3, -12); ctx.lineTo(0, len + 4); ctx.lineTo(-24, len + 4); ctx.lineTo(-20, 0); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = rgba('#ffffff', 0.7); ctx.lineWidth = 2.2; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-13, 2); ctx.quadraticCurveTo(-17, len * 0.45, -14 + w2, len - 9); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(9, 4); ctx.quadraticCurveTo(12, len * 0.4, 9 + w2, len - 11); ctx.stroke();
        ctx.strokeStyle = rgba(L.glow, 0.7); ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.moveTo(-6, 8); ctx.quadraticCurveTo(-7, len * 0.5, -5 + w2, len - 6); ctx.stroke();
        ctx.restore();
        ctx.beginPath(); p(); ctx.strokeStyle = C(L.ink, true); ctx.lineWidth = 2.6; ctx.lineJoin = 'round'; ctx.stroke();
      }
    } else if (style === 'twin') {
      // 双马尾
      for (let s = -1; s <= 1; s += 2) {
        const d = s < 0 ? w1 : w2;
        const p = () => {
          ctx.moveTo(s * 11, -11);
          ctx.bezierCurveTo(s * 25, -17, s * 35, -6 + d * 2, s * 33 * big, 9);
          ctx.bezierCurveTo(s * 33, 19 + d * 2, s * 27, 29, s * 31, 42 + d * 3);
          ctx.quadraticCurveTo(s * 21, 33, s * 18, 21 + d * 2);
          ctx.bezierCurveTo(s * 15, 12, s * 17, 2, s * 9, -2);
          ctx.closePath();
        };
        ctx.beginPath(); p(); ctx.fillStyle = C(L.hairS); ctx.fill();
        if (!ghost) {
          ctx.strokeStyle = rgba('#ffffff', 0.6); ctx.lineWidth = 2.2; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(s * 16, -8); ctx.quadraticCurveTo(s * 28, -2, s * 26, 24 + d * 2); ctx.stroke();
          ctx.strokeStyle = rgba(L.glow, 0.7); ctx.lineWidth = 1.8;
          ctx.beginPath(); ctx.moveTo(s * 20, 2); ctx.quadraticCurveTo(s * 24, 14, s * 24, 30 + d * 2); ctx.stroke();
          ctx.beginPath(); p(); ctx.strokeStyle = C(L.ink, true); ctx.lineWidth = 2.5; ctx.lineJoin = 'round'; ctx.stroke();
        }
      }
    }

    // 头顶竖发 / 火焰状发丛（位于刘海之后）
    if (style === 'spiky' || style === 'flame') {
      ctx.save();
      if (c.boss) { ctx.translate(-2, -3); ctx.scale(1.2, 1.2); }
      const sw = Math.sin(t * 0.11 + uid * 1.3) * 3;
      const tips = style === 'spiky'
        ? [[-15, -7, -26 + sw * 0.4, -25 + w1 * 2, -5, -16],
           [-8, -13, -11 + sw * 0.5, -37 + w2 * 1.6, 4, -17],
           [1, -15, 8 + sw * 0.5, -35 + w1 * 1.6, 11, -13],
           [8, -11, 22 + sw * 0.5, -25 + w2 * 1.6, 16, -5]]
        : [[-14, -9, -26 + sw * 0.7, -34 + sw, -4, -16],
           [-5, -14, -4 + sw, -46 - sw * 0.5, 7, -15],
           [6, -13, 19 + sw * 0.8, -36 + sw, 15, -6]];
      for (let i = 0; i < tips.length; i++) {
        const q = tips[i];
        const sp = () => {
          ctx.moveTo(q[0], q[1]);
          ctx.quadraticCurveTo(lerp(q[0], q[2], 0.62) + 3, lerp(q[1], q[3], 0.42), q[2], q[3]);
          ctx.quadraticCurveTo(lerp(q[4], q[2], 0.48) - 4, lerp(q[5], q[3], 0.5), q[4], q[5]);
          ctx.closePath();
        };
        celShape(ctx, sp, i % 2 ? L.hairS : L.hair, null, null, L.ink, 2.4, C);
        if (!ghost) {
          // 发梢亮色 / 火芯
          const core = style === 'flame' ? L.glow : L.accent;
          ctx.fillStyle = rgba(core, style === 'flame' ? 0.80 : 0.55);
          ctx.beginPath();
          ctx.moveTo(lerp(q[0], q[4], 0.36), lerp(q[1], q[5], 0.36));
          ctx.quadraticCurveTo(lerp(q[0], q[2], 0.5), lerp(q[1], q[3], 0.58), q[2], q[3]);
          ctx.quadraticCurveTo(lerp(q[4], q[2], 0.42), lerp(q[5], q[3], 0.52), lerp(q[0], q[4], 0.68), lerp(q[1], q[5], 0.68));
          ctx.closePath(); ctx.fill();
          if (style === 'flame') {
            ctx.strokeStyle = rgba('#ffffff', 0.85); ctx.lineWidth = 1.6; ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(lerp(q[0], q[4], 0.5), lerp(q[1], q[5], 0.5));
            ctx.quadraticCurveTo(lerp(q[0], q[2], 0.42), lerp(q[1], q[3], 0.56), q[2] * 0.95, q[3] + 6);
            ctx.stroke();
          }
        }
      }
      ctx.restore();
    }
    ctx.restore();
  }

  /* ---------------- 眼睛：大而有神的赛璐璐眼 ---------------- */
  function drawEye(ctx, ex, ey, w, h, L, mode, far, fierce) {
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (mode === 'closed') { // 开心眯眼 ^
      ctx.strokeStyle = L.ink; ctx.lineWidth = 2.8;
      ctx.beginPath(); ctx.moveTo(ex - w * 0.95, ey + h * 0.3);
      ctx.quadraticCurveTo(ex, ey - h * 0.9, ex + w * 0.95, ey + h * 0.3); ctx.stroke();
      ctx.restore(); return;
    }
    if (mode === 'blink') { // 眨眼
      ctx.strokeStyle = L.ink; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(ex - w * 0.95, ey + 0.6);
      ctx.quadraticCurveTo(ex, ey + h * 0.42, ex + w * 0.95, ey + 0.4); ctx.stroke();
      ctx.restore(); return;
    }
    if (mode === 'x') { // 受击 / 倒地
      ctx.strokeStyle = L.ink; ctx.lineWidth = 2.9;
      ctx.beginPath();
      ctx.moveTo(ex - w * 0.75, ey - h * 0.62); ctx.lineTo(ex + w * 0.75, ey + h * 0.62);
      ctx.moveTo(ex + w * 0.75, ey - h * 0.62); ctx.lineTo(ex - w * 0.75, ey + h * 0.62); ctx.stroke();
      ctx.restore(); return;
    }
    if (mode === 'spiral') { // 眩晕 >_<
      ctx.strokeStyle = L.ink; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(ex - w * 0.85, ey - h * 0.55); ctx.lineTo(ex + w * 0.1, ey);
      ctx.lineTo(ex - w * 0.85, ey + h * 0.55); ctx.stroke();
      ctx.restore(); return;
    }
    // 眼白
    ctx.beginPath(); ctx.ellipse(ex, ey, w, h, 0, 0, TAU);
    ctx.fillStyle = '#ffffff'; ctx.fill();
    // 虹膜 / 瞳孔 / 高光
    ctx.save(); ctx.beginPath(); ctx.ellipse(ex, ey, w, h, 0, 0, TAU); ctx.clip();
    const ix = ex + (far ? 0.15 : 0.4), iy = ey + 0.4;
    const rx = w * 0.78, ry = h * 0.88;
    ctx.fillStyle = shade(L.eye, -34);
    ctx.beginPath(); ctx.ellipse(ix, iy, rx, ry, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = L.eye;
    ctx.beginPath(); ctx.ellipse(ix, iy + ry * 0.12, rx * 0.86, ry * 0.82, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = L.eyeHi;
    ctx.beginPath(); ctx.ellipse(ix, iy + ry * 0.44, rx * 0.72, ry * 0.40, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = L.eye;
    ctx.beginPath(); ctx.ellipse(ix, iy - ry * 0.10, rx * 0.74, ry * 0.42, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = rgba('#0a0f1e', 0.92);
    ctx.beginPath(); ctx.ellipse(ix, iy, rx * (fierce ? 0.34 : 0.42), ry * (fierce ? 0.42 : 0.52), 0, 0, TAU); ctx.fill();
    // 上眼睑投影
    ctx.fillStyle = rgba('#1a2233', 0.28);
    ctx.beginPath(); ctx.ellipse(ex, ey - h * 1.06, w * 1.3, h * 0.48, 0, 0, TAU); ctx.fill();
    // 高光
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(ix - rx * 0.42, iy - ry * 0.46, w * 0.36, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(ix + rx * 0.46, iy + ry * 0.4, w * 0.18, 0, TAU); ctx.fill();
    ctx.restore();
    // 眼眶细线
    ctx.strokeStyle = L.ink; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(ex, ey, w, h, 0, 0, TAU); ctx.stroke();
    // 上眼线（粗，眼角上挑；战斗时内低外高）
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    if (fierce) {
      ctx.moveTo(ex - w * 1.04, ey - h * 0.06);
      ctx.quadraticCurveTo(ex - w * 0.05, ey - h * 1.02, ex + w * 1.06, ey - h * 0.72);
    } else {
      ctx.moveTo(ex - w * 1.04, ey - h * 0.56);
      ctx.quadraticCurveTo(ex - w * 0.1, ey - h * 1.30, ex + w * 1.06, ey - h * 0.66);
    }
    ctx.lineTo(ex + w * 1.38, ey - h * 0.94);
    ctx.stroke();
    // 下眼线
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(ex - w * 0.68, ey + h * 0.90);
    ctx.quadraticCurveTo(ex, ey + h * 1.12, ex + w * 0.82, ey + h * 0.78); ctx.stroke();
    ctx.restore();
  }

  /* ---------------- 头部与表情 ---------------- */
  function drawHead(ctx, sk, pose, C, c, f, t) {
    const L = lookOf(c);
    const ghost = C.ghost;
    const rot = pose.tilt * 0.45 + pose.headTilt;
    const st = f.state || 'idle';
    const uid = f.uid || 0;
    const stun = st === 'stun', down = st === 'down' || st === 'ko', hit = st === 'hit';
    const fierce = !hit && !stun && !down && (st === 'attack' || st === 'skill' || st === 'ult' || st === 'guard' || !!f.rage);
    const happy = st === 'win';
    const style = hairStyleOf(c);
    const blink = !stun && !down && !fierce && !happy && (((t * 0.5 + uid * 0.37) % 3.7) < 0.10);
    const sway = Math.sin(t * 0.075 + uid);
    const ao = Math.sin(t * 0.06 + uid * 0.4) * 1.2;

    ctx.save(); ctx.translate(sk.head.x, sk.head.y); ctx.rotate(rot);

    // 颈
    celShape(ctx, () => {
      ctx.moveTo(-5.4, 8); ctx.lineTo(5.6, 8); ctx.lineTo(5.0, 19); ctx.lineTo(-4.6, 19); ctx.closePath();
    }, L.skinS, null, null, L.ink, 2.2, C);

    // 耳（后侧）
    celShape(ctx, () => {
      ctx.ellipse(-13.6, 2.6, 3.0, 4.4, -0.18, 0, TAU);
    }, L.skin, null, null, L.ink, 2.0, C);
    if (!ghost) {
      ctx.strokeStyle = rgba(L.skinS, 0.95); ctx.lineWidth = 1.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(-13.4, 2.6, 1.7, -1.1, 1.4); ctx.stroke();
    }

    // 脸
    const face = () => {
      ctx.moveTo(-13.6, -4.4);
      ctx.bezierCurveTo(-15.2, 0.8, -14.0, 7.0, -8.8, 10.8);
      ctx.bezierCurveTo(-4.6, 13.8, 1.6, 14.8, 5.6, 13.2);
      ctx.bezierCurveTo(11.0, 11.2, 14.6, 6.6, 14.8, 0.8);
      ctx.bezierCurveTo(15.0, -3.2, 14.2, -7.2, 12.2, -10.2);
      ctx.bezierCurveTo(6.0, -15.0, -8.0, -14.2, -13.6, -4.4);
      ctx.closePath();
    };
    ctx.beginPath(); face(); ctx.fillStyle = C(L.skin); ctx.fill();
    if (ghost) { ctx.restore(); return; }

    // 脸部阴影（裁剪在脸内）
    ctx.save(); ctx.beginPath(); face(); ctx.clip();
    // 背光侧脸颊 + 下颌阴影
    ctx.fillStyle = rgba(L.skinS, 0.72);
    ctx.beginPath();
    ctx.moveTo(-16, -7); ctx.lineTo(-11.6, -5.4);
    ctx.quadraticCurveTo(-11.8, 4.6, -7.8, 11.4);
    ctx.lineTo(-9.6, 14.4); ctx.lineTo(-17, 9); ctx.closePath(); ctx.fill();
    // 刘海投影
    ctx.fillStyle = rgba(L.skinS, 0.85);
    ctx.beginPath();
    ctx.moveTo(-16, -16); ctx.lineTo(17, -16); ctx.lineTo(17, -4.2);
    ctx.quadraticCurveTo(14.0, -3.2, 11.8, -2.6); ctx.quadraticCurveTo(9.4, -4.2, 8.6, -5.2);
    ctx.quadraticCurveTo(7.2, -3.6, 5.8, -2.8); ctx.quadraticCurveTo(3.6, -4.4, 2.4, -5.4);
    ctx.quadraticCurveTo(1.2, -2.0, 0.0, -1.2); ctx.quadraticCurveTo(-1.6, -3.4, -2.8, -5.2);
    ctx.quadraticCurveTo(-4.4, -3.6, -6.0, -2.8); ctx.quadraticCurveTo(-7.8, -4.4, -9.0, -5.2);
    ctx.quadraticCurveTo(-10.8, -3.8, -12.4, -2.8); ctx.quadraticCurveTo(-14.2, -4.2, -16, -5.0); ctx.closePath(); ctx.fill();
    ctx.restore();

    // 影伺 / 傀儡类：面罩（遮住下半脸）
    const masked = c.id === 'shade';
    if (masked) {
      celShape(ctx, () => {
        ctx.moveTo(-13.4, 4.0);
        ctx.quadraticCurveTo(0.6, 6.6, 14.6, 3.4);
        ctx.quadraticCurveTo(13.6, 9.2, 6.2, 13.4);
        ctx.quadraticCurveTo(0.6, 15.2, -4.6, 13.2);
        ctx.quadraticCurveTo(-10.6, 10.0, -13.4, 4.0);
        ctx.closePath();
      }, L.suit, null, rgba(L.glow, 0.85), L.ink, 2.3, C);
      ctx.strokeStyle = rgba(L.accent, 0.9); ctx.lineWidth = 1.6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-8, 8.6); ctx.lineTo(-3.6, 6.8); ctx.lineTo(0.4, 8.8); ctx.lineTo(4.6, 6.8); ctx.lineTo(9, 8.4); ctx.stroke();
    }

    // 腮红
    ctx.fillStyle = rgba(L.blush, 0.42);
    ctx.beginPath(); ctx.ellipse(10.4, 7.4, 2.8, 1.6, -0.1, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(-6.6, 7.2, 2.4, 1.4, 0.1, 0, TAU); ctx.fill();

    // 眼睛
    let mode = 'open';
    if (hit || down) mode = 'x';
    else if (stun) mode = 'spiral';
    else if (happy) mode = 'closed';
    else if (blink) mode = 'blink';
    if (mode === 'x') {
      drawEye(ctx, 6.6, 2.8, 4.0, 4.8, L, 'x', false, false);
      drawEye(ctx, -5.4, 2.5, 2.8, 4.2, L, 'x', true, false);
    } else {
      drawEye(ctx, 6.8, 2.8, 4.5, 5.3, L, mode, false, fierce);
      drawEye(ctx, -5.6, 2.5, 3.0, 4.7, L, mode, true, fierce);
    }

    // 鼻
    ctx.strokeStyle = rgba(L.skinS, 0.95); ctx.lineWidth = 1.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(11.6, 5.6); ctx.lineTo(12.7, 6.5); ctx.stroke();

    // 嘴
    if (!masked) {
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const mx = 7.4;
      if (fierce || happy) {
        // 张口呐喊 / 大笑
        const bw = fierce ? 3.6 : 4.0, bh = fierce ? 4.4 : 3.8;
        celShape(ctx, () => {
          ctx.moveTo(mx - bw, 9.6); ctx.quadraticCurveTo(mx, 8.6, mx + bw - 0.2, 9.4);
          ctx.quadraticCurveTo(mx + bw - 0.6, 9.6 + bh + 1.4, mx - 0.4, 9.8 + bh + 1.2);
          ctx.quadraticCurveTo(mx - bw + 0.4, 9.6 + bh, mx - bw, 9.6); ctx.closePath();
        }, '#8c2b3e', null, null, L.ink, 2.0, C);
        ctx.fillStyle = '#ff8f9e';
        ctx.beginPath(); ctx.ellipse(mx - 0.6, 11.4 + bh * 0.6, bw * 0.62, bh * 0.34, 0, 0, TAU); ctx.fill();
        if (c.boss && fierce) { // Boss 獠牙
          ctx.fillStyle = '#fff8e8';
          ctx.beginPath(); ctx.moveTo(mx - 1.4, 9.4); ctx.lineTo(mx + 0.6, 12.2); ctx.lineTo(mx + 2.0, 9.6); ctx.closePath(); ctx.fill();
        }
      } else if (stun) {
        celShape(ctx, () => { ctx.ellipse(mx - 0.4, 11.2, 1.8, 2.3, 0, 0, TAU); }, '#8c2b3e', null, null, L.ink, 1.8, C);
      } else if (hit) {
        ctx.strokeStyle = L.ink; ctx.lineWidth = 2.0;
        ctx.beginPath(); ctx.moveTo(mx - 2.6, 11.2); ctx.quadraticCurveTo(mx - 1.2, 10.0, mx, 11.0);
        ctx.quadraticCurveTo(mx + 1.2, 12.0, mx + 2.6, 10.8); ctx.stroke();
      } else {
        ctx.strokeStyle = '#5c2c3a'; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.moveTo(mx - 2.6, 10.2); ctx.quadraticCurveTo(mx - 0.2, 12.3, mx + 2.6, 10.0); ctx.stroke();
        // 小虎牙
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.moveTo(mx + 1.4, 11.0); ctx.lineTo(mx + 2.4, 12.6); ctx.lineTo(mx + 3.0, 10.6); ctx.closePath(); ctx.fill();
      }
    }

    // ===== 刘海 / 发型 =====
    if (style === 'bald') {
      // 熔兵：熔铁头盖 + 发光裂纹
      celShape(ctx, () => {
        ctx.moveTo(-15.4, -2.2);
        ctx.bezierCurveTo(-16.8, -11.6, -9.6, -17.4, 0, -17.6);
        ctx.bezierCurveTo(10, -17.8, 16.8, -12.0, 15.4, -1.8);
        ctx.quadraticCurveTo(9, -6.0, 2, -5.0);
        ctx.quadraticCurveTo(-8, -5.8, -15.4, -2.2);
        ctx.closePath();
      }, L.metal, L.metalS, rgba(L.coatHi, 0.6), L.ink, 2.5, C);
      ctx.strokeStyle = rgba(L.glow, 0.95); ctx.lineWidth = 2.0; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(-8, -11.2); ctx.lineTo(-3.2, -8.4); ctx.lineTo(-5.2, -5.4);
      ctx.moveTo(4, -14); ctx.lineTo(7.6, -10.0); ctx.lineTo(3.6, -6.8); ctx.stroke();
      ctx.strokeStyle = rgba('#ffffff', 0.55); ctx.lineWidth = 2.2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-9.5, -12.4); ctx.quadraticCurveTo(-2, -15.0, 6, -13.0); ctx.stroke();
      for (let i = -1; i <= 1; i += 2) {
        ctx.fillStyle = rgba(L.accent, 0.95); ctx.beginPath(); ctx.arc(i * 11.6, -7.0, 1.8, 0, TAU); ctx.fill();
        ctx.strokeStyle = L.ink; ctx.lineWidth = 1.2; ctx.stroke();
      }
    } else {
      const bt = style === 'short' ? 3.8 : 6.6;
      const topY = style === 'short' ? -14.0 : -15.8;
      const bangs = () => {
        const j = sway * 0.6;
        ctx.moveTo(-17.4, bt + j * 0.5);
        ctx.bezierCurveTo(-19.8, -3.6, -15.8, topY + 2.6, -2.2, topY);
        ctx.bezierCurveTo(9.4, topY - 1.0, 18.4, topY + 4.2, 17.2, -2.6);
        ctx.quadraticCurveTo(18.0, 1.4, 16.6, bt - 0.2 + j * 0.4);        // 右侧鬓发
        ctx.quadraticCurveTo(15.4, 0.6, 14.4, -5.0);                     // 右侧内缘上收
        ctx.quadraticCurveTo(13.0, -2.6, 11.6, -1.0 + j * 0.4);          // 发束 1
        ctx.quadraticCurveTo(10.0, -4.8, 9.0, -8.2);                     // 发缝
        ctx.quadraticCurveTo(7.2, -3.8, 5.6, -1.4 + j * 0.4);            // 发束 2
        ctx.quadraticCurveTo(3.8, -4.6, 2.4, -8.8);                      // 发缝
        ctx.quadraticCurveTo(1.0, -3.0, 0.0, 2.4 + j * 0.4);             // 中央发束（两眼之间，最长）
        ctx.quadraticCurveTo(-1.6, -3.2, -2.8, -8.4);                    // 发缝
        ctx.quadraticCurveTo(-4.6, -3.8, -6.0, -1.4 + j * 0.4);          // 发束 4
        ctx.quadraticCurveTo(-7.8, -4.6, -9.2, -8.0);                    // 发缝
        ctx.quadraticCurveTo(-10.8, -4.2, -12.6, -1.4 + j * 0.4);        // 发束 5
        ctx.quadraticCurveTo(-13.8, -4.4, -14.6, -7.2);                  // 发缝
        ctx.quadraticCurveTo(-16.2, -3.0, -17.4, bt + j * 0.5);
        ctx.closePath();
      };
      celShape(ctx, bangs, L.hair, L.hairS, null, L.ink, 2.4, C);
      ctx.save(); ctx.beginPath(); bangs(); ctx.clip();
      // 发束分缝
      ctx.strokeStyle = rgba(L.hairD, 0.85); ctx.lineWidth = 1.7; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-12.4, -3.4); ctx.quadraticCurveTo(-11.8, -8.0, -9.8, -12.2);
      ctx.moveTo(-5.6, -3.4); ctx.quadraticCurveTo(-5.0, -8.0, -3.4, -12.6);
      ctx.moveTo(2.4, -3.6); ctx.quadraticCurveTo(2.8, -8.0, 3.6, -12.4);
      ctx.moveTo(9.2, -3.4); ctx.quadraticCurveTo(9.8, -7.4, 10.4, -11.4);
      ctx.stroke();
      // 发梢暗部（底部色带）
      ctx.fillStyle = rgba(L.hairS, 0.8);
      ctx.fillRect(-22, -4.0 - (style === 'short' ? 0.8 : 0), 45, 14);
      // 天使环高光
      ctx.fillStyle = rgba('#ffffff', style === 'short' ? 0.70 : 0.52);
      ctx.beginPath();
      ctx.moveTo(-11.8, -8.6); ctx.lineTo(-9.4, -11.8); ctx.lineTo(-6.4, -9.4); ctx.lineTo(-3.0, -12.4);
      ctx.lineTo(0.6, -9.8); ctx.lineTo(4.2, -12.8); ctx.lineTo(7.4, -10.0); ctx.lineTo(11.0, -11.6);
      ctx.lineTo(12.0, -8.4); ctx.lineTo(8.8, -7.2); ctx.lineTo(5.2, -9.0); ctx.lineTo(1.4, -7.0);
      ctx.lineTo(-2.6, -9.0); ctx.lineTo(-6.4, -6.8); ctx.lineTo(-9.4, -8.2);
      ctx.closePath(); ctx.fill();
      ctx.restore();

      // 公主切长鬓发（长直发角色）
      if (style === 'straight' || style === 'long') {
        const tipY = style === 'long' ? 12 + sway * 1.2 : 17 + sway * 1.6;
        for (let s = -1; s <= 1; s += 2) {
          const x0 = s * (s < 0 ? 16.4 : 15.8);
          celShape(ctx, () => {
            ctx.moveTo(x0, -8.0);
            ctx.quadraticCurveTo(x0 + s * 4.4, tipY * 0.45, x0 + s * 4.0 + sway, tipY);
            ctx.lineTo(x0 + s * 1.2, tipY + 1.6);
            ctx.quadraticCurveTo(x0 - s * 0.4, tipY * 0.45, x0 - s * 2.0, -5.0);
            ctx.closePath();
          }, s < 0 ? L.hairS : L.hair, s < 0 ? L.hairD : L.hairS, null, L.ink, 2.4, C);
          ctx.strokeStyle = rgba('#ffffff', 0.7); ctx.lineWidth = 1.8; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(x0 + s * 1.8, 0.5);
          ctx.quadraticCurveTo(x0 + s * 3.0, tipY * 0.5, x0 + s * 2.4 + sway, tipY - 2.6); ctx.stroke();
        }
      }
    }

    // ===== 角色特征头饰 =====
    drawHeadgear(ctx, c, t, pose, L, C, ao);

    // 眉（画在刘海之上，更有神）
    if (!hit && !stun && !down) {
      const light = (hexToRgb(L.hair)[0] + hexToRgb(L.hair)[1] + hexToRgb(L.hair)[2]) > 560;
      const browC = style === 'flame' ? L.glow : (light ? L.ink : shade(L.hairD, -14));
      ctx.strokeStyle = rgba(browC, 0.95); ctx.lineCap = 'round'; ctx.lineWidth = 2.3;
      ctx.beginPath();
      if (fierce) {
        ctx.moveTo(2.2, -3.6); ctx.quadraticCurveTo(6.6, -6.8, 11.2, -6.6);
        ctx.moveTo(-8.8, -6.4); ctx.quadraticCurveTo(-5.4, -7.2, -2.0, -3.8);
      } else {
        ctx.moveTo(2.4, -5.4); ctx.quadraticCurveTo(6.6, -7.2, 11.0, -6.6);
        ctx.moveTo(-8.6, -6.2); ctx.quadraticCurveTo(-5.6, -7.2, -2.6, -5.6);
      }
      ctx.stroke();
    }

    // 额前/身周星屑
    if (!ghost && (c.boss || posedSpark(c, f))) {
      for (let i = 0; i < 2; i++) {
        const a = t * 0.05 + i * 2.4 + uid;
        const px = Math.cos(a) * (22 + i * 3), py = -24 + Math.sin(a) * 12 - i * 8;
        ctx.fillStyle = rgba(L.accent, 0.85);
        ctx.beginPath(); ctx.moveTo(px, py - 2.6); ctx.lineTo(px + 1.8, py); ctx.lineTo(px, py + 2.6); ctx.lineTo(px - 1.8, py); ctx.closePath(); ctx.fill();
      }
    }
    ctx.restore();
  }

  function posedSpark(c, f) { return !!(f && (f.qi >= 100 || (f.currentAction && f.state !== 'idle'))); }

  /* ---------------- 角色特征头饰（头部局部坐标） ---------------- */
  function drawHeadgear(ctx, c, t, pose, L, C, ao) {
    if (C.ghost) return;
    const id = c.id, w = c.weapon;
    ao = ao || 0;

    if (id === 'rin') {
      // 冰羽发饰：三枚冰晶羽 + 冰钻
      const feather = (bx, by, tx, ty, wd) => {
        const dx = tx - bx, dy = ty - by, ln = Math.hypot(dx, dy) || 1;
        const nx = -dy / ln, ny = dx / ln;
        celShape(ctx, () => {
          ctx.moveTo(bx, by);
          ctx.quadraticCurveTo(bx + dx * 0.5 + nx * wd, by + dy * 0.5 + ny * wd, tx, ty);
          ctx.quadraticCurveTo(bx + dx * 0.46 - nx * wd * 0.55, by + dy * 0.46 - ny * wd * 0.55, bx, by);
          ctx.closePath();
        }, L.metal, L.metalS, null, L.ink, 2.2, C);
        ctx.strokeStyle = rgba(L.glow, 0.95); ctx.lineWidth = 2.1; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(bx + dx * 0.12, by + dy * 0.12); ctx.lineTo(bx + dx * 0.84, by + dy * 0.84); ctx.stroke();
        ctx.strokeStyle = rgba('#ffffff', 0.95); ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(bx + dx * 0.2, by + dy * 0.2); ctx.lineTo(bx + dx * 0.78, by + dy * 0.78); ctx.stroke();
      };
      feather(-6, -14, -20, -41 + ao * 0.6, 4.4);
      feather(-7, -13.5, -30, -32 + ao, 4.2);
      feather(-8, -13, -37, -16 + ao, 4.2);
      // 冰钻底座
      celShape(ctx, () => { ctx.arc(-6.2, -13.4, 3.4, 0, TAU); }, L.glow, null, null, L.ink, 2.2, C);
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(-7.0, -14.4, 1.3, 0, TAU); ctx.fill();
      // 细冰环 + 飘浮冰晶
      ctx.strokeStyle = rgba(L.glow, 0.85); ctx.lineWidth = 2.0; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-6, -13.2); ctx.quadraticCurveTo(3, -12.6, 9.6, -16.8); ctx.stroke();
      for (let i = 0; i < 2; i++) {
        const px = 15 + i * 7 + ao * (i ? 0.8 : -0.5), py = -27 - i * 7 + ao * 1.2 * (i ? -1 : 1);
        ctx.fillStyle = rgba(L.glow, 0.95);
        ctx.beginPath(); ctx.moveTo(px, py - 4.4); ctx.lineTo(px + 2.6, py); ctx.lineTo(px, py + 4.4); ctx.lineTo(px - 2.6, py); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = C(L.ink, true); ctx.lineWidth = 1.5; ctx.stroke();
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(px - 0.5, py - 0.8, 1.1, 0, TAU); ctx.fill();
      }
    } else if (id === 'rengai') {
      // 熔角：双侧弯曲炎角 + 铁额带
      const horn = (x1, x2, tipx, tipy, bend) => {
        celShape(ctx, () => {
          ctx.moveTo(x1, -10.5);
          ctx.quadraticCurveTo(lerp(x1, tipx, 0.35) + bend, lerp(-10.5, tipy, 0.6), tipx, tipy);
          ctx.quadraticCurveTo(lerp(x2, tipx, 0.55) + bend * 0.4, lerp(-10.5, tipy, 0.55), x2, -10.5);
          ctx.closePath();
        }, L.accent, shade(L.accent, -80), null, L.ink, 2.4, C);
        ctx.fillStyle = rgba(L.ink, 0.6);
        ctx.beginPath(); ctx.moveTo(x1, -10.5); ctx.lineTo(x2, -10.5);
        ctx.lineTo(lerp(x2, tipx, 0.24), lerp(-10.5, tipy, 0.26)); ctx.lineTo(lerp(x1, tipx, 0.2), lerp(-10.5, tipy, 0.22)); ctx.closePath(); ctx.fill();
        ctx.fillStyle = rgba(L.glow, 0.92);
        ctx.beginPath(); ctx.moveTo(lerp(x1, tipx, 0.6), lerp(-10.5, tipy, 0.62)); ctx.lineTo(tipx, tipy);
        ctx.lineTo(lerp(x2, tipx, 0.6), lerp(-10.5, tipy, 0.62)); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = rgba('#ffffff', 0.85); ctx.lineWidth = 1.6; ctx.lineCap = 'round';
        const cxm = (x1 + x2) / 2;
        ctx.beginPath(); ctx.moveTo(lerp(cxm, tipx, 0.25), lerp(-10.5, tipy, 0.3));
        ctx.quadraticCurveTo(lerp(cxm, tipx, 0.62) + bend * 0.4, lerp(-10.5, tipy, 0.62), lerp(cxm, tipx, 0.84), lerp(-10.5, tipy, 0.86)); ctx.stroke();
      };
      horn(-13.8, -7.6, -17.5 + ao * 0.6, -33, -3.2);
      horn(8.0, 13.8, 12.5 + ao * 0.5, -35.5, 3.6);
      // 铁额带
      celShape(ctx, () => { rr(ctx, -12.8, -13.8, 25.6, 4.8, 2.2); }, L.metal, L.metalS, rgba(L.accent, 0.6), L.ink, 2.2, C);
      ctx.fillStyle = L.glow; ctx.beginPath(); ctx.arc(0.6, -11.4, 2.4, 0, TAU); ctx.fill();
      ctx.strokeStyle = C(L.ink, true); ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(0.1, -11.9, 0.9, 0, TAU); ctx.fill();
    } else if (id === 'yalan' || id === 'moon') {
      // 月轮冠：弧月 + 光环 + 垂珠
      const cy = -27.5 - (id === 'moon' ? 2.5 : 0), r = id === 'moon' ? 12.5 : 10.2;
      const sxo = id === 'moon' ? 6.8 : 5.4;
      ctx.strokeStyle = rgba(L.glow, 0.45); ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(1, cy, r + 4.6, 0, TAU); ctx.stroke();
      ctx.strokeStyle = rgba(L.accent, 0.92); ctx.lineWidth = 1.9;
      ctx.beginPath(); ctx.arc(1, cy, r + 4.6, 0, TAU); ctx.stroke();
      celShape(ctx, () => {
        ctx.arc(1, cy, r, Math.PI * 0.5, Math.PI * 1.5, false);
        ctx.arc(1 + sxo, cy, r * 0.86, Math.PI * 1.5, Math.PI * 0.5, true);
        ctx.closePath();
      }, L.accent, null, null, L.ink, 2.4, C);
      ctx.strokeStyle = rgba(L.glow, 0.95); ctx.lineWidth = 2.6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(1, cy, r - 3.4, Math.PI * 0.62, Math.PI * 1.38); ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(1 - r * 0.42, cy, 2.6, 0, TAU); ctx.fill();
      // 垂珠流苏
      for (let s = -1; s <= 1; s += 2) {
        const bx = s < 0 ? -13.4 : 13.0, by = -10.8;
        ctx.strokeStyle = rgba(L.accent, 0.95); ctx.lineWidth = 1.9; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo(bx + s * 1.8, by + 6, bx + s * 0.9 + ao * 0.5, by + 11); ctx.stroke();
        ctx.fillStyle = L.glow; ctx.beginPath(); ctx.arc(bx + s * 0.9 + ao * 0.5, by + 13.2, 2.3, 0, TAU); ctx.fill();
        ctx.strokeStyle = C(L.ink, true); ctx.lineWidth = 1.4; ctx.stroke();
      }
      // 额心星钻
      celShape(ctx, () => { ctx.moveTo(1, -16.2); ctx.lineTo(4.2, -12.8); ctx.lineTo(1, -9.4); ctx.lineTo(-2.2, -12.8); ctx.closePath(); }, L.glow, null, null, L.ink, 1.8, C);
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(0.5, -13.2, 1.3, 0, TAU); ctx.fill();
    } else if (id === 'zero') {
      // 骑士冠：钢盔额冠 + 双翼侧饰 + 中央冠脊
      celShape(ctx, () => {
        ctx.moveTo(12.5, -11.2); ctx.quadraticCurveTo(22.5, -15.5, 27 + ao * 0.3, -24.5);
        ctx.quadraticCurveTo(20.5, -17.5, 17.0, -8.0); ctx.lineTo(13.8, -6.6); ctx.closePath();
      }, L.metal, L.metalS, rgba('#ffffff', 0.7), L.ink, 2.2, C);
      celShape(ctx, () => {
        ctx.moveTo(-11.0, -11.2); ctx.quadraticCurveTo(-19.5, -15.5, -23.5, -24.0);
        ctx.quadraticCurveTo(-17.5, -17.5, -14.8, -8.2); ctx.lineTo(-12.0, -6.8); ctx.closePath();
      }, shade(L.metal, -18), L.metalS, null, L.ink, 2.2, C);
      celShape(ctx, () => {
        ctx.moveTo(-4.8, -9.8); ctx.lineTo(-0.2, -27.0 - ao * 0.6); ctx.lineTo(5.0, -9.8);
        ctx.lineTo(1.4, -6.6); ctx.lineTo(-1.2, -6.6); ctx.closePath();
      }, L.accent, shade(L.accent, -70), rgba('#ffffff', 0.8), L.ink, 2.4, C);
      celShape(ctx, () => {
        ctx.moveTo(-14.4, -8.0); ctx.quadraticCurveTo(0, -13.8, 14.4, -8.0);
        ctx.lineTo(13.8, -4.6); ctx.quadraticCurveTo(0, -10.0, -13.8, -4.6); ctx.closePath();
      }, L.accent, shade(L.accent, -60), rgba('#ffffff', 0.8), L.ink, 2.2, C);
      celShape(ctx, () => { ctx.moveTo(0.4, -12.6); ctx.lineTo(3.4, -9.4); ctx.lineTo(0.4, -6.2); ctx.lineTo(-2.6, -9.4); ctx.closePath(); }, L.glow, null, null, L.ink, 1.8, C);
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(0.0, -9.8, 1.0, 0, TAU); ctx.fill();
    } else if (id === 'wisp') {
      // 游魂：炎角（鹿角状双焰）+ 浮游鬼火
      for (let s = -1; s <= 1; s += 2) {
        const d = s < 0 ? ao : -ao * 0.7;
        ctx.strokeStyle = rgba(L.glow, 0.35); ctx.lineWidth = 6.4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(s * 9, -13); ctx.quadraticCurveTo(s * 16, -21, s * 14.5 + d, -34); ctx.stroke();
        celShape(ctx, () => {
          ctx.moveTo(s * 8, -11);
          ctx.quadraticCurveTo(s * 18.5, -18, s * 14.5 + d, -37 - Math.abs(d));
          ctx.quadraticCurveTo(s * 20.5 + d * 0.4, -25, s * 11.5, -12.5);
          ctx.closePath();
        }, L.glow, null, rgba('#ffffff', 0.85), L.ink, 2.4, C);
        ctx.strokeStyle = rgba('#ffffff', 0.92); ctx.lineWidth = 2.1; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(s * 9.4, -14.5); ctx.quadraticCurveTo(s * 14, -22, s * 14.5 + d, -32); ctx.stroke();
        // 分叉小角
        ctx.strokeStyle = rgba(L.glow, 0.95); ctx.lineWidth = 3.0;
        ctx.beginPath(); ctx.moveTo(s * 14.2, -23.5); ctx.lineTo(s * 21.5 + d * 0.5, -27.5); ctx.stroke();
        ctx.strokeStyle = rgba('#ffffff', 0.8); ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(s * 14.6, -24); ctx.lineTo(s * 20.6 + d * 0.5, -27.4); ctx.stroke();
      }
      // 浮游鬼火
      const fy = -31 - Math.sin(t * 0.12) * 2.5, fx = ao * 1.6;
      ctx.fillStyle = rgba(L.glow, 0.32); ctx.beginPath(); ctx.arc(fx, fy, 8, 0, TAU); ctx.fill();
      ctx.fillStyle = rgba(L.glow, 0.95);
      ctx.beginPath(); ctx.moveTo(fx, fy - 7.5);
      ctx.quadraticCurveTo(fx + 5.8, fy - 1, fx + 2.8, fy + 4.8); ctx.quadraticCurveTo(fx, fy + 7, fx - 2.8, fy + 4.8);
      ctx.quadraticCurveTo(fx - 5.8, fy - 1, fx, fy - 7.5); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.ellipse(fx, fy + 1.2, 2.2, 3.0, 0, 0, TAU); ctx.fill();
    } else if (id === 'puppet') {
      // 傀儡：咒环 + 钉角
      ctx.strokeStyle = rgba(L.glow, 0.30); ctx.lineWidth = 8.5;
      ctx.beginPath(); ctx.ellipse(0, -22, 20.5, 6.8, -0.14, 0, TAU); ctx.stroke();
      ctx.strokeStyle = L.glow; ctx.lineWidth = 2.9;
      ctx.beginPath(); ctx.ellipse(0, -22, 20.5, 6.8, -0.14, 0, TAU); ctx.stroke();
      ctx.strokeStyle = rgba('#ffffff', 0.88); ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.ellipse(0, -22, 17.4, 5.2, -0.14, 0.25, 3.25); ctx.stroke();
      for (let i = 0; i < 5; i++) {
        const a = i * TAU / 5 + t * 0.02;
        const bx = Math.cos(a) * 20.5, by = -22 + Math.sin(a) * 6.8 - 0.14 * bx;
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(bx, by, 1.9, 0, TAU); ctx.fill();
        ctx.strokeStyle = C(L.ink, true); ctx.lineWidth = 1.2; ctx.stroke();
      }
      for (let s = -1; s <= 1; s += 2) {
        celShape(ctx, () => {
          ctx.moveTo(s * 8.4, -11.4); ctx.lineTo(s * 13.0 + ao * 0.3, -24.5); ctx.lineTo(s * 4.6, -14.0); ctx.closePath();
        }, L.metal, L.metalS, null, L.ink, 2.2, C);
      }
    } else if (id === 'molten') {
      // 熔兵：熔铁冠脊 + 熔核
      celShape(ctx, () => {
        ctx.moveTo(-13.6, -12.6); ctx.lineTo(-15.8 + ao * 0.3, -26.5); ctx.lineTo(-7.6, -18.4);
        ctx.lineTo(-3.4 + ao * 0.4, -32.5); ctx.lineTo(2.4, -19.6); ctx.lineTo(8.6 + ao * 0.3, -30.5);
        ctx.lineTo(13.6, -12.2); ctx.quadraticCurveTo(0, -17.0, -13.6, -12.6); ctx.closePath();
      }, L.metal, L.metalS, rgba(L.glow, 0.7), L.ink, 2.6, C);
      ctx.strokeStyle = rgba(L.glow, 0.95); ctx.lineWidth = 2.0; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(-9, -16.6); ctx.lineTo(-6, -20.4); ctx.lineTo(-8, -22.6);
      ctx.moveTo(3, -17.6); ctx.lineTo(6.6, -21.8); ctx.lineTo(4.6, -24.4); ctx.stroke();
      ctx.fillStyle = rgba(L.glow, 0.42); ctx.beginPath(); ctx.arc(0.6, -14.8, 5.6, 0, TAU); ctx.fill();
      ctx.fillStyle = L.glow; ctx.beginPath(); ctx.arc(0.6, -14.8, 3.0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#fff2b8'; ctx.beginPath(); ctx.arc(0.2, -15.3, 1.3, 0, TAU); ctx.fill();
    } else if (id === 'forge') {
      // 铸神：巨魔角 + 熔铁王冠 + 炎须
      const bigHorn = (s) => {
        celShape(ctx, () => {
          ctx.moveTo(s * 10.5, -9.6);
          ctx.bezierCurveTo(s * 24, -14.5, s * 32.5, -30, s * 25 + ao * 0.5, -47 - (s > 0 ? 4 : 0));
          ctx.bezierCurveTo(s * 28.5, -32, s * 21, -21, s * 11.5, -15.5);
          ctx.closePath();
        }, L.metal, L.metalS, rgba(L.accent, 0.65), L.ink, 2.8, C);
        ctx.strokeStyle = rgba(L.glow, 0.96); ctx.lineWidth = 2.3; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(s * 14, -14.2); ctx.bezierCurveTo(s * 22, -20, s * 26.5, -30, s * 24.6 + ao * 0.4, -42); ctx.stroke();
        ctx.strokeStyle = rgba('#ffffff', 0.72); ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(s * 16, -12.2); ctx.bezierCurveTo(s * 22, -16.6, s * 25.8, -23.6, s * 26.8, -31.5); ctx.stroke();
      };
      bigHorn(1); bigHorn(-1);
      for (let i = -1; i <= 1; i++) {
        const tx = i * 8.2 + 1, ty = -33 - (i === 0 ? 12 : 3) - ao * 0.5;
        celShape(ctx, () => {
          ctx.moveTo(tx - 4.6, -13.6); ctx.lineTo(tx + i * 1.8, ty); ctx.lineTo(tx + 4.6, -13.6); ctx.closePath();
        }, i === 0 ? L.accent : L.metal, null, rgba('#ffffff', 0.7), L.ink, 2.4, C);
      }
      celShape(ctx, () => { rr(ctx, -14.8, -15.4, 29.6, 5.6, 2.6); }, L.metal, L.metalS, rgba(L.accent, 0.75), L.ink, 2.5, C);
      ctx.fillStyle = rgba(L.glow, 0.42); ctx.beginPath(); ctx.arc(0.8, -12.4, 6.8, 0, TAU); ctx.fill();
      celShape(ctx, () => { ctx.moveTo(0.8, -17.4); ctx.lineTo(4.4, -12.4); ctx.lineTo(0.8, -7.4); ctx.lineTo(-2.8, -12.4); ctx.closePath(); }, L.glow, null, null, L.ink, 2.0, C);
      ctx.fillStyle = '#fff6cc'; ctx.beginPath(); ctx.arc(0.2, -13.2, 1.5, 0, TAU); ctx.fill();
      // 炎须
      for (let i = 0; i < 3; i++) {
        const bx = 0.8 + (i - 1) * 5.8, ln = (i === 1 ? 15 : 10) + Math.sin(t * 0.13 + i) * 1.6;
        ctx.fillStyle = rgba(L.glow, 0.94);
        ctx.beginPath(); ctx.moveTo(bx - 3.6, 12.6);
        ctx.quadraticCurveTo(bx - 4.0, 12.6 + ln * 0.6, bx + (i - 1) * 2 + ao * 0.8, 12.6 + ln);
        ctx.quadraticCurveTo(bx + 4.2, 12.6 + ln * 0.55, bx + 3.8, 12.4); ctx.closePath(); ctx.fill();
        ctx.fillStyle = rgba('#fff0b0', 0.88);
        ctx.beginPath(); ctx.moveTo(bx - 1.5, 12.8);
        ctx.quadraticCurveTo(bx - 1.6, 12.8 + ln * 0.5, bx + (i - 1) * 2 + ao * 0.6, 12.6 + ln * 0.82);
        ctx.quadraticCurveTo(bx + 1.8, 12.8 + ln * 0.45, bx + 1.6, 12.7); ctx.closePath(); ctx.fill();
      }
    } else if (id === 'abyss') {
      // 裂界之主：双翼魔角 + 额心竖瞳 + 断环
      for (let s = -1; s <= 1; s += 2) {
        celShape(ctx, () => {
          ctx.moveTo(s * 9.5, -10.0);
          ctx.bezierCurveTo(s * 22, -14, s * 34, -28, s * 38.5 + ao * 0.6, -46.5);
          ctx.quadraticCurveTo(s * 30, -34, s * 20, -28);
          ctx.quadraticCurveTo(s * 31, -27, s * 36.5, -32);
          ctx.quadraticCurveTo(s * 27, -21, s * 14, -15);
          ctx.closePath();
        }, s > 0 ? L.coat : shade(L.coat, -22), L.coatS, rgba(L.coatHi, 0.8), L.ink, 2.8, C);
        ctx.strokeStyle = rgba(L.glow, 0.96); ctx.lineWidth = 2.5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(s * 12, -12.6); ctx.bezierCurveTo(s * 22, -18, s * 31, -29, s * 37, -43.5); ctx.stroke();
        ctx.strokeStyle = rgba('#ffffff', 0.78); ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(s * 13, -11.6); ctx.bezierCurveTo(s * 21, -15.6, s * 28, -24, s * 34, -36); ctx.stroke();
      }
      ctx.fillStyle = rgba(L.glow, 0.32); ctx.beginPath(); ctx.arc(1.6, -21, 9.5, 0, TAU); ctx.fill();
      celShape(ctx, () => {
        ctx.moveTo(1.6, -29.4); ctx.quadraticCurveTo(8.2, -21, 1.6, -12.6); ctx.quadraticCurveTo(-5.0, -21, 1.6, -29.4); ctx.closePath();
      }, '#ffe6f0', null, null, L.ink, 2.2, C);
      ctx.fillStyle = L.glow; ctx.beginPath(); ctx.ellipse(1.6, -21, 3.0, 5.4, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#2a0618'; ctx.beginPath(); ctx.ellipse(1.6, -21, 1.0, 4.0, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(0.4, -23, 1.0, 0, TAU); ctx.fill();
      // 断环
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const a0 = t * 0.03 + i * 2.1;
        ctx.strokeStyle = rgba(L.glow, 0.35); ctx.lineWidth = 6;
        ctx.beginPath(); ctx.arc(0, -28, 27, a0, a0 + 0.8); ctx.stroke();
        ctx.strokeStyle = rgba(L.accent, 0.95); ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.arc(0, -28, 27, a0, a0 + 0.8); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, -28, 32, a0 + 0.45, a0 + 0.92); ctx.stroke();
      }
    } else {
      // 通用纹章
      celShape(ctx, () => { ctx.moveTo(0, -24); ctx.lineTo(5, -15); ctx.lineTo(0, -6); ctx.lineTo(-5, -15); ctx.closePath(); }, L.accent, L.accent, rgba('#ffffff', 0.7), L.ink, 2.2, C);
    }
  }

  /* ---------------- 披风（三层：外层披风 → 内衬亮面 → 元素描边） ---------------- */
  function drawCape(ctx, sk, pose, cloth, C, c, t) {
    const L = lookOf(c), ghost = C.ghost;
    const s = cloth.sway, uid = c.id ? c.id.length : 0;
    const sx = sk.sh.x, sy = sk.sh.y, hx = sk.hip.x, hy = sk.hip.y;
    const big = c.boss ? 1.18 : 1;
    const w = Math.sin(t * 0.065 + uid) * 2.4;
    const tx = hx - 38 - s * 1.3, ty = hy + 45 * big - Math.abs(s) * 0.08;

    const outer = () => {
      ctx.moveTo(sx - 8, sy - 4);
      ctx.bezierCurveTo(sx - 27, sy + 4, tx + 17 + w, ty - 34, tx, ty);
      ctx.lineTo(tx + 9.5, ty - 8 + w * 0.5);
      ctx.lineTo(tx + 16.5, ty + 2.4);
      ctx.lineTo(tx + 24.5, ty - 7.5 - w * 0.6);
      ctx.lineTo(tx + 34, ty + 1.8);
      ctx.quadraticCurveTo(hx - 8, hy + 19, hx + 3, hy + 4);
      ctx.closePath();
    };
    ctx.beginPath(); outer(); ctx.fillStyle = C(L.cape); ctx.fill();
    if (ghost) return;

    // 外层暗部 + 亮边
    ctx.save(); ctx.beginPath(); outer(); ctx.clip();
    ctx.strokeStyle = C(L.capeS); ctx.lineWidth = 11; ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(sx - 7, sy - 2);
    ctx.bezierCurveTo(sx - 27, sy + 5, tx + 17 + w, ty - 34, tx, ty);
    ctx.stroke();
    ctx.strokeStyle = rgba(L.glow, 0.88); ctx.lineWidth = 2.8; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx - 10, sy - 1.5);
    ctx.bezierCurveTo(sx - 26.5, sy + 6, tx + 14.5 + w, ty - 32, tx - 1.4, ty + 0.5);
    ctx.stroke();
    ctx.restore();
    ctx.beginPath(); outer(); ctx.strokeStyle = C(L.ink, true); ctx.lineWidth = 2.6; ctx.lineJoin = 'round'; ctx.stroke();

    // 第二层：内衬亮面
    const inner = () => {
      ctx.moveTo(sx - 10, sy + 7);
      ctx.bezierCurveTo(sx - 27, sy + 15, tx + 11 + w, ty - 28, tx + 8, ty - 4);
      ctx.lineTo(tx + 11, ty - 10 + w * 0.5);
      ctx.lineTo(tx + 17.5, ty - 2);
      ctx.lineTo(tx + 25, ty - 9 - w * 0.6);
      ctx.lineTo(tx + 33.5, ty - 1.2);
      ctx.quadraticCurveTo(hx - 6, hy + 15, hx + 2, hy + 0.5);
      ctx.quadraticCurveTo(hx - 12, hy + 6, sx - 10, sy + 7);
      ctx.closePath();
    };
    celShape(ctx, inner, L.lining, shade(L.lining, -44), rgba('#ffffff', 0.6), L.ink, 2.2, C);

    // 第三层：内衬高光带
    ctx.strokeStyle = rgba('#ffffff', 0.64); ctx.lineWidth = 2.0; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx - 12, sy + 12);
    ctx.bezierCurveTo(sx - 25, sy + 19, tx + 16, ty - 25, tx + 14.5, ty - 7.5);
    ctx.stroke();

    // 披风纹章
    ctx.save(); ctx.translate(sx - 19 - s * 0.12, sy + 22); ctx.rotate(-0.2 + pose.tilt * 0.4);
    ctx.fillStyle = rgba(L.accent, 0.92);
    ctx.beginPath(); ctx.moveTo(0, -5.8); ctx.lineTo(4.2, 0); ctx.lineTo(0, 6.0); ctx.lineTo(-4.2, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = rgba(L.glow, 0.95);
    ctx.beginPath(); ctx.moveTo(0, -2.6); ctx.lineTo(2.0, 0); ctx.lineTo(0, 2.8); ctx.lineTo(-2.0, 0); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  /* ---------------- 飘带 / 围巾 ---------------- */
  function drawRibbon(ctx, sk, pose, cloth, C, c, back, t) {
    const L = lookOf(c), ghost = C.ghost;
    const r = cloth.ribbon;
    const nx = (sk.neck ? sk.neck.x : sk.sh.x) - (back ? 5.5 : 2.5);
    const ny = (sk.neck ? sk.neck.y : sk.sh.y) + 8.5 + (back ? 2.5 : 0);
    const len = (back ? 24 : 34) * (c.boss ? 1.14 : 1);
    const wv = Math.sin(t * 0.095 + (back ? 2.2 : 0) + (c.id ? c.id.length : 0));
    // 飘带向斜下方垂落并随惯性甩动，避免像水平翅膀
    const ex = nx - len * 0.82 - r * (back ? 0.55 : 0.78);
    const ey = ny + (back ? 15 : 10) + r * (back ? 0.24 : 0.34) + wv * 3.2;
    const p = () => {
      ctx.moveTo(nx + 3.6, ny - 3.4);
      ctx.bezierCurveTo(nx - len * 0.26, ny - 2.6 + r * 0.1, nx - len * 0.62, ny + 2 + r * 0.2, ex, ey - 1.6);
      ctx.lineTo(ex + 5.4, ey + 1.8);
      ctx.lineTo(ex + 0.4, ey + 5.4);
      ctx.bezierCurveTo(nx - len * 0.6, ny + 9 + r * 0.2, nx - len * 0.26, ny + 6.4 + r * 0.1, nx + 4.6, ny + 2.8);
      ctx.closePath();
    };
    ctx.beginPath(); p(); ctx.fillStyle = C(back ? shade(L.accent, -52) : shade(L.accent, -10)); ctx.fill();
    if (ghost) return;
    ctx.save(); ctx.beginPath(); p(); ctx.clip();
    ctx.strokeStyle = rgba(back ? L.ink : L.glow, 0.55); ctx.lineWidth = 3.0; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(nx + 3, ny + 2.4);
    ctx.quadraticCurveTo(nx - len * 0.5, ny + 6 + r * 0.16, ex + 1, ey + 4.4); ctx.stroke();
    ctx.restore();
    ctx.beginPath(); p(); ctx.strokeStyle = C(L.ink, true); ctx.lineWidth = 2.1; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.strokeStyle = rgba('#ffffff', 0.68); ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(nx - len * 0.1, ny - 0.6);
    ctx.quadraticCurveTo(nx - len * 0.46, ny + 0.8 + r * 0.16, ex + 5, ey - 0.4); ctx.stroke();
  }

  /* ---------------- 腿（粗壮大腿 + 护胫 + 大号战靴） ---------------- */
  function drawLeg(ctx, root, knee, foot, base, C, c, isFront, t) {
    const L = lookOf(c), ghost = C.ghost;
    const thigh = isFront ? L.legs : shade(L.legs, -24);
    const shin = isFront ? L.greave : shade(L.greave, -26);
    taperedLimb(ctx, root.x, root.y, knee.x, knee.y, 10.4, 8.6, thigh, C, 2.4, L);
    taperedLimb(ctx, knee.x, knee.y, foot.x, foot.y, 8.8, 7.0, shin, C, 2.4, L, true);
    if (ghost) return;

    // 膝甲
    const kx = lerp(knee.x, foot.x, 0.10), ky = lerp(knee.y, foot.y, 0.10);
    celShape(ctx, () => {
      ctx.moveTo(kx - 6.4, ky - 3.4);
      ctx.quadraticCurveTo(kx + 0.6, ky - 8.8, kx + 7.6, ky - 3.6);
      ctx.quadraticCurveTo(kx + 8.8, ky + 2.0, kx + 3.4, ky + 6.2);
      ctx.quadraticCurveTo(kx - 2.6, ky + 7.4, kx - 6.8, ky + 2.6);
      ctx.closePath();
    }, isFront ? L.metal : shade(L.metal, -26), null, rgba('#ffffff', 0.65), L.ink, 2.2, C);
    if (isFront) {
      ctx.fillStyle = rgba(L.glow, 0.92);
      ctx.beginPath(); ctx.moveTo(kx, ky - 3.6); ctx.lineTo(kx + 2.4, ky); ctx.lineTo(kx, ky + 3.6); ctx.lineTo(kx - 2.4, ky); ctx.closePath(); ctx.fill();
    }

    // 战靴（靴筒 + 厚底尖头靴面）
    const ang = Math.atan2(foot.y - knee.y, foot.x - knee.x);
    ctx.save(); ctx.translate(foot.x, foot.y); ctx.rotate(clamp(ang - Math.PI / 2, -0.6, 0.6) * 0.32);
    celShape(ctx, () => { rr(ctx, -8.2, -9.6, 16.4, 11.6, 4.0); }, isFront ? L.greave : shade(L.greave, -26), null, rgba('#ffffff', 0.5), L.ink, 2.3, C);
    celShape(ctx, () => {
      ctx.moveTo(-8.6, -1.2); ctx.lineTo(8.4, -1.2);
      ctx.quadraticCurveTo(14.2, -0.6, 17.4, 3.0);
      ctx.quadraticCurveTo(18.6, 6.4, 14.6, 7.9);
      ctx.lineTo(-7.2, 7.9);
      ctx.quadraticCurveTo(-11.4, 5.4, -8.6, -1.2);
      ctx.closePath();
    }, isFront ? L.boot : shade(L.boot, -22), shade(L.boot, -36), rgba('#ffffff', 0.5), L.ink, 2.4, C);
    // 鞋底
    ctx.fillStyle = rgba(L.ink, 0.9);
    rr(ctx, -8.6, 6.3, 26.2, 2.7, 1.3); ctx.fill();
    // 靴面元素饰条 + 高光
    ctx.strokeStyle = rgba(L.glow, 0.95); ctx.lineWidth = 2.0; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-4.6, 2.2); ctx.lineTo(10.4, 2.2); ctx.stroke();
    ctx.strokeStyle = rgba('#ffffff', 0.6); ctx.lineWidth = 1.7;
    ctx.beginPath(); ctx.moveTo(-4.4, -5.8); ctx.lineTo(4.2, -5.8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(13.6, 3.8); ctx.lineTo(15.4, 5.2); ctx.stroke();
    ctx.restore();

    // 大腿侧挂甲片
    if (isFront) {
      const mx = lerp(root.x, knee.x, 0.42) + 8.2, my = lerp(root.y, knee.y, 0.42);
      celShape(ctx, () => {
        ctx.moveTo(mx - 4.2, my - 6.6); ctx.lineTo(mx + 2.8, my - 4.8);
        ctx.lineTo(mx + 3.6, my + 5.4); ctx.lineTo(mx - 2.6, my + 7.0); ctx.lineTo(mx - 4.8, my + 0.4); ctx.closePath();
      }, L.greave, L.greaveS, rgba('#ffffff', 0.55), L.ink, 2.1, C);
      ctx.fillStyle = L.glow; ctx.beginPath(); ctx.arc(mx - 0.4, my + 0.6, 1.8, 0, TAU); ctx.fill();
      ctx.strokeStyle = C(L.ink, true); ctx.lineWidth = 1.3; ctx.stroke();
    }
  }

  /* ---------------- 臂（短粗上臂 + 护臂 + 拳套） ---------------- */
  function drawArm(ctx, root, elbow, hand, base, C, c, isFront, t) {
    const L = lookOf(c), ghost = C.ghost;
    const up = isFront ? (base || L.upper) : shade(L.upper, -24);
    const fo = isFront ? L.fore : shade(L.fore, -24);
    taperedLimb(ctx, root.x, root.y, elbow.x, elbow.y, 8.6, 7.2, up, C, 2.4, L);
    taperedLimb(ctx, elbow.x, elbow.y, hand.x, hand.y, 7.8, 6.4, fo, C, 2.4, L, true);
    if (ghost) return;

    // 肘部护甲
    const ex = lerp(elbow.x, hand.x, 0.12), ey = lerp(elbow.y, hand.y, 0.12);
    celShape(ctx, () => {
      ctx.moveTo(ex - 5.6, ey - 4.0);
      ctx.quadraticCurveTo(ex + 0.8, ey - 8.0, ex + 7.0, ey - 3.6);
      ctx.quadraticCurveTo(ex + 8.0, ey + 2.6, ex + 1.6, ey + 5.6);
      ctx.quadraticCurveTo(ex - 4.8, ey + 4.6, ex - 5.6, ey - 4.0);
      ctx.closePath();
    }, isFront ? L.metal : shade(L.metal, -26), null, rgba('#ffffff', 0.6), L.ink, 2.1, C);
    if (isFront) {
      ctx.fillStyle = rgba(L.glow, 0.9); ctx.beginPath(); ctx.arc(ex + 0.8, ey - 0.6, 2.0, 0, TAU); ctx.fill();
      ctx.strokeStyle = C(L.ink, true); ctx.lineWidth = 1.2; ctx.stroke();
    }
    // 拳套
    celShape(ctx, () => { ctx.arc(hand.x, hand.y, 6.6, 0, TAU); }, L.glove, null, rgba('#ffffff', 0.5), L.ink, 2.4, C);
    celShape(ctx, () => { ctx.arc(hand.x + lerp(1.2, 2.2, 0.5), hand.y + 1.2, 3.9, 0, TAU); }, isFront ? L.metal : shade(L.metal, -24), null, rgba('#ffffff', 0.45), L.ink, 1.8, C);
  }

  /* ---------------- 躯干（宽肩收腰 + 立领 + V 形衣襟 + 腰带 + 胸口核心） ---------------- */
  function drawTorso(ctx, sk, pose, C, c, t) {
    const L = lookOf(c), ghost = C.ghost;
    ctx.save(); ctx.translate(sk.hip.x, sk.hip.y); ctx.rotate(pose.tilt);

    // 骨盆 / 胯部
    celShape(ctx, () => { rr(ctx, -13.4, -7.0, 26.8, 15.6, 5.6); }, L.legs, L.legsS, rgba('#ffffff', 0.3), L.ink, 2.4, C);

    // 外套主体
    const body = () => {
      ctx.moveTo(-17.5, -30.0);
      ctx.quadraticCurveTo(-20.2, -22.5, -15.0, -14.0);
      ctx.quadraticCurveTo(-13.0, -6.0, -12.8, 0.0);
      ctx.quadraticCurveTo(0, 6.2, 12.8, 0.0);
      ctx.quadraticCurveTo(13.4, -7.0, 15.6, -14.5);
      ctx.quadraticCurveTo(20.0, -23.0, 18.2, -30.5);
      ctx.quadraticCurveTo(10.0, -37.4, 0.5, -37.4);
      ctx.quadraticCurveTo(-9.6, -37.2, -17.5, -30.0);
      ctx.closePath();
    };
    ctx.beginPath(); body(); ctx.fillStyle = C(L.coat); ctx.fill();
    if (ghost) { ctx.restore(); return; }

    // 外套暗部 / 高光
    ctx.save(); ctx.beginPath(); body(); ctx.clip();
    ctx.fillStyle = C(L.coatS);
    ctx.beginPath();
    ctx.moveTo(-22, -34); ctx.lineTo(-9.2, -34); ctx.quadraticCurveTo(-10.2, -22, -8.4, -10);
    ctx.quadraticCurveTo(-7.8, -2, -9.6, 6); ctx.lineTo(-22, 6); ctx.closePath(); ctx.fill();
    ctx.fillStyle = rgba(L.coatS, 0.9);
    ctx.beginPath(); ctx.moveTo(-15, -3.4); ctx.quadraticCurveTo(0, 3.0, 15, -3.4); ctx.lineTo(15, 8); ctx.lineTo(-15, 8); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = rgba('#ffffff', 0.62); ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(16.2, -29.0); ctx.quadraticCurveTo(18.6, -22.6, 14.6, -14.6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(13.2, -13.0); ctx.lineTo(11.4, -4.6); ctx.stroke();
    ctx.restore();

    // 内衬 V 区
    ctx.fillStyle = rgba(shade(L.suit, -52), 0.92);
    ctx.beginPath(); ctx.moveTo(-8.2, -36.0); ctx.lineTo(0.8, -26.6); ctx.lineTo(9.2, -35.6); ctx.closePath(); ctx.fill();
    // 衣襟 V 形饰边
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = C(L.accent, true); ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.moveTo(-11.8, -33.6); ctx.lineTo(0.8, -17.4); ctx.lineTo(12.8, -33.2); ctx.stroke();
    ctx.strokeStyle = rgba('#ffffff', 0.78); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-10.0, -32.8); ctx.lineTo(0.8, -19.8); ctx.lineTo(10.8, -32.6); ctx.stroke();

    // 胸甲切线
    ctx.strokeStyle = rgba(L.ink, 0.5); ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(-11.6, -25.0); ctx.quadraticCurveTo(0.8, -21.0, 12.2, -25.4); ctx.stroke();

    // 胸口核心徽记
    ctx.save(); ctx.translate(1.2, -19.6); ctx.rotate(pose.tilt * 0.3);
    const pulse = 0.72 + Math.sin(t * 0.13 + (c.id ? c.id.length : 0)) * 0.2;
    ctx.fillStyle = rgba(L.glow, 0.28 * pulse); ctx.beginPath(); ctx.arc(0, 0, 10.5, 0, TAU); ctx.fill();
    celShape(ctx, () => { ctx.moveTo(0, -6.8); ctx.lineTo(5.6, 0); ctx.lineTo(0, 7.4); ctx.lineTo(-5.6, 0); ctx.closePath(); }, L.metal, L.metalS, null, L.ink, 2.3, C);
    ctx.fillStyle = L.glow; ctx.beginPath(); ctx.moveTo(0, -4.0); ctx.lineTo(3.1, 0); ctx.lineTo(0, 4.4); ctx.lineTo(-3.1, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(-0.4, -0.9, 1.3, 0, TAU); ctx.fill();
    ctx.restore();

    // 立领 / 围领
    celShape(ctx, () => {
      ctx.moveTo(-13.4, -33.8); ctx.quadraticCurveTo(0, -41.4, 13.8, -33.6);
      ctx.quadraticCurveTo(11.6, -29.6, 0.8, -28.8); ctx.quadraticCurveTo(-10.2, -29.4, -13.4, -33.8); ctx.closePath();
    }, L.suit, shade(L.suit, -40), rgba(L.accent, 0.85), L.ink, 2.4, C);

    // 腰带 + 宝石扣
    celShape(ctx, () => { rr(ctx, -14.2, -6.6, 28.6, 8.0, 3.0); }, shade(L.suitS, -8), null, rgba('#ffffff', 0.32), L.ink, 2.4, C);
    celShape(ctx, () => { ctx.moveTo(1.4, -8.4); ctx.lineTo(6.8, -2.7); ctx.lineTo(1.4, 3.4); ctx.lineTo(-4.0, -2.7); ctx.closePath(); }, L.accent, shade(L.accent, -60), rgba('#ffffff', 0.85), L.ink, 2.2, C);
    ctx.fillStyle = L.glow; ctx.beginPath(); ctx.arc(1.4, -2.5, 1.9, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(1.0, -2.9, 0.85, 0, TAU); ctx.fill();

    // 腰侧小包
    celShape(ctx, () => { rr(ctx, -22.6, -5.2, 7.4, 9.8, 2.4); }, shade(L.suit, 14), shade(L.suit, -34), rgba(L.accent, 0.6), L.ink, 2.1, C);
    ctx.fillStyle = L.accent; ctx.beginPath(); ctx.arc(-18.8, -0.2, 1.5, 0, TAU); ctx.fill();
    ctx.restore();
  }

  /* ---------------- 外套下摆（随惯性摆动的双片衣摆） ---------------- */
  function drawCoat(ctx, sk, pose, cloth, C, c, t) {
    const L = lookOf(c), ghost = C.ghost;
    const s = cloth.sway, big = c.boss ? 1.22 : 1;
    ctx.save(); ctx.translate(sk.hip.x, sk.hip.y); ctx.rotate(pose.tilt);
    // 后摆（暗）
    celShape(ctx, () => {
      ctx.moveTo(-11.5, -5);
      ctx.quadraticCurveTo(-19 - s * 0.22, 6, -25 - s * 0.42, 20 * big);
      ctx.lineTo(-16 - s * 0.3, 25 * big);
      ctx.lineTo(-13 - s * 0.22, 18 * big);
      ctx.lineTo(-5, 5);
      ctx.closePath();
    }, L.coatS, L.capeS, null, L.ink, 2.5, C);
    if (!ghost) {
      ctx.strokeStyle = rgba(L.accent, 0.85); ctx.lineWidth = 1.9; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-14 - s * 0.26, 7); ctx.quadraticCurveTo(-20 - s * 0.3, 13, -24 - s * 0.4, 20 * big); ctx.stroke();
    }
    // 前摆（亮 + 元素饰边）
    celShape(ctx, () => {
      ctx.moveTo(5, -5);
      ctx.quadraticCurveTo(17 + s * 0.2, 6, 22 + s * 0.36, 21 * big);
      ctx.lineTo(15 + s * 0.3, 26 * big);
      ctx.lineTo(10 + s * 0.22, 19 * big);
      ctx.lineTo(1, 5);
      ctx.closePath();
    }, L.coat, L.coatS, rgba('#ffffff', 0.65), L.ink, 2.5, C);
    if (!ghost) {
      ctx.strokeStyle = rgba(L.glow, 0.95); ctx.lineWidth = 2.2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(9 + s * 0.1, 7); ctx.quadraticCurveTo(15 + s * 0.2, 13, 17 + s * 0.3, 20 * big); ctx.stroke();
      ctx.strokeStyle = rgba('#ffffff', 0.72); ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(8, 3.4); ctx.lineTo(19 + s * 0.3, 19.6 * big); ctx.stroke();
    }
    ctx.restore();
  }

  /* ---------------- 肩甲（叠加在手臂之上，撑起肩线） ---------------- */
  function drawPauldrons(ctx, sk, pose, C, c, t) {
    const L = lookOf(c), ghost = C.ghost;
    const big = c.boss ? 1.12 : 1;
    ctx.save(); ctx.translate(sk.hip.x, sk.hip.y); ctx.rotate(pose.tilt);
    if (big !== 1) ctx.scale(big, big);
    // 后肩甲
    celShape(ctx, () => {
      ctx.moveTo(-12.2, -36.2);
      ctx.quadraticCurveTo(-24.2, -35.8, -25.4, -25.4);
      ctx.quadraticCurveTo(-24.0, -20.0, -18.0, -21.4);
      ctx.quadraticCurveTo(-14.8, -26.0, -11.8, -31.2);
      ctx.closePath();
    }, L.metalS, shade(L.metalS, -36), null, L.ink, 2.5, C);
    if (!ghost) {
      ctx.strokeStyle = rgba(L.accent, 0.88); ctx.lineWidth = 1.9; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-23.0, -29.2); ctx.quadraticCurveTo(-23.2, -23.6, -18.6, -22.6); ctx.stroke();
    }
    // 前肩甲（更大更亮）
    celShape(ctx, () => {
      ctx.moveTo(12.2, -37.2);
      ctx.quadraticCurveTo(26.6, -36.4, 27.2, -24.8);
      ctx.quadraticCurveTo(25.6, -19.2, 18.6, -20.8);
      ctx.quadraticCurveTo(14.8, -25.4, 11.8, -31.6);
      ctx.closePath();
    }, L.metal, L.metalS, rgba('#ffffff', 0.78), L.ink, 2.6, C);
    if (!ghost) {
      ctx.strokeStyle = rgba(L.accent, 0.95); ctx.lineWidth = 2.6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(15.2, -34.2); ctx.quadraticCurveTo(24.0, -33.4, 24.4, -25.2); ctx.stroke();
      ctx.fillStyle = rgba(L.glow, 0.95);
      ctx.beginPath(); ctx.arc(20.4, -27.6, 2.6, 0, TAU); ctx.fill();
      ctx.strokeStyle = C(L.ink, true); ctx.lineWidth = 1.4; ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(19.8, -28.2, 0.9, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  /* ---------------- 武器（夸张轮廓 + 元素发光 + 拖尾粒子） ---------------- */
  function drawWeapon(ctx, kind, sk, C, c, glow, t) {
    const L = lookOf(c), ghost = C.ghost;
    const h = sk.ef, ink = L.ink;
    ctx.save(); ctx.translate(h.x, h.y); ctx.rotate(sk.wAng);
    const g = clamp(glow || 0, 0, 1.6);

    // 刀身元素光晕
    if (!ghost && g > 0.12) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const gr = ctx.createRadialGradient(0, -22, 4, 0, -22, 46 + g * 16);
      gr.addColorStop(0, rgba(L.glow, Math.min(0.5, 0.22 * g)));
      gr.addColorStop(1, rgba(L.glow, 0));
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(0, -22, 46 + g * 16, 0, TAU); ctx.fill();
      ctx.restore();
    }

    if (kind === 'claw') {
      // 游魂裂爪：三枚鬼爪
      const len = 40;
      celShape(ctx, () => { rr(ctx, -6.0, 1.5, 12, 10.5, 3.4); }, L.metalS, null, rgba(L.accent, 0.8), ink, 2.3, C);
      for (let i = -1; i <= 1; i++) {
        const ox = i * 6.6, k = 1 - Math.abs(i) * 0.14, sw = Math.sin(t * 0.09 + i) * 1.2;
        const talon = () => {
          ctx.moveTo(ox - 3.6, 4);
          ctx.quadraticCurveTo(ox - 7.5 + i * 2.6, -len * k * 0.5, ox + i * 6.5 + 3.4 + sw, -len * k);
          ctx.quadraticCurveTo(ox + 5.2 + i * 3.4, -len * k * 0.46, ox + 3.6, 4);
          ctx.closePath();
        };
        celShape(ctx, talon, i === 0 ? L.metal : L.hair, shade(L.metal, -64), null, ink, 2.3, C);
        ctx.save(); ctx.beginPath(); talon(); ctx.clip();
        ctx.fillStyle = rgba(L.glow, 0.64);
        ctx.beginPath(); ctx.moveTo(ox + 0.4, 0); ctx.quadraticCurveTo(ox + 1.5, -len * 0.5, ox + i * 6.5 + 2.8 + sw, -len * k);
        ctx.lineTo(ox + i * 6.5 + 6 + sw, -len * k); ctx.lineTo(ox + 5, 0); ctx.closePath(); ctx.fill();
        ctx.restore();
        ctx.strokeStyle = rgba('#ffffff', 0.92); ctx.lineWidth = 1.8; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(ox + i * 1.6 + 1.6, -4);
        ctx.quadraticCurveTo(ox + i * 3.8 + 2.2, -len * 0.5, ox + i * 6.5 + 3.2 + sw, -len * k + 3); ctx.stroke();
      }
      if (!ghost) {
        for (let i = 0; i < 3; i++) {
          const q = (t * 0.09 + i * 0.33) % 1;
          ctx.fillStyle = rgba(L.glow, (1 - q) * 0.85);
          ctx.beginPath(); ctx.arc(-10 - q * 8 + Math.sin(t * 0.2 + i * 2) * 2.4, -6 - q * 22 - i * 3, 2.6 * (1 - q * 0.5), 0, TAU); ctx.fill();
        }
      }
    } else if (kind === 'twinblade') {
      // 灵刃：长柄 + 菱形护手 + 冰晶弧刀
      const len = 54;
      celShape(ctx, () => { rr(ctx, -3.6, 4, 7.2, 16, 2.8); }, L.suit, null, rgba(L.accent, 0.7), ink, 2.3, C);
      if (!ghost) {
        ctx.strokeStyle = rgba(L.accent, 0.9); ctx.lineWidth = 1.7; ctx.lineCap = 'round';
        for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(-3.4, 8 + i * 4.2); ctx.lineTo(3.4, 10.4 + i * 4.2); ctx.stroke(); }
        ctx.fillStyle = L.glow; ctx.beginPath(); ctx.arc(0, 21.4, 2.6, 0, TAU); ctx.fill();
        ctx.strokeStyle = C(ink, true); ctx.lineWidth = 1.4; ctx.stroke();
      }
      celShape(ctx, () => {
        ctx.moveTo(-13.0, 5.2); ctx.lineTo(-6.2, 0.8); ctx.lineTo(0, -2.8); ctx.lineTo(6.2, 0.8); ctx.lineTo(13.0, 5.2);
        ctx.lineTo(6.6, 8.8); ctx.lineTo(0, 6.8); ctx.lineTo(-6.6, 8.8); ctx.closePath();
      }, L.accent, shade(L.accent, -50), rgba('#ffffff', 0.75), ink, 2.3, C);
      const blade = () => {
        ctx.moveTo(-4.8, 2.2);
        ctx.quadraticCurveTo(-6.8, -len * 0.34, -2.8, -len * 0.70);
        ctx.quadraticCurveTo(-0.6, -len * 0.92, 4.8, -len);
        ctx.quadraticCurveTo(10.0, -len * 0.74, 9.8, -len * 0.44);
        ctx.quadraticCurveTo(9.0, -len * 0.18, 5.6, 2.2);
        ctx.closePath();
      };
      celShape(ctx, blade, L.metal, shade(L.metal, -58), null, ink, 2.5, C);
      ctx.save(); ctx.beginPath(); blade(); ctx.clip();
      ctx.fillStyle = rgba(L.glow, 0.72);
      ctx.beginPath(); ctx.moveTo(0.6, 2); ctx.quadraticCurveTo(-1.8, -len * 0.4, 3.8, -len * 0.98);
      ctx.quadraticCurveTo(10, -len * 0.66, 9.6, -len * 0.36); ctx.closePath(); ctx.fill();
      ctx.fillStyle = rgba('#ffffff', 0.55);
      ctx.beginPath(); ctx.moveTo(-4.4, 0); ctx.lineTo(-2.4, -len * 0.72); ctx.lineTo(-0.4, -len * 0.72); ctx.lineTo(-1.8, 0); ctx.closePath(); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = rgba('#ffffff', 0.96); ctx.lineWidth = 2.0; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(5.8, 0.6); ctx.quadraticCurveTo(9.6, -len * 0.42, 4.8, -len * 0.97); ctx.stroke();
      ctx.strokeStyle = rgba(L.glow, 0.95); ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(0.4, 1.2); ctx.lineTo(0.2, -len * 0.86); ctx.stroke();
      if (!ghost) {
        for (let i = 0; i < 3; i++) {
          const q = (t * 0.10 + i * 0.33 + c.id.length * 0.1) % 1;
          const px = -8 - q * 10 + Math.sin(t * 0.18 + i * 2.2) * 2.4, py = -len * (0.62 - i * 0.2) + q * 10;
          ctx.fillStyle = rgba(i ? '#ffffff' : L.glow, (1 - q) * 0.9);
          ctx.beginPath(); ctx.moveTo(px, py - 3.4); ctx.lineTo(px + 2.0, py); ctx.lineTo(px, py + 3.4); ctx.lineTo(px - 2.0, py); ctx.closePath(); ctx.fill();
        }
      }
    } else if (kind === 'gauntlet') {
      // 熔核臂铠：厚重拳套 + 三枚指节尖爪 + 熔核
      celShape(ctx, () => { rr(ctx, -13.5, -11, 27, 27, 8.5); }, L.metal, shade(L.metal, -48), rgba(L.accent, 0.7), ink, 2.7, C);
      // 指节尖爪
      celShape(ctx, () => {
        ctx.moveTo(7, -13.5); ctx.lineTo(29, -15.5); ctx.lineTo(38.5, -8.5); ctx.lineTo(31.5, -3.5);
        ctx.lineTo(39.5, 4.0); ctx.lineTo(31.5, 11.5); ctx.lineTo(7, 12.5); ctx.closePath();
      }, L.accent, shade(L.accent, -60), rgba('#ffffff', 0.55), ink, 2.7, C);
      if (!ghost) {
        // 指缝
        ctx.strokeStyle = C(ink, true); ctx.lineWidth = 2.0; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(22, -7.6); ctx.lineTo(34, -8.2); ctx.moveTo(22, -1.6); ctx.lineTo(36, -0.2); ctx.stroke();
        // 熔核
        const pulse = 0.75 + Math.sin(t * 0.2) * 0.22;
        ctx.fillStyle = rgba(L.glow, 0.30); ctx.beginPath(); ctx.arc(11, 0, 14.5, 0, TAU); ctx.fill();
        ctx.fillStyle = L.glow; ctx.beginPath(); ctx.arc(11, 0, 8.6 + pulse * 1.2, 0, TAU); ctx.fill();
        ctx.strokeStyle = C(ink, true); ctx.lineWidth = 2.0; ctx.stroke();
        ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.arc(11, 0, 4.8, 0, TAU); ctx.fill();
        // 熔纹
        ctx.strokeStyle = rgba(L.glow, 0.95); ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(-10, -6.4); ctx.lineTo(-2.6, -2.2); ctx.lineTo(-8.6, 2.6); ctx.lineTo(-2.4, 7.4); ctx.stroke();
        // 火星
        for (let i = 0; i < 4; i++) {
          const q = (t * 0.11 + i * 0.27) % 1;
          const fx = 32 + q * 16 + Math.sin(t * 0.3 + i * 2) * 3, fy = -10 + i * 6.4 - q * 6;
          ctx.fillStyle = rgba(i % 2 ? '#ffe9a8' : L.glow, (1 - q) * 0.9);
          ctx.beginPath(); ctx.arc(fx, fy, 2.8 * (1 - q * 0.6), 0, TAU); ctx.fill();
        }
      }
    } else if (kind === 'shield') {
      // 雷纹巨盾：钢框 + 蓝板 + 金色雷纹
      ctx.save(); ctx.translate(1.5, 6.5); ctx.scale(0.88, 0.88);
      celShape(ctx, () => {
        ctx.moveTo(2, -31); ctx.quadraticCurveTo(20, -38.5, 38.5, -29);
        ctx.quadraticCurveTo(43.5, 0, 36.5, 29); ctx.lineTo(20, 40); ctx.lineTo(3, 28);
        ctx.quadraticCurveTo(-3.5, 0, 2, -31); ctx.closePath();
      }, L.metal, L.metalS, rgba('#ffffff', 0.55), ink, 2.8, C);
      celShape(ctx, () => {
        ctx.moveTo(7.8, -26); ctx.quadraticCurveTo(20, -31.5, 33.5, -24.6);
        ctx.quadraticCurveTo(37.2, 0, 32, 24); ctx.lineTo(20, 32.8); ctx.lineTo(8.2, 23.6);
        ctx.quadraticCurveTo(4.0, 0, 7.8, -26); ctx.closePath();
      }, shade(L.coat, 12), shade(L.coat, -38), rgba(L.accent, 0.65), ink, 2.2, C);
      if (!ghost) {
        // 金边
        ctx.strokeStyle = rgba(L.accent, 0.95); ctx.lineWidth = 2.4; ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(6.0, -29.6); ctx.quadraticCurveTo(20, -36, 36.2, -27.6);
        ctx.quadraticCurveTo(40.6, 0, 34.4, 27.4); ctx.stroke();
        // 中心雷纹
        ctx.save(); ctx.translate(20.6, -1.6);
        const pulse = 0.7 + Math.sin(t * 0.16) * 0.25 + g * 0.3;
        ctx.fillStyle = rgba(L.glow, 0.30 * pulse); ctx.beginPath(); ctx.arc(0, 0, 17, 0, TAU); ctx.fill();
        celShape(ctx, () => {
          ctx.moveTo(3.6, -15.5); ctx.lineTo(-6.6, -1.6); ctx.lineTo(-0.6, -1.6); ctx.lineTo(-4.6, 14.5);
          ctx.lineTo(7.6, -3.2); ctx.lineTo(1.6, -3.2); ctx.closePath();
        }, L.accent, shade(L.accent, -50), rgba('#ffffff', 0.85), ink, 2.2, C);
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(-0.4, -3.6, 1.6, 0, TAU); ctx.fill();
        ctx.restore();
        // 铆钉
        for (let i = 0; i < 4; i++) {
          const s = i < 2 ? -1 : 1, bx = 20 + (i % 2 ? 12 : -12) * 0.95, by = s * 24.5;
          ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(bx, by, 1.7, 0, TAU); ctx.fill();
        }
        if (g > 0.3) {
          ctx.strokeStyle = rgba(L.glow, Math.min(0.8, g * 0.55)); ctx.lineWidth = 3.4; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.arc(18, 2, 30 + Math.sin(t * 0.2) * 2, -1.05, 0.35); ctx.stroke();
          ctx.beginPath(); ctx.arc(18, 2, 30 + Math.sin(t * 0.2) * 2, 1.55, 2.2); ctx.stroke();
        }
      }
      ctx.restore();
    } else if (kind === 'rings') {
      // 咒环：掌心咒印
      if (!ghost) {
        ctx.strokeStyle = rgba(L.glow, 0.35); ctx.lineWidth = 5.4;
        ctx.beginPath(); ctx.arc(0, -5, 8.0 + g * 2.4, 0, TAU); ctx.stroke();
        ctx.strokeStyle = L.accent; ctx.lineWidth = 2.1;
        ctx.beginPath(); ctx.arc(0, -5, 8.0 + g * 2.4, 0, TAU); ctx.stroke();
        ctx.strokeStyle = rgba(L.glow, 0.92); ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(0, -5, 4.4, 0.4, 4.6); ctx.stroke();
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(0, -5, 2.0, 0, TAU); ctx.fill();
      }
    } else if (kind === 'void') {
      // 虚空镰翼：长柄巨镰 + 虚空翼膜
      celShape(ctx, () => { rr(ctx, -3.2, -42, 6.4, 60, 2.8); }, L.metalS, null, rgba(L.accent, 0.65), ink, 2.5, C);
      if (!ghost) {
        ctx.strokeStyle = rgba(L.glow, 0.95); ctx.lineWidth = 2.0; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(0, -38); ctx.lineTo(0, 14); ctx.stroke();
        // 虚空翼膜（后掠）
        for (let i = 0; i < 3; i++) {
          const sw = Math.sin(t * 0.09 + i) * 3;
          ctx.fillStyle = rgba(L.glow, 0.46);
          ctx.beginPath(); ctx.moveTo(-1.5, -30 + i * 6);
          ctx.lineTo(-22 - i * 7 + sw, -40 - i * 8); ctx.lineTo(-8 - i * 2, -22 - i * 5); ctx.closePath(); ctx.fill();
          ctx.strokeStyle = rgba(L.accent, 0.8); ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.moveTo(-2, -30 + i * 6); ctx.lineTo(-22 - i * 7 + sw, -40 - i * 8); ctx.stroke();
        }
      }
      const blade = () => {
        ctx.moveTo(-3.4, -39);
        ctx.quadraticCurveTo(22, -60, 56, -60);
        ctx.quadraticCurveTo(73, -60, 84, -79);
        ctx.quadraticCurveTo(70, -42, 34, -31.5);
        ctx.quadraticCurveTo(14, -25, 4.2, -23.5);
        ctx.closePath();
      };
      celShape(ctx, blade, shade(L.metal, -12), shade(L.metal, -72), null, ink, 2.9, C);
      ctx.save(); ctx.beginPath(); blade(); ctx.clip();
      ctx.fillStyle = rgba(L.coat, 0.85);
      ctx.beginPath(); ctx.moveTo(1, -37); ctx.quadraticCurveTo(24, -54, 55, -55);
      ctx.quadraticCurveTo(68, -55, 79, -70); ctx.quadraticCurveTo(60, -44, 32, -36);
      ctx.quadraticCurveTo(15, -30, 4, -27); ctx.closePath(); ctx.fill();
      ctx.fillStyle = rgba(L.glow, 0.55);
      ctx.beginPath(); ctx.moveTo(8, -34); ctx.quadraticCurveTo(34, -44, 80, -74);
      ctx.quadraticCurveTo(64, -45, 32, -33); ctx.closePath(); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = rgba('#ffffff', 0.96); ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(6, -25.5); ctx.quadraticCurveTo(36, -33, 82, -76); ctx.stroke();
      ctx.strokeStyle = rgba(L.glow, 0.95); ctx.lineWidth = 2.0;
      ctx.beginPath(); ctx.moveTo(2, -37); ctx.quadraticCurveTo(26, -55, 56, -57); ctx.stroke();
      if (!ghost) {
        // 悬浮裂片
        for (let i = 0; i < 3; i++) {
          const q = (t * 0.07 + i * 0.33) % 1;
          const px = 30 + i * 16 + q * 8, py = -56 - i * 6 - q * 8 + Math.sin(t * 0.1 + i) * 3;
          ctx.fillStyle = rgba(L.glow, 0.85);
          ctx.beginPath(); ctx.moveTo(px, py - 4.2); ctx.lineTo(px + 2.6, py); ctx.lineTo(px, py + 4.2); ctx.lineTo(px - 2.6, py); ctx.closePath(); ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  function drawFloatingRings(ctx, sk, C, c, glow, t) {
    if (C.ghost) return;
    const L = lookOf(c);
    const glowA = 0.62 + glow * 0.38;
    const cx = sk.sh.x + 33, cy = sk.sh.y - 1;
    const bossK = c.boss ? 1.22 : 1;
    for (let i = 0; i < 3; i++) {
      const a = t * (0.032 + i * 0.010) + i * 2.1 + c.id.length;
      const rx = cx + Math.cos(a) * (8 + i * 3.6) * bossK;
      const ry = cy + Math.sin(a) * (6.5 + i * 2.8) * bossK - i * 2.5;
      const r = (11.0 - i * 1.9 + glow * 1.3) * bossK;
      // 光晕
      ctx.fillStyle = rgba(L.glow, 0.13 * glowA);
      ctx.beginPath(); ctx.arc(rx, ry, r + 5.5, 0, TAU); ctx.fill();
      ctx.save(); ctx.translate(rx, ry); ctx.rotate(a * 0.6 + i * 1.3);
      // 外环
      ctx.strokeStyle = rgba(L.glow, 0.38 * glowA); ctx.lineWidth = 5.6;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
      ctx.strokeStyle = L.accent; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
      ctx.strokeStyle = rgba('#ffffff', 0.88); ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.arc(0, 0, r - 3.6, 0.25, 3.65); ctx.stroke();
      // 月牙
      ctx.fillStyle = rgba(L.glow, 0.95);
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.44, Math.PI * 0.5, Math.PI * 1.5, false);
      ctx.arc(r * 0.24, 0, r * 0.38, Math.PI * 1.5, Math.PI * 0.5, true);
      ctx.closePath(); ctx.fill();
      // 符珠
      for (let j = 0; j < 3; j++) {
        const q = a + j * TAU / 3;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(Math.cos(q) * r, Math.sin(q) * r, 2.0, 0, TAU); ctx.fill();
      }
      ctx.restore();
    }
  }

  /* ---------------- 刀光拖尾（基于缓存点） ---------------- */
  function updateAndDrawTrail(ctx, f, sk, pose, t, opt) {
    const uid = f.uid;
    if (uid == null || uid < 0 || opt.ghost || opt.noTrail) return;
    const cache = Art._trails || (Art._trails = Object.create(null));
    let st = cache[uid];
    if (!st) st = cache[uid] = { pts: [], lastT: -999 };
    const attacking = f.state === 'attack' || f.state === 'skill' || f.state === 'ult';
    const hot = attacking && pose.swing > 0.25 && pose.glow > 0.35;
    const col = (f.currentAction && f.currentAction.color) || f.char.color;

    if (st.lastT !== t) {
      st.lastT = t;
      const a = hot ? clamp((pose.swing - 0.2) * 1.3 * Math.min(1, pose.glow), 0, 1) : 0;
      if (a > 0.05) {
        const last = st.pts[st.pts.length - 1];
        // 瞬移/转向造成的大跨度不连线
        if (last && Math.hypot(sk.tip.x - last.tx, sk.tip.y - last.ty) > 78) st.pts.length = 0;
        st.pts.push({ x: sk.ef.x, y: sk.ef.y, tx: sk.tip.x, ty: sk.tip.y, a, t });
      }
      while (st.pts.length > 7) st.pts.shift();
    } else if (!attacking) {
      st.pts.length = 0;
    }
    while (st.pts.length && t - st.pts[0].t > 6) st.pts.shift();
    const pts = st.pts;
    if (pts.length < 3) return;
    let maxA = 0;
    for (let i = 0; i < pts.length; i++) if (pts[i].a > maxA) maxA = pts[i].a;
    if (maxA < 0.05) return;

    const n = pts.length;
    const outer = [], inner = [];
    const wBase = f.char.weapon === 'void' ? 18 : f.char.weapon === 'gauntlet' ? 14.5 : f.char.weapon === 'shield' ? 15 : 13;
    for (let i = 0; i < n; i++) {
      const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(n - 1, i + 1)];
      const dx = next.tx - prev.tx, dy = next.ty - prev.ty;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      const u = i / (n - 1);
      const w = Math.pow(Math.sin(Math.PI * clamp(u * 0.9 + 0.05, 0, 1)), 0.7) * wBase * pts[i].a * (0.4 + 0.6 * u);
      outer.push({ x: pts[i].tx + nx * w * 0.35, y: pts[i].ty + ny * w * 0.35 });
      inner.push({ x: pts[i].tx - nx * w * 0.75, y: pts[i].ty - ny * w * 0.75 });
    }
    ctx.save();
    const path = (scale) => {
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const p = outer[i], q = inner[i];
        const ox = lerp(q.x, p.x, 0.5) + (p.x - lerp(q.x, p.x, 0.5)) * scale;
        const oy = lerp(q.y, p.y, 0.5) + (p.y - lerp(q.y, p.y, 0.5)) * scale;
        if (i === 0) ctx.moveTo(ox, oy); else ctx.lineTo(ox, oy);
      }
      for (let i = n - 1; i >= 0; i--) {
        const p = outer[i], q = inner[i];
        const ix = lerp(q.x, p.x, 0.5) + (q.x - lerp(q.x, p.x, 0.5)) * scale;
        const iy = lerp(q.y, p.y, 0.5) + (q.y - lerp(q.y, p.y, 0.5)) * scale;
        ctx.lineTo(ix, iy);
      }
      ctx.closePath();
    };
    // 外层元素光晕
    ctx.fillStyle = rgba(col, 0.22 * maxA); path(1.85); ctx.fill();
    ctx.fillStyle = rgba(col, 0.52 * maxA); path(1.18); ctx.fill();
    // 主刀光 + 白芯
    ctx.fillStyle = rgba(col, 0.88 * maxA); path(1.0); ctx.fill();
    ctx.fillStyle = rgba('#ffffff', 0.88 * maxA); path(0.40); ctx.fill();
    ctx.strokeStyle = rgba('#ffffff', 0.92 * maxA); ctx.lineWidth = 1.8; ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      if (i === 0) ctx.moveTo(outer[i].x, outer[i].y); else ctx.lineTo(outer[i].x, outer[i].y);
    }
    ctx.stroke();
    ctx.restore();
  }

  /* ---------------- 状态光效：气焰 / 狂暴 / 蓄力 / 霸体 ---------------- */
  function drawAuras(ctx, sk, pose, C, c, f, t) {
    if (C.ghost) return;
    const L = lookOf(c);
    const cx = sk.sh.x, cy = sk.sh.y + 14;

    // 满气金色气焰
    if (f.qi >= 100) {
      ctx.save();
      const pulse = 0.6 + Math.sin(t * 0.2) * 0.15;
      ctx.strokeStyle = rgba('#ffd35c', 0.38 * pulse);
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(0, -62, 42 + Math.sin(t * 0.15) * 3, 74, 0, 0, TAU); ctx.stroke();
      for (let i = 0; i < 8; i++) {
        const a = i * TAU / 8 + t * 0.02;
        const fx = Math.cos(a) * (28 + Math.sin(t * 0.12 + i) * 5);
        const fy = -14 - ((t * 2.2 + i * 17) % 92);
        const h = 10 + (i % 3) * 5;
        ctx.fillStyle = rgba(i % 2 ? '#fff2b0' : '#ffb840', 0.58 * pulse * clamp((fy + 108) / 40, 0, 1));
        ctx.beginPath();
        ctx.moveTo(fx - 4, fy); ctx.quadraticCurveTo(fx, fy - h * 1.5, fx + 4, fy);
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }

    // Boss 狂暴红炎
    if (c.boss && f.rage) {
      ctx.save();
      ctx.strokeStyle = rgba('#ff2d5e', 0.44 + Math.sin(t * 0.22) * 0.12);
      ctx.lineWidth = 3.4;
      ctx.beginPath(); ctx.ellipse(0, -62, 50, 78, Math.sin(t * 0.05) * 0.06, 0, TAU); ctx.stroke();
      for (let i = 0; i < 10; i++) {
        const a = i * TAU / 10 - t * 0.03;
        const r = 40 + Math.sin(t * 0.16 + i * 1.7) * 6;
        const x = Math.cos(a) * r, y = -60 + Math.sin(a) * r * 1.55;
        ctx.fillStyle = rgba(i % 2 ? '#ff557a' : '#ffb0c0', 0.38);
        ctx.beginPath(); ctx.moveTo(x - 4.5, y); ctx.lineTo(x, y - 17); ctx.lineTo(x + 4.5, y); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }

    // 蓄力光环
    const A = f.currentAction;
    if (A && (f.state === 'skill' || f.state === 'ult' || f.state === 'attack') && f.stateFrame < (A.startup || 0) + 4) {
      const k = clamp(f.stateFrame / Math.max(1, (A.startup || 4)), 0, 1);
      ctx.save();
      ctx.strokeStyle = rgba(A.color || c.color, 0.28 + k * 0.6);
      ctx.lineWidth = 2.4 - k;
      ctx.beginPath(); ctx.arc(sk.ef.x, sk.ef.y, 38 - k * 24, 0, TAU); ctx.stroke();
      ctx.strokeStyle = rgba('#ffffff', 0.38 + k * 0.48);
      ctx.beginPath(); ctx.arc(cx, cy, 26 - k * 12, 0, TAU); ctx.stroke();
      ctx.restore();
    }

    // 霸体护纹
    if (f.armor > 0) {
      ctx.save();
      ctx.strokeStyle = rgba('#ffd074', 0.34 + Math.sin(t * 0.25) * 0.12);
      ctx.lineWidth = 1.8;
      for (let i = 0; i < 2; i++) {
        ctx.beginPath(); ctx.ellipse(0, -62, 29 + i * 8, 54 + i * 10, 0, 0, TAU); ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawGuardShield(ctx, C, c, f, t) {
    if (C.ghost) return;
    const L = lookOf(c);
    const active = f.state === 'guard', flash = f.guardFlash > 0;
    if (!active && !flash) return;
    const a = active ? 0.66 : 0.74 * (f.guardFlash / 12);
    const col = L.glow;
    ctx.save();
    ctx.translate(16, -66);
    // 弧形能量罩
    ctx.strokeStyle = rgba(col, a * 0.28); ctx.lineWidth = 17;
    ctx.beginPath(); ctx.arc(-6, 0, 48, -1.15, 1.15); ctx.stroke();
    ctx.strokeStyle = rgba(col, a); ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.arc(-6, 0, 48, -1.15, 1.15); ctx.stroke();
    ctx.strokeStyle = rgba('#ffffff', a * 0.92); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(-6, 0, 43.4, -1.05, 1.05); ctx.stroke();
    // 六边形符文格
    ctx.strokeStyle = rgba(L.accent, a * 0.62); ctx.lineWidth = 1.2;
    for (let i = -2; i <= 2; i++) {
      const ang = i * 0.43, hx = -6 + Math.cos(ang) * 39, hy = Math.sin(ang) * 39;
      ctx.beginPath();
      for (let j = 0; j < 6; j++) {
        const q = ang + j * TAU / 6 + t * 0.01;
        const px = hx + Math.cos(q) * 7.6, py = hy + Math.sin(q) * 7.6;
        if (j === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.stroke();
    }
    if (flash) {
      ctx.strokeStyle = rgba('#ffffff', a);
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(-6, 0, 48 + (12 - f.guardFlash) * 2, -1.0, 1.0); ctx.stroke();
    }
    ctx.restore();
  }

  /* ---------------- 角色主绘制 ---------------- */
  const Art = {};
  /* ---------------- 爆气觉醒气焰：脚下光环 + 升腾气焰（+ 周身光晕） ---------------- */
  function drawAwakenAura(ctx, f, t, c) {
    const aw = c.awaken || {};
    const col = aw.aura || c.color || '#ffd45c';
    const k = Math.min(1, (f.awakenT || 0) / 18);
    const pr = 0.78 + Math.sin(t * 0.24 + (f.uid || 0)) * 0.22;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // 周身光晕
    const gr = ctx.createRadialGradient(0, -60, 12, 0, -60, 96);
    gr.addColorStop(0, rgba(col, 0.30 * k));
    gr.addColorStop(0.55, rgba(col, 0.12 * k));
    gr.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = gr;
    ctx.beginPath(); ctx.ellipse(0, -60, 66, 92, 0, 0, TAU); ctx.fill();
    // 脚下光环（两圈反向旋转的弧）
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = rgba(col, 0.82 * k);
    ctx.beginPath(); ctx.ellipse(0, 0, 58 * pr, 15 * pr, 0, 0, TAU); ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = rgba('#ffffff', 0.55 * k);
    ctx.beginPath(); ctx.ellipse(0, 0, 40 / pr, 10 / pr, 0, t * 0.06, t * 0.06 + 4.4); ctx.stroke();
    // 升腾气焰（数条随时间上窜的火舌）
    for (let i = 0; i < 6; i++) {
      const ph = ((t * 0.085 + i * 0.173) % 1 + 1) % 1;
      const ox = Math.sin(t * 0.07 + i * 2.3) * 26 + (i - 2.5) * 7;
      const y0 = 8 - ph * 130;
      const hh = 30 + ph * 30;
      const sw = Math.sin(t * 0.12 + i * 1.7) * 7;
      ctx.fillStyle = rgba(col, 0.40 * (1 - ph) * k);
      ctx.beginPath();
      ctx.moveTo(ox - 9, y0);
      ctx.quadraticCurveTo(ox - 14, y0 - hh * 0.55, ox + sw, y0 - hh);
      ctx.quadraticCurveTo(ox + 14, y0 - hh * 0.5, ox + 9, y0);
      ctx.closePath(); ctx.fill();
    }
    // 火星
    for (let i = 0; i < 5; i++) {
      const ph = ((t * 0.05 + i * 0.31) % 1 + 1) % 1;
      const px = Math.sin(i * 3.7 + t * 0.04) * 44;
      const py = 4 - ph * 150;
      ctx.fillStyle = rgba('#ffffff', 0.75 * (1 - ph) * k);
      ctx.beginPath(); ctx.arc(px, py, 2.2 * (1 - ph * 0.5), 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  Art.drawFighter = function (ctx, f, t, opt) {
    opt = opt || {};
    const c = f.char;
    const L = lookOf(c);
    const scale = (c.scale || 1) * (f.renderScale || 1);
    const flash = !!opt.flash;
    const ghost = !!opt.ghost;
    const pose = getPose(f, t);
    const cloth = updateCloth(f, pose, t);
    const sk = buildSkeleton(f, pose);

    // 颜色映射器：受击闪白 / 残影纯色
    const C = (base, isInk) => {
      if (ghost) return opt.ghostColor || c.color;
      if (flash) return '#ffffff';
      return base;
    };
    C.ghost = ghost;
    C.flash = flash;

    // 地面接触阴影 + 元素轮廓底光
    if (!ghost) {
      const ledge = f.battle && f.battle.platformAt && f.battle.platformAt(f.x,f.y);
      const floor = ledge && f.y <= ledge.y ? ledge.y : RZ.GROUND_Y;
      const height = Math.max(0, floor - f.y);
      const hRatio = clamp(1 - height / 340, 0.22, 1);
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,' + (0.42 * hRatio) + ')';
      ctx.beginPath(); ctx.ellipse(f.x, floor + 2, 36 * scale * hRatio, 8.5 * hRatio, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = rgba(L.glow, 0.14 * hRatio);
      ctx.beginPath(); ctx.ellipse(f.x, floor + 1, 46 * scale * hRatio, 11 * hRatio, 0, 0, TAU); ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(f.x, f.y);
    ctx.scale((f.visualFacing || f.facing || 1) * scale, scale);
    if (opt.alpha != null) ctx.globalAlpha *= opt.alpha;
    if (pose.spin) {
      ctx.translate(0, -18); ctx.rotate(pose.spin); ctx.translate(0, 18);
    }
    if (pose.squash) ctx.scale(1 + pose.squash * 0.14, 1 - pose.squash * 0.14);

    // 角色轮廓底光（让角色从霓虹背景中分离）
    if (!ghost) {
      const gr = ctx.createRadialGradient(0, -62, 8, 0, -62, 82);
      gr.addColorStop(0, rgba(L.glow, 0.20));
      gr.addColorStop(0.55, rgba(L.glow, 0.09));
      gr.addColorStop(1, rgba(L.glow, 0));
      ctx.fillStyle = gr;
      ctx.beginPath(); ctx.ellipse(0, -62, 76, 86, 0, 0, TAU); ctx.fill();
    }

    // 爆气觉醒气焰（画在角色身后，残影不带）
    if (f.awakenT > 0 && !ghost) drawAwakenAura(ctx, f, t, c);

    drawAuras(ctx, sk, pose, C, c, f, t);

    // 后层：后发 → 披风 → 后飘带 → 后腿 → 后臂 / 副武器
    drawHairBack(ctx, sk, pose, C, c, f, t);
    drawCape(ctx, sk, pose, cloth, C, c, t);
    drawRibbon(ctx, sk, pose, cloth, C, c, true, t);
    drawLeg(ctx, { x: sk.hip.x - 5.8, y: sk.hip.y + 2.5 }, sk.lb, sk.lk, null, C, c, false, t);
    drawArm(ctx, { x: sk.sh.x - 18.5, y: sk.sh.y + 4 }, sk.ab, sk.eb, null, C, c, false, t);
    if ((!ghost || opt.showWeapon) && (c.weapon === 'twinblade' || c.weapon === 'claw')) {
      ctx.save(); ctx.translate(sk.eb.x, sk.eb.y);
      ctx.scale(-0.86, 0.86); ctx.rotate(lerp(0.85, -0.65, pose.swing || 0));
      drawWeapon(ctx, c.weapon, { ef: { x: 0, y: 0 }, wAng: 0 }, C, c, pose.glow * 0.7, t + 11);
      ctx.restore();
    }

    // 中层：躯干 → 前腿 → 衣摆 → 肩甲 → 前飘带
    drawTorso(ctx, sk, pose, C, c, t);
    drawLeg(ctx, { x: sk.hip.x + 5.8, y: sk.hip.y + 2.5 }, sk.lf, sk.fk, null, C, c, true, t);
    drawCoat(ctx, sk, pose, cloth, C, c, t);
    drawPauldrons(ctx, sk, pose, C, c, t);
    drawRibbon(ctx, sk, pose, cloth, C, c, false, t);

    // 头部
    drawHead(ctx, sk, pose, C, c, f, t);

    // 前臂与武器
    drawArm(ctx, { x: sk.sh.x + 18.5, y: sk.sh.y + 4 }, sk.af, sk.ef, null, C, c, true, t);
    if (!ghost || opt.showWeapon) {
      drawWeapon(ctx, c.weapon, sk, C, c, pose.glow, t);
      if (c.weapon === 'rings') drawFloatingRings(ctx, sk, C, c, pose.glow, t);
    }

    // 刀光拖尾
    updateAndDrawTrail(ctx, f, sk, pose, t, opt);

    // 防御盾 / 受击白光
    drawGuardShield(ctx, C, c, f, t);
    if (flash) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.beginPath(); ctx.ellipse(0, -60, 28, 62, pose.tilt, 0, TAU); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  };

  /* ============================================================
     头像立绘（优先素材，优雅降级）
     ============================================================ */
  // 3:4 新立绘与旧立绘通用适配：限制横向裁切、优先从底部裁切以保住头部与头饰，
  // 不再对修长比例新图硬套旧 Q 版底对齐定点偏移。
  Art.drawAssetFit = function (ctx, img, x, y, w, h, breathe, opts) {
    opts = opts || {};
    const iw = img && img.naturalWidth, ih = img && img.naturalHeight;
    if (!iw || !ih) return false;
    const zoom = breathe == null ? 1 : breathe;
    let sc = Math.max(w / iw, h / ih) * zoom;
    const maxW = w * (opts.maxCropX || 1.12);
    if (iw * sc > maxW) sc = maxW / iw;
    const dw = iw * sc, dh = ih * sc;
    const dx = x + (w - dw) / 2 + (opts.ox || 0);
    const dy = y + (h - dh) * (opts.yBias == null ? 0.62 : opts.yBias) + (opts.oy || 0);
    ctx.drawImage(img, dx, dy, dw, dh);
    return true;
  };

  Art.drawPortrait = function (ctx, c, x, y, w, h, t, opts) {
    opts = opts || {};
    ctx.save();
    rr(ctx, x, y, w, h, 4); ctx.clip();

    // 背景渐变
    const g = ctx.createRadialGradient(x + w * 0.5, y + h * 0.36, 6, x + w * 0.5, y + h * 0.5, Math.max(w, h) * 0.8);
    g.addColorStop(0, rgba(c.color, 0.50));
    g.addColorStop(0.48, rgba(c.dark, 0.88));
    g.addColorStop(1, '#070a14');
    ctx.fillStyle = g; ctx.fillRect(x, y, w, h);

    // 背景符文圆环
    ctx.save();
    ctx.translate(x + w * 0.5, y + h * 0.42);
    ctx.rotate(t * 0.006);
    ctx.strokeStyle = rgba(c.color, 0.38); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(0, 0, w * 0.36, 0, TAU); ctx.stroke();
    ctx.setLineDash([5, 11]);
    ctx.beginPath(); ctx.arc(0, 0, w * 0.44, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
    for (let i = 0; i < 8; i++) {
      const a = i * TAU / 8;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * w * 0.37, Math.sin(a) * w * 0.37);
      ctx.lineTo(Math.cos(a) * w * 0.42, Math.sin(a) * w * 0.42);
      ctx.stroke();
    }
    ctx.restore();

    const A = RZ.Assets;
    // 优先级：v3_portrait → 旧 portrait → chibi → 程序绘制
    const v3 = A && A.get ? A.get('v3_portrait_' + c.id) : null;
    const img = (A && A.portrait && A.portrait(c.id)) || null;
    const chibi = (A && A.chibi && A.chibi(c.id)) || null;
    if (v3 || (img && img !== chibi)) {
      // v3_portrait 为 3:4 上半身 + 武器；旧 portrait 为 747×1024 半身。
      // 两者都按「限制横向裁切 + 头部偏置」适配，不套用旧 Q 版定点偏移。
      const target = v3 || img;
      const breathe = 1 + Math.sin(t * 0.035) * (v3 ? 0.012 : 0.015);
      Art.drawAssetFit(ctx, target, x, y, w, h, breathe, { maxCropX: 1.12, yBias: 0.62 });
      // 元素色光晕叠加
      const eg = ctx.createRadialGradient(x + w * 0.5, y + h * 0.45, w * 0.05, x + w * 0.5, y + h * 0.5, w * 0.72);
      eg.addColorStop(0, rgba(c.color, 0.14));
      eg.addColorStop(1, rgba(c.dark, 0.35));
      ctx.fillStyle = eg; ctx.fillRect(x, y, w, h);
    } else if (chibi && chibi.naturalWidth) {
      // 二级兜底：Q 版立绘素材做头像（底对齐 + 元素色光环）
      const breathe = 1 + Math.sin(t * 0.04 + (c.id ? c.id.length : 0)) * 0.014;
      const s = Math.min((w * 0.92) / chibi.naturalWidth, (h * 0.84) / chibi.naturalHeight) * breathe;
      const dw = chibi.naturalWidth * s, dh = chibi.naturalHeight * s;
      const dx = x + (w - dw) / 2 + Math.sin(t * 0.02) * w * 0.012;
      const dy = y + h - dh - h * 0.04;
      ctx.save();
      const eg = ctx.createRadialGradient(x + w * 0.5, y + h * 0.72, 4, x + w * 0.5, y + h * 0.72, w * 0.62);
      eg.addColorStop(0, rgba(c.color, 0.34));
      eg.addColorStop(1, rgba(c.color, 0));
      ctx.fillStyle = eg; ctx.fillRect(x, y, w, h);
      ctx.restore();
      ctx.drawImage(chibi, dx, dy, dw, dh);
    } else {
      // 降级：放大的程序化半身立绘
      const sc = Math.min(w / 74, h / 104) * 1.05;
      const dummy = {
        uid: -1000 - (c.id ? c.id.charCodeAt(0) : 1), x: x + w * 0.52,
        y: y + h * 0.30 + 103 * sc, vx: 0, vy: 0, facing: 1,
        state: 'idle', stateFrame: Math.floor(t * 2) % 240, qi: 0,
        isPlayer: true, char: c, onGround: true
      };
      ctx.save();
      ctx.translate(dummy.x, dummy.y); ctx.scale(sc, sc);
      ctx.translate(-dummy.x, -dummy.y);
      Art.drawFighter(ctx, dummy, t, { noTrail: true });
      ctx.restore();
    }

    // 底部渐隐：v3 上半身裁切淡出更晚，避免遮住武器与胸甲
    const fadeStart = v3 ? 0.84 : 0.66;
    const fadeAlpha = v3 ? 0.72 : 0.94;
    const fade = ctx.createLinearGradient(0, y + h * fadeStart, 0, y + h);
    fade.addColorStop(0, 'rgba(7,10,20,0)');
    fade.addColorStop(1, 'rgba(7,10,20,' + fadeAlpha + ')');
    ctx.fillStyle = fade; ctx.fillRect(x, y + h * fadeStart, w, h * (1 - fadeStart));

    // 元素色边光
    ctx.strokeStyle = rgba(c.color, 0.35); ctx.lineWidth = 1.2;
    rr(ctx, x + 1, y + 1, w - 2, h - 2, 3); ctx.stroke();

    if (opts.selected) {
      ctx.save();
      ctx.strokeStyle = c.color; ctx.lineWidth = 3;
      ctx.shadowColor = c.color; ctx.shadowBlur = 16;
      rr(ctx, x + 2, y + 2, w - 4, h - 4, 3); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1;
      rr(ctx, x + 5, y + 5, w - 10, h - 10, 2); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  };

  /* ============================================================
     主题背景（素材底图 + 多层程序视差 + 天气）
     ============================================================ */
  const THEMES = {
    street: { sky1: '#080d22', sky2: '#20143a', sky3: '#54244d', fog: '#ff6b9d', ground: '#141a2c', line: '#ff5ca8', accent: '#49e0ff', tile: '#1e2740' },
    bell:   { sky1: '#0a101d', sky2: '#1a293b', sky3: '#3d4c60', fog: '#a7c6e8', ground: '#18212e', line: '#d8b56a', accent: '#ffd98a', tile: '#253244' },
    forge:  { sky1: '#170909', sky2: '#3f160e', sky3: '#8d3214', fog: '#ff7a3c', ground: '#241310', line: '#ff8c3a', accent: '#ffcb5c', tile: '#341c16' },
    moon:   { sky1: '#09071c', sky2: '#211340', sky3: '#4c2a6d', fog: '#c996ff', ground: '#1a1430', line: '#c48cff', accent: '#f2e0ff', tile: '#2b214a' },
    apex:   { sky1: '#090412', sky2: '#280b29', sky3: '#66153d', fog: '#ff4d8d', ground: '#160a1c', line: '#ff4d8d', accent: '#ffd6e8', tile: '#2a1230' }
  };

  function drawBgAsset(ctx, img, camX, stageW, W, H, th) {
    const sc = Math.max(W / img.naturalWidth, H / img.naturalHeight) * 1.08;
    const dw = img.naturalWidth * sc, dh = img.naturalHeight * sc;
    const swing = clamp(.5 + camX / Math.max(1, stageW * .62), 0, 1);
    const dx = -(dw - W) * (0.18 + swing * 0.64);
    const dy = (H - dh) * 0.5;
    ctx.save();
    ctx.globalAlpha = 0.86;
    ctx.drawImage(img, dx, dy, dw, dh);
    // 主题色分级，保证前景可读
    const tint = ctx.createLinearGradient(0, 0, 0, H);
    tint.addColorStop(0, rgba(th.sky1, 0.34));
    tint.addColorStop(0.6, rgba(th.sky2, 0.14));
    tint.addColorStop(1, rgba(th.ground, 0.55));
    ctx.globalAlpha = 1;
    ctx.fillStyle = tint; ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  Art.drawBackground = function (ctx, theme, camX, stageW, t, W, H, lift=0) {
    const th = THEMES[theme] || THEMES.street;
    const gy = RZ.GROUND_Y;
    const img = (RZ.Assets && RZ.Assets.bg && RZ.Assets.bg(theme)) || null;

    // 远景随镜头缓移；上方用天空延展，下方渐隐至地平线。
    ctx.save();
    ctx.translate(0,-lift*.76);
    if (lift>0) {
      ctx.fillStyle=th.sky1;
      ctx.fillRect(0,-lift,W,H+lift);
    }
    // 天空 / 底图
    const sky = ctx.createLinearGradient(0, 0, 0, gy);
    sky.addColorStop(0, th.sky1); sky.addColorStop(0.62, th.sky2); sky.addColorStop(1, th.sky3);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, gy);
    if (img) drawBgAsset(ctx, img, camX, stageW, W, H, th);

    if (!RZ.Perf || RZ.Perf.tier < 2) {
      // 大气光晕
      const glow = ctx.createRadialGradient(W * 0.5, gy * 0.55, 20, W * 0.5, gy * 0.55, W * 0.68);
      glow.addColorStop(0, rgba(th.fog, img ? 0.12 : 0.24));
      glow.addColorStop(1, rgba(th.fog, 0));
      ctx.fillStyle = glow; ctx.fillRect(0, 0, W, gy);

      // 远景微光点（视差 0.07）
      ctx.save();
      for (let i = 0; i < 64; i++) {
        const span = (stageW || 1800) + W;
        const sx = (hash(i * 3.1) * span - camX * 0.07) % span;
        const xx = (sx + span) % span - 100;
        const yy = hash(i * 7.7) * gy * 0.72;
        const tw = 0.3 + 0.55 * Math.abs(Math.sin(t * 0.025 + i));
        ctx.fillStyle = rgba(i % 3 ? th.accent : '#ffffff', tw * (theme === 'forge' ? 0.32 : 0.58));
        const s = theme === 'forge' ? 2.2 : 1.5;
        ctx.fillRect(xx, yy, s, s);
      }
      ctx.restore();
    }

    // 主题远景与中景：只有缺少原画底图时才用程序层兜底。
    // 有底图时再叠一层半透明暗色方块/圆顶会与 AI 绘制的场景对不上，显得像背景破图（旧版 0.44 alpha 叠加）。
    if (!img) {
      ctx.save();
      if (theme === 'street') { drawStreetFar(ctx, camX, t, W, gy, th); drawStreetMid(ctx, camX, t, W, gy, th); }
      else if (theme === 'bell') { drawBellFar(ctx, camX, t, W, gy, th); drawBellMid(ctx, camX, t, W, gy, th); }
      else if (theme === 'forge') { drawForgeFar(ctx, camX, t, W, gy, th); drawForgeMid(ctx, camX, t, W, gy, th); }
      else if (theme === 'moon') { drawMoonFar(ctx, camX, t, W, gy, th); drawMoonMid(ctx, camX, t, W, gy, th); }
      else { drawApexFar(ctx, camX, t, W, gy, th); drawApexMid(ctx, camX, t, W, gy, th); }
      ctx.restore();
    }

    // 天气粒子层（始终完整）
    if (theme === 'street') drawStreetWeather(ctx, camX, t, W, gy, th);
    else if (theme === 'bell') drawBellWeather(ctx, camX, t, W, gy, th);
    else if (theme === 'forge') drawForgeWeather(ctx, camX, t, W, gy, th);
    else if (theme === 'moon') drawMoonWeather(ctx, camX, t, W, gy, th);
    else drawApexWeather(ctx, camX, t, W, gy, th);

    // 近景地面雾带
    const fog = ctx.createLinearGradient(0, gy - 110, 0, gy);
    fog.addColorStop(0, rgba(th.fog, 0));
    fog.addColorStop(1, rgba(th.fog, img ? 0.14 : 0.22));
    ctx.fillStyle = fog; ctx.fillRect(0, gy - 110, W, 110);

    // 暗角
    const vig = ctx.createRadialGradient(W * 0.5, H * 0.42, W * 0.28, W * 0.5, H * 0.5, W * 0.78);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(3,4,10,0.55)');
    ctx.fillStyle = vig; ctx.fillRect(0, 0, W, H);

    if (lift>0) {
      const mist=ctx.createLinearGradient(0,gy-68,0,gy+lift*.76);
      mist.addColorStop(0,rgba(th.ground,0));
      mist.addColorStop(.72,th.ground);
      ctx.fillStyle=mist;ctx.fillRect(0,gy-68,W,70+lift*.76);
    }
    ctx.restore();
    Art.drawGround(ctx, theme, camX, t, W, H, th);
  };

  /* ---------------- 精细地面 ---------------- */
  Art.drawGround = function (ctx, theme, camX, t, W, H, th) {
    th = th || THEMES[theme] || THEMES.street;
    const gy = RZ.GROUND_Y;
    const gh = H - gy;
    const g = ctx.createLinearGradient(0, gy, 0, H);
    g.addColorStop(0, shade(th.ground, 18));
    g.addColorStop(0.35, th.ground);
    g.addColorStop(1, '#04060c');
    ctx.fillStyle = g; ctx.fillRect(0, gy, W, gh);

    ctx.save();
    ctx.beginPath(); ctx.rect(0, gy, W, gh); ctx.clip();

    // 透视地砖 / 金属格栅
    const step = theme === 'forge' ? 84 : theme === 'moon' ? 140 : 112;
    const start = -((camX % step) + step) % step;
    ctx.lineWidth = 1.2;
    for (let x = start - step; x < W + step * 2; x += step) {
      const bottomX = x + (x - W * 0.5) * 0.55;
      ctx.strokeStyle = rgba(th.line, theme === 'forge' ? 0.20 : 0.15);
      ctx.beginPath(); ctx.moveTo(x, gy); ctx.lineTo(bottomX, H); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.045)';
      ctx.beginPath(); ctx.moveTo(x + 2, gy); ctx.lineTo(bottomX + 2, H); ctx.stroke();
      // forge 格栅铆钉
      if (theme === 'forge') {
        ctx.fillStyle = rgba(th.accent, 0.22);
        for (let r = 1; r <= 3; r++) {
          const yy = gy + Math.pow(r / 4, 1.7) * gh;
          const xx = lerp(x, bottomX, Math.pow(r / 4, 1.7));
          ctx.beginPath(); ctx.arc(xx, yy, 1.8, 0, TAU); ctx.fill();
        }
      }
    }
    for (let i = 1; i <= 5; i++) {
      const yy = gy + Math.pow(i / 5, 1.75) * gh;
      ctx.strokeStyle = rgba(th.line, 0.13);
      ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(W, yy); ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.32)';
      ctx.beginPath(); ctx.moveTo(0, yy + 1.5); ctx.lineTo(W, yy + 1.5); ctx.stroke();
    }

    // 主题特色地面纹理
    if (theme === 'street') {
      // 积水反光
      for (let i = 0; i < 9; i++) {
        const span = 2600;
        const rx = ((hash(i * 13) * span - camX * 0.85) % span + span) % span - (span - W) * 0.5 - 150;
        const rw = 90 + hash(i * 21) * 150, ry = gy + 10 + hash(i * 5) * 55;
        const pg = ctx.createLinearGradient(rx, ry, rx + rw, ry);
        pg.addColorStop(0, 'rgba(0,0,0,0)');
        pg.addColorStop(0.5, rgba(i % 2 ? th.line : th.accent, 0.20));
        pg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = pg;
        ctx.beginPath(); ctx.ellipse(rx + rw / 2, ry, rw / 2, 6 + hash(i) * 6, 0, 0, TAU); ctx.fill();
      }
    } else if (theme === 'moon') {
      // 地面月轮法阵倒影
      ctx.save();
      ctx.translate(W * 0.5 - camX * 0.12, gy + 26);
      ctx.scale(1, 0.26);
      ctx.strokeStyle = rgba(th.accent, 0.28); ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, 210, 0, TAU); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, 165, 0, TAU); ctx.stroke();
      for (let i = 0; i < 6; i++) {
        const a = i * TAU / 6 + t * 0.003;
        ctx.beginPath(); ctx.moveTo(Math.cos(a) * 165, Math.sin(a) * 165);
        ctx.lineTo(Math.cos(a + 2.1) * 165, Math.sin(a + 2.1) * 165); ctx.stroke();
      }
      ctx.restore();
    } else if (theme === 'forge') {
      // 熔岩透缝
      for (let i = 0; i < 6; i++) {
        const span = 2200;
        const rx = ((hash(i * 17) * span - camX) % span + span) % span - (span - W) * 0.5 - 100;
        const yy = gy + 12 + hash(i * 9) * 50;
        ctx.strokeStyle = rgba('#ff7a32', 0.28 + Math.sin(t * 0.1 + i) * 0.08);
        ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(rx, yy); ctx.lineTo(rx + 65, yy + 3); ctx.lineTo(rx + 120, yy - 2); ctx.stroke();
      }
    }

    // 地面裂纹 / 焦痕
    for (let i = 0; i < 5; i++) {
      const span = 2400;
      const cx = ((hash(i * 29) * span - camX) % span + span) % span - (span - W) * 0.5 - 80;
      const cy = gy + 16 + hash(i * 37) * 62;
      ctx.strokeStyle = theme === 'apex' ? rgba(th.line, 0.40) : 'rgba(0,0,0,0.35)';
      ctx.lineWidth = theme === 'apex' ? 1.8 : 1.2;
      ctx.beginPath(); ctx.moveTo(cx, cy);
      ctx.lineTo(cx + 14, cy + 4); ctx.lineTo(cx + 26, cy - 3);
      ctx.lineTo(cx + 42, cy + 6); ctx.stroke();
      if (theme === 'apex' || theme === 'forge') {
        ctx.strokeStyle = rgba(th.accent, 0.25); ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.moveTo(cx + 2, cy + 1); ctx.lineTo(cx + 14, cy + 5); ctx.lineTo(cx + 26, cy - 2); ctx.stroke();
      }
    }

    // 倒影光带
    for (let i = 0; i < 7; i++) {
      const span = 2600;
      const rx = ((hash(i * 41) * span - camX * 0.85) % span + span) % span - (span - W) * 0.5 - 120;
      const rw = 80 + hash(i * 23) * 140;
      ctx.globalAlpha = 0.10 + Math.sin(t * 0.06 + i) * 0.04;
      const rg = ctx.createLinearGradient(rx, gy, rx + rw, gy + 50);
      rg.addColorStop(0, 'rgba(0,0,0,0)');
      rg.addColorStop(0.5, i % 2 ? th.line : th.accent);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg; ctx.fillRect(rx, gy + 2, rw, 42);
    }
    ctx.globalAlpha = 1;

    // 边缘接触暗带
    const ao = ctx.createLinearGradient(0, gy, 0, gy + 16);
    ao.addColorStop(0, 'rgba(0,0,0,0.45)'); ao.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = ao; ctx.fillRect(0, gy, W, 16);
    ctx.restore();

    // 发光边缘线
    ctx.save();
    ctx.strokeStyle = rgba(th.line, 0.22); ctx.lineWidth = 9;
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke();
    ctx.strokeStyle = rgba(th.line, 0.85); ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke();
    ctx.strokeStyle = rgba('#ffffff', 0.65); ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(0, gy - 0.5); ctx.lineTo(W, gy - 0.5); ctx.stroke();
    ctx.restore();
  };

  /* ---------------- street：霓虹雨街 ---------------- */
  function drawStreetFar(ctx, camX, t, W, gy, th) {
    ctx.save(); ctx.translate(-camX * 0.14, 0);
    for (let i = -2; i < 26; i++) {
      const bx = i * 112, bh = 230 + hash(i * 9) * 220;
      ctx.fillStyle = '#11142b'; ctx.fillRect(bx, gy - bh, 88, bh);
      ctx.fillStyle = rgba(th.line, 0.20);
      for (let r = 0; r < 9; r++) if (hash(i * 17 + r) > 0.52) ctx.fillRect(bx + 14, gy - bh + 20 + r * 26, 9, 5);
    }
    ctx.restore();
    const mx = W * 0.74 - camX * 0.05;
    ctx.save();
    ctx.strokeStyle = rgba(th.line, 0.72); ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(mx, 148, 64, 0, TAU); ctx.stroke();
    ctx.strokeStyle = rgba(th.accent, 0.45); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(mx, 148, 78, -0.5, 2.3); ctx.stroke();
    ctx.restore();
  }
  function drawStreetMid(ctx, camX, t, W, gy, th) {
    ctx.save(); ctx.translate(-camX * 0.42, 0);
    for (let i = -1; i < Math.ceil(1800 / 160) + 3; i++) {
      const bx = i * 160, bw = 108 + hash(i * 11) * 46, bh = 160 + hash(i * 5) * 210;
      ctx.fillStyle = '#0b1022'; ctx.fillRect(bx, gy - bh, bw, bh);
      ctx.strokeStyle = rgba(i % 2 ? th.line : th.accent, 0.35); ctx.lineWidth = 1.4;
      ctx.strokeRect(bx + 0.5, gy - bh + 0.5, bw - 1, bh);
      for (let r = 0; r < Math.floor(bh / 34); r++) {
        for (let c = 0; c < 3; c++) {
          if (hash(i * 31 + r * 7 + c) > 0.42) {
            const col = i % 2 ? th.line : th.accent;
            ctx.fillStyle = rgba(col, 0.16 + hash(i + r + c) * 0.34);
            ctx.fillRect(bx + 12 + c * 28, gy - bh + 18 + r * 30, 13, 15);
          }
        }
      }
      if (i % 3 === 0) {
        const col = i % 2 ? th.line : th.accent;
        ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(bx + bw + 9, gy - bh + 30); ctx.lineTo(bx + bw + 9, gy - bh + 118); ctx.stroke();
        ctx.strokeStyle = rgba(col, 0.22); ctx.lineWidth = 10;
        ctx.beginPath(); ctx.moveTo(bx + bw + 9, gy - bh + 36); ctx.lineTo(bx + bw + 9, gy - bh + 112); ctx.stroke();
        ctx.restore();
      }
    }
    ctx.restore();
  }
  function drawStreetWeather(ctx, camX, t, W, gy, th) {
    // 霓虹雨丝（两层）
    ctx.save(); ctx.lineCap = 'round';
    for (let i = 0; i < 105; i++) {
      const near = i < 45;
      const span = W + 240;
      const rx = ((hash(i * 5.3) * span - camX * (near ? 0.45 : 0.25) - t * (near ? 2.0 : 1.2)) % span + span) % span - 120;
      const yy = (hash(i * 19.1) * gy + t * (near ? 11 : 7) + hash(i) * 40) % gy;
      ctx.strokeStyle = rgba(i % 7 === 0 ? th.accent : '#bfe6ff', near ? 0.30 : 0.15);
      ctx.lineWidth = near ? 1.3 : 0.8;
      ctx.beginPath(); ctx.moveTo(rx, yy); ctx.lineTo(rx - (near ? 5 : 3), yy + (near ? 20 : 13)); ctx.stroke();
    }
    ctx.restore();
  }

  /* ---------------- bell：沉钟回廊 ---------------- */
  function drawBellFar(ctx, camX, t, W, gy, th) {
    const cx = W * 0.5 - camX * 0.08, cy = 205;
    ctx.save();
    // 钟影
    ctx.fillStyle = 'rgba(4,7,14,0.42)';
    ctx.beginPath(); ctx.moveTo(cx - 88, cy); ctx.quadraticCurveTo(cx - 80, cy - 130, cx, cy - 140);
    ctx.quadraticCurveTo(cx + 80, cy - 130, cx + 88, cy); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = rgba(th.line, 0.65); ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(cx, cy, 118, 0, TAU); ctx.stroke();
    ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, 104, 0, TAU); ctx.stroke();
    for (let i = 0; i < 12; i++) {
      const a = i * TAU / 12;
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * 89, cy + Math.sin(a) * 89);
      ctx.lineTo(cx + Math.cos(a) * 102, cy + Math.sin(a) * 102); ctx.stroke();
    }
    ctx.lineWidth = 4; ctx.strokeStyle = rgba(th.line, 0.88);
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + 56, cy - 34); ctx.stroke();
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx - 22, cy - 76); ctx.stroke();
    ctx.restore();
  }
  function drawBellMid(ctx, camX, t, W, gy, th) {
    ctx.save(); ctx.translate(-camX * 0.40, 0);
    for (let i = -1; i < Math.ceil(1800 / 210) + 3; i++) {
      const bx = i * 210;
      ctx.fillStyle = '#111c2b'; ctx.fillRect(bx, gy - 326, 36, 326);
      ctx.fillStyle = '#1a2739'; ctx.fillRect(bx - 7, gy - 336, 50, 14);
      ctx.fillRect(bx - 7, gy - 16, 50, 16);
      ctx.strokeStyle = rgba(th.line, 0.25); ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(bx + 105, gy - 180, 88, Math.PI, TAU); ctx.stroke();
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(bx + 18, gy - 180); ctx.lineTo(bx + 18, gy);
      ctx.moveTo(bx + 192, gy - 180); ctx.lineTo(bx + 192, gy); ctx.stroke();
      // 烛光壁龛
      const candleX = bx + 105;
      ctx.fillStyle = rgba(th.accent, 0.10 + Math.sin(t * 0.09 + i) * 0.03);
      ctx.beginPath(); ctx.arc(candleX, gy - 145, 42, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffe5a0';
      ctx.beginPath(); ctx.ellipse(candleX, gy - 145, 3 + Math.sin(t * 0.2 + i), 6, 0, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
  function drawBellWeather(ctx, camX, t, W, gy, th) {
    ctx.save();
    for (let i = 0; i < 52; i++) {
      const span = W + 120;
      const xx = ((hash(i * 8) * span - camX * 0.22) % span + span) % span - 60;
      const yy = (hash(i * 15) * gy - t * (0.25 + hash(i) * 0.35) + gy) % gy;
      ctx.fillStyle = rgba(th.accent, 0.25 + hash(i * 3) * 0.35);
      ctx.beginPath(); ctx.arc(xx, yy, 1 + hash(i * 7) * 1.5, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  /* ---------------- forge：熔铁工坊 ---------------- */
  function drawForgeFar(ctx, camX, t, W, gy, th) {
    const off = -camX * 0.12;
    ctx.save(); ctx.translate(off, 0);
    for (let i = -1; i < 14; i++) {
      const x = i * 210 + 60;
      ctx.strokeStyle = '#3a1e16'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, gy - 60); ctx.stroke();
      for (let j = 0; j < 8; j++) {
        ctx.strokeStyle = '#5a3122'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(x, 30 + j * 28, 5, 11, 0, 0, TAU); ctx.stroke();
      }
    }
    ctx.restore();
  }
  function drawForgeMid(ctx, camX, t, W, gy, th) {
    ctx.save(); ctx.translate(-camX * 0.40, 0);
    for (let i = -1; i < Math.ceil(1800 / 250) + 3; i++) {
      const bx = i * 250;
      ctx.fillStyle = '#1b0c0a'; ctx.fillRect(bx, gy - 295, 180, 295);
      const fg = ctx.createLinearGradient(0, gy - 195, 0, gy - 55);
      fg.addColorStop(0, '#ffe38a'); fg.addColorStop(0.45, '#ff7428'); fg.addColorStop(1, '#4e1207');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.moveTo(bx + 34, gy - 55); ctx.lineTo(bx + 34, gy - 148);
      ctx.quadraticCurveTo(bx + 90, gy - 208, bx + 146, gy - 148);
      ctx.lineTo(bx + 146, gy - 55); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#3d2017'; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.moveTo(bx + 30, gy - 55); ctx.lineTo(bx + 30, gy - 152);
      ctx.quadraticCurveTo(bx + 90, gy - 216, bx + 150, gy - 152);
      ctx.lineTo(bx + 150, gy - 55); ctx.stroke();
      // 铁砧剪影
      ctx.fillStyle = '#120807';
      ctx.fillRect(bx + 188, gy - 90, 46, 12);
      ctx.fillRect(bx + 204, gy - 78, 14, 78);
    }
    ctx.restore();
  }
  function drawForgeWeather(ctx, camX, t, W, gy, th) {
    ctx.save();
    // 热浪扭曲带
    for (let i = 0; i < 7; i++) {
      const span = W + 200;
      const xx = ((hash(i * 23) * span - camX * 0.3) % span + span) % span - 100;
      const yy = gy - 30 - hash(i * 11) * 150;
      ctx.strokeStyle = rgba('#ffb060', 0.07);
      ctx.lineWidth = 12 + hash(i) * 10;
      ctx.beginPath();
      ctx.moveTo(xx, gy);
      ctx.bezierCurveTo(xx + Math.sin(t * 0.06 + i) * 18, yy, xx - Math.sin(t * 0.05 + i) * 18, yy - 60, xx, yy - 110);
      ctx.stroke();
    }
    // 火星
    for (let i = 0; i < 68; i++) {
      const span = W + 160;
      const xx = ((hash(i * 4.7) * span - camX * 0.26) % span + span) % span - 80;
      const yy = gy - ((hash(i * 11) * gy + t * (2.0 + hash(i) * 3.2)) % gy);
      ctx.fillStyle = rgba(i % 3 ? '#ff9a3c' : '#ffe08a', 0.4 + hash(i) * 0.55);
      ctx.beginPath(); ctx.arc(xx + Math.sin(t * 0.05 + i) * 10, yy, 1.2 + hash(i * 2) * 1.8, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  /* ---------------- moon：虚月神殿 ---------------- */
  function drawMoonFar(ctx, camX, t, W, gy, th) {
    const mx = W * 0.68 - camX * 0.05, my = 162;
    ctx.save();
    ctx.strokeStyle = rgba(th.accent, 0.16); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(mx, my, 140, 0, TAU); ctx.stroke();
    const mg = ctx.createRadialGradient(mx - 18, my - 18, 12, mx, my, 105);
    mg.addColorStop(0, '#fff8ff'); mg.addColorStop(0.7, '#e3c9ff'); mg.addColorStop(1, '#a26bd8');
    ctx.fillStyle = mg;
    ctx.beginPath(); ctx.arc(mx, my, 96, 0, TAU); ctx.fill();
    ctx.fillStyle = '#140c28';
    ctx.beginPath(); ctx.arc(mx + 25, my - 11, 85, 0, TAU); ctx.fill();
    ctx.strokeStyle = rgba(th.accent, 0.82); ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(mx, my, 103, 0, TAU); ctx.stroke();
    // 月光斜束
    ctx.fillStyle = rgba('#e6c8ff', 0.06);
    ctx.beginPath(); ctx.moveTo(mx - 70, my + 60); ctx.lineTo(mx + 70, my + 60);
    ctx.lineTo(mx + 230, gy); ctx.lineTo(mx - 190, gy); ctx.closePath(); ctx.fill();
    ctx.restore();
    // 地面魔法阵
    ctx.save();
    ctx.translate(W * 0.5 - camX * 0.10, gy - 8);
    ctx.scale(1, 0.22); ctx.rotate(t * 0.004);
    ctx.strokeStyle = rgba(th.accent, 0.30); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 240, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, 195, 0, TAU); ctx.stroke();
    for (let i = 0; i < 6; i++) {
      const a = i * TAU / 6;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * 195, Math.sin(a) * 195);
      ctx.lineTo(Math.cos(a + 2.1) * 195, Math.sin(a + 2.1) * 195); ctx.stroke();
    }
    ctx.restore();
  }
  function drawMoonMid(ctx, camX, t, W, gy, th) {
    ctx.save(); ctx.translate(-camX * 0.42, 0);
    for (let i = -1; i < Math.ceil(1800 / 210) + 3; i++) {
      const bx = i * 210;
      ctx.fillStyle = '#150f2c'; ctx.fillRect(bx, gy - 318, 32, 318);
      ctx.fillRect(bx - 5, gy - 328, 42, 12);
      ctx.strokeStyle = rgba(th.line, 0.30); ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(bx + 105, gy - 180, 88, Math.PI, TAU); ctx.stroke();
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(bx + 17, gy - 180); ctx.lineTo(bx + 17, gy);
      ctx.moveTo(bx + 193, gy - 180); ctx.lineTo(bx + 193, gy); ctx.stroke();
      // 悬挂符灯
      ctx.strokeStyle = rgba(th.accent, 0.35); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(bx + 105, gy - 268); ctx.lineTo(bx + 105, gy - 226); ctx.stroke();
      ctx.fillStyle = rgba(th.accent, 0.65 + Math.sin(t * 0.06 + i) * 0.15);
      ctx.beginPath(); ctx.arc(bx + 105, gy - 220, 5, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
  function drawMoonWeather(ctx, camX, t, W, gy, th) {
    ctx.save();
    for (let i = 0; i < 44; i++) {
      const span = W + 120;
      const xx = ((hash(i * 6.1) * span - camX * 0.30 + Math.sin(t * 0.02 + i) * 28) % span + span) % span - 60;
      const yy = (hash(i * 9.3) * gy + t * (0.9 + hash(i) * 1.2)) % gy;
      ctx.fillStyle = rgba('#f0d4ff', 0.55);
      ctx.beginPath(); ctx.ellipse(xx, yy, 3.6, 1.8, t * 0.03 + i, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  /* ---------------- apex：界痕之巅 ---------------- */
  function drawApexFar(ctx, camX, t, W, gy, th) {
    const cx = W * 0.5 - camX * 0.06;
    ctx.save(); ctx.translate(cx, 235);
    const pulse = 1 + Math.sin(t * 0.05) * 0.06;
    ctx.scale(pulse, pulse);
    ctx.fillStyle = rgba(th.line, 0.09);
    ctx.beginPath(); ctx.moveTo(-130, -260); ctx.lineTo(130, -260); ctx.lineTo(260, 260); ctx.lineTo(-260, 260); ctx.closePath(); ctx.fill();
    const vg = ctx.createLinearGradient(0, -240, 0, 260);
    vg.addColorStop(0, 'rgba(255,77,141,0)');
    vg.addColorStop(0.35, rgba(th.line, 0.85));
    vg.addColorStop(0.5, '#ffe6f0');
    vg.addColorStop(0.65, rgba(th.line, 0.85));
    vg.addColorStop(1, 'rgba(255,77,141,0)');
    ctx.fillStyle = vg;
    ctx.beginPath();
    ctx.moveTo(0, -240); ctx.lineTo(24, -90); ctx.lineTo(-10, -10);
    ctx.lineTo(36, 80); ctx.lineTo(0, 260);
    ctx.lineTo(-30, 90); ctx.lineTo(8, -20); ctx.lineTo(-22, -100);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  function drawApexMid(ctx, camX, t, W, gy, th) {
    ctx.save(); ctx.translate(-camX * 0.42, 0);
    for (let i = -1; i < Math.ceil(1800 / 170) + 3; i++) {
      const bx = i * 170, bh = 140 + hash(i * 13) * 190;
      ctx.fillStyle = '#1b0922';
      ctx.beginPath();
      ctx.moveTo(bx, gy - bh); ctx.lineTo(bx + 118, gy - bh - 12);
      ctx.lineTo(bx + 126, gy); ctx.lineTo(bx - 8, gy); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = rgba(th.line, 0.25); ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(bx + 118, gy - bh - 12); ctx.lineTo(bx + 126, gy); ctx.stroke();
    }
    ctx.restore();
    // 浮空碎岩
    for (let i = 0; i < 18; i++) {
      const span = W + 220;
      const xx = ((hash(i * 13.7) * span - camX * (0.14 + hash(i) * 0.12)) % span + span) % span - 110;
      const yy = 70 + hash(i * 7.9) * 370 + Math.sin(t * 0.02 + i) * 12;
      const sz = 9 + hash(i * 3) * 22;
      ctx.fillStyle = '#251029'; ctx.strokeStyle = rgba(th.line, 0.48); ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(xx - sz, yy); ctx.lineTo(xx - sz * 0.3, yy - sz * 0.75);
      ctx.lineTo(xx + sz, yy - sz * 0.2); ctx.lineTo(xx + sz * 0.4, yy + sz * 0.7);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
  }
  function drawApexWeather(ctx, camX, t, W, gy, th) {
    ctx.save();
    // 裂隙光柱
    for (let i = 0; i < 3; i++) {
      const span = W + 200;
      const xx = ((hash(i * 19) * span - camX * 0.18) % span + span) % span - 100;
      const a = 0.05 + Math.sin(t * 0.04 + i * 2) * 0.02;
      const lg = ctx.createLinearGradient(xx - 34, 0, xx + 34, 0);
      lg.addColorStop(0, 'rgba(255,77,141,0)');
      lg.addColorStop(0.5, rgba(th.line, a));
      lg.addColorStop(1, 'rgba(255,77,141,0)');
      ctx.fillStyle = lg; ctx.fillRect(xx - 34, 0, 68, gy);
    }
    // 星尘
    for (let i = 0; i < 54; i++) {
      const span = W + 120;
      const xx = ((hash(i * 17) * span - camX * 0.25) % span + span) % span - 60;
      const yy = (hash(i * 23) * gy - t * (0.7 + hash(i))) % gy;
      ctx.fillStyle = rgba(i % 2 ? '#ff87b6' : '#ffe0ee', 0.55);
      ctx.beginPath(); ctx.arc(xx, (yy + gy) % gy, 1.4 + hash(i * 5) * 1.4, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  /* ============================================================
     特效绘制
     ============================================================ */
  Art.drawEffect = function (ctx, e, t) {
    if (!e) return;
    const a = clamp((e.life || 1) / (e.maxLife || e.life || 1), 0, 1);
    const col = e.color || '#ffffff';
    ctx.save();

    if (e.kind === 'slash') {
      ctx.translate(e.x, e.y); ctx.rotate(e.angle || 0);
      const r = e.r || 62;
      // 新月刀光：外晕 + 主体 + 白芯
      for (let pass = 0; pass < 3; pass++) {
        ctx.beginPath();
        ctx.arc(0, 0, r, -1.05, 1.05);
        ctx.arc(0, 0, r - (pass === 0 ? 16 : pass === 1 ? 9 : 5), 1.05, -1.05, true);
        ctx.closePath();
        ctx.fillStyle = pass === 0 ? rgba(col, 0.18 * a) : pass === 1 ? rgba(col, 0.75 * a) : rgba('#ffffff', 0.92 * a);
        ctx.fill();
      }
      ctx.strokeStyle = rgba('#ffffff', 0.8 * a); ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(0, 0, r, -1.0, 1.0); ctx.stroke();
    } else if (e.kind === 'ring') {
      ctx.globalAlpha = a;
      const ry = e.ry != null ? e.ry : 0.35;
      ctx.strokeStyle = rgba(col, 0.22); ctx.lineWidth = 12 * a + 3;
      ctx.beginPath(); ctx.ellipse(e.x, e.y, e.r, e.r * ry, 0, 0, TAU); ctx.stroke();
      ctx.strokeStyle = col; ctx.lineWidth = 3.5 * a + 1;
      ctx.beginPath(); ctx.ellipse(e.x, e.y, e.r, e.r * ry, 0, 0, TAU); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.ellipse(e.x, e.y, e.r * 0.98, e.r * ry * 0.98, 0, 0, TAU); ctx.stroke();
    } else if (e.kind === 'spark') {
      ctx.globalAlpha = a;
      const sz = Math.max(0.6, (e.size || 4) * a);
      ctx.fillStyle = rgba(col, 0.30);
      ctx.beginPath(); ctx.arc(e.x, e.y, sz * 2.4, 0, TAU); ctx.fill();
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(e.x, e.y, sz, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(e.x, e.y, sz * 0.45, 0, TAU); ctx.fill();
      if (e.vx != null) {
        ctx.strokeStyle = rgba(col, 0.5); ctx.lineWidth = sz * 0.55; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(e.x - (e.vx || 0) * 2.2, e.y - (e.vy || 0) * 2.2); ctx.stroke();
      }
    } else if (e.kind === 'line') {
      ctx.globalAlpha = a;
      ctx.lineCap = 'round';
      ctx.strokeStyle = rgba(col, 0.22); ctx.lineWidth = (e.size || 5) * a * 3 + 4;
      ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(e.x2, e.y2); ctx.stroke();
      ctx.strokeStyle = col; ctx.lineWidth = (e.size || 5) * a + 1;
      ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(e.x2, e.y2); ctx.stroke();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1, (e.size || 5) * a * 0.38);
      ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(e.x2, e.y2); ctx.stroke();
    } else if (e.kind === 'afterimage') {
      if (e.fighter) Art.drawFighter(ctx, e.fighter, t, {
        ghost: true, ghostColor: e.color || e.fighter.char.color, alpha: a * 0.34, showWeapon: true
      });
    } else if (e.kind === 'text') {
      ctx.globalAlpha = a;
      const size = e.size || 22;
      ctx.font = '900 ' + size + 'px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(5,7,14,0.92)'; ctx.lineWidth = Math.max(3, size * 0.22);
      ctx.strokeText(e.text, e.x, e.y);
      ctx.strokeStyle = rgba(col, 0.45); ctx.lineWidth = 2;
      ctx.strokeText(e.text, e.x, e.y);
      ctx.fillStyle = col; ctx.fillText(e.text, e.x, e.y);
    } else if (e.kind === 'impact') {
      ctx.translate(e.x, e.y); ctx.globalAlpha = a;
      const r = (e.r || 46) * (1.3 - a * 0.3);
      ctx.fillStyle = rgba(col, 0.20);
      ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
      // 十字星芒
      for (let i = 0; i < 4; i++) {
        ctx.save(); ctx.rotate(i * Math.PI / 4 + (e.angle || 0));
        ctx.fillStyle = i % 2 ? '#ffffff' : rgba(col, 0.85);
        ctx.beginPath();
        ctx.moveTo(0, -r * 1.25); ctx.lineTo(3.5, 0); ctx.lineTo(0, r * 1.25); ctx.lineTo(-3.5, 0);
        ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(0, 0, 6 * a + 2, 0, TAU); ctx.fill();
    } else if (e.kind === 'speedline') {
      ctx.globalAlpha = a * 0.7;
      const ang = e.angle || 0;
      ctx.translate(e.x, e.y); ctx.rotate(ang);
      for (let i = 0; i < 6; i++) {
        const yy = (i - 2.5) * (e.spread || 14);
        const len = (e.len || 120) * (0.5 + hash(i * 3 + (e.seed || 0)) * 0.7);
        ctx.strokeStyle = i % 2 ? rgba('#ffffff', 0.7) : rgba(col, 0.65);
        ctx.lineWidth = 1 + (i % 3) * 0.8;
        ctx.beginPath(); ctx.moveTo(-len * 0.5, yy); ctx.lineTo(len * 0.5, yy); ctx.stroke();
      }
    } else if (e.kind === 'crack') {
      ctx.globalAlpha = a;
      const n = e.segs || 7, len = e.len || 90;
      let px = e.x, py = e.y;
      const pts = [{ x: px, y: py }];
      for (let i = 1; i <= n; i++) {
        const ang = (e.angle || 0) + (hash((e.seed || 1) * 13 + i) - 0.5) * 1.4;
        px += Math.cos(ang) * (len / n);
        py += Math.sin(ang) * (len / n) * 0.35;
        pts.push({ x: px, y: py });
      }
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.strokeStyle = rgba(col, 0.30); ctx.lineWidth = 10;
      ctx.beginPath(); pts.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)); ctx.stroke();
      ctx.strokeStyle = col; ctx.lineWidth = 3;
      ctx.beginPath(); pts.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)); ctx.stroke();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.2;
      ctx.beginPath(); pts.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)); ctx.stroke();
    } else if (e.kind === 'shock') {
      ctx.globalAlpha = a;
      const r = e.r || 60;
      for (let i = 0; i < 3; i++) {
        ctx.strokeStyle = rgba(i === 0 ? '#ffffff' : col, a * (0.8 - i * 0.22));
        ctx.lineWidth = 3 - i * 0.7;
        ctx.beginPath();
        ctx.ellipse(e.x, e.y, r + i * 12, (r + i * 12) * (e.ry || 0.28), 0, -Math.PI, 0);
        ctx.stroke();
      }
    }
    ctx.restore();
  };

  /* ============================================================
     飞行物：回旋冰刃 / 熔岩冲击波 / 咒弹·渊星弹
     ============================================================ */
  Art.drawProjectile = function (ctx, p, t) {
    ctx.save();
    const col = p.color || '#ffffff';
    const dir = p.dir || (p.vx >= 0 ? 1 : -1);
    const fade = clamp(p.life / Math.max(1, p.maxLife || p.life), 0, 1);

    // 通用拖尾
    const tvx = p.vx || 0, tvy = p.vy || 0;
    const tlen = Math.hypot(tvx, tvy) || 1;
    const tail = (len, w, alpha) => {
      ctx.save();
      ctx.rotate(Math.atan2(tvy, tvx));
      const g = ctx.createLinearGradient(-len, 0, 0, 0);
      g.addColorStop(0, rgba(col, 0));
      g.addColorStop(1, rgba(col, alpha));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(-len, 0); ctx.quadraticCurveTo(-len * 0.4, -w, 0, -w * 0.45);
      ctx.lineTo(0, w * 0.45); ctx.quadraticCurveTo(-len * 0.4, w, -len, 0);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    };

    if (p.style === 'blade') {
      ctx.translate(p.x, p.y);
      tail(54, 15, 0.42 * fade);
      ctx.rotate(p.rot || 0);
      const w = p.w || 46, h = p.h || 46;
      // 外晕
      ctx.fillStyle = rgba(col, 0.16);
      ctx.beginPath(); ctx.arc(0, 0, w * 0.72, 0, TAU); ctx.fill();
      // 四叶冰刃
      for (let pass = 0; pass < 2; pass++) {
        ctx.beginPath();
        for (let i = 0; i < 4; i++) {
          const a = i * Math.PI / 2;
          const R = pass === 0 ? w * 0.68 : w * 0.52;
          ctx.lineTo(Math.cos(a) * R, Math.sin(a) * R);
          ctx.lineTo(Math.cos(a + Math.PI / 4) * w * 0.17, Math.sin(a + Math.PI / 4) * h * 0.17);
        }
        ctx.closePath();
        ctx.fillStyle = pass === 0 ? rgba(col, 0.82) : 'rgba(220,246,255,0.58)';
        ctx.fill();
        ctx.strokeStyle = pass === 0 ? '#ffffff' : rgba(col, 0.9);
        ctx.lineWidth = 1.4; ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(0, 0, w * 0.34, 0, TAU); ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(0, 0, 3.5, 0, TAU); ctx.fill();
    } else if (p.style === 'wave') {
      ctx.translate(p.x, p.y);
      ctx.scale(dir, 1);
      const w = p.w || 62, h = p.h || 46;
      tail(w * 0.9, h * 0.42, 0.35 * fade);
      // 熔岩浪 crest
      const gr = ctx.createLinearGradient(-w * 0.6, 0, w * 0.55, 0);
      gr.addColorStop(0, rgba(col, 0));
      gr.addColorStop(0.45, rgba(col, 0.85));
      gr.addColorStop(0.88, '#ffe08a');
      gr.addColorStop(1, '#ffffff');
      ctx.fillStyle = rgba(col, 0.22);
      ctx.beginPath();
      ctx.moveTo(-w * 0.7, h * 0.5);
      ctx.quadraticCurveTo(-w * 0.15, -h * 1.35, w * 0.6, h * 0.1);
      ctx.lineTo(w * 0.4, h * 0.55); ctx.closePath(); ctx.fill();
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.moveTo(-w * 0.55, h * 0.48);
      ctx.quadraticCurveTo(-w * 0.1, -h * 1.15, w * 0.52, h * 0.05);
      ctx.quadraticCurveTo(w * 0.30, h * 0.30, w * 0.34, h * 0.48);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#fff6cc'; ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-w * 0.52, h * 0.45);
      ctx.quadraticCurveTo(-w * 0.1, -h * 1.05, w * 0.5, h * 0.06);
      ctx.stroke();
      // 飞溅火星
      for (let i = 0; i < 4; i++) {
        const fxx = -w * 0.2 + hash(i * 7 + (t >> 2)) * w * 0.7;
        const fyy = -h * (0.4 + hash(i * 11 + (t >> 2)) * 0.6);
        ctx.fillStyle = rgba('#ffe08a', 0.7);
        ctx.beginPath(); ctx.arc(fxx, fyy, 1.8, 0, TAU); ctx.fill();
      }
    } else {
      // orb 咒弹 / 渊星弹
      ctx.translate(p.x, p.y);
      tail((p.w || 34) * 2.0, (p.w || 34) * 0.55, 0.40 * fade);
      const R = (p.w || 34) * 0.56;
      const gr = ctx.createRadialGradient(0, 0, 1, 0, 0, R * 1.8);
      gr.addColorStop(0, '#ffffff');
      gr.addColorStop(0.26, rgba(col, 0.95));
      gr.addColorStop(0.62, rgba(col, 0.35));
      gr.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = gr;
      ctx.beginPath(); ctx.arc(0, 0, R * 1.8, 0, TAU); ctx.fill();
      // 旋转符文环
      ctx.strokeStyle = rgba('#ffffff', 0.85); ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(0, 0, R * 0.95, t * 0.1, t * 0.1 + 4.3); ctx.stroke();
      ctx.strokeStyle = rgba(col, 0.8); ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(0, 0, R * 1.2, -t * 0.07, -t * 0.07 + 2.6); ctx.stroke();
      for (let i = 0; i < 4; i++) {
        const a = t * 0.08 + i * TAU / 4;
        ctx.fillStyle = rgba('#ffffff', 0.85);
        ctx.beginPath(); ctx.arc(Math.cos(a) * R * 1.2, Math.sin(a) * R * 1.2, 1.6, 0, TAU); ctx.fill();
      }
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(0, 0, R * 0.28, 0, TAU); ctx.fill();
    }
    ctx.restore();
  };

  Art.rgba = rgba;
  Art.shade = shade;
  Art._trails = Art._trails || {};
  RZ.Art = Art;
})(window.RZ);
