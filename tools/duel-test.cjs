// npm install --no-save playwright-core ; node tools/duel-test.cjs
const {chromium}=require('playwright-core');
(async()=>{
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try {
    const page=await browser.newPage({viewport:{width:1280,height:720}});
    page.setDefaultTimeout(6000);
    const errors=[];
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
    page.on('pageerror',e=>errors.push(e.message));
    const url=require('url').pathToFileURL(process.env.RZ_INDEX || process.cwd()+'/index.html').href;
    await page.goto(url);
    const shot=async name=>{
      if(!process.env.RZ_SHOTS)return;
      await page.waitForTimeout(450);
      await page.screenshot({path:process.env.RZ_SHOTS+'/'+name+'.jpg'});
    };
    await shot('title');
    if(await page.evaluate(()=>Object.keys(RZ.Anim._images).length))throw Error('title loads actions');
    await page.click('#btn-start');
    await page.locator('.char-card').nth(1).focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>RZ.game.scene==='select' && RZ.game.charIdx===1);
    await page.locator('.char-card').nth(0).focus();
    await page.keyboard.press('Space');
    await page.waitForFunction(()=>RZ.game.scene==='select' && RZ.game.charIdx===0);
    await shot('select');
    await page.click('#btn-select-back');
    await page.click('#btn-duel');
    await page.click('#vs-local');
    await shot('menu');
    await page.keyboard.press('ArrowRight');
    if(await page.evaluate(()=>+getComputedStyle(document.querySelector('#screen-duel')).opacity < .9))throw Error('selection flicker');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>RZ.game.battle?.ready===0);
    await shot('fight');
    await page.waitForFunction(()=>RZ.Anim.clip('rin','run') && RZ.Anim.clip('rengai','idle'));
    for(const [width,height] of [[375,812],[844,390],[2560,1080],[1024,768],[1920,1080],[1280,720]]){
      await page.setViewportSize({width,height});
      await page.waitForFunction(()=>{
        const r=RZ.game.canvas.getBoundingClientRect();
        return Math.abs(r.width-Math.min(innerWidth,innerHeight*1800/720))<3 &&
          Math.abs(r.left*2+r.width-innerWidth)<1 && Math.abs(r.top*2+r.height-innerHeight)<1;
      });
    }
    console.log(await page.evaluate(()=>{
      const g=RZ.game,m=g.versus;
      function step(n){for(let i=0;i<n;i++)g.step()}
      function key(code,on){window.dispatchEvent(new KeyboardEvent(on?'keydown':'keyup',{code}))}
      function check(x,msg){if(!x)throw Error(msg)}
      let b=g.battle,a=b.player,c=b.enemies[0];
      const start=Object.keys(RZ.Anim._images).length;
      const ids=[a.char.id,c.char.id];
      const authored=Object.entries(RZ.ANIM_META).filter(([k,v])=>v.authored&&ids.some(id=>k.startsWith(id+'_'))).length;
      check(start<=9+authored,'unexpected action requests: '+start);
      check(Object.keys(RZ.Anim._images).every(k=>ids.some(id=>k.startsWith(id+'_'))),'unselected fighter action requests');
      a.x=110;c.x=1370;a.y=320;b.camZoom=1.1;b.updateCamera();g.render();
      check((a.x-b.camX)*b.viewZoom>70 && (c.x-b.camX)*b.viewZoom<1210,'camera edges');
      check(612-(612-a.y+112*a.scale)*b.viewZoom>=112,'jump hidden under HUD');
      a.x=500;c.x=980;a.y=612;
      key('ArrowLeft',true);step(12);
      check(a.x===500&&c.x<980,'split');
      key('KeyD',true);step(25);key('KeyD',false);key('ArrowLeft',false);
      check(a.x>500,'move');
      a.x=700;c.x=780;
      key('Digit7',true);step(35);key('Digit7',false);
      check(a.hp<a.maxHp,'p2 hit');
      g.togglePause();let t=b.time;step(60);
      check(t===b.time,'pause');g.retryStage();
      b=g.battle;step(80);b.remaining=1;step(1);
      check(b.verdict.includes('平局'),'tie');
      step(106);b=g.battle;step(80);b.remaining=1;b.enemies[0].hp-=5;step(1);
      check(m.wins[0]===1,'timeout');
      step(190);b=g.battle;b.enemies[0].die(b.player,b);step(108);
      check(g.scene==='duel'&&m.wins[0]===2,'match');
      m.start();step(80);b=g.battle;c=b.enemies[0];c.qi=100;
      key('Digit0',true);step(2);key('Digit0',false);
      check(b.ultBanner?.charId===c.char.id && b.player.qi===40,'2P ultimate');
      g.render();step(150);
      for (const [classic,dir,btn,idx] of [
        [true,null,'KeyU',-1],[true,null,'KeyQ',0],[false,null,'KeyF',-1],[true,'KeyW','KeyU',1],[true,'KeyS','KeyU',2],
        [true,null,'KeyR',2],[false,null,'KeyE',1]
      ]) {
        RZ.Input.setLayout(classic);
        m.start();step(80);
        const f=g.battle.player;
        if(dir)key(dir,true);
        key(btn,true);
        if(dir)key(dir,false);
        key(btn,false);step(1);
        check(f.currentAction?.skillId===(idx<0?f.char.ranged:f.char.skills[idx]).id,'skill '+dir+' '+btn);
        check(!RZ.Input.down(idx<0?'ranged':'skill'+(idx+1)),'released skill');
      }
      RZ.Input.setLayout(true);
      m.start();step(80);
      key('KeyS',true);step(2);
      check(g.battle.player.state==='guard','S guard');
      key('KeyJ',true);key('KeyS',false);key('KeyJ',false);step(1);
      check(g.battle.player.currentAction?.name==='sweep','S+J beats guard');
      for (const [dir,index] of [[null,-1],['ArrowRight',0],['ArrowUp',1],['ArrowDown',2]]) {
        m.start();step(80);
        const foe=g.battle.enemies[0];
        foe.qi=100;
        if(dir)key(dir,true);
        key('Digit5',true);key('Digit5',false);
        if(dir)key(dir,false);
        step(1);
        check(foe.currentAction?.skillId===(index<0?foe.char.ranged:foe.char.skills[index]).id,'P2 shot '+dir);
        check(!g.battle.player.currentAction,'no P1 leakage');
      }
      for (const classic of [true,false]) {
        RZ.Input.setLayout(classic);
        m.start();step(80);
        const a=g.battle.player,d=g.battle.enemies[0];
        a.qi=d.qi=100;
        g.battle.hitstop=2;
        for (const k of ['KeyQ','Digit6','KeyF','Digit5']) {key(k,true);key(k,false);}
        step(3);
        check(a.currentAction?.skillId===a.char.ranged.id && d.currentAction?.skillId===d.char.ranged.id,'simultaneous P1/P2 input');
        m.start();step(80);
        for (const k of ['KeyS','ArrowDown']) {key(k,true);key(k,false);}
        step(1);
        for (const k of ['KeyJ','Digit7']) {key(k,true);key(k,false);}
        step(1);
        for(const f of [g.battle.player,g.battle.enemies[0]])
          check(f.currentAction?.name==='light1','released direction leaking into attack '+classic);
      }
      // Tap forward + attack, release/reverse direction before the next game tick.
      for (const side of [0,1]) for (const fast of ['release','reverse']) for (const heavy of [false,true]) {
        RZ.Input.setLayout(true); m.start();step(80);
        const a=g.battle.player,d=g.battle.enemies[0], actor=side?d:a;
        a.x=600; d.x=a.x+(heavy?115:190);
        const toward=side?'ArrowLeft':'KeyD', away=side?'ArrowRight':'KeyA';
        const atk=side?(heavy?'Digit8':'Digit7'):(heavy?'KeyH':'KeyJ');
        key(toward,true);key(atk,true);key(atk,false);key(toward,false);
        if(fast==='reverse')key(away,true);
        step(1);key(away,false);
        check(actor.currentAction?.name===(heavy?'throw':'dashAttack'),'attack direction snapshot '+side+' '+fast+' '+heavy);
      }
      RZ.Input.setLayout(true);
      m.start();step(80);
      g.battle.hitstop=3;
      key('KeyA',true);key('KeyL',true);key('KeyL',false);key('KeyA',false);step(4);
      check(g.battle.player.vx<0,'retreat dash buffered through hitstop');
      m.start();step(80);g.togglePause();g.togglePause();
      key('KeyK',true);step(1);key('KeyK',false);
      check(!g.battle.player.onGround,'classic jump after pause');
      for(const side of [0,1]){
        m.picks=[4,0];m.start();step(80);
        b=g.battle;a=b.player;c=b.enemies[0];c.x=a.x+70;
        const actor=side?c:a;
        const atk=side?'Digit7':'KeyJ', up=side?'ArrowUp':'KeyW';
        key(atk,true);
        for(let n=0;n<130 && actor.comboCount<6;n++){
          if(actor.comboCount===2)key(up,true);
          step(1);
        }
        check(actor.comboCount===6,'keyboard launcher chain '+side);
        key(atk,false);key(up,false);
      }
      m.cpu=true;const dmg=[];
      for(let i=0;i<8;i++){
        m.picks[1]=i;m.stage=i%5;m.start();b=g.battle;step(600);g.render();
        dmg.push(b.player.maxHp-b.player.hp);
      }
      const bytes=Object.keys(RZ.Anim._images).reduce((n,key)=>{
        const m=RZ.ANIM_META[key];return n+m.cols*m.rows*m.fw*m.fh*4;
      },0);
      check(bytes<=192*1024*1024,'cache limit');
      check(dmg.every(d=>d>0),'AI attack');
      g.backToSelect();document.querySelector('#vs-back').click();
      document.querySelector('#btn-start').click();g.startTrial();step(150);g.render();
      check(g.battle.trial,'trial');g.backToSelect();g.startRun();step(120);g.render();
      check(g.battle.dialogue,'story');return {dmg,start,bytes};
    }));
    await page.setViewportSize({width:844,height:390});
    await page.evaluate(()=>{
      const g=RZ.game;
      g.backToSelect();g.charIdx=0;g.startTrial();
      for(let i=0;i<160;i++)g.step();
    });
    await page.waitForFunction(()=>!!RZ.Anim.clip('rin','launcher'));
    await page.evaluate(()=>{
      const g=RZ.game;g.enableTouch();
      const canvas=g.canvas,r=canvas.getBoundingClientRect();
      if(Math.abs(r.width-innerWidth)>2)throw Error("mobile width");
      function touch(type,id,x,y){
        const point=new Touch({identifier:id,target:canvas,clientX:r.left+(x+g.viewPad+(id===2?g.buttonPad:0))*r.width/g.viewWidth,clientY:r.top+y*r.height/720});
        canvas.dispatchEvent(new TouchEvent('touch'+type,{cancelable:true,bubbles:true,changedTouches:[point]}));
      }
      touch('start',1,140,540);touch('move',1,140,472);
      for(let i=0;i<20;i++)g.step();
      touch('start',2,1188,612);g.step();
      if(RZ.Anim._select(g.battle.player)?.key!=='rin_launcher')throw Error('touch launcher');
      for(let n=0;n<100 && g.battle.player.comboCount<4;n++)g.step();
      if(g.battle.player.comboCount<4)throw Error('touch launcher chain');
      const trail=g.battle.trialState.moves.map(m=>m.label).join(',');
      if(trail!=='上挑,空1,空2,空3')throw Error('trial history: '+trail);
      touch('end',2,1188,612);touch('cancel',1,140,472);
      if(RZ.Input.down('aimUp')||RZ.Input.down('light'))throw Error('touch release');
    });
    await page.evaluate(()=>{
      const g=RZ.game, key=(type,code)=>window.dispatchEvent(new KeyboardEvent(type,{code}));
      key('keydown','KeyD');key('keydown','ArrowRight');key('keyup','KeyD');
      if(!RZ.Input.down('right'))throw Error('keyboard aliases');
      g.battle.hitstop=3;
      RZ.Input.virtual('heavy',true,'down');
      g.step();
      if(!g.battle.player.buffered('heavy',8))throw Error('test missing buffered attack');
      window.dispatchEvent(new Event('blur'));
      if(g.battle.player.buffered('heavy',8))throw Error('attack survived pause');
      if(!g.paused || RZ.Input.down('right') || RZ.Input.buffered('right'))throw Error('suspend');
      g.togglePause();
    });
    await shot('mobile');
    const phone=await browser.newPage({viewport:{width:844,height:390},hasTouch:true,isMobile:true});
    phone.on('pageerror',e=>errors.push(e.message));
    phone.on('requestfailed',r=>errors.push(r.url()));
    await phone.goto(url);
    await phone.tap('#btn-duel');
    await phone.tap('[data-swap="0"][data-dir="1"]');
    await phone.tap('[data-map="3"]');
    await phone.tap('#vs-start');
    await phone.waitForFunction(()=>RZ.game.battle?.ready===0);
    await phone.evaluate(()=>{
      const g=RZ.game;
      if(!g.touch || g.stageIdx!==3 || g.versus.picks[0]!==1)throw Error('touch menu');
    });
    await phone.setViewportSize({width:390,height:844});
    await phone.waitForFunction(()=>RZ.game.paused);
    await phone.setViewportSize({width:844,height:390});
    await phone.tap('#btn-touch-layout');
    const tapCanvas = async (x,y) => {
      const xy=await phone.evaluate(([x,y])=>{
        const g=RZ.game,r=g.canvas.getBoundingClientRect();
        return [r.left+(x+g.viewPad)*r.width/g.viewWidth,r.top+y*r.height/720];
      },[x,y]);
      await phone.touchscreen.tap(...xy);
    };
    await tapCanvas(265,332);
    await tapCanvas(1120,68);
    await phone.evaluate(()=>{
      if (!RZ.game.paused || RZ.game.controls.editing ||
        JSON.parse(localStorage.getItem('rz.touch.v1')).opacity > 42) throw Error('layout save');
    });
    await phone.tap('#btn-quality');
    await phone.tap('#btn-resume');
    await phone.waitForFunction(()=>!RZ.game.paused);
    await phone.evaluate(()=>{
      const g=RZ.game;
      if(g.canvas.height!==540)throw Error('economy scale');
      const r=g.canvas.getBoundingClientRect();
      const t=g.touchXY(r.left+(1188+g.buttonPad+g.viewPad)*r.width/g.viewWidth,r.top+612*r.height/720);
      if(Math.abs(t.x-1188-g.buttonPad)>1 || Math.abs(t.y-612)>1)throw Error('scaled touch');
    });
    if(errors.length)throw Error(errors.join('\n'));
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
