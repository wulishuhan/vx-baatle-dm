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
    ranged: ['KeyF'],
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
    ranged: 'Digit5', skill1: 'Numpad1', skill2: 'Digit6', skill3: 'Minus', ult: 'Digit0', awaken: 'Equal'
  };
  for (const [action, code] of Object.entries(second)) {
    MAP['p2_' + action] = [code, code.replace('Digit', 'Numpad').replace('Minus', 'NumpadSubtract').replace('Equal', 'NumpadAdd')];
  }
  // 方向技在按键按下的瞬间确定，先松开方向也不会改招。
  const original = Object.assign({}, MAP);
  const arcade = {
    aimUp: ['KeyW','ArrowUp'], up: ['KeyK'], heavy: ['KeyH','KeyX'],
    guard: ['ShiftLeft','ShiftRight'], assist: ['KeyO','Semicolon'], awaken: ['KeyB']
  };
  const chords = new Map();
  let inBattle = false, classic = true;
  try { classic = localStorage.getItem('rz.layout') !== 'direct'; } catch (_) {}
  let split = false;
  function matches(a, code) {
    if (split && !a.startsWith('p2_') && (code.startsWith('Arrow') || code === 'Digit0')) return false;
    if (chords.has(code)) return chords.get(code) === a;
    return MAP[a].includes(code);
  }
  const ACTIONS = Object.keys(MAP);
  const keys = new Set();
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
    if (inBattle && !keys.has(code)) {
      const p2 = split && (code === 'Digit5' || code === 'Numpad5');
      if (p2 || (classic && code === 'KeyU')) {
        const up = p2 ? held('p2_up') : held('aimUp');
        const low = held(p2 ? 'p2_down' : 'down');
        chords.set(code, (p2 ? 'p2_' : '') + (low ? 'skill3' : up ? 'skill2' :
          p2 && (held('p2_left') || held('p2_right')) ? 'skill1' : 'ranged'));
      }
    }
    keys.add(code);
    ACTIONS.forEach(a => {
      if (matches(a, code)) {
        const was = held(a);
        down[a] = true;
        if (!was && inBattle) {
          const prefix = a.startsWith('p2_') ? 'p2_' : '';
          const action = a.slice(prefix.length);
          if (action === 'dash') {
            touchDirections[a] = held(prefix+'left') === held(prefix+'right') ? '' : held(prefix+'left') ? 'left' : 'right';
          } else if (action === 'light' || action === 'heavy' || action === 'up') {
            const high = prefix || !classic ? prefix+'up' : 'aimUp';
            touchDirections[a] = held(prefix+'down') ? 'down' : action !== 'up' && held(high) ? 'aimUp' : '';
          }
        }
        if (!was) registerPress(a);
      }
    });
  });

  window.addEventListener('keyup', function (e) {
    const code = codeOf(e);
    keys.delete(code);
    ACTIONS.forEach(a => {
      if (down[a] && matches(a, code) && ![...keys].some(k => matches(a, k))) {
        down[a] = false;
        if (!virtualOn[a]) released[a] = true;
      }
    });
    chords.delete(code);
  });

  window.addEventListener('blur', function () {
    Input.clear();
  });

  const touchDirections = {};
  // 同一逻辑帧内松开/反转方向，不能改变已经按出的横向派生招式。
  const attackSides = {};
  const skills = ['ranged', 'skill1', 'skill2', 'skill3'];
  function registerPress(key) {
    // 在事件到达时决定先后顺序，保留按住状态和另一位玩家的输入。
    const prefix = key.startsWith('p2_') ? 'p2_' : '';
    if (key.slice(prefix.length) === 'light' || key.slice(prefix.length) === 'heavy') {
      attackSides[key] = Number(held(prefix + 'right')) - Number(held(prefix + 'left'));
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
    down: held,
    pressed: a => !!pressed[a],
    released: a => !!released[a],
    buffered: (a, windowFrames) => buffer[a] != null && frame - buffer[a] <= (windowFrames || 8),
    consume: a => { buffer[a] = null; pressed[a] = false; },
    // 虚拟按键：on=true 表示按下（产生一次按下沿与缓冲），on=false 表示抬起
    virtual: function (action, on, direction) {
      if (ACTIONS.indexOf(action) < 0) return;
      if (on) {
        if (!this.down(action)) touchDirections[action] = direction;
        const was = held(action);
        virtualOn[action] = true;
        if (!was) registerPress(action);
      } else {
        virtualOn[action] = false;
        if (!down[action]) released[action] = true;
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
      keys.clear();
      chords.clear();
      ACTIONS.forEach(a => { down[a] = false; virtualOn[a] = false; pressed[a] = false; released[a] = false; buffer[a] = null; });
    },
    get lowGuard() { return classic && keys.has('KeyS'); },
    get classic() { return classic; },
    setLayout(value) {
      classic = !!value;
      try { localStorage.setItem('rz.layout', classic ? 'classic' : 'direct'); } catch (_) {}
      this.setBattle(inBattle);
    },
    setBattle(active) {
      inBattle = active;
      this.clear();
      Object.assign(MAP, original, active && classic ? arcade : {});
    },
    skillKeys: () => classic ? ['Q','W+U','S+U'] : ['Q','E','R'],
    MAP: MAP
  };

  Input.setSplit = enabled => { split = enabled; Input.clear(); };
  Input.second = {
    touchDirection: a => touchDirections['p2_' + a],
    attackSide: a => attackSides['p2_' + a],
    down: a => Input.down('p2_' + a),
    pressed: a => Input.pressed('p2_' + a),
    buffered: (a, win) => Input.buffered('p2_' + a, win),
    consume: a => Input.consume('p2_' + a)
  };
  RZ.Input = Input;
})(window.RZ);
