// Deterministic refresh-rate, cache, FX and haptics checks. No device FPS claims.
const assert = require('node:assert/strict');
const pulses = [];
global.wx = { vibrateShort: v => pulses.push(v.type) };
const RZ = require('../miniprogram/engine/rz-bundle.js');
const {Perf, Input, FX, Anim} = RZ;
for (const hz of [30, 60, 90, 120, 144]) {
  const game = {acc:0, ticks:0, step() { this.ticks++; Input.endFrame(); }};
  for (let frame=0;frame<hz*4;frame++) {
    if (frame%7===0) {
      Input.virtual('light',true);
      Input.virtual('light',false);
    }
    Perf.advance(game,1000/hz,true);
    if (!frame && hz===120) assert.equal(game.ticks,1,'tap uses next refresh');
  }
  assert.equal(game.ticks,240,'fixed step at '+hz);
}
for(let i=0;i<600;i++) Perf.sample(16);
assert.equal(Perf.tier,0);
for(let i=0;i<100;i++) Perf.sample(34);
assert.equal(Perf.tier,2);
Perf.toggleLow();
assert.equal(Perf.scale,.75);
for(let i=0;i<600;i++) Perf.sample(16);
assert.equal(Perf.tier,2,'manual mode remains stable');
const ids=RZ.ROSTER.map(c=>c.id);
Anim.preload(ids);
const rinCurated=['rin_atk','rin_heavy','rin_launcher'];
const curated=[...rinCurated,...['zero','yalan','shade'].flatMap(id=>[id+'_atk',id+'_heavy'])];
assert(Object.keys(Anim._images).every(k=>k.endsWith('_idle')||RZ.ANIM_META[k]?.authored||curated.includes(k)),'preload only idle, compact authored clips and manually reviewed normal sources');
Anim.preload(['rin']);
assert(rinCurated.every(k=>Anim._images[k]),'all three curated Rin attack sources must warm');
for(const id of ['zero','yalan','shade']){
  Anim.preload([id]);
  assert(['atk','heavy'].every(act=>Anim._images[id+'_'+act]),id+' both curated sources must warm');
}
Anim.preload(ids);
function estimate() {
  return Object.keys(Anim._images).reduce((sum,k)=>{
    const m=RZ.ANIM_META[k];
    return sum+m.rows*m.cols*m.fw*m.fh*4;
  },0);
}
let peak=0;
for(const key of Object.keys(RZ.ANIM_META)){
  const [id,...act] = key.split('_');
  if (!ids.includes(id)) continue;
  Anim.clip(id,act.join('_'));
  peak=Math.max(peak,estimate());
  assert(peak<=Perf.cacheLimit);
}
Perf.memoryWarning();
assert(estimate()<=24*1048576);
Anim.preload([]);
assert.equal(estimate(),0);
let max=0;
for(let i=0;i<300;i++){
  FX.impact(200,300,'#8accff',3);
  FX.burst(200,300,'#8accff',50);
  max=Math.max(max,FX.particleCount);
  FX.update();
}
assert.equal(max,72);
for(let i=0;i<150;i++)FX.update();
assert.equal(FX.particleCount,0);
const now=Date.now;
let t=1000;
Date.now=()=>t;
for (const k of ['light','medium','heavy']) {
  Perf.pulse(k); Perf.pulse(k); t+=100;
}
Perf.toggleVibration();
Perf.pulse('heavy');
assert.deepEqual(pulses,['light','medium','heavy']);
Date.now=now;
console.log('PASS: 30/60/90/120/144 Hz scheduling, cache peak '+(peak/1048576).toFixed(2)+' MiB, '+max+' particles, vibration');
