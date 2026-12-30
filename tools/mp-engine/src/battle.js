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
      this.stageW = duel ? 1480 : 1800;
      this.platforms = Battle.buildPlatforms(this.stage.theme,this.stageW);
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
      this.trialState = this.trial ? { moves: [], done: {}, all: false, count: 0, guard: false, feedback: null, total: (RZ.TRIAL_ITEMS || []).length } : null;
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
      this.viewZoom = this.camZoom = .60;
      this.camZoomTarget = .60;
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
        'ranged', 'skill1', 'skill2', 'skill3', 'ult', 'assist', 'awaken', 'tag', 'confirm'];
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
          (RZ.MP || RZ.TOUCH) ? '下拉 + 奥义爆气 · 下拉 + 援护换人 · 贴身向前 + 重击投技' : '满 50 气按 B 爆气觉醒 · 贴身按住朝向 + 重击 = 投技（无视防御）',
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
      const ledge = p.onGround && this.platformAt(p.x,p.y);
      if (ledge && ledge.y === p.y) {
        a.x = clamp(spot, ledge.x+12, ledge.end-12);
        a.y = ledge.y;
      } else a.y = RZ.GROUND_Y;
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
      const standing = p.onGround && this.platformAt(p.x,p.y);
      const keepHeight = standing && standing.y === p.y;
      p.setCharacter(inChar, this.teamHp[next]);
      if (keepHeight) p.y=standing.y;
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
    clearPendingInputs() {
      this.player.clearPendingInput();
      for (const enemy of this.enemies) if (enemy.input) enemy.clearPendingInput();
    }

    recordTrialMove(action) {
      const trail = this.trialState.moves;
      const names = {
        light1:'轻1', light2:'轻2', light3:'轻3', heavy:'重击', dashAttack:'突进',
        airLight1:'空1', airLight2:'空2', airLight3:'空3', airHeavy:'空重',
        launcher:'上挑', sweep:'下扫', dive:'下劈', throw:'投技'
      };
      if (trail.length && this.time - trail[trail.length-1].at > 70) trail.length = 0;
      const label = names[action.name] || (action.type === 'ult' ? '奥义' : action.name);
      trail.push({label: String(label || '攻击').slice(0,4), at:this.time});
      if (trail.length > 6) trail.shift();
    }

    toggleTrialGuard() {
      const t = this.trialState;
      if (!t) return false;
      t.guard = !t.guard;
      // 不打断浮空/硬直；安定的木桩即时切换状态。
      const d = this.enemies.find(e => e.trialDummy);
      if (d && d.onGround && ['idle','guard','run'].includes(d.state)) {
        d.state = t.guard ? 'guard' : 'idle';
        d.stateFrame = 0;
        d.guardTimer = 0;
        d.facing = this.player.x >= d.x ? 1 : -1;
      }
      t.feedback = null;
      return t.guard;
    }

    trialWhiff(attacker, A) {
      if (!this.trialState || attacker !== this.player || A.type !== 'attack' || A.trialContact || A.trialJudged) return;
      A.trialJudged = true;
      this.trialState.feedback = { result:'whiff', damage:0, at:this.time };
    }

    trialHint(id, touch) {
      const light = touch ? '攻击' : 'J';
      const heavy = touch ? '重击' : RZ.Input.classic ? 'H' : 'K';
      const up = touch ? '上推摇杆' : '按住 W';
      switch (id) {
        case 'combo5': return '按住'+light+'，第 2 击命中时'+up;
        case 'combo8': return '连击中接多段技能或满气奥义';
        case 'launcherAir': return up+'并按住'+light+'，挑空后保持';
        case 'diveHit': return touch ? '跳起后，下拉摇杆 + 攻击' : '跳起后按 S + J';
        case 'throwHit': return '贴身向对手移动，按'+heavy;
        case 'awaken': return '攒满 50 气，'+(touch ? '下拉摇杆 + 奥义' : '按 B');
        case 'ultHit': return '攒满 100 气，靠近后按'+(touch ? '奥义' : ' I');
        default: return '自由练习';
      }
    }

    spawnTrial() {
      this.enemies = [];
      this.projectiles.length = 0;
      if (this.pendingShots) this.pendingShots.length = 0;
      this.pillars.length = 0;
      const e = RZ.makeEnemy('wisp');
      e.stats = Object.assign({}, e.stats, { hp: 99999, def: 1, atk: 0, weight: 1 });
      // 站在普攻与上挑可及范围内，避免首次练习原地挥空。
      const f = new RZ.Fighter(e, false, this.player.x + 90, -1, this, { hpMul: 1 });
      f.x = this.player.x + 21 * (this.player.scale + f.scale);
      f.maxHp = 99999;
      f.hp = 99999;
      f.trialDummy = true;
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
      // 练习达成反馈放入目标 HUD，避免空连时遮住身体与武器。
      t.notice = { label:def.name, at:this.time };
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
      }
      return true;
    }

    applyHit(attacker, target, A, forceHit) {
      if (!target || !target.alive) return 'miss';
      const before = target.hp;
      const res = target.takeHit(A, attacker, this, forceHit);
      if (this.trialState && attacker === this.player) {
        if (A === attacker.currentAction) A.trialContact = true;
        this.trialState.feedback = { result:res === 'miss' ? 'immune' : res, damage:res === 'miss' ? 0 : Math.max(0,target.lastDamage || 0), at:this.time };
      }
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
        // 接触点固定到停顿结束，只让冲击特效和短震动继续。
        if (this.koFlash > 0) this.updateCamera();
        if (FX && FX.update) FX.update();
        return;
      }
      let dt = 1;
      if (this.slowMo > 0) { this.slowMo--; dt = 0.34; }
      this.slowAcc += dt;
      if (this.slowAcc < 1) {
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
            e.invuln = e.trialDummy ? 0 : Math.max(e.invuln, 16);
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
          if (e.trialDummy && e.hp < e.maxHp && ['idle','guard'].includes(e.state)) e.hp = e.maxHp;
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
          const minD = 21 * (e.scale + this.player.scale);
          if (Math.abs(dx) < minD && Math.abs(e.y - this.player.y) < 60) {
            const dir = dx >= 0 ? 1 : -1;
            const push = minD - Math.abs(dx);
            const lo = RZ.WALL_PAD, hi = this.stageW - lo;
            e.x = clamp(e.x + dir * push * (this.duel ? .5 : .65), lo, hi);
            this.player.x = clamp(e.x - dir * minD, lo, hi);
            e.x = this.player.x + dir * minD;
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
      const p = this.player;
      const pad = Math.max(0, this.viewPadX || 0);
      const width = W + pad * 2;
      // 同一套连招锁定交手对象，避免杂兵穿过时切换焦点。
      const combo = this.combo;
      const engaged = combo && combo.life > 70 &&
        (combo.owner === p ? combo.target : combo.target === p ? combo.owner : null);
      let other = engaged && engaged.alive && !engaged.isAssist ? engaged : this.nearestEnemy(p);
      if (this.duel) other = this.enemies[0];
      const left = other ? Math.min(p.x, other.x) : p.x;
      const right = other ? Math.max(p.x, other.x) : p.x;
      const distance = right - left;
      // 近身留出稳定区，中远距离平滑拉开。普通命中的反馈交给短促位移。
      const u = clamp((distance - 250) / 1040, 0, 1);
      // 单挑与试炼强调姿势可读性，近身适度推近；闯关保留周围敌人视野。
      // 移动端留给双手的空间较小，近景倍率略低；远距与高空仍沿用既有视野限制。
      const close = (this.duel || this.trial) ? (this.game.touch ? .70 : .76) : .60;
      const base = close - (close - .48) * u * u * (3 - 2 * u) + Math.min(.02,pad / 5200);
      const event = this.koFlash > 0 ? 1.06 : Math.min(1.05, this.ultZoomTarget || 1);
      const gy = RZ.GROUND_Y;
      const rise = f => Math.max(0, gy - f.y);
      const head = f => rise(f) + 112 * f.scale + 12;
      // 两人共同升空时向上跟拍。单人跳跃时仍保留地面和防守方。
      const shared = other ? Math.min(rise(p), rise(other)) : 0;
      // 单方登高时给上层留出一部分空间。双方上台才把镜头整体上移。
      const high = other ? Math.max(rise(p),rise(other)) : rise(p);
      const ledgeLift = clamp((high-380)*.32,0,46);
      const lift = Math.max(ledgeLift,clamp((shared - 78) * .59, 0, 194));
      const prev = this.camLift || 0;
      this.camLift = Math.min(prev + (lift - prev) * (lift > prev ? .19 : .105), 50 + shared * .85);
      const height = Math.max(head(p), other ? head(other) : 0);
      const limit = Math.min(width / (distance + 224), (gy + this.camLift - 119) / height);
      const target = this.camZoomTarget = Math.min(base * event, limit);
      // 防止急速位移出画，拉远快于推近。
      this.camZoom += (target - this.camZoom) * (target < this.camZoom ? .18 : .065);
      this.viewZoom = Math.min(this.camZoom, limit);
      const half = width / (2 * this.viewZoom);
      let focus = (left + right) / 2;
      const velocity = (p.vx + (other ? other.vx : 0)) / 2;
      focus += clamp(velocity * 3, -28, 28);
      if (this.koFocusT > 0 && this.koFocusX != null)
        focus += (this.koFocusX - focus) * Math.min(.32, this.koFocusT / 80);
      // 按键布局变化后，近战镜头为最靠左的操作键及角色脚下留空。
      const mobile = this.game.touch && (!this.duel || this.duel.cpu);
      const shift = this.game.pad ? this.game.pad() : (this.game.buttonPad == null ? Math.min(pad, 110) : this.game.buttonPad);
      const spare = Math.max(0, pad - shift);
      const inset = Math.max(556, this.game.controls && this.game.controls.rightInset || 0);
      const rightRoom = mobile ? (inset + spare) / this.viewZoom : 0;
      const leftRoom = mobile ? (340 + spare) / this.viewZoom : 0;
      if (mobile) {
        const bias = clamp((rightRoom - leftRoom) / 2, 0, half - 106);
        const safe = Math.max(0, half - distance / 2 - 106);
        const shiftRight = Math.min(safe, Math.max(bias, rightRoom - half + distance/2 + 22));
        focus += shiftRight;
      }
      const dx = focus - this.camCX;
      if (Math.abs(dx) > 22)
        this.camCX += (dx - Math.sign(dx) * 22) * clamp(.085 + Math.abs(dx) / 2400, .085, .22);
      // 横屏近战给双手留白，边界线随舞台移动。拉开距离后逐渐收回留白。
      // 全场已入镜时也留一小段横移，让版边交手保持在内侧。
      const drift = mobile ? 0 : Math.min(145, Math.max(0, half - this.stageW/2) * .68);
      const edgeL = Math.min(half - leftRoom, this.stageW / 2 - drift);
      const edgeR = Math.max(this.stageW - half + rightRoom, this.stageW / 2 + drift);
      const center = clamp(this.camCX, edgeL, edgeR);
      const margin = Math.min(half - distance / 2, Math.max(106, 76 / this.viewZoom));
      this.camCX = clamp(center, right + margin - half, left - margin + half);
      this.camX = this.camCX - half;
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
        p.dir = Math.sign(p.vx) || p.dir;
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
      const lift = this.camLift || 0;
      const bz = Math.max(1.06, (vw + 48) / W, z);
      sh.x = clamp(sh.x, -12, 12);
      sh.y = clamp(sh.y, -8, 8);
      ctx.save();
      ctx.translate(W / 2 + sh.x * .4, GY + lift + sh.y * .4);
      ctx.scale(bz, bz);
      ctx.translate(-W / 2, -GY);
      // 远景只跟随部分垂直位移，地面和近景仍与脚底对齐。
      const drift = (this.camCX-this.stageW/2)*z/bz;
      Art.drawBackground(ctx, theme, drift, this.stageW, t, W, H, lift/bz);

      // 背景压暗 + 底部渐深：突出角色主体
      ctx.fillStyle = 'rgba(4,7,18,0.22)';
      ctx.fillRect(0, -lift, W, H+lift);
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
      // camX 对应整张画布的左沿，当前原点却已在 16:9 安全区左沿。
      ctx.translate(sh.x - padX, GY + lift + sh.y);
      ctx.scale(z, z);
      ctx.translate(-this.camX, -GY);

      this.drawBounds(ctx, theme, t);
      this.drawPlatforms(ctx,theme);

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
      // All stage fills are behind every live fighter, even when bodies
      // overlap. Drawing this inside an individual actor would light the
      // opponent in front of it instead of the background.
      if (RZ.drawDarkReadabilityLight) for (const f of units) {
        if (f.state === 'ko' && f.y > RZ.GROUND_Y + 60) continue;
        RZ.drawDarkReadabilityLight(ctx,f,112*(f.char.scale||1)*(f.renderScale||1),1,false);
      }
      for (const f of units) {
        if (f.state === 'ko' && f.y > RZ.GROUND_Y + 60) continue;
        const flash = f.hitFlash > 0 && f.hitFlash % 2 === 0;
        const sq = (f.hitSquash > 0 && f.hitSquashMax > 0) ? f.hitSquash / f.hitSquashMax : 0;
        if (sq > 0) {
          // 受击挤压：以脚底为原点短暂压扁并纵向拉长，e 二次方衰减回弹
          const e = sq * sq * (f.hitGrade >= 3 ? 1 : f.hitGrade === 2 ? .76 : .43);
          ctx.save();
          ctx.translate(f.x, f.y);
          ctx.scale(1 - 0.16 * e, 1 + 0.12 * e);
          ctx.translate(-f.x, -f.y);
          Art.drawFighter(ctx, f, this.time, { flash });
          ctx.restore();
        } else {
          Art.drawFighter(ctx, f, this.time, { flash });
        }
      }

      if (this.duel) this.drawMarkers(ctx);
      // 键盘玩家在角色脚下看受身和推防时机，触屏端直接高亮对应按钮。
      if (!this.game.touch || (this.duel && !this.duel.cpu)) {
        for (const f of units) {
          if (!f.input || !f.alive) continue;
          const tech = f.canAirTech() || (f.state === 'down' && f.stateFrame >= 6);
          if (!tech && !f.canPush()) continue;
          const key = f === this.player ? (tech ? (RZ.Input.classic ? 'K' : 'W') : 'L') : (tech ? '↑' : '9');
          const y = Math.min(f.y + 12, RZ.GROUND_Y - 32);
          ctx.save();
          ctx.fillStyle = '#071526';
          ctx.fillRect(f.x - 48, y, 96, 28);
          ctx.textAlign = 'center';
          ctx.fillStyle = '#85ffec';
          ctx.font = '900 18px "Microsoft YaHei",sans-serif';
          ctx.fillText(key + (tech ? ' 受身' : ' 推防'), f.x, y + 21);
          ctx.restore();
        }
      }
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

    // 单向落脚面。碰撞与美术共用世界坐标，平台不挡从下往上的攻击。
    static buildPlatforms(theme,width) {
      // 左右端点按场地宽度归一化。高度使用物理单位，闯关、对战的跳跃难度一致。
      const layouts = {
        street: [[.025,.266,262,'roof'],[.625,.975,284,'roof']],
        bell: [[.172,.828,278,'bridge']],
        forge: [[.03,.275,250,'steel'],[.365,.615,395,'steel'],[.705,.97,285,'steel']],
        moon: [[.07,.325,264,'eave'],[.675,.93,264,'eave'],[.34,.66,488,'shrine']],
        apex: [[.015,.255,273,'rock'],[.745,.985,248,'rock'],[.29,.45,478,'rock'],[.55,.71,404,'rock']]
      };
      return layouts[theme].map(([a,b,h,kind])=>({
        x: Math.round(a*width), end: Math.round(b*width), y:RZ.GROUND_Y-h, kind
      }));
    }

    static preview(theme) {
      return Battle.buildPlatforms(theme,100).map(l=>({
        x:l.x,w:l.end-l.x,top:Math.round(100*l.y/RZ.GROUND_Y)
      }));
    }

    platformAt(x, feet = -Infinity) {
      let landing = null;
      for (const l of this.platforms) {
        if (x >= l.x && x <= l.end && feet <= l.y && (!landing || l.y < landing.y)) landing=l;
      }
      return landing;
    }

    drawPlatforms(ctx,theme) {
      const low = RZ.Perf && RZ.Perf.tier===2;
      const poly=(color,...pts)=>{
        ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(pts[0],pts[1]);
        for(let i=2;i<pts.length;i+=2) ctx.lineTo(pts[i],pts[i+1]);
        ctx.closePath();ctx.fill();
      };
      const bar=(color,x,y,w,h)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h);};
      const ink='#0a1020';
      for(const l of this.platforms) {
        const w=l.end-l.x, mid=w/2, kind=l.kind;
        ctx.save();ctx.translate(l.x,l.y);
        let light;
        if(kind==='roof') {
          // 街道：两侧楼顶带护栏、混凝土挑檐和发光窗格。
          light='#7be9ff';
          const left=l.x<this.stageW/2;
          const edge=left?0:w-115;
          // 屋檐向场地外延伸为立面，暗部保持在角色后方。
          ctx.save();
          ctx.globalAlpha=.72;
          const wall=ctx.createLinearGradient(0,18,0,246);
          wall.addColorStop(0,'#0b1428');wall.addColorStop(1,'#182138');
          const wallX=left?14:w-122;
          bar(wall,wallX,16,108, RZ.GROUND_Y-l.y-16);
          for(let n=0;n<3;n++){
            const y=65+n*58;
            bar('#060e21',wallX,y-7,108,44);
            for(let j=0;j<3;j++)bar((j+n)%4?'#203659':'#417590',wallX+8+j*33,y,23,25);
          }
          ctx.restore();
          bar('#152338',edge,-73,115,6);
          for(let u=0;u<=112;u+=28)bar('#152338',edge+u,-70,4,70);
          bar('#6189ae',edge,-74,115,2);
          poly(ink,0,0,w,0,w,19,w-25,19,w-38,40,38,40,25,19,0,19);
          bar('#25405a',0,3,w,9);
          bar('#486580',0,13,w,3);
          for(let i=47;i<w-64;i+=32)bar(i%3?'#276280':'#8fdef6',i,23,21,7);
          bar('#071124',edge+13,-45,87,41);
          for(let i=0;i<3;i++)poly(light,edge+22+i*26,-16,edge+34+i*26,-34,edge+44+i*26,-34,edge+32+i*26,-16);
        } else if(kind==='bridge') {
          light='#ffdc8b';
          // 回廊：悬索、木板和桥头灯，栏杆位于角色背后。
          for(const h of [92,58]) {
            ctx.beginPath();ctx.moveTo(0,-h);
            ctx.quadraticCurveTo(mid,-h+83,w,-h);
            ctx.strokeStyle='#321e27';ctx.lineWidth=6;ctx.stroke();
            ctx.strokeStyle='#bc8052';ctx.lineWidth=2;ctx.stroke();
          }
          for(let x=0;x<=w;x+=w/12) {
            const t=x/w;
            bar('#50303a',x-5,-92+166*t*(1-t),10,94-166*t*(1-t));
            bar('#af684a',x-5,-92+166*t*(1-t),3,94-166*t*(1-t));
          }
          for(const x of [0,w]) {
            bar('#481e28',x-10,-130,20,166);bar('#b74b37',x-7,-130,6,166);
            bar('#fa9852',x-15,-149,30,35);bar('#ffe196',x-10,-149,20,31);
            poly(ink,x-27,-149,x,-167,x+27,-149);
          }
          bar('#481c27',0,0,w,30);bar('#a75238',0,6,w,9);
          for(let x=0;x<w-20;x+=37)bar('#251326',x,3,3,14);
          for(let x=20;x<w-15;x+=w/9)bar('#d58d4c',x,15,12,22);
        } else if(kind==='steel') {
          light='#ffad4e';
          for(const x of [32,w-32]){
            bar('#161827',x-5,-720,10,720);
            if(!low)for(let i=0;i<420;i+=25)bar('#4d4952',x-6,-i,12,9);
            bar('#522b22',x-13,-14,26,16);
          }
          bar(ink,0,0,w,36);bar('#773d24',6,6,w-12,21);
          for(let x=12;x<w-35;x+=34)poly('#eb9337',x,27,x+16,7,x+32,7,x+16,27);
          bar('#34303b',-3,30,w+6,7);
          for(const x of [8,w-43]){bar('#232131',x,1,35,42);bar('#e6ba83',x+14,14,7,7);}
        } else if(kind==='eave'||kind==='shrine') {
          light='#dfdbff';
          const high=kind==='shrine';
          poly('#16132c',-18,-14,8,1,w-8,1,w+18,-14,w-12,21,w-46,24,w-65,40,65,40,46,24,12,21);
          poly('#5f5987',-13,-9,0,0,w,0,w+13,-9,w-12,13,12,13);
          for(let x=18;x<w-12;x+=21)bar('#aba8cf',x,3,5,12);
          bar('#9683b0',41,22,w-82,4);
          for(const x of [52,w-52]){
            bar('#c6aeef',x,25,2,31);
            poly('#c07ce7',x-9,57,x,41,x+9,57,x,72);
          }
          if(high) {
            for(const x of [mid-86,mid+86]) {
              bar('#3e2448',x-7,-124,14,124);bar('#b27685',x-7,-124,4,124);
            }
            bar('#593553',mid-117,-95,234,8);
            poly('#331f42',mid-146,-143,mid-108,-132,mid+108,-132,mid+146,-143,mid+119,-115,mid-119,-115);
            bar('#f0bc96',mid-121,-118,242,3);
          }
        } else {
          light='#ff91d4';
          poly('#17112f',0,0,w,0,w-28,32,w*.77,48,mid,91,w*.27,44,24,29);
          poly('#55264f',0,0,w,0,w-20,17,mid,32,22,16);
          poly('#a74c93',w*.24,22,mid,32,mid,85);
          poly('#742659',mid,32,w*.8,16,mid,85);
          poly('#ff86cf',mid-10,26,mid+12,28,mid,62);
          poly('#331b43',18,9,mid-18,15,mid-8,32,w*.28,44);
          poly('#291735',mid+3,32,w-28,18,w*.67,58);
          for(let j=0;j<7;j++){
            const x=w*(.1+.12*j);
            poly(j%3?'#914981':'#c468a4',x,4,x+14,4,x+6,11+j%3*4);
          }
          for(let x=38;x<w-20;x+=68)poly('#853578',x,56,x+16,67,x+8,81);
        }
        bar(light,0,-3,w,5);
        bar('#fff',0,-3,w,1.5);
        ctx.restore();
      }
    }

    drawBounds(ctx, theme, t) {
      ctx.save();
      // 只在地面附近标出版边，避免竖线贯穿角色。
      const glow = ctx.createLinearGradient(0, RZ.GROUND_Y-160, 0, RZ.GROUND_Y);
      glow.addColorStop(0,'rgba(255,95,139,0)');
      glow.addColorStop(1,'rgba(255,95,139,.72)');
      ctx.strokeStyle = glow;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(0, RZ.GROUND_Y-160); ctx.lineTo(0, RZ.GROUND_Y); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(this.stageW, RZ.GROUND_Y-160); ctx.lineTo(this.stageW, RZ.GROUND_Y); ctx.stroke();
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
      ctx.save();
      if (this.ultBanner && !this.finished) {
        this.drawUltBanner(ctx);
        this.drawKoText(ctx);
        ctx.restore();
        return;
      }
      const gold = '#ffcc60', blue = '#63e3f3', pink = '#ff7985';
      const match = this.duel;
      const touch = this.game.touch || RZ.MP;
      const pad = this.viewPadX || 0;
      const rect = (x,y,w,h,color) => { ctx.fillStyle=color; ctx.fillRect(x,y,w,h); };
      const text = (str,x,y,size,color='#fff',align='center') => {
        ctx.textAlign=align;
        ctx.font='bold '+size+'px "Microsoft YaHei",sans-serif';
        ctx.fillStyle=color;
        ctx.fillText(String(str),x,y);
      };
      const grad = ctx.createLinearGradient(0,0,0,124);
      grad.addColorStop(0,'rgba(4,8,18,.96)');
      grad.addColorStop(.65,'rgba(4,8,18,.72)');
      grad.addColorStop(1,'rgba(4,8,18,0)');
      rect(-pad,0,W+2*pad,124,grad);
      const p = this.player;
      const boss = this.enemies.find(e => e.alive && e.char.boss);
      const rival = match ? this.enemies[0] : boss || this.nearestEnemy(p);
      const drawSide = (f,i) => {
        if (!f) return;
        const color = i ? pink : blue, dir = i ? -1 : 1;
        const x = i ? 1250 : 30, align = i ? 'right' : 'left';
        const tag = match ? this.names[i] : i ? (f.rage ? '二阶段' : '') : '';
        text(f.char.name,x,33,24,'#fff',align);
        if (tag) text(tag,x+dir*151,32,17,color,align);
        const delayed = i ? f.hudDelayHp : this.hudDelayHp;
        const bar = (y,w,h,ratio,tint,trail=0) => {
          rect(x,y,dir*w,h,'#364052');
          if (trail > ratio) rect(x,y,dir*w*clamp(trail,0,1),h,'#fff3ce');
          rect(x,y,dir*w*clamp(ratio,0,1),h,tint);
        };
        bar(44,493,16,f.hp/f.maxHp,color,delayed/f.maxHp);
        bar(64,493,3,f.guardGauge/f.maxGuard(),'#e4eef5');
        if (match || !i) {
          bar(78,186,8,f.qi/100,gold);
          text(f.awakenT>0 ? '觉醒 '+Math.ceil(f.awakenT/60)+'s' : f.qi>=100 ? '奥义' : Math.floor(f.qi),x+dir*200,90,17,gold,align);
          if (f.input) {
            // The touch HUD used to hide all cooldown indicators. Every player can
            // now see the matching icon, status, and input for three arts + ultimate.
            const keys = touch ? ['↔','↑','↓','奥'] : i ? ['↔5','6','−','0'] : ['Q','E','R','I'];
            const moves = f.char.skills.slice(0,3).concat([f.char.ult]);
            moves.forEach((sk,k)=>{
              if (!sk) return;
              const ult = k === 3;
              const cd = Math.ceil((f.cds[sk.id] || 0)/60);
              const ready = !cd && f.qi >= (ult ? 100 : f.skillCost(sk));
              const cx = x+dir*(289+51*k), yy = 71, sz = 35;
              const im = RZ.Assets && RZ.Assets.get('skill_' + sk.id);
              rect(cx-sz/2-1,yy-1,sz+2,sz+2,ready ? (ult ? gold : color) : '#4a566b');
              rect(cx-sz/2,yy,sz,sz,'#0b1424');
              if (im) {
                ctx.save(); ctx.globalAlpha *= ready ? 1 : .48;
                ctx.drawImage(im,cx-sz/2,yy,sz,sz); ctx.restore();
              } else text(sk.icon || (ult?'★':'✦'),cx,yy+24,20,ready?color:'#8393ac');
              if (cd) {
                rect(cx-sz/2,yy,sz,sz,'rgba(4,8,18,.62)');
                text(cd+'s',cx,yy+24,15,'#fff');
              }
              text(keys[k],cx,119,13,ready?(ult?gold:color):'#a6b6cc');
            });
          }
        }
        if (match) {
          for(let k=0;k<2;k++) rect(x+dir*(450+k*25),21,dir*18,8,k<match.wins[i]?gold:'#536177');
        } else if (i) {
          text(Math.ceil(100*f.hp/f.maxHp)+'%',x-490,32,16,color,'left');
        } else if (this.team && !this.trial) {
          const team = this.team.filter((_,k)=>k!==this.teamIdx && this.teamHp[k]>0);
          const reserve = team.map(ch=>ch.name.split('·').pop()).join('  ');
          const cooldown = (label, cd) => cd > 0 ? '  '+label+Math.ceil(cd/RZ.FPS)+'s' : '';
          if (reserve) text(reserve + cooldown('援',this.assistCd) + cooldown('换',this.tagCd),x+490,32,17,'#b9c8d9','right');
        }
      };
      drawSide(p,0);
      if (this.trialState) {
        const trial = this.trialState;
        const next = RZ.TRIAL_ITEMS.find(item=>!trial.done[item.id]);
        text('连段试炼',640,49,25,gold);
        text(trial.guard ? '木桩 · 防御' : '木桩 · 站立',640,77,17,trial.guard?'#ffca74':'#b9c8d9');
        const f = trial.feedback;
        if (f && this.time - f.at < 110) {
          const labels = {hit:'命中', armor:'命中 · 霸体', block:'格挡', break:'破防', parry:'完美防御', immune:'未生效 · 无敌', whiff:'挥空'};
          const color = f.result === 'whiff'||f.result === 'immune'?'#b9c8d9':f.result==='block'||f.result==='break'||f.result==='parry'?'#ffca74':blue;
          const label = (labels[f.result] || '命中') + (f.damage ? '  −'+f.damage : '');
          ctx.font = 'bold 22px "Microsoft YaHei",sans-serif';
          const w = ctx.measureText(label).width + 40;
          rect(640-w/2,94,w,36,'rgba(4,10,23,.84)');
          text(label,640,119,22,color);
        }
        text('目标  '+trial.count+' / '+trial.total,1250,35,19,gold,'right');
        text(next ? next.name : '全部达成',1250,66,22,'#fff','right');
        text(this.trialHint(next && next.id,touch),1250,94,18,blue,'right');
        if (trial.notice && this.time-trial.notice.at<120)
          text('✓ '+trial.notice.label,1250,122,17,gold,'right');
        const moves = trial.moves;
        if (moves.length && this.time - moves[moves.length-1].at < 140) {
          const route = moves.map(m=>m.label).join(' › ');
          ctx.font = 'bold 19px "Microsoft YaHei",sans-serif';
          const w = ctx.measureText(route).width + 36;
          rect(640-w/2,665,w,36,'rgba(4,10,23,.84)');
          text(route,640,690,19,blue);
        }
      } else {
        drawSide(rival,1);
        if (match) {
          text(Math.ceil(this.remaining/RZ.FPS),640,54,45,this.remaining<=600?pink:'#fff');
          text('第 '+match.round+' 局',640,83,17,'#c8d2df');
        } else {
          text('第 '+this.stage.id+' 关',640,42,24);
          text('第 '+Math.max(1,this.waveIndex+1)+' / '+this.stage.waves.length+' 波',640,72,17,'#c8d2df');
          text('得分  '+this.totalScore,1250,91,17,'#c8d2df','right');
        }
      }
      if (this.combo && this.combo.count>1) {
        const left = this.combo.owner===p;
        text(this.combo.count+(this.combo.air ? ' 空连' : ' 连击'),left?34:1246,166,34,left?blue:pink,left?'left':'right');
      }
      if (match && (this.ready || this.finished) && !this.finishHold) {
        const status = this.ready ? (this.ready>25?'第 '+match.round+' 局':'开战！') : this.verdict;
        text(status,640,258,50,gold);
        if (this.finished) text(match.wins.join('  :  '),640,306,30);
      } else if (!this.dialogue && !match) {
        const banner = this.banner && (!this.trial || this.trialState.all);
        const message = banner ? this.banner.text : this.toast && this.toast.text;
        if (message && (!this.combo || this.combo.life<65) && !(this.camLift>8)) {
          const size = banner ? 26 : 18;
          ctx.font = 'bold '+size+'px "Microsoft YaHei",sans-serif';
          const w = Math.min(870,ctx.measureText(message).width+42);
          const top = this.trial ? 139 : 111;
          rect(640-w/2,top,w,42,'rgba(6,12,24,.76)');
          text(message,640,top+30,size,banner?gold:'#fff');
        }
      }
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
