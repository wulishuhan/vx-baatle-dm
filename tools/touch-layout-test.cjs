const assert = require('node:assert/strict');
global.wx = {};
const RZ = require('../miniprogram/engine/rz-bundle.js');
for (const path of ['../js/controls.js','../miniprogram/utils/mp-controls.js']) {
  const {create} = require(path);
  let saved='';
  const hooks={loadLayout:()=>saved,saveLayout:(key,data)=>{saved=data}};
  let controls=create(RZ,hooks);
  const pad=110;
  const tap=(x,y)=>{controls.down(1,x,y,pad);controls.up(1)};
  const btn=act=>controls.BTN.find(b=>b.act===act);
  function drag(act,x,y,cancel=false) {
    const src=btn(act);
    controls.down(2,src.x+pad,src.y,pad);
    controls.move(2,x+pad,y,pad);
    controls.up(2,cancel);
  }
  function valid() {
    const buttons=controls.BTN.filter(b=>b.act!=='pause');
    for(const b of buttons) {
      assert(b.x+b.r<=1270 && b.y+b.r<=706);
      for(const a of buttons) if(a!==b)
        assert(Math.hypot(a.x-b.x,a.y-b.y)>=a.r+b.r);
    }
  }
  RZ.Input.clear();
  controls.edit(true);
  const original=btn('guard').x;
  drag('guard',btn('light').x,btn('light').y);
  assert.equal(btn('guard').x,original,'overlap rolls back');
  drag('guard',740,600,true);
  assert.equal(btn('guard').x,original,'system cancellation');
  drag('guard',740,600);
  tap(508,231);tap(263,332);tap(508,433);tap(508,534);
  valid();
  assert(controls.rightInset>620);
  tap(1120,68);
  const settings=JSON.parse(saved);
  assert.deepEqual(settings.positions.guard,[740,600]);
  assert.equal(settings.size,112);assert.equal(settings.opacity,40);
  assert.equal(settings.speed,150);assert.equal(settings.dead,25);
  assert(!controls.editing && !RZ.Input.down('guard'));
  const pos=btn('guard').x;
  controls=create(RZ,hooks);
  assert.equal(btn('guard').x,pos,'reload');
  controls.edit(true);tap(769,68);assert.equal(btn('guard').x,original);
  tap(944,68);assert.equal(btn('guard').x,pos,'cancel reset');
  for(const pad of [0,65,110]) {
    controls.down(4,pos+pad,btn('guard').y,pad);
    assert(RZ.Input.down('guard'));controls.up(4);
    controls.down(7,150,540,pad);controls.move(7,150,514,pad);
    assert(!RZ.Input.down('aimUp'),'larger dead zone');
    controls.move(7,150,500,pad);assert(RZ.Input.down('aimUp'));
    controls.up(7);controls.reset();
    const game={touch:true,controls,buttonPad:pad};
    const b=new RZ.Duel(game,{cpu:true,picks:[0,1],stage:0,wins:[0,0],round:1});
    b.viewPadX=pad;b.player.x=1230;b.enemies[0].x=1430;
    for(let i=0;i<120;i++)b.updateCamera();
    const right=(1430-b.camX)*b.viewZoom-pad;
    assert(right+60<pos+pad-btn('guard').r,'fighter clear of moved guard');
  }
  controls.edit(true);tap(769,68);tap(1120,68);
  assert.equal(JSON.parse(saved).size,100);
  saved='{broken';
  controls=create(RZ,hooks);valid();
  console.log('PASS '+path);
}
