/* ============================================================
   输入管理（Web 版）：键盘状态、虚拟按键（触屏）、按下沿、输入缓冲
   ============================================================ */
window.RZ = window.RZ || {};

(function (RZ) {
  'use strict';

  const MAP = {
    left: ['KeyA', 'ArrowLeft'],
    right: ['KeyD', 'ArrowRight'],
    aimUp: [], // 摇杆上推只作方向修饰，跳跃由独立按钮触发
    up: ['KeyW', 'ArrowUp'],
    down: ['KeyS', 'ArrowDown'],
    light: ['KeyJ', 'KeyZ'],
    heavy: ['KeyK', 'KeyX'],
    dash: ['KeyL', 'KeyC'],
    guard: ['KeyU', 'ShiftLeft', 'ShiftRight'],
    skill1: ['Digit1', 'KeyQ'],
    skill2: ['Digit2', 'KeyE'],
    skill3: ['Digit3', 'KeyR'],
    ult: ['KeyI', 'Digit0'],
    assist: ['KeyH', 'Semicolon'],
    awaken: ['KeyO', 'KeyB'],
    tag: ['KeyT', 'KeyG'],
    pause: ['Escape', 'KeyP'],
    confirm: ['Enter', 'Space'],
    back: ['Backspace']
  };

  // 对战时把方向键从 1P 的备用键中独立出来。
  const second = {
    left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown',
    light: 'Digit7', heavy: 'Digit8', dash: 'Digit9', guard: 'Digit4',
    skill1: 'Digit5', skill2: 'Digit6', skill3: 'Minus', ult: 'Digit0', awaken: 'Equal'
  };
  for (const [action, code] of Object.entries(second)) {
    MAP['p2_' + action] = [code, code.replace('Digit', 'Numpad').replace('Minus', 'NumpadSubtract').replace('Equal', 'NumpadAdd')];
  }
  let split = false;
  function matches(a, code) {
    if (split && !a.startsWith('p2_') && (code.startsWith('Arrow') || code === 'Digit0')) return false;
    return MAP[a].includes(code);
  }
  const ACTIONS = Object.keys(MAP);
  const down = {};       // 键盘按住
  const virtualOn = {};  // 虚拟按键（触屏）按住
  const pressed = {};
  const released = {};
  const buffer = {};     // action -> frame stamp
  let frame = 0;

  const held = a => !!(down[a] || virtualOn[a]);

  function codeOf(e) { return e.code || e.key; }

  window.addEventListener('keydown', function (e) {
    const code = codeOf(e);
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].indexOf(code) >= 0) e.preventDefault();
    if (e.repeat) return;
    ACTIONS.forEach(a => {
      if (matches(a, code)) {
        const was = held(a);
        down[a] = true;
        if (!was) { pressed[a] = true; buffer[a] = frame; }
      }
    });
  });

  window.addEventListener('keyup', function (e) {
    const code = codeOf(e);
    ACTIONS.forEach(a => {
      if (matches(a, code)) {
        down[a] = false;
        if (!virtualOn[a]) released[a] = true;
      }
    });
  });

  window.addEventListener('blur', function () {
    ACTIONS.forEach(a => { down[a] = false; pressed[a] = false; });
  });

  const Input = {
    frame: () => frame,
    down: held,
    pressed: a => !!pressed[a],
    released: a => !!released[a],
    buffered: (a, windowFrames) => buffer[a] != null && frame - buffer[a] <= (windowFrames || 8),
    consume: a => { buffer[a] = null; pressed[a] = false; },
    // 虚拟按键：on=true 表示按下（产生一次按下沿与缓冲），on=false 表示抬起
    virtual: function (action, on) {
      if (ACTIONS.indexOf(action) < 0) return;
      if (on) {
        const was = held(action);
        virtualOn[action] = true;
        if (!was) { pressed[action] = true; buffer[action] = frame; }
      } else {
        virtualOn[action] = false;
        if (!down[action]) released[action] = true;
      }
    },
    endFrame: function () {
      frame++;
      ACTIONS.forEach(a => { pressed[a] = false; released[a] = false; });
    },
    clear: function () {
      ACTIONS.forEach(a => { down[a] = false; virtualOn[a] = false; pressed[a] = false; released[a] = false; buffer[a] = null; });
    },
    MAP: MAP
  };

  Input.setSplit = enabled => { split = enabled; Input.clear(); };
  Input.second = {
    down: a => Input.down('p2_' + a),
    pressed: a => Input.pressed('p2_' + a),
    buffered: (a, win) => Input.buffered('p2_' + a, win),
    consume: a => Input.consume('p2_' + a)
  };
  RZ.Input = Input;
})(window.RZ);
