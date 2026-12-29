/* ============================================================
   界痕·零式 / RIFT ZERO — Web 触屏操作（画在 canvas 上 + 触摸命中）
   与小程序端 miniprogram/utils/mp-controls.js 保持同一套布局与手感：
   左半屏：按住任意位置生成浮动摇杆（左右移动 / 上推派生 / 下滑蹲，支持斜向）
   右侧：轻击 / 重击 / 防御 / 瞬步 / 跳跃 / 方向技能 / 奥义 / 援护   右上：暂停
   ============================================================ */
(function (global) {
  'use strict';

function create(RZ, hooks) {
  hooks = hooks || {};
  const pointers = {};          // touch id -> 右侧按键动作
  const pressCount = {};        // action -> number of pointers holding

  // 浮动摇杆判定区（逻辑坐标）
  const STICK_ZONE = { x: 470, y: 168 };
  const STICK_R = 56;           // 底座半径（视觉）
  const STICK_MAX = 46;         // 摇杆最大偏移

  // 动作在按下时确定，滑动摇杆不会把已按住的键改成另一招。
  const BTN = [
    { act: 'assist', x: 1100, y: 359, r: 49, kind: 'assist' },
    { act: 'ult', x: 965, y: 391, r: 53, kind: 'ult' },
    { act: 'skill1', x: 1060, y: 495, r: 61, kind: 'skill', idx: 0 },
    { act: 'heavy', x: 1190, y: 452, r: 55, kind: 'main', label: '重击' },
    { act: 'guard', x: 895, y: 650, r: 51, kind: 'main', label: '防御' },
    { act: 'dash', x: 945, y: 544, r: 55, kind: 'main', label: '瞬步' },
    { act: 'up', x: 1033, y: 632, r: 57, kind: 'main', label: '跳跃' },
    { act: 'light', x: 1168, y: 596, r: 72, kind: 'main', label: '攻击' },
    // 暂停（不随 pad 偏移）
    { act: 'pause', x: 1242, y: 150, r: 22, kind: 'pause' }
  ];

  // 位置按默认大小保存，缩放围绕右下角，避免跨屏比例变化时按钮漂移。
  const base = BTN.slice(0, -1).map(b => ({...b}));
  const names = { skill1:'远攻', ult:'奥义', assist:'援护' };
  const sliders = [
    ['size','按键大小',85,112,100], ['opacity','不透明度',40,100,90],
    ['speed','摇杆灵敏度',65,150,100], ['dead','中心死区',6,25,13]
  ];
  const storageKey = 'rz.touch.v1';
  const clamp = (v,lo,hi) => Math.max(lo,Math.min(hi,v));
  let editing = false, drag = null, invalid = false, warning = '';
  let settings, saved, rightInset;
  function restore(data) {
    settings = { positions: {} };
    for (const [k,,lo,hi,def] of sliders) {
      const v = data && data[k];
      settings[k] = Number.isFinite(v) ? clamp(v,lo,hi) : def;
    }
    base.forEach((b,i) => {
      const xy = data && data.positions && data.positions[b.act];
      if (Array.isArray(xy) && xy.length===2 && xy.every(Number.isFinite))
        settings.positions[b.act] = xy.slice();
    });
    layout();
    if (overlap()) { settings.positions={}; layout(); }
  }
  function layout() {
    const k = settings.size/100;
    rightInset = 0;
    base.forEach((src,i) => {
      const b = BTN[i], xy = settings.positions[src.act];
      b.r = src.r*k;
      b.x = 1268 + ((xy ? xy[0] : src.x)-1268)*k;
      b.y = 702 + ((xy ? xy[1] : src.y)-702)*k;
      if (b.y+b.r >= 365) rightInset=Math.max(rightInset,1280-(b.x-b.r)+65);
    });
  }
  function overlap() {
    for (let i=0;i<base.length;i++) {
      const a = BTN[i];
      if (a.x-a.r<595 || a.x+a.r>1270 || a.y-a.r<208 || a.y+a.r>706) return true;
      for (let j=0;j<i;j++) {
        const b = BTN[j];
        if (Math.hypot(a.x-b.x,a.y-b.y)<a.r+b.r+2) return true;
      }
    }
    return false;
  }
  try { saved = JSON.parse(hooks.loadLayout && hooks.loadLayout(storageKey)); } catch (_) {}
  restore(saved);
  function edit(open, save) {
    reset();
    if (open) saved = JSON.parse(JSON.stringify(settings));
    else if (!save) restore(saved);
    else {
      try { if (hooks.saveLayout) hooks.saveLayout(storageKey,JSON.stringify(settings)); }
      catch (_) { warning='保存失败，请重试或取消'; return; }
    }
    editing = open;
    drag = null; invalid = false; warning = '';
    if (hooks.onEditor) hooks.onEditor(editing);
  }
  const actions = [[705,166,'恢复默认'],[897,141,'取消'],[1064,171,'保存']];
  function editDown(id,x,y,pad) {
    if (drag) return;
    warning='';
    if (y>=25 && y<=112) {
      const i=actions.findIndex(([left,w])=>x>=left && x<=left+w);
      if (i===0) restore(null);
      if (i===1 || i===2) edit(false,i===2);
      return;
    }
    const row=Math.round((y-231)/101);
    if (sliders[row] && x>=230 && x<=560 && Math.abs(y-231-row*101)<44) {
      drag={id,row}; editMove(id,x,y,pad); return;
    }
    const b=findHit(x,y,pad);
    if (b && b.kind!=='pause') {
      drag={id,b,dx:x-pad-b.x,dy:y-b.y,prev:settings.positions[b.act]};
    }
  }
  function editMove(id,x,y,pad) {
    if (!drag || drag.id!==id) return;
    const b=drag.b;
    if (!b) {
      const [k,,lo,hi]=sliders[drag.row], old=settings[k];
      settings[k]=Math.round(lo+(hi-lo)*clamp((x-263)/245,0,1));
      if (k==='size') {
        layout();
        if (overlap()) {settings[k]=old; layout(); warning='已到布局边界';}
        else warning='';
      }
    } else {
      const k=settings.size/100;
      settings.positions[b.act]=[
        1268+(clamp(x-pad-drag.dx,596+b.r,1268-b.r)-1268)/k,
        702+(clamp(y-drag.dy,209+b.r,702-b.r)-702)/k
      ];
      layout(); invalid=overlap();
    }
  }
  function editUp(id,cancel) {
    if (!drag || drag.id!==id) return;
    if (drag.b && (invalid || cancel)) {
      settings.positions[drag.b.act]=drag.prev;
      layout();
    }
    drag=null; invalid=false;
  }
  function drawEditor(ctx,pad) {
    ctx.save();
    ctx.fillStyle='rgba(5,10,23,.86)'; ctx.fillRect(-300,0,1880,720);
    ctx.textBaseline='middle'; ctx.textAlign='left';
    label(ctx,'触控布局',64,70,43,'#fff');
    label(ctx,'拖动右侧按键调整位置',64,145,26,'#aad6ef');
    for (let i=0;i<sliders.length;i++) {
      const [key,title,lo,hi]=sliders[i],y=231+i*101;
      label(ctx,title,64,y,26,'#edf4ff');
      const dx=245*(settings[key]-lo)/(hi-lo);
      ctx.fillStyle='#33435a';ctx.fillRect(263,y-4,245,8);
      ctx.fillStyle='#67e6ff';ctx.fillRect(263,y-4,dx,8);
      circle(ctx,263+dx,y,15);ctx.fill();
      label(ctx,settings[key]+(key==='dead'?'':'%'),542,y,23,'#a4eeff');
    }
    label(ctx,invalid?'按键重叠，松开后回到原位':warning || '中心死区越大，越不容易误触方向。',64,645,23,invalid || warning?'#ff9779':'#adbcd3');
    ctx.textAlign='center';
    actions.forEach(([x,w,str],i)=>{
      ctx.fillStyle=i===2?'#ffdb79':'#21314a';ctx.fillRect(x,31,w,76);
      label(ctx,str,x+w/2,69,26,i===2?'#10192b':'#fff');
    });
    for (let i=0;i<base.length;i++) {
      const b=BTN[i],active=drag && drag.b===b;
      ctx.globalAlpha=active?1:settings.opacity/100;
      circle(ctx,b.x+pad,b.y,b.r);
      ctx.fillStyle=active?'#305370':'#16253c';ctx.fill();
      ctx.strokeStyle=active&&invalid?'#ff8265':active?'#ffda74':'#84d9ff';
      ctx.lineWidth=active?5:2;ctx.stroke();
      label(ctx,b.label||names[b.act],b.x+pad,b.y,Math.round(b.r*.46),'#fff');
    }
    ctx.restore();
  }

  function resolve(b) {
    const stick = activeStick();
    const v = stick && stick.v;
    if (b.kind === 'skill' && !v && !(stick && stick.h))
      return Object.assign({}, b, { act: 'ranged', idx: -1 });
    if (!v) return b;
    if (b.kind === 'skill') {
      const idx = v === 'aimUp' ? 1 : 2;
      return Object.assign({}, b, { act: 'skill' + (idx + 1), idx });
    }
    if (v === 'down' && b.act === 'ult') return Object.assign({}, b, { act: 'awaken', kind: 'awaken' });
    if (v === 'down' && b.act === 'assist') return Object.assign({}, b, { act: 'tag', kind: 'tag' });
    return b;
  }

  function shiftOf(btn, pad) {
    if (!pad) return 0;
    if (btn.kind === 'main' || btn.kind === 'skill' || btn.kind === 'ult' || btn.kind === 'assist' || btn.kind === 'awaken' || btn.kind === 'tag') return pad;
    return 0;
  }

  function posOf(btn, pad) {
    return { x: btn.x + shiftOf(btn, pad || 0), y: btn.y };
  }

  function findHit(lx, ly, pad) {
    let best=null, distance=Infinity;
    for (let i = 0; i < BTN.length; i++) {
      const b = BTN[i];
      if (!editing && (b.act === 'assist' || b.act === 'tag') && hooks.isDuel && hooks.isDuel()) continue;
      const p = posOf(b, pad);
      const extra = b.act === 'pause' ? 15 : 9;
      const rr = b.r + extra;
      const dx = lx - p.x, dy = ly - p.y;
      const d = (dx*dx+dy*dy)/(rr*rr);
      if (d<=1 && d<distance) { best=b; distance=d; }
    }
    return best;
  }

  function hold(act, direction) { if (RZ.Input && RZ.Input.virtual) RZ.Input.virtual(act, true, direction); }
  function drop(act) { if (RZ.Input && RZ.Input.virtual) RZ.Input.virtual(act, false); }

  /* ---------------- 右侧按键：多指按住计数 ---------------- */
  function attach(id, act) {
    const prev = pointers[id];
    if (prev === act) return;
    if (prev) detach(id);
    pointers[id] = act;
    pressCount[act] = (pressCount[act] || 0) + 1;
    if (pressCount[act] === 1) {
      const stick = activeStick();
      // 空串代表明确回中，undefined 留给键盘及没有摇杆语义的调用方。
      hold(act, (stick && (act === 'dash' ? stick.h : stick.v)) || '');
    }
  }

  function detach(id) {
    const act = pointers[id];
    if (!act) return;
    delete pointers[id];
    pressCount[act] = Math.max(0, (pressCount[act] || 0) - 1);
    if (pressCount[act] === 0) drop(act);
  }

  /* ---------------- 左侧浮动摇杆 ---------------- */
  const sticks = {};   // touch id -> { ox, oy, x, y, h, v }

  function inStickZone(lx, ly) {
    return lx < STICK_ZONE.x && ly > STICK_ZONE.y;
  }

  // 中心死区与方向阈值分开。横向走位时，轻微偏斜不会误触上挑或下扫。
  function stickDir(dx, dy, st) {
    let h=null, v=null;
    const gain=100/settings.speed;
    const side=settings.dead+2*gain, vertical=settings.dead+10*gain;
    if (Math.abs(dx)>=side*(st.h ? .68:1)) h=dx>0?'right':'left';
    const same=st.v && (dy>0)===(st.v==='down');
    if (Math.abs(dy)>=vertical*(same ? .7:1) && Math.abs(dy)>Math.abs(dx)*(same ? .44:.62))
      v=dy>0?'down':'aimUp';
    return { h: h, v: v };
  }

  function applyStick(st) {
    const a = stickDir(st.x - st.ox, st.y - st.oy, st);
    if (a.h !== st.h) { if (st.h) drop(st.h); if (a.h) hold(a.h); st.h = a.h; }
    if (a.v !== st.v) { if (st.v) drop(st.v); if (a.v) hold(a.v); st.v = a.v; }
  }

  function endStick(id) {
    const st = sticks[id];
    if (!st) return;
    if (st.h) drop(st.h);
    if (st.v) drop(st.v);
    delete sticks[id];
  }

  function activeStick() {
    const keys = Object.keys(sticks);
    return keys.length ? sticks[keys[0]] : null;
  }

  /* ---------- 触摸入口（坐标为逻辑坐标） ---------- */
  function down(id, lx, ly, pad) {
    if (editing) { editDown(id,lx,ly,pad||0); return true; }
    const b = findHit(lx, ly, pad);
    if (b) {
      if (b.act === 'pause') {
        if (hooks.onPause) hooks.onPause();
        return true;
      }
      attach(id, resolve(b).act);
      return true;
    }
    // 左半屏任意位置：生成浮动摇杆（锚点就在按下的地方，拇指不用找按键）
    if (inStickZone(lx, ly)) {
      if (activeStick()) return true;
      sticks[id] = { ox: lx, oy: ly, x: lx, y: ly, h: null, v: null };
      return true;
    }
    return false;
  }

  function move(id, lx, ly, pad) {
    if (editing) return editMove(id,lx,ly,pad||0);
    const st = sticks[id];
    if (st) {
      st.x = lx;
      st.y = ly;
      applyStick(st);
    }
  }

  function up(id, cancel) {
    if (editing) return editUp(id,cancel);
    if (sticks[id]) { endStick(id); return; }
    detach(id);
  }

  function reset() {
    if (drag) editUp(drag.id,true);
    Object.keys(sticks).forEach(function (id) { endStick(id); });
    Object.keys(pointers).forEach(function (id) { delete pointers[id]; });
    Object.keys(pressCount).forEach(function (a) { pressCount[a] = 0; drop(a); });
    // 兜底：清空四个方向，避免极端情况下摇杆方向残留
    ['left', 'right', 'up', 'aimUp', 'down'].forEach(function (a) { drop(a); });
  }

  /* ---------- 绘制 ---------- */
  function circle(ctx, x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
  }

  function label(ctx, text, x, y, size, color, weight) {
    ctx.font = (weight || '800') + ' ' + size + 'px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function drawButton(ctx, b, pad, opts) {
    const p = posOf(b, pad);
    const pressed = (pressCount[b.act] || 0) > 0;
    const x = p.x, y = p.y, r = b.r;
    const o = opts || {};
    const dim = !!o.dim;
    const glow = !!o.glow;
    const border = o.border || 'rgba(160,215,255,0.55)';
    const fill = pressed ? 'rgba(80,190,255,0.62)' : (o.fill || 'rgba(6,12,26,0.46)');

    ctx.save();
    if (pressed) { ctx.translate(x, y); ctx.scale(0.93, 0.93); ctx.translate(-x, -y); }
    if (glow && !dim && (!RZ.Perf || RZ.Perf.tier < 2)) { ctx.shadowColor = border; ctx.shadowBlur = 16; }
    circle(ctx, x, y, r);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = pressed ? 3 : 2;
    ctx.strokeStyle = pressed ? '#ffffff' : border;
    ctx.stroke();

    // 内环高光
    if (!dim) {
      circle(ctx, x, y, r - 5);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255,255,255,0.10)';
      ctx.stroke();
    }
    ctx.restore();
  }

  // 未操作时的静态提示：左下角的虚拟方向盘轮廓
  function drawHintPad(ctx, t) {
    const x = 150, y = 578;
    const pulse = 0.5 + 0.5 * Math.sin((t || 0) * 0.06);
    ctx.save();
    ctx.globalAlpha *= 0.5 + pulse * 0.12;
    circle(ctx, x, y, 66);
    ctx.fillStyle = 'rgba(8,18,36,0.34)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(150,215,255,0.5)';
    ctx.setLineDash([7, 9]);
    ctx.stroke();
    ctx.setLineDash([]);
    circle(ctx, x, y, 26);
    ctx.fillStyle = 'rgba(120,190,255,0.18)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(170,225,255,0.55)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // 四个方向的小箭头
    ctx.fillStyle = 'rgba(220,240,255,0.82)';
    ctx.font = '900 20px "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('◀', x - 48, y + 1);
    ctx.fillText('▶', x + 48, y + 1);
    ctx.fillText('▲', x, y - 48);
    ctx.fillText('▼', x, y + 48);
    ctx.font = '700 19px "PingFang SC", sans-serif';
    ctx.fillStyle = 'rgba(210,232,255,0.9)';
    ctx.fillText('↑ 上挑   ↓ 下扫', x, y + 88);
    ctx.restore();
  }

  // 操作中的浮动摇杆
  function drawStick(ctx, st) {
    const dx = st.x - st.ox, dy = st.y - st.oy;
    const len = Math.hypot(dx, dy);
    const k = Math.min(settings.speed/100, STICK_MAX/Math.max(1,len));
    const kx = st.ox + dx * k, ky = st.oy + dy * k;
    ctx.save();
    // 底座
    circle(ctx, st.ox, st.oy, STICK_R);
    ctx.fillStyle = 'rgba(8,18,36,0.42)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(150,220,255,0.62)';
    ctx.stroke();
    circle(ctx, st.ox, st.oy, STICK_R - 9);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.stroke();
    // 方向箭头（激活高亮）
    const acts = { left: st.h === 'left', right: st.h === 'right', up: st.v === 'aimUp', down: st.v === 'down' };
    const glyph = [['left', '◀', -1, 0], ['right', '▶', 1, 0], ['up', '▲', 0, -1], ['down', '▼', 0, 1]];
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < glyph.length; i++) {
      const g = glyph[i];
      const on = !!acts[g[0]];
      ctx.font = '900 ' + (on ? 24 : 19) + 'px "PingFang SC", sans-serif';
      ctx.fillStyle = on ? '#ffffff' : 'rgba(200,228,255,0.46)';
      ctx.fillText(g[1], st.ox + g[2] * (STICK_R + 18), st.oy + g[3] * (STICK_R + 18));
    }
    // 摇杆头
    circle(ctx, kx, ky, 27);
    ctx.fillStyle = 'rgba(90,196,255,0.66)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    circle(ctx, kx, ky, 12);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fill();
    ctx.restore();
  }

  function draw(ctx, battle, t, pad) {
    if (editing) return drawEditor(ctx,pad||0);
    const p = battle && battle.player;
    if (!p || !p.char) return;
    pad = pad || 0;
    const c = p.char;
    const ko = battle.state === 'victory' || battle.state === 'defeat';
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = ko ? 0.35 : settings.opacity/100;

    const st = activeStick();
    if (st) drawStick(ctx, st); else drawHintPad(ctx, t);
    const actors = [p].concat(battle.enemies || []);
    const zoom = battle.viewZoom || 1;
    for (let i = 0; i < BTN.length; i++) {
      // 按下后的招式与输入保持一致，松开摇杆只影响下一次出招。
      let b = resolve(BTN[i]);
      if (b.kind === 'skill') {
        const locked = pressCount.skill2 ? 1 : pressCount.skill3 ? 2 : pressCount.skill1 ? 0 : pressCount.ranged ? -1 : null;
        if (locked != null && b.idx !== locked)
          b = Object.assign({}, b, { idx: locked, act: locked === -1 ? 'ranged' : 'skill' + (locked + 1) });
      }
      if (!editing && (b.act === 'assist' || b.act === 'tag') && hooks.isDuel && hooks.isDuel()) continue;
      const p2 = posOf(b, pad);
      const x = p2.x, y = p2.y, r = b.r;
      const pressed = (pressCount[b.act] || 0) > 0;

      const covers = actors.some(f => f.alive && Math.abs((f.x - battle.camX) * zoom - (battle.viewPadX || 0) - x) < r + 70 &&
        Math.abs(612 + (battle.camLift || 0) + (f.y - 612 - 56 * f.scale) * zoom - y) < r + 90);
      ctx.globalAlpha = ko ? .35 : pressed || b.kind==='pause' ? 1 :
        settings.opacity/100 * (covers ? .5 : 1);
      if (b.kind === 'main') {
        const tech = b.act === 'up' && (p.canAirTech() || (p.state === 'down' && p.stateFrame >= 6));
        const push = b.act === 'dash' && p.canPush();
        const chase = b.act === 'up' && p.onGround && p.currentAction && p.currentAction.jumpCancel && p.currentAction.connected;
        const follow = b.act === 'light' && p.currentAction && p.currentAction.rushDistance && p.currentAction.connected;
        const cue = tech || push || chase || follow;
        drawButton(ctx, b, pad, { glow: cue, border: cue ? '#83ffec' : 'rgba(170,230,255,0.62)',
          fill: cue ? 'rgba(7,106,118,0.85)' : 'rgba(10,26,48,0.42)' });
        const attack = b.act === 'light' || b.act === 'heavy';
        const drop = b.act==='up' && p.onGround && p.y<RZ.GROUND_Y && st && st.v==='down';
        const name = tech ? '受身' : push ? '推防' : chase ? '追击' : attack && p.dashTimer > 0 ? '突袭' : drop ? '下台' : attack && st && st.v === 'aimUp' && p.onGround ? '上挑'
          : attack && st && st.v === 'down' ? (p.onGround ? '下扫' : '下劈') : b.label;
        label(ctx, name, x, y + 1, r * 0.44, pressed ? '#ffffff' : 'rgba(236,247,255,0.94)', '900');
      } else if (b.kind === 'skill') {
        const sk = b.idx === -1 ? c.ranged : c.skills[b.idx];
        if (!sk) continue;
        const cd = p.cds[sk.id] || 0;
        const cdMax = sk.cd || 60;
        const cost = p.skillCost ? p.skillCost(sk) : sk.cost;
        const enough = p.qi >= cost;
        const ready = enough && cd <= 0;
        drawButton(ctx, b, pad, {
          dim: !ready,
          glow: ready,
          border: ready ? c.color : 'rgba(150,170,200,0.42)',
          fill: ready ? 'rgba(12,34,58,0.55)' : 'rgba(6,10,20,0.42)'
        });
        const nm = String(sk.name || '').slice(0, 4);
        const caption = ['远攻','↔技','↑技','↓技'][b.idx + 1];
        if (!cd) label(ctx, caption, x, y - 12, 23, ready ? '#fff' : '#bacada');
        if (ready) label(ctx, nm, x, y + 16, 17, '#deefff');
        if (cd > 0) {
          const ratio = Math.max(0, Math.min(1, cd / cdMax));
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.arc(x, y, r - 1, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
          ctx.closePath();
          ctx.fillStyle = 'rgba(2,4,10,0.66)';
          ctx.fill();
          ctx.restore();
          label(ctx, caption, x, y - 14, 20, '#c4cede');
          label(ctx, (Math.ceil(cd / 6) / 10).toFixed(1), x, y + 13, 22, '#ffc0c0', '900');
        } else if (!enough) {
          label(ctx, cost + '气', x, y + r * 0.42, r * 0.36, 'rgba(255,170,180,0.92)', '800');
        }
      } else if (b.kind === 'assist') {
        const ac = battle.assistChar;
        const cd = battle.assistCd || 0;
        const cdMax = battle.assistCdMax || 780;
        const active = !!battle.assist;
        const ready = !!ac && cd <= 0 && !active;
        drawButton(ctx, b, pad, {
          dim: !ready,
          glow: ready,
          border: ready ? (ac ? ac.color : '#9fe8ff') : 'rgba(150,170,200,0.42)',
          fill: ready ? 'rgba(30,24,58,0.62)' : 'rgba(6,10,20,0.42)'
        });
        label(ctx, '援护', x, y - r * 0.16, r * 0.46, ready ? '#ffffff' : 'rgba(230,240,255,0.42)', '900');
        if (ac) label(ctx, String(ac.name).split('\u00b7').pop().slice(0, 2), x, y + r * 0.48, r * 0.34, ready ? 'rgba(220,244,255,0.92)' : 'rgba(200,214,236,0.46)', '700');
        if (cd > 0) {
          const ratio = Math.max(0, Math.min(1, cd / cdMax));
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.arc(x, y, r - 1, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
          ctx.closePath();
          ctx.fillStyle = 'rgba(2,4,10,0.66)';
          ctx.fill();
          ctx.restore();
          label(ctx, (cd / 60).toFixed(1), x, y + 1, r * 0.5, '#ffc0c0', '900');
        } else if (active) {
          label(ctx, '入场', x, y + r * 0.46, r * 0.34, 'rgba(255,230,150,0.95)', '800');
        }
      } else if (b.kind === 'awaken') {
        const aw = c.awaken || {};
        const cost = RZ.AWAKEN_COST || 50;
        const on = p.awakenT > 0;
        const ready = !on && p.qi >= cost;
        const col = aw.aura || '#ffd45c';
        drawButton(ctx, b, pad, {
          dim: !ready && !on,
          glow: ready || on,
          border: (ready || on) ? col : 'rgba(150,170,200,0.42)',
          fill: on ? 'rgba(70,44,8,0.62)' : (ready ? 'rgba(58,38,10,0.58)' : 'rgba(6,10,20,0.42)')
        });
        label(ctx, on ? '觉醒' : '爆气', x, y - r * 0.16, r * 0.46, (ready || on) ? '#ffe680' : 'rgba(230,240,255,0.42)', '900');
        if (on) {
          label(ctx, (p.awakenT / 60).toFixed(1) + 's', x, y + r * 0.48, r * 0.36, 'rgba(255,236,170,0.95)', '800');
        } else if (ready) {
          label(ctx, 'READY', x, y + r * 0.48, r * 0.26, 'rgba(255,230,150,0.9)', '800');
        } else {
          label(ctx, '50气', x, y + r * 0.48, r * 0.32, 'rgba(200,220,250,0.66)', '700');
        }
      } else if (b.kind === 'tag') {
        const nx = battle.nextTeamChar ? battle.nextTeamChar() : null;
        const cd = battle.tagCd || 0;
        const cdMax = battle.tagCdMax || 300;
        const ko = battle.state === 'victory' || battle.state === 'defeat';
        const ready = !!nx && cd <= 0 && !ko;
        drawButton(ctx, b, pad, {
          dim: !ready,
          glow: ready,
          border: ready ? (nx.color || '#ffe680') : 'rgba(150,170,200,0.42)',
          fill: ready ? 'rgba(30,24,58,0.62)' : 'rgba(6,10,20,0.42)'
        });
        label(ctx, '换人', x, y - r * 0.16, r * 0.46, ready ? '#ffffff' : 'rgba(230,240,255,0.42)', '900');
        if (nx) label(ctx, String(nx.name).split('\u00b7').pop().slice(0, 2), x, y + r * 0.48, r * 0.34, ready ? 'rgba(220,244,255,0.92)' : 'rgba(200,214,236,0.46)', '700');
        if (cd > 0) {
          const ratio = Math.max(0, Math.min(1, cd / cdMax));
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.arc(x, y, r - 1, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
          ctx.closePath();
          ctx.fillStyle = 'rgba(2,4,10,0.66)';
          ctx.fill();
          ctx.restore();
          label(ctx, (cd / 60).toFixed(1), x, y + 1, r * 0.5, '#ffc0c0', '900');
        }
      } else if (b.kind === 'ult') {
        const full = p.qi >= 100;
        const wave = 0.5 + 0.5 * Math.sin((t || 0) * 0.16);
        drawButton(ctx, b, pad, {
          dim: !full,
          glow: full,
          border: full ? '#ffd45c' : 'rgba(150,170,200,0.42)',
          fill: full ? 'rgba(64,44,10,0.58)' : 'rgba(6,10,20,0.42)'
        });
        if (full) {
          ctx.save();
          circle(ctx, x, y, r - 4);
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = 'rgba(255,224,120,' + (0.35 + wave * 0.55).toFixed(2) + ')';
          ctx.stroke();
          ctx.restore();
        }
        label(ctx, '奥义', x, y - (full ? r * 0.08 : r * 0.18), r * 0.46, full ? '#ffe680' : 'rgba(230,240,255,0.42)', '900');
        if (!full) label(ctx, Math.floor(p.qi) + '%', x, y + r * 0.44, r * 0.32, 'rgba(200,220,250,0.72)', '700');
        else label(ctx, 'READY', x, y + r * 0.44, r * 0.26, 'rgba(255,230,150,0.9)', '800');
      } else if (b.kind === 'pause') {
        ctx.save();
        if (pressed) { ctx.translate(x, y); ctx.scale(0.93, 0.93); ctx.translate(-x, -y); }
        circle(ctx, x, y, r);
        ctx.fillStyle = pressed ? 'rgba(80,190,255,0.62)' : 'rgba(6,12,26,0.52)';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(170,225,255,0.6)';
        ctx.stroke();
        ctx.fillStyle = '#eaf6ff';
        ctx.fillRect(x - 6, y - 7, 4, 14);
        ctx.fillRect(x + 2, y - 7, 4, 14);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  return {
    edit,
    get editing() { return editing; },
    get rightInset() { return rightInset; },
    down: down,
    move: move,
    up: up,
    reset: reset,
    draw: draw,
    BTN: BTN,
    resolve: resolve,
    STICK_ZONE: STICK_ZONE
  };
}

  const api = { create: create };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (global.RZ) global.RZ.Controls = api;
})(typeof window !== 'undefined' ? window : globalThis);
