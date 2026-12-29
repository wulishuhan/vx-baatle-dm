/* ============================================================
   界痕·零式 小程序 — 主控（场景流程 / 存档 / 渲染 / 触摸输入）
   负责：画布布局（1280×720 逻辑视口居中）、固定步长主循环、场景切换、
   WXML 数据同步、把触屏事件转给虚拟按键与 RZ.Input。
   ============================================================ */
'use strict';

const UI = require('./mp-ui.js');
const Controls = require('./mp-controls.js');
let PACKS = { packs: [], byChar: {} };
try { PACKS = require('./anim_packs.js') || PACKS; } catch (e) { console.warn('[RZ] anim_packs missing'); }

const W = 1280, H = 720;
const SAVE_KEY = 'rift_zero_save_v1';

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function hash(n) { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); }
function round2(v) { return Math.round(v * 100) / 100; }
function round3(v) { return Math.round(v * 1000) / 1000; }

function createGame(page, RZ) {
  const G = {
    page: page,
    RZ: RZ,
    scene: 'title',
    paused: false,
    charIdx: 0,
    assistIdx: 1,      // 援护队友（默认下一名角色，可在选人页顶部更换）
    touch: true,
    trialMode: false,  // 连段试炼（木桩自由练习）
    diffIdx: 1,
    stageIdx: 0,
    totalScore: 0,
    carryHpRatio: 1,
    battle: null,
    t: 0,
    tick: 0,
    pausedT: 0,
    canvas: null,
    ctx: null,
    layout: null,
    running: false,
    raf: 0,
    last: 0,
    acc: 0,
    readySent: false,
    bootAt: 0,
    errCount: 0,
    save: null,
    roster: [],
    diffs: [],
    unlockTried: false,
    packTimers: {},
    packsLoaded: {},     // 已加载完成的动作分包
    packsLoading: {},    // 正在加载的分包 -> 等待回调列表
    packsFailed: {},     // 分包名 -> 最近失败时间戳（短时间内部重复触发）
    animSeq: 0           // 动画预载序号，防止旧分包回调覆盖新关卡
  };

  G.controls = Controls.create(RZ, {
    isDuel: () => !!(G.battle && G.battle.duel),
    loadLayout: key => wx.getStorageSync(key),
    saveLayout: (key,value) => wx.setStorageSync(key,value),
    onEditor: editing => { G.dirty=true; G.emit({editing}); },
    onPause: function () { G.togglePause(); }
  });

  /* ---------------- 动作图集分包（packs/p_<角色>，由 utils/anim_packs.js 描述） ---------------- */
  // 角色 id 列表 → 需要加载的分包名列表
  G.packsFor = function (charIds) {
    const need = {};
    const list = charIds || [];
    for (let i = 0; i < list.length; i++) {
      const ps = (PACKS.byChar && PACKS.byChar[list[i]]) || [];
      for (let j = 0; j < ps.length; j++) need[ps[j]] = true;
    }
    return Object.keys(need);
  };

  // 加载若干分包；无论成功/失败/不支持，完成后都会回调 done（不抛错、不阻塞）
  G.loadPacks = function (names, done) {
    const queue = [];
    const seen = {};
    for (let i = 0; i < (names || []).length; i++) {
      const n = names[i];
      if (!n || seen[n]) continue;
      seen[n] = true;
      if (G.packsLoaded[n]) continue;
      queue.push(n);
    }
    let left = queue.length;
    let finished = false;
    function fin() {
      if (finished) return;
      finished = true;
      if (typeof done === 'function') { try { done(); } catch (e) { console.error('[RZ] pack done', e); } }
    }
    if (!left) { fin(); return; }

    function one(n) {
      // 同一分包正在加载：挂到等待队列
      if (G.packsLoading[n]) {
        G.packsLoading[n].push(function () { if (--left === 0) fin(); });
        return;
      }
      // 刚失败过的分包 4 秒内不重复触发，由后续操作（重试/下一关/重新选人）再试
      if (G.packsFailed[n] && Date.now() - G.packsFailed[n] < 4000) {
        if (--left === 0) fin();
        return;
      }
      const waiters = G.packsLoading[n] = [];
      const settle = function (ok) {
        if (G.destroyed || G.packsLoading[n] !== waiters) return;
        clearTimeout(G.packTimers[n]);
        delete G.packTimers[n];
        delete G.packsLoading[n];
        if (ok) { G.packsLoaded[n] = true; delete G.packsFailed[n]; }
        else { G.packsFailed[n] = Date.now(); }
        for (let i = 0; i < waiters.length; i++) { try { waiters[i](); } catch (e) {} }
        if (--left === 0) fin();
      };
      G.packTimers[n] = setTimeout(() => settle(false), 12000);
      try {
        if (typeof wx !== 'undefined' && wx && typeof wx.loadSubpackage === 'function') {
          wx.loadSubpackage({ name: n, success: () => settle(true), fail: () => settle(false) });
        } else if (typeof require.async === 'function') {
          // 部分小程序宿主只支持异步跨包模块加载。
          require.async('../packs/' + n + '/ready.js').then(() => settle(true), () => settle(false));
        } else {
          settle(!!G.page.data.preview);
        }
      } catch (e) { settle(false); }
    }
    for (let i = 0; i < queue.length; i++) one(queue[i]);
  };

  // 确保 scope 里角色的动作图集可用后再预载；分包未就绪时战斗照常进行（引擎回退静态 chibi）
  G.preloadAnim = function (ids) {
    const seq = ++G.animSeq;
    for (const id of ids) RZ.Assets.chibi(id);
    const pending = G.packsFor(ids).filter(n => !G.packsLoaded[n]);
    const apply = function () {
      if (G.destroyed || seq !== G.animSeq) return;
      const ready = ids.filter(id => G.packsFor([id]).every(name => G.packsLoaded[name]));
      RZ.Anim.preload(ready);
    };
    // 立即释放上场以外的旧角色。每个角色分包独立就绪，慢包不阻塞其他人。
    apply();
    for (const n of pending) G.loadPacks([n], apply);
  };

  // 选人/进选人界面时顺手预取该角色需要的分包
  G.prefetchChar = function () {
    const c = RZ.ROSTER[G.charIdx];
    if (!c) return;
    const ids = [c.id];
    const a = RZ.ROSTER[G.assistIdx];
    if (a && a.id !== c.id) ids.push(a.id);
    // 3 人小队：第三名候补的图集一并预取，换人时不掉帧
    for (let i = 0; i < RZ.ROSTER.length; i++) {
      const r = RZ.ROSTER[i];
      if (r.id !== c.id && (!a || r.id !== a.id)) { ids.push(r.id); break; }
    }
    G.loadPacks(G.packsFor(ids), null);
  };
  // 玩家显式重试（重开/下一关/再挑战）时清掉失败缓存，允许重新拉取分包
  G.clearPackFails = function () {
    for (let i = 0; i < PACKS.packs.length; i++) delete G.packsFailed[PACKS.packs[i]];
  };

  /* ---------------- 存档（本机） ---------------- */
  G.loadSave = function () {
    try {
      const s = wx.getStorageSync(SAVE_KEY);
      if (s && typeof s === 'object') {
        return Object.assign({ best: 0, clears: 0, bestChar: '' }, s, {
          best: Number(s.best) || 0,
          clears: Number(s.clears) || 0
        });
      }
    } catch (e) {}
    return { best: 0, clears: 0, bestChar: '' };
  };
  G.writeSave = function () {
    try { wx.setStorageSync(SAVE_KEY, G.save); } catch (e) {}
  };
  G.save = G.loadSave();
  G.roster = UI.buildRoster(RZ);
  G.diffs = UI.buildDiffs(RZ);

  /* ---------------- 数据同步 ---------------- */
  G.emit = function (patch) {
    try { G.page.setData(patch); } catch (e) { console.error('[RZ] setData', e); }
  };

  G.emitInit = function () {
    G.emit({
      scene: G.scene,
      ready: false,
      title: UI.buildTitle(G.save),
      roster: G.roster,
      diffs: G.diffs,
      muted: RZ.Audio.isMuted(),
      sel: UI.buildSel(RZ, G.charIdx, G.diffIdx, G.assistIdx)
    });
  };

  G.show = function (name) {
    G.scene = name;
    G.dirty = true;
    const patch = { scene: name };
    if (name === 'title') {
      patch.title = UI.buildTitle(G.save);
      patch.muted = RZ.Audio.isMuted();
    } else if (name === 'select') {
      patch.sel = UI.buildSel(RZ, G.charIdx, G.diffIdx, G.assistIdx);
      patch.roster = G.roster;
      patch.diffs = G.diffs;
      patch.muted = RZ.Audio.isMuted();
    } else if (name === 'pause') {
      patch.low = RZ.Perf.low;
      patch.vibration = RZ.Perf.vibration;
      patch.pause = G.battle.duel
        ? { duel: true, stage: RZ.STAGES[G.stageIdx].name + '  /  第 ' + match.round + ' 局  ·  ' + match.wins.join(' : ') }
        : UI.buildPause(RZ, G.stageIdx, G.diffIdx, G.trialMode, G.charIdx);
      if (G.battle.trialState) { patch.pause.trial = true; patch.pause.guard = G.battle.trialState.guard; }
      patch.muted = RZ.Audio.isMuted();
    }
    G.emit(patch);
  };

  /* ---------------- 音频（首次手势后解锁） ---------------- */
  G.unlock = function () {
    try {
      RZ.Audio.init();
      if (!G.unlockTried) {
        G.unlockTried = true;
        if (G.scene === 'title' || G.scene === 'select' || G.scene === 'help') RZ.Audio.setBgm('menu');
      }
    } catch (e) {}
  };
  G.sfx = function (name) {
    try { RZ.Audio.play(name); } catch (e) {}
  };
  G.menuBgm = function () {
    try { RZ.Audio.setBgm('menu'); } catch (e) {}
  };

  /* ---------------- 布局：16:9 逻辑视口居中 ---------------- */
  G.resize = function (cssW, cssH) {
    const winW = Math.max(1, cssW), winH = Math.max(1, cssH);
    let side = 0, top = 0, bottom = 0;
    try {
      const info = wx.getWindowInfo();
      const safe = info.safeArea;
      if (safe && info.screenWidth === winW && info.screenHeight === winH &&
          safe.right - safe.left > winW * .7 && safe.bottom - safe.top > winH * .7) {
        side = Math.max(0, safe.left, winW - safe.right);
        top = Math.max(0, safe.top);
        bottom = Math.max(0, winH - safe.bottom);
      }
      const capsule = wx.getMenuButtonBoundingClientRect();
      if (capsule && capsule.bottom > 0 && capsule.bottom < winH / 4) {
        const margin = (winW - (winH - top - bottom) * 16 / 9) / 2;
        if (margin < winW - capsule.left) top = Math.max(top, capsule.bottom + 2);
      }
    } catch (e) { /* 预览环境可能没有微信窗口 API */ }
    const frameH = Math.max(1, Math.min(winH - top - bottom, (winW - side * 2) * 9 / 16));
    const frameW = frameH * 16 / 9;
    const scale = RZ.Perf.scale;
    const r = 720 * scale / frameH;                    // backing px / css px
    let bw = Math.round(winW * r), bh = Math.round(winH * r);
    const offX = (bw - 1280 * scale) / 2;
    const frameT = (winH - frameH + top - bottom) / 2;
    const offY = frameT * r;
    G.dirty = true;
    G.layout = {
      winW: winW, winH: winH,
      frameH: frameH, frameW: frameW,
      frameL: (winW - frameW) / 2, frameT, side: side * r,
      em: frameH / 100,
      r: r, scale, bw: bw, bh: bh, offX: offX, offY: offY
    };
    if (G.canvas) {
      G.canvas.width = bw;
      G.canvas.height = bh;
      try { G.ctx = G.canvas.getContext('2d'); } catch (e) {}
    }
    G.emit({
      frameL: round2(G.layout.frameL),
      frameT: round2(G.layout.frameT),
      frameW: round2(frameW),
      frameH: round2(frameH),
      em: round3(G.layout.em),
      // 画布像素尺寸同步到模板属性：H5 预览的模板 diff 会清掉运行时写进 DOM 的 width/height 属性，
      // 绑定到 data 后 canvas 位图尺寸才能保持；真机上与 node.width/height 一致，无副作用
      cvW: bw,
      cvH: bh
    });
  };

  G.pad = function () {
    return G.layout ? Math.min(110, Math.max(0, (G.layout.offX - G.layout.side) / G.layout.scale)) : 0;
  };

  // 宽屏手机两侧多出的逻辑宽度（每侧）：战斗世界与场景背景铺满整屏，不再留黑边
  G.vp = function () {
    return G.layout ? Math.min(260, Math.max(0, G.layout.offX / G.layout.scale)) : 0;
  };

  G.toLogical = function (x, y) {
    const L = G.layout;
    const bx = x * (L.bw / L.winW);
    const by = y * (L.bh / L.winH);
    return { x: (bx - L.offX) / L.scale, y: (by - L.offY) / L.scale };
  };

  /* ---------------- 生命周期 ---------------- */
  G.attach = function (canvas, cssW, cssH) {
    G.canvas = canvas;
    if (RZ.__mp && RZ.__mp.init) RZ.__mp.init(canvas);
    G.resize(cssW, cssH);
    G.emitInit();
    try { if (RZ.Anim && RZ.Anim.preload) RZ.Anim.preload([]); } catch (e) {}
    G.bootAt = Date.now();
    G.assetsReady = false;
    try {
      if (RZ.Assets && RZ.Assets.load) {
        RZ.Assets.load(function () { G.assetsReady = true; G.maybeReady(); });
      }
    } catch (e) { console.error('[RZ] assets', e); }
    G.readyTimer = setTimeout(G.maybeReady, 1500);
    G.last = Date.now();
    G.acc = 0;
    // 进入选人再预取，标题界面不下载角色动作。
    G.running = true;
    const loop = G.loop = function () {
      G.raf = null;
      if (!G.running || G.hidden) return;
      try { G.frame(); } catch (err) { G.onError(err); }
      if (G.running && G.canvas && G.canvas.requestAnimationFrame) {
        G.raf = G.canvas.requestAnimationFrame(loop);
      }
    };
    if (canvas.requestAnimationFrame) G.raf = canvas.requestAnimationFrame(loop);
  };

  G.maybeReady = function () {
    if (G.destroyed || G.readySent) return;
    if (G.assetsReady || Date.now() - G.bootAt >= 1450) {
      G.readySent = true;
      G.emit({ ready: true });
    }
  };

  G.onError = function (err) {
    G.errCount++;
    if (G.errCount <= 8) console.error('[RZ] frame error', err && (err.stack || err.message) || err);
  };

  G.onShow = function () {
    if (G.hidden) {
      try { RZ.Audio.foreground(); } catch (_) {}
      G.hidden = false;
      if (G.running && G.loop && G.raf == null) G.raf = G.canvas.requestAnimationFrame(G.loop);
    }
    G.last = Date.now(); G.acc = 0; G.dirty = true;
  };

  G.onHide = function () {
    G.hidden = true;
    if (G.raf != null && G.canvas && G.canvas.cancelAnimationFrame) {
      G.canvas.cancelAnimationFrame(G.raf);
      G.raf = null;
    }
    try { RZ.Audio.background(); } catch (_) {}
    // 切后台自动暂停，避免回来时被围殴
    if (G.scene === 'battle' && G.battle && !G.paused) G.togglePause(true);
  };

  G.destroy = function () {
    G.destroyed = true;
    G.animSeq++;
    clearTimeout(G.readyTimer);
    for (const k of Object.keys(G.packTimers)) clearTimeout(G.packTimers[k]);
    G.packsLoading = {};
    G.running = false;
    RZ.Anim.preload([]);
    RZ.Input.clear();
    try { if (G.canvas && G.canvas.cancelAnimationFrame) G.canvas.cancelAnimationFrame(G.raf); } catch (e) {}
    try { RZ.Audio.stopBgm(); } catch (e) {}
    G.controls.reset();
  };

  /* ---------------- 主循环 ---------------- */
  G.frame = function () {
    if (G.hidden) return;
    const now = Date.now(), dt = now - G.last;
    G.last = now;
    const active = G.scene === 'battle' && !G.paused;
    if (G.scene === 'pause' && !G.dirty && G.layout.scale === RZ.Perf.scale) return;
    const n = RZ.Perf.advance(G, dt, active);
    if (!active && !G.dirty && now - G.lastPaint < 32) return;
    if (G.layout.scale !== RZ.Perf.scale) G.resize(G.layout.winW, G.layout.winH);
    if (!G.dirty && (!n || G.scene === 'pause')) return;
    G.dirty = false;
    G.lastPaint = now;
    G.t = G.tick;
    G.render();
  };

  G.step = function () {
    G.tick++;
    if (G.scene === 'battle' && G.battle && !G.paused) G.battle.update();
    RZ.Input.endFrame();
  };

  /* ---------------- 场景背景绘制（移植自 Web 版 game.js） ---------------- */
  function coverImage(ctx, img, x, y, w, h, zoom, ox, oy) {
    if (!img || !img.naturalWidth) return false;
    const iw = img.naturalWidth, ih = img.naturalHeight;
    const sc = Math.max(w / iw, h / ih) * (zoom || 1);
    const dw = iw * sc, dh = ih * sc;
    ctx.drawImage(img, x + (w - dw) / 2 + (ox || 0), y + (h - dh) / 2 + (oy || 0), dw, dh);
    return true;
  }

  function rgba(hex, a) {
    return RZ.Art && RZ.Art.rgba ? RZ.Art.rgba(hex, a) : hex;
  }

  G.drawLightBands = function (ctx, t, c1, c2) {
    const pv = G.vp(), vw = W + pv * 2;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 3; i++) {
      const x = -pv + ((t * (0.45 + i * 0.14) + i * 460) % (vw + 620)) - 360;
      const col = i % 2 ? c1 : c2;
      const g = ctx.createLinearGradient(x, 0, x + 240, H);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.5, rgba(col, 0.065));
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x, 0); ctx.lineTo(x + 110, 0); ctx.lineTo(x + 350, H); ctx.lineTo(x + 240, H);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  };

  G.drawParticles = function (ctx, t, colors, count) {
    const pv = G.vp(), vw = W + pv * 2;
    ctx.save();
    for (let i = 0; i < count; i++) {
      const sp = 0.18 + hash(i * 3.7) * 0.55;
      const x = -pv + ((hash(i * 5.1) * (vw + 120) + t * sp * 0.45) % (vw + 120)) - 60;
      const y = ((hash(i * 9.3) * (H + 120) - t * sp * 0.8 + (H + 120) * 10) % (H + 120)) - 60;
      const tw = 0.35 + 0.65 * Math.abs(Math.sin(t * 0.025 + i * 1.7));
      const sz = 1.2 + hash(i * 2.3) * 2.4;
      ctx.globalAlpha = tw * 0.72;
      ctx.fillStyle = colors[i % colors.length];
      if (i % 5 === 0) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(t * 0.012 + i);
        ctx.fillRect(-sz, -sz, sz * 2, sz * 2);
        ctx.restore();
      } else {
        ctx.beginPath(); ctx.arc(x, y, sz, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  };

  G.drawVignette = function (ctx, leftAlpha) {
    const pv = G.vp(), vw = W + pv * 2;
    const g = ctx.createRadialGradient(W * 0.58, H * 0.46, H * 0.22, W * 0.55, H * 0.5, W * 0.78);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(2,4,10,0.78)');
    ctx.fillStyle = g; ctx.fillRect(-pv, 0, vw, H);
    const lg = ctx.createLinearGradient(0, 0, W * 0.72, 0);
    lg.addColorStop(0, 'rgba(4,7,16,' + leftAlpha + ')');
    lg.addColorStop(1, 'rgba(4,7,16,0)');
    ctx.fillStyle = lg; ctx.fillRect(-pv, 0, vw, H);
    const bg = ctx.createLinearGradient(0, H * 0.68, 0, H);
    bg.addColorStop(0, 'rgba(4,7,16,0)');
    bg.addColorStop(1, 'rgba(4,7,16,0.85)');
    ctx.fillStyle = bg; ctx.fillRect(-pv, H * 0.68, vw, H * 0.32);
  };

  G.drawTitleScene = function (ctx, t) {
    const pv = G.vp(), vw = W + pv * 2;
    const key = RZ.Assets && RZ.Assets.get('title_key');
    if (key) {
      coverImage(ctx, key, -pv, 0, vw, H, 1.05, Math.sin(t * 0.006) * 12, Math.cos(t * 0.005) * 7);
    } else {
      RZ.Art.drawBackground(ctx, 'apex', t * 0.45, 2200, t, W, H);
    }
    G.drawVignette(ctx, 0.4);
  };

  G.drawSelectScene = function (ctx, t) {
    const pv = G.vp(), vw = W + pv * 2;
    const bg = RZ.Assets && RZ.Assets.bg('street');
    if (bg) coverImage(ctx, bg, -pv, 0, vw, H, 1.06, Math.sin(t * 0.004) * 14, 0);
    else RZ.Art.drawBackground(ctx, 'street', t * 0.2, 1800, t, W, H);
    ctx.fillStyle = 'rgba(4,7,16,0.55)'; ctx.fillRect(-pv, 0, vw, H);
    const c = RZ.ROSTER[G.charIdx] || RZ.ROSTER[0];
    const aura = ctx.createRadialGradient(880, 260, 20, 880, 300, 520);
    aura.addColorStop(0, rgba(c.color, 0.17));
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura; ctx.fillRect(0, 0, W, H);
    G.drawLightBands(ctx, t, c.color, '#ff4d8d');
    G.drawParticles(ctx, t, [c.color, '#5fe2ff', '#ffffff'], 42);
    G.drawVignette(ctx, 0.24);
  };

  G.drawMenuScene = function (ctx, t) {
    const pv = G.vp(), vw = W + pv * 2;
    const theme = G.scene === 'defeat' ? 'apex'
      : G.scene === 'ending' ? 'moon'
      : G.scene === 'clear' ? 'street' : 'bell';
    const bg = RZ.Assets && RZ.Assets.bg(theme);
    if (bg) coverImage(ctx, bg, -pv, 0, vw, H, 1.06, Math.sin(t * 0.003) * 16, 0);
    else RZ.Art.drawBackground(ctx, theme, t * 0.25, 1800, t, W, H);
    ctx.fillStyle = 'rgba(3,5,12,0.64)'; ctx.fillRect(-pv, 0, vw, H);
    const accent = G.scene === 'defeat' ? '#ff4d8d' : (G.scene === 'ending' || G.scene === 'clear') ? '#ffd45c' : '#5fe2ff';
    const aura = ctx.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, 560);
    aura.addColorStop(0, rgba(accent, 0.14));
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura; ctx.fillRect(0, 0, W, H);
    G.drawLightBands(ctx, t, accent, '#5fe2ff');
    G.drawParticles(ctx, t, [accent, '#5fe2ff', '#ffffff'], 48);
    G.drawVignette(ctx, 0.18);
  };

  G.render = function () {
    const ctx = G.ctx, L = G.layout;
    if (!ctx || !L || !G.canvas) return;
    const cw = G.canvas.width, ch = G.canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#02030a';
    ctx.fillRect(0, 0, cw, ch);
    // 逻辑坐标原点在 16:9 安全框左上角（offX = 宽屏两侧多出的逻辑宽度 pv）。
    // 战斗世界 / 场景背景额外绘制在 x∈[-pv, 0) 与 (W, W+pv] 的负/超界逻辑区间，正好落在两侧画布上，
    // 铺满整屏不再留黑边；HUD 与菜单仍排布在 0..W 的安全区内。
    ctx.setTransform(L.scale, 0, 0, L.scale, L.offX, L.offY);
    const pv = G.vp();
    const t = G.t;
    const s = G.scene;
    if ((s === 'battle' || s === 'pause') && G.battle) {
      if (G.battle.viewPadX !== pv) G.battle.viewPadX = pv;
      G.battle.draw(ctx, s === 'pause' ? G.pausedT : t);
      if (s === 'battle' || G.controls.editing) {
        ctx.setTransform(L.scale, 0, 0, L.scale, L.offX, L.offY);
        G.controls.draw(ctx, G.battle, t, G.pad());
      }
    } else if (s === 'title') {
      G.drawTitleScene(ctx, t);
    } else if (s === 'select') {
      G.drawSelectScene(ctx, t);
    } else {
      G.drawMenuScene(ctx, t);
    }
  };

  /* ---------------- 流程 ---------------- */
  const match = {
    cpu: true, picks: [0, 1], stage: 0,
    menu(result) {
      G.paused = false;
      G.battle = null;
      G.controls.reset();
      RZ.Input.clear();
      if (G.scene !== 'duel') {
        G.animSeq++;
        RZ.Anim.preload([]);
        G.menuBgm();
        G.show('duel');
      }
      G.loadPacks(G.packsFor(this.picks.map(i => RZ.ROSTER[i].id)));
      G.emit({ vs: {
        result: result || '', stage: this.stage,
        maps: RZ.STAGES.map(s => ({ name: s.name, theme: s.theme, ledges:RZ.Battle.preview(s.theme) })),
        sides: this.picks.map((i, side) => {
          const c = RZ.ROSTER[i];
          return { side, id: c.id, name: c.name, style: c.passive.style, skills: c.skills.map(s => ({ id: s.id, name: s.name, iconPath: '/assets/skill_' + s.id + '.webp' })) };
        })
      } });
    },
    next() {
      this.round++;
      G.stageIdx = this.stage;
      G.trialMode = G.paused = false;
      G.controls.reset();
      RZ.Input.clear();
      RZ.FX.clear();
      G.battle = new RZ.Duel(G, this);
      G.battle.viewPadX = G.vp();
      G.show('battle');
    }
  };
  G.openDuel = function () {
    G.unlock();
    match.menu();
  };
  G.chooseDuel = function (side, delta) {
    if (G.scene !== 'duel') return;
    if (side === 2) match.stage = delta;
    else {
      const n = RZ.ROSTER.length;
      match.picks[side] = (match.picks[side] + delta + n) % n;
    }
    G.sfx('ui');
    match.menu();
  };
  G.startDuel = function () {
    G.unlock();
    G.clearPackFails();
    RZ.Assets.bg(RZ.STAGES[match.stage].theme);
    G.preloadAnim(match.picks.map(i => RZ.ROSTER[i].id));
    match.wins = [0, 0];
    match.round = 0;
    match.next();
  };

  G.startRun = function () {
    G.unlock();
    G.sfx('select');
    G.trialMode = false;
    G.stageIdx = 0;
    G.totalScore = 0;
    G.carryHpRatio = 1;
    G.startStage(0);
  };

  // 连段试炼：木桩自由练习 + 目标清单（不计分、不设失败）
  G.startTrial = function () {
    G.unlock();
    G.clearPackFails();
    G.sfx('select');
    G.trialMode = true;
    G.stageIdx = 0;
    G.totalScore = 0;
    G.carryHpRatio = 1;
    G.startStage(0);
  };

  G.startStage = function (idx) {
    G.stageIdx = idx;
    RZ.Input.clear();
    G.controls.reset();
    G.paused = false;
    try { RZ.FX.clear(); } catch (e) {}
    const stage = RZ.STAGES[idx];
    const scope = {};
    const mainId = RZ.ROSTER[G.charIdx].id;
    const assistId = RZ.ROSTER[G.assistIdx] ? RZ.ROSTER[G.assistIdx].id : null;
    scope[mainId] = 1;
    if (assistId) scope[assistId] = 1;
    // 3 人小队：第三名候补刻印者也要预载动作图集（换人会切到该角色）
    for (let i = 0; i < RZ.ROSTER.length; i++) {
      if (RZ.ROSTER[i].id !== mainId && RZ.ROSTER[i].id !== assistId) { scope[RZ.ROSTER[i].id] = 1; break; }
    }
    if (G.trialMode) scope.wisp = 1;   // 试炼木桩
    else {
      for (let w = 0; w < stage.waves.length; w++) {
        const en = stage.waves[w].enemies || [];
        for (let i = 0; i < en.length; i++) scope[en[i]] = 1;
      }
    }
    RZ.Assets.bg(stage.theme);
    G.preloadAnim(Object.keys(scope));
    G.battle = new RZ.Battle(G, mainId, idx, RZ.DIFFICULTIES[G.diffIdx], G.carryHpRatio, G.totalScore, assistId, !!G.trialMode);
    // 宽屏手机：战斗画面横向铺满全屏（两侧多渲染 G.vp() 逻辑像素），HUD 仍留在 16:9 安全区
    G.battle.viewPadX = G.vp();
    G.pausedT = 0;
    G.show('battle');
  };

  G.retryStage = function () {
    if (G.battle && G.battle.duel) return G.startDuel();
    G.unlock();
    G.sfx('select');
    G.paused = false;
    G.clearPackFails();
    G.startStage(G.stageIdx);
  };

  G.nextStage = function () {
    G.unlock();
    G.sfx('select');
    G.clearPackFails();
    G.startStage(Math.min(RZ.STAGES.length - 1, G.stageIdx + 1));
  };

  G.backToSelect = function () {
    if (G.battle && G.battle.duel) return match.menu();
    G.unlock();
    G.sfx('ui');
    G.paused = false;
    G.trialMode = false;
    G.battle = null;
    RZ.Input.clear();
    G.controls.reset();
    G.animSeq++;
    try { if (RZ.Anim && RZ.Anim.preload) RZ.Anim.preload([]); } catch (e) {}
    G.menuBgm();
    G.show('select');
  };

  G.togglePause = function (silent) {
    if (G.controls.editing) { G.controls.edit(false); return; }
    if (G.scene === 'battle' && G.battle) {
      G.paused = true;
      G.battle.clearPendingInputs();
      G.pausedT = G.t;
      RZ.Input.clear();
      G.controls.reset();
      if (!silent) G.sfx('ui');
      G.show('pause');
    } else if (G.scene === 'pause') {
      G.paused = false;
      RZ.Input.clear();
      G.controls.reset();
      if (!silent) G.sfx('ui');
      G.scene = 'battle';
      G.dirty = true;
      G.last = Date.now();
      G.acc = 0;
      G.emit({ scene: 'battle' });
    }
  };

  G.finishEnding = function () {
    const c = RZ.ROSTER[G.charIdx];
    const isNewBest = G.totalScore > G.save.best;
    G.save.clears = (Number(G.save.clears) || 0) + 1;
    if (isNewBest) {
      G.save.best = G.totalScore;
      G.save.bestChar = c.name;
    }
    G.writeSave();
    G.menuBgm();
    if (G.save.best > 0) G.sfx('win');
    G.scene = 'ending';
    G.emit({
      scene: 'ending',
      ending: UI.buildEnding(RZ, G.charIdx, G.diffIdx, G.totalScore, G.save, isNewBest)
    });
  };

  // Battle 在胜负演出结束后回调
  G.onBattleEnd = function (win, result) {
    if (!win) {
      G.controls.reset();
      RZ.Input.clear();
      G.paused = false;
      G.scene = 'defeat';
      G.emit({
        scene: 'defeat',
        defeat: UI.buildDefeat(RZ, G.stageIdx, G.diffIdx, G.battle ? G.battle.totalScore : G.totalScore)
      });
      G.menuBgm();
      return;
    }
    G.totalScore = G.battle.totalScore;
    const diff = RZ.DIFFICULTIES[G.diffIdx];
    G.carryHpRatio = Math.min(1, G.battle.player.hp / G.battle.player.maxHp + diff.heal);
    if (G.stageIdx >= RZ.STAGES.length - 1) {
      G.finishEnding();
      return;
    }
    G.controls.reset();
    RZ.Input.clear();
    G.scene = 'clear';
    G.emit({
      scene: 'clear',
      clear: UI.buildClear(RZ, G.stageIdx, G.diffIdx, result, G.totalScore, G.carryHpRatio, G.battle)
    });
    G.menuBgm();
  };

  /* ---------------- 页面按钮事件 ---------------- */
  G.tapStart = function () {
    G.unlock();
    G.sfx('select');
    G.clearPackFails();
    G.show('select');
    G.prefetchChar();
  };
  G.tapHelp = function () { G.unlock(); G.sfx('ui'); G.show('help'); };
  G.tapHelpBack = function () { G.unlock(); G.sfx('ui'); G.show('title'); };
  G.toggleMute = function () {
    G.unlock();
    try { RZ.Audio.toggleMute(); } catch (e) {}
    G.emit({ muted: RZ.Audio.isMuted() });
  };
  G.tapSelectBack = function () { G.unlock(); G.sfx('ui'); G.show('title'); };
  G.pickChar = function (idx) {
    idx = Number(idx) | 0;
    if (idx < 0 || idx >= RZ.ROSTER.length || idx === G.charIdx) return;
    G.unlock();
    G.charIdx = idx;
    if (G.assistIdx === idx) G.assistIdx = (idx + 1) % RZ.ROSTER.length;
    G.sfx('ui');
    G.emit({ sel: UI.buildSel(RZ, G.charIdx, G.diffIdx, G.assistIdx) });
    G.prefetchChar();
  };
  G.pickAssist = function (idx) {
    idx = Number(idx) | 0;
    if (idx < 0 || idx >= RZ.ROSTER.length || idx === G.charIdx || idx === G.assistIdx) return;
    G.unlock();
    G.assistIdx = idx;
    G.sfx('ui');
    G.emit({ sel: UI.buildSel(RZ, G.charIdx, G.diffIdx, G.assistIdx) });
    G.prefetchChar();
  };
  G.pickDiff = function (idx) {
    idx = Number(idx) | 0;
    if (idx < 0 || idx >= RZ.DIFFICULTIES.length || idx === G.diffIdx) return;
    G.unlock();
    G.diffIdx = idx;
    G.sfx('ui');
    G.emit({ sel: UI.buildSel(RZ, G.charIdx, G.diffIdx, G.assistIdx) });
  };
  G.tapGo = function () { G.clearPackFails(); G.startRun(); };
  G.tapTrial = function () { G.startTrial(); };
  G.toggleQuality = function () {
    RZ.Perf.toggleLow();
    G.emit({ low: RZ.Perf.low });
  };
  G.toggleVibration = function () {
    RZ.Perf.toggleVibration();
    G.emit({ vibration: RZ.Perf.vibration });
  };
  G.tapTrialGuard = function () {
    if (G.scene !== 'pause' || !G.battle || !G.battle.trialState) return;
    G.battle.toggleTrialGuard();
    G.sfx('ui');
    G.dirty = true;
    G.emit({pause:Object.assign(UI.buildPause(RZ,G.stageIdx,G.diffIdx,G.trialMode,G.charIdx), {trial:true, guard:G.battle.trialState.guard})});
  };
  G.tapResume = function () { G.togglePause(); };
  G.tapRetryPause = function () { G.retryStage(); };
  G.tapQuit = function () { G.backToSelect(); };
  G.tapAgain = function () {
    G.unlock();
    G.sfx('select');
    G.clearPackFails();
    G.show('select');
    G.prefetchChar();
  };
  G.tapEndTitle = function () {
    G.unlock();
    G.sfx('ui');
    G.show('title');
  };

  /* ---------------- 触摸（画布） ---------------- */
  function touchXY(t) {
    const x = (t.x != null) ? t.x : (t.clientX != null ? t.clientX : 0);
    const y = (t.y != null) ? t.y : (t.clientY != null ? t.clientY : 0);
    return G.toLogical(x, y);
  }

  G.touchStart = function (e) {
    if ((G.scene !== 'battle' && !G.controls.editing) || !G.layout) return;
    if (G.controls.editing) G.dirty=true;
    const list = (e.changedTouches && e.changedTouches.length) ? e.changedTouches : (e.touches || []);
    const pad = G.pad();
    for (let i = 0; i < list.length; i++) {
      const p = touchXY(list[i]);
      G.controls.down(list[i].identifier, p.x, p.y, pad);
    }
  };

  G.touchMove = function (e) {
    if ((G.scene !== 'battle' && !G.controls.editing) || !G.layout) return;
    if (G.controls.editing) G.dirty=true;
    const list = (e.changedTouches && e.changedTouches.length) ? e.changedTouches : (e.touches || []);
    const pad = G.pad();
    for (let i = 0; i < list.length; i++) {
      const p = touchXY(list[i]);
      G.controls.move(list[i].identifier, p.x, p.y, pad);
    }
  };

  G.touchEnd = function (e, cancel) {
    if (G.controls.editing) G.dirty=true;
    const list = (e.changedTouches && e.changedTouches.length) ? e.changedTouches : (e.touches || []);
    for (let i = 0; i < list.length; i++) G.controls.up(list[i].identifier,cancel);
  };

  return G;
}

module.exports = createGame;
