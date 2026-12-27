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
            <p>${c.title} · ${c.element}</p>
            ${c.skills.map((sk,n) => `<div><b>${(i ? ['5','6','−'] : ['Q','E','R'])[n]}</b> ${sk.name}</div>`).join('')}
            </article>
            <footer>
              <button data-swap="${i}" data-dir="-1" aria-label="上一位">◀</button>
              ${i ? '← / →' : 'A / D'} 选择角色
              <button data-swap="${i}" data-dir="1" aria-label="下一位">▶</button>
            </footer>
          </section>`).join('')}
          <em>VS</em>
        </div>
        <div class="vs-maps">${RZ.STAGES.map((st,i) => `<button data-map="${i}" class="${i===this.stage?'chosen':''}" style="background-image:linear-gradient(0deg,#050c1c 0%,transparent 100%),url(assets/bg_${st.theme}.webp)">${st.name}</button>`).join('')}</div>
        <div class="vs-bottom">
          <div><p>${g.touch && this.cpu ? '左手摇杆移动，上推 + 攻击上挑，下拉 + 攻击下扫，点跳跃起跳。' : '1P　WASD 移动跳蹲　J 轻击　K 重击　L 瞬步　U 防御　I 奥义　O 觉醒'}</p>
          <p>${g.touch && this.cpu ? '上下推切换技能，下拉 + 奥义爆气。双人对战需外接键盘。' : this.cpu ? '按住轻击连打，方向上 + 轻击挑空，跳起追击。满气可释放奥义。' : '2P　方向键移动跳蹲　7 轻击　8 重击　9 瞬步　4 防御　0 奥义　= 觉醒（支持小键盘）'}</p>
          <small>三局两胜　/　每局 99 秒　/　超时比较剩余体力百分比　/　↑ ↓ 切换场地</small></div>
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
      g.battle = new Duel(g, this);
      g.show('battle');
    }
  }

  class Duel extends RZ.Battle {
    constructor(game, match) {
      const [left, right] = match.picks.map(i => RZ.ROSTER[i]);
      super(game, left.id, match.stage, RZ.DIFFICULTIES[1], 1, 0, null, false, match);
      this.state = 'fight';
      this.stageW = 1480;
      this.player.x = 500;
      this.enemies.push(new RZ.Fighter(right, false, 980, -1, this, {
        input: match.cpu ? null : RZ.Input.second
      }));
      this.player.qi = this.enemies[0].qi = 40;
      this.camCX = this.stageW / 2;
      this.updateCamera();
      this.ready = 78;
      this.remaining = 99 * RZ.FPS;
      this.finished = 0;
      this.names = labels(match.cpu);
    }

    // 同帧伤害全部结算后再判定双 KO。
    onFighterKO(f) {
      this.knockout = true;
      f.onGround = false;
    }

    update() {
      if (this.ready) {
        if (--this.ready === 0) RZ.Input.clear();
        return;
      }
      const match = this.duel;
      if (this.finished) {
        // 结算期间只推进倒地演出，避免出招、投射物继续结算伤害。
        for (const f of [this.player, this.enemies[0]]) {
          if (!f.alive) f.update(this);
        }
        this.ultDark *= 0.9;
        this.ultZoomTarget = 1;
        RZ.FX.update();
        if (this.koFlash > 0) this.koFlash--;
        this.updateCamera();
        if (--this.finished === 0) {
          if (match.wins.includes(2)) match.menu(this.verdict + '　' + match.wins.join(' : '));
          else match.next();
        }
        return;
      }
      const prev = this.time;
      super.update();
      if (this.time !== prev) this.remaining--;
      if (!this.knockout && this.remaining > 0) return;
      const a = this.player, b = this.enemies[0];
      const diff = a.hp * b.maxHp - b.hp * a.maxHp;
      const winner = diff > 0 ? 0 : 1;
      if (diff) match.wins[winner]++;
      this.verdict = diff ? this.names[winner] + ' 胜利' : '平局 · 加赛';
      this.finished = 105;
      RZ.Audio.play(diff && winner === 1 && match.cpu ? 'lose' : 'select');
    }

    drawMarkers(ctx) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = '900 17px "Segoe UI"';
      const fighters = [this.player, this.enemies[0]];
      const close = Math.abs(fighters[0].x - fighters[1].x) < 60;
      fighters.forEach((f, i) => {
        const x = f.x, y = f.y - 112 * f.scale - 28 - (close && i ? 36 : 0);
        if ((RZ.GROUND_Y - y) * this.viewZoom > RZ.GROUND_Y - 140) return;
        ctx.fillStyle = colors[i];
        ctx.fillRect(x - 26, y - 22, 52, 25);
        ctx.beginPath();
        ctx.moveTo(x - 7, y);
        ctx.lineTo(x + 7, y);
        ctx.lineTo(x, y + 11);
        ctx.fill();
        ctx.fillStyle = '#070f20';
        ctx.fillText(this.names[i], x, y - 3);
      });
      ctx.restore();
    }

    drawHUD(ctx) {
      if (this.ultBanner && !this.finished) {
        ctx.save();
        this.drawUltBanner(ctx);
        ctx.restore();
        return;
      }
      ctx.save();
      const rect = (x,y,w,h,c) => { ctx.fillStyle=c; ctx.fillRect(x,y,w,h); };
      function label(str,x,y,size,color='#fff',align='center') {
        ctx.fillStyle = color;
        ctx.textAlign = align;
        ctx.font = '900 ' + size + 'px "Segoe UI","Microsoft YaHei",sans-serif';
        ctx.fillText(str,x,y);
      }
      const match = this.duel;
      rect(0,0,1280,112,'rgba(5,10,26,.84)');
      [this.player, this.enemies[0]].forEach((f,i) => {
        const x = i ? 1250 : 30, dir = i ? -1 : 1, align = i ? 'right' : 'left';
        const color = colors[i];
        label(this.names[i]+'   '+f.char.name,x,32,21,color,align);
        label(Math.ceil(f.hp)+' / '+f.maxHp,640-dir*100,32,16,'white',i?'left':'right');
        for (let n=0;n<2;n++) rect(x+dir*(240+n*26),17,dir*19,12,n<match.wins[i]?'#ffd36b':'#424c68');
        function bar(y,w,h,ratio,c) {
          rect(x,y,dir*w,h,'#35425a');
          rect(x,y,dir*w*Math.max(0,Math.min(1,ratio)),h,c);
        }
        bar(42,510,18,f.hp/f.maxHp,color);
        bar(64,510,4,f.guardGauge/f.maxGuard(),'#fff');
        bar(78,215,10,f.qi/100,f.qi>=100?'#fff':'#ffd36b');
        label('气 '+Math.floor(f.qi),x+dir*226,90,15,'#ffd36b',align);
        const keys = this.game.touch ? ['技1','↑技','↓技'] : i ? ['5','6','−'] : ['Q','E','R'];
        f.char.skills.forEach((s,n) => {
          const cd = Math.ceil((f.cds[s.id]||0)/RZ.FPS);
          label(cd ? cd+'s' : keys[n],x+dir*(375+n*55),92,17,cd || f.qi<f.skillCost(s)?'#8390aa':color);
        });
        if (f.awakenT>0) label('觉醒 '+Math.ceil(f.awakenT/RZ.FPS)+'s',x,145,20,color,align);
        if (this.combo && this.combo.owner===f && this.combo.count>1)
          label(this.combo.count+' HIT',x,200,38,color,align);
      });
      label(Math.ceil(this.remaining/RZ.FPS),640,64,48,this.remaining<=600?'#ff7793':'white');
      label('ROUND '+match.round,640,91,15,'#bdd0ea');
      if (this.ready || this.finished) {
        rect(0,270,1280,137,'rgba(4,9,22,.82)');
        label(this.ready ? (this.ready>25?'ROUND '+match.round:'开战！') : (this.knockout?'K.O.':'时间到'),640,343,55);
        label(this.ready ? this.stage.name : this.verdict+'    '+match.wins.join(' : '),640,386,24,'#ffd36b');
      }
      ctx.restore();
    }
  }
  RZ.Versus = Versus;
})(window.RZ);
