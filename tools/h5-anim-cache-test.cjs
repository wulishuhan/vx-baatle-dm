// Exercise actual H5 loader with asynchronously completed image objects,
// independently of the WeChat bundle and without device-specific FPS claims.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..');
function boot(tier) {
  const requests=[];
  class Image {
    constructor(){this.complete=false;this.naturalWidth=0;}
    set src(v){this.url=v;requests.push(v);}
    decode(){return Promise.resolve();}
  }
  const perf={tier,get cacheLimit(){return [192,96,64][this.tier]*1048576}};
  const w={RZ:{Perf:perf}};
  for(const name of ['config','anim_meta','anim_compact','anim_loop','anim_trim','anim_render'])
    new Function('window','RZ','Image',fs.readFileSync(path.join(root,'js',name+'.js'),'utf8'))(w,w.RZ,Image);
  return {R:w.RZ,perf,requests,settle(){for(const [key,img] of Object.entries(w.RZ.Anim._images)){
    if(img.complete || img._compactError) continue;
    img.complete=true;img.naturalWidth=1;
  }}};
}
function f(char,act,situation='whiff'){
  const skill=act==='skill1', n=Number(act.at(-1))-1, normal=act.startsWith('light');
  const currentAction=skill?{...char.skills[0],skillId:char.skills[0].id}:normal?{...char.normals.light[n],name:act}:null;
  if(currentAction && situation==='hit')currentAction.impactFrame=currentAction.startup+1;
  return {char,state:skill?'skill':normal?'attack':act,stateFrame:0,currentAction};
}
for(const tier of [0,1,2]){
  const {R,perf,requests,settle}=boot(tier), A=R.Anim, [rin,rengai]=R.ROSTER;
  A.preload(rin.id);A.preload(rengai.id);settle();
  const count=requests.length;
  assert.equal(new Set(requests).size,count,'preload duplicates');
  assert(requests.every(v=>tier>0?v.startsWith('miniprogram/'):v.startsWith('assets/anim/')));
  assert(Object.keys(R.ANIM_COMPACT).length===Object.keys(R.ANIM_META).length);
  for(const [key,m] of Object.entries(R.ANIM_COMPACT)){
    assert(fs.existsSync(path.join(root,m.src)),key+' missing compact atlas');
    assert(m.fw<=R.ANIM_META[key].fw && m.fh<=R.ANIM_META[key].fh,key+' invalid compact size');
  }
  for(const situation of ['hit','guard','whiff']){
    for(const [actor,other] of [[rin,rengai],[rengai,rin]]){
      for(const name of ['light1','light2','light3','skill1']){
        const fighter=f(actor,name,situation),act=fighter.currentAction;
        const opp=f(other,situation==='hit'?'hit':situation==='guard'?'guard':'idle');
        for(let i=0;i<act.startup+act.active+act.recovery;i++){
          fighter.stateFrame=i;opp.stateFrame=i;
          const c=A._select(fighter);assert(c && c.key===actor.id+'_'+name,'first/warm '+name+' '+situation+' tier '+tier);
          const r=A._frame(fighter,c,i);assert(r.fi>=0 && r.fi<c.m.count);
          assert(A._select(opp), 'opponent pose lost at tier '+tier);
          assert(A.cacheBytes<=perf.cacheLimit);
          assert.equal(c.m.fw,tier?R.ANIM_COMPACT[c.key].fw:R.ANIM_META[c.key].fw);
        }
      }
    }
  }
  assert.equal(requests.length,count,'common J/Q actions should not request/decode again after warmup');
  const used=A.cacheBytes;
  // Quality reduction enforces a smaller budget; subsequent allocations use compact.
  perf.tier=2;A.trim();assert(A.cacheBytes<=64*1048576);
  A.trim(0);assert.equal(A.cacheBytes,0);
  A.clip('rin','light1');assert(requests.at(-1).startsWith('miniprogram/'));
  // If compact files were omitted by a nonstandard deployment, retry original once.
  const img=A._images.rin_light1;img.onerror();assert(!A.clip('rin','light1'));
  assert(requests.at(-1).startsWith('assets/anim/'));settle();
  assert(A.clip('rin','light1')?.m.fw===R.ANIM_META.rin_light1.fw);
  console.log('PASS H5 tier '+tier+' '+count+' preload requests, '+(used/1048576).toFixed(2)+' MiB, both characters J1/J2/J3/Q, hit/guard/whiff, no repeated requests');
}

// All pairs of selectable characters: low-tier first common attack and idle
// must remain ready; no unselected character preloading.
const {R:rosterR}=boot(2);
for(const a of rosterR.ROSTER)for(const b of rosterR.ROSTER){
  const {R,requests,settle,perf}=boot(2),A=R.Anim;
  A.preload(a.id);A.preload(b.id);settle();
  const start=requests.length;
  for(const char of [a,b]){
    for(const name of ['idle','light1','light2','light3','skill1']){
      const fighter=f(char,name), c=A._select(fighter);
      assert(c, 'low tier missing '+char.id+' '+name+' pairing '+a.id+'/'+b.id);
      assert(c.key.startsWith(char.id+'_'));
      if(R.ANIM_META[char.id+'_'+name]?.authored)assert.equal(c.key,char.id+'_'+name);
    }
  }
  assert.equal(requests.length,start,'unexpected cold request for '+a.id+'/'+b.id);
  assert(A.cacheBytes<=perf.cacheLimit);
}
console.log('PASS low-tier all 64 selectable character pairings: idle, J1/J2/J3/Q warm');
