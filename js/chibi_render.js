/* ============================================================
   Q 版战斗立绘渲染层
   用原创 Q 版全身立绘 + 程序化姿态变换驱动战斗角色，
   图片不可用时自动回退到 Art.drawFighter 矢量骨架。
   ============================================================ */
window.RZ = window.RZ || {};

(function (RZ) {
  'use strict';

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const TAU = Math.PI * 2;

  function rgba(hex, a) {
    if (RZ.Art && RZ.Art.rgba) return RZ.Art.rgba(hex, a);
    return hex;
  }

  /* -------- 姿态：把战斗状态映射为整体变换 -------- */
  function chibiPose(f, t) {
    const st = f.state;
    const fr = f.stateFrame || 0;
    const uid = f.uid || 1;
    const breath = Math.sin(t * 0.075 + uid * 1.3);
    let rot = 0, sx = 1, sy = 1, ox = 0, oy = 0;

    if (st === 'idle') {
      sy = 1 + breath * 0.014;
      sx = 1 - breath * 0.008;
      rot = breath * 0.012;
      oy = breath * 1.2;
    } else if (st === 'run') {
      const s = Math.sin(t * 0.40 + uid);
      oy = -Math.abs(s) * 8;
      rot = 0.085 + s * 0.022;
      sy = 0.985 + Math.abs(s) * 0.035;
      sx = 1 - Math.abs(s) * 0.018;
    } else if (st === 'jump') {
      const up = (f.vy || 0) < 0;
      rot = up ? -0.04 : 0.11;
      sy = up ? 1.05 : 1.0;
      sx = up ? 0.97 : 1.0;
    } else if (st === 'crouch') {
      sy = 0.84; sx = 1.07; rot = 0.03;
    } else if (st === 'guard') {
      rot = -0.07; sx = 1.03; sy = 0.96; ox = -5;
    } else if (st === 'hit' || st === 'stun') {
      const k = Math.min(1, fr / 15);
      rot = -0.30 * (1 - k * 0.55) + Math.sin(fr * 1.7) * 0.06 * (1 - k);
      sy = 0.95; sx = 1.04;
      ox = -6 * (1 - k);
    } else if (st === 'down' || st === 'ko') {
      const k = Math.min(1, fr / 9);
      rot = -1.34 * k;
      ox = -26 * k;
      oy = 5 * k;
    } else if (st === 'win') {
      oy = -Math.abs(Math.sin(t * 0.085)) * 11;
      rot = 0.015 * Math.sin(t * 0.06);
    } else if (st === 'attack' || st === 'skill' || st === 'ult') {
      const A = f.currentAction || {};
      const su = A.startup || 6, ac = A.active || 6, rec = A.recovery || 12;
      let sw = 0;
      if (fr < su) sw = -0.24 * (fr / Math.max(1, su));
      else if (fr < su + ac) sw = 1;
      else sw = Math.max(0, 1 - (fr - su - ac) / Math.max(1, rec));
      rot = 0.02 + sw * 0.16;
      ox = sw * 12;
      oy = -Math.abs(sw) * 4;
      sy = 1 + sw * 0.04;
      sx = 1 - sw * 0.022;
      if (st === 'ult') {
        const pulse = 1 + Math.sin(t * 0.42) * 0.018;
        sx *= 1.04 * pulse;
        sy *= 1.04 * pulse;
      }
    }
    return { rot, sx, sy, ox, oy };
  }

  /* -------- 叠加层：防御能量盾 / 霸体护纹（脚底坐标系，已按朝向翻转） -------- */
  function drawGuardOverlay(ctx, f, t, dw, drawH) {
    const c = f.char;
    const st = f.state;
    if (!(st === 'guard' || (f.guardFlash || 0) > 0)) return;
    const a = st === 'guard' ? 0.6 : clamp((f.guardFlash || 0) / 12, 0, 1) * 0.8;
    const sx0 = dw * 0.12, sy0 = -drawH * 0.54, rr = drawH * 0.40;
    ctx.save();
    ctx.shadowColor = c.color; ctx.shadowBlur = 16;
    ctx.strokeStyle = rgba(c.color, a);
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(sx0, sy0, rr, -1.15, 1.15); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,' + (a * 0.75) + ')';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(sx0, sy0, rr - 7, -0.95, 0.95); ctx.stroke();
    ctx.fillStyle = rgba(c.color, a * 0.14);
    ctx.beginPath(); ctx.arc(sx0, sy0, rr, -1.15, 1.15); ctx.lineTo(sx0, sy0); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function drawArmorOverlay(ctx, f, t, dw, drawH) {
    if (!((f.armor || 0) > 0 && f.state !== 'guard')) return;
    ctx.save();
    ctx.strokeStyle = rgba('#ffcf70', 0.5 + 0.2 * Math.sin(t * 0.3));
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, -drawH * 0.48, dw * 0.30, drawH * 0.46, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  /* -------- 觉醒形态（卍解）：身后光晕 + 能量灵翼 + 脚下法阵 + 升腾气焰 ---------- */
  function drawAwakenForm(ctx, f, t, drawH, scale) {
    const c = f.char;
    const aw = c.awaken || {};
    const col = aw.aura || c.glow || c.color || '#ffd45c';
    const k = clamp((f.awakenT || 0) / 22, 0, 1);
    const bx = f.x, by = f.y - drawH * 0.50;
    const sc = scale / 2.15;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // 周身气柱光晕
    const g = ctx.createRadialGradient(bx, by, 6, bx, by, drawH * 0.86);
    g.addColorStop(0, rgba(col, 0.42 * k));
    g.addColorStop(0.5, rgba(col, 0.18 * k));
    g.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(bx, by, drawH * 0.66, drawH * 0.80, 0, 0, TAU); ctx.fill();
    // 背生灵翼：左右各三道能量弧
    ctx.lineCap = 'round';
    for (let s = -1; s <= 1; s += 2) {
      for (let i = 0; i < 3; i++) {
        const ph = Math.sin(t * 0.11 + i * 0.9 + (f.uid || 0)) * 0.10;
        const a = 0.52 - i * 0.11;
        ctx.strokeStyle = rgba(i === 0 ? '#ffffff' : col, a * k);
        ctx.lineWidth = (5 - i) * 1.1;
        ctx.beginPath();
        ctx.moveTo(bx + s * drawH * 0.10, by - drawH * 0.10);
        ctx.quadraticCurveTo(
          bx + s * drawH * (0.46 + i * 0.12) + ph * drawH * 0.2 * s, by - drawH * (0.30 - i * 0.08),
          bx + s * drawH * (0.62 + i * 0.10), by + drawH * (0.20 - i * 0.20) + ph * 30
        );
        ctx.stroke();
      }
    }
    // 脚下法阵（双层椭圆 + 刻度）
    const py = f.onGround ? f.y + 2 : RZ.GROUND_Y + 2;
    const pr = (0.9 + Math.sin(t * 0.16 + (f.uid || 0)) * 0.06) * sc;
    ctx.save();
    ctx.translate(f.x, py);
    ctx.strokeStyle = rgba(col, 0.72 * k);
    ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.ellipse(0, 0, 74 * pr, 20 * pr, 0, 0, TAU); ctx.stroke();
    ctx.strokeStyle = rgba('#ffffff', 0.42 * k);
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.ellipse(0, 0, 54 * pr, 14 * pr, 0, 0, TAU); ctx.stroke();
    ctx.strokeStyle = rgba(col, 0.55 * k);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + t * 0.02;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 58 * pr, Math.sin(a) * 15 * pr);
      ctx.lineTo(Math.cos(a) * 72 * pr, Math.sin(a) * 19 * pr);
      ctx.stroke();
    }
    ctx.restore();
    // 升腾气焰
    for (let i = 0; i < 7; i++) {
      const ph = ((t * 0.075 + i * 0.16) % 1 + 1) % 1;
      const ox = f.x + Math.sin(t * 0.06 + i * 2.1) * drawH * 0.26 + (i - 3) * 5;
      const y0 = f.y - ph * drawH * 1.15;
      const hh = drawH * (0.26 + ph * 0.22);
      const sw = Math.sin(t * 0.13 + i * 1.3) * 8;
      ctx.fillStyle = rgba(col, 0.34 * (1 - ph) * k);
      ctx.beginPath();
      ctx.moveTo(ox - 8, y0);
      ctx.quadraticCurveTo(ox - 12, y0 - hh * 0.55, ox + sw, y0 - hh);
      ctx.quadraticCurveTo(ox + 12, y0 - hh * 0.5, ox + 8, y0);
      ctx.closePath(); ctx.fill();
    }
    // 火星
    for (let i = 0; i < 6; i++) {
      const ph = ((t * 0.05 + i * 0.27) % 1 + 1) % 1;
      const px = f.x + Math.sin(i * 3.1 + t * 0.05) * drawH * 0.4;
      const py2 = f.y - ph * drawH * 1.25;
      ctx.fillStyle = rgba('#ffffff', 0.78 * (1 - ph) * k);
      ctx.beginPath(); ctx.arc(px, py2, 2.4 * (1 - ph * 0.5), 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  /* -------- 觉醒形态覆盖层：叠在角色身上的柔光与上升光粒（additive） -------- */
  function drawAwakenGlow(ctx, f, t, drawH) {
    const c = f.char, aw = c.awaken || {};
    const col = aw.aura || c.glow || c.color || '#ffd45c';
    const k = clamp((f.awakenT || 0) / 22, 0, 1);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const breathe = 0.21 + 0.07 * Math.sin(t * 0.22 + (f.uid || 0));
    const g = ctx.createRadialGradient(f.x, f.y - drawH * 0.5, 4, f.x, f.y - drawH * 0.5, drawH * 0.58);
    g.addColorStop(0, rgba(col, breathe * k));
    g.addColorStop(0.55, rgba(col, breathe * 0.45 * k));
    g.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = g;
    ctx.fillRect(f.x - drawH * 0.72, f.y - drawH * 1.2, drawH * 1.44, drawH * 1.35);
    for (let i = 0; i < 5; i++) {
      const ph = ((t * 0.045 + i * 0.21 + (f.uid || 0) * 0.13) % 1 + 1) % 1;
      const px = f.x + Math.sin((i + f.uid) * 2.7 + t * 0.03) * drawH * 0.42;
      const py = f.y - drawH * (0.15 + ph * 0.95);
      ctx.fillStyle = rgba(col, 0.5 * (1 - ph) * k);
      ctx.beginPath(); ctx.arc(px, py, 2.2 * (1 - ph * 0.6), 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  // A sword arc is only appropriate for an actual blade/claw melee motion.
  // Gauntlet, shield and magic attacks already have their own strikeTrail/FX;
  // painting a crescent on every action made fists look like sword swings.
  function canDrawSlashArc(f) {
    const A=f.currentAction;
    if (!A || !['twinblade','claw'].includes(f.char?.weapon)) return false;
    if (f.state==='attack') return A.name!=='throw';
    return f.state==='skill' && ['dash_slash','uppercut','slam'].includes(A.kind);
  }
  RZ.canDrawSlashArc=canDrawSlashArc;
  /* -------- 攻击刀光弧：角色局部坐标（原点脚底，面向 +x） -------- */
  function drawSlashArc(ctx, f, t, drawH) {
    const st = f.state;
    const A = f.currentAction;
    if (!canDrawSlashArc(f)) return;
    const f0 = f.stateFrame || 0;
    const s0 = A.startup || 6, ac = A.active || 6;
    if (!(f0 > s0 && f0 <= s0 + ac)) return;
    const c = f.char;
    const p = (f0 - s0) / Math.max(1, ac);
    const a = 1 - p * 0.85;
    const heavy = !!A.super || !!A.launch || !!A.guardBreak || A.type === 'skill';
    const cx = drawH * 0.10, cy = -drawH * 0.52;
    const r = drawH * (heavy ? 0.42 : 0.36);
    const col = A.color || c.color;
    // 扫腿 / 下劈 / 上挑的刀光方向随招式倾斜
    const nm = A.name || '', kind = A.kind || '';
    let tilt = 0;
    if (nm === 'sweep' || kind === 'shockwave') tilt = 1.25;
    else if (nm === 'launcher' || kind === 'uppercut') tilt = -0.85;
    else if (nm === 'dive' || kind === 'slam') tilt = 0.95;
    else if (kind === 'dash_slash' || kind === 'charge_punch' || nm === 'dashAttack') tilt = 0.16;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.globalCompositeOperation = 'lighter';
    ctx.shadowColor = col; ctx.shadowBlur = 18;
    ctx.translate(cx, cy);
    ctx.rotate(tilt);
    const a0 = -1.15 + p * 0.25, a1 = 0.95 + p * 0.25;
    // 外层宽幅刀气（两端收尖，靠三段递减弧叠出月牙刃）
    ctx.strokeStyle = rgba(col, 0.42 * a);
    ctx.lineWidth = (heavy ? 22 : 17) * a + 3;
    ctx.beginPath(); ctx.arc(0, 0, r, a0, a1); ctx.stroke();
    ctx.strokeStyle = rgba(col, 0.88 * a);
    ctx.lineWidth = (heavy ? 11 : 8) * a + 2;
    ctx.beginPath(); ctx.arc(0, 0, r - 2, a0 + 0.12, a1 - 0.12); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,' + (0.95 * a) + ')';
    ctx.lineWidth = 3.2 * a + 1;
    ctx.beginPath(); ctx.arc(0, 0, r - 5, a0 + 0.24, a1 - 0.24); ctx.stroke();
    // 尾随速度线：沿挥击切线方向散出，强化挥刀方向感
    for (let i = 0; i < 3; i++) {
      const ang = a0 + 0.12 + i * 0.22;
      const rr = r * (0.62 + i * 0.14);
      ctx.strokeStyle = rgba(i === 2 ? '#ffffff' : col, (0.52 - i * 0.10) * a);
      ctx.lineWidth = 2.4 - i * 0.45;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * rr * 0.55, Math.sin(ang) * rr * 0.55);
      ctx.lineTo(Math.cos(ang) * (rr + 22), Math.sin(ang) * (rr + 22));
      ctx.stroke();
    }
    // 重招追加一条反向补刀弧 + 刃尖亮点
    if (heavy) {
      ctx.strokeStyle = rgba(col, 0.55 * a);
      ctx.lineWidth = 7 * a + 2;
      ctx.beginPath(); ctx.arc(0, 0, r + 10, 0.2 + p * 0.3, 1.5 + p * 0.3); ctx.stroke();
      if (p < 0.35) {
        ctx.fillStyle = 'rgba(255,255,255,' + (0.9 * (1 - p / 0.35)) + ')';
        ctx.beginPath(); ctx.arc(Math.cos(a1) * r, Math.sin(a1) * r, 7 * (1 - p * 0.5), 0, TAU); ctx.fill();
      }
    }
    ctx.restore();
  }

  // Low-cost neutral stage fill behind particularly dark costumes.
  // Separate silhouette from a dark map, without filters, duplicate body
  // draws, pulsing aura or any change to the authored movement/physics.
  function drawDarkReadabilityLight(ctx, f, drawH, alpha, ghost) {
    const id=f.char?.id, theme=f.battle?.stage?.theme;
    if (ghost || f.awakenT > 0 || !['abyss','shade'].includes(id) ||
        !['street','bell','moon','apex'].includes(theme)) return false;
    const x=f.x,y=f.y-drawH*.53,r=drawH*.64;
    const tint=id==='abyss'?'#e1b9dc':'#bbcdf7';
    ctx.save();
    ctx.globalAlpha *= alpha==null ? 1 : alpha;
    const g=ctx.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,rgba(tint,.34));
    g.addColorStop(.48,rgba(tint,.27));
    g.addColorStop(1,rgba(tint,0));
    ctx.fillStyle=g;
    ctx.fillRect(x-r,y-r,r*2,r*2);
    ctx.restore();
    return true;
  }
  RZ.drawDarkReadabilityLight=drawDarkReadabilityLight;

  function drawChibi(ctx, f, img, t, opt) {
    if (!Number.isFinite(t)) t = 0;   // 防止 NaN 进入渐变 addColorStop 导致整帧抛错
    const c = f.char;
    const meta = (RZ.CHIBI_META && RZ.CHIBI_META[c.id]) || { footX: 0.5, footY: 0.98, w: 1, h: 1 };
    const scale = (c.scale || 1) * (f.renderScale || 1);
    const drawH = 112 * scale;
    const k = drawH / (meta.h || 1);
    const dw = (img.naturalWidth || meta.w || 1) * k;
    const dh = drawH;
    const ax = meta.footX * dw;
    const ay = meta.footY * dh;
    const facing = f.visualFacing || f.facing || 1;
    const alpha = opt.alpha != null ? opt.alpha : 1;
    const ghost = !!opt.ghost;
    const flash = !!opt.flash;

    // -------- 地面接触阴影 --------
    if (!ghost) {
      const ledge = f.battle && f.battle.platformAt && f.battle.platformAt(f.x,f.y);
      const floor = ledge ? ledge.y : RZ.GROUND_Y;
      const hRatio = clamp(1 - (floor - f.y) / 380, 0.22, 1);
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,' + (0.44 * hRatio) + ')';
      ctx.beginPath();
      ctx.ellipse(f.x, floor + 3, 40 * scale / 2.15 * hRatio, 9 * hRatio, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = rgba(c.color, 0.14 * hRatio);
      ctx.beginPath();
      ctx.ellipse(f.x, floor + 2, 52 * scale / 2.15 * hRatio, 13 * hRatio, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    // -------- 气场（满气 / Boss 狂暴） --------
    if (!ghost) {
      if (f.qi >= 100 && f.isPlayer) {
        ctx.save();
        const pulse = 0.5 + 0.5 * Math.sin(t * 0.16);
        ctx.globalCompositeOperation = 'lighter';
        const g = ctx.createRadialGradient(f.x, f.y - drawH * 0.45, 8, f.x, f.y - drawH * 0.45, drawH * 0.62);
        g.addColorStop(0, 'rgba(255,212,92,' + (0.20 + pulse * 0.10) + ')');
        g.addColorStop(1, 'rgba(255,212,92,0)');
        ctx.fillStyle = g;
        ctx.fillRect(f.x - drawH * 0.7, f.y - drawH * 1.15, drawH * 1.4, drawH * 1.2);
        ctx.restore();
      }
      if (c.boss) {
        ctx.save();
        const pulse = 0.5 + 0.5 * Math.sin(t * 0.09 + f.uid);
        const col = f.rage ? '#ff3b6b' : c.color;
        ctx.globalCompositeOperation = 'lighter';
        const g = ctx.createRadialGradient(f.x, f.y - drawH * 0.45, 10, f.x, f.y - drawH * 0.45, drawH * 0.72);
        g.addColorStop(0, rgba(col, 0.16 + pulse * 0.10));
        g.addColorStop(1, rgba(col, 0));
        ctx.fillStyle = g;
        ctx.fillRect(f.x - drawH * 0.8, f.y - drawH * 1.2, drawH * 1.6, drawH * 1.3);
        ctx.restore();
      }
    }

    // -------- 觉醒形态（卍解）：光环 / 灵翼 / 地面法阵 / 气焰（画在角色身后） --------
    if (!ghost && f.awakenT > 0) drawAwakenForm(ctx, f, t, drawH, scale);

    // -------- 本体：优先使用 H3 生成的动作序列帧 --------
    const animGeo = { drawH, scale, facing, alpha, ghost };
    if (RZ.Anim && RZ.Anim.tryDraw &&
        RZ.Anim.tryDraw(ctx, f, t, opt, animGeo)) {
      if (!ghost) {
        if (f.awakenT > 0) drawAwakenGlow(ctx, f, t, drawH);
        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.scale(facing, 1);
        if (!animGeo.bakedTrail) drawSlashArc(ctx, f, t, drawH);
        drawGuardOverlay(ctx, f, t, drawH * 0.78, drawH);
        drawArmorOverlay(ctx, f, t, drawH * 0.78, drawH);
        ctx.restore();
      }
      return;
    }

    // -------- 回退：静态立绘 + 程序化姿态 --------
    const pose = chibiPose(f, t);
    ctx.save();
    ctx.translate(f.x + facing * pose.ox, f.y + pose.oy);
    ctx.scale(facing * pose.sx, pose.sy);
    ctx.rotate(pose.rot);
    ctx.globalAlpha *= alpha;
    if (ghost) {
      // 残影：元素色染色剪影
      try { ctx.filter = 'brightness(0) saturate(100%)'; } catch (e) {}
      ctx.drawImage(img, -ax, -ay, dw, dh);
      try { ctx.filter = 'none'; } catch (e) {}
      ctx.restore();
      return;
    }

    // 受击闪白
    if (flash) {
      try { ctx.filter = 'brightness(0) invert(1)'; } catch (e) {}
    }
    ctx.drawImage(img, -ax, -ay, dw, dh);
    if (flash) {
      try { ctx.filter = 'none'; } catch (e) {}
    }
    // 攻击刀光（有效帧）
    drawSlashArc(ctx, f, t, drawH);

    // 防御能量盾 / 霸体护纹
    drawGuardOverlay(ctx, f, t, dw, drawH);
    drawArmorOverlay(ctx, f, t, dw, drawH);

    ctx.restore();
    if (f.awakenT > 0) drawAwakenGlow(ctx, f, t, drawH);
  }

  function install() {
    const Art = RZ.Art;
    if (!Art || Art._chibiInstalled) return;
    const orig = Art.drawFighter;
    Art.drawFighter = function (ctx, f, t, opt) {
      opt = opt || {};
      if (RZ.Assets && f && f.char) {
        // 仅使用 Q 版战斗兜底，避免加载图集时突然变成全身立绘。
        const img = RZ.Assets.chibi(f.char.id);
        if (img) return drawChibi(ctx, f, img, t, opt);
      }
      return orig(ctx, f, t, opt);
    };
    Art._chibiInstalled = true;
    Art.drawChibiFighter = drawChibi;
  }

  // art.js 在其之前加载：若已就绪立即安装，否则在 DOMContentLoaded 前再装一次
  if (RZ.Art && RZ.Art.drawFighter) install();
  else setTimeout(install, 0);
  RZ.installChibiRenderer = install;
})(window.RZ);
