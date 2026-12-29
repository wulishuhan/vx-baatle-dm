/* ============================================================
   界痕·零式 — 小程序唯一页面（横屏游戏页）
   页面只负责：拿画布节点、把触摸 / 键鼠 / 按钮事件转给 mp-game 控制器

   画布获取三层兜底：
     1) 页面实例 this.createSelectorQuery（小程序 Page 推荐写法）
     2) wx.createSelectorQuery（旧基础库 / 个别真机）
     3) 预览宿主（WorkBuddy 的 H5 预览）：没有 selectorQuery，但页面模板里的
        <canvas id="game"> 会被原样渲染成 DOM canvas —— 直接取它、补齐小程序的
        2D canvas 接口（createImage / requestAnimationFrame）与资源路径前缀后照常运行
   ============================================================ */
const RZ = require('../../engine/rz-bundle.js');
const createGame = require('../../utils/mp-game.js');

const EMPTY_SEL = {
  charIdx: 0, diffIdx: 1, name: '', en: '', role: '', quote: '', element: '', tag: '', bio: '',
  color: '#57d8ff', dark: '#123d5c', portrait: '', stats: [], skills: [], diffName: '', diffDesc: '',
  assistIdx: 1, assistId: '', assistName: '', assistArt: '', assists: [], passiveName: '', passiveDesc: ''
};

function getWin() {
  try {
    if (wx.getWindowInfo) return wx.getWindowInfo() || {};
    if (wx.getSystemInfoSync) return wx.getSystemInfoSync() || {};
  } catch (e) {}
  return {};
}

/* 预览宿主把页面挂在 /preview/<token>/ 下，静态资源要带同样前缀才能取到 */
function previewBase() {
  try {
    if (typeof location !== 'undefined' && location && location.pathname) {
      const m = String(location.pathname).match(/^\/preview\/([^/]+)(?:\/|$)/);
      if (m) return '/preview/' + m[1];
    }
  } catch (e) {}
  return '';
}

function findDomCanvas() {
  try {
    if (typeof document === 'undefined' || !document || !document.querySelector) return null;
    return document.querySelector('#game') ||
      document.querySelector('#wb-mini-root canvas') ||
      document.querySelector('canvas');
  } catch (e) { return null; }
}

/* 给浏览器 DOM canvas 补齐小程序 2D canvas 的接口，并让引擎的图片路径带上预览前缀 */
function patchDomCanvas(canvas) {
  const base = previewBase();
  if (base && RZ && typeof RZ.__abs === 'function') {
    const abs0 = RZ.__abs;
    RZ.__abs = function (u) {
      const s = abs0(u);
      if (typeof s !== 'string' || s.charAt(0) !== '/') return s;
      return s.indexOf(base + '/') === 0 ? s : base + s;
    };
  }
  if (typeof canvas.createImage !== 'function') {
    canvas.createImage = function () {
      try { return new window.Image(); } catch (e) { return null; }
    };
  }
  if (typeof canvas.requestAnimationFrame !== 'function') {
    const raf = (typeof window !== 'undefined' && window.requestAnimationFrame)
      ? window.requestAnimationFrame.bind(window)
      : function (fn) { return setTimeout(function () { fn(Date.now()); }, 16); };
    const caf = (typeof window !== 'undefined' && window.cancelAnimationFrame)
      ? window.cancelAnimationFrame.bind(window)
      : function (id) { clearTimeout(id); };
    canvas.requestAnimationFrame = raf;
    canvas.cancelAnimationFrame = caf;
  }
}

/* 预览宿主（桌面浏览器）：键盘 → RZ.Input.virtual，鼠标 / 触控笔 → 单指触摸 */
const KEY_ACTIONS = {
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  KeyJ: 'light', KeyZ: 'light', KeyK: 'heavy', KeyX: 'heavy',
  KeyL: 'dash', KeyC: 'dash', KeyU: 'ranged', ShiftLeft: 'guard', ShiftRight: 'guard',
  Digit1: 'skill1', KeyQ: 'skill1',
  Digit2: 'skill2', KeyE: 'skill2',
  Digit3: 'skill3', KeyR: 'skill3',
  Digit0: 'ult', KeyI: 'ult',
  KeyH: 'assist', Semicolon: 'assist', KeyO: 'awaken', KeyB: 'awaken', KeyT: 'tag', KeyG: 'tag'
};

function bindPreviewInput(canvas, game) {
  const offs = [];
  const on = function (target, type, fn, opt) {
    try {
      if (!target || typeof target.addEventListener !== 'function') return;
      target.addEventListener(type, fn, opt);
      offs.push(function () { try { target.removeEventListener(type, fn, opt); } catch (e) {} });
    } catch (e) {}
  };
  const keydown = function (ev) {
    if (!ev || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const code = ev.code || '';
    if (code === 'Escape' || code === 'KeyP') {
      if (game.scene === 'battle' || game.scene === 'pause') {
        ev.preventDefault();
        game.togglePause();
      }
      return;
    }
    const act = KEY_ACTIONS[code];
    if (!act) return;
    ev.preventDefault();
    RZ.Input.virtual(act, true);
  };
  const keyup = function (ev) {
    const act = KEY_ACTIONS[(ev && ev.code) || ''];
    if (act) RZ.Input.virtual(act, false);
  };
  const releaseAll = function () { try { RZ.Input.clear(); } catch (e) {} };
  on(window, 'keydown', keydown);
  on(window, 'keyup', keyup);
  on(window, 'blur', releaseAll);

  const touchEvt = function (ev) {
    let x = ev.clientX || 0, y = ev.clientY || 0;
    try {
      const r = canvas.getBoundingClientRect();
      x -= r.left; y -= r.top;
    } catch (e) {}
    return { changedTouches: [{ identifier: ev.pointerId == null ? 'preview-pointer' : ev.pointerId, x: x, y: y }] };
  };
  const down = function (ev) {
    if (ev.button != null && ev.button !== 0) return;
    try { ev.preventDefault(); } catch (e) {}
    try { game.touchStart(touchEvt(ev)); } catch (e) {}
  };
  const move = function (ev) { try { game.touchMove(touchEvt(ev)); } catch (e) {} };
  const up = function (ev) { try { game.touchEnd(touchEvt(ev)); } catch (e) {} };
  on(canvas, 'pointerdown', down);
  on(window, 'pointermove', move);
  on(window, 'pointerup', up);
  on(window, 'pointercancel', up);

  return function () {
    releaseAll();
    for (let i = 0; i < offs.length; i++) { try { offs[i](); } catch (e) {} }
  };
}

Page({
  data: {
    scene: 'title', editing:false,
    assistOpen: false, detailsOpen: false, advanced: false,
    ready: false,
    bootError: false,
    preview: false,
    em: 3.9,
    frameL: 0,
    frameT: 0,
    frameW: 693,
    frameH: 390,
    cvW: 1280,
    cvH: 720,
    muted: false,
    title: { best: '0', clears: '0', bestChar: '—' },
    roster: [],
    diffs: [],
    sel: EMPTY_SEL,
    pause: { stage: '' },
    clear: { stage: '', rank: 'C', rankSub: '', score: '0', total: '0', combo: '0 HITS', time: '0s', hp: '0%', detail: '0 / 0', story: '', heal: '' },
    defeat: { stage: '', scoreLine: '' },
    ending: { text: '', score: '0', best: '0', char: '', meta: '' }
  },

  onLoad() {
    this._disposed = false;
    this._game = null;
    this._resizeTimer = null;
    this._cleanupPreview = null;
    this._onPreviewResize = null;
  },

  onReady() {
    if (typeof wx !== 'undefined' && wx.onMemoryWarning) {
      this._onMemoryWarning = () => RZ.Perf.memoryWarning();
      wx.onMemoryWarning(this._onMemoryWarning);
    }
    const win = getWin();
    this._bootTimer = setTimeout(() => {
      if (!this._disposed && !this.data.ready) this.setData({ bootError: true });
    }, 5000);
    const winW = win.windowWidth || 844;
    const winH = win.windowHeight || 390;

    const attach = (canvas, cssW, cssH) => {
      if (this._game || this._disposed) return;
      if (!canvas || !canvas.getContext || !canvas.requestAnimationFrame || !canvas.getContext('2d')) {
        this.setData({ bootError: true });
        return;
      }
      const game = createGame(this, RZ);
      this._game = game;
      game.attach(canvas, cssW, cssH);
    };

    // 3) 预览宿主：直接取 DOM 里的 <canvas id="game">
    const bootDom = () => {
      if (this._game || this._disposed) return false;
      const found = findDomCanvas();
      if (!found || typeof found.getContext !== 'function') return false;
      patchDomCanvas(found);
      try { this.setData({ preview: true }); } catch (e) {}
      const canvas = findDomCanvas() || found;
      let rect = null;
      try { rect = canvas.getBoundingClientRect(); } catch (e) {}
      const cssW = (rect && rect.width) || winW;
      const cssH = (rect && rect.height) || winH;
      attach(canvas, cssW, cssH);
      try { this._cleanupPreview = bindPreviewInput(canvas, this._game); } catch (e) {}
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        this._onPreviewResize = () => {
          if (this._resizeTimer) clearTimeout(this._resizeTimer);
          this._resizeTimer = setTimeout(() => {
            if (!this._game) return;
            let r2 = null;
            try { r2 = canvas.getBoundingClientRect(); } catch (e) {}
            if (r2 && r2.width && r2.height) this._game.resize(r2.width, r2.height);
          }, 180);
        };
        window.addEventListener('resize', this._onPreviewResize);
      }
      return true;
    };

    // 1) / 2) 小程序标准路径：selectorQuery 取 canvas 节点
    let q = null;
    try {
      if (typeof this.createSelectorQuery === 'function') q = this.createSelectorQuery();
      else if (typeof wx !== 'undefined' && wx && typeof wx.createSelectorQuery === 'function') q = wx.createSelectorQuery();
    } catch (e) { q = null; }

    if (q && typeof q.select === 'function') {
      let tried = false;
      const onEmpty = () => {
        if (tried) return;
        tried = true;
        if (!this._game) bootDom();
      };
      try {
        q.select('#game').fields({ node: true, size: true }).exec((res) => {
          const r = res && res[0];
          if (this._game || this._disposed) return;
          if (r && r.node) {
            tried = true;
            const info = getWin();
            const cssW = r.width || info.windowWidth || winW;
            const cssH = r.height || info.windowHeight || winH;
            attach(r.node, cssW, cssH);
            return;
          }
          onEmpty();
        });
      } catch (e) { onEmpty(); }
      // 兜底：宿主只给了空壳 selectorQuery（回调永远不来）时不卡在载入页
      setTimeout(() => { if (!this._game) onEmpty(); }, 320);
    } else {
      bootDom();
    }

    if (typeof wx !== 'undefined' && wx && wx.onWindowResize) {
      this._onResize = () => {
        if (this._resizeTimer) clearTimeout(this._resizeTimer);
        this._resizeTimer = setTimeout(() => {
          let w = {};
          try { w = getWin(); } catch (e) {}
          if (this._game && w.windowWidth && w.windowHeight) {
            this._game.resize(w.windowWidth, w.windowHeight);
          }
        }, 180);
      };
      wx.onWindowResize(this._onResize);
    }
  },

  onShow() {
    try { if (wx.setKeepScreenOn) wx.setKeepScreenOn({ keepScreenOn: true }); } catch (e) {}
    if (this._game) this._game.onShow();
  },

  onHide() {
    try { if (wx.setKeepScreenOn) wx.setKeepScreenOn({ keepScreenOn: false }); } catch (_) {}
    if (this._game) this._game.onHide();
  },

  onRetryBoot() {
    if (typeof wx !== 'undefined' && wx.reLaunch) wx.reLaunch({ url: '/pages/game/game' });
    else if (typeof location !== 'undefined' && location.reload) location.reload();
  },

  onUnload() {
    this._disposed = true;
    clearTimeout(this._bootTimer);
    if (this._onMemoryWarning && wx.offMemoryWarning) wx.offMemoryWarning(this._onMemoryWarning);
    if (this._resizeTimer) clearTimeout(this._resizeTimer);
    if (typeof wx !== 'undefined' && wx.offWindowResize && this._onResize) {
      try { wx.offWindowResize(this._onResize); } catch (e) {}
    }
    if (this._onPreviewResize && typeof window !== 'undefined' && window.removeEventListener) {
      try { window.removeEventListener('resize', this._onPreviewResize); } catch (e) {}
    }
    if (this._cleanupPreview) {
      try { this._cleanupPreview(); } catch (e) {}
      this._cleanupPreview = null;
    }
    if (this._game) this._game.destroy();
    this._game = null;
  },

  /* ---------------- 界面按钮 ---------------- */
  onDuel() { this._game.openDuel(); },
  onDuelPick(e) {
    const d = e.currentTarget.dataset;
    this._game.chooseDuel(+d.side, +d.delta);
  },
  onDuelGo() { this._game.startDuel(); },
  onDetails() { this.setData({detailsOpen: !this.data.detailsOpen}); },
  onAssistToggle() { this.setData({assistOpen: !this.data.assistOpen}); },
  onStart() { this.setData({assistOpen:false, detailsOpen:false}); if (this._game) this._game.tapStart(); },
  onHelpMore() { this.setData({advanced: !this.data.advanced}); },
  onHelp() { if (this._game) this._game.tapHelp(); },
  onHelpBack() { if (this._game) this._game.tapHelpBack(); },
  onMute() { if (this._game) this._game.toggleMute(); },
  onTouchLayout() { if (this._game && this._game.paused) this._game.controls.edit(true); },
  onQuality() { this._game.toggleQuality(); },
  onVibration() { this._game.toggleVibration(); },
  onMutePause() { if (this._game) this._game.toggleMute(); },
  onSelectBack() { if (this._game) this._game.tapSelectBack(); },
  onPickChar(e) {
    if (this._game) this._game.pickChar(e.currentTarget.dataset.idx);
  },
  onPickDiff(e) {
    if (this._game) this._game.pickDiff(e.currentTarget.dataset.idx);
  },
  onPickAssist(e) {
    this.setData({assistOpen:false});
    if (this._game) this._game.pickAssist(e.currentTarget.dataset.idx);
  },
  /* 立绘加载失败时回退到主包内的 Q 版角色。 */
  onPortraitError(e) {
    const d = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const chain = d.fb ? String(d.fb).split('|') : [];
    const src = d.src || '';
    const idx = chain.indexOf(src);
    const next = idx >= 0 ? chain[idx + 1] : chain[0];
    if (next && d.key && this.setData) this.setData({ [d.key]: next });
  },
  onGo() { if (this._game) this._game.tapGo(); },
  onTrial() { if (this._game) this._game.startTrial(); },
  onTrialGuard() { if (this._game) this._game.tapTrialGuard(); },
  onResume() { if (this._game) this._game.tapResume(); },
  onRetryPause() { if (this._game) this._game.tapRetryPause(); },
  onQuitSelect() { if (this._game) this._game.tapQuit(); },
  onNext() { if (this._game) this._game.nextStage(); },
  onRetry() { if (this._game) this._game.retryStage(); },
  onQuitDefeat() { if (this._game) this._game.tapQuit(); },
  onAgain() { if (this._game) this._game.tapAgain(); },
  onEndTitle() { if (this._game) this._game.tapEndTitle(); },

  /* ---------------- 画布触摸（战斗操作） ---------------- */
  onCanvasTouchStart(e) { if (this._game) this._game.touchStart(e); },
  onCanvasTouchMove(e) { if (this._game) this._game.touchMove(e); },
  onCanvasTouchEnd(e) { if (this._game) this._game.touchEnd(e); },
  onCanvasTouchCancel(e) { if (this._game) this._game.touchEnd(e,true); }
});
