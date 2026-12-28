(async function () {
  const g = RZ.game, perf = RZ.Perf, I = RZ.Input;
  const log = v => console.log('RZBENCH '+JSON.stringify(v));
  const frame = () => new Promise(requestAnimationFrame);
  const low = perf.low;
  log({start:true,width:innerWidth,height:innerHeight,motor:!!window.RiftMotor});
  const original = g.render;
  let rendered = 0;
  g.render = function(){rendered++; original.call(g)};
  try {
    for(const economy of [false,true]){
      if(perf.low!==economy)perf.toggleLow();
      g.charIdx=0;
      g.startTrial();
      const b=g.battle;
      let start=await frame(), last=start, samples=[], n=0, base=0;
      while(last-start<10500) {
        const now=await frame();
        if(now-start>1500) {
          if(!samples.length){rendered=0;base=g.tick}
          samples.push(now-last);
        }
        last=now;
        if(g.paused)throw Error('background');
        const phase=Math.floor((now-start)/1750);
        if(phase>=n){
          n=phase+1;
          b.player.x=560;b.enemies[0].x=650;
          I.virtual('aimUp',true);I.virtual('light',true);
        }
        if((now-start)%1750>1250){I.virtual('light',false);I.virtual('aimUp',false)}
      }
      const seconds=samples.reduce((a,b)=>a+b,0)/1000;
      samples.sort((a,b)=>a-b);
      log({economy,tier:perf.tier,fps:+(rendered/seconds).toFixed(1),logic:+((g.tick-base)/seconds).toFixed(1),
        p95:samples[Math.floor(samples.length*.95)],over50:samples.filter(x=>x>50).length,combo:b.stats.maxCombo});
    }
  } catch(e){log({error:String(e)})}
  finally {
    g.render=original; I.clear();
    if(perf.low!==low)perf.toggleLow();
    g.backToSelect();g.show('title');
    log({done:true});
  }
})();
