// 冷启动、单包就绪、超时、页面销毁和前后台切换。所有时钟与宿主回调都在进程内模拟。
const assert = require('node:assert/strict');
const path = require('node:path');
const root = process.env.RZ_MP_ROOT || path.resolve(__dirname,'../miniprogram');
const requests = [], frames = new Map(), images = [], timers = new Map();
const storage = new Map();
let id = 0;
global.wx = {
  getStorageSync: key => storage.get(key),
  setStorageSync: (key,value) => storage.set(key,value),
  loadSubpackage: options => requests.push(options)
};
const RZ = require(path.join(root,'engine/rz-bundle.js'));
const create = require(path.join(root,'utils/mp-game.js'));
const canvas = {
  requestAnimationFrame(cb) { frames.set(++id,cb); return id; },
  cancelAnimationFrame(k) { frames.delete(k); },
  getContext() { return {}; },
  createImage() { const img = {width:0,height:0}; images.push(img); return img; }
};
global.setTimeout = (cb,ms) => {timers.set(++id,{cb,ms});return id};
global.clearTimeout = k => timers.delete(k);
const page = {data:{},setData(patch){Object.assign(this.data,patch)}};
const game = create(page,RZ);
game.attach(canvas,844,390);
assert.equal(requests.length,0);
assert.deepEqual(images.map(x=>x.src),['/assets/title_key.webp']);
images[0].onload();
assert(page.data.ready);
game.startTrial();
assert.equal(game.scene,'battle');
const pick = name => requests.find(r=>r.name===name);
pick('p_rin').success();
assert(RZ.Anim._images.rin_idle);
assert(!RZ.Anim._images.wisp_idle);
const old = pick('p_wisp');
const timer = timers.get(game.packTimers.p_wisp);
assert.equal(timer.ms,12000);
timer.cb();
assert(game.packsFailed.p_wisp);
game.clearPackFails();
game.preloadAnim(['rin','wisp']);
const retry = requests.filter(r=>r.name==='p_wisp').at(-1);
assert.notEqual(old,retry);
old.success();
assert(!game.packsLoaded.p_wisp);
retry.success();
assert(RZ.Anim._images.wisp_idle);
for (let i=0;i<3;i++){
  game.onHide();
  assert.equal(game.scene,'pause');
  assert.equal(frames.size,0);
  game.onShow(); game.onShow();
  assert.equal(frames.size,1);
  assert.equal(game.scene,'pause');
  game.tapResume();
}
game.toggleMute();
assert.equal(storage.get('rz_wechat_muted'),'1');
game.destroy();
for(const request of requests)request.success();
assert.equal(frames.size,0);
assert.equal(timers.size,0);
assert.deepEqual(Object.keys(RZ.Anim._images),[]);
console.log('Wechat lifecycle and subpackage checks passed');
