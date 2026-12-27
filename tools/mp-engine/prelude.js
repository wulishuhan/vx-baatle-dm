/* ============================================================
   微信小程序运行时前导（prelude）
   由 build.js 拼接到 rz-bundle.js 最前面，与引擎源码处于同一 IIFE 作用域：
   用局部变量模拟引擎依赖的 window / document / Image / performance /
   requestAnimationFrame / localStorage，并给 window.AudioContext 提供
   wx.createWebAudioContext 的适配壳。
   ============================================================ */
var __mpCanvas = null;

var window = {};
window.RZ = { MP: true };

/* ---------------- 主画布注入 / 资源绝对路径 ---------------- */
window.RZ.__mp = {
  init: function (canvas) { __mpCanvas = canvas; }
};

// 命中/受击的短振动反馈（真机有效；无此能力或频率过高时静默跳过）
window.RZ.__mp.vibrate = (function () {
  var lastAt = 0;
  function vibrate(kind) {
    try {
      if (typeof wx === 'undefined' || !wx || typeof wx.vibrateShort !== 'function') return;
      var now = Date.now();
      if (now - lastAt < 75) return;
      lastAt = now;
      var type = kind === 'heavy' ? 'heavy' : kind === 'medium' ? 'medium' : 'light';
      wx.vibrateShort({ type: type, fail: function () {} });
    } catch (e) {}
  }
  vibrate.reset = function () { lastAt = 0; };   // 供测试重置节流计时
  return vibrate;
})();

// 小程序包内图片必须是 / 开头的绝对路径，且不能带 ?v= 查询串
window.RZ.__abs = function (u) {
  if (u == null) return u;
  var s = String(u);
  var qi = s.indexOf('?');
  if (qi >= 0) s = s.slice(0, qi);
  if (/^(\/|wxfile:|http|data:)/.test(s)) return s;
  s = s.replace(/^\.\//, '');
  return '/' + s;
};

/* ---------------- document 兜底（只记录监听，不做实事） ---------------- */
var __mpDocListeners = [];
var document = {
  addEventListener: function (type, fn, opt) {
    __mpDocListeners.push({ type: type, fn: fn, opt: opt });
  },
  removeEventListener: function (type, fn) {
    for (var i = __mpDocListeners.length - 1; i >= 0; i--) {
      if (__mpDocListeners[i].type === type && __mpDocListeners[i].fn === fn) __mpDocListeners.splice(i, 1);
    }
  },
  dispatchEvent: function () { return true; },
  createElement: function (tag) {
    if (String(tag).toLowerCase() === 'canvas') return __mpCanvas;
    return null;
  },
  getElementById: function () { return null; },
  querySelector: function () { return null; },
  querySelectorAll: function () { return []; },
  getElementsByTagName: function () { return []; },
  getElementsByClassName: function () { return []; },
  body: {
    appendChild: function () {},
    removeChild: function () {},
    addEventListener: function () {},
    removeEventListener: function () {}
  },
  documentElement: { clientWidth: 1280, clientHeight: 720, style: {} },
  hidden: false,
  visibilityState: 'visible'
};

/* ---------------- Image：包装主画布的 canvas.createImage() ---------------- */
function Image() {
  var im = null;
  if (__mpCanvas && typeof __mpCanvas.createImage === 'function') {
    try { im = __mpCanvas.createImage(); } catch (e) { im = null; }
  }
  if (!im) im = { width: 0, height: 0, src: '', onload: null, onerror: null };
  try {
    // complete / naturalWidth / naturalHeight 只读，按加载后的 width/height 推导
    Object.defineProperty(im, 'complete', {
      get: function () { return im.width > 0; },
      configurable: true
    });
    Object.defineProperty(im, 'naturalWidth', {
      get: function () { return im.width || 0; },
      configurable: true
    });
    Object.defineProperty(im, 'naturalHeight', {
      get: function () { return im.height || 0; },
      configurable: true
    });
  } catch (e) { /* 部分基础库对象不可重定义，忽略即可（真机 Image 自带完整状态） */ }
  return im;
}

/* ---------------- performance.now ---------------- */
var __mpPerf = null;
try {
  if (typeof wx !== 'undefined' && wx && typeof wx.getPerformance === 'function') __mpPerf = wx.getPerformance();
} catch (e) { __mpPerf = null; }

var performance = {
  now: function () {
    try {
      if (__mpPerf && typeof __mpPerf.now === 'function') return __mpPerf.now();
    } catch (e) {}
    return Date.now();
  }
};

/* ---------------- requestAnimationFrame（setTimeout 兜底） ---------------- */
var __mpRafSeq = 0;
var __mpRafTimers = {};
function requestAnimationFrame(cb) {
  var id = ++__mpRafSeq;
  __mpRafTimers[id] = setTimeout(function () {
    delete __mpRafTimers[id];
    try { if (typeof cb === 'function') cb(performance.now()); } catch (e) {}
  }, 16);
  return id;
}
function cancelAnimationFrame(id) {
  if (__mpRafTimers[id] != null) {
    clearTimeout(__mpRafTimers[id]);
    delete __mpRafTimers[id];
  }
}
window.requestAnimationFrame = requestAnimationFrame;
window.cancelAnimationFrame = cancelAnimationFrame;

/* ---------------- localStorage（wx storage 兜底，不抛错） ---------------- */
var localStorage = {
  getItem: function (key) {
    try {
      if (typeof wx === 'undefined' || !wx || typeof wx.getStorageSync !== 'function') return null;
      var v = wx.getStorageSync(String(key));
      if (v === '' || v === undefined || v === null) return null;
      return typeof v === 'string' ? v : String(v);
    } catch (e) { return null; }
  },
  setItem: function (key, val) {
    try {
      if (typeof wx === 'undefined' || !wx || typeof wx.setStorageSync !== 'function') return;
      wx.setStorageSync(String(key), String(val));
    } catch (e) {}
  },
  removeItem: function (key) {
    try {
      if (typeof wx === 'undefined' || !wx || typeof wx.removeStorageSync !== 'function') return;
      wx.removeStorageSync(String(key));
    } catch (e) {}
  },
  clear: function () {
    try {
      if (typeof wx !== 'undefined' && wx && typeof wx.clearStorageSync === 'function') wx.clearStorageSync();
    } catch (e) {}
  },
  key: function () { return null; }
};

/* ---------------- window.AudioContext：wx.createWebAudioContext 适配 ----------------
   仅当基础库提供 wx.createWebAudioContext 时才定义；否则保持 undefined，
   让 audio.js 的 ensure() 中 `if (!AC) return null` 安全降级（静音运行）。 */
if (typeof wx !== 'undefined' && wx && typeof wx.createWebAudioContext === 'function') {
  (function () {
    function dummyParam(v) {
      return {
        value: v == null ? 0 : v,
        setValueAtTime: function () {},
        linearRampToValueAtTime: function () {},
        exponentialRampToValueAtTime: function () {},
        cancelScheduledValues: function () {},
        setTargetAtTime: function () {}
      };
    }
    function dummyNode() {
      return {
        connect: function () {},
        disconnect: function () {},
        gain: dummyParam(1),
        threshold: dummyParam(-24),
        knee: dummyParam(30),
        ratio: dummyParam(12),
        attack: dummyParam(0.003),
        release: dummyParam(0.25),
        buffer: null
      };
    }
    // 缺失的节点类型用空壳兜底；若上下文有 createGain 则用增益节点做直通，避免整条音频链断掉
    function shimNode(c, kind) {
      var n = null;
      if (c && typeof c.createGain === 'function') {
        try { n = c.createGain(); } catch (e) { n = null; }
      }
      if (!n) n = dummyNode();
      if (kind === 'comp') {
        if (!n.threshold) n.threshold = dummyParam(-24);
        if (!n.knee) n.knee = dummyParam(30);
        if (!n.ratio) n.ratio = dummyParam(12);
        if (!n.attack) n.attack = dummyParam(0.003);
        if (!n.release) n.release = dummyParam(0.25);
        if (n.reduction == null) n.reduction = 0;
      } else if (kind === 'conv') {
        if (n.buffer === undefined) n.buffer = null;
      }
      return n;
    }
    window.AudioContext = function () {
      var c = wx.createWebAudioContext();
      if (!c) throw new Error('createWebAudioContext returned null');
      if (typeof c.createDynamicsCompressor !== 'function') {
        c.createDynamicsCompressor = function () { return shimNode(c, 'comp'); };
      }
      if (typeof c.createConvolver !== 'function') {
        c.createConvolver = function () { return shimNode(c, 'conv'); };
      }
      return c;
    };
  })();
}

/* ---------------- 顶层 RZ 别名：供 anim_meta / chibi_meta 等数据文件直接使用 ---------------- */
var RZ = window.RZ;
