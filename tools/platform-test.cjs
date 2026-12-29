const assert = require('node:assert/strict');
global.wx = {};
const RZ = require('../miniprogram/engine/rz-bundle.js');
const I=RZ.Input;
function scene(stage,i) {
  I.clear(); RZ.FX.clear();
  const b=new RZ.Duel({touch:true},{cpu:true,picks:[i,i],stage,wins:[0,0],round:1});
  b.ready=0;
  const a=b.player,d=b.enemies[0], low=b.platforms.filter(l=>RZ.GROUND_Y-l.y<=290), ledge=low[i%low.length];
  a.x=(ledge.x+ledge.end)/2;
  d.x=a.x<b.stageW/2?b.stageW-110:110;
  d.trialDummy=true;
  const step=()=>{b.update();I.endFrame()};
  return {a,d,ledge,step,b};
}
for (let stage=0;stage<5;stage++) for(let i=0;i<8;i++) {
  const {a,d,ledge:l,step,b}=scene(stage,i);
  I.virtual('up',true);step();I.virtual('up',false);
  let top=a.y;
  for(let n=0;n<85 && !a.onGround;n++) {step();top=Math.min(a.y,top);}
  assert(top<l.y && a.onGround && a.y===l.y,'jump '+stage+' '+i);
  for(let n=0;n<8;n++)step();
  assert.equal(a.y,l.y);
  I.virtual('down',true);I.virtual('up',true);step();I.clear();
  assert(!a.onGround && a.y>l.y);
  for(let n=0;n<45;n++)step();
  assert(a.onGround && a.y===RZ.GROUND_Y,'drop');
  a.y=l.y-4;a.onGround=false;a.vy=16;
  a.physics(b);
  assert.equal(a.y,l.y,'fast crossing');
  a.state='run';a.stateFrame=180;
  a.x=l.end-1;a.vx=4;
  a.physics(b);
  assert(!a.onGround,'walk off');
  assert.equal(a.state,'jump');
  assert.equal(a.stateFrame,0);
  const clip={m:RZ.ANIM_META[a.char.id+'_jump']};
  const frame=()=>RZ.Anim._frame(a,clip,0).fi;
  const air=frame();
  assert(air>10 && air<26);
  a.stateFrame=180;
  assert.equal(frame(),air,'late render must use physics');
  a.vx=0;
  for(let n=0;n<50&&!a.onGround;n++) a.physics(b);
  assert(a.onGround && frame()>air,'landing after walking off');
  a.x=(l.x+l.end)/2;a.y=l.y;a.vx=0;a.vy=0;a.onGround=true;
  d.x=a.x+15;d.trialDummy=false;
  d.controlAI(b);
  assert(!d.onGround && d.vy<0,'AI jumps');
  for(let n=0;n<85 && !d.onGround;n++)d.physics(b);
  assert.equal(d.y,l.y);
  a.y=RZ.GROUND_Y;d.controlAI(b);
  assert(!d.onGround && d.vy>0,'AI drops');
}
for (let stage=0;stage<5;stage++) for(let i=0;i<8;i++) {
  const {a,d,b,step}=scene(stage,i);
  I.virtual('left',true);step();
  assert(a.vx<0 && a.visualFacing===-1,'left animation');
  I.clear(); I.virtual('right',true);step();
  assert(a.vx>0 && a.visualFacing===1,'right animation');
  I.clear();
  a.x=600;d.x=690;a.dashCd=0;
  a.doDash(-1);
  assert.equal(a.visualFacing,-1,'dash facing');
  a.dashTimer=0;a.vx=0;a.state='idle';
  I.virtual('light',true);step();
  assert.equal(a.visualFacing,1,'attack locks back onto target');
  I.clear();
  for (const goal of b.platforms) {
    if (RZ.GROUND_Y-goal.y>290) {
      const {a,b,step}=scene(stage,i);
      const from=b.platforms.filter(l=>RZ.GROUND_Y-l.y<=290)
        .sort((u,v)=>Math.abs(u.x-goal.x)-Math.abs(v.x-goal.x))[0];
      const right=goal.x>from.x;
      a.x=right?from.end-5:from.x+5;
      a.y=from.y;
      const destination=right?goal.x+36:goal.end-36;
      I.virtual('up',true);step();I.virtual('up',false);
      const key=right?'right':'left';
      I.virtual(key,true);
      for(let frame=0;frame<80 && !a.onGround;frame++){
        if ((right?1:-1)*(a.x-destination)>0) I.virtual(key,false);
        step();
      }
      I.clear();
      assert(a.onGround && a.y===goal.y,'player reaches high platform '+stage+' '+i+' '+goal.x);
    }
    const {a,d,b,step}=scene(stage,i);
    a.x=(goal.x+goal.end)/2;a.y=goal.y;
    d.x=b.stageW/2;d.trialDummy=false;
    let arrived=false;
    for(let k=0;k<330;k++){
      step();
      if(d.onGround && d.y===goal.y && d.x>=goal.x && d.x<=goal.end) {arrived=true;break;}
    }
    assert(arrived,'AI route '+stage+' '+i+' '+goal.x+' ended '+d.x+' '+d.y);
  }
}
console.log('PASS: 5 stages × 8 fighters, walk direction, descent, every AI route');

{
  const {a,ledge,step}=scene(0,0);
  a.y=ledge.y;a.state='guard';a.guardTimer=7;
  I.virtual('down',true);I.virtual('up',true,'down');
  step();I.virtual('up',false);I.virtual('down',false);
  for(let n=0;n<5;n++)step();
  assert(a.onGround && a.y===ledge.y,'blockstun prevents early drop');
  step();
  assert(!a.onGround && a.y>ledge.y,'buffered drop on recovery');
}
console.log('PASS platform guard recovery');
