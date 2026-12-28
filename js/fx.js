/* ============================================================
   界痕·零式 / RIFT ZERO — 特效系统 V2
   分层粒子 / 多层命中冲击 / 新月刀光 / 镜头震动缩放 / 全屏覆盖层
   ============================================================ */
window.RZ = window.RZ || {};

(function (RZ) {
  'use strict';

  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOut = t => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

  const tier = () => RZ.Perf ? RZ.Perf.tier : 0;
  const particleLimit = () => tier() === 2 ? 72 : tier() === 1 ? 180 : 600;
  const density = n => Math.ceil(n * (tier() === 2 ? .28 : tier() === 1 ? .58 : 1));
  const MAX_EFFECTS = 760;
  const PARTICLE_KINDS = { spark: 1, smoke: 1, crystal: 1, bolt: 1, ember: 1, debris: 1 };
  const isParticle = k => !!PARTICLE_KINDS[k];

  const effects = [];
  let seq = 0;
  let particleCount = 0;

  // 镜头状态
  let shakeAmt = 0, shakeX = 0, shakeY = 0, pulse = 0;
  let dirX = 0, dirY = 0;
  let zoomTarget = 1, zoomCur = 1;
  let flashAlpha = 0, flashColor = '#ffffff';
  let speedPower = 0;

  // 全屏速度线固定种子（避免每帧乱跳）
  const speedSeeds = [];
  for (let i = 0; i < 72; i++) {
    speedSeeds.push({
      ang: (i / 72) * TAU + (Math.random() - 0.5) * 0.09,
      off: Math.random(),
      len: 0.55 + Math.random() * 0.85,
      w: 0.8 + Math.random() * 2.4,
      tint: Math.random()
    });
  }

  /* ---------------- 颜色工具 ---------------- */
  function rgbOf(h) {
    if (!h || typeof h !== 'string') return [255, 255, 255];
    if (h[0] === 'r') {
      const m = h.match(/(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
      return m ? [+m[1], +m[2], +m[3]] : [255, 255, 255];
    }
    if (h[0] !== '#') return [255, 255, 255];
    let s = h.slice(1);
    if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    const n = parseInt(s, 16);
    if (isNaN(n)) return [255, 255, 255];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgba(h, a) {
    const c = rgbOf(h);
    return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + clamp(a, 0, 1).toFixed(3) + ')';
  }
  function mixWhite(h, k) {
    const c = rgbOf(h);
    return 'rgb(' + Math.round(lerp(c[0], 255, k)) + ',' + Math.round(lerp(c[1], 255, k)) + ',' + Math.round(lerp(c[2], 255, k)) + ')';
  }

  /* ---------------- 粒子工厂 ---------------- */
  function makeParticle(kind, x, y, vx, vy, color, size, life, extra) {
    return Object.assign({
      kind, x, y, px: x, py: y, vx, vy,
      color: color || '#ffffff', size: size || 3,
      grav: 0, drag: 0.96, dragY: null,
      life, maxLife: life
    }, extra || {});
  }

  function pushParticle(e) {
    if (particleCount >= particleLimit()) return;
    FX.push(e);
  }

  /* ============================================================
     对外接口
     ============================================================ */
  const FX = {
    get particleCount() { return particleCount; },
    clear: function () {
      effects.length = 0;
      particleCount = 0;
      pulse = shakeAmt = shakeX = shakeY = dirX = dirY = 0;
      zoomTarget = zoomCur = 1;
      flashAlpha = 0; flashColor = '#ffffff';
      speedPower = 0;
    },

    push: function (e) {
      if (!e) return;
      e.life = e.life || 20;
      if (e.maxLife == null) e.maxLife = e.life;
      e.id = ++seq;
      if (e.x != null) { e.px = e.x; e.py = e.y; }
      if (isParticle(e.kind)) particleCount++;
      effects.push(e);
      if (effects.length > MAX_EFFECTS) {
        for (let i = 0; i < effects.length; i++) {
          if (isParticle(effects[i].kind)) particleCount--;
          effects.splice(i, 1);
          if (effects.length <= MAX_EFFECTS) break;
        }
      }
    },

    shake: function (a) { shakeAmt = Math.max(shakeAmt, a || 0); },

    directionalShake: function (dx, dy, amount) {
      const len = Math.hypot(dx || 0, dy || 0) || 1;
      const a = amount || 6;
      dirX += (dx || 0) / len * a;
      dirY += (dy || 0) / len * a;
      dirX = clamp(dirX, -26, 26);
      dirY = clamp(dirY, -26, 26);
      shakeAmt = Math.max(shakeAmt, a * .20);
    },

    getShake: function () { return { x: shakeX + dirX, y: shakeY + dirY }; },

    zoom: function (amount) {
      if (amount == null || !isFinite(amount)) return;
      // 0.55~1.7 视为绝对目标值（如 zoom(1.08)），其余视为增量冲击（如 zoom(0.06)）
      if (amount > 0.55 && amount < 1.7) zoomTarget = clamp(amount, 0.85, 1.32);
      else zoomTarget = clamp(zoomTarget + amount, 0.85, 1.35);
    },
    getZoom: function () { return zoomCur; },

    flash: function (alpha, color) {
      flashAlpha = Math.max(flashAlpha, clamp(alpha || 0, 0, 0.95));
      if (color) flashColor = color;
    },
    getFlash: function () { return { alpha: flashAlpha, color: flashColor }; },

    speedLines: function (power) {
      speedPower = Math.max(speedPower, clamp(power || 0, 0, 1.8));
    },

    /* ---------- 通用粒子爆散 ---------- */
    burst: function (x, y, color, count, opt) {
      opt = opt || {};
      const spd = opt.speed || 5;
      const spread = opt.spread || 1.6;
      const type = opt.type || 'spark';
      const n = Math.min(density(Math.min(count || 0, 90)), Math.max(0, particleLimit() - particleCount));
      for (let i = 0; i < n; i++) {
        const a = opt.angle != null
          ? opt.angle + (Math.random() - 0.5) * spread
          : Math.random() * TAU;
        const s = spd * (0.28 + Math.random() * 1.05);
        const vx = Math.cos(a) * s;
        const vy = Math.sin(a) * s - (opt.lift || 0);
        const t = type === 'mixed'
          ? (i % 5 === 0 ? 'ember' : (i % 7 === 0 ? 'crystal' : 'spark'))
          : type;
        const sz = (opt.size || 4) * (0.5 + Math.random() * 0.9);
        const life = (opt.life || 14) + Math.random() * 14;
        if (t === 'smoke') {
          pushParticle(makeParticle('smoke', x, y, vx * 0.45, vy * 0.4 - 0.3,
            color, sz * 2.4, life + 10, { drag: 0.94, sizeGrow: 0.16 }));
        } else if (t === 'crystal') {
          pushParticle(makeParticle('crystal', x, y, vx, vy,
            i % 4 === 0 ? '#ffffff' : color, sz * 1.3, life + 6,
            { grav: opt.grav != null ? opt.grav * 0.6 : 0.1, rot: Math.random() * TAU, spin: (Math.random() - 0.5) * 0.36, drag: 0.97 }));
        } else if (t === 'bolt') {
          pushParticle(makeParticle('bolt', x, y, vx * 1.4, vy * 1.4,
            i % 3 === 0 ? '#ffffff' : color, sz * 0.9, 7 + Math.random() * 7,
            { grav: 0.02, drag: 0.92, seed: Math.random() * 100, segs: 3 + (i % 3) }));
        } else if (t === 'ember') {
          pushParticle(makeParticle('ember', x, y, vx * 0.35, vy * 0.25 - 1.1,
            i % 3 === 0 ? '#ffffff' : color, sz * 0.7, life + 14,
            { grav: -0.025, drag: 0.985, sway: Math.random() * TAU, swayAmp: 0.3 + Math.random() * 0.6 }));
        } else {
          pushParticle(makeParticle('spark', x, y, vx, vy,
            i % 4 === 0 ? '#ffffff' : color, sz, life,
            { grav: opt.grav != null ? opt.grav : 0.18, drag: 0.955, dragY: 0.985 }));
        }
      }
      // 附加少量烟尘，增强体积感
      if (opt.smoke !== false && type === 'spark' && count >= 10) {
        for (let i = 0; i < Math.min(4, Math.ceil(count / 8)); i++) {
          const a = Math.random() * TAU;
          pushParticle(makeParticle('smoke', x, y, Math.cos(a) * spd * 0.22, Math.sin(a) * spd * 0.18 - 0.4,
            color, 7 + Math.random() * 6, 20 + Math.random() * 12, { drag: 0.93, sizeGrow: 0.22 }));
        }
      }
    },

    /* ---------- 多层命中冲击 ---------- */
    impact: function (x, y, color, power, angle) {
      const p = clamp(power || 1, 0.5, 3.5);
      color = color || '#ffffff';
      const rays = [];
      const rayCount = Math.max(5, density(8 + p * 2 + Math.random() * 3));
      for (let i = 0; i < rayCount; i++) {
        rays.push({
          ang: (i / rayCount) * TAU + (Math.random() - 0.5) * 0.28,
          len: (28 + Math.random() * 46) * (0.72 + p * 0.32),
          w: 1.6 + Math.random() * 2.6
        });
      }
      FX.push({
        kind: 'star', x, y, color, power: p, rays,
        rot: angle == null ? Math.random() * .4 : angle, life: 9 + Math.round(p * 2), maxLife: 9 + Math.round(p * 2)
      });

      // 冲击气浪：椭圆形地面波 + 元素圆环
      FX.push({ kind: 'ring', x, y, color, r: 14 + p * 8, ry: 0.42, grow: 5.2 + p * 1.9, life: 15 + Math.round(p * 2), maxLife: 15 + Math.round(p * 2) });
      FX.push({ kind: 'ring', x, y, color: mixWhite(color, 0.65), r: 8 + p * 4, ry: 0.9, grow: 3.2 + p * 1.2, life: 11 + Math.round(p), maxLife: 11 + Math.round(p) });

      // 高速火花（带拖尾与重力）
      const sparks = density(10 + p * 7);
      for (let i = 0; i < sparks; i++) {
        const a = Math.random() * TAU;
        const s = (4.5 + Math.random() * 7.5) * (0.7 + p * 0.35);
        pushParticle(makeParticle('spark', x, y, Math.cos(a) * s, Math.sin(a) * s - 0.8,
          i % 4 === 0 ? '#ffffff' : color, (2.2 + Math.random() * 2.6) * (0.8 + p * 0.15),
          11 + Math.random() * 14, { grav: 0.22, drag: 0.95, dragY: 0.98 }));
      }
      // 结晶/符文碎片
      for (let i = 0; i < density(3 + p * 2); i++) {
        const a = Math.random() * TAU, s = 3 + Math.random() * 5 * p;
        pushParticle(makeParticle('crystal', x, y, Math.cos(a) * s, Math.sin(a) * s - 1,
          i % 2 ? mixWhite(color, 0.5) : color, 3 + Math.random() * 3, 18 + Math.random() * 12,
          { grav: 0.12, rot: Math.random() * TAU, spin: (Math.random() - 0.5) * 0.35, drag: 0.97 }));
      }
      // 烟尘
      for (let i = 0; i < density(3 + p * 2); i++) {
        const a = Math.random() * TAU;
        pushParticle(makeParticle('smoke', x, y, Math.cos(a) * (1.4 + p * 0.5), Math.sin(a) * 1.1 - 0.5,
          color, 8 + Math.random() * 7, 18 + Math.random() * 12, { drag: 0.93, sizeGrow: 0.26 }));
      }
      // 上升光点
      for (let i = 0; i < Math.round(2 + p); i++) {
        pushParticle(makeParticle('ember', x + (Math.random() - 0.5) * 24, y + (Math.random() - 0.5) * 18,
          (Math.random() - 0.5) * 1.6, -1.2 - Math.random() * 1.6,
          color, 2 + Math.random() * 2, 20 + Math.random() * 16,
          { grav: -0.02, drag: 0.985, sway: Math.random() * TAU, swayAmp: 0.5 }));
      }

      FX.shake(Math.min(6, .55 + p * p * .4));
      FX.zoom(0.016 + p * 0.021);
      FX.flash(Math.min(.32, .025 + p * .048), mixWhite(color, .55));
      if (p >= 1.8) FX.speedLines(0.28 + p * 0.16);
    },

    /* ---------- 新月刀光 ---------- */
    slash: function (x, y, color, angle, r, life) {
      const l = life || 10;
      FX.push({
        kind: 'slash', x, y, color: color || '#ffffff',
        angle: angle || 0, r: r || 62, sweep: 2.05,
        life: l, maxLife: l, rot: 0
      });
      // 刀光沿线散落细碎光屑
      const a0 = angle || 0;
      for (let i = 0; i < 4; i++) {
        const a = a0 + (Math.random() - 0.5) * 1.8;
        const rr = (r || 62) * (0.7 + Math.random() * 0.35);
        const sx = x + Math.cos(a) * rr, sy = y + Math.sin(a) * rr;
        pushParticle(makeParticle('spark', sx, sy,
          Math.cos(a) * (2 + Math.random() * 3), Math.sin(a) * (2 + Math.random() * 3),
          i % 2 ? color : '#ffffff', 1.8 + Math.random() * 1.6, 8 + Math.random() * 7,
          { grav: 0.06, drag: 0.94 }));
      }
    },

    /* ---------- 冲击圆环 ---------- */
    ring: function (x, y, color, r, ry, life) {
      const l = life || 18;
      FX.push({ kind: 'ring', x, y, color, r: r || 60, ry: ry != null ? ry : 0.35, grow: 3.5, life: l, maxLife: l });
    },

    /* ---------- 光束/连线 ---------- */
    line: function (x, y, x2, y2, color, size, life) {
      const l = life || 12;
      FX.push({ kind: 'line', x, y, x2, y2, color, size: size || 5, life: l, maxLife: l });
    },

    /* ---------- 浮动伤害数字 ---------- */
    text: function (x, y, text, color, size, life, opt) {
      opt = opt || {};
      const crit = !!opt.crit || (typeof size === 'number' && size >= 28) || /[!！]/.test(String(text));
      const l = life || 34;
      FX.push({
        kind: 'text', x, y, text: String(text), color: color || '#ffffff',
        size: size || 20, crit, vy: -0.9, vx: (Math.random() - 0.5) * 0.35,
        life: l, maxLife: l
      });
    },

    /* ---------- 角色残影 ---------- */
    afterimage: function (fighter, color, life) {
      if (!fighter) return;
      const l = clamp(life || 12, 8, 16);
      // 浅拷贝冻结姿态，避免残影跟随本体移动
      const snap = Object.assign({}, fighter, {visualFacing: fighter.visualFacing || fighter.facing});
      FX.push({
        kind: 'afterimage', fighter: snap,
        color: color || (snap.char && snap.char.color) || '#7ce9ff',
        life: l, maxLife: l
      });
    },

    /* ---------- 地面裂纹 ---------- */
    groundCrack: function (x, y, color) {
      color = color || '#ff8a3d';
      const branches = [];
      const count = 5 + Math.floor(Math.random() * 3);
      for (let i = 0; i < count; i++) {
        const side = i % 2 ? 1 : -1;
        let ang = (Math.random() - 0.5) * 0.72 + (side > 0 ? 0 : Math.PI);
        let px = 0, py = 0;
        const seg = 3 + Math.floor(Math.random() * 3);
        const pts = [{ x: 0, y: 0 }];
        for (let j = 0; j < seg; j++) {
          const len = 14 + Math.random() * 26;
          px += Math.cos(ang) * len;
          py += Math.sin(ang) * len * 0.52;
          pts.push({ x: px, y: py });
          ang += (Math.random() - 0.5) * 0.9;
          // 分叉
          if (j >= 1 && Math.random() < 0.55) {
            const ba = ang + (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.5);
            branches.push({
              pts: [{ x: px, y: py }, { x: px + Math.cos(ba) * (12 + Math.random() * 20), y: py + Math.sin(ba) * (7 + Math.random() * 12) }],
              sub: true
            });
          }
        }
        branches.push({ pts, sub: false });
      }
      const l = 32;
      FX.push({ kind: 'crack', x, y, color, branches, life: l, maxLife: l });
      FX.dust(x, y, 9);
      FX.ring(x, y + 2, color, 26, 0.16, 20);
    },

    /* ---------- 落地/冲刺烟尘 ---------- */
    dust: function (x, y, count) {
      const n = density(clamp(count || 6, 1, 24));
      for (let i = 0; i < n; i++) {
        const dir = i % 2 ? 1 : -1;
        const v = (0.8 + Math.random() * 2.8) * dir;
        pushParticle(makeParticle('smoke', x + (Math.random() - 0.5) * 18, y - Math.random() * 4,
          v, -0.4 - Math.random() * 1.2,
          i % 3 === 0 ? '#d8dfe8' : '#9aa6b8', 6 + Math.random() * 8,
          18 + Math.random() * 14, { grav: -0.012, drag: 0.92, sizeGrow: 0.24 }));
      }
      for (let i = 0; i < Math.ceil(n / 3); i++) {
        const dir = i % 2 ? 1 : -1;
        pushParticle(makeParticle('debris', x, y - 2, dir * (1.5 + Math.random() * 3), -1.2 - Math.random() * 2.2,
          '#a8b4c8', 1.8 + Math.random() * 2, 14 + Math.random() * 10,
          { grav: 0.22, drag: 0.97, rot: Math.random() * TAU, spin: (Math.random() - 0.5) * 0.4, groundY: y }));
      }
    },

    /* ============================================================
       更新
       ============================================================ */
    update: function () {
      let alive = 0;
      for (let i = 0; i < effects.length; i++) {
        const e = effects[i];
        e.px = e.x; e.py = e.y;
        e.life--;

        if (e.vx != null) {
          const vx0 = e.vx, vy0 = e.vy;
          e.x += vx0;
          e.y += vy0;
          e.vy += e.grav || 0;
          const d = e.drag != null ? e.drag : 0.96;
          e.vx *= d;
          e.vy *= e.dragY != null ? e.dragY : d;
          if (e.sway) e.x += Math.sin(e.life * 0.22 + e.sway) * (e.swayAmp || 0.4);
          if (e.groundY != null && e.y >= e.groundY && e.vy > 0) {
            e.y = e.groundY;
            e.vy *= -0.35;
            e.vx *= 0.7;
          }
        }
        if (e.grow) {
          const k = 0.35 + 0.9 * (e.life / e.maxLife);
          e.r += e.grow * k;
        }
        if (e.spin) e.rot = (e.rot || 0) + e.spin;
        if (e.sizeGrow) e.size += e.sizeGrow;
        if (e.kind === 'text') {
          e.y += e.vy;
          e.vy *= 0.955;
          e.x += e.vx || 0;
        }

        if (e.life <= 0) {
          if (isParticle(e.kind)) particleCount--;
        } else effects[alive++] = e;
      }
      effects.length = alive;

      // 方向冲击主导位移，余震按固定节拍衰减，避免连续命中时画面上下乱跳。
      if (shakeAmt > 0.15) {
        pulse = (pulse + 1) & 3;
        shakeX = (pulse === 1 ? 1 : pulse === 3 ? -1 : 0) * shakeAmt;
        shakeY = (pulse === 2 ? -.65 : pulse === 0 ? .65 : 0) * shakeAmt;
        shakeAmt *= .67;
      } else { pulse = shakeAmt = shakeX = shakeY = 0; }
      dirX *= .63; dirY *= .63;
      if (Math.abs(dirX) < 0.08) dirX = 0;
      if (Math.abs(dirY) < 0.08) dirY = 0;

      // 缩放平滑回落：命中瞬间“推近快、回弹缓”
      zoomTarget = lerp(zoomTarget, 1, 0.095);
      zoomCur = lerp(zoomCur, zoomTarget, 0.36);
      if (Math.abs(zoomCur - 1) < 0.0008) zoomCur = 1;

      // 闪光与速度线衰减
      flashAlpha *= 0.78;
      if (flashAlpha < 0.004) flashAlpha = 0;
      speedPower *= 0.885;
      if (speedPower < 0.005) speedPower = 0;
    },

    _list: function () { return effects; },

    /* ============================================================
       绘制：世界坐标层
       ============================================================ */
    draw: function (ctx, t) {
      for (let i = 0; i < effects.length; i++) {
        if (effects[i].kind === 'afterimage') renderEffect(ctx, effects[i], t);
      }
      for (let i = 0; i < effects.length; i++) {
        if (effects[i].kind !== 'afterimage') renderEffect(ctx, effects[i], t);
      }
    },

    drawLayer: function (ctx, t, layer) {
      if (layer === 'afterimage') {
        for (let i = 0; i < effects.length; i++) {
          if (effects[i].kind === 'afterimage') renderEffect(ctx, effects[i], t);
        }
      } else if (layer === 'normal') {
        for (let i = 0; i < effects.length; i++) {
          if (effects[i].kind !== 'afterimage') renderEffect(ctx, effects[i], t);
        }
      } else {
        FX.draw(ctx, t);
      }
    },

    /* ============================================================
       绘制：全屏覆盖层（速度线 / 闪光 / 暗角）
       ============================================================ */
    drawOverlay: function (ctx, t, W, H) {
      if (!W || !H) return;
      ctx.save();
      const cx = W * 0.5, cy = H * 0.46;
      const diag = Math.hypot(W, H) * 0.5;

      // 暗角：常驻轻微压边，高速/缩放时增强
      const vig = clamp(0.24 + speedPower * 0.12 + (zoomCur - 1) * 0.45, 0.15, 0.62);
      if (tier() < 2) {
        const vg = ctx.createRadialGradient(cx, cy, diag * 0.42, cx, cy, diag * 1.12);
        vg.addColorStop(0, 'rgba(0,0,0,0)');
        vg.addColorStop(1, 'rgba(2,3,10,' + vig.toFixed(3) + ')');
        ctx.fillStyle = vg;
        ctx.fillRect(0, 0, W, H);
      }
      // 全屏径向速度线
      if (speedPower > 0.02) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        const p = clamp(speedPower, 0, 1.6);
        for (let i = 0; i < speedSeeds.length; i += 1 + tier()) {
          const s = speedSeeds[i];
          const phase = (s.off + t * (0.012 + p * 0.01)) % 1;
          const r0 = diag * (0.26 + phase * 0.52);
          const len = diag * s.len * (0.14 + p * 0.20);
          const a = Math.sin(phase * Math.PI) * clamp(p, 0, 1) * 0.55;
          if (a <= 0.01) continue;
          const ca = Math.cos(s.ang), sa = Math.sin(s.ang);
          const x0 = cx + ca * r0, y0 = cy + sa * r0;
          const x1 = cx + ca * (r0 + len), y1 = cy + sa * (r0 + len);
          const grad = ctx.createLinearGradient(x0, y0, x1, y1);
          grad.addColorStop(0, 'rgba(255,255,255,0)');
          grad.addColorStop(0.45, s.tint > 0.72 ? rgba(flashColor, a * 0.85) : 'rgba(255,255,255,' + a.toFixed(3) + ')');
          grad.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.strokeStyle = grad;
          ctx.lineWidth = s.w * (0.8 + p * 0.5);
          ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
        }
        ctx.globalCompositeOperation = 'source-over';
      }

      // 全屏闪光
      if (flashAlpha > 0.008) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = rgba(flashColor, flashAlpha * 0.72);
        ctx.fillRect(0, 0, W, H);
        const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, diag);
        bg.addColorStop(0, rgba('#ffffff', flashAlpha * 0.55));
        bg.addColorStop(1, rgba(flashColor, 0));
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, W, H);
      }
      ctx.restore();
    }
  };

  /* ============================================================
     各类特效渲染（自绘，保证与 Art.drawEffect 升级解耦）
     ============================================================ */
  function renderEffect(ctx, e, t) {
    const a = clamp(e.life / e.maxLife, 0, 1);
    const p = 1 - a;
    ctx.save();
    switch (e.kind) {
      case 'spark': drawSpark(ctx, e, a); break;
      case 'smoke': drawSmoke(ctx, e, a); break;
      case 'crystal': drawCrystal(ctx, e, a); break;
      case 'bolt': drawBolt(ctx, e, a); break;
      case 'ember': drawEmber(ctx, e, a); break;
      case 'debris': drawDebris(ctx, e, a); break;
      case 'slash': drawSlash(ctx, e, a, p); break;
      case 'ring': drawRing(ctx, e, a, p); break;
      case 'line': drawLine(ctx, e, a, p); break;
      case 'text': drawText(ctx, e, a, p); break;
      case 'afterimage': drawAfterimage(ctx, e, a, t); break;
      case 'star': drawStar(ctx, e, a, p); break;
      case 'crack': drawCrack(ctx, e, a, p); break;
      default:
        if (RZ.Art && RZ.Art.drawEffect) RZ.Art.drawEffect(ctx, e, t);
    }
    ctx.restore();
  }

  function drawSpark(ctx, e, a) {
    const vx = e.vx || 0, vy = e.vy || 0;
    if (tier() === 2) {
      ctx.globalAlpha *= a;
      ctx.strokeStyle = e.color;
      ctx.lineWidth = Math.max(1, e.size * a);
      ctx.beginPath(); ctx.moveTo(e.x - vx * 2, e.y - vy * 2); ctx.lineTo(e.x, e.y); ctx.stroke();
      return;
    }
    const tx = e.x - vx * 1.7, ty = e.y - vy * 1.7;
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.strokeStyle = rgba(e.color, a * 0.34);
    ctx.lineWidth = e.size * 1.5 * a + 0.6;
    ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(e.x, e.y); ctx.stroke();
    ctx.strokeStyle = rgba('#ffffff', a * 0.95);
    ctx.lineWidth = Math.max(0.7, e.size * 0.52 * a);
    ctx.beginPath();
    ctx.moveTo(lerp(tx, e.x, 0.35), lerp(ty, e.y, 0.35));
    ctx.lineTo(e.x, e.y);
    ctx.stroke();
    ctx.fillStyle = rgba('#ffffff', a);
    ctx.beginPath(); ctx.arc(e.x, e.y, Math.max(0.5, e.size * 0.45 * a), 0, TAU); ctx.fill();
  }

  function drawSmoke(ctx, e, a) {
    const r = e.size * (0.65 + (1 - a) * 1.35);
    if (tier() === 2) {
      ctx.globalAlpha *= .17 * a;
      ctx.fillStyle = e.color;
      ctx.beginPath(); ctx.arc(e.x, e.y, r * .7, 0, TAU); ctx.fill();
      return;
    }
    const g = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, r);
    g.addColorStop(0, rgba(e.color, a * 0.34));
    g.addColorStop(0.55, rgba(e.color, a * 0.14));
    g.addColorStop(1, rgba(e.color, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(e.x, e.y, r, 0, TAU); ctx.fill();
    // 内核亮边
    ctx.strokeStyle = rgba('#ffffff', a * 0.06);
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(e.x - r * 0.15, e.y - r * 0.15, r * 0.42, 0, TAU); ctx.stroke();
  }

  function drawCrystal(ctx, e, a) {
    const s = e.size * (0.45 + 0.55 * a);
    ctx.translate(e.x, e.y);
    ctx.rotate(e.rot || 0);
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = rgba(e.color, a * 0.62);
    ctx.beginPath();
    ctx.moveTo(0, -s * 1.7); ctx.lineTo(s * 0.62, 0);
    ctx.lineTo(0, s * 1.7); ctx.lineTo(-s * 0.62, 0);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = rgba('#ffffff', a * 0.9);
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -s * 1.3); ctx.lineTo(0, s * 1.3); ctx.stroke();
  }

  function drawBolt(ctx, e, a) {
    const tx = e.x - (e.vx || 0) * 1.8, ty = e.y - (e.vy || 0) * 1.8;
    const seg = e.segs || 4;
    const pts = [{ x: tx, y: ty }];
    for (let i = 1; i < seg; i++) {
      const k = i / seg;
      const jitter = Math.sin(e.seed * 13 + i * 21.7) * e.size * 2.4;
      pts.push({ x: lerp(tx, e.x, k) + jitter, y: lerp(ty, e.y, k) - jitter * 0.7 });
    }
    pts.push({ x: e.x, y: e.y });
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineJoin = 'miter';
    ctx.lineCap = 'round';
    for (let pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass ? rgba('#ffffff', a) : rgba(e.color, a * 0.55);
      ctx.lineWidth = pass ? Math.max(0.8, e.size * 0.5 * a) : e.size * 1.8 * a + 1;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
    }
  }

  function drawEmber(ctx, e, a) {
    const r = e.size * (0.45 + 0.55 * a);
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = rgba(e.color, a * 0.24);
    ctx.beginPath(); ctx.arc(e.x, e.y, r * 3.2, 0, TAU); ctx.fill();
    ctx.fillStyle = rgba(mixWhite(e.color, 0.55), a * 0.95);
    ctx.beginPath(); ctx.arc(e.x, e.y, Math.max(0.6, r), 0, TAU); ctx.fill();
  }

  function drawDebris(ctx, e, a) {
    const s = e.size * (0.5 + 0.5 * a);
    ctx.translate(e.x, e.y);
    ctx.rotate(e.rot || 0);
    ctx.fillStyle = rgba(e.color, a * 0.85);
    ctx.fillRect(-s, -s * 0.7, s * 2, s * 1.4);
    ctx.strokeStyle = rgba('#ffffff', a * 0.5);
    ctx.lineWidth = 0.8;
    ctx.strokeRect(-s, -s * 0.7, s * 2, s * 1.4);
  }

  function crescent(ctx, r, thick, sweep, fill, alpha) {
    const half = sweep * 0.5;
    const N = 18;
    ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      const ang = -half + (i / N) * sweep;
      const taper = Math.pow(Math.cos((ang / half) * Math.PI * 0.5), 0.75);
      const rr = r + thick * taper;
      const px = Math.cos(ang) * rr, py = Math.sin(ang) * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    for (let i = N; i >= 0; i--) {
      const ang = -half + (i / N) * sweep;
      const taper = Math.pow(Math.cos((ang / half) * Math.PI * 0.5), 0.9);
      const rr = r - thick * 0.42 * taper;
      ctx.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
    }
    ctx.closePath();
    ctx.fillStyle = rgba(fill, alpha);
    ctx.fill();
  }

  function drawSlash(ctx, e, a, p) {
    const r = e.r * (0.84 + 0.22 * easeOut(p * 2.2));
    const sweep = e.sweep || 2.05;
    ctx.translate(e.x, e.y);
    ctx.rotate(e.angle || 0);
    ctx.globalCompositeOperation = 'lighter';
    // 渐隐拖尾（两道滞后残弧）
    crescent(ctx, r * 0.93, r * 0.11, sweep * 0.92, e.color, a * 0.18);
    crescent(ctx, r * 0.97, r * 0.14, sweep * 0.97, e.color, a * 0.30);
    // 元素色外晕 + 白芯双层新月
    crescent(ctx, r, r * 0.20, sweep, e.color, a * 0.58);
    crescent(ctx, r * 0.99, r * 0.085, sweep * 0.92, '#ffffff', a * 0.96);
    // 刀锋弧线高光
    ctx.strokeStyle = rgba('#ffffff', a * 0.75);
    ctx.lineWidth = Math.max(0.8, 2.2 * a);
    ctx.beginPath(); ctx.arc(0, 0, r + r * 0.13, -sweep * 0.42, sweep * 0.42); ctx.stroke();
    // 刀尖星芒
    const tip = sweep * 0.5;
    const tx = Math.cos(tip) * (r + r * 0.14), ty = Math.sin(tip) * (r + r * 0.14);
    ctx.fillStyle = rgba('#ffffff', a * 0.9);
    ctx.beginPath(); ctx.arc(tx, ty, 3.2 * a + 0.6, 0, TAU); ctx.fill();
  }

  function drawRing(ctx, e, a, p) {
    const ry = e.ry != null ? e.ry : 0.35;
    ctx.translate(e.x, e.y);
    ctx.scale(1, ry);
    ctx.globalCompositeOperation = 'lighter';
    const r = Math.max(1, e.r);
    // 气浪薄填充
    ctx.fillStyle = rgba(e.color, a * 0.05);
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
    ctx.strokeStyle = rgba(e.color, a * 0.28);
    ctx.lineWidth = 9 * a + 2;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
    ctx.strokeStyle = rgba(e.color, a * 0.92);
    ctx.lineWidth = 3 * a + 0.8;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
    ctx.strokeStyle = rgba('#ffffff', a * 0.72);
    ctx.lineWidth = 1.1 * a + 0.3;
    ctx.beginPath(); ctx.arc(0, 0, Math.max(1, r - 2), 0, TAU); ctx.stroke();
  }

  function drawLine(ctx, e, a, p) {
    const ext = easeOut(p * 2) * 12;
    const dx = e.x2 - e.x, dy = e.y2 - e.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;
    const x0 = e.x - ux * ext, y0 = e.y - uy * ext;
    const x1 = e.x2 + ux * ext, y1 = e.y2 + uy * ext;
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.strokeStyle = rgba(e.color, a * 0.28);
    ctx.lineWidth = e.size * 2.6 * a + 2;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.strokeStyle = rgba(e.color, a * 0.9);
    ctx.lineWidth = e.size * a + 0.8;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.strokeStyle = rgba('#ffffff', a);
    ctx.lineWidth = Math.max(0.8, e.size * 0.35 * a);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  }

  function drawStar(ctx, e, a, p) {
    const power = e.power || 1;
    const grow = easeOut(Math.min(1, p * 2.4));
    ctx.translate(e.x, e.y);
    ctx.rotate(e.rot || 0);
    ctx.globalCompositeOperation = 'lighter';

    // 重击在最初几帧沿打击方向拉出带暗边的楔形亮弧，浅色背景也能看清触点。
    if (power >= 2 && p < .45) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha *= 1 - p / .45;
      const length = (52 + 22 * power) * (.8 + grow);
      ctx.beginPath(); ctx.moveTo(-length * .45, 0);
      ctx.lineTo(0, -6 * a); ctx.lineTo(length, 0); ctx.lineTo(0, 6 * a); ctx.closePath();
      ctx.strokeStyle = '#111936'; ctx.lineWidth = 6; ctx.stroke();
      ctx.strokeStyle = e.color; ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.fill();
      ctx.restore();
    }
    // 元素色放射速度线
    const rays = e.rays || [];
    for (let i = 0; i < rays.length; i++) {
      const r = rays[i];
      const L = r.len * (0.35 + 0.85 * grow);
      const ca = Math.cos(r.ang), sa = Math.sin(r.ang);
      const nx = -sa, ny = ca;
      ctx.fillStyle = rgba(i % 3 === 0 ? '#ffffff' : e.color, a * 0.72);
      ctx.beginPath();
      ctx.moveTo(ca * 4 + nx * r.w * 0.5, sa * 4 + ny * r.w * 0.5);
      ctx.lineTo(ca * L, sa * L);
      ctx.lineTo(ca * 4 - nx * r.w * 0.5, sa * 4 - ny * r.w * 0.5);
      ctx.closePath(); ctx.fill();
    }

    // 白色十字星芒（四主尖 + 四副尖）
    const L = (34 + power * 18) * (0.5 + 0.7 * grow);
    const S = L * 0.52;
    const W = (3 + power * 1.4) * a + 0.8;
    ctx.fillStyle = rgba('#ffffff', a * 0.96);
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const ang = i * Math.PI / 4;
      const rr = i % 2 === 0 ? (i % 4 === 0 ? L : S) : W;
      const px = Math.cos(ang) * rr, py = Math.sin(ang) * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill();

    // 中心亮核
    const cr = (16 + power * 8) * (0.5 + 0.6 * grow);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, cr);
    g.addColorStop(0, rgba('#ffffff', a));
    g.addColorStop(0.32, rgba(mixWhite(e.color, 0.55), a * 0.8));
    g.addColorStop(1, rgba(e.color, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, cr, 0, TAU); ctx.fill();
  }

  function drawCrack(ctx, e, a, p) {
    ctx.translate(e.x, e.y);
    ctx.globalCompositeOperation = 'lighter';
    const branches = e.branches || [];
    const ext = 0.35 + 0.65 * easeOut(Math.min(1, p * 3));
    for (let i = 0; i < branches.length; i++) {
      const pts = branches[i].pts;
      if (pts.length < 2) continue;
      const draw = (color, width, alpha) => {
        ctx.strokeStyle = rgba(color, alpha);
        ctx.lineWidth = width;
        ctx.lineJoin = 'miter';
        ctx.beginPath();
        ctx.moveTo(pts[0].x * ext, pts[0].y * ext);
        for (let j = 1; j < pts.length; j++) ctx.lineTo(pts[j].x * ext, pts[j].y * ext);
        ctx.stroke();
      };
      const k = branches[i].sub ? 0.6 : 1;
      draw(e.color, (7 * a + 1) * k, a * 0.22);
      draw(e.color, (2.6 * a + 0.6) * k, a * 0.7);
      draw('#ffffff', (1.1 * a + 0.4) * k, a * 0.85);
    }
    // 裂缝根部余辉
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 36 * ext);
    g.addColorStop(0, rgba(e.color, a * 0.35));
    g.addColorStop(1, rgba(e.color, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(0, 0, 42 * ext, 15 * ext, 0, 0, TAU); ctx.fill();
  }

  function drawAfterimage(ctx, e, a, t) {
    const f = e.fighter;
    if (!f) return;
    const alpha = Math.pow(a, 1.35) * 0.42;
    const col = e.color || (f.char && f.char.color) || '#7ce9ff';
    // 底层轮廓辉光
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = rgba(col, alpha * 0.28);
    ctx.beginPath();
    ctx.ellipse(f.x, f.y - 55, 25, 60, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    if (RZ.Art && RZ.Art.drawFighter) {
      RZ.Art.drawFighter(ctx, f, t, {
        ghost: true, ghostColor: col, alpha, showWeapon: true
      });
    } else {
      // 无 Art 时的降级剪影
      ctx.globalAlpha = alpha;
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.ellipse(f.x, f.y - 55, 20, 55, 0, 0, TAU); ctx.fill();
    }
  }

  function drawText(ctx, e, a, p) {
    let sc;
    if (p < 0.16) sc = lerp(0.55, 1.32, easeOut(p / 0.16));       // 弹跳放大
    else if (p < 0.40) sc = lerp(1.32, 1.0, easeOut((p - 0.16) / 0.24));
    else sc = 1 - (p - 0.40) * 0.08;
    if (e.crit) sc *= 1.25;

    const alpha = a > 0.38 ? 1 : a / 0.38;
    ctx.translate(e.x, e.y);
    ctx.scale(sc, sc);
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 ' + (e.size || 20) + 'px "Segoe UI", "Microsoft YaHei", sans-serif';
    ctx.lineJoin = 'round';
    // 深色厚描边
    ctx.strokeStyle = 'rgba(6,8,16,0.94)';
    ctx.lineWidth = e.crit ? 6.5 : 4.5;
    ctx.strokeText(e.text, 0, 0);
    // 元素色光晕描边
    ctx.strokeStyle = rgba(e.color, e.crit ? 0.9 : 0.55);
    ctx.lineWidth = e.crit ? 2.6 : 1.6;
    ctx.strokeText(e.text, 0, 0);
    ctx.fillStyle = e.color;
    ctx.fillText(e.text, 0, 0);
    if (e.crit) {
      ctx.fillStyle = 'rgba(255,255,255,0.72)';
      ctx.fillText(e.text, 0, -1.2);
    }
  }

  RZ.FX = FX;
})(window.RZ);
