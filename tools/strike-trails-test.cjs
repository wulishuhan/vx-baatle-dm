const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
global.wx={};
const MP=require('../miniprogram/engine/rz-bundle.js');
const win={RZ:{Art:{drawFighter(){}}}};
for(const name of ['config','fighter','chibi_render']) new Function('window','RZ',fs.readFileSync(path.join(__dirname,'..','js',name+'.js'),'utf8'))(win,win.RZ);
for(const [label,RZ] of [['Web',win.RZ],['MP',MP]]){
  const fx=RZ.FX, events=[];
  RZ.FX=Object.fromEntries(['slash','ring','line','burst','dust','impact','directionalShake','zoom','flash'].map(name=>[name,(...args)=>events.push({name,args})]));
  const move=(id,action,dir=1)=>{
    events.length=0;
    const f={char:RZ.ROSTER.find(c=>c.id===id),x:400,y:612,scale:2.15,facing:dir,onGround:true};
    RZ.Fighter.prototype.strikeTrail.call(f,action);
    assert(!events.some(e=>['impact','directionalShake','zoom','flash'].includes(e.name)),'whiff creates impact');
    return events.map(e=>({...e,args:e.args.slice()}));
  };
  const normal=move('rin',{name:'light1'});
  const blade=normal.find(e=>e.name==='slash');
  assert(blade);
  assert.equal(move('rin',{name:'light2'}).filter(e=>e.name==='slash').length,2);
  assert(move('rin',{name:'sweep'}).find(e=>e.name==='slash').args[1]>blade.args[1]);
  assert(move('rin',{name:'launcher',launch:true}).find(e=>e.name==='slash').args[1]<blade.args[1]);
  for (const dir of [-1,1]) {
    const trail=move('rengai',{name:'light1'},dir);
    assert(!trail.some(e=>e.name==='slash'));
    assert(trail.some(e=>e.name==='ring'));
    const line=trail.find(e=>e.name==='line');assert(line && (line.args[2]-line.args[0])*dir>0);
  }
  for (const ch of RZ.ROSTER) if(ch.weapon!=='twinblade'&&ch.weapon!=='claw') {
    assert(!move(ch.id,{name:'heavy',super:true}).some(e=>e.name==='slash'),ch.id);
  }
  // The three new void-claw normals have distinct physical trajectories.
  const voids=['light1','light2','light3'].map((name,i)=>move('abyss',{name,launch:i===2}).filter(e=>e.name==='slash'));
  assert(voids.every(r=>r.length===1),'each authored claw gets one trail');
  const a=voids.map(v=>v[0].args);
  assert(a[0][3]>a[1][3] && a[1][3]>a[2][3],'descending, horizontal, rising angles');
  assert(a[1][1]>a[0][1] && a[2][1]<a[0][1],'low sweep and high launcher');
  for(const [i,name] of ['light1','light2','light3'].entries()){
    const l=move('abyss',{name,launch:i===2},-1).find(e=>e.name==='slash').args;
    assert(Math.abs(l[3]+a[i][3]-Math.PI)<.001,'void claw mirrored correctly');
    assert(l[0]<400 && a[i][0]>400);
  }
  // Bounded local background fill: no body or image draws, no glow during
  // ghost/awakening, and no change to light characters/bright forge stage.
  const glows=[],gradient={addColorStop:(...x)=>glows.push(x)};
  const ctx={globalAlpha:1,save(){},restore(){},createRadialGradient(...x){glows.push(x);return gradient},fillRect(...x){glows.push(x)}};
  const dark=(id,theme='street',awake=0)=>({char:{id},x:400,y:612,battle:{stage:{theme}},awakenT:awake});
  for(const id of ['abyss','shade']){
    glows.length=0;
    assert(RZ.drawDarkReadabilityLight(ctx,dark(id),200,1,false));
    assert.equal(glows.length,5,'one bounded radial fill');
    assert.equal(RZ.drawDarkReadabilityLight(ctx,dark(id),200,1,true),false);
    assert.equal(RZ.drawDarkReadabilityLight(ctx,dark(id,'forge'),200,1,false),false);
    assert.equal(RZ.drawDarkReadabilityLight(ctx,dark(id,'street',1),200,1,false),false);
  }
  assert.equal(RZ.drawDarkReadabilityLight(ctx,dark('rin'),200,1,false),false);
  // Verify the separate body-local crescent overlay cannot silently add a
  // sword to fists, shields, magic users, projectiles or throws.
  for(const ch of RZ.ROSTER) {
    const blade=ch.weapon==='twinblade'||ch.weapon==='claw';
    assert.equal(RZ.canDrawSlashArc({char:ch,state:'attack',currentAction:{name:'light1'}}),blade,ch.id);
    assert.equal(RZ.canDrawSlashArc({char:ch,state:'attack',currentAction:{name:'throw'}}),false);
    assert.equal(RZ.canDrawSlashArc({char:ch,state:'skill',currentAction:{kind:'projectile'}}),false);
    assert.equal(RZ.canDrawSlashArc({char:ch,state:'skill',currentAction:{kind:'dash_slash'}}),blade);
  }
  RZ.FX=fx;
  console.log('PASS',label,'weapon-specific normal, mirrored punch, low sweep, launcher, whiff');
}
