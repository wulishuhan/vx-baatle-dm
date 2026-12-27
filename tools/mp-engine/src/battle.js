/* ============================================================
   界痕·零式 / RIFT ZERO — 战斗场景
   镜头 / 波次 / 飞行物 / 雷柱 / 打击结算 / 电影化演出 / HUD
   ============================================================ */
window.RZ = window.RZ || {};

(function (RZ) {
  'use strict';

  const W = 1280, H = 720;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const Art = RZ.Art, FX = RZ.FX;

  function fxCall(name, args) {
    const fn = RZ.FX && RZ.FX[name];
    if (typeof fn === 'function') fn.apply(RZ.FX, args);
  }
  function fxGet(name, fallback) {
    const fn = RZ.FX && RZ.FX[name];
    return typeof fn === 'function' ? fn() : fallback;
  }
  function sfx(name) {
    if (RZ.Audio && RZ.Audio.play) RZ.Audio.play(name);
  }
  // 中文按字折行（对白用）：按字符贪心测量换行
  function wrapText(ctx, text, maxW) {
    const out = [];
    let cur = '';
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '\n') { out.push(cur); cur = ''; continue; }
      const test = cur + ch;
      if (cur.length && ctx.measureText(test).width > maxW) { out.push(cur); cur = ch; } else cur = test;
    }
    if (cur.length) out.push(cur);
    return out;
  }

  class Battle {
    constructor(game, charId, stageIndex, diff, carryHpRatio, totalScore, assistId, trial, duel) {
      this.duel = duel;
      this.game = game;
      this.stageIndex = stageIndex;
      this.stage = RZ.STAGES[stageIndex];
      this.difficulty = diff;
      this.trial = !!trial;             // 连段试炼：单木桩自由练习 + 目标清单，不计分不设失败
      this.stageW = 1800;
      this.char = RZ.getCharacter(charId);
      // 援护队友：默认取下一名刻印者；不能与主战角色重复
      const ri = RZ.ROSTER.indexOf(this.char);
      let ac = assistId ? RZ.getCharacter(assistId) : RZ.ROSTER[(ri + 1) % RZ.ROSTER.length];
      if (!ac || ac.id === this.char.id) ac = RZ.ROSTER.find(c => c.id !== this.char.id) || this.char;
      this.assistChar = ac;
      this.assist = null;
      this.assistCd = 0;
      this.assistCdMax = RZ.ASSIST_CD || 780;
      // 换人 · 协战：3 人小队（主战 + 援护搭档 + 第三名刻印者），各自持有体力池，气槽共享
      const third = RZ.ROSTER.find(c => c.id !== this.char.id && c.id !== ac.id) || ac;
      this.team = [this.char, ac, third];
      this.teamIdx = 0;
      this.tagCd = 0;
      this.tagCdMax = RZ.TAG_CD || 300;
      // 试炼目标状态
      this.trialState = this.trial ? { done: {}, all: false, count: 0, total: (RZ.TRIAL_ITEMS || []).length } : null;
      this.totalScore = totalScore || 0;
      this.carryHpRatio = carryHpRatio == null ? 1 : carryHpRatio;

      this.player = new RZ.Fighter(this.char, true, 560, 1, this, { hpMul: 1 });
      this.player.hp = Math.max(1, Math.round(this.player.maxHp * this.carryHpRatio));
      this.teamHp = [this.player.hp, Math.round(ac.stats.hp), Math.round(third.stats.hp)];
      this.enemies = [];
      this.projectiles = [];
      this.pendingShots = [];
      this.pillars = [];
      this.waveIndex = -1;
      this.state = 'intro';
      this.stateTimer = 0;
      this.time = 0;
      this.hitstop = 0;
      this.ultFreeze = 0;
      this.slowAcc = 0;
      this.camX = 0;
      this.camCX = this.player.x;   // 镜头中心（平滑值）；camX 由中心与缩放推导，避免缩放时画面横跳
      // 镜头基准为拉远取景（<1）：默认能看到更大范围的双人战斗画面，参考《死神vs火影》
      this.viewZoom = this.camZoom = 0.86;
      this.camZoomTarget = 0.86;
      this.viewPadX = 0;            // 宽屏手机：世界画面向 16:9 安全框两侧多渲染的逻辑宽度（每侧）
      this.ultZoomTarget = 1;
      this.koZoomTarget = 1;
      this.koFocusX = null;         // KO 瞬间短暂偏向被击倒者
      this.koFocusT = 0;
      this.slowMo = 0;
      this.ultDark = 0;
      this.ultTitle = null;
      this.ultBanner = null;
      this.koFlash = 0;
      // 开场横幅在「开战」判定（68 帧）前后淡出，避免战斗开始后黑带仍长时间压着画面
      // 剧情对白：每关开场先播一段可跳过的对白（试炼场不播）
      this.dialogue = null;
      if (!duel) this.initDialogue();
      this.banner = this.dialogue ? null : this.trial
        ? { text: 'TRIAL · 连段试炼', sub: '按右侧清单完成目标 · 木桩不还手 · 气槽自动回复', life: 96, max: 96 }
        : { text: 'STAGE ' + this.stage.id + ' · ' + this.stage.name,
            sub: this.stage.intro, life: 88, max: 88 };
      this.toast = null;
      this.tips = [];
      this.combo = null;
      this.lastSpeedCombo = 0;
      this.stats = { damageTaken: 0, maxCombo: 0, kos: 0, time: 0, parries: 0, assists: 0, tags: 0, counters: 0, bossPhases: 0 };
      this.hudPlayerHp = this.player.hp;
      this.hudDelayHp = this.player.hp;
      this.hudLowFlash = 0;
      this.result = null;
      this.koText = null;

      if (duel) this.banner = null;
      else if (this.trial) this.spawnTrial();
      else this.spawnWave(0);
      if (RZ.Audio && RZ.Audio.setBgm) RZ.Audio.setBgm(this.stage.bgm);
    }

    /* ---------------- 剧情对白（开场过场 · 可跳过） ---------------- */
    initDialogue() {
      if (this.trial) return;
      const st = RZ.STORY && RZ.STORY[this.stage.id];
      if (!st || !st.pre || !st.pre.length) return;
      this.dialogue = { lines: st.pre, idx: 0, chars: 0, _wrap: null };
    }

    skipDialogue() {
      if (!this.dialogue) return false;
      this.dialogue = null;
      this.stateTimer = 0;
      this.banner = this.trial ? null
        : { text: 'STAGE ' + this.stage.id + ' · ' + this.stage.name, sub: this.stage.name, life: 64, max: 64 };
      return true;
    }

    resolveSpeaker(who) {
      if (!who || who === 'narr') return null;
      if (who === 'player') return (this.player && this.player.char) || this.char;
      const r = RZ.ROSTER.find(c => c.id === who);
      if (r) return r;
      try { return RZ.makeEnemy(who); } catch (e) { return null; }
    }

    updateDialogue() {
      const d = this.dialogue;
      if (!d) return;
      const I = RZ.Input;
      const line = d.lines[d.idx] || {};
      const text = line.text || '';
      if (d.chars < text.length) d.chars = Math.min(text.length, d.chars + 1.15);
      const keys = ['light', 'heavy', 'up', 'down', 'left', 'right', 'dash', 'guard',
        'skill1', 'skill2', 'skill3', 'ult', 'assist', 'awaken', 'tag', 'confirm'];
      let confirm = false;
      if (I) {
        for (let i = 0; i < keys.length; i++) if (I.pressed(keys[i])) { confirm = true; break; }
      }
      if (!confirm) return;
      if (d.chars < text.length) { d.chars = text.length; return; }   // 第一次按键：补全整句
      d.idx++;
      d.chars = 0;
      d._wrap = null;
      if (d.idx >= d.lines.length) {
        this.dialogue = null;
        this.stateTimer = 0;
        this.banner = this.trial ? null
          : { text: 'STAGE ' + this.stage.id + ' · ' + this.stage.name, sub: this.stage.name, life: 64, max: 64 };
        if (I) keys.forEach(a => { if (I.pressed(a) || I.buffered(a, 2)) I.consume(a); });
      } else {
        sfx('ui');
      }
    }

    drawDialogue(ctx, t) {
      const d = this.dialogue;
      if (!d) return;
      const line = d.lines[d.idx] || {};
      const sp = this.resolveSpeaker(line.who);
      const col = sp ? (sp.color || '#5fe2ff') : '#9fb8d8';
      const padX = Math.max(0, this.viewPadX || 0);
      const x0 = -padX, vw = W + padX * 2;
      const pH = 178, py = H - pH;
      ctx.save();
      ctx.fillStyle = 'rgba(3,6,14,0.36)'; ctx.fillRect(x0, 0, vw, H);
      const bg = ctx.createLinearGradient(0, py - 26, 0, H);
      bg.addColorStop(0, 'rgba(4,7,16,0)');
      bg.addColorStop(0.22, 'rgba(5,9,20,0.88)');
      bg.addColorStop(1, 'rgba(3,6,13,0.98)');
      ctx.fillStyle = bg; ctx.fillRect(x0, py - 26, vw, pH + 26);
      ctx.fillStyle = col; ctx.fillRect(x0, py, vw, 2);
      ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fillRect(x0, py + 2, vw, 1);
      const px = 46, psz = 128, pyy = py + 22;
      if (sp) {
        ctx.save();
        ctx.fillStyle = 'rgba(8,14,28,0.9)'; ctx.fillRect(px - 3, pyy - 3, psz + 6, psz + 6);
        ctx.beginPath(); ctx.rect(px, pyy, psz, psz); ctx.clip();
        Art.drawPortrait(ctx, sp, px, pyy, psz, psz, t, {});
        ctx.restore();
        ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.strokeRect(px - 1, pyy - 1, psz + 2, psz + 2);
      } else {
        ctx.save();
        ctx.translate(px + psz / 2, pyy + psz / 2);
        ctx.rotate(Math.PI / 4);
        ctx.strokeStyle = 'rgba(160,190,230,0.55)'; ctx.lineWidth = 2;
        ctx.strokeRect(-28, -28, 56, 56);
        ctx.restore();
      }
      const nameTxt = sp ? sp.name : '旁白';
      ctx.font = '900 22px "Microsoft YaHei", "PingFang SC", sans-serif';
      const nw = ctx.measureText(nameTxt).width + 34;
      const nx = px + psz + 26, ny = py + 16;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(nx, ny); ctx.lineTo(nx + nw, ny); ctx.lineTo(nx + nw - 10, ny + 34); ctx.lineTo(nx, ny + 34);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#06101c';
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(nameTxt, nx + 14, ny + 18);
      const tx = nx, tw = W - tx - 52;
      ctx.font = '600 23px "Microsoft YaHei", "PingFang SC", sans-serif';
      const wrapped = (d._wrap && d._wrap.idx === d.idx)
        ? d._wrap.lines : (d._wrap = { idx: d.idx, lines: wrapText(ctx, line.text || '', tw) }).lines;
      ctx.fillStyle = '#eef5ff'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      let remain = Math.floor(d.chars);
      for (let i = 0; i < wrapped.length && i < 3; i++) {
        const s = wrapped[i];
        if (remain > 0) {
          const seg = remain >= s.length ? s : s.slice(0, remain);
          ctx.fillText(seg, tx, ny + 50 + i * 33);
        }
        remain -= s.length;
        if (remain <= 0) break;
      }
      const full = (line.text || '').length;
      ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
      ctx.font = '700 13px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.fillStyle = 'rgba(170,200,235,0.72)';
      ctx.fillText((d.idx + 1) + ' / ' + d.lines.length, W - 40, H - 16);
      if (d.chars >= full) {
        const bob = Math.sin(t * 0.12) * 3;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(W - 110, H - 27 + bob); ctx.lineTo(W - 98, H - 27 + bob); ctx.lineTo(W - 104, H - 18 + bob);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(220,236,255,0.86)';
        ctx.fillText((RZ.MP || RZ.TOUCH) ? '点任意操作键继续' : '按 攻击 / 跳跃 继续', W - 120, H - 16);
      }
      ctx.restore();
    }

    nearestEnemy(f) {
      if (this.duel && f === this.enemies[0]) return this.player.alive ? this.player : null;
      let best = null, bd = 1e9;
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (!e.alive) continue;
        const d = Math.abs(e.x - f.x);
        if (d < bd) { bd = d; best = e; }
      }
      return best;
    }

    // 是否已有别的敌人在玩家近身出招/突进：多敌人时轮流进攻，避免叠在一起同时出招
    allyAttacking(self, range) {
      const p = this.player;
      const r = range || 240;
      for (let i = 0; i < this.enemies.length; i++) {
        const o = this.enemies[i];
        if (o === self || !o.alive) continue;
        const busy = o.state === 'attack' || o.state === 'skill' || (o.state === 'run' && o.dashTimer > 0);
        if (busy && Math.abs(o.x - p.x) < r) return true;
      }
      return false;
    }

    spawnWave(idx) {
      this.waveIndex = idx;
      const w = this.stage.waves[idx];
      if (!w) return;
      this.enemies = [];
      if (this.assist) this.removeAssist();
      if (this.stage.id === 1 && idx === 0) {
        this.tips = [
          '上挑（↑+攻击）命中后按住 ↑ 跳跃取消，接空中追击',
          '被击飞时按跳跃可空中受身 · 空中 ↓+攻击 下劈把敌人砸落弹地',
          (RZ.MP || RZ.TOUCH) ? '下拉 + 奥义爆气 · 下拉 + 援护换人 · 贴身向前 + 重击投技' : '气过半按 O 爆气觉醒 · 贴身按住朝向 + 重击 = 投技（无视防御）',
          '打断对手起手触发「破招」· 收招末段可提前预输入下一招衔接'
        ];
      }
      this.projectiles.length = 0;
      if (this.pendingShots) this.pendingShots.length = 0;
      this.pillars.length = 0;
      this.koFocusT = 0;
      const n = w.enemies.length;
      const px = this.player.x;
      // 在玩家空间更大的一侧生成整波敌人：整组按间距均摊，保证不贴边、不叠放、不压到玩家身上
      const side = px > this.stageW * 0.5 ? -1 : 1;
      const gap = 190;
      const span = (n - 1) * gap;
      let bx = px + side * 500;
      if (side > 0) bx = Math.min(bx, this.stageW - 280 - span);
      else bx = Math.max(bx, 280 + span);
      bx = clamp(bx, 280, Math.max(280, this.stageW - 280 - span));
      w.enemies.forEach((key, i) => {
        const e = RZ.makeEnemy(key);
        const hpMul = this.difficulty.enemyHp;
        let x = clamp(bx + side * i * gap, 240, this.stageW - 240);
        if (Math.abs(x - px) < 320) x = clamp(px + side * (320 + i * 70), 240, this.stageW - 240);
        const f = new RZ.Fighter(e, false, x, -side, this, { hpMul });
        f.invuln = 2;
        f.aiSlot = i;
        f.y = RZ.GROUND_Y - 220 - i * 36;
        f.vy = 4.6;
        f.onGround = false;
        f.state = 'jump';
        this.enemies.push(f);
        fxCall('ring', [f.x, RZ.GROUND_Y - 6, e.color, 46 + i * 6, 0.22, 22]);
        fxCall('burst', [f.x, RZ.GROUND_Y - 40, e.color, 12, { speed: 3.6 }]);
      });
      if (idx > 0) {
        // 横幅文案：Boss 波不再拼出 "BOSS · BOSS"
        const bossLabel = w.label.indexOf('BOSS') >= 0 ? w.label + ' 战' : 'BOSS · ' + w.label;
        this.banner = { text: w.boss ? bossLabel : 'WAVE ' + (idx + 1) + ' · ' + w.label,
          sub: w.boss ? this.enemies[0].char.name + ' 降临' : '新的敌影逼近',
          life: 100, max: 100, small: true };
      }
      fxCall('zoom', [w.boss ? 0.10 : 0.05]);
      fxCall('speedLines', [w.boss ? 1.2 : 0.6]);
      sfx('select');
    }

    isFriendly(f) { return !!(f && (f.isPlayer || f.isAssist)); }

    forEachEnemy(attacker, fn) {
      if (!attacker) return;
      if (this.isFriendly(attacker)) {
        for (let i = 0; i < this.enemies.length; i++) {
          if (this.enemies[i].alive) fn(this.enemies[i]);
        }
      } else {
        if (this.player.alive) fn(this.player);
      }
    }

    /* ---------------- 援护（队友支援） ---------------- */
    callAssist() {
      if (this.assist || this.assistCd > 0) return false;
      // 3 人小队：当前主战正好是「援护搭档」时，改由第三名队友出场支援（不会自己援护自己）
      let ch = this.assistChar;
      if (ch && this.player && ch.id === this.player.char.id) {
        ch = this.team.find(c => c.id !== this.player.char.id) || null;
      }
      const p = this.player;
      if (!ch || !ch.assist || !p || !p.alive) return false;
      if (this.state === 'victory' || this.state === 'defeat' || this.state === 'intro') return false;
      const dir = p.facing || 1;
      const spot = clamp(p.x - dir * 120, RZ.WALL_PAD + 24, this.stageW - RZ.WALL_PAD - 24);
      const a = new RZ.Fighter(ch, false, spot, dir, this, { assist: true });
      a.y = RZ.GROUND_Y;
      a.onGround = true;
      a.state = 'idle';
      a.invuln = 30;
      this.assist = a;
      this.assistCd = this.assistCdMax;
      this.stats.assists = (this.stats.assists || 0) + 1;
      fxCall('ring', [spot, RZ.GROUND_Y - 4, ch.color, 54, 0.24, 18]);
      fxCall('afterimage', [a, ch.color, 16]);
      fxCall('burst', [spot, RZ.GROUND_Y - 60, ch.color, 16, { speed: 4.6 }]);
      fxCall('text', [spot, RZ.GROUND_Y - 132, '援护 · ' + String(ch.name).split('·').pop(), ch.color, 20, 36]);
      sfx('appear');
      return true;
    }

    removeAssist(a) {
      const cur = a || this.assist;
      if (!cur) return;
      fxCall('afterimage', [cur, cur.char.color, 14]);
      fxCall('ring', [cur.x, cur.y - 52, cur.char.color, 40, 0.5, 14]);
      fxCall('burst', [cur.x, cur.y - 56, cur.char.color, 10, { speed: 3.6 }]);
      sfx('dash');
      if (this.assist === cur) this.assist = null;
    }

    /* ---------------- 换人 · 协战（3 人小队 TAG） ---------------- */
    nextTeamChar() {
      const p = this.player;
      if (!p || !this.team) return null;
      for (let k = 1; k < this.team.length; k++) {
        const idx = (this.teamIdx + k) % this.team.length;
        if (this.teamHp[idx] > 0 && this.team[idx].id !== p.char.id) return this.team[idx];
      }
      return null;
    }

    canTag() {
      return !!this.nextTeamChar();
    }

    // 换人：与下一位存活队友轮换登场。auto=true 用于主战倒下时的自动换人（无视冷却）
    tagSwitch(auto) {
      if (this.state === 'victory' || this.state === 'defeat') return false;
      const p = this.player;
      if (!p || !this.team || this.team.length < 2) return false;
      if (!auto) {
        if (!p.alive || this.tagCd > 0) return false;
        // 硬直 / 倒地 / 奥义中不能换人（出招中可换人取消，用于连段衔接）
        if (['hit', 'stun', 'down', 'ko', 'win', 'ult'].indexOf(p.state) >= 0) return false;
      }
      let next = -1;
      for (let k = 1; k < this.team.length; k++) {
        const idx = (this.teamIdx + k) % this.team.length;
        if (this.teamHp[idx] > 0 && this.team[idx].id !== p.char.id) { next = idx; break; }
      }
      if (next < 0) return false;
      // 被换下的队友若正在场上援护，先让其退场，避免出现两个同名单位
      if (this.assist && this.assist.char.id === this.team[next].id) this.removeAssist();
      this.teamHp[this.teamIdx] = Math.max(0, p.hp);
      const inChar = this.team[next];
      this.teamIdx = next;
      p.setCharacter(inChar, this.teamHp[next]);
      p.x = clamp(p.x, RZ.WALL_PAD + 10, this.stageW - RZ.WALL_PAD - 10);
      p.invuln = Math.max(p.invuln, 26);
      this.tagCd = this.tagCdMax;
      this.stats.tags = (this.stats.tags || 0) + 1;
      this.player.trialLauncher = false;
      // 换人入场演出：落雷环 + 速度线 + 闪光 + 残影
      const col = inChar.color;
      fxCall('ring', [p.x, p.y - 4, col, 128, 0.22, 22]);
      fxCall('ring', [p.x, p.y - 60, col, 54, 0.95, 24]);
      fxCall('ring', [p.x, p.y - 60, '#ffffff', 30, 1.3, 14]);
      fxCall('burst', [p.x, p.y - 58, col, 24, { speed: 6, lift: 1.6 }]);
      fxCall('afterimage', [p, col, 14]);
      fxCall('flash', [auto ? 0.34 : 0.22, col]);
      fxCall('speedLines', [auto ? 1.25 : 0.9]);
      fxCall('directionalShake', [p.facing, -0.15, 9]);
      fxCall('zoom', [0.06]);
      fxCall('text', [p.x, p.y - 140, (auto ? '换人！' : '换人 · ') + inChar.name, col, 22, 46]);
      sfx('appear');
      // 入场冲击：震退并击飞贴身敌人（也帮残血下场的队友解围）
      const A = {
        dmg: 42, hitstun: 28, kbX: 9.5, kbY: -8.5, launch: true, color: col,
        type: 'skill', sfx: 'impact', tagIn: true
      };
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (!e.alive) continue;
        if (Math.abs(e.x - p.x) < 200 && Math.abs(e.y - p.y) < 160) this.applyHit(p, e, A, false);
      }
      this.hitstop = Math.max(this.hitstop || 0, auto ? 6 : 4);
      this.slowMo = Math.max(this.slowMo || 0, auto ? 18 : 5);
      if (!auto) {
        const nx = this.nextTeamChar();
        this.showToast('换人 · ' + inChar.name + ' 登场！' + (nx ? '下一位：' + nx.name.split('·').pop() : '无候补队友'), 100);
      }
      return true;
    }

    /* ---------------- 连段试炼（自由练习场） ---------------- */
    spawnTrial() {
      this.enemies = [];
      this.projectiles.length = 0;
      if (this.pendingShots) this.pendingShots.length = 0;
      this.pillars.length = 0;
      const e = RZ.makeEnemy('wisp');
      e.stats = Object.assign({}, e.stats, { hp: 99999, def: 1, atk: 0, weight: 1 });
      const f = new RZ.Fighter(e, false, 900, -1, this, { hpMul: 1 });
      f.maxHp = 99999;
      f.hp = 99999;
      f.trialDummy = true;
      f.x = 900;
      f.y = RZ.GROUND_Y;
      f.onGround = true;
      f.state = 'idle';
      f.invuln = 0;
      this.enemies.push(f);
    }

    // 试炼目标达成记录：返回 true 表示本次新达成
    markTrial(id) {
      const t = this.trialState;
      if (!t || t.done[id]) return false;
      const def = (RZ.TRIAL_ITEMS || []).find(x => x.id === id);
      if (!def) return false;
      t.done[id] = true;
      t.count++;
      const p = this.player;
      fxCall('ring', [p.x, p.y - 60, '#ffe680', 56, 0.8, 20]);
      fxCall('burst', [p.x, p.y - 60, '#ffe680', 14, { speed: 4.6 }]);
      fxCall('text', [p.x, p.y - 150, '达成 · ' + def.name, '#ffe680', 20, 44]);
      sfx('select');
      if (t.count >= t.total && !t.all) {
        t.all = true;
        this.banner = { text: '试炼完成 · ALL CLEAR', sub: '全部目标达成！可继续自由练习连段', life: 130, max: 130 };
        this.showToast('★ 连段试炼全部完成（' + t.total + '/' + t.total + '）', 180);
        fxCall('flash', [0.3, '#ffe680']);
        fxCall('speedLines', [1.3]);
        fxCall('ring', [p.x, p.y - 60, '#ffe680', 120, 0.9, 28]);
        sfx('win');
        this.stats.trialCleared = 1;
      } else {
        this.showToast('✔ 试炼目标达成：' + def.name + '（' + t.count + '/' + t.total + '）', 120);
      }
      return true;
    }

    applyHit(attacker, target, A, forceHit) {
      if (!target || !target.alive) return 'miss';
      const before = target.hp;
      const res = target.takeHit(A, attacker, this, forceHit);
      if (res === 'hit' || res === 'armor') {
        // 玩家可能同一帧被击倒并触发自动换人（target.hp 变成上场队友的体力），改用受击时记录的实际扣血
        if (target.isPlayer) this.stats.damageTaken += Math.max(0, target.lastDamage != null ? target.lastDamage : before - target.hp);
        if (this.isFriendly(attacker) && this.combo && this.combo.count >= 5 &&
            this.lastSpeedCombo !== Math.floor(this.combo.count / 3)) {
          this.lastSpeedCombo = Math.floor(this.combo.count / 3);
          fxCall('speedLines', [Math.min(1.8, 0.7 + this.combo.count * 0.06)]);
        }
      }
      return res;
    }

    spawnPillar(x, owner, A, color, delay, width) {
      this.pillars.push({
        x, owner, color: color || '#ffd45c',
        w: width || 70, delay: delay || 10, active: 10,
        life: (delay || 10) + 16,
        dmg: A.dmg, hitstun: A.hitstun || 24,
        kbX: A.kbX || 4, kbY: A.kbY || -9,
        type: A.color === '#b57bff' || A.color === '#d29aff' || A.kind === 'ult_yalan' ? 'seal' : 'thunder',
        attackType: A.type || 'skill', finisher: !!A.finisher,
        done: false
      });
    }

    showToast(text, life) {
      const l = life || 140;
      this.toast = { text, life: l, max: l };
    }

    onFighterKO(f) {
      if (f.isPlayer) {
        // 换人 · 协战：主战倒下时自动换上存活队友；只有全员倒下才判负
        if (this.tagSwitch(true)) {
          this.koText = { text: '换 人', life: 46, max: 46 };
          this.slowMo = Math.max(this.slowMo, 22);
          return;
        }
        if (this.assist) this.removeAssist();
        this.state = 'defeat';
        this.stateTimer = 0;
        this.koText = { text: 'K.O.', life: 120, max: 120 };
        this.slowMo = 72;
        this.koZoomTarget = 1.22;
        fxCall('speedLines', [1.8]);
        if (RZ.Audio && RZ.Audio.stopBgm) RZ.Audio.stopBgm();
        sfx('lose');
      } else {
        this.stats.kos++;
        if (this.combo && this.combo.owner === this.player) {
          this.stats.maxCombo = Math.max(this.stats.maxCombo, this.combo.count);
        }
        this.koText = { text: 'K.O.', life: 66, max: 66 };
        this.slowMo = 30;
        const remaining = this.enemies.filter(e => e.alive).length;
        if (remaining === 0) {
          // 玩家同一帧内已被击倒时保持 defeat，避免被 waveclear 覆盖导致卡关
          if (this.state !== 'defeat' && this.player.alive) {
            this.state = 'waveclear';
            this.stateTimer = 0;
          }
        }
      }
    }

    update() {
      this.player.captureInput();
      if (this.duel) this.enemies[0].captureInput();
      if (this.ultFreeze > 0) {
        this.ultFreeze--;
        this.updateCamera();
        if (FX && FX.update) FX.update();
        return;
      }
      if (this.hitstop > 0) {
        this.hitstop--;
        this.updateCamera();
        if (FX && FX.update) FX.update();
        return;
      }
      let dt = 1;
      if (this.slowMo > 0) { this.slowMo--; dt = 0.34; }
      this.slowAcc += dt;
      if (this.slowAcc < 1) {
        this.time++;
        this.updateCamera();
        if (FX && FX.update) FX.update();
        return;
      }
      this.slowAcc -= 1;

      this.time++;
      // 剧情对白：冻结战场（敌人只保持落地下坠），任意战斗键继续 / 补全整句
      if (this.dialogue) {
        this.updateDialogue();
        for (let i = 0; i < this.enemies.length; i++) {
          const e = this.enemies[i];
          e.invuln = Math.max(e.invuln, 2);
          if (!e.onGround) {
            e.y += e.vy;
            e.vy = Math.min(RZ.MAX_FALL, e.vy + RZ.GRAVITY);
            if (e.y >= RZ.GROUND_Y) { e.y = RZ.GROUND_Y; e.vy = 0; e.onGround = true; }
          }
        }
        this.updateCamera();
        if (FX && FX.update) FX.update();
        return;
      }
      this.stateTimer++;
      if (this.state === 'fight' || this.state === 'waveclear') this.stats.time = this.time;

      // 开场横幅期间：玩家可以提前走位，但敌人只做落地下坠、不执行 AI 也不出招；
      // 双方都保持无敌，避免「横幅还没消失就先掉一截血」（旧版开场直接被打掉 27~100+ 血）
      if (this.state === 'intro') {
        this.player.update(this);
        for (let i = 0; i < this.enemies.length; i++) {
          const e = this.enemies[i];
          e.invuln = Math.max(e.invuln, 2);
          if (!e.onGround) {
            e.y += e.vy;
            e.vy = Math.min(RZ.MAX_FALL, e.vy + RZ.GRAVITY);
            if (e.y >= RZ.GROUND_Y) {
              e.y = RZ.GROUND_Y; e.vy = 0; e.onGround = true;
              fxCall('dust', [e.x, RZ.GROUND_Y, 6]);
              fxCall('ring', [e.x, RZ.GROUND_Y - 4, e.char.color, 38, 0.2, 14]);
            }
          }
        }
        this.updateCamera();
        if (FX && FX.update) FX.update();
        if (this.stateTimer > 68) {
          this.state = 'fight';
          this.stateTimer = 0;
          for (let i = 0; i < this.enemies.length; i++) {
            const e = this.enemies[i];
            e.invuln = Math.max(e.invuln, 16);
            e.y = RZ.GROUND_Y; e.vy = 0; e.onGround = true;
            e.state = 'idle'; e.stateFrame = 0;
            // 错开第一轮出手时机，避免多名敌人同一帧一起冲脸
            e.aiTimer = 14 + (e.aiSlot || 0) * 14;
          }
          fxCall('speedLines', [0.5]);
        }
        return;
      }

      // 连段试炼：木桩木桩体力恒满；我方气槽缓慢自动回满，方便练习爆气 / 奥义
      if (this.trial) {
        this.player.qi = Math.min(100, this.player.qi + 0.35);
        for (let i = 0; i < this.enemies.length; i++) {
          const e = this.enemies[i];
          if (e.trialDummy && e.hp < e.maxHp && e.state === 'idle') e.hp = e.maxHp;
        }
      }
      this.player.update(this);
      // 觉醒形态残影：每 8 帧留下一次属性色残像，强化「卍解」状态的冲刺感
      if (this.player.awakenT > 0 && this.time % 8 === 0 && !this.dialogue) {
        const awc = (this.player.char.awaken && this.player.char.awaken.aura) || this.player.char.color;
        fxCall('afterimage', [this.player, awc, 9]);
      }
      for (let i = 0; i < this.enemies.length; i++) this.enemies[i].update(this);
      if (this.assist) this.assist.update(this);
      if (this.assistCd > 0) this.assistCd--;
      if (this.tagCd > 0) this.tagCd--;

      // 敌人之间 + 敌我之间的软分离（只在双方都处于站立/移动/防御等非出招状态时生效）
      for (let i = 0; i < this.enemies.length; i++) {
        const a = this.enemies[i];
        if (!a.alive) continue;
        for (let j = i + 1; j < this.enemies.length; j++) {
          const b = this.enemies[j];
          if (!b.alive) continue;
          const dx = b.x - a.x;
          const minD = 62 * (a.scale + b.scale) * 0.5;
          if (Math.abs(dx) < minD && Math.abs(a.y - b.y) < 70) {
            const push = (minD - Math.abs(dx)) * 0.26 * (dx >= 0 ? 1 : -1);
            a.x -= push; b.x += push;
          }
        }
      }
      const calm = f => f.alive && f.onGround &&
        (f.state === 'idle' || f.state === 'run' || f.state === 'guard' || f.state === 'crouch');
      if (calm(this.player)) {
        for (let i = 0; i < this.enemies.length; i++) {
          const e = this.enemies[i];
          if (!calm(e)) continue;
          const dx = e.x - this.player.x;
          const minD = 66;
          if (Math.abs(dx) < minD && Math.abs(e.y - this.player.y) < 60) {
            const dir = dx >= 0 ? 1 : -1;
            const push = (minD - Math.abs(dx)) * 0.5;
            e.x += dir * push * (this.duel ? 0.5 : 0.65);
            this.player.x -= dir * push * (this.duel ? 0.5 : 0.35);
          }
        }
      }

      this.updateProjectiles();
      this.updatePillars();

      // 血条延迟白条与低血警示（玩家 + 全部敌人同步，命中时白色余量缓慢回落）
      this.hudDelayHp += (this.player.hp - this.hudDelayHp) * 0.055;
      if (Math.abs(this.hudDelayHp - this.player.hp) < 1) this.hudDelayHp = this.player.hp;
      for (let ei = 0; ei < this.enemies.length; ei++) {
        const en = this.enemies[ei];
        if (en.hudDelayHp == null || en.hudDelayHp < en.hp) en.hudDelayHp = en.hp;
        else en.hudDelayHp += (en.hp - en.hudDelayHp) * 0.055;
      }
      if (this.hudLowFlash > 0) this.hudLowFlash--;
      if (this.player.hp < this.player.maxHp * 0.28 && this.player.hp > 0 && this.hudLowFlash <= 0) {
        this.hudLowFlash = 12;
      }

      if (this.combo) { this.combo.life--; if (this.combo.life <= 0) { this.combo = null; this.player.trialLauncher = false; } }
      if (this.ultDark > 0) this.ultDark *= 0.965;
      if (this.ultBanner) { this.ultBanner.life--; if (this.ultBanner.life <= 0) this.ultBanner = null; }
      if (this.banner) { this.banner.life--; if (this.banner.life <= 0) this.banner = null; }
      if (this.toast) { this.toast.life--; if (this.toast.life <= 0) this.toast = null; }
      // 新手提示队列：第一关首波依次播报「跳取消空中追击 / 空中受身 / 下劈砸落」三条要点（不打断战斗，仅一行提示条）
      if (!this.toast && this.tips.length && this.state === 'fight' && this.stateTimer > 24) {
        this.showToast(this.tips.shift(), 170);
      }
      if (this.koText) { this.koText.life--; if (this.koText.life <= 0) this.koText = null; }
      if (this.koFlash > 0) this.koFlash--;
      if (this.koFocusT > 0) this.koFocusT--;
      if (this.ultTitle && !this.ultBanner) this.ultTitle = null;
      if (this.player.state !== 'ult' && !(this.duel && this.enemies[0].state === 'ult')) this.ultZoomTarget = 1;

      // 波次 / 胜负推进（连段试炼不推进波次、不判胜负）
      if (!this.trial && !this.duel) {
        if (this.state === 'waveclear' && this.stateTimer > 100 && this.player.alive) {
          if (this.waveIndex + 1 < this.stage.waves.length) {
            this.state = 'fight';
            this.stateTimer = 0;
            this.spawnWave(this.waveIndex + 1);
          } else {
            this.finishVictory();
          }
        }
        if (this.state === 'defeat' && this.stateTimer > 110) {
          this.game.onBattleEnd(false, this.result);
        }
        if (this.state === 'victory' && this.stateTimer > 115) {
          this.game.onBattleEnd(true, this.result);
        }
      }

      this.updateCamera();
      if (FX && FX.update) FX.update();
    }

    updateCamera() {
      const zFx = clamp(fxGet('getZoom', 1) || 1, 1, 1.45);
      const p = this.player;
      const nearest = this.nearestEnemy(p);

      // 《死神vs火影》式取景：常态拉远，把玩家与最近敌人一起框进画面；
      // 两人越远镜头越拉远（0.88 → 0.68），贴身时略近但仍比旧版宽
      const sep = nearest ? Math.hypot(nearest.x - p.x, (nearest.y - p.y) * 0.55) : 0;
      const fit = clamp(1 - sep * 0.00021, 0.68, 0.88);

      // 事件推近：奥义 / 高连击 / KO / 胜利，以倍率叠在基础取景上（不再把基准硬抬回 1）
      let evt = Math.max(1, this.ultZoomTarget || 1);
      if (this.combo && this.combo.count >= 5 && this.combo.owner === p) {
        evt = Math.max(evt, 1 + Math.min(0.05, (this.combo.count - 4) * 0.006));
      }
      if (this.koFlash > 0 || this.state === 'defeat') evt = Math.max(evt, this.koZoomTarget || 1.16);
      if (this.state === 'victory') evt = Math.max(evt, 1.05);
      const padX = Math.max(0, this.viewPadX || 0);
      // 宽屏手机：两侧多出视野后（横向视野更大），略微抬高缩放避免整关一览无余、镜头失去跟随感
      const wideK = 1 + (padX / W) * 0.55;
      const target = clamp(fit * evt * wideK, 0.64, 1.10);
      this.camZoomTarget = target;
      // 推近快、拉远缓：命中/奥义推近有冲劲，平时跟随与拉远保持顺滑不晃眼
      const zoomK = target > this.camZoom ? 0.13 : 0.06;
      this.camZoom += (target - this.camZoom) * zoomK;
      if (Math.abs(target - this.camZoom) < 0.0006) this.camZoom = target;

      // 镜头位移与绘制共用同一帧的倍率，限制特写时双方出画。
      const width = W + padX * 2;
      const left = nearest ? Math.min(p.x, nearest.x) : p.x;
      const right = nearest ? Math.max(p.x, nearest.x) : p.x;
      const margin = 106;
      const head = f => RZ.GROUND_Y - f.y + 112 * f.scale + 12;
      const height = Math.max(head(p), nearest ? head(nearest) : 0, 1);
      const limit = Math.min(width / (right - left + margin * 2), (RZ.GROUND_Y - 116) / height);
      this.viewZoom = clamp(Math.min(this.camZoom * zFx, limit), 0.55, 1.45);
      const half = width / (2 * this.viewZoom);

      // 水平取景：玩家与最近敌人的加权中点（两人都留在画面内，略偏向敌人）
      let focus = p.x;
      if (nearest) {
        const w = (p.state === 'ult' || this.ultZoomTarget > 1) ? 0.48 : 0.42;
        focus = p.x * (1 - w) + nearest.x * w;
      }
      // KO 瞬间镜头短暂偏向被击倒者
      if (this.koFocusT > 0 && this.koFocusX != null) {
        const k = Math.min(1, this.koFocusT / 28) * 0.5;
        focus = focus * (1 - k) + this.koFocusX * k;
      }
      // 朝向前瞻：向面朝方向多留一点视野，贴边时也能看清前方
      const lunge = p.state === 'run' ? 40 : (p.state === 'attack' || p.state === 'skill' ? 26 : 16);
      focus += (p.facing || 1) * lunge;
      focus = clamp(focus, half, Math.max(half, this.stageW - half));

      // 死区 + 自适应平滑：焦点小幅移动时镜头不动（不抖），大幅移动时跟得更紧
      if (this.camCX == null) this.camCX = focus;
      const dx = focus - this.camCX;
      const dead = 18;
      let want = this.camCX;
      if (Math.abs(dx) > dead) want = focus - (dx > 0 ? dead : -dead);
      const k = clamp(0.07 + Math.abs(dx) * 0.0005, 0.07, 0.17);
      this.camCX += (want - this.camCX) * k;

      // 世界镜头：cx 为画面中心的世界坐标；视野比关卡还宽时居中显示整个关卡
      const span = half * 2;
      let cx;
      if (span >= this.stageW) cx = this.stageW / 2;
      else cx = clamp(this.camCX, half, this.stageW - half);
      cx = clamp(cx, right + margin - half, left - margin + half);
      this.camX = cx - half;
    }

    updateProjectiles() {
      // 连发投射物：到帧才生成（proj.gap），逐枚飞出而不是同帧叠一坨
      if (this.pendingShots && this.pendingShots.length) {
        for (let i = this.pendingShots.length - 1; i >= 0; i--) {
          const s = this.pendingShots[i];
          if (this.time >= s.at) {
            this.pendingShots.splice(i, 1);
            if (s.run) s.run();
          }
        }
      }
      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        const p = this.projectiles[i];
        p.life--;
        if (p.boomerang && !p.returned && p.life < p.maxLife * 0.5) {
          p.returned = true;
          p.vx = -p.vx * 1.04;
          p.hitDone = {}; // 回程可再次命中
        }
        if (p.homing) {
          const ts = this.forEachEnemyTarget(p.owner);
          if (ts) {
            const dx = ts.x - p.x;
            const dy = (ts.y - 60) - p.y;
            const len = Math.hypot(dx, dy) || 1;
            const cap = Math.max(Math.abs(p.vx), 16);
            p.vx = clamp(p.vx + dx / len * p.homing * 14, -cap, cap);
            p.vy += dy / len * p.homing * 10;
          }
        }
        p.x += p.vx; p.y += p.vy;
        p.rot += p.spin;
        if (Math.random() < 0.45) {
          fxCall('burst', [p.x, p.y, p.color, 1, { speed: 0.6, grav: 0 }]);
        }
        if (p.life <= 0 || p.x < -100 || p.x > this.stageW + 100 || p.y < -100 || p.y > H + 60) {
          this.projectiles.splice(i, 1); continue;
        }
        const box = { x: p.x - p.w / 2, y: p.y - p.h / 2, w: p.w, h: p.h };
        let consumed = false;
        this.forEachEnemy(p.owner, t => {
          if (consumed || p.hitDone[t.uid]) return;
          if (RZ.overlap(box, RZ.bodyBox(t))) {
            p.hitDone[t.uid] = true;
            this.applyHit(p.owner, t, p);
            fxCall('burst', [p.x, p.y, p.color, 12, { speed: 4.5 }]);
            if (!p.boomerang) consumed = true;
          }
        });
        if (consumed) this.projectiles.splice(i, 1);
      }
    }

    forEachEnemyTarget(owner) {
      if (this.isFriendly(owner)) return this.enemies.find(e => e.alive) || null;
      return this.player.alive ? this.player : null;
    }

    updatePillars() {
      for (let i = this.pillars.length - 1; i >= 0; i--) {
        const p = this.pillars[i];
        p.life--;
        if (p.life === p.active) {
          const box = { x: p.x - p.w / 2, y: 0, w: p.w, h: RZ.GROUND_Y };
          this.forEachEnemy(p.owner, t => {
            if (RZ.overlap(box, RZ.bodyBox(t))) {
              this.applyHit(p.owner, t, {
                dmg: p.dmg, hitstun: p.hitstun, kbX: p.kbX, kbY: p.kbY,
                color: p.color, type: p.attackType, finisher: p.finisher
              });
            }
          });
          fxCall('impact', [p.x, RZ.GROUND_Y - 40, p.color, p.finisher ? 5 : 3]);
          fxCall('groundCrack', [p.x, RZ.GROUND_Y, p.color]);
          fxCall('dust', [p.x, RZ.GROUND_Y, 10]);
          fxCall('directionalShake', [p.owner ? p.owner.facing : 1, -1, p.finisher ? 13 : 8]);
          fxCall('burst', [p.x, RZ.GROUND_Y - 20, p.color, 22, { speed: 6.5, lift: 2 }]);
          fxCall('ring', [p.x, RZ.GROUND_Y - 6, p.color, p.w * 0.9, 0.22, 16]);
          sfx(p.type === 'thunder' ? 'thunder' : 'impact');
        }
        if (p.life <= 0) this.pillars.splice(i, 1);
      }
    }

    finishVictory() {
      if (this.state === 'victory') return;
      this.state = 'victory';
      this.stateTimer = 0;
      const hpRatio = clamp(this.player.hp / this.player.maxHp, 0, 1);
      // 评分在难度倍率前的基准分上结算评级：否则低难度几乎拿不到 S、高难度随随便便 S
      const baseScore = 950
        + Math.round(hpRatio * 1250)
        + Math.round(this.stats.maxCombo * 50)
        + Math.max(0, 850 - Math.floor(this.stats.time / 60) * 4)
        + this.stats.kos * 90
        + (this.stats.parries || 0) * 70
        + (this.stats.counters || 0) * 60;
      const score = Math.round(baseScore * this.difficulty.score);
      const rank = baseScore >= 3900 ? 'S' : baseScore >= 3100 ? 'A' : baseScore >= 2300 ? 'B' : 'C';
      this.result = {
        score, rank,
        hpRatio, maxCombo: this.stats.maxCombo,
        time: this.stats.time,
        damageTaken: this.stats.damageTaken,
        parries: this.stats.parries || 0,
        counters: this.stats.counters || 0,
        clearText: this.stage.clearText
      };
      this.totalScore += score;
      this.player.state = 'win';
      this.player.stateFrame = 0;
      this.player.vx = 0;
      const pch = this.player.char;
      fxCall('ring', [this.player.x, this.player.y - 60, pch.color, 90, 1, 32]);
      fxCall('burst', [this.player.x, this.player.y - 60, pch.accent, 34, { speed: 5 }]);
      fxCall('flash', [0.35, pch.color]);
      if (RZ.Audio && RZ.Audio.stopBgm) RZ.Audio.stopBgm();
      sfx('win');
    }

    /* ---------------- 绘制 ---------------- */
    draw(ctx, t) {
      if (!Number.isFinite(t)) t = 0;
      const theme = this.stage.theme;
      const z = this.viewZoom;
      const padX = Math.max(0, this.viewPadX || 0);
      const vw = W + padX * 2;
      const GY = RZ.GROUND_Y;
      const sh = fxGet('getShake', { x: 0, y: 0 }) || { x: 0, y: 0 };

      // ---- 背景层：以地面线为锚点缩放（拉远时背景不缩小，始终铺满不露边）；
      //      宽屏手机两侧多出的视野同样铺满 ----
      const bz = Math.max(1, z) * Math.max(1, vw / W);
      ctx.save();
      ctx.translate(W / 2 + sh.x, GY + sh.y);
      ctx.scale(bz, bz);
      ctx.translate(-W / 2, -GY);
      Art.drawBackground(ctx, theme, this.camX, this.stageW, t, W, H);

      // 背景压暗 + 底部渐深：突出角色主体
      ctx.fillStyle = 'rgba(4,7,18,0.22)';
      ctx.fillRect(0, 0, W, H);
      const vg = ctx.createLinearGradient(0, GY - 170, 0, H);
      vg.addColorStop(0, 'rgba(4,6,16,0)');
      vg.addColorStop(1, 'rgba(4,6,16,0.42)');
      ctx.fillStyle = vg;
      ctx.fillRect(0, GY - 170, W, H);
      ctx.restore();

      // 奥义暗场（屏幕空间，位于背景之上、角色之下；宽屏铺满全宽）
      if (this.ultDark > 0.02) {
        ctx.fillStyle = `rgba(3,4,12,${clamp(this.ultDark * 0.78, 0, 0.7)})`;
        ctx.fillRect(-padX, 0, vw, H);
      }

      // 统一世界镜头变换：以地面线为锚点缩放，拉远时角色脚底仍踩在背景地面线上
      ctx.save();
      ctx.translate(sh.x, GY + sh.y);
      ctx.scale(z, z);
      ctx.translate(-this.camX, -GY);

      this.drawBounds(ctx, theme, t);

      // 雷柱预警与落雷
      for (const p of this.pillars) {
        if (p.life > p.active) {
          const a = 0.28 + Math.sin(t * 0.35) * 0.16;
          ctx.strokeStyle = `rgba(255,90,120,${a})`;
          ctx.lineWidth = 2;
          ctx.setLineDash([8, 8]);
          ctx.strokeRect(p.x - p.w / 2, 0, p.w, RZ.GROUND_Y);
          ctx.setLineDash([]);
          ctx.fillStyle = `rgba(255,90,120,${a * 0.32})`;
          ctx.fillRect(p.x - p.w / 2, 0, p.w, RZ.GROUND_Y);
          ctx.fillStyle = `rgba(255,220,230,${a})`;
          ctx.fillRect(p.x - p.w * 0.35, RZ.GROUND_Y - 5, p.w * 0.7, 5);
        } else {
          const a = clamp(p.life / p.active, 0, 1);
          ctx.save();
          ctx.shadowColor = p.color; ctx.shadowBlur = 30;
          const g = ctx.createLinearGradient(p.x - p.w / 2, 0, p.x + p.w / 2, 0);
          g.addColorStop(0, 'rgba(255,255,255,0)');
          g.addColorStop(0.35, p.color);
          g.addColorStop(0.5, '#ffffff');
          g.addColorStop(0.65, p.color);
          g.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.globalAlpha = a;
          ctx.fillStyle = g;
          const jit = Math.sin(t * 0.9 + p.x) * 10;
          ctx.beginPath();
          ctx.moveTo(p.x - p.w * 0.25 + jit, 0);
          ctx.lineTo(p.x + p.w * 0.25 + jit, 0);
          ctx.lineTo(p.x + p.w * 0.5, RZ.GROUND_Y);
          ctx.lineTo(p.x - p.w * 0.5, RZ.GROUND_Y);
          ctx.closePath(); ctx.fill();
          ctx.restore();
        }
      }

      if (FX && FX.drawLayer) FX.drawLayer(ctx, t, 'afterimage');

      const units = this.enemies.concat([this.player]).filter(f => f.alive || f.state === 'ko');
      if (this.assist && this.assist.alive) units.push(this.assist);
      units.sort((a, b) => (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0) || a.y - b.y);
      for (const f of units) {
        if (f.state === 'ko' && f.y > RZ.GROUND_Y + 60) continue;
        const flash = f.hitFlash > 0 && f.hitFlash % 2 === 0;
        const sq = (f.hitSquash > 0 && f.hitSquashMax > 0) ? f.hitSquash / f.hitSquashMax : 0;
        if (sq > 0) {
          // 受击挤压：以脚底为原点短暂压扁并纵向拉长，e 二次方衰减回弹
          const e = sq * sq;
          ctx.save();
          ctx.translate(f.x, f.y);
          ctx.scale(1 - 0.16 * e, 1 + 0.12 * e);
          ctx.translate(-f.x, -f.y);
          Art.drawFighter(ctx, f, t, { flash });
          ctx.restore();
        } else {
          Art.drawFighter(ctx, f, t, { flash });
        }
      }

      if (this.duel) this.drawMarkers(ctx);
      for (const p of this.projectiles) Art.drawProjectile(ctx, p, t);
      if (FX && FX.drawLayer) FX.drawLayer(ctx, t, 'normal');

      ctx.restore();

      // 屏幕空间速度线 / 闪光
      if (this.combo && this.combo.count >= 5 && this.combo.owner === this.player) {
        this.drawSpeedLines(ctx, t, Math.min(1, (this.combo.count - 4) * 0.12));
      }
      if (this.koFlash > 0) {
        const k = this.koFlash / 20;
        ctx.fillStyle = this.koFlash % 2 === 0 ?
          `rgba(255,255,255,${0.42 * k})` : `rgba(10,10,14,${0.30 * k})`;
        ctx.fillRect(-padX, 0, vw, H);
      }
      const fl = fxGet('getFlash', null);
      if (fl) {
        // 兼容：数字 = 白色闪光强度；对象 = { alpha, color }。
        // 注意 alpha<=0 时不能无样式 fillRect，否则会用默认纯黑填满整屏把战场盖掉。
        let fa = 0, fcol = '#ffffff';
        if (typeof fl === 'number') fa = clamp(fl, 0, 1);
        else if (fl.alpha > 0) { fa = clamp(fl.alpha, 0, 1); fcol = fl.color || '#ffffff'; }
        if (fa > 0.004) {
          ctx.fillStyle = Art.rgba ? Art.rgba(fcol, fa) : `rgba(255,255,255,${fa})`;
          ctx.fillRect(-padX, 0, vw, H);
        }
      }

      this.drawHUD(ctx, t);
      if (this.dialogue) this.drawDialogue(ctx, t);
    }

    drawSpeedLines(ctx, t, power) {
      // 连击集中线：只在画面外缘向中心汇聚，内端渐隐并给角色区域留白，不再像白色裂纹压过人物
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      const cx = W / 2, cy = H * 0.5;
      const n = 26;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + Math.sin(t * 0.014 + i * 2.1) * 0.03;
        const r0 = 345 + ((i * 53 + t * 5.2) % 96) + (i % 3) * 44;
        const r1 = 980;
        const ca = Math.cos(a), sa = Math.sin(a);
        const x0 = cx + ca * r0, y0 = cy + sa * r0 * 0.84;
        const x1 = cx + ca * r1, y1 = cy + sa * r1 * 0.84;
        const alpha = (0.13 + power * 0.26) * (0.6 + ((i * 7) % 5) * 0.10);
        const g = ctx.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, 'rgba(200,240,255,0)');
        g.addColorStop(0.32, 'rgba(212,246,255,' + alpha.toFixed(3) + ')');
        g.addColorStop(1, 'rgba(140,215,255,0)');
        ctx.strokeStyle = g;
        ctx.lineWidth = i % 4 === 0 ? 2.8 : 1.5;
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      }
      ctx.restore();
    }

    drawBounds(ctx, theme, t) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255,77,141,0.38)';
      ctx.shadowColor = '#ff4d8d'; ctx.shadowBlur = 18;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, RZ.GROUND_Y); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(this.stageW, 0); ctx.lineTo(this.stageW, RZ.GROUND_Y); ctx.stroke();
      ctx.restore();
    }

    /* ---------- 斜切血条 ---------- */
    slantBar(ctx, x, y, w, h, ratio, col1, col2, delayRatio, lowFlash) {
      const cut = Math.min(14, h * 0.7);
      const path = (ww) => {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + ww, y);
        ctx.lineTo(x + ww - cut, y + h);
        ctx.lineTo(x, y + h);
        ctx.closePath();
      };
      ctx.save();
      // 外框
      ctx.fillStyle = 'rgba(4,7,16,0.92)';
      path(w + 3); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.30)'; ctx.lineWidth = 1.4;
      path(w + 3); ctx.stroke();
      // 底槽
      ctx.save(); path(w); ctx.clip();
      ctx.fillStyle = '#232a3c'; ctx.fillRect(x, y, w, h);
      // 延迟白条
      if (delayRatio != null && delayRatio > ratio + 0.002) {
        ctx.fillStyle = 'rgba(255,244,220,0.82)';
        ctx.fillRect(x, y, w * clamp(delayRatio, 0, 1), h);
      }
      if (ratio > 0) {
        const ww = w * clamp(ratio, 0, 1);
        const g = ctx.createLinearGradient(x, y, x, y + h);
        g.addColorStop(0, col2); g.addColorStop(0.45, col1); g.addColorStop(1, col1);
        ctx.fillStyle = lowFlash && lowFlash % 2 === 0 ? '#ff3355' : g;
        ctx.fillRect(x, y, ww, h);
        ctx.fillStyle = 'rgba(255,255,255,0.30)';
        ctx.fillRect(x, y, ww, h * 0.32);
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.fillRect(x, y + h - 3, ww, 3);
      }
      // 斜纹刻度
      ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.lineWidth = 1;
      for (let i = 1; i < 10; i++) {
        const sx = x + w * i / 10;
        ctx.beginPath(); ctx.moveTo(sx, y); ctx.lineTo(sx - cut * 0.6, y + h); ctx.stroke();
      }
      ctx.restore();
      ctx.restore();
    }

    /* ---------- 奥义电影黑边 + 角色/奥义名（演出期间替代 HUD，避免与血条/技能栏叠字） ---------- */
    drawUltBanner(ctx) {
      const u = this.ultBanner;
      if (!u) return;
      const padX = Math.max(0, this.viewPadX || 0);
      const vw = W + padX * 2;
      const a = clamp(Math.min(u.life / 14, (u.max - u.life) / 6), 0, 1);
      const topH = 108, botH = 78;

      // 奥义立绘切入（对标《死神vs火影》的奥义特写）：右侧斜切立绘条滑入 + 速度线
      const img = (RZ.Assets && RZ.Assets.portrait) ? RZ.Assets.portrait(u.charId || this.char.id) : null;
      if (img && img.naturalWidth) {
        const enter = clamp((u.max - u.life) / 12, 0, 1);
        const ease = 1 - Math.pow(1 - enter, 3);
        const fade = clamp(u.life / 16, 0, 1);
        const bandW = 470, topL = 104, botL = 58;
        const x0 = (W - bandW + 40) + (1 - ease) * 480;   // 入场后停在画面右侧
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.beginPath();
        ctx.moveTo(x0 + topL, 0); ctx.lineTo(x0 + bandW, 0);
        ctx.lineTo(x0 + bandW, H); ctx.lineTo(x0 + botL, H);
        ctx.closePath();
        ctx.save();
        ctx.clip();
        const iw = img.naturalWidth, ih = img.naturalHeight;
        const dh = H * 1.04, dw = dh * iw / ih;
        ctx.drawImage(img, x0 + topL + (bandW - topL - dw) * 0.56, -H * 0.02, dw, dh);
        // 侧边压暗 + 角色主色叠光 + 斜向速度线
        const gg = ctx.createLinearGradient(x0 + topL, 0, x0 + bandW, 0);
        gg.addColorStop(0, 'rgba(6,8,18,0.94)');
        gg.addColorStop(0.26, 'rgba(6,8,18,0.30)');
        gg.addColorStop(0.7, Art.rgba(u.color, 0.10));
        gg.addColorStop(1, 'rgba(6,8,18,0.34)');
        ctx.fillStyle = gg; ctx.fillRect(x0, 0, bandW + 40, H);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = Art.rgba(u.color, 0.32);
        ctx.lineWidth = 2;
        for (let i = 0; i < 12; i++) {
          const lx = x0 + topL + 22 + ((i * 41 + ((u.max - u.life) * 7)) % 360);
          ctx.beginPath();
          ctx.moveTo(lx + 120, 0); ctx.lineTo(lx - 40, H);
          ctx.stroke();
        }
        ctx.restore();
        ctx.restore();
        // 斜切描边
        ctx.lineWidth = 3; ctx.strokeStyle = u.color;
        ctx.beginPath(); ctx.moveTo(x0 + topL, 0); ctx.lineTo(x0 + botL, H); ctx.stroke();
        ctx.lineWidth = 1.4; ctx.strokeStyle = 'rgba(255,255,255,0.6)';
        ctx.beginPath(); ctx.moveTo(x0 + topL + 13, 0); ctx.lineTo(x0 + botL + 13, H); ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = 'rgba(0,0,0,0.93)';
      ctx.fillRect(-padX, 0, vw, topH);
      ctx.fillRect(-padX, H - botH, vw, botH);
      ctx.fillStyle = u.color;
      ctx.fillRect(-padX, topH, vw, 2); ctx.fillRect(-padX, H - botH - 2, vw, 2);
      ctx.textAlign = 'center';
      ctx.font = '800 14px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.fillStyle = u.color;
      ctx.fillText(u.sub || '', W / 2, 34);
      ctx.font = '900 44px "Microsoft YaHei", sans-serif';
      ctx.fillStyle = '#fff'; ctx.shadowColor = u.color; ctx.shadowBlur = 24;
      ctx.fillText(u.name, W / 2, 84);
      ctx.shadowBlur = 0;
      ctx.font = '900 16px "Segoe UI", sans-serif';
      ctx.fillStyle = u.color;
      ctx.fillText('U L T I M A T E   A R T', W / 2, H - 34);
      ctx.restore();
      ctx.textAlign = 'left';
    }

    /* ---------- HUD ---------- */
    drawHUD(ctx, t) {
      const p = this.player;
      const c = p.char;
      const lowHp = p.hp < p.maxHp * 0.28;
      const padX = Math.max(0, this.viewPadX || 0);
      const vw = W + padX * 2;
      ctx.save();

      // 奥义演出：画面只保留电影黑边横幅，隐藏常规 HUD（旧版黑边压住头像/血条与技能栏）
      if (this.ultBanner) {
        this.drawUltBanner(ctx);
        this.drawKoText(ctx);
        ctx.restore();
        return;
      }

      // 顶部暗幕（保证文字对比；宽屏向两侧铺满）
      const tg = ctx.createLinearGradient(0, 0, 0, 158);
      tg.addColorStop(0, 'rgba(4,6,15,0.92)');
      tg.addColorStop(0.7, 'rgba(4,6,15,0.52)');
      tg.addColorStop(1, 'rgba(4,6,15,0)');
      ctx.fillStyle = tg; ctx.fillRect(-padX, 0, vw, 158);

      // 玩家头像（斜切框）
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(22, 14); ctx.lineTo(104, 14); ctx.lineTo(94, 96); ctx.lineTo(22, 96);
      ctx.closePath(); ctx.clip();
      Art.drawPortrait(ctx, c, 18, 12, 88, 88, t, { selected: p.qi >= 100 });
      ctx.restore();
      ctx.strokeStyle = p.qi >= 100 ? '#ffd45c' : c.color;
      ctx.lineWidth = p.qi >= 100 ? 2.6 : 2;
      ctx.beginPath();
      ctx.moveTo(22, 14); ctx.lineTo(104, 14); ctx.lineTo(94, 96); ctx.lineTo(22, 96);
      ctx.closePath(); ctx.stroke();
      if (lowHp) {
        ctx.fillStyle = `rgba(255,40,70,${0.12 + Math.sin(t * 0.26) * 0.10})`;
        ctx.fillRect(-padX, 0, vw, H);
      }

      // 名称
      ctx.font = '900 20px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.fillStyle = '#fff'; ctx.textAlign = 'left';
      ctx.fillText(c.name, 114, 34);
      ctx.font = '700 10px "Segoe UI", sans-serif';
      ctx.fillStyle = c.color;
      ctx.fillText(c.en + '  /  ' + c.element, 114, 50);

      // 玩家血条（延迟白条 + 低血红闪）
      this.slantBar(ctx, 114, 58, 360, 20, p.hp / p.maxHp,
        lowHp ? '#c1183c' : '#1687c6', lowHp ? '#ff6b81' : '#8beeff',
        this.hudDelayHp / p.maxHp, lowHp ? this.hudLowFlash : 0);
      ctx.font = '800 12px "Segoe UI", sans-serif';
      ctx.fillStyle = lowHp ? '#ff8fa3' : '#d9f6ff';
      ctx.fillText(Math.ceil(p.hp) + ' / ' + p.maxHp, 482, 74);

      // 气槽（分段刻度 + 满气脉冲）
      const qiFull = p.qi >= 100;
      ctx.save();
      if (qiFull) {
        ctx.shadowColor = '#ffd45c';
        ctx.shadowBlur = 10 + Math.sin(t * 0.22) * 8;
      }
      this.slantBar(ctx, 114, 84, 360, 11, p.qi / 100,
        qiFull ? '#e8951c' : '#9a5c14', qiFull ? '#fff2a8' : '#ffd45c');
      ctx.restore();
      for (let i = 1; i < 5; i++) {
        const sx = 114 + 360 * i / 5;
        ctx.fillStyle = 'rgba(4,7,16,0.72)';
        ctx.fillRect(sx, 84, 2, 11);
      }
      ctx.font = '800 11px "Segoe UI", sans-serif';
      ctx.fillStyle = qiFull ? '#ffe680' : 'rgba(220,232,255,0.7)';
      ctx.fillText('QI ' + Math.floor(p.qi), 482, 94);
      // 防御槽（破防）：格挡消耗，磨空即破防硬直；脱手后自动回复（上限按角色被动，零为 125）
      const ggMax = p.maxGuard ? p.maxGuard() : 100;
      const ggv = p.guardGauge == null ? ggMax : p.guardGauge;
      this.slantBar(ctx, 114, 99, 360, 4, ggv / ggMax,
        ggv < ggMax * 0.34 ? '#9a3a22' : '#1c6f5e', ggv < ggMax * 0.34 ? '#ffb37a' : '#8ff0c0');
      // 状态提示放在技能槽右侧的空白区（x 284 起），避免与技能图标重叠
      if (p.awakenT > 0) {
        // 觉醒进行中：显示剩余时间与进度条
        const awp = p.char.awaken || {};
        const left = (p.awakenT / 60).toFixed(1);
        ctx.save();
        ctx.font = '900 14px "Segoe UI", "Microsoft YaHei", sans-serif';
        ctx.fillStyle = awp.color || '#ffe066';
        ctx.shadowColor = awp.aura || '#ffd35c'; ctx.shadowBlur = 12;
        ctx.fillText('爆气 · ' + (awp.name || '觉醒'), 284, 121);
        ctx.shadowBlur = 0;
        ctx.font = '900 13px "Segoe UI", sans-serif';
        ctx.fillStyle = '#ffe066';
        ctx.textAlign = 'right';
        ctx.fillText(left + 's', 468, 121);
        ctx.textAlign = 'left';
        const bw = 184, r = clamp(p.awakenT / (p.awakenMax || 600), 0, 1);
        ctx.fillStyle = 'rgba(4,7,16,0.72)';
        ctx.fillRect(284, 128, bw, 6);
        ctx.fillStyle = awp.aura || '#ffd35c';
        ctx.fillRect(284, 128, bw * r, 6);
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.fillRect(284, 128, bw * r, 2);
        ctx.restore();
      } else if (qiFull) {
        ctx.save();
        const pulse = 0.75 + Math.sin(t * 0.24) * 0.25;
        ctx.globalAlpha = pulse;
        ctx.font = '900 14px "Segoe UI", "Microsoft YaHei", sans-serif';
        ctx.fillStyle = '#ffe066';
        ctx.shadowColor = '#ffd35c'; ctx.shadowBlur = 14;
        ctx.fillText((RZ.MP || RZ.TOUCH) ? '★ 奥义就绪' : '★ 奥义就绪 [ I ]', 284, 121);
        ctx.shadowBlur = 0; ctx.globalAlpha = 0.82;
        ctx.font = '800 12px "Segoe UI", "Microsoft YaHei", sans-serif';
        ctx.fillStyle = 'rgba(255,224,102,0.9)';
        ctx.fillText((RZ.MP || RZ.TOUCH) ? '↓ + 奥义  爆气' : '爆气觉醒 [ O ]', 284, 140);
        ctx.restore();
      } else if (p.qi >= (RZ.AWAKEN_COST || 50)) {
        ctx.save();
        ctx.font = '800 13px "Segoe UI", "Microsoft YaHei", sans-serif';
        ctx.fillStyle = 'rgba(255,224,102,0.88)';
        ctx.fillText((RZ.MP || RZ.TOUCH) ? '↓ + 奥义  爆气' : '气过半 [ O ] 爆气觉醒', 284, 128);
        ctx.restore();
      }

      // 技能图标（冷却倒数 / 耗气 / 高亮）
      for (let i = 0; i < 3; i++) {
        const sk = c.skills[i];
        if (!sk) continue;
        const sx = 24 + i * 62, sy = 106;
        const cd = p.cds[sk.id] || 0;
        const cost = p.skillCost ? p.skillCost(sk) : sk.cost;
        const ready = p.qi >= cost && cd <= 0;
        ctx.save();
        ctx.fillStyle = ready ? 'rgba(22,40,66,0.94)' : 'rgba(16,20,32,0.82)';
        ctx.fillRect(sx, sy, 56, 40);
        if (ready) {
          ctx.shadowColor = c.color; ctx.shadowBlur = 10;
        }
        ctx.strokeStyle = ready ? c.color : 'rgba(255,255,255,0.22)';
        ctx.lineWidth = ready ? 2 : 1.2;
        ctx.strokeRect(sx, sy, 56, 40);
        ctx.shadowBlur = 0;
        ctx.fillStyle = ready ? '#ffffff' : 'rgba(255,255,255,0.42)';
        ctx.font = '900 18px "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(sk.icon, sx + 28, sy + 24);
        ctx.font = '800 10px "Segoe UI", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillStyle = ready ? c.color : 'rgba(255,255,255,0.45)';
        ctx.fillText(RZ.MP || RZ.TOUCH ? ['技','↑技','↓技'][i] : '[' + (i + 1) + ']', sx + 4, sy + 12);
        ctx.fillStyle = ready ? '#ffe066' : 'rgba(255,255,255,0.45)';
        ctx.textAlign = 'right';
        ctx.fillText(cost + '气', sx + 52, sy + 12);
        ctx.textAlign = 'left';
        if (cd > 0) {
          ctx.fillStyle = 'rgba(3,5,12,0.72)';
          ctx.fillRect(sx, sy, 56, 40 * clamp(cd / sk.cd, 0, 1));
          ctx.textAlign = 'center';
          ctx.font = '900 17px "Segoe UI", sans-serif';
          ctx.fillStyle = '#ffb4b4';
          ctx.fillText((cd / 60).toFixed(1), sx + 28, sy + 34);
          ctx.textAlign = 'left';
        }
        ctx.restore();
      }

      // 援护槽（队友头像 + 冷却；就绪时高亮，入场中显示「援护中」）
      {
        const ac = this.assistChar;
        if (ac) {
          const ax = 24 + 3 * 62, ay = 106;
          const cd = this.assistCd || 0;
          const cdMax = this.assistCdMax || 780;
          const ready = cd <= 0 && !this.assist && p.alive;
          ctx.save();
          ctx.beginPath(); ctx.rect(ax, ay, 56, 40); ctx.clip();
          Art.drawPortrait(ctx, ac, ax, ay + 2, 56, 40, t, { selected: ready });
          ctx.restore();
          ctx.fillStyle = ready ? 'rgba(12,34,58,0.22)' : 'rgba(6,10,20,0.58)';
          ctx.fillRect(ax, ay, 56, 40);
          ctx.save();
          if (ready) { ctx.shadowColor = ac.color; ctx.shadowBlur = 10; }
          ctx.strokeStyle = ready ? ac.color : 'rgba(255,255,255,0.22)';
          ctx.lineWidth = ready ? 2 : 1.2;
          ctx.strokeRect(ax, ay, 56, 40);
          ctx.restore();
          ctx.textAlign = 'left';
          ctx.font = '800 10px "Segoe UI", "Microsoft YaHei", sans-serif';
          ctx.fillStyle = ready ? '#ffe066' : 'rgba(255,255,255,0.5)';
          ctx.fillText((RZ.MP || RZ.TOUCH) ? '援护' : '[H] 援护', ax + 4, ay + 12);
          if (cd > 0) {
            ctx.fillStyle = 'rgba(3,5,12,0.72)';
            ctx.fillRect(ax, ay, 56, 40 * clamp(cd / cdMax, 0, 1));
            ctx.textAlign = 'center';
            ctx.font = '900 16px "Segoe UI", sans-serif';
            ctx.fillStyle = '#ffb4b4';
            ctx.fillText((cd / 60).toFixed(1), ax + 28, ay + 34);
            ctx.textAlign = 'left';
          } else if (this.assist) {
            ctx.textAlign = 'center';
            ctx.font = '800 10px "Segoe UI", "Microsoft YaHei", sans-serif';
            ctx.fillStyle = '#ffffff';
            ctx.fillText('援护中', ax + 28, ay + 34);
            ctx.textAlign = 'left';
          }
        }
      }

      // 换人 · 小队条（3 人头像 + 各自体力 + 当前出战高亮 + 下一位与冷却）
      if (this.team && this.team.length > 1) {
        const tx0 = 570, ty0 = 58, tw = 58, th = 44, tgap = 6;
        ctx.save();
        ctx.textAlign = 'left';
        ctx.font = '800 10px "Segoe UI", "Microsoft YaHei", sans-serif';
        ctx.fillStyle = 'rgba(160,215,255,0.78)';
        ctx.fillText((RZ.MP || RZ.TOUCH) ? '小队' : '小队 [T 换人]', tx0, ty0 - 6);
        for (let i = 0; i < this.team.length; i++) {
          const ch = this.team[i];
          const x = tx0 + i * (tw + tgap), y = ty0;
          const active = i === this.teamIdx;
          const hp = this.teamHp[i] || 0;
          const ratio = clamp(hp / Math.max(1, Math.round(ch.stats.hp)), 0, 1);
          ctx.save();
          ctx.beginPath(); ctx.rect(x, y, tw, th); ctx.clip();
          Art.drawPortrait(ctx, ch, x, y, tw, th, t, { selected: active });
          ctx.restore();
          ctx.fillStyle = active ? 'rgba(10,24,44,0.12)' : (hp > 0 ? 'rgba(6,10,20,0.52)' : 'rgba(6,8,14,0.78)');
          ctx.fillRect(x, y, tw, th);
          // 体力细条
          ctx.fillStyle = 'rgba(4,7,16,0.72)';
          ctx.fillRect(x, y + th - 5, tw, 5);
          ctx.fillStyle = hp <= 0 ? '#5a6072' : (ratio < 0.28 ? '#ff6b81' : (active ? '#8beeff' : '#7fbfe0'));
          ctx.fillRect(x, y + th - 5, tw * (hp <= 0 ? 0 : ratio), 5);
          ctx.save();
          if (active) { ctx.shadowColor = ch.color; ctx.shadowBlur = 12; }
          ctx.strokeStyle = active ? ch.color : (hp > 0 ? 'rgba(160,215,255,0.34)' : 'rgba(120,130,150,0.28)');
          ctx.lineWidth = active ? 2.4 : 1.2;
          ctx.strokeRect(x, y, tw, th);
          ctx.restore();
          if (active) {
            ctx.fillStyle = ch.color;
            ctx.fillRect(x, y, tw, 3);
          }
          if (hp <= 0) {
            ctx.textAlign = 'center';
            ctx.font = '900 14px "Segoe UI", sans-serif';
            ctx.fillStyle = 'rgba(255,120,140,0.9)';
            ctx.fillText('KO', x + tw / 2, y + th / 2 + 5);
            ctx.textAlign = 'left';
          } else if (!active) {
            ctx.textAlign = 'right';
            ctx.font = '800 9px "Segoe UI", "Microsoft YaHei", sans-serif';
            ctx.fillStyle = 'rgba(210,232,255,0.72)';
            ctx.fillText(String(ch.name).split('·').pop(), x + tw - 3, y + th - 8);
            ctx.textAlign = 'left';
          }
          // 候补就绪小点：冷却完毕的队友右上角亮起
          if (!active && hp > 0 && this.tagCd <= 0) {
            ctx.fillStyle = '#ffe680';
            ctx.beginPath(); ctx.arc(x + tw - 6, y + 7, 3, 0, Math.PI * 2); ctx.fill();
          }
        }
        // 换人冷却 / 状态文字
        ctx.font = '800 11px "Segoe UI", "Microsoft YaHei", sans-serif';
        if (this.tagCd > 0) {
          ctx.fillStyle = 'rgba(200,220,250,0.72)';
          ctx.fillText('换人冷却 ' + (this.tagCd / 60).toFixed(1) + 's', tx0 + 3 * (tw + tgap) + 6, ty0 + 22);
        } else if (this.nextTeamChar()) {
          ctx.fillStyle = 'rgba(255,230,128,0.9)';
          ctx.fillText('可换人 ▸ ' + this.nextTeamChar().name.split('·').pop(), tx0 + 3 * (tw + tgap) + 6, ty0 + 22);
        } else {
          ctx.fillStyle = 'rgba(160,175,200,0.6)';
          ctx.fillText('无候补', tx0 + 3 * (tw + tgap) + 6, ty0 + 22);
        }
        ctx.restore();
      }

      // 连段试炼目标面板（右上角）
      if (this.trialState) {
        const items = RZ.TRIAL_ITEMS || [];
        const px = W - 24 - 290, py = 26, pw = 290, lh = 22;
        const ph = 34 + items.length * lh;
        ctx.save();
        ctx.fillStyle = 'rgba(6,12,26,0.72)';
        ctx.fillRect(px, py, pw, ph);
        ctx.strokeStyle = 'rgba(255,214,110,0.5)';
        ctx.lineWidth = 1.4;
        ctx.strokeRect(px, py, pw, ph);
        ctx.textAlign = 'left';
        ctx.font = '900 15px "Microsoft YaHei", sans-serif';
        ctx.fillStyle = '#ffe680';
        ctx.fillText('连段试炼  ' + this.trialState.count + ' / ' + this.trialState.total, px + 14, py + 23);
        ctx.font = '800 12px "Microsoft YaHei", sans-serif';
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          const done = !!this.trialState.done[it.id];
          const yy = py + 44 + i * lh;
          ctx.fillStyle = done ? '#ffe680' : 'rgba(150,170,200,0.55)';
          ctx.fillText(done ? '✔' : '○', px + 14, yy);
          ctx.fillStyle = done ? '#fff6cf' : 'rgba(196,214,238,0.8)';
          ctx.fillText(it.name, px + 34, yy);
          if (done) {
            ctx.fillStyle = 'rgba(255,230,128,0.28)';
            ctx.fillRect(px + 8, yy - 15, pw - 16, 20);
          }
        }
        ctx.restore();
      }

      // 敌人血条（连段试炼为木桩，不显示血条）
      const alive = this.trial ? [] : this.enemies.filter(e => e.alive);
      const boss = alive.find(e => e.char.boss);
      if (boss) {
        const bw = 500, bx = (W - bw) / 2;
        ctx.textAlign = 'center';
        ctx.font = '900 16px "Microsoft YaHei", sans-serif';
        ctx.fillStyle = boss.rage ? '#ff5c8a' : '#fff';
        ctx.shadowColor = boss.rage ? '#ff4d8d' : 'transparent'; ctx.shadowBlur = boss.rage ? 14 : 0;
        ctx.fillText((boss.rage ? '【二阶段 · 狂暴】 ' : 'BOSS  ') + boss.char.name, W / 2, 26);
        ctx.shadowBlur = 0;
        this.slantBar(ctx, bx, 34, bw, 18, boss.hp / boss.maxHp, '#a11642', '#ff6b9d',
          (boss.hudDelayHp != null ? boss.hudDelayHp : boss.hp) / boss.maxHp);
        // 半血狂暴刻度
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.fillRect(bx + bw * 0.5 - 1, 31, 2, 24);
        ctx.textAlign = 'left';
      } else {
        alive.slice(0, 3).forEach((e, i) => {
          const ey = 18 + i * 38;
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(W - 24, ey); ctx.lineTo(W - 66, ey);
          ctx.lineTo(W - 74, ey + 38); ctx.lineTo(W - 24, ey + 38);
          ctx.closePath(); ctx.clip();
          Art.drawPortrait(ctx, e.char, W - 76, ey, 54, 40, t, {});
          ctx.restore();
          ctx.strokeStyle = e.char.color; ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(W - 24, ey); ctx.lineTo(W - 66, ey);
          ctx.lineTo(W - 74, ey + 38); ctx.lineTo(W - 24, ey + 38);
          ctx.closePath(); ctx.stroke();
          ctx.font = '800 12px "Microsoft YaHei", sans-serif';
          ctx.fillStyle = '#fff'; ctx.textAlign = 'right';
          ctx.fillText(e.char.name, W - 82, ey + 13);
          this.slantBar(ctx, W - 272, ey + 19, 188, 12, e.hp / e.maxHp, '#8c1e38', '#ff7070',
            (e.hudDelayHp != null ? e.hudDelayHp : e.hp) / e.maxHp);
          ctx.textAlign = 'left';
        });
      }

      // 关卡 / 波次 / 计时
      ctx.textAlign = 'center';
      ctx.font = '800 12px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.fillStyle = 'rgba(230,240,255,0.78)';
      if (boss) {
        // Boss 关：居中的 BOSS 血条占用了顶部，本行靠右对齐，避免压到玩家 HP 数字
        ctx.textAlign = 'right';
        ctx.fillText('STAGE ' + this.stage.id + '  ' + this.stage.name +
          '   ·   WAVE ' + (this.waveIndex + 1) + '/' + this.stage.waves.length +
          '   ·   ' + Math.floor(this.time / 60) + 's' +
          '   ·   SCORE ' + this.totalScore, W - 26, 74);
      } else {
        ctx.fillText('STAGE ' + this.stage.id + '  ' + this.stage.name +
          '   ·   WAVE ' + (this.waveIndex + 1) + '/' + this.stage.waves.length +
          '   ·   ' + Math.floor(this.time / 60) + 's' +
          '   ·   SCORE ' + this.totalScore, W / 2, 126);
      }
      ctx.textAlign = 'left';

      // 连击计数（弹跳缩放 + 颜色升级）
      if (this.combo && this.combo.count >= 2) {
        const n = this.combo.count;
        const pop = 1 + Math.max(0, (this.combo.life - 86) / 86) * 0.45;
        const col = n >= 15 ? '#ff5c8a' : n >= 10 ? '#ffd45c' : '#7ce9ff';
        ctx.save();
        ctx.translate(96, 312);
        ctx.rotate(-0.06);
        ctx.scale(pop, pop);
        ctx.textAlign = 'center';
        ctx.font = '900 72px "Segoe UI", sans-serif';
        ctx.strokeStyle = '#070a12'; ctx.lineWidth = 8;
        ctx.strokeText(String(n), 0, 0);
        ctx.fillStyle = col;
        ctx.shadowColor = col; ctx.shadowBlur = 20;
        ctx.fillText(String(n), 0, 0);
        ctx.shadowBlur = 0;
        ctx.font = '900 19px "Segoe UI", sans-serif';
        ctx.fillStyle = '#fff';
        ctx.fillText(n >= 10 ? 'HITS  !!' : 'HITS', 0, 26);
        if (this.combo.air) {
          // 浮空追击标记：本套连段里至少一段是打在空中目标身上
          ctx.font = '800 13px "Microsoft YaHei", sans-serif';
          ctx.fillStyle = '#9fe8ff';
          ctx.shadowColor = '#57d8ff'; ctx.shadowBlur = 10;
          ctx.fillText('AERIAL · 浮空追击', 0, 46);
          ctx.shadowBlur = 0;
        }
        ctx.restore();
        ctx.textAlign = 'left';
      }

      // 底部操作提示条（小程序端由画布虚拟按键替代键盘，不绘制；Web 触屏模式不显示键位）
      if (!RZ.MP && !RZ.TOUCH) {
        ctx.fillStyle = 'rgba(4,6,14,0.70)';
        ctx.fillRect(-padX, H - 34, vw, 34);
        ctx.fillStyle = c.color;
        ctx.fillRect(-padX, H - 34, vw, 2);
        if (!RZ.TOUCH) {
          ctx.font = '600 13px "Microsoft YaHei", sans-serif';
          ctx.fillStyle = 'rgba(224,236,255,0.86)';
          ctx.textAlign = 'center';
          ctx.fillText('A/D 移动  W 跳/受身  S 蹲  J 轻  K 重  ↑+攻 上挑  ↓+攻 下段  朝向+K 前冲/投技  L 瞬步  U 防御  1/2/3 技能  O 爆气  I 奥义  H 援护  T 换人', W / 2, H - 11);
          ctx.textAlign = 'left';
        }
      }

      // 场景横幅（奥义演出期间让位给黑边横幅；高度按有无副标题自适应，副标题不再掉出横幅外）
      if (this.banner && !this.ultBanner) {
        const b = this.banner;
        const a = clamp(Math.min(b.life / 25, (b.max - b.life) / 16), 0, 1);
        const bh = b.small ? 88 : 120;
        const by = b.small ? 222 : 238;
        ctx.save();
        ctx.globalAlpha = a;
        ctx.fillStyle = 'rgba(5,8,18,0.84)';
        ctx.fillRect(-padX, by, vw, bh);
        ctx.fillStyle = c.color;
        ctx.fillRect(-padX, by, vw, 3); ctx.fillRect(-padX, by + bh - 3, vw, 3);
        ctx.textAlign = 'center';
        ctx.font = b.small ? '900 30px "Microsoft YaHei", sans-serif' : '900 42px "Microsoft YaHei", sans-serif';
        ctx.fillStyle = '#fff'; ctx.shadowColor = c.color; ctx.shadowBlur = 16;
        const ty = b.sub ? by + (b.small ? 42 : 64) : by + Math.round(bh / 2 + (b.small ? 11 : 15));
        ctx.fillText(b.text, W / 2, ty);
        if (b.sub) {
          ctx.shadowBlur = 0;
          ctx.font = '500 15px "Microsoft YaHei", sans-serif';
          ctx.fillStyle = 'rgba(220,235,255,0.88)';
          ctx.fillText(b.sub, W / 2, by + bh - 13);
        }
        ctx.restore();
        ctx.textAlign = 'left';
      }

      // 战斗提示条
      if (this.toast) {
        const a = clamp(Math.min(this.toast.life / 25, (this.toast.max - this.toast.life) / 8), 0, 1);
        ctx.save();
        ctx.globalAlpha = a;
        ctx.font = '900 20px "Microsoft YaHei", sans-serif';
        const tw = Math.max(400, Math.min(W - 60, (ctx.measureText(this.toast.text).width || 0) + 76));
        ctx.fillStyle = 'rgba(10,6,18,0.86)';
        ctx.fillRect(W / 2 - tw / 2, 148, tw, 40);
        ctx.fillStyle = '#ff4d8d';
        ctx.fillRect(W / 2 - tw / 2, 148, 5, 40);
        ctx.fillRect(W / 2 + tw / 2 - 5, 148, 5, 40);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffd9e6';
        ctx.fillText(this.toast.text, W / 2, 175);
        ctx.restore();
        ctx.textAlign = 'left';
      }

      // KO 大字
      this.drawKoText(ctx);

      ctx.restore();
    }

    /* ---------- KO 大字 ---------- */
    drawKoText(ctx) {
      if (!this.koText) return;
      const k = this.koText;
      const a = clamp(Math.min(k.life / 18, (k.max - k.life) / 6), 0, 1);
      const sc = 1 + (k.max - k.life) * 0.005;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(W / 2, H / 2 - 20);
      ctx.scale(sc, sc);
      ctx.textAlign = 'center';
      ctx.font = '900 112px "Segoe UI", sans-serif';
      ctx.strokeStyle = '#070910'; ctx.lineWidth = 12;
      ctx.strokeText(k.text, 0, 0);
      ctx.fillStyle = '#ffffff'; ctx.shadowColor = '#ff4d8d'; ctx.shadowBlur = 34;
      ctx.fillText(k.text, 0, 0);
      ctx.restore();
      ctx.textAlign = 'left';
    }
  }

  RZ.Battle = Battle;
  RZ.W = W; RZ.H = H;
})(window.RZ);
