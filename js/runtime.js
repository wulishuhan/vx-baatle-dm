// 共用帧调度、画质与触觉反馈。画质只影响渲染，战斗始终使用固定步长。
(function (RZ) {
  'use strict';
  const key = 'rz_feedback_v1';
  let mobile = !!RZ.MP, weak = false;
  try {
    if (RZ.MP) {
      const device = wx.getDeviceInfo();
      weak = device.benchmarkLevel > 0 && device.benchmarkLevel <= 10;
    } else {
      mobile = matchMedia('(pointer: coarse)').matches || /Android/.test(navigator.userAgent);
      weak = mobile && (navigator.deviceMemory <= 3 || navigator.hardwareConcurrency <= 4);
    }
  } catch (_) {}
  let mode = 0, vibration = true;
  try {
    const v = JSON.parse(localStorage.getItem(key));
    if (v) { mode = v.low ? 1 : 0; vibration = v.vibration !== false; }
  } catch (_) {}
  function save() {
    try { localStorage.setItem(key, JSON.stringify({low:mode, vibration})); } catch (_) {}
  }
  const initial = weak ? 2 : mobile ? 1 : 0;
  let tier = mode ? 2 : initial;
  let elapsed = 0, frames = 0, slow = 0, fast = 0, lastPulse = -Infinity;
  const P = RZ.Perf = {
    get tier() { return tier; },
    get scale() { return tier === 2 ? .75 : tier === 1 ? .875 : 1; },
    get cacheLimit() { return (tier === 2 ? 64 : mobile || tier === 1 ? 96 : 192) * 1048576; },
    get low() { return !!mode; },
    get vibration() { return vibration; },
    get supportsVibration() {
      return RZ.MP ? typeof wx !== 'undefined' && !!wx.vibrateShort :
        !!window.RiftMotor || typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function' && (mobile || RZ.TOUCH);
    },
    memoryWarning() {
      tier = 2;
      fast = slow = elapsed = frames = 0;
      if (RZ.Anim && RZ.Anim.trim) RZ.Anim.trim(24 * 1048576);
    },
    toggleLow() {
      mode = 1 - mode;
      tier = mode ? 2 : initial;
      frames = elapsed = slow = fast = 0;
      save();
    },
    toggleVibration() {
      vibration = !vibration;
      save();
      if (vibration) P.pulse('medium');
    },
    pulse(kind) {
      if (!vibration || !P.supportsVibration) return;
      const now = Date.now();
      if (now - lastPulse < 75) return;
      lastPulse = now;
      try {
        if (RZ.MP) RZ.__mp.vibrate(kind);
        else {
          const ms = kind === 'heavy' ? 35 : kind === 'medium' ? 18 : 9;
          if (window.RiftMotor) window.RiftMotor.pulse(ms);
          else navigator.vibrate(ms);
        }
      } catch (_) {}
    },
    sample(dt) {
      if (mode || dt <= 0 || dt > 150) return;
      elapsed += dt;
      frames++;
      if (elapsed < 750) return;
      const mean = elapsed / frames;
      elapsed = frames = 0;
      slow = mean > 21 ? slow + 1 : 0;
      fast = mean < 17.6 ? fast + 1 : 0;
      if (slow >= 2 && tier < 2) { tier++; slow = fast = 0; }
      if (fast >= 10 && tier > (weak ? 1 : 0)) { tier--; slow = fast = 0; }
    },
    // 新按键在下一次刷新可提前半个逻辑帧采样，负余额由后续帧偿还。
    advance(game, dt, active) {
      const step = 1000 / RZ.FPS;
      if (active) P.sample(dt);
      game.acc += Math.min(120, Math.max(0, dt || 0));
      let n = 0;
      const early = active && RZ.Input.pending && game.acc >= step / 2;
      while (n < 4 && (game.acc + .0001 >= step || (!n && early))) {
        game.acc -= step;
        game.step();
        n++;
      }
      if (game.acc > step * 4) game.acc = 0;
      return n;
    }
  };
})(window.RZ);
