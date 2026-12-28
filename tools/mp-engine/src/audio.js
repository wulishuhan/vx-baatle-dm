/* ============================================================
   界痕·零式 / RIFT ZERO — 程序化音频引擎 V2
   多层打击合成 / 元素技能 / 短混响 / 六轨多声部 lookahead BGM
   ============================================================ */
window.RZ = window.RZ || {};

(function (RZ) {
  'use strict';

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const MASTER_VOL = 0.86;
  const SFX_VOL = 0.92;
  const BGM_VOL = 0.34;
  const LOOKAHEAD = 0.12;   // 提前排程窗口（秒）
  const TICK_MS = 25;       // 调度器轮询间隔

  let ctx = null;
  let master = null, comp = null, sfxBus = null, bgmBus = null, revBus = null;
  let noiseBuf = null;
  let muted = false;
  try { muted = localStorage.getItem('rz_wechat_muted') === '1'; } catch (_) {}
  let bgmTimer = null, bgmName = null, bgmStep = 0, nextStepTime = 0;

  /* ------------------ 引擎初始化（用户手势时 resume） ------------------ */
  function buildNoise(c, dur) {
    const n = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, n, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  function buildImpulse(c, dur, decay) {
    const n = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < n; i++) {
        const k = 1 - i / n;
        d[i] = (Math.random() * 2 - 1) * Math.pow(k, decay);
      }
    }
    return buf;
  }

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) {} }
      return ctx;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    // 小程序端 WebAudio 实现不完整时允许整体降级为静音，而不是抛错中断战斗流程
    try {
      ctx = new AC();
      if (!ctx || !ctx.destination || typeof ctx.createGain !== 'function') { ctx = null; return null; }

      comp = ctx.createDynamicsCompressor();
      if (comp.threshold) comp.threshold.value = -14;
      if (comp.knee) comp.knee.value = 18;
      if (comp.ratio) comp.ratio.value = 6;
      if (comp.attack) comp.attack.value = 0.003;
      if (comp.release) comp.release.value = 0.18;

      master = ctx.createGain();
      master.gain.value = muted ? 0 : MASTER_VOL;
      sfxBus = ctx.createGain(); sfxBus.gain.value = SFX_VOL;
      bgmBus = ctx.createGain(); bgmBus.gain.value = BGM_VOL;

      // 短混响尾音（失败时直接跳过混响，保留干声）
      try {
        const conv = ctx.createConvolver();
        conv.buffer = buildImpulse(ctx, 0.42, 2.8);
        revBus = ctx.createGain(); revBus.gain.value = 0.24;
        revBus.connect(conv); conv.connect(master);
      } catch (e) { revBus = null; }

      sfxBus.connect(master);
      bgmBus.connect(master);
      master.connect(comp);
      comp.connect(ctx.destination);

      try { noiseBuf = buildNoise(ctx, 2.0); } catch (e) { noiseBuf = null; }
      if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) {} }
      return ctx;
    } catch (e) {
      ctx = null; master = null; sfxBus = null; bgmBus = null; revBus = null; comp = null;
      return null;
    }
  }

  if (typeof document !== 'undefined') {
    const unlock = () => ensure();
    document.addEventListener('pointerdown', unlock, { once: true });
    document.addEventListener('keydown', unlock, { once: true });
  }

  /* ------------------ 合成原语 ------------------ */
  function envelope(at, peak, attack, dur, dest, rev) {
    const g = ctx.createGain();
    const a = Math.min(Math.max(0.001, attack), dur * 0.45);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, peak), at + a);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    g.connect(dest || sfxBus);
    if (rev && revBus) {
      const s = ctx.createGain();
      s.gain.value = rev;
      g.connect(s); s.connect(revBus);
    }
    return g;
  }

  function osc(freq, endFreq, dur, type, peak, at, opt) {
    if (!ctx) return null;
    opt = opt || {};
    const o = ctx.createOscillator();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(Math.max(20, freq), at);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), at + dur);
    if (opt.detune) o.detune.value = opt.detune;
    const g = envelope(at, peak, opt.attack != null ? opt.attack : 0.004, dur, opt.dest || sfxBus, opt.rev || 0);
    if (opt.filter) {
      const f = ctx.createBiquadFilter();
      f.type = opt.filter.type || 'lowpass';
      f.frequency.setValueAtTime(opt.filter.freq || 2000, at);
      if (opt.filter.endFreq) f.frequency.exponentialRampToValueAtTime(Math.max(40, opt.filter.endFreq), at + dur);
      if (opt.filter.Q) f.Q.value = opt.filter.Q;
      o.connect(f); f.connect(g);
    } else {
      o.connect(g);
    }
    o.start(at); o.stop(at + dur + 0.02);
    return o;
  }

  function noise(dur, ftype, freq, endFreq, Q, peak, at, opt) {
    if (!ctx || !noiseBuf) return;
    opt = opt || {};
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const flt = ctx.createBiquadFilter();
    flt.type = ftype || 'bandpass';
    flt.frequency.setValueAtTime(Math.max(40, freq || 1200), at);
    if (endFreq) flt.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), at + dur);
    flt.Q.value = Q || 1;
    const g = envelope(at, peak, opt.attack != null ? opt.attack : 0.002, dur, opt.dest || sfxBus, opt.rev || 0);
    src.connect(flt); flt.connect(g);
    const maxOff = Math.max(0.01, noiseBuf.duration - dur - 0.05);
    src.start(at, Math.random() * maxOff, dur + 0.02);
    src.stop(at + dur + 0.02);
  }

  function chord(freqs, dur, type, peak, at, opt) {
    for (let i = 0; i < freqs.length; i++) {
      osc(freqs[i], opt && opt.endFreq ? freqs[i] * opt.endFreq : null, dur, type, peak, at, opt);
    }
  }

  /* ------------------ 分层打击核心 ------------------ */
  function layeredHit(t, p, opt) {
    opt = opt || {};
    const k = clamp(p, 0.5, 3);
    // 低频冲击体
    osc(140 + k * 12, 36, 0.13 + k * 0.055, 'sine', 0.27 * k * 0.62, t);
    // 中频肉感
    osc(255 + k * 18, 88, 0.09 + k * 0.025, 'triangle', 0.18 * k * 0.62, t, { rev: 0.12 });
    // 低谐波压迫
    osc(96, 44, 0.12, 'sawtooth', 0.075 * k * 0.65, t,
      { filter: { type: 'lowpass', freq: 560, endFreq: 180 } });
    // 高频瞬态脆响
    noise( 0.032 + k * 0.009, 'highpass', 3200, 0, 0.8, 0.16 * k * 0.62, t, { rev: 0.14 });
    // 中频撞击质感
    noise( 0.085, 'bandpass', 950 + k * 160, 0, 1.3, 0.22 * k * 0.62, t, { rev: 0.12 });
    // 重击金属泛音
    if (opt.metal || k > 1.4) {
      osc(1520, 980, 0.15, 'triangle', 0.055, t, { rev: 0.36 });
      osc(2290, 1640, 0.11, 'sine', 0.036, t, { rev: 0.32 });
    }
    // 顿帧余震（二次微冲击）
    osc(108, 42, 0.11, 'sine', 0.085 * k * 0.55, t + 0.036);
  }

  /* ------------------ 元素音色 ------------------ */
  function elementFlavor(el, t, k) {
    k = k || 1;
    if (el === 'ice') {
      // 冰晶清脆：高泛音钟琴 + 碎裂高频噪声
      chord([1568, 2093, 2637], 0.22, 'sine', 0.045 * k, t, { rev: 0.35 });
      osc(3136, 2349, 0.14, 'triangle', 0.035 * k, t + 0.02, { rev: 0.3 });
      noise( 0.12, 'highpass', 6200, 0, 0.7, 0.10 * k, t, { rev: 0.25 });
      osc(1800, 3600, 0.16, 'sine', 0.05 * k, t);
    } else if (el === 'fire') {
      // 火焰爆裂：低通涌动 + 爆鸣 + 噼啪
      noise(0.32, 'lowpass', 320, 1600, 0.7, 0.24 * k, t, { rev: 0.22 });
      osc(165, 62, 0.28, 'sawtooth', 0.10 * k, t, { filter: { type: 'lowpass', freq: 900 } });
      for (let i = 0; i < 4; i++) {
        noise( 0.028, 'bandpass', 2600 + Math.random() * 2200, 0, 1.8, 0.07 * k, t + 0.03 + i * 0.045);
      }
    } else if (el === 'thunder') {
      // 雷击撕裂：高频爆裂 + 锯齿电击 + 低频滚雷
      noise( 0.04, 'highpass', 6200, 0, 0.7, 0.28 * k, t);
      noise(0.38, 'bandpass', 2800, 360, 0.7, 0.34 * k, t, { rev: 0.45 });
      osc(760, 85, 0.22, 'sawtooth', 0.12 * k, t, { filter: { type: 'lowpass', freq: 3200, endFreq: 400 } });
      osc(92, 28, 0.5, 'sine', 0.32 * k, t, { rev: 0.3 });
      noise(0.62, 'lowpass', 240, 70, 0.6, 0.22 * k, t + 0.04, { rev: 0.5 });
    } else {
      // 咒术空灵（arcane）：失谐五度 + 高频闪烁 + 长混响
      osc(440, 880, 0.34, 'sine', 0.09 * k, t, { attack: 0.03, rev: 0.55 });
      osc(660, 1320, 0.32, 'triangle', 0.055 * k, t, { attack: 0.03, detune: 7, rev: 0.55 });
      osc(1318, 1976, 0.24, 'sine', 0.032 * k, t + 0.04, { rev: 0.6 });
      noise(0.20, 'highpass', 4800, 8200, 0.8, 0.06 * k, t, { attack: 0.02, rev: 0.45 });
    }
  }

  /* ------------------ 音效配方 ------------------ */
  const SFX = {
    slash: (t, o) => {
      noise(0.14, 'bandpass', 3600, 900, 1.1, 0.24, t, { rev: 0.12 });
      osc(1500, 420, 0.10, 'triangle', 0.065, t);
      noise( 0.05, 'highpass', 5600, 0, 0.9, 0.10, t);
      osc(230, 120, 0.08, 'sine', 0.07, t);
      if (o && o.element) elementFlavor(o.element, t, 0.65);
    },
    slashHeavy: (t, o) => {
      noise(0.23, 'bandpass', 2600, 420, 0.9, 0.34, t, { rev: 0.22 });
      osc(155, 42, 0.22, 'sine', 0.28, t);
      osc(330, 90, 0.17, 'sawtooth', 0.10, t, { filter: { type: 'lowpass', freq: 1300, endFreq: 320 } });
      osc(1180, 700, 0.18, 'triangle', 0.055, t, { rev: 0.35 });
      noise( 0.05, 'highpass', 4200, 0, 0.8, 0.16, t);
      if (o && o.element) elementFlavor(o.element, t, 0.85);
    },
    punch: (t, o) => {
      osc(170, 46, 0.14, 'sine', 0.34, t);
      osc(265, 95, 0.10, 'triangle', 0.19, t, { rev: 0.1 });
      noise( 0.08, 'bandpass', 1100, 0, 1.4, 0.28, t);
      noise( 0.03, 'highpass', 3400, 0, 0.8, 0.13, t);
      if (o && o.element) elementFlavor(o.element, t, 0.55);
    },
    hit: (t, o) => {
      layeredHit(t, 1.05, o);
      if (o && o.element) elementFlavor(o.element, t, 0.75);
    },
    impact: (t, o) => {
      layeredHit(t, 1.75, { metal: true });
      noise(0.34, 'lowpass', 480, 90, 0.7, 0.30, t, { rev: 0.38 });
      osc(128, 34, 0.34, 'sine', 0.22, t, { rev: 0.2 });
      if (o && o.element) elementFlavor(o.element, t, 0.95);
    },
    cast: (t, o) => {
      if (o && o.element) elementFlavor(o.element, t, 1.0);
      else elementFlavor('arcane', t, 0.95);
      osc(180, 120, 0.18, 'sine', 0.065, t);
    },
    bind: (t) => {
      osc(185, 72, 0.30, 'sawtooth', 0.12, t, { filter: { type: 'lowpass', freq: 820, endFreq: 240 }, rev: 0.25 });
      noise(0.22, 'bandpass', 1400, 700, 1.8, 0.16, t);
      for (let i = 0; i < 4; i++) {
        const a = t + i * 0.038;
        osc(640 + i * 95, 480 + i * 60, 0.09, 'square', 0.038, a, { rev: 0.3 });
        noise( 0.03, 'highpass', 3600, 0, 1.2, 0.07, a);
      }
    },
    thunder: (t) => { elementFlavor('thunder', t, 1.15); },
    block: (t) => {
      osc(960, 680, 0.12, 'square', 0.065, t);
      osc(1440, 1100, 0.10, 'triangle', 0.055, t, { rev: 0.22 });
      osc(2400, 2100, 0.08, 'sine', 0.038, t, { rev: 0.25 });
      noise( 0.07, 'bandpass', 3800, 0, 1.2, 0.18, t);
      osc(145, 70, 0.09, 'sine', 0.13, t);
    },
    parry: (t) => {
      chord([1320, 1980, 2640], 0.30, 'sine', 0.055, t, { rev: 0.55 });
      noise( 0.06, 'highpass', 5200, 0, 0.9, 0.22, t, { rev: 0.3 });
      osc(170, 55, 0.14, 'sine', 0.22, t);
    },
    jump: (t) => {
      osc(260, 580, 0.11, 'sine', 0.11, t);
      noise( 0.08, 'highpass', 3000, 0, 0.7, 0.055, t);
      osc(120, 80, 0.08, 'sine', 0.06, t);
    },
    dash: (t) => {
      noise(0.16, 'bandpass', 1400, 5200, 0.9, 0.22, t);
      osc(380, 900, 0.10, 'sine', 0.055, t);
      osc(160, 90, 0.10, 'triangle', 0.09, t);
    },
    appear: (t) => {
      osc(1800, 600, 0.18, 'sine', 0.075, t, { rev: 0.35 });
      noise(0.16, 'bandpass', 3000, 800, 1.1, 0.14, t, { rev: 0.3 });
      osc(180, 70, 0.16, 'sine', 0.16, t);
    },
    charge: (t) => {
      osc(110, 520, 0.45, 'sawtooth', 0.11, t,
        { attack: 0.12, filter: { type: 'lowpass', freq: 300, endFreq: 2600 }, rev: 0.25 });
      osc(220, 1040, 0.45, 'sine', 0.08, t, { attack: 0.12, rev: 0.3 });
      noise(0.45, 'bandpass', 500, 5600, 1.1, 0.14, t, { attack: 0.22 });
    },
    ult: (t, o) => {
      // 蓄力上升 + 爆发低频 + 和弦
      const el = (o && o.element) || null;
      const b = t + 0.34;
      osc(90, 480, 0.34, 'sawtooth', 0.13, t,
        { filter: { type: 'lowpass', freq: 280, endFreq: 3000 }, rev: 0.22 });
      osc(220, 880, 0.34, 'triangle', 0.09, t, { rev: 0.28 });
      noise(0.34, 'bandpass', 500, 5800, 1.0, 0.17, t, { attack: 0.18 });
      for (let i = 0; i < 4; i++) osc(330 + i * 110, 700 + i * 150, 0.06, 'sine', 0.035, t + 0.16 + i * 0.055);
      // 爆发
      layeredHit(b, 2.3, { metal: true });
      osc(125, 30, 0.60, 'sine', 0.42, b, { rev: 0.3 });
      noise(0.50, 'lowpass', 1900, 200, 0.7, 0.30, b, { rev: 0.5 });
      chord([220, 277.18, 329.63, 440], 0.62, 'sawtooth', 0.055, b,
        { attack: 0.02, filter: { type: 'lowpass', freq: 2600, endFreq: 700 }, rev: 0.6 });
      if (el) elementFlavor(el, b + 0.02, 1.1);
    },
    ko: (t) => {
      layeredHit(t, 2.4, { metal: true });
      osc(145, 26, 0.72, 'sine', 0.44, t, { rev: 0.32 });
      osc(320, 58, 0.55, 'sawtooth', 0.10, t, { filter: { type: 'lowpass', freq: 1400, endFreq: 180 }, rev: 0.4 });
      noise(0.64, 'lowpass', 1500, 120, 0.7, 0.28, t, { rev: 0.5 });
    },
    finish: (t) => {
      layeredHit(t, 2.6, { metal: true });
      chord([330, 247, 165], 0.55, 'sawtooth', 0.06, t + 0.04,
        { filter: { type: 'lowpass', freq: 2200, endFreq: 420 }, rev: 0.55 });
      noise(0.55, 'highpass', 6000, 1200, 0.6, 0.16, t, { rev: 0.5 });
    },
    combo: (t, o) => {
      const n = clamp((o && o.count) || 1, 1, 16);
      const f = 620 * Math.pow(1.055, n - 1);
      osc(f, f * 1.25, 0.11, 'sine', 0.09, t, { rev: 0.22 });
      osc(f * 2, f * 2.4, 0.08, 'triangle', 0.03, t, { rev: 0.25 });
    },
    ui: (t) => {
      osc(720, 960, 0.06, 'sine', 0.09, t);
      noise( 0.02, 'highpass', 5200, 0, 0.9, 0.035, t);
    },
    select: (t) => {
      osc(520, 1040, 0.10, 'triangle', 0.12, t, { rev: 0.22 });
      osc(1040, 1300, 0.14, 'sine', 0.065, t + 0.03, { rev: 0.3 });
      osc(2080, 2080, 0.08, 'sine', 0.03, t + 0.06, { rev: 0.3 });
    },
    heal: (t) => {
      [440, 554.37, 659.25, 880].forEach((f, i) => {
        osc(f, f * 1.02, 0.24, 'sine', 0.085, t + i * 0.07, { rev: 0.42 });
      });
      chord([220, 329.63, 440], 0.55, 'triangle', 0.03, t + 0.05, { attack: 0.08, rev: 0.45 });
    },
    win: (t) => {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        osc(f, f, 0.32, 'triangle', 0.10, t + i * 0.11, { rev: 0.38 });
        osc(f * 2, f * 2, 0.24, 'sine', 0.03, t + i * 0.11, { rev: 0.4 });
      });
      chord([523.25, 659.25, 783.99, 1046.5, 1318.5], 1.1, 'triangle', 0.055, t + 0.46,
        { attack: 0.05, rev: 0.6 });
      osc(110, 55, 0.45, 'sine', 0.14, t + 0.46);
    },
    lose: (t) => {
      [392, 349.23, 311.13, 261.63].forEach((f, i) => {
        osc(f, f * 0.985, 0.38, 'sawtooth', 0.055, t + i * 0.14,
          { filter: { type: 'lowpass', freq: 1100 }, rev: 0.45 });
      });
      osc(110, 62, 0.95, 'sine', 0.16, t + 0.1, { rev: 0.45 });
    },
    ice: (t) => elementFlavor('ice', t, 1.15),
    fire: (t) => elementFlavor('fire', t, 1.15),
    arcane: (t) => elementFlavor('arcane', t, 1.15)
  };

  /* ============================================================
     BGM：六首多轨编曲（鼓组 + 贝斯 + 和弦铺底 + 主旋律琶音）
     ============================================================ */
  const TRACKS = {
    menu: {
      bpm: 96, wave: 'triangle', bassWave: 'triangle', padWave: 'triangle',
      swing: 0, leadRev: 0.38, bell: false, anvil: false,
      bass: [110, 87.31, 130.81, 98],
      chords: [[220, 261.63, 329.63], [174.61, 220, 261.63], [261.63, 329.63, 392], [196, 246.94, 293.66]],
      bassPat: [1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0],
      lead: [440, 0, 523.25, 0, 659.25, 0, 523.25, 0, 392, 0, 493.88, 0, 587.33, 0, 523.25, 0],
      kick: [1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0],
      snare: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      hat: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0]
    },
    street: {
      bpm: 132, wave: 'sawtooth', bassWave: 'sawtooth', padWave: 'triangle',
      swing: 0.04, leadRev: 0.22, bell: false, anvil: false,
      bass: [82.41, 130.81, 98, 146.83],
      chords: [[164.81, 196, 246.94], [130.81, 164.81, 196], [196, 246.94, 293.66], [146.83, 185, 220]],
      bassPat: [1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 1, 0],
      lead: [329.63, 0, 392, 440, 0, 493.88, 440, 392, 329.63, 0, 392, 523.25, 493.88, 0, 440, 392],
      kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
      snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
      hat: [1, 0, 1, 0, 1, 0, 1, 1, 1, 0, 1, 0, 1, 1, 1, 0]
    },
    bell: {
      bpm: 112, wave: 'sine', bassWave: 'triangle', padWave: 'sine',
      swing: 0, leadRev: 0.62, bell: true, anvil: false,
      bass: [73.42, 58.27, 98, 55],
      chords: [[146.83, 174.61, 220], [116.54, 146.83, 174.61], [196, 233.08, 293.66], [110, 138.59, 164.81]],
      bassPat: [1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0],
      lead: [587.33, 0, 0, 0, 698.46, 0, 0, 0, 659.25, 0, 0, 0, 523.25, 0, 440, 0],
      kick: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
      snare: [0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0],
      hat: [0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0]
    },
    forge: {
      bpm: 148, wave: 'square', bassWave: 'sawtooth', padWave: 'sawtooth',
      swing: 0, leadRev: 0.18, bell: false, anvil: true,
      bass: [65.41, 51.91, 58.27, 61.74],
      chords: [[130.81, 155.56, 196], [103.83, 130.81, 155.56], [116.54, 146.83, 174.61], [123.47, 155.56, 185]],
      bassPat: [1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1],
      lead: [311.13, 311.13, 0, 349.23, 392, 0, 349.23, 311.13, 293.66, 0, 311.13, 0, 466.16, 415.3, 392, 0],
      kick: [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0],
      snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1],
      hat: [1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 1, 0]
    },
    moon: {
      bpm: 120, wave: 'sine', bassWave: 'triangle', padWave: 'sine',
      swing: 0.08, leadRev: 0.58, bell: true, anvil: false,
      bass: [92.5, 73.42, 110, 69.3],
      chords: [[185, 220, 277.18], [146.83, 185, 220], [220, 277.18, 329.63], [138.59, 174.61, 220]],
      bassPat: [1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0],
      lead: [739.99, 0, 880, 0, 1108.73, 0, 880, 0, 987.77, 0, 880, 0, 739.99, 0, 659.25, 0],
      kick: [1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0],
      snare: [0, 0, 0, 0, 0.55, 0, 0, 0, 0, 0, 0, 0, 0.55, 0, 0, 0],
      hat: [0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1]
    },
    apex: {
      bpm: 158, wave: 'sawtooth', bassWave: 'sawtooth', padWave: 'sawtooth',
      swing: 0, leadRev: 0.24, bell: false, anvil: true,
      bass: [61.74, 49, 55, 46.25],
      chords: [[123.47, 146.83, 185], [98, 123.47, 146.83], [110, 138.59, 164.81], [92.5, 116.54, 138.59]],
      bassPat: [1, 0, 1, 0, 1, 0, 1, 1, 1, 0, 1, 0, 1, 1, 1, 0],
      lead: [493.88, 587.33, 659.25, 587.33, 739.99, 659.25, 587.33, 493.88, 440, 493.88, 587.33, 659.25, 739.99, 880, 739.99, 659.25],
      kick: [1, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0, 1, 0, 1, 0],
      snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1],
      hat: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]
    }
  };

  /* ------------------ BGM 乐器（走 bgmBus） ------------------ */
  function bgmKick(at, vel) {
    osc(135, 42, 0.17, 'sine', 0.44 * vel, at, { dest: bgmBus });
    noise( 0.015, 'highpass', 2200, 0, 0.7, 0.07 * vel, at, { dest: bgmBus });
  }
  function bgmSnare(at, vel, tr) {
    noise( 0.13, 'bandpass', 1900, 0, 0.8, 0.20 * vel, at, { dest: bgmBus, rev: 0.14 });
    osc(195, 120, 0.09, 'triangle', 0.10 * vel, at, { dest: bgmBus });
    if (tr.anvil) {
      osc(1180, 760, 0.14, 'square', 0.045 * vel, at, { dest: bgmBus, rev: 0.25 });
      osc(1790, 1400, 0.10, 'sine', 0.03 * vel, at, { dest: bgmBus, rev: 0.25 });
    }
  }
  function bgmHat(at, vel) {
    noise( vel > 0.9 ? 0.075 : 0.04, 'highpass', 7600, 0, 0.7, 0.062 * vel, at, { dest: bgmBus });
  }
  function bgmBass(freq, at, dur, tr) {
    osc(freq, freq * 0.985, dur, tr.bassWave, 0.22, at, {
      dest: bgmBus,
      filter: { type: 'lowpass', freq: 1150, endFreq: 260, Q: 2.2 }
    });
    osc(freq * 0.5, freq * 0.5, dur * 0.9, 'sine', 0.09, at, { dest: bgmBus });
  }
  function bgmPad(freqs, at, dur, tr) {
    const peak = tr.bell ? 0.036 : 0.032;
    for (let i = 0; i < freqs.length; i++) {
      osc(freqs[i], freqs[i], dur, tr.padWave, peak, at, {
        attack: dur * 0.18,
        dest: bgmBus,
        filter: { type: 'lowpass', freq: tr.anvil ? 1100 : 1700 },
        rev: 0.28,
        detune: i === 1 ? 5 : (i === 2 ? -5 : 0)
      });
    }
  }
  function bgmLead(freq, at, dur, tr, stepDur) {
    osc(freq, freq, dur, tr.wave, tr.bell ? 0.085 : 0.068, at, {
      attack: 0.006,
      dest: bgmBus,
      filter: { type: 'lowpass', freq: tr.anvil ? 2400 : 3600, endFreq: 1200 },
      rev: tr.leadRev
    });
    if (tr.bell) {
      // 钟琴非谐泛音
      osc(freq * 2.76, freq * 2.76, dur * 0.65, 'sine', 0.024, at, { dest: bgmBus, rev: tr.leadRev });
    }
    // 轻量回声增加空间感
    osc(freq, freq, dur * 0.7, 'sine', 0.018, at + stepDur * 1.5, { dest: bgmBus, rev: 0.4 });
  }

  function scheduleStep(tr, step, at) {
    const stepDur = 60 / tr.bpm / 4;
    const s = step % 16;
    const bar = Math.floor(step / 16) % 4;
    const off = tr.swing && (s % 2) ? stepDur * tr.swing : 0;
    const t = at + off;

    if (tr.kick[s]) bgmKick(at, tr.kick[s]);
    if (tr.snare[s]) bgmSnare(at, tr.snare[s], tr);
    if (tr.hat[s]) bgmHat(t, tr.hat[s]);

    if (s === 0) bgmPad(tr.chords[bar], at, stepDur * 15.5, tr);

    if (tr.bassPat[s]) {
      const root = tr.bass[bar];
      // 反拍偶尔八度跳进，增加律动
      const f = (s === 6 || s === 14) && (tr.bpm >= 130) ? root * 2 : root;
      bgmBass(f, at, stepDur * (tr.bassPat[s] > 1 ? 2.4 : 1.7), tr);
    }

    const lf = tr.lead[s];
    if (lf) bgmLead(lf, t, stepDur * 1.85, tr, stepDur);
  }

  function bgmTick() {
    if (!ctx || ctx.state === 'suspended' || muted || !bgmName) return;
    const tr = TRACKS[bgmName];
    if (!tr) return;
    try {
      // 防止从后台标签恢复时一次性补发大量音符
      if (nextStepTime < ctx.currentTime - 0.1) nextStepTime = ctx.currentTime + 0.04;
      while (nextStepTime < ctx.currentTime + LOOKAHEAD) {
        scheduleStep(tr, bgmStep, nextStepTime);
        nextStepTime += 60 / tr.bpm / 4;
        bgmStep++;
      }
    } catch (e) {
      // 某些基础库的 WebAudio 参数调度能力不完整：停掉 BGM 调度而不是持续报错
      if (bgmTimer) { clearInterval(bgmTimer); bgmTimer = null; }
      bgmName = null;
    }
  }

  /* ============================================================
     对外接口
     ============================================================ */
  const Audio = {
    init: ensure,
    background() {
      if (bgmTimer) clearInterval(bgmTimer);
      bgmTimer = null;
      if (ctx && ctx.suspend) {
        try {
          const task = ctx.suspend();
          if (task && task.catch) task.catch(() => {});
        } catch (_) {}
      }
    },
    foreground() {
      if (ctx && bgmName && !bgmTimer) this.setBgm(bgmName);
    },

    play: function (name, opt) {
      if (muted) return;
      if (!ensure()) return;
      // 自动播放策略下尚未解锁时不堆积待播音效
      if (ctx.state === 'suspended') return;
      const fn = SFX[name];
      if (!fn) return;
      try { fn(ctx.currentTime + 0.004, opt || {}); } catch (e) {}
    },

    setBgm: function (name) {
      if (!TRACKS[name]) return;
      if (bgmName === name && bgmTimer) return;
      stopBgmInternal();
      bgmName = name;
      bgmStep = 0;
      if (!ensure()) return;
      // 曲目切换短淡入，避免突兀
      bgmBus.gain.cancelScheduledValues(ctx.currentTime);
      bgmBus.gain.setValueAtTime(0.0001, ctx.currentTime);
      bgmBus.gain.linearRampToValueAtTime(BGM_VOL, ctx.currentTime + 0.18);
      nextStepTime = ctx.currentTime + 0.05;
      bgmTimer = setInterval(bgmTick, TICK_MS);
      bgmTick();
    },

    stopBgm: function () { stopBgmInternal(); },

    toggleMute: function () {
      muted = !muted;
      try { localStorage.setItem('rz_wechat_muted', muted ? '1' : '0'); } catch (_) {}
      if (ctx && master) {
        master.gain.cancelScheduledValues(ctx.currentTime);
        master.gain.setValueAtTime(master.gain.value, ctx.currentTime);
        master.gain.linearRampToValueAtTime(muted ? 0 : MASTER_VOL, ctx.currentTime + 0.03);
      }
      if (!muted) nextStepTime = ctx ? ctx.currentTime + 0.04 : 0;
      return muted;
    },

    isMuted: function () { return muted; }
  };

  function stopBgmInternal() {
    if (bgmTimer) { clearInterval(bgmTimer); bgmTimer = null; }
    bgmName = null;
    bgmStep = 0;
    if (ctx && bgmBus) {
      bgmBus.gain.cancelScheduledValues(ctx.currentTime);
      bgmBus.gain.setValueAtTime(bgmBus.gain.value, ctx.currentTime);
      bgmBus.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 0.05);
      bgmBus.gain.setValueAtTime(BGM_VOL, ctx.currentTime + 0.08);
    }
  }

  RZ.Audio = Audio;
})(window.RZ);
