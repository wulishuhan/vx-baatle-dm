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
    await page.goto(require('url').pathToFileURL(process.cwd()+'/index.html').href);
    const shot=async name=>{
      if(!process.env.RZ_SHOTS)return;
      await page.waitForTimeout(450);
      await page.screenshot({path:process.env.RZ_SHOTS+'/'+name+'.jpg'});
    };
    await shot('title');
    if(await page.evaluate(()=>Object.keys(RZ.Anim._images).length))throw Error('title loads actions');
    await page.click('#btn-start');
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
    for(const [width,height] of [[375,812],[844,390],[1920,1080],[1280,720]]){
      await page.setViewportSize({width,height});
      await page.waitForFunction(()=>{
        const r=RZ.game.canvas.getBoundingClientRect();
        return Math.abs(r.width-Math.min(innerWidth,innerHeight*16/9))<1 &&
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
      check(start<=9,'unexpected action requests');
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
        const point=new Touch({identifier:id,target:canvas,clientX:r.left+(x+g.viewPad+(id===2?g.buttonPad:0))*r.width/canvas.width,clientY:r.top+y*r.height/720});
        canvas.dispatchEvent(new TouchEvent('touch'+type,{cancelable:true,bubbles:true,changedTouches:[point]}));
      }
      touch('start',1,140,540);touch('move',1,140,472);
      for(let i=0;i<20;i++)g.step();
      touch('start',2,1188,612);g.step();
      if(RZ.Anim._select(g.battle.player)?.key!=='rin_launcher')throw Error('touch launcher');
      touch('end',2,1188,612);touch('cancel',1,140,472);
      if(RZ.Input.down('aimUp')||RZ.Input.down('light'))throw Error('touch release');
    });
    await shot('mobile');
    if(errors.length)throw Error(errors.join('\n'));
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
