const assert = require('node:assert/strict');
global.wx = {};
const RZ = require('../miniprogram/engine/rz-bundle.js');
const I = RZ.Input;
function duel(i,j) {
  I.clear();
  RZ.FX.clear();
  const b = new RZ.Duel({}, {cpu:true,picks:[i,j],stage:0,wins:[0,0],round:1});
  b.ready = 0;
  const p=b.player, d=b.enemies[0];
  d.trialDummy = true;
  d.controlAI = () => {};
  d.x=p.x+70;
  return {b,p,d,step(){ b.update(); I.endFrame(); }};
}
function route(i,j,up,ground=false) {
  const {b,p,d,step}=duel(i,j);
  if(!ground) I.virtual(up,true);
  I.virtual('light',true);
  const hits=[];
  const apply=b.applyHit.bind(b);
  b.applyHit=(a,t,A,...rest)=>{
    const r=apply(a,t,A,...rest);
    if(r==='hit') hits.push(A.name);
    return r;
  };
  for(let f=0;f<135;f++) {
    step();
    if(ground && hits.length===2) I.virtual(up,true);
    if(hits.length===(ground?6:4))break;
  }
  return hits;
}
for (const up of ['up','aimUp']) {
  for (const ground of [false,true]) {
    const expected=[...(ground?['light1','light2']:[]),'launcher','airLight1','airLight2','airLight3'];
    let count=0;
    for(let i=0;i<8;i++) for(let j=0;j<8;j++) {
      const hits=route(i,j,up,ground);
      assert.deepEqual(hits,expected,up+' '+i+' vs '+j);
      count++;
    }
    console.log(up,ground,count);
  }
}

const jab = {type:'attack',dmg:40,kbX:3,hitstun:15};
function block(i,j,held,cd=0) {
  const pair=duel(i,j), {p,b,d}=pair;
  p.state='guard'; p.guardHeld=held; p.cds.test=cd;
  pair.result=b.applyHit(d,p,jab);
  return pair;
}
{
  const {p,d,b,step,result}=block(0,1,12);
  assert.equal(result,'block');
  assert(p.canPush());
  const qi=p.qi;
  I.virtual('dash',true);
  while(b.hitstop)step();
  step();
  assert.equal(p.qi,qi-25);
  assert(d.vx>0 && !p.canPush() && p.invuln>0);
  assert.equal(block(3,0,10).result,'parry');
  assert.equal(block(0,0,10).result,'block');
  assert.equal(block(6,0,1,95).p.cds.test,35);
  assert(block(0,5,18).p.guardGauge < block(0,0,18).p.guardGauge);
  const poor=block(0,0,20);
  poor.p.qi=24;
  assert(!poor.p.canPush());
}
{
  const {b,p,d,step}=duel(0,1);
  b.applyHit(d,p,{...jab,kbY:-16});
  I.virtual('left',true);
  I.virtual('up',true);
  for(let n=0;n<30 && !p.airTechUsed;n++)step();
  assert(p.airTechUsed && p.vx<0 && p.invuln>0);
  assert.equal(b.combo,null);
  assert.equal(d.comboCount,0);
  assert(!p.canAirTech());
}
{
  const {p,d,b}=duel(0,1);
  p.startLauncher();
  d.state='guard'; d.guardHeld=20;
  p.checkHit(p.currentAction,b);
  p.stateFrame=10;
  I.virtual('up',true);
  assert(!p.tryCancel() && p.onGround,'blocked launcher must not jump-cancel');
  p.state='hit'; p.onGround=false; p.airStunFrames=18; p.stateFrame=2;
  assert(p.canAirTech());
  p.ultHitLock=1;
  assert(!p.canAirTech());
}
{
  const {p,d,b}=duel(1,2);
  p.onGround=d.onGround=false;
  p.y=d.y=360;
  p.startHeavy();
  b.applyHit(p,d,p.currentAction);
  assert(d.spikeFlag && d.vy>0);
}
{
  const {p,d,b}=duel(4,0);
  p.onGround=d.onGround=false;
  p.dashCd=12; p.airDashLeft=0;
  b.applyHit(p,d,{...jab,name:'airLight2'});
  assert(p.airDashLeft===1 && p.dashCd===0);
}
{
  const {p,d,b}=duel(2,0);
  p.onGround=false;
  p.startSkill(0);
  const refund=p.currentAction.refund;
  const qi=p.qi;
  for(let n=0;n<3;n++)b.applyHit(p,d,{...jab,type:'skill',refund});
  assert.equal(p.qi,qi+21+6);
}
{
  const {p,d,b}=duel(7,0);
  const qi=p.qi;
  for(let n=0;n<3;n++)b.applyHit(p,d,jab);
  assert(Math.abs(p.qi - (qi+21*1.1+8)) < 1e-6);
}
// A deliberate skill during the impact freeze beats the held light and launcher.
for (let i=0;i<8;i++) for (let index=0;index<3;index++) {
  const {b,p,step}=duel(i,1);
  p.qi=100;
  I.virtual('light',true);
  for(let n=0;n<22 && !b.hitstop;n++)step();
  assert(b.hitstop>0);
  const old=p.currentAction, time=b.time, x=b.camX, z=b.viewZoom;
  const key='skill'+(index+1);
  const dir=['','aimUp','down'][index];
  if(dir)I.virtual(dir,true);
  I.virtual(key,true);
  step();
  I.virtual(key,false);
  if(dir)I.virtual(dir,false);
  while (b.hitstop) step();
  assert.equal(b.time,time);
  assert.equal(b.camX,x);
  assert.equal(b.viewZoom,z);
  for(let n=0;n<9 && p.currentAction===old;n++)step();
  const skill=p.char.skills[index];
  assert.equal(p.currentAction?.skillId,skill.id,'cancel '+i+' '+index);
  assert(p.currentAction.linked);
  assert(!p.buffered(key,8));
}
{
  const {b,p,d}=duel(0,1);
  b.applyHit(p,d,{...jab,type:'skill'});
  const first=b.hitstop;
  b.hitstop=0;
  b.time+=3;
  b.applyHit(p,d,{...jab,type:'skill'});
  assert(b.hitstop<first && b.hitstop>0);
}
// Exercise the actual stick and touch hit boxes on both hosts. Change direction
// while the finger is still down, then release before the next simulation tick.
for (const modulePath of ['../js/controls.js','../miniprogram/utils/mp-controls.js']) {
  for (const index of [0,1,2]) {
    const {step,p}=duel(0,1);
    const pad=110;
    const ctrl=require(modulePath).create(RZ,{isDuel:()=>true});
    const key=ctrl.BTN.find(btn=>btn.kind==='skill');
    ctrl.down(1,175,460,pad);
    const dy=[0,-60,60][index];
    ctrl.move(1,index===0?235:175,460+dy);
    ctrl.down(2,key.x+pad,key.y,pad);
    ctrl.move(1,175,460-dy);
    assert(I.down('skill'+(index+1)));
    ctrl.up(2); ctrl.up(1); step();
    assert.equal(p.currentAction?.skillId,p.char.skills[index].id);
    assert(!I.down('skill'+(index+1)));
    ctrl.reset();
  }
}
// 方向在按键落下的一刻确定。换向、顿帧和同一帧内的松手不能改变本次招式。
for (const path of ['../js/controls.js','../miniprogram/utils/mp-controls.js']) {
  const ctrl=require(path).create(RZ,{isDuel:()=>true});
  const tap=act=>{
    const key=ctrl.BTN.find(b=>b.act===act);
    ctrl.down(2,key.x,key.y,0);
    ctrl.up(2);
  };
  for (const dir of [-1,1]) {
    const {p,b,step}=duel(0,1);
    b.hitstop=3;
    ctrl.down(1,140,500); ctrl.move(1,140+dir*65,500);
    tap('dash');
    ctrl.move(1,140-dir*65,500); ctrl.up(1);
    for(let t=0;t<4;t++)step();
    assert(p.vx*dir>0 && p.dashTimer>0,'stick dash '+dir);
    ctrl.reset();
  }
  {
    const {p,step}=duel(0,1);
    p.qi=0;
    tap('skill1'); step();
    assert.equal(p.currentAction?.skillId,p.char.ranged.id);
    ctrl.reset();
  }
  for(const [dy,expected] of [[60,'sweep'],[-60,'launcher'],[0,'light1']]) {
    const {p,b,step}=duel(0,1);
    ctrl.down(1,140,500);
    ctrl.move(1,140,dy<0 ? 560 : 440);
    step();
    ctrl.move(1,140,500+dy);
    tap('light');
    ctrl.move(1,140,dy>0 ? 440 : 560);
    ctrl.up(1);
    b.hitstop=3;
    for(let n=0;n<4;n++) step();
    assert.equal(p.currentAction?.name,expected,path+' buffered direction');
    ctrl.reset();
  }
  // 命中后取消窗口也必须采用按下攻击时的方向。
  {
    const {p,step}=duel(0,1);
    p.startLight();
    p.currentAction.connected=true;
    p.stateFrame=Math.max(p.currentAction.startup+1,p.currentAction.cancelFrom||0);
    ctrl.down(1,140,500);ctrl.move(1,140,560);tap('heavy');
    ctrl.move(1,140,440);ctrl.up(1);step();
    assert.equal(p.currentAction?.name,'sweep',path+' cancel direction');
    ctrl.reset();
  }
  for(const drop of [true,false]) {
    const {p,b,step}=duel(0,1);
    const l=b.platforms[0];
    p.x=(l.x+l.end)/2;p.y=l.y;
    ctrl.down(1,140,500);
    ctrl.move(1,140,560);
    for(let n=0;n<12;n++)step();
    if(!drop)ctrl.move(1,140,500);
    tap('up');ctrl.up(1);step();
    assert.equal(p.y>l.y,drop,path+' platform input');
    assert(!p.onGround);
    ctrl.reset();
  }
}
console.log('Combat checks passed');

for(let i=0;i<8;i++) for(const dir of [-1,1]) {
  for(const distance of [94,900]) {
    const {p,d,b,step}=duel(i,(i+1)%8);
    p.x=dir>0?250:1250;
    d.x=p.x+dir*distance;
    p.facing=-dir;
    p.qi=0;
    const hp=d.hp;
    I.virtual(dir>0?'left':'right',true);
    I.virtual('ranged',true);
    step();
    assert.equal(p.currentAction?.skillId,p.char.ranged.id);
    assert.equal(p.facing,dir);
    I.clear();
    for(let t=0;t<75 && d.hp===hp;t++) {
      if(b.projectiles.length) p.facing=-dir;
      step();
    }
    assert(d.hp<hp && d.vx*dir>0,'shot '+[i,dir,distance,d.hp,hp,d.vx]);
  }
  for(const distance of [110,240]) {
    const {p,d,step}=duel(i,(i+1)%8);
    p.x=750;d.x=p.x+dir*distance;
    const hp=d.hp;
    I.virtual('light',true); step(); I.clear();
    for(let t=0;t<14;t++)step();
    assert.equal(d.hp<hp,distance===110,'jab '+[i,dir,distance]);
  }
}
for (const dir of [-1,1]) {
  const {b,p,d,step}=duel(0,1);
  const wall=dir===1?b.stageW-RZ.WALL_PAD:RZ.WALL_PAD;
  d.x=wall; p.x=wall-dir*50;
  I.virtual(dir===1?'right':'left',true);
  for(let t=0;t<40;t++) {
    step();
    assert(Math.abs(d.x-wall)<1e-8,'wall clamp');
    assert(Math.abs((d.x-p.x)*dir-21*(p.scale+d.scale))<.01,'stable wall gap');
  }
}
console.log('PASS mirrored shots, melee reach, touch dash and corner spacing');

// 同一逻辑帧和跨顿帧内的连点均以最后一个技能为准。
for(const delay of [0,1]) for(const first of ['skill1','skill2','skill3','ranged'])
  for(const last of ['skill1','skill2','skill3','ranged']) {
    if(first===last) continue;
    const {b,p,step}=duel(0,1);
    p.qi=100;
    b.hitstop=2;
    I.virtual(first,true);
    if(delay) step();
    I.virtual(last,true);
    assert(I.down(first) && !I.buffered(first,8));
    I.virtual(first,false);I.virtual(last,false);
    assert(I.released(last));
    while(b.hitstop) step();
    step();
    const expected=last==='ranged'?p.char.ranged:p.char.skills[Number(last[5])-1];
    assert.equal(p.currentAction?.skillId,expected.id,first+' -> '+last);
    assert(!p.buffered(first,8));
  }
console.log('PASS rapid skill changes during hitstop');

// 远端命中后的触屏连点，短按后即松手也应接上第一击。
for(const i of [0,4,5,7]) for(const dir of [-1,1]) for(const gap of [115,510,580]) {
  const {b,p,d,step}=duel(i,1);
  p.x=b.stageW/2; d.x=p.x+dir*gap; p.qi=100;
  const hits=[];
  const apply=b.applyHit.bind(b);
  b.applyHit=(a,t,A,...args)=>{
    const result=apply(a,t,A,...args);
    if(result==='hit') hits.push(A.name);
    return result;
  };
  const key=i===5?'skill3':'skill1';
  I.virtual(key,true);step();I.virtual(key,false);
  for(let n=0;n<30&&!hits.length;n++)step();
  assert.equal(hits.length,1,'rush reach '+[i,dir,gap]);
  assert.equal(b.hitstop,6);
  I.virtual('light',true,'');step();I.virtual('light',false);
  for(let n=0;n<32&&hits.length<2;n++) {
    step();
    assert((d.x-p.x)*dir>0,'rush crossed the target');
  }
  assert.equal(hits[1],'light1','tap during hitstop '+[i,dir,gap]);
}
for(const dir of [-1,1]){
  const {b,p,d,step}=duel(0,1);
  p.x=b.stageW/2;d.x=p.x+dir*105;
  p.startLight();
  for(let n=0;n<12&&!b.hitstop;n++)step();
  assert(p.currentAction.connected);
  I.virtual('dash',true,dir===1?'left':'right');step();I.virtual('dash',false);
  for(let n=0;n<8&&!p.dashTimer;n++)step();
  assert(p.dashTimer>0 && p.vx*dir<0);
  assert.equal(p.currentAction,null,'cancel must clear previous hitbox');
  const start=p.x;
  for(let n=0;n<16;n++)step();
  assert.equal(p.dashTimer,0);
  assert((start-p.x)*dir>210 && (start-p.x)*dir<260);
}
console.log('PASS mirrored dash cancel, rush reach and hitstop follow-ups');
