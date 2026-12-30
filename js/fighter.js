/* ============================================================
   界痕·零式 / RIFT ZERO — 战斗单位
   状态机 / 8帧输入缓冲 / 连段取消 / 空中战 / 受身 / 技能脚本 / AI
   ============================================================ */
window.RZ = window.RZ || {};

(function (RZ) {
  'use strict';

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const INPUTS = ['aimUp', 'left', 'right', 'up', 'down', 'light', 'heavy', 'dash', 'guard',
    'ranged', 'skill1', 'skill2', 'skill3', 'ult', 'assist', 'awaken', 'tag'];
  let UID = 1;

  function sfx(name) {
    if (RZ.Audio && RZ.Audio.play) RZ.Audio.play(name);
  }
  function fxCall(name, args) {
    const fn = RZ.FX && RZ.FX[name];
    if (typeof fn === 'function') fn.apply(RZ.FX, args);
  }
  function fxGet(name, fallback) {
    const fn = RZ.FX && RZ.FX[name];
    return typeof fn === 'function' ? fn() : fallback;
  }
  function vibe(kind) {
    if (RZ.Perf) RZ.Perf.pulse(kind);
  }

  function overlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  function bodyBox(f) {
    const s = (f.char.scale || 1);
    const crouch = f.state === 'crouch';
    const h = (crouch ? 68 : 104) * s;
    const w = 46 * s;
    return { x: f.x - w / 2, y: f.y - h, w, h };
  }

  function attackBox(f, box, anchorX) {
    const s = (f.char.scale || 1);
    const ox = anchorX != null ? anchorX : f.x;
    return {
      x: ox + f.facing * box.cx * s - box.w * s / 2,
      y: f.y + box.cy * s - box.h * s / 2,
      w: box.w * s, h: box.h * s
    };
  }

  class Fighter {
    constructor(char, isPlayer, x, facing, battle, opts) {
      opts = opts || {};
      this.uid = UID++;
      this.char = char;
      this.runPhase = 0;
      if (!RZ.MP && RZ.Anim && RZ.Anim.preload) RZ.Anim.preload(char.id);
      this.isPlayer = isPlayer; // 阵营标记，2P 属于对方阵营
      this.input = opts.input || (isPlayer ? RZ.Input : null);
      this.battle = battle;
      this.x = x;
      this.y = RZ.GROUND_Y;
      this.vx = 0; this.vy = 0;
      this.facing = facing;
      this.scale = char.scale || 1;
      this.maxHp = Math.round(char.stats.hp * (opts.hpMul || 1));
      this.hp = this.maxHp;
      this.qi = 0;
      this.state = 'idle';
      this.stateFrame = 0;
      this.currentAction = null;
      this.hitDone = {};
      this.chainStep = 0;
      this.airChain = 0;
      this.comboStep = 0;
      this.comboTimer = 0;
      this.comboCount = 0;
      this.invuln = 0;
      this.armor = 0;
      this.hitFlash = 0;
      this.guardFlash = 0;
      this.bindTimer = 0;
      this.dashTimer = 0;
      this.dashCd = 0;
      this.atkCd = 0;
      this.guardTimer = 0;
      this.stunTimer = 0;
      this.forwardAtkCd = 0;
      this.cds = {};
      this.buf = {};
      this.touchDirs = {};
      this.attackSides = {};
      this.rage = false;
      this.anchorX = null;
      this.ultStep = 0;
      this.ultGrab = null;
      this.dead = false;
      this.onGround = true;
      this.airDashLeft = char.stats.airDash || 0;
      this.moveDir = 0;
      this.hitConfirmed = false;
      this.lastHitFrame = -999;
      // 援护角色（队友入场支援）：与普通敌人共用单位结构，但归属我方、不吃敌人 AI
      this.isAssist = !!opts.assist;
      this.assistPhase = this.isAssist ? 'enter' : '';
      this.assistLife = 0;
      this.assistLeaveAt = 0;
      this.hitWallCd = 0;
      this._animJumpTotal = 0;
      // 浮空追击 / 落地弹地 / 空中受身（对标《死神vs火影》的空中攻防）
      this.airHitCount = 0;     // 本次浮空被追击次数（落地清零）
      this.juggleGrav = 1;      // 浮空递减：每多追一次重力更大，连段自然落地
      this.bouncedOnce = false; // 本次浮空是否已触发过落地弹地
      this.spikeFlag = false;   // 被砸落（下劈）标记：落地必定弹地
      this.airTechUsed = false; // 本次离地是否已用过空中受身
      // 爆气觉醒 / 防御槽（对标《死神vs火影》的爆气与破防）
      this.awakenT = 0;         // 觉醒剩余帧（>0 即觉醒状态）
      this.awakenMax = 0;
      this.guardGauge = this.maxGuard();    // 防御槽：格挡消耗，归零破防（零的被动可提高上限）
      this.aiLaunch = 0;        // AI 上挑意图（命中后跳取消）
      this.aiChase = 0;         // AI 空中追击剩余帧
      this._counterQueued = 0;  // AI 成功格挡后的防反意图倒计时
      this._counterCd = 0;      // 防反冷却
      this.trialLauncher = false; // 连段试炼：上挑命中标记（供「上挑→跳取消→空中追击」判定）
      this.ultHitLock = 0;      // 被奥义命中后的短暂锁定帧：期间敌人不能空中受身挣脱（保证多段奥义打满）
      this.lastDamage = 0;      // 最近一次受击实际扣血（供战斗统计，换人后 hp 已变仍能算准）
      // AI 意图状态
      this.aiTimer = 4;
      this.aiMove = 0;
      this.aiIntent = 'approach';
      this.aiCombo = 0;
      this.aiHold = 0;
      this.aiReact = 0;
      // 完美防御：连续按住计时 / 松开后的再防御冷却
      this.guardHeld = 0;
      this.guardRest = 0;
      this.pushWindow = 0;
      this.techRolled = false;
      this.airStunFrames = 0;
      this._wasGuard = false;
      // 受击挤压（沿受击方向压扁几帧，增强打击反馈）
      this.hitSquash = 0;
      this.hitSquashMax = 0;
      // 受击僵直表现：击飞空中翻转（spinT/spinAngle）、落地压缩缓冲（landSquash）、最近一次硬直时长
      this.spinT = 0;
      this.spinAngle = 0;
      this.landSquash = 0;
      this.diveLandT = 0; // 纯动画计时，不增加硬直
      this.lastHitStun = 0;
      this.bossPhase = 1;
      // 移动端输入辅助状态：按住轻击自动连打 / 双击方向瞬步
      this._holdLightAt = null;
      this._lightAutoStamp = -1;
      this._lastTapDir = '';
      this._lastTapAt = -99;
    }

    get alive() { return this.hp > 0 && !this.dead; }
    // 自动锁敌只决定招式方向。位移中的身体和残影朝向实际速度。
    get visualFacing() {
      if ((this.state === 'run' || this.state === 'jump' ||
          (this.dashTimer > 0 && this.state === 'idle')) && Math.abs(this.vx) > .35)
        return Math.sign(this.vx);
      return this.facing;
    }

    get canTurn() {
      return ['idle', 'run', 'crouch', 'jump', 'guard'].indexOf(this.state) >= 0;
    }
    get canAct() {
      return ['idle', 'run', 'jump', 'crouch', 'guard'].indexOf(this.state) >= 0 &&
        this.bindTimer <= 0 && this.guardTimer <= 0;
    }

    /* ---------- 角色能力：专属被动 / 防御槽上限 / 技能实际耗气 ---------- */
    maxGuard() {
      const p = this.char && this.char.passive;
      return (RZ.GUARD_MAX || 100) + ((p && p.guardMax) || 0);
    }
    skillCost(sk) {
      if (!sk) return 0;
      const p = this.char && this.char.passive;
      return (p && p.costMul) ? Math.round(sk.cost * p.costMul) : sk.cost;
    }

    /* ---------- 换人：把同一名玩家单位切换为另一名刻印者（3 人小队轮换） ----------
       保留气槽与站位，体力按各自体力池恢复；所有招式 / 冷却 / 状态 / 霸体全部重置。 */
    setCharacter(char, hp) {
      if (!char) return false;
      const QI = this.qi;
      this.char = char;
      this.runPhase = 0;
      if (!RZ.MP && RZ.Anim && RZ.Anim.preload) RZ.Anim.preload(char.id);
      this.scale = char.scale || 1;
      this.maxHp = Math.round(char.stats.hp);
      this.hp = clamp(Math.round(hp == null ? this.maxHp : hp), 1, this.maxHp);
      this.dead = false;
      this.state = 'idle';
      this.stateFrame = 0;
      this.currentAction = null;
      this.hitDone = {};
      this.chainStep = 0;
      this.airChain = 0;
      this.comboStep = 0;
      this.comboTimer = 0;
      this.airDashLeft = char.stats.airDash || 0;
      this.cds = {};
      this.armor = 0;
      this.bindTimer = 0;
      this.dashTimer = 0;
      this.dashCd = 0;
      this.stunTimer = 0;
      this.atkCd = 0;
      this.guardTimer = 0;
      this.guardHeld = 0;
      this.guardRest = 0;
      this.pushWindow = 0;
      this.techRolled = false;
      this.airStunFrames = 0;
      this._wasGuard = false;
      this.guardGauge = this.maxGuard();
      this.awakenT = 0;
      this.awakenMax = 0;
      this.airHitCount = 0;
      this.juggleGrav = 1;
      this.bouncedOnce = false;
      this.spikeFlag = false;
      this.airTechUsed = false;
      this.spinT = 0;
      this.spinAngle = 0;
      this.landSquash = 0;
      this.diveLandT = 0; // 纯动画计时，不增加硬直
      this.lastHitStun = 0;
      this.hitWallCd = 0;
      this.forwardAtkCd = 0;
      this.ultStep = 0;
      this.ultGrab = null;
      this.rage = false;
      this.aiLaunch = 0;
      this.aiChase = 0;
      this.aiCombo = 0;
      this.trialLauncher = false;
      this.ultHitLock = 0;
      this.vx = 0;
      this.vy = 0;
      this.y = RZ.GROUND_Y;
      this.onGround = true;
      this.qi = QI;
      return true;
    }

    /* ---------- 逻辑帧输入缓冲（hitstop 期间不衰减） ---------- */
    clearPendingInput() {
      this.buf = {};
      this.touchDirs = {};
      this.attackSides = {};
      this._holdLightAt = this._lightAutoStamp = null;
      this._lastTapDir = this._lastTapAt = null;
    }

    captureInput() {
      if (!this.input) return;
      const stamp = this.battle ? this.battle.time : 0;
      for (let i = 0; i < INPUTS.length; i++) {
        const a = INPUTS[i];
        if (this.input.pressed(a)) {
          // 顿帧中先后按两种技能，只保留最后的明确指令。
          if (a === 'ranged' || a === 'skill1' || a === 'skill2' || a === 'skill3') {
            for (const other of ['ranged', 'skill1','skill2','skill3']) {
              if (other !== a && !this.input.pressed(other)) this.consume(other);
            }
          }
          this.buf[a] = stamp;
          if (a === 'light') this._lightAutoStamp = null;
          if (a === 'light' || a === 'heavy' || a === 'up' || a === 'dash') {
            this.touchDirs[a] = this.input.touchDirection && this.input.touchDirection(a);
            if (a === 'light' || a === 'heavy') this.attackSides[a] = this.input.attackSide && this.input.attackSide(a);
          }
        }
      }
      // 按住「轻击」自动连打：每 9 帧视为一次新的按下（松开即停；自动连打不触发前冲攻击）
      if (this.input.down('light') && !this.input.down('guard')) {
        if (this._holdLightAt == null) {
          this._holdLightAt = stamp;
        } else if (stamp - this._holdLightAt >= 9) {
          this.buf.light = stamp;
          this.touchDirs.light = undefined; // 自动连打按当前摇杆方向派生
          this.attackSides.light = undefined;
          this._lightAutoStamp = stamp;
          this._holdLightAt = stamp;
        }
      } else {
        this._holdLightAt = null;
        if (this.buf.light != null && this.buf.light === this._lightAutoStamp) this.buf.light = null;
      }
      // 双击同一方向 → 瞬步（只写缓冲，由 controlPlayer 消费；键盘端也可用）
      if (this.input.pressed('left') || this.input.pressed('right')) {
        const nm = this.input.pressed('left') ? 'left' : 'right';
        if (this._lastTapDir === nm && stamp - this._lastTapAt <= 16) {
          this.buf.dashTap = stamp;
          this.touchDirs.dashTap = nm;
        }
        this._lastTapDir = nm;
        this._lastTapAt = stamp;
      }
    }
    buffered(a, win) {
      win = win || 8;
      if (this.buf[a] != null && this.battle && this.battle.time - this.buf[a] <= win) return true;
      return !!(this.input && this.input.buffered && this.input.buffered(a, win));
    }
    attackDirection(win) {
      const key = this.buffered('heavy',win) ? 'heavy' : 'light';
      if (this.buffered(key,win) && this.touchDirs[key] !== undefined) return this.touchDirs[key];
      const held = this.input.down;
      if (held('down')) return 'down';
      if (held('aimUp') || held('up')) return 'aimUp';
      if (this.buffered('aimUp',6) || this.buffered('up',6)) return 'aimUp';
      return this.buffered('down',6) ? 'down' : '';
    }
    consume(a) {
      this.touchDirs[a] = undefined;
      this.attackSides[a] = undefined;
      this.buf[a] = null;
      if (this.input && this.input.consume) this.input.consume(a);
    }

    /* ---------- 动作启动 ---------- */
    startAction(action, type, name) {
      if (!action) return false;
      if (type === 'skill') {
        const cost = this.skillCost(action);
        if (this.qi < cost) return false;
        if ((this.cds[action.id] || 0) > 0) return false;
        this.qi -= cost;
        this.cds[action.id] = action.cd;
      } else if (type === 'ult') {
        if (this.qi < 100) return false;
        this.qi = 0;
      }
      // 觉醒形态（卍解）：技能获得强化——判定盒扩大、投射物更大更快、弹数/落雷 +1、锁链更长
      if (type === 'skill' && this.awakenT > 0 && this.char.awaken) {
        const bst = this.char.awaken.boost || { box: 1.16, extra: 1, speed: 1.10 };
        action = Object.assign({}, action, { awakened: true });
        if (action.box) {
          action.box = Object.assign({}, action.box, {
            cx: action.box.cx + 6, cy: action.box.cy,
            w: action.box.w * bst.box, h: action.box.h * bst.box
          });
        }
        if (action.proj) {
          action.proj = Object.assign({}, action.proj);
          if (action.proj.w) action.proj.w *= bst.speed;
          if (action.proj.h) action.proj.h *= bst.speed;
          if (action.proj.speed) action.proj.speed *= 1.10;
          if (action.proj.count) action.proj.count += bst.extra;
          else if (action.proj.pierce != null) action.proj.pierce += bst.extra;
        }
        if (action.strikes) action.strikes += bst.extra;
        if (action.range) action.range = Math.round(action.range * 1.15);
        if (action.dashSpeed) action.dashSpeed *= 1.08;
      }
      if (this.input && this.battle && this.battle.nearestEnemy) {
        const target = this.battle.nearestEnemy(this);
        if (target && Math.abs(target.x - this.x) > .5) this.facing = Math.sign(target.x - this.x);
      }
      const linked = !!(this.currentAction && this.currentAction.connected);
      // 切招时收住瞬步惯性，避免攻击全程沿用冲刺速度。
      if (this.dashTimer || action.rushDistance || (this.currentAction &&
          (this.currentAction.rushDistance || this.currentAction.kind === 'backstep_bomb')))
        this.vx = clamp(this.vx, -3, 3);
      if (linked && this.currentAction.rushTarget && name === 'light1') {
        const target = this.currentAction.rushTarget;
        const gap = (target.x - this.x) * this.facing;
        this.vx = this.facing * clamp((gap - 104) / (action.startup + 1) + target.vx * this.facing, 0, 8);
      }
      this.diveLandT = 0;
      this.state = type;
      this.stateFrame = 0;
      this.currentAction = Object.assign({}, action, {
        type, name: name || action.name, skillId: action.id, linked
      });
      if (this.battle && this.battle.trial && this === this.battle.player)
        this.battle.recordTrialMove(this.currentAction);
      if (type === 'skill' && !this.onGround && this.char.passive && this.char.passive.airRefund)
        this.currentAction.refund = { amount: this.char.passive.airRefund };
      this.hitDone = {};
      this.hitConfirmed = false;
      this.anchorX = this.x;
      this.ultStep = 0;
      this.ultGrab = null;
      this.dashTimer = 0;
      this.aiLaunch = 0;
      // 霸体只属于当前招式：新招式按自身配置重置，动作结束时清零（旧版 Math.max 叠加后永不过期，等于永久霸体）
      // 炎牙觉醒「焦骨·暴」：所有招式自带 10 帧霸体；炎牙被动「熔核不屈」：技能与强化招式（super）额外 +4 帧霸体
      const ps = this.char.passive;
      const pasArmor = (ps && ps.armor && (type === 'skill' || action.super)) ? ps.armor : 0;
      this.armor = (action.armor || 0) + pasArmor +
        ((this.awakenT > 0 && this.char.awaken && this.char.awaken.armor) ? this.char.awaken.armor : 0);

      const col = action.color || this.char.color;
      if (type === 'ult') {
        this.invuln = Math.max(this.invuln, action.startup + action.active + action.recovery + 8);
        const b = this.battle;
        b.ultDark = Math.max(b.ultDark, 0.82);
        b.ultFreeze = Math.max(b.ultFreeze, 12);
        b.ultZoomTarget = 1.18;
        b.ultBanner = { charId: this.char.id, name: action.name, sub: this.char.name + '  /  ' + this.char.en,
          color: col, life: 112, max: 112 };
        fxCall('zoom', [0.16]);
        fxCall('flash', [0.45, col]);
        fxCall('speedLines', [1.3]);
        fxCall('ring', [this.x, this.y - 60, col, 44, 1, 26]);
        fxCall('ring', [this.x, this.y - 4, col, 62, 0.26, 14]);
        fxCall('burst', [this.x, this.y - 60, col, 32, { speed: 7 }]);
        fxCall('groundCrack', [this.x, RZ.GROUND_Y, col]);
        fxCall('dust', [this.x, RZ.GROUND_Y, 12]);
        // 技名只在上方电影黑边横幅中显示，不再于世界坐标飘字（奥义位移后会在原地留下孤立的“圈 + 技名”）
        sfx('ult');
      } else if (type === 'skill') {
        fxCall('ring', [this.x, this.y - 58, col, 28, 0.75, 12]);
        fxCall('burst', [this.x, this.y - 58, col, 9, { speed: 3.4 }]);
        sfx(action.sfx || 'cast');
      } else {
        sfx(action.sfx || 'slash');
      }
      return true;
    }

    startLight() {
      const lights = this.char.normals.light;
      if (!this.onGround) {
        // 空中连击：轻 → 轻 → 重
        const idx = Math.min(this.airChain, 2);
        const A = idx >= 2 ? this.char.normals.airHeavy : (this.char.normals.airLight || lights[0]);
        this.airChain = Math.min(this.airChain + 1, 3);
        this.chainStep = idx + 1;
        return this.startAction(A, 'attack', 'airLight' + (idx + 1));
      }
      const idx = clamp(this.chainStep, 0, lights.length - 1);
      this.chainStep = idx + 1;
      this.comboStep = this.chainStep;
      this.comboTimer = 52;
      return this.startAction(lights[idx], 'attack', 'light' + (idx + 1));
    }

    startHeavy() {
      const A = this.onGround ? this.char.normals.heavy : (this.char.normals.airHeavy || this.char.normals.heavy);
      this.chainStep = 3;
      this.comboStep = 3;
      this.airChain = 3;
      this.comboTimer = 52;
      return this.startAction(A, 'attack', this.onGround ? 'heavy' : 'airHeavy');
    }

    startDashAttack(step) {
      this.chainStep = step != null ? step : 1;
      this.comboStep = this.chainStep;
      this.airChain = 3;
      this.comboTimer = 52;
      this.forwardAtkCd = 18;
      return this.startAction(this.char.normals.dashAttack, 'attack', 'dashAttack');
    }

    /* ---------- 方向派生命中（↑ 上挑 / ↓ 下段扫 / 空中 ↓ 下劈） ---------- */
    startLauncher() {
      const A = this.char.normals.launcher;
      if (!A) return false;
      this.chainStep = 3;
      this.comboStep = 3;
      this.airChain = 3;
      this.comboTimer = 52;
      this.forwardAtkCd = 12;
      return this.startAction(A, 'attack', 'launcher');
    }

    startSweep() {
      const A = this.char.normals.sweep;
      if (!A) return false;
      this.chainStep = 3;
      this.comboStep = 3;
      this.airChain = 3;
      this.comboTimer = 52;
      this.forwardAtkCd = 12;
      return this.startAction(A, 'attack', 'sweep');
    }

    startDive() {
      const A = this.char.normals.dive;
      if (!A) return false;
      this.chainStep = 3;
      this.comboStep = 3;
      this.airChain = 3;
      this.comboTimer = 52;
      return this.startAction(A, 'attack', 'dive');
    }

    // 追击只继承本次上挑的动量，不向其他目标瞬移。
    chaseJump() {
      const t = this.currentAction.chaseTarget;
      if (!this.doJump(true)) return false;
      if (t && t.alive && !t.onGround && Math.abs(t.x - this.x) < 240) {
        this.vy = clamp(t.vy - 1.4, -20, -12);
        this.jumpSpeed = -this.vy;
        this.vx = clamp(t.vx + (t.x - this.x - this.facing * 80) * .08, -7, 7);
        fxCall('afterimage', [this, this.char.color, 10]);
      }
      return true;
    }

    dropThrough() {
      if (!this.onGround || this.y >= RZ.GROUND_Y) return false;
      this.onGround=false;
      this.y+=2; this.vy=3;
      this.state='jump'; this.stateFrame=0;
      this.guardHeld=0;
      return true;
    }

    doJump(chasing=false) {
      if (!this.onGround) return false;
      const s = this.char.stats;
      // 地面普通跳可登台。按角色跳力保留高低差，追击跳仍继承被挑起者的速度。
      this.preciseLanding = !chasing;
      const floorJump = this.battle.platforms && this.battle.platforms.length;
      this.vy = floorJump ? -(21.1 + (s.jump - 14.4) * .54) : -s.jump;
      this.jumpSpeed = -this.vy;
      this.onGround = false;
      this.state = 'jump';
      this.stateFrame = 0;
      this.airDashLeft = (s.airDash || 0) +
        ((this.awakenT > 0 && this.char.awaken && this.char.awaken.airDash) ? this.char.awaken.airDash : 0);
      this.airChain = 0;
      this.dashTimer = 0;
      this.currentAction = null;   // 上挑后跳跃取消：清掉未收完的招式
      this.anchorX = null;
      this.armor = 0;
      this.chainStep = 0;
      this.comboStep = 0;
      sfx('jump');
      fxCall('burst', [this.x, this.y - 2, this.char.accent, 7, { speed: 2.4, lift: 1 }]);
      fxCall('dust', [this.x, this.y, 4]);
      return true;
    }

    // 中立、命中取消和收招取消共用同一判定。不可用的招式不扣气、不打断动作。
    trySkill(win) {
      for (let i = -1; i < 3; i++) {
        const key = i < 0 ? 'ranged' : 'skill' + (i + 1);
        if (!this.buffered(key, win)) continue;
        const sk = i < 0 ? this.char.ranged : this.char.skills[i];
        if (!sk || this.qi < this.skillCost(sk) || this.cds[sk.id] > 0) continue;
        if (!this.startSkill(i)) continue;
        this.consume(key);
        this.consume('light'); this.consume('heavy');
        this.consume('aimUp'); this.consume('down'); this.consume('up');
        return true;
      }
      return false;
    }

    startSkill(i) {
      const s = i < 0 ? this.char.ranged : this.char.skills[i];
      if (!s) return false;
      this.airChain = 3;
      this.chainStep = 0;
      this.comboStep = 0;
      return this.startAction(s, 'skill', s.name);
    }

    startUlt() {
      if (!this.char.ult) return false;
      this.airChain = 3;
      this.chainStep = 0;
      this.comboStep = 0;
      return this.startAction(this.char.ult, 'ult', this.char.ult.name);
    }

    dashDirection(key) {
      const saved = this.touchDirs[key];
      if (saved !== undefined) return saved === 'left' ? -1 : saved === 'right' ? 1 : this.facing;
      return (Number(this.input.down('right')) - Number(this.input.down('left'))) || this.facing;
    }

    doDash(dir) {
      const d = dir || this.facing;
      if (!this.onGround && this.airDashLeft <= 0) return false;
      if (this.onGround && this.dashCd > 0) return false;
      this.armor = 0;
      // 取消必须真正退出旧动作，否则仍会执行旧判定且瞬步计时不递减。
      this.currentAction = null;
      this.anchorX = null;
      this.state = this.onGround ? 'run' : 'jump';
      this.stateFrame = 0;
      this.chainStep = 0;
      this.vx = d * (this.onGround ? 21 : 17);
      if (!this.onGround) this.vy = Math.min(this.vy, -1.6);
      this.dashTimer = this.onGround ? 11 : 9;
      this.dashCd = this.onGround ? 26 : 12;
      if (!this.onGround) this.airDashLeft--;
      this.invuln = Math.max(this.invuln, this.onGround ? 6 : 5);
      sfx('dash');
      fxCall('afterimage', [this, this.char.color, 12]);
      if (this.onGround) fxCall('dust', [this.x, this.y, 4]);
      return true;
    }

    canPush() {
      return this.state === 'guard' && this.onGround && this.pushWindow > 0 && this.qi >= 25;
    }

    pushGuard(battle) {
      this.consume('dash');
      this.qi -= 25;
      this.pushWindow = this.guardTimer = 0;
      this.guardRest = 14;
      this.invuln = Math.max(this.invuln, 9);
      this.vx = -this.facing * 5;
      battle.forEachEnemy(this, t => {
        const dx = t.x - this.x;
        if (Math.abs(dx) > 225 || Math.abs(t.y - this.y) > 135 || t.invuln > 0 || t.state === 'ult') return;
        t.vx = (Math.sign(dx) || this.facing) * 12;
      });
      battle.hitstop = Math.max(battle.hitstop, 5);
      fxCall('ring', [this.x, this.y - 65, '#72eaff', 116, 1, 15]);
      fxCall('text', [this.x, this.y - 155, '推防', '#92faff', 23, 28]);
      sfx('parry');
      vibe('light');
    }

    techDir() {
      return this.input ? Number(this.input.down('right')) - Number(this.input.down('left')) : 0;
    }

    canAirTech() {
      return !this.onGround && !this.airTechUsed && !this.spikeFlag && this.bindTimer <= 0 &&
        this.ultHitLock <= 0 && (this.state === 'hit' || this.state === 'stun') &&
        (this.stateFrame >= 10 || this.airStunFrames >= 18);
    }

    doUkemi() {
      this.state = 'idle';
      this.stateFrame = 0;
      this.stunTimer = 0;
      this.spinT = 0; this.spinAngle = 0; this.landSquash = 0;
      this.invuln = Math.max(this.invuln, 28);
      this.vx = (this.techDir() || this.facing) * 5.2;
      this.vy = -4.2;
      this.onGround = false;
      this.dashTimer = 8;
      this.armor = 0;
      fxCall('ring', [this.x, this.y - 40, this.char.accent, 42, 0.8, 18]);
      fxCall('burst', [this.x, this.y - 36, this.char.accent, 14, { speed: 4 }]);
      fxCall('afterimage', [this, this.char.color, 14]);
      fxCall('text', [this.x, this.y - 112, '受身', '#a9f5ff', 20, 30]);
      sfx('dash');
    }

    /* 空中受身：被击飞滞空时按跳跃挣脱（脱离浮空连、短暂无敌），每次离地一次 */
    doAirTech() {
      this.state = 'idle';
      this.stateFrame = 0;
      this.stunTimer = 0;
      this.spinT = 0; this.spinAngle = 0;
      this.hitFlash = 0;
      this.invuln = Math.max(this.invuln, 22);
      this.vx = this.techDir() * 7 || this.vx * 0.45;
      this.vy = Math.min(this.vy, -3.4);
      this.onGround = false;
      this.armor = 0;
      this.bindTimer = 0;
      this.chainStep = 0;
      this.comboStep = 0;
      this.airHitCount = 0;
      this.juggleGrav = 1;
      this.spikeFlag = false;
      this.airTechUsed = true;
      this.buf.dashTap = null;
      this.consume('light');
      this.consume('heavy');
      const combo = this.battle && this.battle.combo;
      if (combo && combo.target === this) {
        combo.owner.comboCount = 0;
        combo.owner.trialLauncher = false;
        this.battle.combo = null;
      }
      fxCall('ring', [this.x, this.y - 52, this.char.accent, 46, 0.8, 18]);
      fxCall('ring', [this.x, this.y - 52, '#ffffff', 26, 1.25, 14]);
      fxCall('burst', [this.x, this.y - 48, this.char.accent, 12, { speed: 4 }]);
      fxCall('text', [this.x, this.y - 120, '空中受身', '#a9f5ff', 19, 30]);
      sfx('dash');
    }

    /* 投技：近身抓取，无视防御与霸体，命中后把目标砸倒 */
    startThrow() {
      const A = this.char.normals.throw;
      if (!A) return false;
      this.chainStep = 3;
      this.comboStep = 3;
      this.airChain = 3;
      this.comboTimer = 52;
      const ok = this.startAction(A, 'attack', 'throw');
      if (ok) {
        const col = this.char.color;
        fxCall('afterimage', [this, col, 8]);
        fxCall('ring', [this.x + this.facing * 46, this.y - 56, col, 30, 0.72, 10]);
      }
      return ok;
    }

    /* 爆气 · 觉醒：消耗 50 气，10 秒强化 + 角色专属增益 */
    doAwaken() {
      const aw = this.char.awaken;
      const cost = RZ.AWAKEN_COST || 50;
      if (!aw || this.awakenT > 0 || this.qi < cost) return false;
      this.qi -= cost;
      this.awakenT = RZ.AWAKEN_TIME || 600;
      this.awakenMax = this.awakenT;
      this.invuln = Math.max(this.invuln, 14);
      if (aw.airDash) {
        const s = this.char.stats;
        this.airDashLeft = Math.max(this.airDashLeft, (s.airDash || 0) + aw.airDash);
      }
      const col = aw.aura || this.char.color;
      const b = this.battle;
      fxCall('ring', [this.x, this.y - 4, col, 130, 0.2, 22]);
      fxCall('ring', [this.x, this.y - 60, col, 54, 1.0, 26]);
      fxCall('ring', [this.x, this.y - 60, '#ffffff', 30, 1.4, 16]);
      fxCall('burst', [this.x, this.y - 58, col, 26, { speed: 6.4, lift: 2 }]);
      fxCall('groundCrack', [this.x, RZ.GROUND_Y, col]);
      fxCall('directionalShake', [this.facing, -0.2, 9]);
      fxCall('flash', [0.28, col]);
      fxCall('speedLines', [1.1]);
      fxCall('zoom', [0.07]);
      fxCall('text', [this.x, this.y - 140, '爆气 · ' + aw.name, col, 24, 46]);
      sfx('charge');
      if (b) {
        b.hitstop = Math.max(b.hitstop || 0, 6);
        b.slowMo = Math.max(b.slowMo || 0, 8);
        if (this.isPlayer) b.showToast('觉醒「' + aw.name + '」：' + aw.desc, 150);
      }
      if (this.isPlayer) vibe('medium');
      if (this.isPlayer && b && b.trial) b.markTrial('awaken');
      return true;
    }

    /* ---------- 取消系统 ---------- */
    tryCancel(closing = false) {
      const A = this.currentAction;
      if (!A || A.type === 'ult') return false;
      const f = this.stateFrame;
      const total = A.startup + A.active + A.recovery;
      // 碰撞去重也会记录无敌和格挡，只有实际命中才能跳取消。
      const hasHit = !!A.connected;
      const hitCancel = A.type !== 'ult' && hasHit && f >= Math.max(2, A.cancelFrom || A.startup + 1) && f < total - 1;
      const whiffCancel = !hasHit && A.type === 'attack' &&
        (A.name || '').indexOf('light') >= 0 && f >= A.startup + A.active + 2;

      if (this.input) {
        const win = A.rushDistance && hasHit ? 12 : 8;
        const held = this.input ? this.input.down : null;
        const lateCancel = A.type !== 'ult' && f >= Math.max(A.startup + A.active + 1, total - 7) && f < total;
        if ((hitCancel || lateCancel) && A.type !== 'ult') {
          if (this.qi >= 100 && this.buffered('ult', win)) {
            this.consume('ult'); return this.startUlt();
          }
          if (this.trySkill(win)) return true;
        }
        if (closing && !this.buffered('dash',6)) return false;
        if (hitCancel) {
          // 方向派生：命中确认后接 ↑+攻击 上挑 / ↓+攻击 下段扫
          const direction = this.attackDirection(win);
          const upWant = direction === 'aimUp', downWant = direction === 'down';
          // 方向派生不必等下一次 9 帧自动连打，短收招也能稳定接上。
          const follow = this.buffered('light', win) || this.buffered('heavy', win) ||
            (held('light') && A.type === 'attack' && !A.super);
          if (!A.jumpCancel && this.onGround && upWant && follow) {
            this.consume('aimUp'); this.consume('up'); this.consume('light'); this.consume('heavy');
            return this.startLauncher();
          }
          if (!this.onGround && downWant && !A.dive && follow) {
            this.consume('down'); this.consume('light'); this.consume('heavy');
            return this.startDive();
          }
          if (this.onGround && downWant && follow) {
            this.consume('down'); this.consume('light'); this.consume('heavy');
            return this.startSweep();
          }
          // 上挑命中后：按住 / 再按跳跃可直接取消收招，接空中连段
          if (A.jumpCancel && this.onGround && ((held && held('aimUp')) || this.buffered('up', win) || (held && held('up')))) {
            this.consume('up');
            if (this.chaseJump()) return true;
          }
          if (this.buffered('heavy', win)) {
            this.consume('heavy'); return this.startHeavy();
          }
          if (this.buffered('dash', win) && this.doDash(this.dashDirection('dash'))) {
            this.consume('dash'); return true;
          }
        }
        if (hitCancel || whiffCancel) {
          if (this.buffered('light', win)) {
            const canAir = !this.onGround && this.airChain < 3;
            const canGround = this.onGround && this.chainStep < this.char.normals.light.length;
            if (canAir || canGround) {
              this.consume('light');
              return this.startLight();
            }
          }
        }
        // 收招尾段取消：有效帧结束后的最后 7 帧内若已预输入下一招，可提前衔接（不必等收招完全结束）。
        // 这是键盘与移动端连招顺滑度的核心：上一招还在收招，下一招已经按出时不会「吃输入」。
        if (lateCancel) {
          const atkBuf = this.buffered('light', win) || this.buffered('heavy', win);
          if (atkBuf && this.onGround) {
            const direction = this.attackDirection(win);
            if (direction === 'aimUp') {
              this.consume('aimUp'); this.consume('up'); this.consume('light'); this.consume('heavy');
              return this.startLauncher();
            }
            if (direction === 'down') {
              this.consume('down'); this.consume('light'); this.consume('heavy');
              return this.startSweep();
            }
          }
          if (this.buffered('heavy', win)) {
            this.consume('heavy');
            return this.startHeavy();
          }
          if (this.buffered('light', win)) {
            this.consume('light');
            if (this.onGround) {
              // 从技能 / 重击 / 三段打完后回到轻击起手，避免连段卡在末段
              if (A.type !== 'attack' || this.chainStep >= this.char.normals.light.length) this.chainStep = 0;
              return this.startLight();
            }
            if (this.airChain >= 3) this.airChain = 0;
            return this.startLight();
          }
          if (this.buffered('dash', win) && this.dashCd <= 0 && this.onGround) {
            const dir = this.dashDirection('dash');
            this.consume('dash'); return this.doDash(dir);
          }
          if (this.buffered('up', win) && this.onGround) {
            this.consume('up'); return this.doJump();
          }
        }
        return false;
      }

      // AI 命中确认连段（有上限，避免无限连）
      if (this.hitConfirmed && A.type === 'attack' && hasHit &&
          f >= Math.max(2, A.cancelFrom || A.startup + 1) && this.aiCombo < 3) {
        const rate = this.aiDifficultyFactor();
        // 上挑命中 → 跳跃取消接空中追击（对标《死神vs火影》的挑空连段）
        if (A.jumpCancel && this.onGround && this.aiLaunch > 0) {
          this.aiLaunch = 0;
          if (Math.random() < 0.55 + 0.4 * rate) {
            this.aiChase = 46;
            this.chaseJump();
            return true;
          }
        }
        if (this.aiCombo < 2 && Math.random() < 0.52 * rate) {
          this.aiCombo++;
          return this.startLight();
        }
        if (Math.random() < 0.30 * rate) {
          this.aiCombo = 3;
          return this.startHeavy();
        }
      }
      return false;
    }

    /* ---------- 每帧更新 ---------- */
    update(battle) {
      const s = this.char.stats;
      this.stateFrame++;
      // 连续受击不会无限刷新受身等待时间，停顿帧不计入。
      this.airStunFrames = !this.onGround && (this.state === 'hit' || this.state === 'stun')
        ? (this.airStunFrames || 0) + 1 : 0;
      // 防御按住帧数（用于完美防御窗口）；刚松开防御后的短时间内再防御不触发完美防御，避免连点取巧
      if (this.state === 'guard') {
        this.guardHeld = Math.min(999, this.guardHeld + 1);
      } else {
        if (this._wasGuard) this.guardRest = 14;
        this.guardHeld = 0;
      }
      this._wasGuard = this.state === 'guard';
      if (this.guardRest > 0) this.guardRest--;
      if (this.comboTimer > 0) this.comboTimer--;
      if (this.comboTimer <= 0 && this.state !== 'attack' && this.state !== 'skill' && this.state !== 'ult') {
        this.comboStep = 0; this.comboCount = 0;
      }
      if (this.invuln > 0) this.invuln--;
      if (this.hitFlash > 0) this.hitFlash--;
      if (this.hitSquash > 0) this.hitSquash--;
      if (this.landSquash > 0) this.landSquash--;
      if (this.diveLandT > 0) this.diveLandT = this.state === 'idle' ? this.diveLandT-1 : 0;
      if (this.spinT > 0) {
        this.spinT--;
        if (!this.onGround) this.spinAngle = (this.spinAngle || 0) + 0.46;
        if (this.spinT === 0) this.spinAngle = 0;
      }
      if (this.guardFlash > 0) this.guardFlash--;
      if (this.bindTimer > 0) this.bindTimer--;
      if (this.dashCd > 0) this.dashCd--;
      if (this.atkCd > 0) this.atkCd--;
      if (this.guardTimer > 0) this.guardTimer--;
      if (this.pushWindow > 0) this.pushWindow--;
      if (this.stunTimer > 0) this.stunTimer--;
      if (this.hitWallCd > 0) this.hitWallCd--;
      if (this.forwardAtkCd > 0) this.forwardAtkCd--;
      if (this._counterCd > 0) this._counterCd--;
      if (this.ultHitLock > 0) this.ultHitLock--;
      // 爆气持续时间与结束演出
      if (this.awakenT > 0) {
        this.awakenT--;
        if (this.awakenT === 0) {
          const awx = this.char.awaken || {};
          fxCall('ring', [this.x, this.y - 60, awx.aura || this.char.color, 60, 0.4, 18]);
          fxCall('burst', [this.x, this.y - 60, awx.aura || this.char.color, 12, { speed: 3 }]);
          if (this.isPlayer && battle) battle.showToast(this.char.short + ' · 觉醒结束', 90);
        }
      }
      // 防御槽：不处于格挡 / 硬直时缓慢回复（上限按角色被动，零「镇界之盾」为 125）
      if (this.guardGauge < this.maxGuard() && this.state !== 'guard' && this.state !== 'hit' && this.state !== 'stun') {
        this.guardGauge = Math.min(this.maxGuard(), this.guardGauge + 0.6);
      }
      // 技能冷却（夜澜觉醒「蚀月·终」：冷却推进 ×2 → 实际冷却减半；夜澜被动「蚀月回响」：冷却推进 ×1.18）
      const pas = this.char.passive;
      const cdHaste = ((this.awakenT > 0 && this.char.awaken && this.char.awaken.cdHaste) ? 2 : 1) *
        ((pas && pas.cdHaste) ? pas.cdHaste : 1);
      const keys = Object.keys(this.cds);
      for (let i = 0; i < keys.length; i++) if (this.cds[keys[i]] > 0) this.cds[keys[i]] = Math.max(0, this.cds[keys[i]] - cdHaste);

      // Boss 二阶段（半血转阶段）：震开贴身玩家、清空技能冷却、短暂无敌与霸体，攻势全面提速
      if (this.char.boss && !this.rage && this.hp <= this.maxHp * 0.5 && this.alive) {
        this.rage = true;
        this.bossPhase = 2;
        this.cds = {};
        this.invuln = Math.max(this.invuln, 34);
        this.armor = Math.max(this.armor, 14);
        this.atkCd = 0;
        this.aiTimer = 4;
        this.aiReact = 0;
        this._counterQueued = 0;
        const col = this.char.color;
        const p = battle.player;
        if (p && p.alive && !p.isAssist && Math.abs(p.x - this.x) < 300) {
          const dirP = p.x >= this.x ? 1 : -1;
          p.vx = dirP * 8.5;
          p.vy = Math.min(p.vy, -7.5);
          p.onGround = false;
          if (p.state === 'attack' || p.state === 'skill' || p.state === 'guard') {
            p.state = 'idle'; p.stateFrame = 0; p.currentAction = null; p.armor = 0;
          }
          fxCall('ring', [p.x, p.y - 56, col, 56, 0.8, 16]);
        }
        fxCall('ring', [this.x, this.y - 60, col, 70, 1, 30]);
        fxCall('ring', [this.x, this.y - 4, col, 150, 0.2, 26]);
        fxCall('burst', [this.x, this.y - 60, col, 30, { speed: 7 }]);
        fxCall('directionalShake', [this.facing, -0.2, 12]);
        fxCall('flash', [0.35, col]);
        fxCall('speedLines', [1.2]);
        fxCall('zoom', [0.09]);
        fxCall('groundCrack', [this.x, RZ.GROUND_Y, col]);
        fxCall('text', [this.x, this.y - 136, '二阶段', '#ff4d8d', 34, 56]);
        sfx('ult');
        if (battle.stats) battle.stats.bossPhases = (battle.stats.bossPhases || 0) + 1;
        battle.showToast(this.char.short + ' 进入二阶段！技能冷却重置，攻势全面加速');
      }

      // 援护呼叫：玩家可行动或出招期间都能叫队友（硬直 / 倒地 / 奥义 / KO 中不可）
      if (this.isPlayer && this.alive && this.battle && !this.battle.duel && this.battle.assistCd <= 0 && !this.battle.assist &&
          this.state !== 'ult' && this.state !== 'hit' && this.state !== 'stun' && this.state !== 'down' &&
          this.state !== 'ko' && this.state !== 'win' && this.buffered('assist', 8)) {
        if (this.battle.callAssist()) this.consume('assist');
      }

      // 换人：按下换人键（T / 触屏）与下一位存活队友轮换登场（硬直 / 倒地 / 奥义 / KO 中不可；出招中可换人取消）
      if (this.isPlayer && this.alive && this.battle && !this.battle.duel && this.battle.tagCd <= 0 && this.battle.canTag &&
          this.state !== 'ult' && this.state !== 'hit' && this.state !== 'stun' && this.state !== 'down' &&
          this.state !== 'ko' && this.state !== 'win' && this.buffered('tag', 8)) {
        if (this.battle.tagSwitch(false)) this.consume('tag');
      }

      if (!this.alive) {
        this.state = 'ko';
        this.vx *= 0.94;
      } else if (this.state === 'attack' || this.state === 'skill' || this.state === 'ult') {
        this.updateAction(battle);
      } else if (this.state === 'hit' || this.state === 'stun') {
        // 空中受身：被击飞滞空 10 帧后按跳跃可挣脱（硬直中自然接不了，只能靠受身）；
        // 敌人按难度获得空中受身（被打浮空追击 ≥2 次后有概率挣脱）
        if (!this.onGround && !this.airTechUsed) {
          if (this.input && this.canAirTech() && this.buffered('up', 10)) {
            this.consume('up');
            this.doAirTech();
          } else if (!this.input && !this.isAssist && !this.trialDummy && !this.techRolled &&
              !this.spikeFlag && this.stateFrame >= 12 &&
              (this.airHitCount || 0) >= 2 && this.bindTimer <= 0 && (this.ultHitLock || 0) <= 0) {
            const tech = battle && battle.difficulty && battle.difficulty.aiTech;
            // 同一次浮空只掷一次，避免连续每帧判定造成几乎必定受身。
            this.techRolled = true;
            const trate = tech ? (tech.airTech || 0) : 0;
            if (trate > 0 && Math.random() < trate) this.doAirTech();
          }
        }
        if (this.bindTimer > 0) this.vx *= 0.68;
        else if (this.onGround) this.vx *= 0.86;
        if (this.state === 'hit' || this.state === 'stun') {
          if (this.stateFrame >= this.stunTimer && this.onGround) {
            this.state = 'idle'; this.stateFrame = 0; this.stunTimer = 0;
            this.chainStep = 0;
            this.spinT = 0; this.spinAngle = 0;
          }
        }
      } else if (this.state === 'down') {
        this.vx *= 0.84;
        if (this.input && this.stateFrame >= 6 && this.buffered('up', 8)) {
          this.consume('up');
          this.doUkemi();
        } else if (this.stateFrame > 30) {
          this.state = 'idle'; this.stateFrame = 0;
          this.invuln = Math.max(this.invuln, 20);
          this.armor = 0; this.chainStep = 0;
        }
      } else if (this.state === 'win') {
        this.vx *= 0.8;
      } else {
        if (this.isAssist) this.controlAssist(battle);
        else if (this.input) this.controlPlayer(battle);
        else this.controlAI(battle);
      }

      // 逐步累计跑步相位，变速时不能用新速度重新计算整场动画。
      if (this.state === 'run') this.runPhase += clamp(Math.abs(this.vx) / 8.5, 0.6, 1.4);
      this.physics(battle);

      // 下劈落地：立即收招并结算落地冲击
      if (this.state === 'attack' && this.currentAction && this.currentAction.dive && this.onGround) {
        this.onDiveLand(battle);
      }
      // 援护角色：入场 → 出招 → 退场的阶段维护
      if (this.isAssist) {
        this.assistLife++;
        if (this.assistPhase === 'act' && this.state !== 'skill') {
          this.assistPhase = 'leave';
          this.assistLeaveAt = this.assistLife;
        }
        if (this.assistPhase === 'leave' && this.assistLife - this.assistLeaveAt > 12) {
          battle.removeAssist(this);
        }
      }
    }

    controlPlayer(battle) {
      const I = this.input;
      const s = this.char.stats;
      const dir = (I.down('right') ? 1 : 0) - (I.down('left') ? 1 : 0);
      this.moveDir = dir;
      // 自动面向最近敌人（对标《死神vs火影》）：无论往哪走都面向对手；
      // 朝反方向移动 = 后撤步（不转身露背），跳过对手时会自动转身，攻击永远朝对手出。
      if (this.canTurn) {
        const t = battle.nearestEnemy(this);
        if (t && Math.abs(t.x - this.x) > .5) this.facing = t.x >= this.x ? 1 : -1;
        else if (!t && dir) this.facing = dir;
      }
      const aw = (this.awakenT > 0 && this.char.awaken) ? this.char.awaken : null;

      const win = 8;
      if (this.canPush() && this.buffered('dash', 6)) {
        this.pushGuard(battle);
        return;
      }
      // 防御硬直：格挡后的短暂恢复期内不能行动
      if (this.guardTimer > 0 && this.onGround) {
        this.state = 'guard';
        this.vx *= 0.5;
        return;
      }
      // 下穿沿用跳跃的缓冲期，不能绕过格挡硬直或抢走推防。
      if (this.onGround && this.y < RZ.GROUND_Y && this.dashTimer <= 0 &&
          this.buffered('up',win) && (this.touchDirs.up === undefined
            ? I.down('down') || this.buffered('down',4)
            : this.touchDirs.up === 'down')) {
        this.consume('down'); this.consume('up');
        this.dropThrough();
        return;
      }

      // 奥义
      if (this.qi >= 100 && this.buffered('ult', win)) {
        this.consume('ult'); this.startUlt(); return;
      }
      // 爆气 · 觉醒（气过半即可发动，10 秒强化；与 100 气奥义形成取舍）
      if (this.awakenT <= 0 && this.qi >= (RZ.AWAKEN_COST || 50) && this.buffered('awaken', win)) {
        this.consume('awaken');
        if (this.doAwaken()) return;
      }
      if (this.trySkill(win)) return;
      // 双击方向瞬步（移动端常用手势；键盘同样可用）
      if (this.buffered('dashTap', 6) && this.dashTimer <= 0 && (this.onGround || this.airDashLeft > 0)) {
        this.buf.dashTap = null;
        if (this.doDash(this.dashDirection('dashTap'))) return;
      }
      // 冲刺
      if (this.buffered('dash', win) && (this.onGround || this.airDashLeft > 0)) {
        if (this.doDash(this.dashDirection('dash'))) { this.consume('dash'); return; }
      }

      // 攻击（方向 + 攻击 = 前冲攻击；轻击三点连段保持顺畅）
      const atk = this.buffered('heavy', win) ? 'heavy' : (this.buffered('light', win) ? 'light' : null);
      if (atk) {
        // fresh 必须在 consume 之前读：旧版先 consume 再查 buf[atk]（已被置空）→ 前冲突进永远不触发
        const direction = this.attackDirection(win);
        const atkDir = this.attackSides[atk] === undefined ? dir : this.attackSides[atk];
        const stamp = this.buf[atk];
        const autoHit = atk === 'light' && this._lightAutoStamp === stamp;
        const fresh = stamp != null && this.battle.time - stamp <= 2 && !autoHit;
        this.consume(atk);
        const nearest = battle.nearestEnemy(this);
        const dxn = nearest ? nearest.x - this.x : 0;
        const d = Math.abs(dxn);
        const nearOk = nearest && Math.abs(nearest.y - this.y) < 180 && d < 470;
        // 攻击辅助：出招瞬间面向最近敌人（自动面向下通常已朝向对手，这里兜底瞬移 / 突进后转身）
        if (nearOk && this.facing * dxn < 0) this.facing = dxn >= 0 ? 1 : -1;
        // 空中追击吸附：滞空出招时朝邻近目标（含被打浮空的敌人）轻推一下，手机端也更容易接上空中连段
        if (!this.onGround && nearOk && Math.abs(dxn) > 40) {
          this.vx = clamp(this.vx + clamp(dxn * 0.05, -2.2, 2.2), -9.5, 9.5);
        }
        // 冲刺中攻击 → 冲刺攻击
        if (this.dashTimer > 0) {
          return this.startDashAttack(1);
        }
        // 方向派生命中：空中 ↓ = 下劈；地面 ↑ = 上挑；地面 ↓ = 下段扫
        // 方向键按住或 6 帧内按过都算（摇杆斜推 / 连招中提前输入方向也能稳定派生）
        const downWant = direction === 'down';
        if (!this.onGround && downWant) {
          this.consume('down');
          return this.startDive();
        }
        if (this.onGround) {
          const upWant = direction === 'aimUp';
          if (upWant) { this.consume('aimUp'); this.consume('up'); return this.startLauncher(); }
          if (downWant) { this.consume('down'); return this.startSweep(); }
        }
        // 投技：贴身按朝向 + 重击（远距离同输入为前冲突进）；贴脸时不按方向也可直接抓取，抓取无视防御与霸体
        const throwDir = atk === 'heavy' && nearOk && this.onGround && this.facing * dxn > 0 &&
          Math.abs(nearest.y - this.y) < 110 && nearest.onGround &&
          (atkDir === this.facing ? d <= 124 : (atkDir === 0 && d <= 96));
        if (throwDir) return this.startThrow();
        const forwardAdvance = atkDir === this.facing && this.chainStep === 0 &&
          this.forwardAtkCd <= 0 && d > 108 && this.onGround && fresh;
        if (forwardAdvance) {
          this.vx = this.facing * 9.5;
          return this.startDashAttack(1);
        }
        // 轻 / 重击自动垫步：目标在身前中距离时顺势前跨一步，避免原地挥空（移动端不推摇杆也能打到人）
        if (this.onGround && this.dashTimer <= 0 && nearOk && this.facing * dxn > 0 && d > 112 && d < 220) {
          this.vx = this.facing * 2.5;
          if (fresh) fxCall('dust', [this.x, this.y, 3]);
        }
        if (atk === 'heavy') return this.startHeavy();
        return this.startLight();
      }

      // 防御
      const lowGuard = I.lowGuard && !dir && !this.buffered('up', win);
      if ((lowGuard || I.down('guard') || this.buffered('guard', 4)) && this.onGround && this.dashTimer <= 0) {
        this.consume('guard');
        if (this.state !== 'guard') {
          this.state = 'guard';
          this.stateFrame = 0;
          this.guardHeld = 0;
        }
        this.vx = 0;
        return;
      }

      // 跳跃
      if (this.buffered('up', win) && this.onGround && this.dashTimer <= 0) {
        this.consume('up');
        this.doJump();
        return;
      }

      // 移动
      if (this.dashTimer > 0) {
        this.dashTimer--;
        if (this.dashTimer % 2 === 0) fxCall('afterimage', [this, this.char.color, 10]);
      } else {
        if (this.onGround) {
          if (dir) {
            // 朝反方向走 = 面向对手后撤（略慢于前进）
            const back = dir !== this.facing && battle.enemies.some(e => e.alive);
            this.vx = dir * s.speed * (aw ? (aw.speed || 1.12) : 1) * (back ? 0.84 : 1);
            this.state = 'run';
          } else {
            this.vx *= 0.38;
            if (Math.abs(this.vx) < 0.2) this.vx = 0;
            this.state = 'idle';
          }
          if (I.down('down')) this.state = 'crouch';
        } else {
          // 空中保留惯性，左右输入给加速度：转向有重量但依然跟手
          this.state = 'jump';
          const spdMax = s.speed * (aw ? (aw.speed || 1.12) : 1);
          if (dir) this.vx = clamp(this.vx + dir * (dir * this.vx < 0 ? 3 : 1.5), -spdMax, spdMax);
          else this.vx *= this.preciseLanding ? .84 : .985;
          if (Math.abs(this.vx) < 0.08) this.vx = 0;
        }
      }
    }

    /* ---------- 援护角色脚本：入场 → 出招（沿用自身 assist 动作） → 退场 ---------- */
    controlAssist(battle) {
      if (this.assistPhase === 'leave') {
        this.vx *= 0.72;
        if (this.onGround) { this.state = 'idle'; this.vx *= 0.6; }
        else this.state = 'jump';
        return;
      }
      if (this.assistPhase !== 'enter') return;
      const t = battle.nearestEnemy(this);
      if (!t || this.assistLife > 70) {
        this.assistPhase = 'leave'; this.assistLeaveAt = this.assistLife; return;
      }
      const dx = t.x - this.x;
      this.facing = dx >= 0 ? 1 : -1;
      this.state = 'run';
      this.vx = this.facing * Math.min(18, (this.char.stats.speed || 8) * 2.1);
      if (Math.abs(dx) < 140 || this.assistLife > 18) {
        if (Math.abs(dx) >= 140) {
          // 距离太远：残影闪到目标身侧再出招，保证援护不空跑
          fxCall('afterimage', [this, this.char.color, 16]);
          fxCall('ring', [this.x, this.y - 52, this.char.color, 30, 0.5, 12]);
          this.x = clamp(t.x - this.facing * 112, RZ.WALL_PAD + 8, battle.stageW - RZ.WALL_PAD - 8);
          fxCall('afterimage', [this, this.char.color, 16]);
        }
        this.vx = 0;
        const A = this.char.assist;
        if (A && this.startAction(A, 'skill', A.name)) {
          this.assistPhase = 'act';
          this.assistActAt = this.assistLife;
        } else {
          this.assistPhase = 'leave'; this.assistLeaveAt = this.assistLife;
        }
      }
    }

    /* ---------- 下劈落地：范围冲击并收招 ---------- */
    onDiveLand(battle) {
      const A = this.currentAction;
      if (!A) return;
      const sc = this.char.scale || 1;
      const box = { x: this.x - 80 * sc, y: this.y - 70 * sc, w: 160 * sc, h: 76 * sc };
      battle.forEachEnemy(this, t => {
        if (!this.hitDone[t.uid] && overlap(box, bodyBox(t))) {
          this.hitDone[t.uid] = true;
          battle.applyHit(this, t, A);
        }
      });
      if (battle.trial) battle.trialWhiff(this,A);
      const col = A.color || this.char.color;
      fxCall('impact', [this.x + this.facing * 26, this.y - 26, col, 3]);
      fxCall('ring', [this.x, this.y - 4, col, 62, 0.22, 16]);
      fxCall('groundCrack', [this.x, this.y, col]);
      fxCall('dust', [this.x, this.y, 8]);
      fxCall('directionalShake', [this.facing, -1, 7]);
      sfx('impact');
      // 真实触地后短暂展示着地和恢复；可立即移动、攻击或防御。
      this.diveLandT = 7;
      this.currentAction = null;
      this.state = 'idle';
      this.stateFrame = 0;
      this.armor = 0;
      this.vx *= 0.35;
      this.airChain = 0;
    }

    aiDifficultyFactor() {
      const d = this.battle && this.battle.difficulty;
      if (!d) return 1;
      if (d.id === 'easy') return 0.68;
      if (d.id === 'hard') return 1.32;
      return 1;
    }

    controlAI(battle) {
      // 连段试炼木桩：站着挨打不还手，也不移动
      if (this.trialDummy) {
        this.vx *= 0.8;
        if (this.onGround && battle.trialState) {
          const blocking = battle.trialState.guard;
          this.state = blocking ? 'guard' : 'idle';
          if (battle.player && Math.abs(battle.player.x-this.x) > .5) this.facing = battle.player.x >= this.x ? 1 : -1;
        }
        return;
      }
      const p = battle.player;
      if (!p || !p.alive) { this.vx *= 0.84; return; }
      // 影缚锁定身：完全无法行动（旧版只让 canAct 为假，AI 的移动分支仍会把人带出锁链）
      if (this.bindTimer > 0) {
        this.vx *= 0.5;
        if (this.onGround && this.state !== 'hit') this.state = 'idle';
        return;
      }
      const cfg = this.char.ai || (battle.duel ? { range: 108, skillRate: 0.25, dashRate: 0.16 } : {});
      const s = this.char.stats;
      const dx = p.x - this.x;
      const dist = Math.abs(dx);
      const dir = dx >= 0 ? 1 : -1;
      const df = this.aiDifficultyFactor();
      const rageMul = this.rage ? 1.38 : 1;
      const combo = this.aiCombo > 0;

      if (this.canTurn) this.facing = dir;
      // 先走到最近可达的屋檐，再从边沿起跳登上高台。起跳后锁定落脚点。
      if (this.navGoal && !this.onGround && this.state==='jump') {
        this.vx=clamp((this.navGoal.x-this.x)*.16,-s.speed,s.speed);
        return;
      }
      this.navGoal=null;
      if (this.canAct && this.dashTimer<=0 && p.onGround && this.onGround) {
        const goal=battle.platformAt(p.x,p.y);
        const here=battle.platformAt(this.x,this.y);
        const onTarget=goal && goal.y===p.y;
        const onLedge=here && here.y===this.y;
        if (onLedge && (!onTarget || (p.y-this.y>120 && Math.abs(dx)<180))) {
          this.dropThrough();
          this.vx=dir*Math.min(s.speed,dist/14);
          return;
        }
        if (onTarget && goal!==here) {
          let next=goal;
          if (!onLedge && RZ.GROUND_Y-goal.y>290) {
            let cost=Infinity;
            for (const l of battle.platforms) {
              if (RZ.GROUND_Y-l.y>290) continue;
              const x=clamp(this.x,l.x+35,l.end-35);
              const score=Math.abs(this.x-x)+Math.abs(p.x-x)*.55;
              if (score<cost) {cost=score; next=l;}
            }
          }
          const dest=clamp(p.x,next.x+32,next.end-32);
          const landing=clamp(this.x,next.x+32,next.end-32);
          const dxLand=landing-this.x;
          if (onLedge && Math.abs(dxLand)>s.speed*32 && (dir>0?this.x>=here.end-12:this.x<=here.x+12)) {
            this.dropThrough();
            return;
          }
          if (Math.abs(dxLand)>s.speed*29) {
            this.state='run'; this.vx=Math.sign(dxLand)*s.speed;
          } else {
            this.navGoal={x:clamp(dest,landing-44,landing+44)};
            this.doJump(); this.vx=clamp(dxLand*.12,-s.speed,s.speed);
          }
          return;
        }
      }
      if (this.aiHold > 0) this.aiHold--;
      if (this.aiReact > 0) this.aiReact--;

      // 防反：成功格挡玩家近身攻击后（按难度概率），硬直一结束立刻抢招 / 投技反打
      if (this._counterQueued > 0) {
        this._counterQueued--;
        if (this.guardTimer <= 0 && this.bindTimer <= 0 &&
            ['idle', 'run', 'crouch', 'guard', 'jump'].indexOf(this.state) >= 0) {
          if (dist < 165 && Math.abs(p.y - this.y) < 130 && p.alive) {
            this._counterQueued = 0;
            if (this.canTurn) this.facing = dir;
            if (dist < 104 && this.char.normals.throw && Math.random() < 0.35) {
              this.startThrow();
            } else {
              this.vx = dir * 3.4;
              this.startLight();
            }
            this.atkCd = Math.round(16 / df);
            this.aiTimer = 12;
            this.aiCombo = 1;
            this.aiIntent = 'attack';
            this.aiHold = 0;
            fxCall('text', [this.x, this.y - 128, '防反', '#ffd27a', 19, 30]);
            return;
          }
          this._counterQueued = 0;
        }
      }

      // 上挑命中后的空中追击：跳到目标身边，等目标落进空中拳脚的高度区间再出招
      if (this.aiChase > 0) {
        this.aiChase--;
        if (p.onGround || !p.alive || this.onGround || this.aiChase <= 0) {
          this.aiChase = 0;
        } else {
          const tx = p.x - this.x;
          this.vx = Math.abs(tx) > 74 ? (tx > 0 ? 1 : -1) * s.speed * 1.05 : this.vx * 0.8;
          this.state = 'jump';
          const dyA = p.y - this.y;   // 负 = 目标在上方
          if (Math.abs(tx) < 122 && dyA > -108 && dyA < 72 && this.airChain < 3 && this.atkCd <= 0) {
            this.atkCd = 13; this.aiCombo = 1;
            this.startLight();
          }
          return;
        }
      }

      // 连段意图：命中确认后继续压制
      if (combo && this.state === 'attack' && this.hitConfirmed && this.atkCd <= 0) {
        this.aiTimer = 1;
      }

      // 反应式防御 / 抢招：每帧判断玩家起手（反应冷却到了才掷一次），不再受 AI 思考间隔拖累
      const pThreat = (p.state === 'attack' || p.state === 'skill') &&
        p.currentAction && dist < (p.currentAction.box ? (p.currentAction.box.cx + p.currentAction.box.w / 2) * p.scale + 42 : 150);
      if (pThreat && this.canAct && this.aiHold <= 0 && this.aiReact <= 0) {
        this.aiReact = 9;
        const blockChance = clamp((cfg.blockRate || 0.12) * df * (this.rage ? 1.15 : 1) + 0.06, 0.05, 0.62);
        if (Math.random() < blockChance) {
          this.state = 'guard';
          this.stateFrame = 0;
          this.guardTimer = Math.round(12 + Math.random() * 8);
          this.vx = 0;
          this.aiIntent = 'guard';
          this.aiHold = Math.round(18 / df);
          this.aiTimer = Math.max(this.aiTimer, 10);
          return;
        }
        // 抢招：玩家起手较慢且距离很近时用轻击打断
        if (dist < 118 && p.stateFrame < p.currentAction.startup &&
            this.atkCd <= 0 && Math.random() < 0.24 * df) {
          this.startLight();
          this.atkCd = Math.round(20 / df);
          this.aiCombo = 1;
          this.aiTimer = 8;
          return;
        }
      }

      if (--this.aiTimer > 0) {
        if (this.state === 'run' || this.state === 'jump') {
          const spd = s.speed * (this.rage ? 1.18 : 1);
          this.vx = this.aiMove * spd;
          if (this.aiIntent === 'approach' && (dist < cfg.range * 0.82 || Math.sign(dx) !== this.aiMove)) {
            this.aiMove = 0;
          }
          if (this.aiIntent === 'retreat' && dist > (cfg.range || 150) * 2.1) this.aiMove = 0;
          if (this.aiIntent === 'wait' && dist > 225) {
            this.aiMove = 0;
            if (this.onGround && this.state === 'run') this.state = 'idle';
          }
        } else if (this.onGround) {
          // 站立/防御时把残留速度压回 0：旧版 AI 待机不摩擦，会一路滑到玩家脚下叠成一团
          this.vx *= 0.72;
          if (Math.abs(this.vx) < 0.35) this.vx = 0;
        }
        return;
      }
      this.aiTimer = Math.max(3, Math.round(((this.rage ? 5 : 8) + Math.random() * 5) / (df * rageMul * 0.8)));

      // 防御硬直中保持架势
      if (this.guardTimer > 0) { this.aiTimer = 4; this.vx *= 0.5; return; }

      // 多敌人轮流进攻：队友正在近身出招/突进时先退到外圈等机会，不再叠在玩家身上一起打
      if (dist < 300 && battle.allyAttacking(this, 240)) {
        this.aiIntent = 'wait';
        if (dist < 220) {
          this.aiMove = -dir;
          if (this.onGround) this.state = 'run';
        } else {
          this.aiMove = 0;
          if (this.onGround) { this.state = 'idle'; this.vx *= 0.5; }
        }
        this.aiTimer = 7;
        return;
      }

      this.atkCd = Math.max(0, this.atkCd - 1);
      const ready = this.atkCd <= 0 && this.canAct;

      if (battle.duel && ready && this.qi >= 100 && dist < 165 && this.startUlt()) return;

      // 技能决策：依距离优先挑选合适技能
      if (ready && this.char.skills && this.char.skills.length && dist < 520 &&
          Math.random() < (cfg.skillRate || 0.015) * df * rageMul) {
        const pool = this.char.skills;
        let pick = null;
        const ranged = pool.filter(k => k.kind === 'projectile' || k.kind === 'thunder_pillar' || k.kind === 'chain');
        const close = pool.filter(k => k.kind === 'dash_slash' || k.kind === 'charge_punch' ||
          k.kind === 'uppercut' || k.kind === 'shield_charge' || k.kind === 'shield_bash' || k.kind === 'backstep_bomb');
        if (dist > 220 && ranged.length) pick = ranged[Math.floor(Math.random() * ranged.length)];
        else if (dist < 190 && close.length) pick = close[Math.floor(Math.random() * close.length)];
        else pick = pool[Math.floor(Math.random() * pool.length)];
        const cdMul = this.rage ? 0.65 : 1;
        if ((this.cds[pick.id] || 0) <= 0 && this.startAction(pick, 'skill', pick.name)) {
          this.cds[pick.id] = Math.round((pick.cd || 120) * cdMul);
          this.atkCd = Math.round((this.rage ? 18 : 28) / df);
          this.aiCombo = 0;
          return;
        }
      }

      // 近身连段 / 攻击
      if (ready && dist < (cfg.range < 150 ? 112 : 128) && Math.abs(p.y - this.y) < 120) {
        const r = Math.random();
        // 对手龟防时改用投技（无视防御与霸体，逼对方拆招）
        if (p.state === 'guard' && dist < 104 && this.char.normals.throw) {
          this.startThrow();
          this.atkCd = Math.round((this.rage ? 24 : 36) / df);
          this.aiCombo = 0; this.aiIntent = 'attack';
          return;
        }
        // 上挑起手：目标在地面且距离合适时按难度概率出招，命中后跳起追击空中连段
        if (this.aiCombo <= 1 && dist < 108 && this.char.normals.launcher && p.onGround && p.invuln <= 0 && r < 0.26 + 0.12 * df) {
          this.startLauncher();
          this.aiLaunch = 1; this.aiCombo = 1;
          this.atkCd = Math.round((this.rage ? 16 : 22) / df);
          this.aiIntent = 'attack';
          return;
        }
        if (this.aiCombo >= 2 || r < 0.20) {
          this.startHeavy();
          this.atkCd = Math.round((this.rage ? 22 : 34) / df);
          this.aiCombo = 0;
        } else if (r < 0.30 && dist > 70) {
          this.vx = dir * 8;
          this.startDashAttack(1);
          this.atkCd = Math.round((this.rage ? 22 : 34) / df);
          this.aiCombo = 0;
        } else {
          this.startLight();
          this.atkCd = Math.round((this.rage ? 12 : 19) / df);
          this.aiCombo = 1;
        }
        this.aiIntent = 'attack';
        return;
      }

      // 冲刺接近 / 距离控制
      if (dist > cfg.range && dist < 380 && this.onGround && this.dashCd <= 0 &&
          Math.random() < (cfg.dashRate || 0.008) * df * rageMul) {
        this.vx = dir * 11.5;
        this.dashTimer = 10;
        this.dashCd = Math.round(66 / df);
        this.aiMove = dir;
        this.aiIntent = 'approach';
        this.state = 'run';
        fxCall('afterimage', [this, this.char.color, 10]);
        return;
      }

      if (cfg.range >= 200 && dist < 150 && Math.random() < 0.35) {
        this.aiIntent = 'retreat';
        this.aiMove = -dir;
        this.state = 'run';
        return;
      }

      if (dist > cfg.range * 0.78) {
        this.aiIntent = 'approach';
        this.aiMove = dir;
        this.state = 'run';
        if (this.onGround && Math.random() < 0.06 && (p.y < this.y - 50 || dist > 280)) {
          this.vy = -s.jump; this.jumpSpeed = s.jump; this.onGround = false; this.state = 'jump';
          this.airChain = 0;
        }
      } else {
        this.aiIntent = 'space';
        this.aiMove = Math.random() < 0.24 ? -dir : 0;
        this.vx *= 0.68;
        if (this.onGround) this.state = this.aiMove ? 'run' : 'idle';
      }
    }

    /* ---------- 动作推进 ---------- */
    updateAction(battle) {
      const A = this.currentAction;
      if (!A) { this.state = 'idle'; return; }
      const f = this.stateFrame;

      // 远端命中后保留几步追身，贴近后再把缓存的普攻交给取消系统。
      const closing = A.rushTarget && A.rushTarget.alive && f <= A.contactFrame + 9 &&
        (A.rushTarget.x - this.x) * this.facing > 130;
      if (battle.trial && !A.dive && f > A.startup + A.active) battle.trialWhiff(this,A);
      if (this.tryCancel(closing)) return;
      if (f === A.startup) this.onActionStart(A, battle);

      // 挥招特效只表达身体动作；实际命中才触发顿帧、震屏与伤害特效。
      if (A.type === 'attack' && f === A.startup + 1 && !A.dive && A.name !== 'throw')
        this.strikeTrail(A);

      if (f > A.startup && f <= A.startup + A.active) {
        // thunder_pillar / backstep_bomb / chain 自带伤害判定（落雷柱 / 爆炸 / 锁链），
        // 不能再跑通用 box 判定：旧版雷柱技能因此附带一次跨半屏的隐形即时伤害、且与落雷重复结算
        if (A.box && A.kind !== 'thunder_pillar' && A.kind !== 'backstep_bomb' && A.kind !== 'chain') {
          this.checkHit(A, battle);
          if (this.currentAction !== A) return; // 被完美防御打断
        }
        this.onActionActive(A, battle);
      }

      if (A.rushDistance && f > A.startup) {
        const gap = A.rushTarget && A.rushTarget.alive
          ? (A.rushTarget.x - this.x) * this.facing : 0;
        if (A.contactFrame != null) {
          this.vx = this.facing * (f < A.contactFrame + 9 ? clamp(gap - 100, 0, A.rushSpeed) : 0);
        } else if (f >= A.startup + A.active) {
          this.vx *= .38;
        }
        if (Math.abs(this.vx) > 15 && (f - A.startup) % 3 === 0)
          fxCall('afterimage', [this, A.color || this.char.color, 7]);
      }
      if (A.kind === 'backstep_bomb' && this.input && f >= A.startup + A.active)
        this.vx *= .45;
      if (f >= A.startup + A.active + A.recovery) {
        const wasUlt = A.type === 'ult';
        this.state = this.onGround ? 'idle' : 'jump';
        this.stateFrame = 0;
        this.currentAction = null;
        this.anchorX = null;
        this.chainStep = 0;
        this.comboStep = 0;
        this.armor = 0;   // 霸体随招式结束：设计上只覆盖本招起手/出招期间
        if (!this.isPlayer && !this.hitConfirmed) this.aiCombo = 0;
        this.atkCd = wasUlt ? 18 : 9;
        this.vx *= 0.25;
        if (wasUlt) {
          battle.ultDark = Math.min(battle.ultDark, 0.18);
          battle.ultZoomTarget = 1;
          this.invuln = Math.max(this.invuln, 8);
        }
      }
    }

    strikeTrail(A) {
      const col = A.color || this.char.color, weapon = this.char.weapon;
      const name = A.name || '', dir = this.facing;
      const heavy = !!A.super || !!A.guardBreak || !!A.launch || name === 'dashAttack';
      const rise = name === 'launcher' || A.launch, low = name === 'sweep' || name === 'dive';
      const air = name.startsWith('air') || !this.onGround;
      const thrust = name === 'dashAttack';
      const s = this.scale, x = this.x + dir * (thrust ? 43 : 34) * s;
      const y = this.y - (low ? 19 : rise ? 65 : air ? 42 : 43) * s;
      const slope = low ? (name === 'dive' ? 1.2 : 0.20) : rise ? -.95 : thrust ? -.08 : air ? .36 : -.12;
      const angle = dir > 0 ? slope : Math.PI-slope;
      if (weapon === 'twinblade' || weapon === 'claw') {
        const r = (heavy ? 34 : 24) * s;
        fxCall('slash',[x,y,col,angle,r,heavy ? 10 : 7]);
        if (name === 'light2' && weapon === 'twinblade')
          fxCall('slash',[x-dir*10,y+14,this.char.accent,angle+.25*dir,r*.7,5]);
      } else if (weapon === 'void' && ['light1','light2','light3'].includes(name)) {
        // Abyss's authored claw cels are down-cut, waist sweep and rising
        // claw. One directional weapon trail only, not a generic ring or a
        // second full-body slash. Projectiles/throws retain their own FX.
        const trajectory = name==='light1' ? [.56,45,27] :
          name==='light2' ? [.05,33,27] : [-.95,66,33];
        const a = dir>0 ? trajectory[0] : Math.PI-trajectory[0];
        const cy=this.y-trajectory[1]*s;
        fxCall('slash',[x,cy,col,a,trajectory[2]*s,heavy?10:7]);
        fxCall('burst',[x,cy,col,heavy?6:4,{type:'crystal',angle:a,spread:.8,speed:3,smoke:false}]);
      } else if (weapon === 'gauntlet') {
        // 重拳是短促直线风压，而非环身刀光（挥空也不生成命中爆炸）。
        fxCall('ring',[x,y,col,heavy?22:13,rise?.9:.55,heavy?10:7]);
        fxCall('line',[x-dir*40,y+ (rise?28:0),x+dir*(heavy?46:26),y+(rise?-28:0),col,heavy?7:4,5]);
        fxCall('burst',[x,y,col,heavy?10:5,{type:'ember',angle,spread:.8,speed:heavy?5:3,smoke:false,life:8}]);
      } else if (weapon === 'shield') {
        fxCall('ring',[x,y,col,heavy?34:23,1.0,10]);
        fxCall('line',[x-dir*24,y+24,x+dir*32,y-20,col,heavy?8:4,6]);
      } else {
        fxCall('ring',[x,y,col,heavy?24:16,weapon==='void'?1.0:.7,9]);
        fxCall('burst',[x,y,col,heavy?10:6,{type:'crystal',angle,spread:1.5,speed:heavy?5:3,smoke:false}]);
      }
      if (heavy && this.onGround) fxCall('dust',[this.x+dir*20,this.y,5]);
    }

    onActionStart(A, battle) {
      const col = A.color || this.char.color;
      const kind = A.kind || '';
      if (A.dive) {
        // 下劈：起手结束时急速坠地，落地由 onDiveLand 结算冲击
        this.vy = 15.5;
        this.vx = this.facing * 4.5;
        this.onGround = false;
        this.strikeTrail(A);
        fxCall('afterimage', [this, col, 12]);
        fxCall('burst', [this.x, this.y + 8, col, 8, { speed: 3, grav: 0.1 }]);
        sfx('dash');
        return;
      }
      if (A.type === 'attack') {
        if (A.linked && A.name === 'light1') this.vx = clamp(this.vx, -3, 3);
        if (this.onGround && this.moveDir === this.facing) this.vx = this.facing * 3.2;
      }
      if (kind === 'dash_slash' || kind === 'charge_punch' || kind === 'shield_charge') {
        if (A.rushDistance) A.rushSpeed = A.rushDistance * (A.awakened ? 1.08 : 1) / A.active;
        this.vx = this.facing * (A.rushSpeed || A.dashSpeed || 13);
        if (A.invuln) this.invuln = Math.max(this.invuln, A.invuln);
        sfx('dash');
        this.strikeTrail(Object.assign({},A,{name:'dashAttack'}));
        fxCall('afterimage', [this, col, 14]);
        fxCall('dust', [this.x, this.y, 6]);
      } else if (kind === 'uppercut') {
        if (A.selfVy != null) { this.vy = A.selfVy; this.onGround = false; }
        this.strikeTrail(Object.assign({},A,{name:'launcher'}));
        fxCall('burst', [this.x + this.facing * 30, this.y - 40, col, 18, { speed: 4.5, lift: 2 }]);
        fxCall('groundCrack', [this.x, this.y, col]);
        fxCall('dust', [this.x, this.y, 8]);
      } else if (kind === 'projectile') {
        this.spawnProjectile(A, battle);
      } else if (kind === 'shockwave') {
        fxCall('ring', [this.x, this.y - 4, col, 44, 0.22, 20]);
        fxCall('groundCrack', [this.x, this.y, col]);
        fxCall('dust', [this.x, this.y, 10]);
        fxCall('directionalShake', [this.facing, -1, 7]);
        const wave = Object.assign({}, A.proj, { kind: 'shockwave' });
        this.spawnProjectile(Object.assign({}, A, { proj: wave, box: null }), battle, 1);
        if (wave.both) this.spawnProjectile(Object.assign({}, A, { proj: wave, box: null }), battle, -1);
      } else if (kind === 'chain') {
        const range = A.range || 380;
        let linked = 0;
        battle.forEachEnemy(this, t => {
          // 暗影锁链只沿朝向前方突袭（旧版用 |dx| < range，身后的敌人也会被锁住）
          const dx = (t.x - this.x) * this.facing;
          if (dx > -30 && dx < range && Math.abs(t.y - this.y) < 130 && !this.hitDone[t.uid]) {
            this.hitDone[t.uid] = true;
            linked++;
            fxCall('line', [this.x + this.facing * 20, this.y - 50, t.x, t.y - 55, col, 8, 18]);
            fxCall('line', [this.x + this.facing * 20, this.y - 30, t.x, t.y - 40, '#f0dcff', 3, 16]);
            battle.applyHit(this, t, A);
            if (t.alive && t.state !== 'ko') t.bindTimer = Math.max(t.bindTimer, A.bind ? 84 : 30);
          }
        });
        if (linked) fxCall('impact', [this.x + this.facing * range * 0.5, this.y - 55, col, 2]);
        sfx('bind');
      } else if (kind === 'backstep_bomb') {
        this.vx = -this.facing * (this.input ? 42 : 13);
        this.anchorX = this.x;
        if (A.invuln) this.invuln = Math.max(this.invuln, A.invuln);
        fxCall('afterimage', [this, col, 16]);
        fxCall('ring', [this.anchorX, this.y - 55, col, 36, 0.8, 16]);
      } else if (kind === 'thunder_pillar') {
        battle.ultDark = Math.max(battle.ultDark, this.isAssist ? 0.12 : 0.38);
        fxCall('ring', [this.x + this.facing * 140, this.y - 4, col, 70, 0.2, 14]);
      } else if (kind.indexOf('ult_') === 0) {
        this.onUltStart(A, battle);
      }
    }

    onActionActive(A, battle) {
      const col = A.color || this.char.color;
      const f = this.stateFrame - A.startup;
      const kind = A.kind || '';

      if (kind === 'thunder_pillar') {
        const strikes = A.strikes || 3;
        const interval = Math.max(4, Math.floor(A.active / strikes));
        if (f > 0 && f % interval === 1 && this.ultStep < strikes) {
          // 施法者的目标：玩家 / 援护打敌人（最近的），敌人打玩家（旧版对敌人也取 nearestEnemy 会砸到自己人脚下）
          const target = (this.isPlayer || this.isAssist) ? battle.nearestEnemy(this) : (battle.player && battle.player.alive ? battle.player : null);
          let px;
          if (target) {
            // 以目标为中心等距排开落雷柱：旧版纯随机 ±90 偏移导致平均只中 2.4/3 道，且落点与目标无关
            const n = strikes;
            const sp = n >= 4 ? 60 : 70;
            const off = (this.ultStep - (n - 1) / 2) * sp + (Math.random() - 0.5) * 16;
            px = target.x + off;
          } else {
            px = this.x + this.facing * 180;
          }
          battle.spawnPillar(px, this, A, col, 14, 62);
          this.ultStep++;
        }
      } else if (kind === 'backstep_bomb') {
        if (this.input && (f === 2 || f === 5)) fxCall('afterimage', [this, col, 8]);
        if (f === 3) {
          const ex = this.anchorX;
          fxCall('ring', [ex, this.y - 55, col, 82, 0.8, 18]);
          fxCall('burst', [ex, this.y - 55, col, 24, { speed: 6 }]);
          fxCall('impact', [ex, this.y - 55, col, 2]);
          fxCall('directionalShake', [this.facing, -0.2, 7]);
          const box = attackBox(this, A.box, ex);
          battle.forEachEnemy(this, t => {
            if (!this.hitDone[t.uid] && overlap(box, bodyBox(t))) {
              this.hitDone[t.uid] = true;
              battle.applyHit(this, t, A);
            }
          });
        }
      } else if (kind.indexOf('ult_') === 0) {
        this.onUltActive(A, battle, f);
      }
    }

    spawnProjectile(A, battle, forceDir) {
      const P = A.proj;
      const count = P.count || 1;
      const gap = P.gap || 0;
      const sc = this.char.scale || 1;
      // 同一次施法可能连发多枚（proj.gap > 0）：第 i 枚在 i*gap 帧后发射，逐枚生成而不是同帧叠在一起
      const dir = forceDir || this.facing;
      const emit = index => {
        const ang = (P.fan || 0) * (index - (count - 1) / 2);
        const pw = P.w * sc, ph = P.h * sc;
        battle.projectiles.push({
          x: this.x + dir * (A.basicShot ? 26 : 42) * sc,
          y: A.kind === 'shockwave' ? this.y - ph * 0.42 : this.y - (A.basicShot ? 58 : 68) * sc - (gap ? 0 : index * 4),
          vx: Math.cos(ang) * P.speed * dir,
          vy: Math.sin(ang) * P.speed,
          w: pw, h: ph,
          owner: this, dir, refund: A.refund,
          color: P.color || A.color || this.char.color,
          style: P.style || 'orb',
          life: P.life || 70, maxLife: P.life || 70,
          dmg: A.dmg, hitstun: A.hitstun, blockstun: A.blockstun,
          kbX: A.kbX || 5, kbY: A.kbY || 0, launch: A.launch,
          type: A.type || 'skill',
          homing: P.homing || 0, boomerang: P.boomerang, returned: false,
          spin: P.spin || 0.14, rot: 0, hitDone: {}
        });
      };
      for (let i = 0; i < count; i++) {
        if (i > 0 && gap > 0) {
          if (!battle.pendingShots) battle.pendingShots = [];
          battle.pendingShots.push({ at: battle.time + i * gap, run: () => emit(i) });
        } else {
          emit(i);
        }
      }
      if (P.style !== 'wave') sfx('cast');
    }

    checkHit(A, battle) {
      const box = attackBox(this, A.box);
      if (A.type === 'attack' && /^(light[123]|heavy)$/.test(A.name)) {
        const reach = (A.name === 'heavy' ? 84 : 65) * this.scale;
        const edge = this.facing > 0 ? box.x + box.w - this.x : this.x - box.x;
        const excess = Math.max(0, edge - reach);
        if (this.facing < 0) box.x += excess;
        box.w -= excess;
      }
      battle.forEachEnemy(this, target => {
        if (this.hitDone[target.uid]) return;
        if (overlap(box, bodyBox(target))) {
          this.hitDone[target.uid] = true;
          const result = battle.applyHit(this, target, A);
          if (A.rushDistance && result !== 'miss' && A.contactFrame == null) {
            A.contactFrame = this.stateFrame;
            if (result === 'hit') A.rushTarget = target;
          }
        }
      });
    }

    /* ---------- 奥义脚本（全部保留并升级演出） ---------- */
    onUltStart(A, battle) {
      const col = A.color || this.char.color;
      battle.ultDark = Math.max(battle.ultDark, 0.82);
      if (A.kind === 'ult_yalan') {
        battle.ultTitle = '月蚀 · 万象';
        fxCall('ring', [this.x, this.y - 4, col, 64, 0.32, 18]);
        fxCall('speedLines', [1.4]);
      } else if (A.kind === 'ult_zero') {
        battle.ultTitle = '天罚 · 断界';
        fxCall('ring', [this.x, this.y - 4, col, 160, 0.2, 28]);
        fxCall('groundCrack', [this.x, this.y, col]);
        fxCall('directionalShake', [this.facing, -1, 10]);
      } else if (A.kind === 'ult_rengai') {
        battle.ultTitle = '焚界 · 百裂';
        fxCall('burst', [this.x, this.y - 60, col, 26, { speed: 6 }]);
      } else {
        battle.ultTitle = '千羽 · 葬';
        fxCall('ring', [this.x, this.y - 4, col, 64, 0.3, 16]);
      }
      if (A.title) battle.ultTitle = A.title;   // 角色专属奥义标题（新阵容 / 宿敌）
      fxCall('directionalShake', [this.facing, -0.3, 10]);
    }

    onUltActive(A, battle, f) {
      const col = A.color || this.char.color;
      const t = battle.nearestEnemy(this);
      if (!t) return;
      const dir = t.x >= this.x ? 1 : -1;
      this.facing = dir;

      if (A.kind === 'ult_rin') {
        const step = 9;
        if (f > 0 && f % step === 1 && this.ultStep < 7) {
          const last = this.ultStep === 6;
          this.x = clamp(t.x - dir * (last ? 70 : 56), RZ.WALL_PAD, battle.stageW - RZ.WALL_PAD);
          this.vx = 0;
          fxCall('afterimage', [this, col, 18]);
          fxCall('slash', [this.x + dir * 40, this.y - 62, col,
            dir === 1 ? -0.32 : Math.PI + 0.32, 96, 12]);
          fxCall('burst', [t.x, t.y - 62, col, 14, { speed: 5.5 }]);
          sfx('slashHeavy');
          battle.applyHit(this, t, {
            type: 'ult', finisher: last, dmg: last ? 150 : A.dmg,
            hitstun: last ? 40 : 24, blockstun: 12,
            kbX: last ? 16 : 2.5, kbY: last ? -14 : -3, launch: last,
            guardBreak: last, color: col, sfx: 'slashHeavy'
          }, true);
          if (last) {
            fxCall('impact', [t.x, t.y - 60, col, 5]);
            fxCall('ring', [t.x, t.y - 60, col, 130, 0.9, 26]);
            fxCall('flash', [0.85, '#ffffff']);
            fxCall('speedLines', [1.6]);
            fxCall('zoom', [0.14]);
          }
          this.ultStep++;
        }
      } else if (A.kind === 'ult_rengai') {
        if (f === 1) {
          this.x = clamp(t.x - dir * 68, RZ.WALL_PAD, battle.stageW - RZ.WALL_PAD);
          battle.applyHit(this, t, {
            type: 'ult', dmg: 30, hitstun: 60, blockstun: 20,
            kbX: 0, kbY: 0, guardBreak: true, color: col
          }, true);
          t.bindTimer = 70;
          this.ultGrab = t;
          fxCall('directionalShake', [dir, -0.2, 9]);
        }
        if (f > 4 && f % 8 === 0 && this.ultStep < 8) {
          const last = this.ultStep === 7;
          fxCall('burst', [t.x, t.y - 60, col, 16, { speed: 5.5 }]);
          // 炎牙连拳使用拳风；保持与原有每八帧一次的命中节拍相同。
          this.strikeTrail({name:'dashAttack',super:last,color:'#ffd08a'});
          sfx('impact');
          battle.applyHit(this, t, {
            type: 'ult', finisher: last,
            dmg: last ? 140 : A.dmg, hitstun: last ? 36 : 26, blockstun: 12,
            kbX: last ? 17 : 0.6, kbY: last ? -14 : 0, launch: last,
            guardBreak: true, color: col
          }, true);
          if (last) {
            fxCall('impact', [t.x, t.y - 55, col, 5]);
            fxCall('ring', [t.x, this.y - 50, col, 148, 0.75, 28]);
            fxCall('groundCrack', [t.x, t.y, col]);
            fxCall('flash', [0.85, '#ffffff']);
            fxCall('speedLines', [1.6]);
            fxCall('zoom', [0.14]);
          }
          this.ultStep++;
        }
      } else if (A.kind === 'ult_yalan') {
        const step = 9;
        if (f > 0 && f % step === 1 && this.ultStep < 9) {
          const last = this.ultStep === 8;
          // 九道咒印等距落下（旧版 ±140 随机：有时只中 7 道、有时 8 道，分布全凭运气）
          const px = clamp(t.x + (this.ultStep - 4) * 30 + (Math.random() - 0.5) * 16,
            RZ.WALL_PAD, battle.stageW - RZ.WALL_PAD);
          battle.spawnPillar(px, this, {
            type: 'ult', finisher: last, dmg: last ? 130 : A.dmg,
            hitstun: last ? 34 : 22, kbX: last ? 10 : 3,
            kbY: last ? -12 : -8, color: col
          }, col, 8, 150);
          if (last) {
            fxCall('flash', [0.8, col]);
            fxCall('speedLines', [1.6]);
            fxCall('zoom', [0.14]);
          }
          this.ultStep++;
        }
      } else if (A.kind === 'ult_zero') {
        if (f === 1) {
          fxCall('ring', [this.x, this.y - 4, col, 240, 0.18, 26]);
          fxCall('groundCrack', [this.x, this.y, col]);
          fxCall('directionalShake', [dir, -1, 12]);
        }
        const step = 16;
        if (f > 6 && f % step === 1 && this.ultStep < 4) {
          const last = this.ultStep === 3;
          // 四道天雷围绕目标铺开（旧版 ±300 随机，4 道平均只中 3.3 道）
          const px = clamp(t.x + (this.ultStep - 1.5) * 64 + (Math.random() - 0.5) * 24,
            RZ.WALL_PAD, battle.stageW - RZ.WALL_PAD);
          battle.spawnPillar(px, this, {
            type: 'ult', finisher: last, dmg: last ? 150 : A.dmg,
            hitstun: 30, kbX: last ? 15 : 4, kbY: last ? -13 : -10, color: col
          }, col, 6, 130);
          if (last) {
            fxCall('flash', [0.9, '#ffffff']);
            fxCall('speedLines', [1.8]);
            fxCall('zoom', [0.15]);
          }
          this.ultStep++;
        }
      }
    }

    /* ---------- 打击感分级 ---------- */
    impactFX(attacker, A, dmg, grade, blocked) {
      const col = A.color || attacker.char.color;
      const dir = Math.sign(A.vx || (this.x - attacker.x)) || attacker.facing;
      const hx = clamp(this.x - dir * 16, 0, attacker.battle.stageW);
      const hy = this.y - 39 * this.scale;
      const level = blocked ? 1 : grade;
      const slope = this.spikeFlag ? 1.45 : A.launch ? -1.1 : -.17;
      fxCall('impact', [hx, hy, col, level, dir > 0 ? slope : Math.PI - slope]);
      fxCall('directionalShake', [dir, (A.kbY || 0) < -9 ? -0.35 : -0.05,
        blocked ? 3 : grade <= 1 ? 4.5 : grade === 2 ? 8.5 : grade === 3 ? 10 : 14]);
      if (!blocked) {
        fxCall('zoom', [grade <= 1 ? 0.014 : grade === 2 ? 0.032 : grade === 3 ? 0.045 : 0.075]);
        fxCall('burst', [hx, hy, col, grade <= 1 ? 11 : grade === 2 ? 19 : 26,
          { speed: grade <= 1 ? 4.2 : grade === 2 ? 6.2 : 7.5 }]);
        const blade = attacker.char.weapon === 'twinblade' || attacker.char.weapon === 'claw';
        if (blade) fxCall('slash', [hx, hy, '#ffffff', dir === 1 ? 0.28 : Math.PI - 0.28,
          grade <= 1 ? 36 : grade === 2 ? 58 : 76, 7]);
        else fxCall('ring',[hx,hy,attacker.char.accent||col,grade<=1?20:35,.8,8]);
        if (!this.onGround && this.y < RZ.GROUND_Y - 48) {
          const angle = this.spikeFlag ? Math.PI / 2 : A.launch ? -1.2 : -0.4;
          if (blade) fxCall('slash', [hx, hy, col, dir > 0 ? angle : Math.PI - angle, grade >= 2 ? 88 : 48, 9]);
          else fxCall('burst',[hx,hy,col,grade>=2?12:7,{angle:dir>0?angle:Math.PI-angle,spread:.8,speed:5,smoke:false}]);
        } else if (grade >= 2 || A.launch || (A.kbY || 0) < -9) {
          fxCall('groundCrack', [this.x, this.y, col]);
          fxCall('dust', [this.x, this.y, grade >= 4 ? 14 : 8]);
        }
        const crit = grade >= 4 || A.finisher;
        const heavy = grade >= 2;
        const label = crit ? String(dmg) + '!!' : heavy ? String(dmg) + '!' : String(dmg);
        const color = crit ? '#fff36b' : heavy ? '#ffd45c' : '#ffffff';
        // 数字放到受击一侧，给招式接触点留出空白。
        const tx = clamp(this.x + dir * 73, 32, attacker.battle.stageW - 32);
        fxCall('text', [tx, this.y - 73 * this.scale, label, color, crit ? 31 : heavy ? 23 : 19, 30]);
        if (A.counter) fxCall('text', [this.x, this.y - 134, 'COUNTER', '#ff8a5c', 18, 30]);
        if (A.guardBreak && this.guardFlash > 0) fxCall('text', [this.x, this.y - 134, '破防', '#ff6b8a', 20, 32]);
      }
    }

    gradeOf(A, attacker, dmg) {
      if (A.finisher) return 4;
      if (A.type === 'ult') return 2;
      if (A.type === 'skill' || A.style || A.proj) {
        return dmg > 125 || (A.kbY || 0) < -10 ? 3 : 2;
      }
      if (A.type === 'attack') {
        return (A.super || A.guardBreak || A.launch || dmg > 105) ? 2 : 1;
      }
      return dmg > 105 ? 2 : 1;
    }

    /* ---------- 受击结算 ---------- */
    takeHit(A, attacker, battle, forceHit) {
      if (!this.alive || this.invuln > 0) return 'miss';
      if (this.state === 'ko') return 'miss';
      A = A || {};
      if (!attacker) return 'miss';
      this.lastDamage = 0;

      const diff = battle.difficulty;
      // 援护角色属于我方：不吃敌方难度倍率；命中收益（连击 / 回气 / 连段确认）统一记在玩家名下
      const friendly = !!(attacker.isPlayer || attacker.isAssist);
      const credit = (attacker.isAssist && battle.player) ? battle.player : attacker;
      const atkMul = friendly ? 1 : diff.enemyAtk * (attacker.rage ? 1.24 : 1);
      const defMul = 1 - (this.char.stats.def - 1) * 0.55;
      let dmg = (A.dmg || 10) * attacker.char.stats.atk * atkMul * defMul;
      // 爆气觉醒：攻击者增伤 / 受击者减伤
      if (attacker.awakenT > 0 && attacker.char.awaken) {
        const aw = attacker.char.awaken;
        dmg *= (aw.atk || 1.15);
        if (aw.airDmg && !attacker.onGround) dmg *= aw.airDmg;
        if (aw.skillDmg && (A.type === 'skill' || A.type === 'ult')) dmg *= aw.skillDmg;
      }
      if (this.awakenT > 0 && this.char.awaken && this.char.awaken.takenMul) dmg *= this.char.awaken.takenMul;
      // 专属被动：凛「霜羽轻盈」空中增伤；炎牙「熔核不屈」减伤
      if (attacker.char.passive && attacker.char.passive.airDmg && !attacker.onGround) dmg *= attacker.char.passive.airDmg;
      if (this.char.passive && this.char.passive.takenMul) dmg *= this.char.passive.takenMul;
      // 连段补正：同一套连段里第 3 击起每击 -4%（下限 55%），避免一套无限连直接带走
      const comboN = credit.comboCount || 0;
      if (comboN >= 2) dmg *= Math.max(0.55, 1 - (comboN - 1) * 0.04);
      // 破招（COUNTER）：在对手出招起手（前摇）阶段将其打断，伤害 ×1.18、硬直 +6 帧、顿帧更重
      const counterHit = (this.state === 'attack' || this.state === 'skill') && !!this.currentAction &&
        this.stateFrame < this.currentAction.startup + 2;
      if (counterHit) dmg *= 1.18;
      dmg = Math.max(4, Math.round(dmg));

      const facingAttacker = A.dir && A.vx ? A.dir !== this.facing : (attacker.x - this.x) * this.facing >= -14;
      const blocked = !forceHit && !A.guardBreak && !A.unblockable && this.state === 'guard' && facingAttacker;

      if (blocked) {
        // 完美防御：刚按下防御的 8 帧内挡住攻击（且不是连点防御），不扣血、回气并震退近身敌人
        if (this.input && this.guardHeld <= 7 + ((this.char.passive && this.char.passive.parryBonus) || 0) && this.guardRest <= 0) {
          const haste = this.char.passive && this.char.passive.parryHaste || 0;
          if (haste) for (const k of Object.keys(this.cds)) this.cds[k] = Math.max(0, this.cds[k] - haste);
          this.guardFlash = 16;
          this.guardTimer = 6;
          this.pushWindow = 0;
          this.guardHeld = 99;
          this.hitSquashMax = 6;
          this.hitSquash = 6;
          this.qi = clamp(this.qi + 12, 0, 100);
          this.guardGauge = Math.min(this.maxGuard(), (this.guardGauge == null ? this.maxGuard() : this.guardGauge) + 18);
          vibe('medium');
          this.vx = (A.dir || attacker.facing) * 1.2;
          battle.hitstop = Math.max(battle.hitstop, 8);
          battle.stats.parries = (battle.stats.parries || 0) + 1;
          const px = this.x + this.facing * 28, py = this.y - 62;
          fxCall('impact', [px, py, '#bff6ff', 3]);
          fxCall('ring', [px, py, '#ffffff', 40, 1.0, 16]);
          fxCall('ring', [px, py, this.char.color, 66, 0.45, 22]);
          fxCall('burst', [px, py, '#d9fbff', 18, { speed: 5.4 }]);
          fxCall('flash', [0.2, '#bff6ff']);
          fxCall('directionalShake', [this.facing, -0.1, 7]);
          fxCall('text', [this.x, this.y - 134, '完美防御', '#ffe680', 24, 42]);
          fxCall('text', [this.x, this.y - 96, 'PARRY', '#9fe8ff', 13, 34]);
          sfx('parry');
          // 震退近身攻击者（投射物 / 雷柱 / 冲击波只弹开，不隔空震退施法者）
          const aA = attacker.currentAction || {};
          const melee = attacker.isPlayer && !battle.duel ? false : (aA.type === 'attack' ||
            ['dash_slash', 'charge_punch', 'uppercut', 'shield_charge', 'shield_bash', 'backstep_bomb', 'chain'].indexOf(aA.kind) >= 0);
          if (melee && attacker.alive && Math.abs(attacker.x - this.x) < 190) {
            attacker.currentAction = null;
            attacker.state = 'stun';
            attacker.stateFrame = 0;
            attacker.stunTimer = attacker.char.boss ? 24 : 34;
            attacker.armor = 0;
            attacker.bindTimer = 0;
            attacker.aiCombo = 0;
            attacker.aiTimer = 0;
            attacker.hitFlash = 4;
            attacker.vx = this.facing * (attacker.char.boss ? 2.2 : 3.4);
            attacker.vy = Math.min(attacker.vy, 0);
            fxCall('burst', [attacker.x, attacker.y - 60, '#fff3c4', 10, { speed: 4 }]);
          }
          return 'parry';
        }
        const bd = Math.max(2, Math.round(dmg * 0.14));
        this.lastDamage = bd;
        this.guardHeld = 99;
        this.hp = Math.max(0, this.hp - bd);
        this.qi = clamp(this.qi + 5, 0, 100);
        // 防御槽：格挡消耗（重击 / 技能磨得更快；零的被动「镇界之盾」减耗 35%），磨空即「破防」长硬直
        const gmax = this.maxGuard();
        const gdmg = dmg * (attacker.char.passive && attacker.char.passive.guardPressure || 1) * ((this.char.passive && this.char.passive.guardDmg) || 1);
        this.guardGauge = Math.max(0, (this.guardGauge == null ? gmax : this.guardGauge) - (gdmg * 0.5 + 4));
        if (this.guardGauge <= 0 && this.hp > 0) {
          this.guardGauge = gmax;
          this.guardFlash = 0; this.guardTimer = 0; this.guardHeld = 0;
          this.state = 'stun'; this.stateFrame = 0; this.stunTimer = 55;
          this.currentAction = null; this.armor = 0;
          this.vx = (A.dir || attacker.facing) * 5.5; this.vy = -3.4; this.onGround = false;
          battle.hitstop = Math.max(battle.hitstop, 8);
          fxCall('ring', [this.x, this.y - 60, '#ffd45c', 66, 0.9, 18]);
          fxCall('ring', [this.x, this.y - 60, '#ffffff', 36, 1.3, 12]);
          fxCall('burst', [this.x, this.y - 60, '#ffe9b0', 16, { speed: 5 }]);
          fxCall('directionalShake', [this.facing, -0.2, 6]);
          fxCall('text', [this.x, this.y - 130, '破防', '#ffd45c', 26, 44]);
          fxCall('text', [this.x, this.y - 96, 'GUARD BREAK', '#ffb4b4', 13, 34]);
          sfx('impact');
          if (this.isPlayer) vibe('heavy');
          return 'break';
        }
        this.guardFlash = 12;
        this.guardTimer = 7;
        this.pushWindow = 12;
        this.hitSquashMax = 4;
        this.hitSquash = 4;
        this.vx = (A.dir || attacker.facing) * Math.min(3.4, (A.kbX || 4) * 0.28);
        battle.hitstop = Math.max(battle.hitstop, 2);
        fxCall('burst', [this.x + this.facing * 26, this.y - 62, '#b8f3ff', 10, { speed: 3.5 }]);
        fxCall('ring', [this.x + this.facing * 26, this.y - 62, '#9fe8ff', 26, 0.8, 12]);
        fxCall('text', [this.x, this.y - 110, 'GUARD', '#9fe8ff', 17, 24]);
        sfx('block');
        if (this.input) vibe('light');
        // 敌人防反：成功格挡近身攻击后按难度概率反击（投射物 / 雷柱 / 换人冲击不触发，且带冷却）
        if (!this.input && !this.isAssist && this.hp > 0 && this._counterCd <= 0 && attacker &&
            (A.type === 'attack' || !A.type) && !A.tagIn) {
          const tech = battle.difficulty && battle.difficulty.aiTech;
          const cRate = tech ? (tech.counter || 0) : 0;
          if (cRate > 0 && Math.random() < cRate) {
            this._counterQueued = 9;
            this._counterCd = 160;
          }
        }
        if (this.hp <= 0) this.die(attacker, battle);
        return 'block';
      }

      // 霸体
      if (!forceHit && this.armor > 0 && !A.guardBreak && !A.ignoreArmor && !A.unblockable && (A.kbY || 0) > -12) {
        this.armor--;
        this.lastDamage = dmg;
        this.hp = Math.max(0, this.hp - dmg);
        this.hitFlash = 6;
        this.hitSquashMax = 5;
        this.hitSquash = 5;
        this.qi = clamp(this.qi + 4, 0, 100);
        credit.qi = clamp(credit.qi + 5, 0, 100);
        battle.hitstop = Math.max(battle.hitstop, 3);
        fxCall('burst', [this.x, this.y - 62, '#ffcf70', 10, { speed: 3.8 }]);
        fxCall('text', [this.x, this.y - 106, String(dmg), '#ffcf70', 20, 28]);
        sfx('punch');
        vibe('light');
        if (this.hp <= 0) this.die(attacker, battle);
        return 'armor';
      }

      const grade = this.gradeOf(A, attacker, dmg);
      // 浮空追击：受击瞬间已在空中 → 计入浮空连；越追硬直越短、重力越大，连段自然落地
      const wasAir = !this.onGround;
      const juggle = wasAir ? (this.airHitCount = (this.airHitCount || 0) + 1) : (this.airHitCount = 0);
      const prevAir = !!(battle.combo && battle.combo.owner === credit && battle.combo.life > 0 && battle.combo.air);

      this.pushWindow = 0;
      this.lastDamage = dmg;
      if (A.type === 'ult') this.ultHitLock = Math.max(this.ultHitLock || 0, 36);
      this.hp = Math.max(0, this.hp - dmg);
      this.currentAction = null;
      this.armor = 0;
      const repeat = this.lastImpactSource === credit && battle.time - this.lastImpactTime <= 6;
      this.lastImpactSource = credit;
      this.lastImpactTime = battle.time;
      this.preciseLanding=false;
      this.hitGrade = grade;
      this.hitFlash = repeat ? 2 : grade >= 3 ? 6 : 4;
      this.hitSquashMax = grade >= 4 ? 11 : grade >= 3 ? 9 : grade >= 2 ? 8 : 5;
      this.hitSquash = this.hitSquashMax;
      this.qi = clamp(this.qi + 5, 0, 100);
      credit.qi = clamp(credit.qi + (A.type === 'ult' ? 0 : 7) * (credit.awakenT > 0 ? 1.3 : 1) *
        ((credit.char.passive && credit.char.passive.qiGain) || 1), 0, 100);
      credit.comboCount++;
      credit.comboTimer = 100;
      if (A === attacker.currentAction) {
        if (!A.connected) A.impactFrame = attacker.stateFrame;
        A.connected = true;
        if (A.jumpCancel && !A.chaseTarget) A.chaseTarget = this;
      }
      credit.hitConfirmed = true;
      credit.lastHitFrame = battle.time;
      battle.combo = { owner: credit, target: this, count: credit.comboCount, life: 100, air: prevAir || wasAir };
      battle.stats.maxCombo = Math.max(battle.stats.maxCombo, credit.comboCount);
      // 连段试炼：记录命中用于目标判定（上挑标记 / 空中追击 / 下劈 / 投技 / 奥义 / 连击数）
      if (battle.trial && credit === battle.player) {
        if (A.name === 'launcher') credit.trialLauncher = true;
        if (A.type === 'ult') battle.markTrial('ultHit');
        if (A.name === 'dive') battle.markTrial('diveHit');
        if (A.name === 'throw') battle.markTrial('throwHit');
        if (credit.trialLauncher && wasAir && A.type === 'attack' && A.name !== 'launcher') battle.markTrial('launcherAir');
        if (credit.comboCount >= 5) battle.markTrial('combo5');
        if (credit.comboCount >= 8) battle.markTrial('combo8');
      }

      const trait = attacker.char.passive || {};
      const airLink = wasAir && !attacker.onGround && (A.name === 'airLight1' || A.name === 'airLight2');
      if (airLink && trait.dashReset && A.name === 'airLight2') {
        attacker.dashCd = 0;
        attacker.airDashLeft = Math.max(1, attacker.airDashLeft);
      }
      // 同一次施法的多枚弹体共用一次返气。
      if (A.refund && A.refund.amount) {
        attacker.qi = Math.min(100, attacker.qi + A.refund.amount);
        A.refund.amount = 0;
      }
      if (trait.chainQi && credit.comboCount % 3 === 0 && A.type !== 'ult')
        credit.qi = Math.min(100, credit.qi + trait.chainQi);
      const w = this.char.stats.weight;
      const kbX = A.kbX || 4, kbY = -Math.abs(A.kbY || 0);
      this.vx = (A.dir || attacker.facing) * kbX / w;
      this.vy = kbY / w;
      // 前两次空中轻击共同减速，保留相对高度与惯性。连续追击仍受重力递增限制。
      if (airLink && juggle <= 3) {
        const lift = trait.airLift || 0;
        attacker.vy = clamp(attacker.vy * .55, -7 - lift, -2 - lift);
        this.vy = attacker.vy - 1 + clamp((attacker.y - this.y) * .07, -3, 3);
        attacker.vx = clamp(this.vx + (this.x - attacker.x - attacker.facing * 85) * .06, -7, 7);
      }
      this.onGround = kbY === 0 && this.onGround;
      this.state = A.stun ? 'stun' : 'hit';
      this.stateFrame = 0;
      // 下段扫倒：直接进入倒地。倒地帧本身只有约 30 帧，但会补一次低空抛起。
      if (A.knockdown) {
        this.state = 'down';
        this.stunTimer = 0;
        this.onGround = false;
        this.vy = Math.min(this.vy, -5.6);
        this.stateFrame = 0;
        this.airHitCount = 0;
        this.juggleGrav = 1;
      } else {
        // 眩晕（如镇界击）：在基础硬直之上额外延长，名副其实的「长时间眩晕」
        let stunFrames = A.stun ? Math.max(A.hitstun || 18, 56) + 14 : (A.hitstun || 18);
        if (counterHit) stunFrames += 6;
        // 浮空递减：每多追一次硬直 ×0.88（下限 0.55），重力 ×1.18（上限 2.2）
        const airDecay = wasAir ? Math.max(0.55, 1 - 0.12 * juggle) : 1;
        // 地面连段递减：同一套连段第 4 击起每击硬直 -5%（下限 0.70），轻击压制不再无限循环
        const groundDecay = wasAir ? 1 : Math.max(0.70, 1 - 0.05 * Math.max(0, (credit.comboCount || 1) - 3));
        this.stunTimer = Math.max(8, Math.round(stunFrames * (this.rage ? 0.85 : 1) * airDecay * groundDecay));
        this.lastHitStun = this.stunTimer;
        this.juggleGrav = wasAir ? Math.min(2.2, 1 + 0.18 * juggle) : 1;
      }
      // 击飞翻转：被上挑 / 击飞 / 重击打飞时空中翻腾（落地、砸落、受身即停）
      if (!A.knockdown && !this.onGround && (A.launch || Math.abs(kbY) >= 9.5)) {
        this.spinT = Math.max(this.spinT || 0, Math.abs(kbY) >= 11 ? 18 : 12);
        this.spinAngle = 0;
      }
      // 砸落（下劈）：把空中目标直接砸向地面，落地触发弹地
      if (A.spike || (trait.airSpike && wasAir && (A.name === 'airHeavy' || A.name === 'airLight3'))) {
        this.vy = Math.max(this.vy, 14);
        this.vx *= 0.4;
        this.onGround = false;
        this.spikeFlag = true;
        this.juggleGrav = 1;
      }
      this.dashTimer = 0;
      this.chainStep = 0;
      this.hitWallCd = 0;

      // 60 Hz。多段招式只在起手和收尾给足停顿，避免每颗弹都卡住整场。
      const hs = (A.finisher ? 13 : A.type === 'ult' ? 3 :
        repeat && (A.type === 'skill' || A.style || A.proj) && !A.launch && !A.spike ? 1 :
        A.jumpCancel ? 4 : A.spike || this.spikeFlag ? 6 :
        A.rushDistance ? 6 : A.name === 'light3' || A.name === 'airLight3' ? 5 :
        A.type === 'skill' || A.style || A.proj ? (grade >= 3 ? 6 : 4) :
        grade >= 2 ? 4 : airLink ? 1 : 2) + (counterHit ? 2 : 0);
      battle.hitstop = Math.max(battle.hitstop, hs);
      // 终结一击的顿帧延伸：给一个极短的慢动作收束，强化「打在肉上」的重量感
      if (A.finisher || grade >= 4) battle.slowMo = Math.max(battle.slowMo || 0, 9);

      this.impactFX(attacker, A, dmg, repeat && hs <= 3 ? 1 : grade, false);
      sfx(grade >= 3 ? 'impact' : (A.sfx || 'hit'));
      if (this.hp > 0) {
        if (grade >= 2 || counterHit) vibe(grade >= 3 || A.jumpCancel || this.spikeFlag ? 'heavy' : 'medium');
        else if (credit.comboCount === 1 || airLink) vibe('light');
      }
      if (counterHit) {
        if (battle && battle.stats) battle.stats.counters = (battle.stats.counters || 0) + 1;
        fxCall('text', [this.x, this.y - 140, '破招', '#fff2a8', 24, 36]);
        fxCall('flash', [0.20, '#fff2c4']);
        fxCall('directionalShake', [attacker.facing, -0.2, 7]);
        fxCall('ring', [this.x, this.y - 64, '#ffe9a8', 44, 0.6, 14]);
      }

      if (this.hp <= 0) this.die(attacker, battle);
      return 'hit';
    }

    die(attacker, battle) {
      if (this.dead) return;
      // 连段试炼木桩：不会倒下，体力回满继续挨打
      if (this.trialDummy) {
        this.hp = this.maxHp;
        this.state = 'idle';
        this.stateFrame = 0;
        this.vx = 0; this.vy = 0; this.y = RZ.GROUND_Y; this.onGround = true;
        return;
      }
      this.hp = 0;
      this.awakenT = 0;
      this.dead = true;
      this.spinT = 0; this.spinAngle = 0;
      this.state = 'ko';
      this.stateFrame = 0;
      this.currentAction = null;
      this.vy = -9.0;
      this.vx = attacker ? attacker.facing * 7.5 : this.vx;
      fxCall('impact', [this.x, this.y - 60, this.char.color, 5]);
      fxCall('burst', [this.x, this.y - 60, this.char.color, 38, { speed: 8 }]);
      fxCall('ring', [this.x, this.y - 60, '#ffffff', 90, 0.9, 26]);
      fxCall('groundCrack', [this.x, RZ.GROUND_Y, this.char.color]);
      fxCall('dust', [this.x, RZ.GROUND_Y, 16]);
      fxCall('flash', [0.85, '#ffffff']);
      fxCall('speedLines', [1.8]);
      fxCall('zoom', [0.18]);
      fxCall('directionalShake', [attacker ? attacker.facing : this.facing, -0.4, 16]);
      battle.koFlash = 20;
      battle.koZoomTarget = 1.22;
      // 镜头短暂偏向被击倒者，再回到玩家身上
      battle.koFocusX = this.x;
      battle.koFocusT = 28;
      vibe('heavy');
      sfx('ko');
      battle.onFighterKO(this);
    }

    /* ---------- 物理 ---------- */
    physics(battle) {
      const s = this.char.stats;
      const oldY=this.y;
      this.x += this.vx;
      this.y += this.vy;
      // 落脚点扫过台面时吸附。上升、主动下穿或脚已在台面下方均不碰撞。
      const ledge = battle.platformAt && battle.platformAt(this.x,oldY);
      const floor = ledge && oldY <= ledge.y && this.vy >= 0 ? ledge.y : RZ.GROUND_Y;
      if (!this.onGround) this.vy = Math.min(RZ.MAX_FALL, this.vy + RZ.GRAVITY * (this.juggleGrav || 1));

      this.floorGap = Math.max(0, floor - this.y);
      if (this.y >= floor) {
        const wasAir = !this.onGround;
        const hardFall = this.vy > 10;
        this.y = floor;
        this.vy = 0;
        this.onGround = true;
        if (wasAir) {
          this.preciseLanding=false;
          this.airDashLeft = s.airDash || 0;
          this.airChain = 0;
          this.airTechUsed = false;
          this.techRolled = false;
          this.airStunFrames = 0;
          // 落地压缩缓冲：重摔更明显（短暂下压 + 横向展开，由 poseOf 读取）
          this.landSquash = Math.max(this.landSquash || 0, hardFall ? 8 : 5);
          this.spinT = 0; this.spinAngle = 0;
          const inHit = this.state === 'hit' || this.state === 'stun';
          // 落地弹地（仅非玩家）：被下劈砸落、或浮空连中硬直未消时重重砸地 → 弹起一次可继续追打
          if (inHit && hardFall && (!this.isPlayer || battle.duel) && !this.bouncedOnce && (this.spikeFlag || this.stunTimer > 0)) {
            this.bouncedOnce = true;
            this.spikeFlag = false;
            this.airHitCount = Math.max(1, this.airHitCount || 0);
            this.juggleGrav = 1;
            this.y = floor - 1;
            this.vy = -7.6;
            this.onGround = false;
            this.vx *= 0.55;
            this.state = 'hit';
            this.stateFrame = 0;
            this.stunTimer = Math.max(this.stunTimer, 30);
            battle.hitstop = Math.max(battle.hitstop, 4);
            fxCall('ring', [this.x, floor - 6, '#ffe9b0', 56, 0.7, 16]);
            fxCall('ring', [this.x, floor - 6, '#ffffff', 32, 0.95, 12]);
            fxCall('dust', [this.x, floor, 10]);
            fxCall('groundCrack', [this.x, floor, '#ffd27a']);
            fxCall('directionalShake', [this.facing, -1, 6]);
            fxCall('text', [this.x, floor - 132, '弹地', '#ffd27a', 19, 30]);
            sfx('impact');
            vibe('light');
          } else if (hardFall && inHit) {
            this.state = 'down'; this.stateFrame = 0; this.stunTimer = 0;
            this.spikeFlag = false; this.bouncedOnce = false;
            this.airHitCount = 0; this.juggleGrav = 1;
            fxCall('burst', [this.x, this.y - 2, '#cccccc', 12, { speed: 3.4, lift: 1 }]);
            fxCall('dust', [this.x, floor, 9]);
            fxCall('groundCrack', [this.x, floor, '#aab4c8']);
            fxCall('directionalShake', [this.facing, -1, 5]);
            sfx('impact');
          } else {
            this.airHitCount = 0; this.juggleGrav = 1;
            this.spikeFlag = false; this.bouncedOnce = false;
            if (this.state === 'jump') {
              fxCall('burst', [this.x, this.y - 2, this.char.accent, 5, { speed: 2, lift: 0.5 }]);
              fxCall('dust', [this.x, floor, 4]);
            }
          }
        }
      } else {
        if (this.onGround && this.canTurn && !this.currentAction) {
          this.state = 'jump';
          this.stateFrame = 0;
        }
        this.onGround = false;
      }

      const lo = RZ.WALL_PAD, hi = battle.stageW - RZ.WALL_PAD;
      if ((this.x < lo || this.x > hi) && this.alive) {
        const left = this.x < lo;
        const wallX = left ? lo : hi;
        const outSpeed = this.vx * (left ? -1 : 1);
        const knocked = (this.state === 'hit' || this.state === 'stun') && !this.onGround;
        if (knocked && outSpeed > 8.2 && this.hitWallCd <= 0) {
          // 撞墙反弹：被强击飞撞到场地边缘时弹回，并补一段硬直，可继续追打连段
          this.hitWallCd = 45;
          this.x = left ? lo + 8 : hi - 8;
          this.vx = (left ? 1 : -1) * Math.max(4.8, outSpeed * 0.42);
          this.vy = Math.min(this.vy, -7.6);
          this.onGround = false;
          this.state = 'hit';
          this.stateFrame = 0;
          this.stunTimer = Math.max(this.stunTimer, 26);
          battle.hitstop = Math.max(battle.hitstop, 5);
          fxCall('impact', [wallX, this.y - 62, '#e6f4ff', 4]);
          fxCall('ring', [wallX, this.y - 62, '#ffffff', 48, 0.78, 16]);
          fxCall('ring', [wallX, this.y - 62, '#9fdcff', 76, 0.42, 20]);
          fxCall('burst', [wallX, this.y - 62, '#dff2ff', 18, { speed: 5.4 }]);
          fxCall('directionalShake', [left ? -1 : 1, -0.2, 9]);
          fxCall('text', [this.x, this.y - 124, '撞墙', '#bff2ff', 19, 30]);
          sfx('impact');
          vibe('medium');
        } else {
          this.x = clamp(this.x, lo, hi);
        }
      }
      if (this.onGround && (this.state === 'hit' || this.state === 'stun')) {
        this.vx *= 0.80;
      }
    }
  }

  RZ.Fighter = Fighter;
  RZ.overlap = overlap;
  RZ.bodyBox = bodyBox;
  RZ.attackBox = attackBox;
})(window.RZ);
