// Run after node tools/mp-engine/build.js
const assert = require('node:assert/strict');
global.wx = {};
const RZ = require('../miniprogram/engine/rz-bundle.js');
for (const [touch, pad] of [[false,0],[true,0],[true,139],[true,260]]) {
  const b = new RZ.Duel({touch},{cpu:true,picks:[0,1],stage:0,wins:[0,0],round:1});
  const a = b.player, c = b.enemies[0];
  b.viewPadX = pad;
  const width = 1280 + 2*pad;
  const x = f => (f.x-b.camX)*b.viewZoom;
  function advance(frames) {
    while (frames--) {
      b.updateCamera();
      for (const f of [a,c]) {
        assert(x(f)>65 && x(f)<width-65, 'fighter inside frame');
        const head = 612+b.camLift-(612-f.y+112*f.scale)*b.viewZoom;
        assert(head>=112, 'head clears HUD');
      }
    }
  }
  a.x=680; c.x=800; advance(150);
  const center=b.camCX, close=b.viewZoom;
  a.x=800; c.x=680; advance(30);
  assert(Math.abs(b.camCX-center)<.01,'no pan on crossover in dead zone');
  assert(Math.abs(b.viewZoom-close)<0.001);
  a.y=238; advance(15);
  assert.equal(b.camLift,0,'keep grounded defender visible');
  c.y=275; advance(32);
  assert(b.camLift>140,'follow air pursuit');
  for (let i=0;i<25;i++) {
    a.y=Math.min(612,a.y+16); c.y=Math.min(612,c.y+16); advance(1);
  }
  advance(65);
  assert(b.camLift<1);
  for (const edge of [50,1310]) {
    a.x=edge; c.x=edge+120; advance(90);
    // Capture the actual world transform before sprites are drawn. Both hosts
    // start at the inner safe-area origin, pad units from the canvas edge.
    let scale=1, offset=pad, stack=[];
    const ctx = new Proxy({
      save(){stack.push([scale,offset])}, restore(){[scale,offset]=stack.pop()},
      translate(dx){offset+=dx*scale}, scale(z){scale*=z},
      createLinearGradient(){return {addColorStop(){}}}
    }, {get:(o,k)=>o[k]||(()=>{})});
    const stop = new Error('world layer');
    const background=RZ.Art.drawBackground;
    RZ.Art.drawBackground=()=>{};
    b.drawBounds=()=>{
      for (const f of [a,c]) assert(Math.abs(offset+scale*f.x-x(f))<.01,'screen and camera agree');
      throw stop;
    };
    try { assert.throws(()=>b.draw(ctx,0), err=>err===stop); }
    finally { RZ.Art.drawBackground=background; delete b.drawBounds; }
    if (touch) assert(x(a)>310 && x(c)<=724+pad+Math.min(110,pad)+1,'clear thumbs at wall');
  }
  a.x=55; c.x=1425; advance(90);
  assert(close >= (touch?.69:.75) && close <= (touch?.73:.79) && b.viewZoom<=.51 && b.viewZoom<close-.15,'close duel poses readable and pull back at distance');
}
console.log('PASS camera: desktop, touch, ultrawide');
