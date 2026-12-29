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
  const m=RZ.ANIM_META.rin_skill1;
  assert(m.authored && m.cols===2 && m.rows===3 && m.count===6 && m.fw===size && m.fh===size);
  assert(fs.existsSync(path.join(dir,m.src)));
  const ready=new FakeImage();
  for(const k of Object.keys(RZ.ANIM_META))if(k.startsWith('rin_'))RZ.Anim._images[k]=ready;
  const rin=RZ.ROSTER.find(x=>x.id==='rin');
  const action=(sk)=>({char:rin,state:'skill',stateFrame:0,currentAction:{...sk,skillId:sk.id}});
  const f=action(rin.skills[0]);
  const c=RZ.Anim._select(f);
  assert.equal(c.key,'rin_skill1');
  const seq=[];for(let i=0;i<32;i++){f.stateFrame=i;seq.push(RZ.Anim._frame(f,c,0).fi)}
  assert(seq.includes(2)&&seq.includes(3)&&seq.includes(5),'missing visible impact/follow-through');
  assert(seq.every((v,i)=>v>=0&&v<6&&(!i||v>=seq[i-1])),'unstable frames');
  const legacy={m:RZ.ANIM_META.rin_skill,key:'rin_skill'};
  const f1=action(rin.skills[0]);f1.stateFrame=6;
  const f2=action(rin.skills[1]);f2.stateFrame=9;
  assert.notEqual(RZ.Anim._frame(f1,legacy,0).fi,RZ.Anim._frame(f2,legacy,0).fi,'Chinese names should not collapse different skill trims');
  const other=RZ.Anim._select(f2);
  assert(other.key!=='rin_skill1');
  console.log('PASS',dir,seq.join(','));
};
check(Web,root,288);
check(MP,path.join(root,'miniprogram'),176);
