// 自由对战共享战斗物理与判定，局分只保存在本场比赛内。
(function (RZ) {
  'use strict';
  const colors = ['#62edff', '#ff7995'];
  const labels = cpu => ['1P', cpu ? 'CPU' : '2P'];
  const $ = id => document.getElementById(id);

  class Versus {
    constructor(game) {
      this.game = game;
      this.picks = [0, 1];
      this.stage = 0;
      this.cpu = true;
    }

    menu(result = '') {
      const g = this.game;
      g.battle = null;
      g.paused = false;
      RZ.Input.setSplit(false);
      RZ.Audio.setBgm('menu');
      if (g.scene !== 'duel') g.show('duel');
      const sides = labels(this.cpu);
      const fighters = this.picks.map(i => RZ.ROSTER[i]);
      $('screen-duel').innerHTML = `
        <header><h2>自由对战 <small>VERSUS</small></h2>
          <button class="btn ${this.cpu ? 'primary' : ''}" id="vs-ai">人机对战</button>
          <button class="btn ${this.cpu ? '' : 'primary'}" id="vs-local">本地双人</button>
          <button class="btn ghost" id="vs-back">返回 <kbd>ESC</kbd></button>
        </header>
        <div class="vs-lineup">
          ${fighters.map((c,i) => `<section style="--side:${colors[i]}">
            <img src="assets/v3_portrait_${c.id}.webp" alt="${c.name}">
            <article><strong>${sides[i]}</strong><h2>${c.name}</h2>
            <p style="color:var(--side)">${c.passive.style}</p>
            ${c.skills.map((sk,n) => `<div class="vs-skill"><img class="vs-skill-icon" src="assets/skill_${sk.id}.webp" alt="" aria-hidden="true"><b>${(g.touch && this.cpu ? ['↔技','↑技','↓技'] : i ? (this.cpu ? ['','',''] : ['↔5','6','−']) : RZ.Input.skillKeys())[n]}</b> ${sk.name}</div>`).join('')}
            </article>
            <footer>
              <button data-swap="${i}" data-dir="-1" aria-label="上一位">◀</button>
              ${g.touch && this.cpu ? '' : i ? '← / →' : 'A / D'} 选择角色
              <button data-swap="${i}" data-dir="1" aria-label="下一位">▶</button>
            </footer>
          </section>`).join('')}
          <em>VS</em>
        </div>
        <div class="vs-maps">${RZ.STAGES.map((st,i) => `<button data-map="${i}" class="${i===this.stage?'chosen':''}" style="background-image:linear-gradient(0deg,#050c1c 0%,transparent 100%),url(assets/bg_${st.theme}.webp)"><span class="vs-terrain" aria-hidden="true">${RZ.Battle.preview(st.theme).map(l=>`<i style="left:${l.x}%;top:${l.top}%;width:${l.w}%"></i>`).join('')}</span>${st.name}</button>`).join('')}</div>
        <div class="vs-bottom">
          <div><p>三局两胜　·　每局 99 秒　·　超时按剩余体力比例判胜</p>
          <small>${this.cpu ? (g.touch ? '点远攻发射气弹，配合方向释放三招' : 'A / D 选角色　← / → 选对手　↑ / ↓ 选场地') : '<span class="vs-keyline">1P　A/D 移动 · '+(RZ.Input.classic ? 'K 跳 · J 轻 H 重 · L 瞬步 · S/Shift 防 · U 远攻 · I 奥义 · B 觉醒' : 'W 跳 · J 轻 K 重 · L 瞬步 · U/Shift 防 · F 远攻 · I 奥义 · O 觉醒')+'</span><span class="vs-keyline">2P　←/→ 移动 · ↑ 跳 ↓ 蹲 · 7 轻 8 重 · 9 瞬步 · 4 防 · 5 远攻 · 0 奥义 · = 觉醒</span>'}</small></div>
          <button class="btn primary btn-go" id="vs-start">${result?'再战一场':'开始对战'} <kbd>ENTER</kbd></button>
        </div>
        ${result ? `<div class="vs-result">${result}</div>` : ''}`;
      $('vs-ai').onclick = () => { this.cpu = true; this.menu(); };
      $('vs-local').onclick = () => { this.cpu = false; this.menu(); };
      $('vs-back').onclick = () => { g.refreshTitle(); g.show('title'); };
      $('vs-start').onclick = () => this.start();
      document.querySelectorAll('[data-swap]').forEach(b => b.onclick = () => this.swap(+b.dataset.swap, +b.dataset.dir));
      document.querySelectorAll('[data-map]').forEach(b => b.onclick = () => { this.stage = +b.dataset.map; this.menu(); });
    }

    swap(i, d) {
      const n = RZ.ROSTER.length;
      this.picks[i] = (this.picks[i] + d + n) % n;
      RZ.Audio.play('ui');
      this.menu();
    }

    key(code) {
      if (code === 'KeyA' || code === 'KeyD') this.swap(0, code === 'KeyA' ? -1 : 1);
      if (code === 'ArrowLeft' || code === 'ArrowRight') this.swap(1, code === 'ArrowLeft' ? -1 : 1);
      if (code === 'ArrowUp' || code === 'ArrowDown') {
        const n = RZ.STAGES.length;
        this.stage = (this.stage + n + (code === 'ArrowUp' ? -1 : 1)) % n;
        this.menu();
      }
    }

    start() {
      this.wins = [0, 0];
      this.round = 0;
      this.next();
    }

    next() {
      this.round++;
      const g = this.game;
      g.paused = false;
      g.stageIdx = this.stage;
      if (g.controls) g.controls.reset();
      RZ.Input.setSplit(!this.cpu);
      RZ.FX.clear();
      g.battle = new RZ.Duel(g, this);
      g.show('battle');
    }
  }

  RZ.Versus = Versus;
})(window.RZ);
