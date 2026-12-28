// 自由对战共享战斗物理与判定，局分只保存在本场比赛内。
(function (RZ) {
  'use strict';
  const colors = ['#62edff', '#ff7995'];
  const labels = cpu => ['1P', cpu ? 'CPU' : '2P'];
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
        this.ready--;  // 保留倒计时期间按住的摇杆和键盘方向
        return;
      }
      const match = this.duel;
      if (this.finished) {
        // 决胜帧先停住接触姿势，再放开击飞和胜负提示。
        if (this.finishHold > 0) {
          this.finishHold--;
          RZ.FX.update();
          this.updateCamera();
          return;
        }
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
      this.finishHold = this.knockout ? 8 : 0;
      this.finished = 105 - this.finishHold;
      RZ.Audio.play(diff && winner === 1 && match.cpu ? 'lose' : 'select');
    }

    drawMarkers(ctx) {
      // 颜色与血条一致，仅在人影接近时标记双方。
      const pair = [this.player, this.enemies[0]];
      if (Math.abs(pair[0].x - pair[1].x) > 230) return;
      ctx.save();
      pair.forEach((f,i) => {
        const y = f.y - 112 * f.scale - 12;
        ctx.fillStyle = colors[i];
        ctx.beginPath();
        ctx.moveTo(f.x-10,y-12);ctx.lineTo(f.x+10,y-12);ctx.lineTo(f.x,y);
        ctx.fill();
      });
      ctx.restore();
    }
  }
  RZ.Duel = Duel;
})(window.RZ);
