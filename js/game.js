/* ============================================================
   界痕·零式 / RIFT ZERO — 主控：场景 / 选人 / 流程 / 存档 / 主循环
   ============================================================ */
window.RZ = window.RZ || {};

(function (RZ) {
  'use strict';

  const W = 1280, H = 720;
  const $ = id => document.getElementById(id);
  const SAVE_KEY = 'rift_zero_save_v1';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const hash = n => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

  function coverImage(ctx, img, x, y, w, h, zoom, ox, oy) {
    if (!img || !img.naturalWidth) return false;
    const iw = img.naturalWidth, ih = img.naturalHeight;
    const sc = Math.max(w / iw, h / ih) * (zoom || 1);
    const dw = iw * sc, dh = ih * sc;
    ctx.drawImage(img, x + (w - dw) / 2 + (ox || 0), y + (h - dh) / 2 + (oy || 0), dw, dh);
    return true;
  }

  function setBtnLabel(id, text) {
    const el = $(id);
    if (!el) return;
    const lab = el.querySelector('.btn-label');
    if (lab) lab.textContent = text;
    else if (el.firstChild && el.firstChild.nodeType === 3) el.firstChild.nodeValue = text + ' ';
    else el.textContent = text;
  }

  // 选人六维：条长按四名角色相对标定（旧版固定分母 → 速度/跳跃全员 100%、体重越重条越短）
  function statRows(s) {
    const rows = [
      ['体力', 'hp', s.hp, Math.round(s.hp)],
      ['速度', 'speed', s.speed, Math.round(s.speed * 10)],
      ['攻击', 'atk', s.atk, Math.round(s.atk * 100)],
      ['跳跃', 'jump', s.jump, Math.round(s.jump * 10)],
      ['防御', 'def', s.def, Math.round(s.def * 100)],
      ['体重', 'weight', s.weight, Math.round(s.weight * 100)]
    ];
    const all = RZ.ROSTER.map(c => c.stats);
    return rows.map(([label, key, v, val]) => {
      const vals = all.map(x => x[key]);
      const mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals);
      const pct = mx > mn ? Math.round(16 + 84 * (v - mn) / (mx - mn)) : 62;
      return [label, pct, val];
    });
  }

  class Game {
    constructor() {
      this.canvas = $('game');
      this.ctx = this.canvas.getContext('2d');
      this.scene = 'title';
      this.paused = false;
      this.touch = false;      // 触屏模式（首次触摸或粗指针设备自动开启）
      this.controls = RZ.Controls ? RZ.Controls.create(RZ, {
        isDuel: () => !!(this.battle && this.battle.duel),
        loadLayout: key => localStorage.getItem(key),
        saveLayout: (key,value) => localStorage.setItem(key,value),
        onEditor: open => {
          $('screen-pause').classList.toggle('active', !open);
          this.touchRect = null;
          this.render();
        },
        onPause: () => { if (this.scene === 'battle' && !this.paused) this.togglePause(); }
      }) : null;
      this.charIdx = 0;
      this.assistIdx = 1;      // 援护队友：默认下一名刻印者，可在选人页顶部更换
      this.trialMode = false;  // 连段试炼（自由练习场）
      this.diffIdx = 1;
      this.stageIdx = 0;
      this.totalScore = 0;
      this.carryHpRatio = 1;
      this.battle = null;
      this.t = 0;
      this.tick = 0;
      this.cardCanvases = [];
      this.rollers = [];
      this.save = this.loadSave();
      this.versus = new RZ.Versus(this);
      this.bindUI();
      this.bindExtraKeys();
      this.bindTouch();
      if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) this.enableTouch();
      this.buildRoster();
      this.buildAssistChips();
      this.buildDifficulties();
      this.refreshTitle();
      this.refreshSelect();
      this.resize();
      window.addEventListener('resize', () => this.resize());
      RZ.Audio.init();
      RZ.Audio.setBgm('menu');
      // 预加载原创立绘与背景图；主循环持续重绘，加载完成后自动显示
      if (RZ.Assets && RZ.Assets.load) RZ.Assets.load(() => {});
      this.last = performance.now();
      this.acc = 0;
      requestAnimationFrame(now => this.loop(now));
    }

    resize() {
      const style = getComputedStyle($('app'));
      const side = Math.max(parseFloat(style.paddingLeft), parseFloat(style.paddingRight));
      const h = window.innerHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      const s = Math.max(.01, Math.min((window.innerWidth - side * 2) / W, h / H));
      $('stage-wrap').style.transform = `scale(${s})`;
      // 战斗铺满横屏，菜单与 HUD 仍用居中的 1280 × 720 安全区。
      const wide = this.scene === 'battle' && this.battle;
      this.viewPad = wide ? Math.min(260, Math.max(0, Math.floor((window.innerWidth / s - W) / 2))) : 0;
      this.buttonPad = Math.max(0, Math.min(110, this.viewPad - side / s));
      const width = W + this.viewPad * 2;
      this.viewWidth = width;
      this.pixelScale = wide ? RZ.Perf.scale : 1;
      const bw = Math.round(width * this.pixelScale), bh = Math.round(H * this.pixelScale);
      if (this.canvas.width !== bw) this.canvas.width = bw;
      if (this.canvas.height !== bh) this.canvas.height = bh;
      this.touchRect = null;
      this.canvas.style.width = width + 'px';
      this.canvas.style.left = -this.viewPad + 'px';
      if (wide) {
        this.battle.viewPadX = this.viewPad;
        this.battle.updateCamera();
      }
    }

    loadSave() {
      try {
        const s = JSON.parse(localStorage.getItem(SAVE_KEY));
        if (s && typeof s === 'object') {
          return Object.assign({ best: 0, clears: 0, bestChar: '' }, s, {
            best: Number(s.best) || 0,
            clears: Number(s.clears) || 0
          });
        }
      } catch (e) {}
      return { best: 0, clears: 0, bestChar: '' };
    }

    writeSave() {
      try { localStorage.setItem(SAVE_KEY, JSON.stringify(this.save)); } catch (e) {}
    }

    /* ---------------- 场景切换 ---------------- */
    show(name) {
      RZ.Input.setBattle(name === 'battle');
      this.scene = name;
      $('assist-row').hidden = true;
      $('assist-toggle').setAttribute('aria-expanded', 'false');
      if (name !== 'pause') this.resize();
      document.querySelectorAll('.screen').forEach(el => el.classList.remove('active'));
      if (name !== 'battle') {
        const el = $('screen-' + name);
        if (el) { void el.offsetWidth; el.classList.add('active'); }
      }
      $('app').dataset.scene = name;
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    }

    refreshOptions() {
      $('btn-quality').textContent = RZ.Perf.low ? '画质：流畅' : '画质：自动';
      $('btn-vibrate').hidden = !RZ.Perf.supportsVibration;
      $('btn-vibrate').textContent = RZ.Perf.vibration ? '震动：开' : '震动：关';
    }

    refreshTitle() {
      this.roll($('title-best'), this.save.best);
      this.roll($('title-clears'), this.save.clears);
      $('title-best-char').textContent = this.save.bestChar || '—';
      const muted = RZ.Audio.isMuted();
      setBtnLabel('btn-mute', muted ? '音效：关' : '音效：开');
      setBtnLabel('btn-mute-pause', muted ? '音效：关' : '音效：开');
      const g = $('btn-mute-global');
      if (g) {
        g.textContent = muted ? '✕' : '♪';
        g.classList.toggle('muted', muted);
        g.setAttribute('aria-label', muted ? '取消静音 [M]' : '静音 [M]');
      }
    }

    toggleMute() {
      RZ.Audio.toggleMute();
      this.refreshTitle();
    }

    /* ---------------- 按钮与键盘 ---------------- */
    bindUI() {
      const bind = (id, fn) => {
        const el = $(id);
        if (!el) return;
        el.onclick = () => { if (el.blur) el.blur(); fn(); };
      };
      bind('btn-practice', () => this.startTrial());
      document.addEventListener('pointerdown', e => {
        if (!$('assist-row').hidden && !e.target.closest('#assist-toggle, #assist-row')) {
          $('assist-row').hidden = true;
          $('assist-toggle').setAttribute('aria-expanded', 'false');
        }
      });
      bind('assist-toggle', () => {
        const row = $('assist-row');
        row.hidden = !row.hidden;
        $('assist-toggle').setAttribute('aria-expanded', String(!row.hidden));
      });
      bind('more-stats', () => {
        const open = $('detail').classList.toggle('expanded');
        $('more-stats').textContent = open ? '返回招式 －' : '角色资料 ＋';
        $('more-stats').setAttribute('aria-expanded', String(open));
      });
      bind('btn-duel', () => this.versus.menu());
      bind('btn-start', () => { RZ.Audio.init(); RZ.Audio.play('select'); this.show('select'); this.refreshSelect(); });
      const syncLayout = () => {
        $('app').classList.toggle('classic', RZ.Input.classic);
        $('btn-layout').textContent = RZ.Input.classic ? '按键方案 · 方向技 ⇄' : '按键方案 · 直出 ⇄';
      };
      syncLayout();
      bind('btn-layout', () => { RZ.Input.setLayout(!RZ.Input.classic); syncLayout(); });
      bind('btn-help-more', () => {
        const advanced = document.querySelector('.help-panel').classList.toggle('advanced');
        $('btn-help-more').textContent = advanced ? '基础操作' : '进阶技巧';
      });
      bind('btn-help', () => { RZ.Audio.play('ui'); this.show('help'); });
      bind('btn-help-back', () => { RZ.Audio.play('ui'); this.refreshTitle(); this.show('title'); });
      bind('btn-mute', () => this.toggleMute());
      bind('btn-quality', () => { RZ.Perf.toggleLow(); this.refreshOptions(); });
      bind('btn-vibrate', () => { RZ.Perf.toggleVibration(); this.refreshOptions(); });
      bind('btn-mute-pause', () => this.toggleMute());
      bind('btn-mute-global', () => this.toggleMute());
      bind('btn-select-back', () => { RZ.Audio.play('ui'); this.refreshTitle(); this.show('title'); });
      bind('btn-go', () => this.startRun());
      bind('btn-trial', () => this.startTrial());
      bind('btn-touch-layout', () => { if (this.paused) this.controls.edit(true); });
      bind('btn-trial-guard', () => {
        if (!this.paused || !this.battle?.trialState) return;
        this.battle.toggleTrialGuard();
        this.refreshTrialGuard();
        RZ.Audio.play('ui');
      });
      bind('btn-resume', () => this.togglePause());
      bind('btn-retry-pause', () => this.retryStage());
      bind('btn-quit-pause', () => this.backToSelect());
      bind('btn-next', () => this.nextStage());
      bind('btn-retry', () => this.retryStage());
      bind('btn-quit', () => this.backToSelect());
      bind('btn-again', () => { RZ.Audio.play('select'); this.show('select'); this.refreshSelect(); });
      bind('btn-end-title', () => { RZ.Audio.play('ui'); this.refreshTitle(); this.show('title'); });
    }

    /* ---------------- 触屏（Web 移动端） ---------------- */
    enableTouch() {
      if (this.touch) return;
      this.touch = true;
      RZ.TOUCH = true;
      this.resize();
      const app = $('app');
      if (app) app.classList.add('touch-mode');
      const th = $('title-hint');
      if (th) th.textContent = '点击选择 · 战斗中左半屏滑动移动 · 建议横屏游玩';
      const sh = $('head-hint');
      if (sh) sh.textContent = '点击卡片切换角色 · 点击难度 · 连段试炼先热身 · 点击开始闯关';
      const ht = $('help-touch');
      if (ht) ht.style.display = '';
      if (this.scene === 'select') this.refreshSelect();
    }

    touchXY(clientX, clientY) {
      const r = this.touchRect || (this.touchRect = this.canvas.getBoundingClientRect());
      if (!r.width || !r.height) return { x: 0, y: 0 };
      return { x: (clientX - r.left) / r.width * this.viewWidth - this.viewPad, y: (clientY - r.top) / r.height * H };
    }

    bindTouch() {
      if (!this.controls) return;
      window.addEventListener('touchstart', () => this.enableTouch(), { passive: true });
      const cv = this.canvas;
      cv.addEventListener('touchstart', e => {
        if (this.scene !== 'battle' || (this.paused && !this.controls.editing)) return;
        e.preventDefault();
        this.enableTouch();
        RZ.Audio.init();
        const list = e.changedTouches || [];
        for (let i = 0; i < list.length; i++) {
          const t = list[i];
          const p = this.touchXY(t.clientX, t.clientY);
          this.controls.down(t.identifier, p.x, p.y, this.buttonPad);
        }
      }, { passive: false });
      cv.addEventListener('touchmove', e => {
        if (this.scene !== 'battle' || (this.paused && !this.controls.editing)) return;
        e.preventDefault();
        const list = e.changedTouches || [];
        for (let i = 0; i < list.length; i++) {
          const t = list[i];
          const p = this.touchXY(t.clientX, t.clientY);
          this.controls.move(t.identifier, p.x, p.y, this.buttonPad);
        }
      }, { passive: false });
      const end = e => {
        const list = e.changedTouches || [];
        for (let i = 0; i < list.length; i++) this.controls.up(list[i].identifier, e.type==='touchcancel');
      };
      cv.addEventListener('touchend', end, { passive: true });
      cv.addEventListener('touchcancel', end, { passive: true });
      const suspend = () => {
        this.controls.reset();
        RZ.Input.clear();
        if (this.scene === 'battle' && !this.paused) this.togglePause();
      };
      window.addEventListener('blur', suspend);
      document.addEventListener('visibilitychange', () => { if (document.hidden) suspend(); });
      window.addEventListener('resize', () => {
        if (this.touch && innerHeight > innerWidth) suspend();
      });
    }

    bindExtraKeys() {
      window.addEventListener('keydown', e => {
        if (e.repeat) return;
        const code = e.code || e.key;
        if (code === 'KeyM' || e.key === 'm' || e.key === 'M') {
          this.toggleMute();
          return;
        }
        if (this.scene === 'duel') this.versus.key(code);
        if (code === 'KeyT' && this.scene === 'title') { this.startTrial(); return; }
        if (code === 'KeyV' && this.scene === 'title') this.versus.menu();
        if (code === 'KeyH' && this.scene === 'title') {
          RZ.Audio.play('ui'); this.show('help'); return;
        }
        if (code === 'KeyR' && this.scene === 'battle' && this.paused && !this.controls.editing) {
          this.retryStage(); return;
        }
        if (this.scene === 'select' && /^Digit[1-8]$/.test(code)) {
          const idx = Number(code.slice(5)) - 1;
          if (idx < RZ.ROSTER.length) this.selectCard(idx);
        }
        if (code === 'KeyT' && this.scene === 'select') { this.startTrial(); return; }
      });
    }

    buildRoster() {
      const box = $('roster');
      RZ.ROSTER.forEach((c, i) => {
        const slot = document.createElement('div');
        slot.className = 'card-slot';
        slot.style.setProperty('--el', c.color);
        const card = document.createElement('div');
        card.className = 'char-card';
        card.tabIndex = 0;
        card.setAttribute('role', 'button');
        card.setAttribute('aria-label', '选择 ' + c.name);
        card.innerHTML = `<canvas width="200" height="266"></canvas>
          <div class="card-shade"></div>
          <div class="card-key">0${i + 1}</div>
          <div class="card-info"><div class="card-name">${c.name}</div><div class="card-role">${c.element}</div></div>`;
        card.onclick = () => this.selectCard(i);
        card.onkeydown = e => {
          if (e.code !== 'Enter' && e.code !== 'Space' && e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          e.stopPropagation();
          if (!e.repeat) this.selectCard(i);
        };
        card.ondblclick = () => { this.charIdx = i; this.refreshSelect(); this.startRun(); };
        slot.appendChild(card);
        box.appendChild(slot);
        this.cardCanvases.push(card.querySelector('canvas'));
      });
    }

    buildAssistChips() {
      const row = $('assist-row');
      if (!row) return;
      RZ.ROSTER.forEach((c, i) => {
        const b = document.createElement('button');
        b.className = 'assist-chip';
        b.dataset.idx = String(i);
        b.style.setProperty('--el', c.color);
        b.title = '援护：' + c.name + ' — ' + (c.assist ? c.assist.name : '');
        b.innerHTML = '<img alt=""><span>' + c.name.split('·').pop() + '</span>';
        // 选人援护头像：v3_face → 旧 portrait（主役）/ chibi（宿敌）→ chibi 二级兜底
        const chain = ['assets/v3_face_' + c.id + '.webp'];
        if (c.face !== 'chibi') chain.push('assets/portrait_' + c.id + '.webp');
        chain.push('assets/chibi_' + c.id + '.webp');
        const chipImg = b.querySelector('img');
        let step = 0;
        chipImg.onerror = function () {
          step++;
          if (step < chain.length) chipImg.src = chain[step];
          else chipImg.onerror = null;
        };
        chipImg.src = chain[0];
        b.onclick = () => {
          if (b.blur) b.blur();
          $('assist-row').hidden = true;
          $('assist-toggle').setAttribute('aria-expanded','false');
          if (i === this.charIdx || i === this.assistIdx) return;
          this.assistIdx = i;
          this.refreshSelect();
          RZ.Audio.play('ui');
        };
        row.appendChild(b);
      });
    }

    buildDifficulties() {
      const row = $('diff-row');
      RZ.DIFFICULTIES.forEach((d, i) => {
        const b = document.createElement('button');
        b.className = 'diff-btn';
        b.innerHTML = `<div class="diff-top"><span>${d.name}</span><span class="diff-mult">×${d.score.toFixed(1)}</span></div><small>${d.desc}</small>`;
        b.onclick = () => {
          if (b.blur) b.blur();
          this.diffIdx = i;
          this.refreshSelect();
          RZ.Audio.play('ui');
        };
        row.appendChild(b);
      });
    }

    selectCard(i) {
      if (i === this.charIdx) return;
      this.charIdx = i;
      // 主战与援护不能是同一人：如果选中了当前援护，把援护换成下一名角色
      if (this.assistIdx === i) this.assistIdx = (i + 1) % RZ.ROSTER.length;
      this.refreshSelect();
      RZ.Audio.play('ui');
    }

    refreshSelect() {
      if (this.assistIdx === this.charIdx) this.assistIdx = (this.charIdx + 1) % RZ.ROSTER.length;
      document.querySelectorAll('.card-slot').forEach((el, i) => {
        el.classList.toggle('selected', i === this.charIdx);
        el.style.setProperty('--el', RZ.ROSTER[i].color);
        el.querySelector('.char-card').setAttribute('aria-pressed', String(i === this.charIdx));
      });
      document.querySelectorAll('.assist-chip').forEach((el, i) => {
        el.classList.toggle('active', i === this.assistIdx);
        el.classList.toggle('disabled', i === this.charIdx);
        el.disabled = i === this.charIdx;
        el.setAttribute('aria-pressed', String(i === this.assistIdx));
      });
      document.querySelectorAll('.diff-btn').forEach((el, i) => {
        el.classList.toggle('active', i === this.diffIdx);
        el.setAttribute('aria-pressed', String(i === this.diffIdx));
      });
      const c = RZ.ROSTER[this.charIdx];
      const s = c.stats;
      $('assist-toggle').textContent = '援护　' + RZ.ROSTER[this.assistIdx].name + '  ▾';
      const detail = $('detail');
      if (detail) detail.style.setProperty('--el', c.color);
      $('d-name').textContent = c.name;
      $('d-en').textContent = c.title + ' · ' + c.element;
      $('d-quote').textContent = c.tagline;
      $('d-tag').textContent = c.element + '   ·   上手难度 ' + '★'.repeat(c.difficulty) + '☆'.repeat(4 - c.difficulty) +
        '   ·   空中瞬步 ×' + (s.airDash || 0);
      $('d-element-badge').textContent = c.element;
      $('d-bio').textContent = c.bio;
      const pas = c.passive;
      const pasEl = $('d-passive');
      if (pasEl) pasEl.innerHTML = pas
        ? `<span class="passive-tag">专属被动</span><b>${pas.name}</b><span>${pas.desc}</span>`
        : '';
      $('d-stats').innerHTML = statRows(s)
        .map(([label, pct, val]) => `<div class="stat-row"><span>${label}</span><div class="stat-bar"><i style="width:${pct}%"></i></div><em>${val}</em></div>`).join('');
      $('d-skills').innerHTML = c.skills.map((sk, i) =>
        `<div class="skill-item"><img class="skill-icon" src="assets/skill_${sk.id}.webp" alt="" aria-hidden="true"><span class="sk-key">${(this.touch ? ['↔技','↑技','↓技'] : RZ.Input.skillKeys())[i]}</span><b>${sk.name}</b><em>${sk.cost} 气 / ${(sk.cd / 60).toFixed(1)}s</em><span>${sk.desc}</span></div>`
      ).concat(`<div class="skill-item ult"><img class="skill-icon" src="assets/skill_${c.ult.id}.webp" alt="" aria-hidden="true"><span class="sk-key">${this.touch ? '奥义' : 'I'}</span><b>${c.ult.name}</b><em>100 气</em><span>${c.ult.desc}</span></div>`).join('');
    }

    /* ---------------- 流程 ---------------- */
    startRun() {
      RZ.Audio.init();
      RZ.Audio.play('select');
      this.trialMode = false;
      this.stageIdx = 0;
      this.totalScore = 0;
      this.carryHpRatio = 1;
      this.startStage(0);
    }

    // 连段试炼：木桩自由练习 + 目标清单（不计分、不设失败，随时暂停返回选人）
    startTrial() {
      RZ.Audio.init();
      RZ.Audio.play('select');
      this.trialMode = true;
      this.stageIdx = 0;
      this.totalScore = 0;
      this.carryHpRatio = 1;
      this.startStage(0);
    }

    startStage(idx) {
      this.stageIdx = idx;
      this.battle = new RZ.Battle(this, RZ.ROSTER[this.charIdx].id, idx,
        RZ.DIFFICULTIES[this.diffIdx], this.carryHpRatio, this.totalScore, RZ.ROSTER[this.assistIdx].id, !!this.trialMode);
      RZ.FX.clear();
      RZ.Input.clear();
      if (this.controls) this.controls.reset();
      this.paused = false;
      this.show('battle');
    }

    retryStage() {
      if (this.battle && this.battle.duel) return this.versus.start();
      RZ.Audio.play('select');
      this.paused = false;
      this.startStage(this.stageIdx);
    }

    backToSelect() {
      if (this.battle && this.battle.duel) return this.versus.menu();
      RZ.Audio.play('ui');
      this.paused = false;
      this.trialMode = false;
      this.battle = null;
      RZ.Input.clear();
      if (this.controls) this.controls.reset();
      RZ.Audio.setBgm('menu');
      this.show('select');
      this.refreshSelect();
    }

    refreshTrialGuard() {
      const btn = $('btn-trial-guard'), trial = this.battle?.trialState;
      if (!btn) return;
      btn.hidden = !trial;
      if (trial) btn.textContent = trial.guard ? '木桩：防御 · 切换' : '木桩：站立 · 切换';
    }

    togglePause() {
      if (this.scene !== 'battle') return;
      if (this.controls && this.controls.editing) { this.controls.edit(false); return; }
      this.paused = !this.paused;
      RZ.Audio.play('ui');
      if (this.controls) this.controls.reset();
      RZ.Input.clear();
      if (this.paused) {
        this.battle.clearPendingInputs();
        this.pausedT = this.t;
        const st = RZ.STAGES[this.stageIdx];
        const pz = $('pause-stage');
        setBtnLabel('btn-retry-pause', this.battle.duel ? '重开比赛' : '重试本关');
        if (pz) pz.textContent = this.battle.duel ? '自由对战 · ' + st.name + ' / 第 ' + this.versus.round + ' 局' : this.trialMode
          ? `连段试炼 · 自由练习  /  ${RZ.ROSTER[this.charIdx].name}`
          : `STAGE ${st.id} · ${st.name}  /  ${RZ.DIFFICULTIES[this.diffIdx].name}`;
        this.refreshOptions();
        this.refreshTrialGuard();
        this.show('pause');
        // 战斗画面保留在底层，暂停层半透明覆盖
        this.scene = 'battle';
        $('app').dataset.scene = 'battle';
      } else {
        this.show('battle');
        RZ.Input.clear();
      }
    }

    onBattleEnd(win, result) {
      RZ.Input.clear();
      if (this.controls) this.controls.reset();
      if (!win) {
        const st = RZ.STAGES[this.stageIdx];
        $('defeat-stage').textContent = `STAGE ${st.id} · ${st.name}  /  ${RZ.DIFFICULTIES[this.diffIdx].name}`;
        $('defeat-score-line').textContent = `本轮累计得分 ${this.battle ? this.battle.totalScore : this.totalScore}`;
        RZ.Audio.setBgm('menu');
        this.show('defeat');
        return;
      }
      this.totalScore = this.battle.totalScore;
      const diff = RZ.DIFFICULTIES[this.diffIdx];
      this.carryHpRatio = Math.min(1, this.battle.player.hp / this.battle.player.maxHp + diff.heal);
      if (this.stageIdx >= RZ.STAGES.length - 1) {
        this.finishEnding();
        return;
      }
      const st = RZ.STAGES[this.stageIdx];
      $('r-stage').textContent = `STAGE ${st.id} · ${st.name}  /  ${diff.name}`;
      const rank = result.rank || 'C';
      const rankBox = $('r-rank-box');
      rankBox.className = 'rank-box rank-' + rank;
      $('r-rank').textContent = rank;
      $('r-rank-sub').textContent = { S: '完美压制', A: '优秀通关', B: '稳健突破', C: '险胜过关' }[rank] || '突破成功';
      this.roll($('r-score'), result.score);
      this.roll($('r-total'), this.totalScore);
      this.roll($('r-combo'), result.maxCombo, ' HITS');
      this.roll($('r-time'), Math.floor(result.time / 60), 's');
      this.roll($('r-hp'), Math.round(result.hpRatio * 100), '%');
      $('r-detail').textContent = `${this.battle.stats.kos} / ${Math.round(result.damageTaken || 0)}`;
      $('r-story').textContent = result.clearText;
      const parryTxt = (result.parries ? `完美防御 ${result.parries} 次  ·  ` : '') +
        (result.counters ? `破招 ${result.counters} 次  ·  ` : '');
      $('r-heal').textContent = `${parryTxt}下一关恢复 ${Math.round(diff.heal * 100)}% 体力 · 继承 ${Math.round(this.carryHpRatio * 100)}%`;
      RZ.Audio.setBgm('menu');
      this.show('clear');
    }

    nextStage() {
      RZ.Audio.play('select');
      this.startStage(Math.min(RZ.STAGES.length - 1, this.stageIdx + 1));
    }

    finishEnding() {
      const c = RZ.ROSTER[this.charIdx];
      const diff = RZ.DIFFICULTIES[this.diffIdx];
      const isNewBest = this.totalScore > this.save.best;
      this.save.clears++;
      if (isNewBest) {
        this.save.best = this.totalScore;
        this.save.bestChar = c.name;
      }
      this.writeSave();
      $('ending-text').textContent = `${c.name}以「${c.ult.name}」贯穿了裂界之主·渊。${c.tagline} 三界的灵脉重新合流，沉钟回廊的钟声再次响起，熔铁工坊的炉火转为温光，虚月恢复圆满。在「${diff.name}」难度下，刻印者以 ${this.totalScore} 分完成零式封印，名字被写入界痕纪年${isNewBest ? '，并刷新了历史最高纪录' : ''}。`;
      this.roll($('e-score'), this.totalScore);
      this.roll($('e-best'), this.save.best);
      $('e-char').textContent = c.name;
      $('ending-meta').textContent = `难度 ${diff.name} ×${diff.score.toFixed(1)}  ·  累计通关 ${this.save.clears} 次  ·  最佳刻印者 ${this.save.bestChar || c.name}`;
      RZ.Audio.setBgm('menu');
      this.save.best > 0 && RZ.Audio.play('win');
      this.show('ending');
    }

    /* ---------------- 数字滚动 ---------------- */
    roll(el, to, suffix) {
      if (!el) return;
      const v = Math.max(0, Math.round(Number(to) || 0));
      const suf = suffix || '';
      if (el.dataset.rollTo === String(v) && el.dataset.rollSuffix === suf && el.textContent === v + suf) return;
      el.dataset.rollTo = String(v);
      el.dataset.rollSuffix = suf;
      this.rollers = this.rollers.filter(r => r.el !== el);
      this.rollers.push({ el, from: 0, to: v, suffix: suf, start: performance.now(), dur: 700, popped: false });
      el.textContent = '0' + suf;
    }

    updateRollers() {
      if (!this.rollers.length) return;
      const now = performance.now();
      const rest = [];
      for (const r of this.rollers) {
        const p = clamp((now - r.start) / r.dur, 0, 1);
        const e = 1 - Math.pow(1 - p, 3);
        r.el.textContent = Math.round(r.from + (r.to - r.from) * e) + r.suffix;
        if (p >= 1) {
          if (!r.popped) {
            r.popped = true;
            r.el.classList.remove('count-pop');
            void r.el.offsetWidth;
            r.el.classList.add('count-pop');
          }
        } else rest.push(r);
      }
      this.rollers = rest;
    }

    /* ---------------- 全局按键 ---------------- */
    handleGlobalKeys() {
      const I = RZ.Input;
      const activeBtn = document.activeElement && document.activeElement.tagName === 'BUTTON';
      if (I.pressed('pause') || I.pressed('back')) {
        if (this.scene === 'battle') this.togglePause();
        else if (this.scene === 'help') { RZ.Audio.play('ui'); this.show('title'); }
        else if (this.scene === 'duel') { this.refreshTitle(); this.show('title'); }
        else if (this.scene === 'select') {
          RZ.Audio.play('ui');
          if (!$('assist-row').hidden) $('assist-toggle').click();
          else this.show('title');
        }
        else if (this.scene === 'defeat') this.backToSelect();
        else if (this.scene === 'ending') { RZ.Audio.play('ui'); this.refreshTitle(); this.show('title'); }
        return;
      }
      if (I.pressed('confirm')) {
        if (activeBtn) return; // 交给聚焦按钮的原生 Enter/Space 激活
        if (this.scene === 'title') { RZ.Audio.play('select'); this.show('select'); this.refreshSelect(); }
        else if (this.scene === 'duel') this.versus.start();
        else if (this.scene === 'select') this.startRun();
        else if (this.scene === 'help') { RZ.Audio.play('ui'); this.show('title'); }
        else if (this.scene === 'clear') this.nextStage();
        else if (this.scene === 'defeat') this.retryStage();
        else if (this.scene === 'ending') { RZ.Audio.play('select'); this.show('select'); this.refreshSelect(); }
        else if (this.scene === 'battle' && this.paused) this.togglePause();
      }
      if (this.scene !== 'select') return;
      if (I.pressed('left')) this.selectCard((this.charIdx + RZ.ROSTER.length - 1) % RZ.ROSTER.length);
      if (I.pressed('right')) this.selectCard((this.charIdx + 1) % RZ.ROSTER.length);
      if (I.pressed('up')) {
        this.diffIdx = (this.diffIdx + RZ.DIFFICULTIES.length - 1) % RZ.DIFFICULTIES.length;
        this.refreshSelect(); RZ.Audio.play('ui');
      }
      if (I.pressed('down')) {
        this.diffIdx = (this.diffIdx + 1) % RZ.DIFFICULTIES.length;
        this.refreshSelect(); RZ.Audio.play('ui');
      }
    }

    step() {
      this.tick++;
      this.handleGlobalKeys();
      if (this.scene === 'battle' && this.battle && !this.paused) this.battle.update();
      RZ.Input.endFrame();
    }

    loop(now) {
      let dt = now - this.last;
      this.last = now;
      if (!Number.isFinite(dt) || dt < 0) dt = 0;
      try {
        const active = this.scene === 'battle' && !this.paused;
        const n = RZ.Perf.advance(this, dt, active);
        if (active && this.scene === 'battle' && this.pixelScale !== RZ.Perf.scale) this.resize();
        // 高刷新率屏幕上跳过重复逻辑帧的整场重绘。
        if (n || this.t !== this.tick) {
          this.t = this.tick;
          this.render();
        }
      } catch (e) {
        // 异常中断 save/restore 时清掉残留变换与裁剪，下一帧从默认状态重绘。
        if (this.ctx.reset) this.ctx.reset();
        else this.canvas.width = this.canvas.width;
        const msg = String(e && e.message || e);
        if (this._loopErr !== msg) { this._loopErr = msg; console.error('[RZ] frame error:', e); }
      }
      requestAnimationFrame(t2 => this.loop(t2));
    }

    /* ---------------- 动态背景绘制 ---------------- */
    rgba(hex, a) {
      return RZ.Art && RZ.Art.rgba ? RZ.Art.rgba(hex, a) : hex;
    }

    drawLightBands(ctx, t, c1, c2) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 3; i++) {
        const x = ((t * (0.45 + i * 0.14) + i * 460) % (W + 620)) - 360;
        const col = i % 2 ? c1 : c2;
        const g = ctx.createLinearGradient(x, 0, x + 240, H);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(0.5, this.rgba(col, 0.065));
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(x, 0); ctx.lineTo(x + 110, 0); ctx.lineTo(x + 350, H); ctx.lineTo(x + 240, H);
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }

    drawParticles(ctx, t, colors, count) {
      ctx.save();
      for (let i = 0; i < count; i++) {
        const sp = 0.18 + hash(i * 3.7) * 0.55;
        const x = ((hash(i * 5.1) * (W + 120) + t * sp * 0.45) % (W + 120)) - 60;
        const y = ((hash(i * 9.3) * (H + 120) - t * sp * 0.8 + (H + 120) * 10) % (H + 120)) - 60;
        const tw = 0.35 + 0.65 * Math.abs(Math.sin(t * 0.025 + i * 1.7));
        const sz = 1.2 + hash(i * 2.3) * 2.4;
        ctx.globalAlpha = tw * 0.72;
        ctx.fillStyle = colors[i % colors.length];
        if (i % 5 === 0) {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(t * 0.012 + i);
          ctx.fillRect(-sz, -sz, sz * 2, sz * 2);
          ctx.restore();
        } else {
          ctx.beginPath(); ctx.arc(x, y, sz, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.restore();
    }

    drawVignette(ctx, leftAlpha) {
      const g = ctx.createRadialGradient(W * 0.58, H * 0.46, H * 0.22, W * 0.55, H * 0.5, W * 0.78);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(2,4,10,0.78)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      const lg = ctx.createLinearGradient(0, 0, W * 0.72, 0);
      lg.addColorStop(0, `rgba(4,7,16,${leftAlpha})`);
      lg.addColorStop(1, 'rgba(4,7,16,0)');
      ctx.fillStyle = lg; ctx.fillRect(0, 0, W, H);
      const bg = ctx.createLinearGradient(0, H * 0.68, 0, H);
      bg.addColorStop(0, 'rgba(4,7,16,0)');
      bg.addColorStop(1, 'rgba(4,7,16,0.85)');
      ctx.fillStyle = bg; ctx.fillRect(0, H * 0.68, W, H * 0.32);
    }

    drawFeatheredPortrait(ctx, c, x, y, w, h, t) {
      if (!this._fc || this._fc.width !== w || this._fc.height !== h) {
        this._fc = document.createElement('canvas');
        this._fc.width = w; this._fc.height = h;
      }
      const oc = this._fc.getContext('2d');
      oc.clearRect(0, 0, w, h);
      RZ.Art.drawPortrait(oc, c, 0, 0, w, h, t, {});
      oc.globalCompositeOperation = 'destination-in';
      const m = oc.createRadialGradient(w * 0.5, h * 0.45, w * 0.14, w * 0.5, h * 0.5, w * 0.72);
      m.addColorStop(0, 'rgba(0,0,0,1)');
      m.addColorStop(0.72, 'rgba(0,0,0,.85)');
      m.addColorStop(1, 'rgba(0,0,0,0)');
      oc.fillStyle = m; oc.fillRect(0, 0, w, h);
      oc.globalCompositeOperation = 'source-over';
      ctx.save(); ctx.globalAlpha = 0.92; ctx.drawImage(this._fc, x, y); ctx.restore();
    }

    drawTitleScene(ctx, t) {
      const key = RZ.Assets && RZ.Assets.get('title_key');
      if (key) {
        coverImage(ctx, key, 0, 0, W, H, 1.05, Math.sin(t * 0.006) * 12, Math.cos(t * 0.005) * 7);
      } else {
        RZ.Art.drawBackground(ctx, 'apex', t * 0.45, 2200, t, W, H);
        this.drawFeatheredPortrait(ctx, RZ.ROSTER[1], 900, 210, 230, 330, t);
        this.drawFeatheredPortrait(ctx, RZ.ROSTER[0], 745, 140, 270, 390, t);
      }
      this.drawVignette(ctx, 0.24);
    }

    drawSelectScene(ctx, t) {
      const bg = RZ.Assets && RZ.Assets.bg('street');
      if (bg) coverImage(ctx, bg, 0, 0, W, H, 1.06, Math.sin(t * 0.004) * 14, 0);
      else RZ.Art.drawBackground(ctx, 'street', t * 0.2, 1800, t, W, H);
      ctx.fillStyle = 'rgba(4,7,16,0.55)'; ctx.fillRect(0, 0, W, H);
      const c = RZ.ROSTER[this.charIdx];
      const aura = ctx.createRadialGradient(880, 260, 20, 880, 300, 520);
      aura.addColorStop(0, this.rgba(c.color, 0.17));
      aura.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = aura; ctx.fillRect(0, 0, W, H);
      this.drawLightBands(ctx, t, c.color, '#ff4d8d');
      this.drawParticles(ctx, t, [c.color, '#5fe2ff', '#ffffff'], 42);
      this.drawVignette(ctx, 0.24);
    }

    drawMenuScene(ctx, t) {
      const theme = this.scene === 'defeat' ? 'apex'
        : this.scene === 'ending' ? 'moon'
        : this.scene === 'clear' ? 'street' : 'bell';
      const bg = RZ.Assets && RZ.Assets.bg(theme);
      if (bg) coverImage(ctx, bg, 0, 0, W, H, 1.06, Math.sin(t * 0.003) * 16, 0);
      else RZ.Art.drawBackground(ctx, theme, t * 0.25, 1800, t, W, H);
      ctx.fillStyle = 'rgba(3,5,12,0.64)'; ctx.fillRect(0, 0, W, H);
      const accent = this.scene === 'defeat' ? '#ff4d8d' : this.scene === 'ending' || this.scene === 'clear' ? '#ffd45c' : '#5fe2ff';
      const aura = ctx.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, 560);
      aura.addColorStop(0, this.rgba(accent, 0.14));
      aura.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = aura; ctx.fillRect(0, 0, W, H);
      this.drawLightBands(ctx, t, accent, '#5fe2ff');
      this.drawParticles(ctx, t, [accent, '#5fe2ff', '#ffffff'], 48);
      this.drawVignette(ctx, 0.18);
    }

    drawPortraitOn(ctx, img, c, x, y, w, h, t, selected) {
      ctx.clearRect(x, y, w, h);
      if (img && img.naturalWidth) {
        const g = ctx.createRadialGradient(x + w * 0.5, y + h * 0.36, 8, x + w * 0.5, y + h * 0.5, w * 0.95);
        g.addColorStop(0, this.rgba(c.color, 0.42));
        g.addColorStop(0.55, this.rgba(c.dark, 0.92));
        g.addColorStop(1, '#060a15');
        ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
        const floatY = Math.sin(t * 0.03 + x * 0.01) * 3;
        // v3 为 3:4 上半身裁切：限制横向裁切并向下偏置，避免头部被裁或武器被截断
        if (RZ.Art && RZ.Art.drawAssetFit) {
          RZ.Art.drawAssetFit(ctx, img, x, y, w, h, selected ? 1.08 : 1.03,
            { maxCropX: 1.12, yBias: 0.62, oy: floatY + (selected ? 4 : 2) });
        } else {
          coverImage(ctx, img, x, y, w, h, selected ? 1.08 : 1.03, 0, floatY + (selected ? 4 : 2));
        }
        if (selected) {
          ctx.strokeStyle = this.rgba(c.color, 0.45);
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(x + w * 0.5, y + h * 0.46, w * 0.42, t * 0.008, t * 0.008 + Math.PI * 1.45); ctx.stroke();
        }
      } else {
        RZ.Art.drawPortrait(ctx, c, x, y, w, h, t, { selected });
      }
    }

    drawSelectCanvases(t) {
      this.cardCanvases.forEach((cv, i) => {
        const c = RZ.ROSTER[i];
        // 选人卡优先 v3_face_<id>
        const img = RZ.Assets && (RZ.Assets.face ? RZ.Assets.face(c.id) : RZ.Assets.portrait(c.id));
        this.drawPortraitOn(cv.getContext('2d'), img, c, 0, 0, cv.width, cv.height, t + i * 26, i === this.charIdx);
      });
      const dp = $('detail-portrait');
      if (dp) {
        const c = RZ.ROSTER[this.charIdx];
        // 详情大图优先 v3_portrait_<id>
        const img = RZ.Assets && RZ.Assets.portrait(c.id);
        this.drawPortraitOn(dp.getContext('2d'), img, c, 0, 0, dp.width, dp.height, t, true);
      }
    }

    render() {
      const ctx = this.ctx, t = this.t;
      if (this.scene === 'battle' && this.battle) {
        ctx.setTransform(this.pixelScale, 0, 0, this.pixelScale, this.viewPad * this.pixelScale, 0);
        this.battle.draw(ctx, this.paused ? this.pausedT : t);
        if (this.touch && this.controls && (!this.paused || this.controls.editing)) {
          ctx.save();
          ctx.setTransform(this.pixelScale, 0, 0, this.pixelScale, this.viewPad * this.pixelScale, 0);
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = 'source-over';
          this.controls.draw(ctx, this.battle, t, this.buttonPad);
          ctx.restore();
        }
        this.updateRollers();
        return;
      }
      if (this.scene === 'title') this.drawTitleScene(ctx, t);
      else if (this.scene === 'select') {
        this.drawSelectScene(ctx, t);
        this.drawSelectCanvases(t);
      } else this.drawMenuScene(ctx, t);
      this.updateRollers();
    }
  }

  window.addEventListener('DOMContentLoaded', () => { RZ.game = new Game(); });
})(window.RZ);
