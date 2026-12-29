/* ============================================================
   输入管理（微信小程序版）：虚拟按键状态、按下沿、输入缓冲
   不监听键盘；由页面 / 画布虚拟按键调用 RZ.Input.virtual(action, on)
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
    ranged: ['KeyU'],
    guard: ['ShiftLeft', 'ShiftRight'],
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

  const ACTIONS = Object.keys(MAP);
  const down = {};
  const pressed = {};
  const released = {};
  const buffer = {};   // action -> frame stamp
  const virtualOn = {}; // 由虚拟按键按下的动作（clear 时一并清空）
  let frame = 0;

  const touchDirections = {};
  // 同一逻辑帧内松开/反转方向，不能改变已经按出的横向派生招式。
  const attackSides = {};
  const skills = ['ranged', 'skill1', 'skill2', 'skill3'];
  function registerPress(key) {
    // 在事件到达时决定先后顺序，保留按住状态和另一位玩家的输入。
    const prefix = key.startsWith('p2_') ? 'p2_' : '';
    if (key.slice(prefix.length) === 'light' || key.slice(prefix.length) === 'heavy') {
      attackSides[key] = Number(!!down[prefix + 'right']) - Number(!!down[prefix + 'left']);
    }
    if (skills.includes(key.slice(prefix.length))) {
      for (const skill of skills) Input.consume(prefix + skill);
    }
    Input.pending = true;
    pressed[key] = true;
    buffer[key] = frame;
  }
  const Input = {
    touchDirection: a => touchDirections[a],
    attackSide: a => attackSides[a],
    pending: false,
    frame: () => frame,
    down: a => !!down[a],
    pressed: a => !!pressed[a],
    released: a => !!released[a],
    buffered: (a, windowFrames) => buffer[a] != null && frame - buffer[a] <= (windowFrames || 8),
    consume: a => { buffer[a] = null; pressed[a] = false; },
    // 虚拟按键：on=true 表示按下（产生一次按下沿与缓冲），on=false 表示抬起
    virtual: function (action, on, direction) {
      if (ACTIONS.indexOf(action) < 0) return;
      if (on) {
        if (!this.down(action)) touchDirections[action] = direction;
        virtualOn[action] = true;
        if (!down[action]) registerPress(action);
        down[action] = true;
      } else {
        if (down[action]) released[action] = true;
        virtualOn[action] = false;
        down[action] = false;
      }
    },
    endFrame: function () {
      Input.pending = false;
      frame++;
      for (const key in touchDirections) delete touchDirections[key];
      for (const key in attackSides) delete attackSides[key];
      ACTIONS.forEach(a => { pressed[a] = false; released[a] = false; });
    },
    clear: function () {
      for (const key in touchDirections) delete touchDirections[key];
      for (const key in attackSides) delete attackSides[key];
      Input.pending = false;
      ACTIONS.forEach(a => {
        down[a] = false;
        pressed[a] = false;
        released[a] = false;
        buffer[a] = null;
        virtualOn[a] = false;
      });
    },
    MAP: MAP
  };

  RZ.Input = Input;
})(window.RZ);
