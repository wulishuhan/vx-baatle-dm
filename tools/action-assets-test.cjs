const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname,'..');
global.wx = {};
const MP = require('../miniprogram/engine/rz-bundle.js');
class FakeImage { constructor(){this.complete=true;this.naturalWidth=288;this.naturalHeight=288} set src(value){this._src=value} get src(){return this._src} }
const win = {RZ:{}};
for(const name of ['config','anim_meta','anim_loop','anim_trim','anim_render']){
  new Function('window','RZ','Image',fs.readFileSync(path.join(root,'js',name+'.js'),'utf8'))(win,win.RZ,FakeImage);
}
const Web=win.RZ;
const check=(RZ,dir,size)=>{
  const ready=new FakeImage();
  for(const k of Object.keys(RZ.ANIM_META))if(k.startsWith('rin_')||k.startsWith('rengai_')||k.startsWith('yalan_')||k.startsWith('zero_')||k.startsWith('shade_')||k.startsWith('forge_')||k.startsWith('moon_')||k.startsWith('abyss_'))RZ.Anim._images[k]=ready;
  const rin=RZ.ROSTER.find(x=>x.id==='rin');
  const action=(sk)=>({char:rin,state:sk.id.endsWith('_ult')?'ult':'skill',stateFrame:0,currentAction:{...sk,skillId:sk.id}});
  for(const [name,sk,count,cols] of [['skill1',rin.skills[0],20,5],['skill2',rin.skills[1],6,2],['skill3',rin.skills[2],6,2],['ult',rin.ult,8,3]]){
    const key='rin_'+name,m=RZ.ANIM_META[key];
    assert(m.authored && m.cols===cols && m.rows===(name==='skill1'?4:3) && m.count===count && m.fw===(name==='skill1'?size*5/4:size) && m.fh===size,key);
    assert(fs.existsSync(path.join(dir,m.src)),key+' missing asset');
    const f=action(sk), c=RZ.Anim._select(f);
    assert.equal(c.key,key);
    const seq=[];for(let i=0;i<sk.startup+sk.active+sk.recovery;i++){f.stateFrame=i;seq.push(RZ.Anim._frame(f,c,0).fi)}
    assert(seq.includes(2)&&seq.includes(3)&&seq.includes(count-1),'missing impact/follow-through '+key);
    if(name==='skill1'){
      assert(m.sourceMotion && m.bakedTrail);
      assert.equal(new Set(seq).size,20,'every selected continuous motion cel must be used');
      assert.equal(seq[sk.startup],5,'dash slash begins on active frame');
      assert.equal(seq[sk.startup+sk.active-1],11,'arc ends on last active frame');
      assert.equal(seq.at(-1),19,'settled final stance');
    }

    assert(seq.every((v,i)=>v>=0&&v<count&&(!i||v>=seq[i-1])),'unstable frames '+key);
    console.log('PASS',key,dir,Array.from(new Set(seq)).join(','));
  }
  const rengai=RZ.ROSTER.find(x=>x.id==='rengai');
  for(const [name,sk,count,cols] of [['skill1',rengai.skills[0],24,5],['skill2',rengai.skills[1],6,2],['skill3',rengai.skills[2],6,2],['ult',rengai.ult,9,3]]){
    const key='rengai_'+name,m=RZ.ANIM_META[key];
    assert(m.authored && m.cols===cols && m.rows===(name==='skill1'?5:3) && m.count===count && m.fw===(name==='skill1'?size*5/4:size) && m.fh===size,key);
    assert(fs.existsSync(path.join(dir,m.src)),key+' missing asset');
    const f={...action(sk),char:rengai},c=RZ.Anim._select(f);
    assert.equal(c.key,key);
    const seq=[];for(let i=0;i<sk.startup+sk.active+sk.recovery;i++){f.stateFrame=i;seq.push(RZ.Anim._frame(f,c,0).fi)}
    assert.equal(new Set(seq).size,count,key+' missing pose');
    if(name==='skill1'){
      assert(m.sourceMotion && !m.bakedTrail,'punch remains free of baked hit flash');
      assert.equal(seq[sk.startup],8,'extended fist starts active window');
      assert.equal(seq[sk.startup+sk.active-1],13,'extended fist follows through');
      assert.equal(seq.at(-1),23,'settled boxing stance');
    }

    assert(seq.every(v=>v>=0&&v<count),key+' out of bounds');
    if(name==='ult'){
      const strikes=[3,4,5,3,4,5,3,7];
      assert.equal(seq[sk.startup+1],2,'grab posture');
      assert.deepEqual(strikes.map((_,i)=>seq[sk.startup+8*(i+1)]),strikes,'punch cadence / finisher');
      assert.equal(seq.at(-1),8,'recover');
    }else assert(seq.every((v,i)=>!i||v>=seq[i-1]),key+' nonmonotonic');
    console.log('PASS',key,dir,Array.from(new Set(seq)).join(','));
  }
  for (const char of [rin,rengai]) {
    const key=char.id+'_sweep',m=RZ.ANIM_META[key],A=char.normals.sweep;
    assert(m.authored && m.cols===2 && m.rows===3 && m.count===6 && m.fw===size && m.fh===size,key);
    assert(fs.existsSync(path.join(dir,m.src)),key+' missing asset');
    const f={char,state:'attack',stateFrame:0,currentAction:A};
    const c=RZ.Anim._select(f);
    assert.equal(c.key,key);
    const seq=[];
    for(let i=0;i<A.startup+A.active+A.recovery;i++){f.stateFrame=i;seq.push(RZ.Anim._frame(f,c,0).fi)}
    assert.deepEqual([...new Set(seq)],[0,1,2,3,4,5],key+' missing pose');
    f.stateFrame=A.startup;
    assert.equal(RZ.Anim._pose(f,0,c).sy,1,'authored low sweep must not double squash');
    assert(RZ.Anim._pose(f,0).sy<1,'legacy sweep retains low pose');
    const img=RZ.Anim._images[key];
    RZ.Anim._images[key]={complete:false,naturalWidth:0};
    assert.notEqual(RZ.Anim._select(f)?.key,key,key+' missing fallback');
    RZ.Anim._images[key]=img;
    console.log('PASS',key,dir,Array.from(new Set(seq)).join(','));
  }
  for (const char of [rin,rengai]) {
    const key=char.id+'_dive',m=RZ.ANIM_META[key],A=char.normals.dive;
    assert(m.authored && m.diveLanding && m.cols===2 && m.rows===3 && m.count===6 && m.fw===size && m.fh===size,key);
    assert(fs.existsSync(path.join(dir,m.src)),key+' missing asset');
    const f={char,state:'attack',stateFrame:0,currentAction:A,onGround:false};
    const c=RZ.Anim._select(f);
    assert.equal(c.key,key);
    const seq=[];
    for(let i=0;i<A.startup+A.active+A.recovery;i++){f.stateFrame=i;seq.push(RZ.Anim._frame(f,c,0).fi)}
    assert.deepEqual([...new Set(seq)],[0,1,2,3],key+' landing pose while airborne');
    f.state='idle';f.currentAction=null;f.onGround=true;f.diveLandT=7;
    assert.equal(RZ.Anim._select(f).key,key);
    assert.equal(RZ.Anim._frame(f,c,0).fi,4);
    f.diveLandT=3;assert.equal(RZ.Anim._frame(f,c,0).fi,5);
    f.state='run';assert.notEqual(RZ.Anim._select(f)?.key,key,'landing pose must not override movement');
    f.state='idle';f.diveLandT=0;assert.equal(RZ.Anim._select(f).key,char.id+'_idle');
    f.diveLandT=7;
    const img=RZ.Anim._images[key];RZ.Anim._images[key]={complete:false,naturalWidth:0};
    assert.equal(RZ.Anim._select(f).key,char.id+'_idle','landing fallback');
    RZ.Anim._images[key]=img;
    console.log('PASS',key,dir,'air 0,1,2,3 / land 4,5');
  }
  for(const char of [rin,rengai]){
    const key=char.id+'_dashAttack',m=RZ.ANIM_META[key],A={...char.normals.dashAttack,name:'dashAttack'};
    assert(m.authored && m.cols===2 && m.rows===3 && m.count===6 && m.fw===(char.id==='rin'?size*9/8:size) && m.fh===size,key);
    assert(fs.existsSync(path.join(dir,m.src)),key+' missing asset');
    const f={char,state:'attack',stateFrame:0,currentAction:A};
    const c=RZ.Anim._select(f);assert.equal(c.key,key);
    const seq=[];for(let i=0;i<A.startup+A.active+A.recovery;i++){f.stateFrame=i;seq.push(RZ.Anim._frame(f,c,0).fi)}
    assert.deepEqual([...new Set(seq)],[0,1,2,3,4,5],key+' missing pose');
    f.stateFrame=A.startup;assert.equal(RZ.Anim._pose(f,0,c).sx,1,'authored dash avoids extra stretch');
    const img=RZ.Anim._images[key];RZ.Anim._images[key]={complete:false,naturalWidth:0};
    assert.notEqual(RZ.Anim._select(f)?.key,key,'loading fallback');RZ.Anim._images[key]=img;
    console.log('PASS',key,dir,seq.length,'game frames');
  }
  const yalan=RZ.ROSTER.find(x=>x.id==='yalan');
  for(const [name,sk] of [['skill1',yalan.skills[0]],['skill2',yalan.skills[1]],['skill3',yalan.skills[2]],['ult',yalan.ult]]){
    const key='yalan_'+name,m=RZ.ANIM_META[key];
    assert(m.authored && m.cols===2 && m.rows===3 && m.count===6 && m.fw===size && m.fh===size,key);
    assert(fs.existsSync(path.join(dir,m.src)),key+' missing asset');
    const f={...action(sk),char:yalan},c=RZ.Anim._select(f);assert.equal(c.key,key);
    const seq=[];for(let i=0;i<sk.startup+sk.active+sk.recovery;i++){f.stateFrame=i;seq.push(RZ.Anim._frame(f,c,0).fi)}
    assert.deepEqual([...new Set(seq)].sort(),[0,1,2,3,4,5],key+' missing pose');
    if(name==='skill1'){assert.deepEqual([0,7,14].map(i=>seq[sk.startup+i]),[2,3,4],'three orb casts')}
    if(name==='ult'){assert.deepEqual(Array.from({length:9},(_,i)=>seq[sk.startup+i*9+1]),[2,3,2,3,2,3,2,3,4],'nine seals')}
    const img=RZ.Anim._images[key];RZ.Anim._images[key]={complete:false,naturalWidth:0};
    assert.notEqual(RZ.Anim._select(f)?.key,key,'loading fallback');RZ.Anim._images[key]=img;
    console.log('PASS',key,dir,Array.from(new Set(seq)).join(','));
  }
  const zero=RZ.ROSTER.find(x=>x.id==='zero');
  for(const [name,sk,count] of [['skill1',zero.skills[0],27],['skill2',zero.skills[1],17],['skill3',zero.skills[2],6],['ult',zero.ult,6]]){
    const key='zero_'+name,m=RZ.ANIM_META[key],continuous=name==='skill1'||name==='skill2';
    assert(m.authored && m.cols===(continuous?5:2) && m.rows===(continuous?Math.ceil(count/5):3) && m.count===count && m.fw===(continuous?size*5/4:size) && m.fh===size,key);
    assert(fs.existsSync(path.join(dir,m.src)),key+' missing asset');
    const f={...action(sk),char:zero},c=RZ.Anim._select(f);assert.equal(c.key,key);
    if(continuous) f.currentAction.impactFrame=sk.startup+1;
    const seq=[];for(let i=0;i<sk.startup+sk.active+sk.recovery;i++){f.stateFrame=i;seq.push(RZ.Anim._frame(f,c,0).fi)}
    assert.deepEqual([...new Set(seq)].sort((a,b)=>a-b),Array.from({length:count},(_,i)=>i),key+' missing pose');
    if(continuous){
      const beats=name==='skill1'?[5,19]:[7,11];
      assert(m.sourceMotion && !m.bakedTrail,'real shield motion without baked impact explosion');
      assert.deepEqual(m.beats[0],beats);
      assert.equal(seq[sk.startup],beats[0]);
      assert.equal(seq[sk.startup+sk.active-1],beats[1]);
      assert.equal(seq.at(-1),count-1);
      assert(seq.every((v,i)=>!i||v>=seq[i-1]),key+' nonmonotonic on confirmed hit');
      f.stateFrame=sk.startup+2;assert.equal(RZ.Anim._pose(f,0,c).sx,1,'shield keeps authored proportions');
    }
    if(name==='skill3')assert.deepEqual([1,5,9].map(i=>seq[sk.startup+i]),[2,3,4],'three thunder casts');
    if(name==='ult')assert.deepEqual([17,33,49,65].map(i=>seq[sk.startup+i]),[3,3,3,3],'four heavenly lightning events');
    const img=RZ.Anim._images[key];RZ.Anim._images[key]={complete:false,naturalWidth:0};
    if(name==='ult') assert(!RZ.Anim._select(f)?.m.authored,'ult legacy fallback');
    else assert.notEqual(RZ.Anim._select(f)?.key,key,'loading fallback');
    RZ.Anim._images[key]=img;
    console.log('PASS',key,dir,Array.from(new Set(seq)).join(','));
  }
  const shade=RZ.ROSTER.find(x=>x.id==='shade');
  for(const [name,sk,count,wide] of [['skill1',shade.skills[0],6,true],['skill2',shade.skills[1],5,true],['skill3',shade.skills[2],6,false],['ult',shade.ult,6,true]]){
    const key='shade_'+name,m=RZ.ANIM_META[key];
    assert(m.authored && m.cols===2 && m.rows===3 && m.count===count && m.fw===(wide?size*9/8:size) && m.fh===size,key);
    assert(fs.existsSync(path.join(dir,m.src)),key+' missing asset');
    const f={...action(sk),char:shade},c=RZ.Anim._select(f);assert.equal(c.key,key);
    const seq=[];for(let i=0;i<sk.startup+sk.active+sk.recovery;i++){f.stateFrame=i;seq.push(RZ.Anim._frame(f,c,0).fi)}
    assert.deepEqual([...new Set(seq)].sort(),Array.from({length:count},(_,i)=>i),key+' missing pose');
    if(name==='skill1'||name==='skill3'){f.stateFrame=sk.startup+2;assert.equal(RZ.Anim._pose(f,0,c).sx,1,'authored charge or uppercut proportions')}
    if(name==='skill2')assert.equal(seq[sk.startup],1,'paired blade release');
    if(name==='ult')assert.deepEqual([1,10,19,28,37,46,55].map(i=>seq[sk.startup+i]),[2,3,2,3,2,3,4],'seven shadow slashes and finishing thrust');
    const img=RZ.Anim._images[key];RZ.Anim._images[key]={complete:false,naturalWidth:0};
    if(name==='ult') assert(!RZ.Anim._select(f)?.m.authored,'ult legacy fallback');
    else assert.notEqual(RZ.Anim._select(f)?.key,key,'loading fallback');
    RZ.Anim._images[key]=img;
    console.log('PASS',key,dir,Array.from(new Set(seq)).join(','));
  }
  const forge=RZ.ROSTER.find(x=>x.id==='forge');
  for(const [name,sk] of [['skill1',forge.skills[0]],['skill2',forge.skills[1]],['skill3',forge.skills[2]],['ult',forge.ult]]){
    const key='forge_'+name,m=RZ.ANIM_META[key];
    assert(m.authored && m.cols===2 && m.rows===3 && m.count===6 && m.fw===size*9/8 && m.fh===size,key);
    assert(fs.existsSync(path.join(dir,m.src)),key+' missing asset');
    const f={...action(sk),char:forge},c=RZ.Anim._select(f);assert.equal(c.key,key);
    const seq=[];for(let i=0;i<sk.startup+sk.active+sk.recovery;i++){f.stateFrame=i;seq.push(RZ.Anim._frame(f,c,0).fi)}
    assert.deepEqual([...new Set(seq)].sort(),[0,1,2,3,4,5],key+' missing pose');
    if(name!=='ult'){f.stateFrame=sk.startup+2;const pose=RZ.Anim._pose(f,0,c);assert.equal(pose.sx,1,'authored proportions');assert.equal(pose.sy,1,'authored proportions')}
    if(name==='skill2')assert.equal(seq[sk.startup],2,'stomp at shockwave emission');
    if(name==='ult')assert.deepEqual([1,8,16,24,32,40,48,56,64].map(i=>seq[sk.startup+i]),[1,2,3,2,3,2,3,2,4],'grab, eight punches and finishing uppercut');
    const img=RZ.Anim._images[key];RZ.Anim._images[key]={complete:false,naturalWidth:0};
    if(name==='ult') assert(!RZ.Anim._select(f)?.m.authored,'ult legacy fallback');
    else assert.notEqual(RZ.Anim._select(f)?.key,key,'loading fallback');
    RZ.Anim._images[key]=img;
    console.log('PASS',key,dir,Array.from(new Set(seq)).join(','));
  }
  const moon=RZ.ROSTER.find(x=>x.id==='moon');
  for(const [name,sk] of [['skill1',moon.skills[0]],['skill2',moon.skills[1]],['skill3',moon.skills[2]],['ult',moon.ult]]){
    const key='moon_'+name,m=RZ.ANIM_META[key];
    assert(m.authored && m.cols===2 && m.rows===3 && m.count===6 && m.fw===size*9/8 && m.fh===size,key);
    assert(fs.existsSync(path.join(dir,m.src)),key+' missing asset');
    const f={...action(sk),char:moon},c=RZ.Anim._select(f);assert.equal(c.key,key);
    const seq=[];for(let i=0;i<sk.startup+sk.active+sk.recovery;i++){f.stateFrame=i;seq.push(RZ.Anim._frame(f,c,0).fi)}
    assert.deepEqual([...new Set(seq)].sort(),[0,1,2,3,4,5],key+' missing pose');
    if(name==='skill1')assert.deepEqual([0,7,14].map(i=>seq[sk.startup+i]),[2,3,4],'three orb releases through recovery');
    if(name==='skill2')assert.deepEqual([1,5,9].map(i=>seq[sk.startup+i]),[2,3,4],'three moon pillars');
    if(name==='skill3'){f.stateFrame=sk.startup+2;const pose=RZ.Anim._pose(f,0,c);assert.equal(pose.sx,1,'airborne proportions');assert.equal(pose.sy,1,'airborne proportions')}
    if(name==='ult')assert.deepEqual(Array.from({length:9},(_,i)=>seq[sk.startup+i*9+1]),[2,3,2,3,2,3,2,3,4],'nine moon seals');
    const img=RZ.Anim._images[key];RZ.Anim._images[key]={complete:false,naturalWidth:0};
    if(name==='ult') assert(!RZ.Anim._select(f)?.m.authored,'ult legacy fallback');
    else assert.notEqual(RZ.Anim._select(f)?.key,key,'loading fallback');
    RZ.Anim._images[key]=img;
    console.log('PASS',key,dir,Array.from(new Set(seq)).join(','));
  }
  const abyss=RZ.ROSTER.find(x=>x.id==='abyss');
  for(const [name,sk,count] of [['skill1',abyss.skills[0],6],['skill2',abyss.skills[1],6],['skill3',abyss.skills[2],5],['ult',abyss.ult,6]]){
    const key='abyss_'+name,m=RZ.ANIM_META[key];
    assert(m.authored && m.cols===2 && m.rows===3 && m.count===count && m.fw===size*9/8 && m.fh===size,key);
    assert(fs.existsSync(path.join(dir,m.src)),key+' missing asset');
    const f={...action(sk),char:abyss},c=RZ.Anim._select(f);assert.equal(c.key,key);
    const seq=[];for(let i=0;i<sk.startup+sk.active+sk.recovery;i++){f.stateFrame=i;seq.push(RZ.Anim._frame(f,c,0).fi)}
    assert.deepEqual([...new Set(seq)].sort(),Array.from({length:count},(_,i)=>i),key+' missing pose');
    if(name==='skill1'||name==='skill3'){f.stateFrame=sk.startup+2;const pose=RZ.Anim._pose(f,0,c);assert.equal(pose.sx,1,'authored proportions');assert.equal(pose.sy,1,'authored proportions')}
    if(name==='skill2')assert.deepEqual([0,6,12,18].map(i=>seq[sk.startup+i]),[2,3,2,4],'four fan shots through recovery');
    if(name==='ult')assert.deepEqual([1,17,33,49,65].map(i=>seq[sk.startup+i]),[2,3,3,3,4],'rift break + four pillars including finish');
    const img=RZ.Anim._images[key];RZ.Anim._images[key]={complete:false,naturalWidth:0};
    if(name==='ult') assert(!RZ.Anim._select(f)?.m.authored,'ult legacy fallback');
    else assert.notEqual(RZ.Anim._select(f)?.key,key,'loading fallback');
    RZ.Anim._images[key]=img;
    console.log('PASS',key,dir,Array.from(new Set(seq)).join(','));
  }
  // Run the actual Canvas rendering path for every authored action, not merely
  // the frame lookup: dedicated body cels must draw exactly once at original
  // proportions and keep their anticipation out of the active interval.
  let drawChecks=0, clips=0;
  for(const char of RZ.ROSTER) {
    const actions=[...char.skills.map((a,i)=>['skill'+(i+1),'skill',{...a,skillId:a.id}]),
      ['ult','ult',{...char.ult,skillId:char.ult.id}],
      ...['sweep','dashAttack','dive','heavy'].map(n=>[n,'attack',{...char.normals[n],name:n}]),
      ...char.normals.light.map((a,i)=>['light'+(i+1),'attack',{...a,name:'light'+(i+1)}])];
    for(const [name,state,A] of actions) {
      const key=char.id+'_'+name, meta=RZ.ANIM_META[key];
      if(!meta?.authored) continue;
      clips++;
      for(let fr=0;fr<A.startup+A.active+A.recovery;fr++){
        const f={char,state,stateFrame:fr,currentAction:A,x:400,y:500,onGround:name!=='dive',battle:{hitstop:fr===A.startup?3:0}};
        const c=RZ.Anim._select(f), r=RZ.Anim._frame(f,c,fr);
        assert.equal(c.key,key);
        assert.deepEqual(RZ.Anim._pose(f,fr,c),{rot:0,sx:1,sy:1,ox:0,oy:0,spin:0},key+' authored pose warped');
        if(fr<A.startup) assert(r.fi<meta.beats[0][0],key+' attack cel during anticipation');
        for(const facing of [1,-1]) {
          const calls=[];
          const ctx={globalAlpha:1,save(){},restore(){},translate(){},rotate(){},scale(x,y){calls.push(['scale',x,y])},drawImage(...a){calls.push(['draw',...a])}};
          const geo={drawH:128,facing,alpha:1};
          assert(RZ.Anim.tryDraw(ctx,f,fr,{},geo));
          assert.equal(geo.bakedTrail,!!meta.bakedTrail,key+' baked arc flag');
          assert.equal(calls.filter(v=>v[0]==='draw').length,1,key+' duplicated body sprite');
          assert.deepEqual(calls.filter(v=>v[0]==='scale'),[['scale',facing,1]],key+' stretched body sprite');
          drawChecks++;
        }
      }
    }
  }
  assert.equal(clips,54);
  console.log('PASS',dir,clips,'authored clips,',drawChecks,'mirrored Canvas frames with no body warp or ghost duplication');
  for(const char of [forge,RZ.makeEnemy('forge')]) {
    for(const [i,name] of ['light1','light2','light3','heavy'].entries()){
      const A={...(i<3?char.normals.light[i]:char.normals.heavy),name,impactFrame:1};
      const key='forge_'+name,m=RZ.ANIM_META[key],f={char,state:'attack',stateFrame:0,currentAction:A};
      assert(m.authored && m.linearTiming && !m.bakedTrail && fs.existsSync(path.join(dir,m.src)));
      const c=RZ.Anim._select(f),seq=[];
      assert.equal(c.key,key);
      for(let fr=0;fr<A.startup+A.active+A.recovery;fr++){f.stateFrame=fr;seq.push(RZ.Anim._frame(f,c,0).fi)}
      assert.deepEqual([...new Set(seq)],Array.from({length:m.count},(_,j)=>j),key+' complete fist motion');
      assert.equal(seq[A.startup],m.beats[0][0]);assert.equal(seq[A.startup+A.active-1],m.beats[0][1]);
      const old=RZ.Anim._images[key];RZ.Anim._images[key]={complete:false,naturalWidth:0};
      assert.equal(RZ.Anim._select(f),null,'unloaded fist clip never returns a hammer atlas');
      RZ.Anim._images[key]=old;
    }
    for(const [name,alias] of Object.entries({launcher:'light3',dashAttack:'light2',airLight1:'light1',airLight2:'light2',airLight3:'light3',airHeavy:'heavy',dive:'heavy',sweep:'heavy'})){
      const f={char,state:'attack',stateFrame:0,currentAction:{name}};
      assert.equal(RZ.Anim._select(f).key,'forge_'+alias,'related fist trajectory');
    }
  }
  console.log('PASS',dir,'Forge fighter and boss four fist actions, all phases, no hammer fallback');
  for(const char of [moon,RZ.makeEnemy('moon')]) {
    for(const [i,base] of char.normals.light.entries()){
      const name='light'+(i+1),key='moon_'+name,m=RZ.ANIM_META[key],A={...base,name,impactFrame:base.startup+1};
      assert(m.authored && m.linearTiming && !m.bakedTrail && fs.existsSync(path.join(dir,m.src)));
      const f={char,state:'attack',stateFrame:0,currentAction:A},c=RZ.Anim._select(f),seq=[];
      assert.equal(c.key,key);
      for(let fr=0;fr<A.startup+A.active+A.recovery;fr++){f.stateFrame=fr;seq.push(RZ.Anim._frame(f,c,0).fi)}
      assert.deepEqual([...new Set(seq)],Array.from({length:m.count},(_,j)=>j),key+' complete moon gesture');
      assert.equal(seq[A.startup],m.beats[0][0]);assert.equal(seq[A.startup+A.active-1],m.beats[0][1]);
      assert.equal(seq.at(-1),m.count-1);
      const old=RZ.Anim._images[key];RZ.Anim._images[key]={complete:false,naturalWidth:0};
      assert.notEqual(RZ.Anim._select(f)?.key,key,'fallback when an authored clip is loading');
      RZ.Anim._images[key]=old;
    }
  }
  console.log('PASS',dir,'Moon fighter three unique body gestures, boss existing two actions, complete timeline');
  for(const char of [abyss,RZ.makeEnemy('abyss')]) {
    for(const [i,base] of char.normals.light.entries()){
      const name='light'+(i+1),key='abyss_'+name,m=RZ.ANIM_META[key],A={...base,name,impactFrame:base.startup+1};
      assert(m.authored && m.linearTiming && !m.bakedTrail && fs.existsSync(path.join(dir,m.src)));
      const f={char,state:'attack',stateFrame:0,currentAction:A},c=RZ.Anim._select(f),seq=[];
      assert.equal(c.key,key);
      for(let fr=0;fr<A.startup+A.active+A.recovery;fr++){f.stateFrame=fr;seq.push(RZ.Anim._frame(f,c,0).fi)}
      assert.deepEqual([...new Set(seq)],Array.from({length:m.count},(_,j)=>j),key+' complete void blade path');
      assert.equal(seq[A.startup],m.beats[0][0]);assert.equal(seq[A.startup+A.active-1],m.beats[0][1]);
      assert.equal(seq.at(-1),m.count-1);
      const old=RZ.Anim._images[key];RZ.Anim._images[key]={complete:false,naturalWidth:0};
      assert.notEqual(RZ.Anim._select(f)?.key,key,'fallback when an authored clip is loading');
      RZ.Anim._images[key]=old;
    }
  }
  console.log('PASS',dir,'Abyss fighter and boss three independent void claw trajectories, complete timeline');


  // Actual dedicated jab, cross and uppercut cels must all survive the
  // timing map even on a hit-confirmed chained attack, with loading fallback.
  const punchCounts=[13,14,20], punchBeats=[[4,7],[4,8],[7,13]];
  for(let i=0;i<3;i++){
    const name='light'+(i+1),key='rengai_'+name,m=RZ.ANIM_META[key],A={...rengai.normals.light[i],name,linked:i>0,impactFrame:rengai.normals.light[i].startup+1};
    assert(m.authored && m.sourceMotion && m.count===punchCounts[i] && m.fw===size*5/4);
    assert(fs.existsSync(path.join(dir,m.src)));
    assert.deepEqual(m.beats[0],punchBeats[i]);
    const f={char:rengai,state:'attack',stateFrame:0,currentAction:A},c=RZ.Anim._select(f),seq=[];
    assert.equal(c.key,key);
    for(let fr=0;fr<A.startup+A.active+A.recovery;fr++){f.stateFrame=fr;seq.push(RZ.Anim._frame(f,c,0).fi)}
    assert.deepEqual([...new Set(seq)],Array.from({length:m.count},(_,j)=>j),key+' missing motion cel on confirmed contact');
    assert.equal(seq[A.startup],m.beats[0][0]);
    assert.equal(seq[A.startup+A.active-1],m.beats[0][1]);
    assert.equal(seq.at(-1),m.count-1);
    const old=RZ.Anim._images[key];RZ.Anim._images[key]={complete:false,naturalWidth:0};
    assert.notEqual(RZ.Anim._select(f)?.key,key,'fallback');
    RZ.Anim._images[key]=old;
  }
  console.log('PASS',dir,'Rengai three continuous unique punch clips, all cels on confirmed hit and chain');
  // New dedicated Rin slashes use every selected cel during a linked,
  // hit-confirmed attack; the curated clips below remain loading fallbacks.
  const slashCounts=[12,10,13], slashBeats=[[4,7],[4,7],[3,7]];
  for(let i=0;i<3;i++){
    const name='light'+(i+1),key='rin_'+name,m=RZ.ANIM_META[key],A={...rin.normals.light[i],name,linked:i>0,impactFrame:rin.normals.light[i].startup+1};
    assert(m.authored && m.sourceMotion && m.bakedTrail && m.count===slashCounts[i] && m.fw===(size===288?360:200) && m.fh===(size===288?288:160));
    assert(fs.existsSync(path.join(dir,m.src)));
    assert.deepEqual(m.beats[0],slashBeats[i]);
    const f={char:rin,state:'attack',stateFrame:0,currentAction:A},c=RZ.Anim._select(f),seq=[];
    assert.equal(c.key,key);
    for(let fr=0;fr<A.startup+A.active+A.recovery;fr++){f.stateFrame=fr;seq.push(RZ.Anim._frame(f,c,0).fi)}
    assert.deepEqual([...new Set(seq)],Array.from({length:m.count},(_,j)=>j),key+' missing motion cel on confirmed contact');
    assert.equal(seq[A.startup],m.beats[0][0]);
    assert.equal(seq[A.startup+A.active-1],m.beats[0][1]);
    assert.equal(seq.at(-1),m.count-1);
  }
  console.log('PASS',dir,'Rin three continuous unique slash clips, all cels on confirmed hit and chain');
  // Three materially different, manually reviewed fallback weapon trajectories.
  const wanted=[['rin_atk',[16,18,20,23]],['rin_heavy',[9,10,11,12]],['rin_launcher',[10,11,12,14,16,18]]];
  for(let n=0;n<3;n++) {
    const A={...rin.normals.light[n],name:'light'+(n+1)},f={char:rin,state:'attack',currentAction:A,x:400,y:500,stateFrame:A.startup};
    const dedicated='rin_light'+(n+1),dedicatedImage=RZ.Anim._images[dedicated];
    RZ.Anim._images[dedicated]={complete:false,naturalWidth:0};
    const hit=[];
    for(let j=0;j<A.active;j++){
      f.stateFrame=A.startup+j;
      const c=RZ.Anim._select(f);
      assert.equal(c.key,wanted[n][0]);
      const r=RZ.Anim._frame(f,c,0);
      assert.equal(r.phase,'active');
      hit.push(r.fi);
      assert.equal(RZ.Anim._pose(f,0,c).sx,1);
      const geo={drawH:128,facing:1,alpha:1},ctx={globalAlpha:1,save(){},restore(){},translate(){},rotate(){},scale(){},drawImage(){this.draws=(this.draws||0)+1}};
      assert(RZ.Anim.tryDraw(ctx,f,0,{},geo));
      assert.equal(geo.bakedTrail,true);
      assert.equal(ctx.draws,1);
    }
    assert.deepEqual(hit,wanted[n][1]);
    f.stateFrame=A.startup;
    const old=RZ.Anim._images[wanted[n][0]];
    RZ.Anim._images[wanted[n][0]]={complete:false,naturalWidth:0};
    const fallback=RZ.Anim._select(f);
    assert(!fallback?.curated,'fallback must not claim baked arc');
    RZ.Anim._images[wanted[n][0]]=old;
    RZ.Anim._images[dedicated]=dedicatedImage;
  }
  console.log('PASS',dir,'Rin J1 horizontal arc, J2 low crosscut, J3 ascending slash, actual attack cels and fallback');
  // Three additional fighters: the active frames have been reviewed against
  // their original full atlases; don't treat a held follow-through as J2/J3.
  const curatedWanted = {
    zero: [['atk',[10,11,12,13,14]],['atk',[38,39,40,41,42]],['heavy',[11,12,14,14,15,16,17]]],
    yalan:[['atk',[12,13,14,15]],['atk',[45,46,47,48]],['heavy',[13,14,15,16,17,18]]],
    shade:[['atk',[17,18,19]],['heavy',[21,22,23]],['heavy',[7,8,9,10,11]]]
  };
  for (const [id,expected] of Object.entries(curatedWanted)) {
    const char=RZ.ROSTER.find(c=>c.id===id);
    for(let n=0;n<3;n++){
      const A={...char.normals.light[n],name:'light'+(n+1),linked:n>0,impactFrame:char.normals.light[n].startup+1};
      const f={char,state:'attack',currentAction:A,x:400,y:500,stateFrame:0,onGround:true},hit=[];
      for(let j=0;j<A.startup+A.active+A.recovery;j++){
        f.stateFrame=j;
        const c=RZ.Anim._select(f),r=RZ.Anim._frame(f,c,0);
        assert(c.curated,id+' curated frame');
        assert(r.fi>=0&&r.fi<c.m.count,id+' frame bounds');
        assert.deepEqual(RZ.Anim._pose(f,0,c),{rot:0,sx:1,sy:1,ox:0,oy:0,spin:0});
        if(j>=A.startup && j<A.startup+A.active){
          assert.equal(c.key,id+'_'+expected[n][0]);
          assert.equal(r.phase,'active');hit.push(r.fi);
        }
        for(const facing of [1,-1]){
          const geo={drawH:128,facing,alpha:1},ctx={globalAlpha:1,save(){},restore(){},translate(){},rotate(){},scale(){},drawImage(){this.draws=(this.draws||0)+1}};
          assert(RZ.Anim.tryDraw(ctx,f,0,{},geo));assert.equal(geo.bakedTrail,true);assert.equal(ctx.draws,1);
        }
      }
      assert.deepEqual(hit,expected[n][1],id+' actual strike timing');
      f.stateFrame=A.startup;const key=id+'_'+expected[n][0],img=RZ.Anim._images[key];
      RZ.Anim._images[key]={complete:false,naturalWidth:0};
      assert(!RZ.Anim._select(f)?.curated,id+' missing source safely falls back');
      RZ.Anim._images[key]=img;
    }
  }
  console.log('PASS',dir,'Zero, Yalan, Shade nine reviewed normal trajectories, mirrored drawing and fallback');
  const legacy={m:RZ.ANIM_META.rin_skill,key:'rin_skill'};
  const f1=action(rin.skills[0]);f1.stateFrame=6;
  const f2=action(rin.skills[1]);f2.stateFrame=9;
  assert.notEqual(RZ.Anim._frame(f1,legacy,0).fi,RZ.Anim._frame(f2,legacy,0).fi,'Chinese names should not collapse different skill trims');
  assert.equal(RZ.Anim._select(f2).key,'rin_skill2');
};
check(Web,root,288);
check(MP,path.join(root,'miniprogram'),176);
