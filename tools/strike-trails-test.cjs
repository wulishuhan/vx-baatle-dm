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
