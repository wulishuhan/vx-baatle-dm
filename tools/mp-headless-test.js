/* ============================================================
   Headless 冒烟测试（Node，不需要微信运行时）：
   用假 canvas / 假 ctx / 假 page 驱动 mp-game 控制器，走完
   标题→选人→5 关→结局→战败→暂停 的完整流程，并验证虚拟按键。
   运行：node tools/mp-headless-test.js
   ============================================================ */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', 'miniprogram');

const store = {};
const packState = { delay: 0, fail: {} };
const packLog = [];
const vibeLog = [];
global.wx = {
  getStorageSync: (k) => store[k],
  setStorageSync: (k, v) => { store[k] = v; },
  removeStorageSync: (k) => { delete store[k]; },
  vibrateShort: (o) => { vibeLog.push(o && o.type); },
  loadSubpackage: (opt) => {
    const name = opt && opt.name;
    packLog.push(name);
    const fire = () => {
      if (!opt) return;
      if (packState.fail[name]) {
        if (opt.fail) opt.fail({ errMsg: 'loadSubpackage:fail mock ' + name });
      } else if (opt.success) {
        opt.success({ errMsg: 'loadSubpackage:ok' });
      }
      if (opt.complete) opt.complete();
    };
    if (packState.delay > 0) setTimeout(fire, packState.delay); else fire();
  }
};

function makeCtx() {
  const grad = { addColorStop() {} };
  const target = {
    canvas: { width: 1280, height: 720 },
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    measureText: () => ({ width: 12 }),
    getImageData: () => ({ data: [] })
  };
  return new Proxy(target, {
    get(t, k) {
      if (k in t) return t[k];
      return function () { return undefined; };
    },
    set(t, k, v) { t[k] = v; return true; }
  });
}

function makeCanvas() {
  let ctx = makeCtx();
  return {
    width: 1280, height: 720,
    createImage() { return { width: 0, height: 0, src: '', onload: null, onerror: null }; },
    getContext() { return ctx; },
    requestAnimationFrame(cb) { return setTimeout(cb, 16); },
    cancelAnimationFrame(id) { clearTimeout(id); }
  };
}

const RZ = require(path.join(ROOT, 'engine', 'rz-bundle.js'));
const createGame = require(path.join(ROOT, 'utils', 'mp-game.js'));

const page = {
  data: {},
  setData(patch) { Object.assign(this.data, patch); }
};

const canvas = makeCanvas();
const game = createGame(page, RZ);
game.attach(canvas, 1280, 720);

const out = [];
function ok(cond, msg) { out.push((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; }

function stepN(n) { for (let i = 0; i < n; i++) game.step(); }
function skipDlg() { const b = game.battle; if (b && b.dialogue) b.skipDialogue(); }

// 阻止真实 rAF 循环干扰测试节奏
game.running = false;
if (game.raf) { try { canvas.cancelAnimationFrame(game.raf); } catch (e) {} }

// ---- 标题 ----
ok(page.data.scene === 'title', '初始场景 title');
ok(page.data.roster.length === 8 && page.data.diffs.length === 3, 'roster=8 diffs=3（4 主役 + 4 宿敌）');
ok(page.data.title.best === '0', '初始最高分 0');

// ---- 选人 ----
game.tapStart();
ok(page.data.scene === 'select', 'tapStart → select');
game.pickChar(2);
game.pickDiff(0);
ok(page.data.sel.name === RZ.ROSTER[2].name && page.data.sel.diffIdx === 0, '选择角色/难度同步 sel');
ok(page.data.sel.stats.length === 6 && page.data.sel.skills.length === 4, 'sel 属性 6 条 / 术式 4 条');
ok(page.data.sel.skills[3].ult === true, '第 4 条术式为奥义');

// ---- 开始闯关 ----
game.tapGo();
skipDlg();   // 后续手感用例直接进入战斗，跳过开场剧情对白（对白本身在新增章节单独测试）
ok(page.data.scene === 'battle' && game.battle, 'tapGo → battle 且创建 Battle');
{
  const srcMeta = fs.readFileSync(path.join(__dirname, '..', 'js', 'anim_meta.js'), 'utf8');
  const expectMeta = (srcMeta.match(/"src":\s*"assets\/anim\/[a-zA-Z0-9_]+\.webp"/g) || []).length;
  ok(RZ.ANIM_META && Object.keys(RZ.ANIM_META).length === expectMeta && expectMeta >= 54,
    'ANIM_META 与 js/anim_meta.js 一致（' + expectMeta + ' 条）');
}

// ---- 左侧浮动摇杆（左半屏任意位置按住拖动） ----
function toTouch(lx, ly) { const a = game.layout; return { x: (lx * a.scale + a.offX) * a.winW / a.bw, y: (ly * a.scale + a.offY) * a.winH / a.bh }; }
function stickDown(id, lx, ly) { const p = toTouch(lx, ly); game.touchStart({ changedTouches: [{ identifier: id, x: p.x, y: p.y }] }); }
function stickMove(id, lx, ly) { const p = toTouch(lx, ly); game.touchMove({ changedTouches: [{ identifier: id, x: p.x, y: p.y }] }); }
function stickUp(id) { game.touchEnd({ changedTouches: [{ identifier: id }] }); }
// 冻结敌人 AI 并挪远，避免摇杆测试期间被敌人击飞造成断言抖动
game.battle.enemies.forEach((e, i) => {
  e.aiTimer = 99999; e.vx = 0; e.vy = 0; e.state = 'idle'; e.x = 1120 + i * 40; e.y = RZ.GROUND_Y; e.onGround = true;
});
stepN(26);                       // 等轻击动作结束回到 idle
const SX = 150, SY = 600;
stickDown(9, SX, SY);
ok(!RZ.Input.down('left') && !RZ.Input.down('right') && !RZ.Input.down('up'), '摇杆按下未拖动时无方向');
stickMove(9, SX - 64, SY);
ok(RZ.Input.down('left') && !RZ.Input.down('right'), '摇杆左拖 → left');
stickMove(9, SX + 64, SY);
ok(RZ.Input.down('right') && !RZ.Input.down('left'), '摇杆右拖 → right');
stickMove(9, SX + 30, SY - 70);
ok(RZ.Input.down('right') && RZ.Input.down('aimUp') && !RZ.Input.down('up'), '摇杆右上斜拖 → right + aimUp');
stepN(2);
ok(game.battle.player.onGround, '上推等待组合技，不先跳');
const jumpBtn = game.controls.BTN.find(b => b.act === 'up');
game.controls.down(8, jumpBtn.x, jumpBtn.y, 0);
stepN(2);
game.controls.up(8);
ok(!game.battle.player.onGround, '独立跳跃键起跳');
stickMove(9, SX, SY);
ok(!RZ.Input.down('right') && !RZ.Input.down('up'), '摇杆回中释放全部方向');
stickUp(9);
ok(!RZ.Input.down('left') && !RZ.Input.down('right'), '摇杆松手释放');
// 只等到双脚落地，避免把之后敌人再次击飞算作跳跃失败。
for(let frames=0;frames<80 && !game.battle.player.onGround;frames++)stepN(1);
ok(game.battle.player.onGround === true, '落地后恢复站立');

// 右侧按钮（大按钮 + 留白偏移）仍可点
const lightBtn = game.controls.BTN.find(b => b.act === 'light');
const tLight = toTouch(lightBtn.x, lightBtn.y);
game.touchStart({ changedTouches: [{ identifier: 7, x: tLight.x, y: tLight.y }] });
ok(RZ.Input.down('light') === true, '点击轻击键 → Input.down(light)');
stepN(2);
ok(RZ.Input.down('light') === true, '按住期间保持 down');
game.touchEnd({ changedTouches: [{ identifier: 7 }] });
ok(RZ.Input.down('light') === false, '松手 → Input.down(light)=false');
stepN(30);

// 右侧留白（宽屏）：把轻击键向右偏移 pad 后仍能命中
const L2 = { winW: 844, winH: 390 };
game.resize(L2.winW, L2.winH);
const pad = game.pad();
ok(pad > 50, '宽屏留白 pad=' + pad.toFixed(1));
const tPad = toTouch(lightBtn.x + pad, lightBtn.y);
game.touchStart({ changedTouches: [{ identifier: 11, x: tPad.x, y: tPad.y }] });
ok(RZ.Input.down('light') === true, '宽屏下按键随 pad 右移后命中');
game.touchEnd({ changedTouches: [{ identifier: 11 }] });
game.resize(1280, 720);
stepN(30);

// ---- 暂停 ----
game.togglePause();
ok(page.data.scene === 'pause' && game.paused === true, '暂停 → scene=pause');
ok(typeof page.data.pause.stage === 'string' && page.data.pause.stage.indexOf('STAGE') === 0, 'pause.stage 文案');
game.tapResume();
ok(page.data.scene === 'battle' && game.paused === false, '继续 → battle');

// ================= 手感 / 打击反馈 / 镜头（引擎新特性） =================
// 振动接口（真机调用 wx.vibrateShort，节流 75ms）
vibeLog.length = 0;
try { RZ.__mp.vibrate.reset(); RZ.__mp.vibrate('heavy'); } catch (e) {}
ok(vibeLog.length === 1 && vibeLog[0] === 'heavy', '命中振动接口 → wx.vibrateShort(heavy)');
try { RZ.__mp.vibrate('heavy'); } catch (e) {}
ok(vibeLog.length === 1, '75ms 内重复振动被节流');

const pl = game.battle.player;
function resetMobs() {
  const b = game.battle;
  b.enemies.forEach((e, i) => {
    e.state = 'idle'; e.stateFrame = 0; e.currentAction = null; e.aiTimer = 99999; e.aiCombo = 0;
    e.vx = 0; e.vy = 0; e.y = RZ.GROUND_Y; e.onGround = true; e.invuln = 0; e.hitFlash = 0;
    e.hitSquash = 0; e.stunTimer = 0; e.bindTimer = 0; e.armor = 0; e.hp = e.maxHp;
    e.x = i === 0 ? 700 : 1150;
  });
}
function resetPlayer() {
  const p = pl;
  p.state = 'idle'; p.stateFrame = 0; p.currentAction = null; p.dashTimer = 0; p.dashCd = 0;
  p.atkCd = 0; p.forwardAtkCd = 0; p.vx = 0; p.vy = 0; p.y = RZ.GROUND_Y; p.onGround = true;
  p.chainStep = 0; p.comboStep = 0; p.comboTimer = 0; p.hitDone = {}; p.hitConfirmed = false;
  p.hitFlash = 0; p.hitSquash = 0; p.stunTimer = 0; p.bindTimer = 0; p.guardTimer = 0;
  p.hp = p.maxHp; p.invuln = 0; p.x = 560; p.facing = 1;
}

// 1) 按住轻击自动连打
RZ.Input.clear(); resetMobs(); resetPlayer();
let sawChain = 0;
RZ.Input.virtual('light', true);
for (let i = 0; i < 60; i++) { game.step(); if (pl.chainStep > sawChain) sawChain = pl.chainStep; }
RZ.Input.virtual('light', false);
ok(sawChain >= 2, '按住轻击自动连打（连段推进到第 ' + sawChain + ' 段）');
stepN(30);

// 2) 双击方向 → 瞬步
RZ.Input.clear(); resetMobs(); resetPlayer();
RZ.Input.virtual('right', true); game.step(); RZ.Input.virtual('right', false); game.step();
RZ.Input.virtual('right', true); game.step();
ok(pl.dashTimer > 0 && pl.vx > 10, '双击方向触发瞬步（vx=' + pl.vx.toFixed(1) + ', dashTimer=' + pl.dashTimer + '）');
RZ.Input.virtual('right', false);
stepN(30);

// 3) 攻击辅助瞄准 + 受击挤压 + 自动转身
RZ.Input.clear(); resetMobs(); resetPlayer();
stepN(4); resetMobs();
const tgt = game.battle.enemies[0];
pl.x = 770; pl.facing = 1;            // 背对敌人（敌人在左 70px）
const ehp0 = tgt.hp;
let sawSquash = false;
RZ.Input.virtual('light', true); game.step(); RZ.Input.virtual('light', false);
ok(pl.facing === -1, '背对敌人按攻击自动转身（facing=' + pl.facing + '）');
for (let i = 0; i < 12; i++) { game.step(); if (tgt.hitSquash > 0) sawSquash = true; }
ok(tgt.hp < ehp0, '自动转身后攻击命中敌人（HP ' + ehp0 + ' → ' + tgt.hp + '）');
ok(sawSquash, '命中后敌人出现受击挤压');
function camCenterOK(b) {
  const z = b.viewZoom;
  const span = (1280 + 2 * Math.max(0, b.viewPadX || 0)) / z;
  const cx = b.camX + span / 2;
  const extra = Math.max(0,b.viewPadX-b.game.pad());
  const margin = px => Math.min(b.stageW/2, span/2 - (b.game.touch ? (px+extra)/z : 0));
  return cx >= margin(340)-1 && cx <= b.stageW-margin(Math.max(556,b.game.controls.rightInset))+1;
}
ok(Number.isFinite(game.battle.camX) && camCenterOK(game.battle),
  '镜头视野保持在场地及触控留白范围: camX=' + game.battle.camX.toFixed(1) + ' zoom=' + game.battle.camZoom.toFixed(2));
stepN(30);

// 4) 镜头：参考《死神vs火影》的拉远取景（基准 <1，双人越远越拉远），平滑跟随不瞬移
RZ.Input.clear(); resetMobs(); resetPlayer();
const b4 = game.battle;
stepN(20);
ok(b4.camZoom <= .62 && b4.camZoom >= .59, '拉远基准镜头（camZoom=' + b4.camZoom.toFixed(2) + '，旧版恒 >=1）');
const camStart = b4.camX;
b4.camCX = 900;                        // 人为把中心推远，看它是否平滑收敛而非跳变
game.step();
ok(Math.abs((b4.camX) - camStart) < 260, '镜头平滑跟随（单帧位移 ' + Math.abs(b4.camX - camStart).toFixed(1) + '）');
stepN(90);
const camEnd = b4.camX;
ok(Math.abs(camEnd - camStart) < 500 && Number.isFinite(camEnd), '镜头 90 帧内稳定收敛（camX=' + camEnd.toFixed(1) + '）');
ok(camCenterOK(b4), '跟随收敛后视野仍在允许留白范围内');

// 4b) 双人距离 → 自动缩放：贴近时较近，拉开时更远（都在画面里）
resetMobs(); resetPlayer();
const fitB = game.battle;
fitB.enemies.forEach(e => { e.x = 660; }); pl.x = 560; fitB.camCX = 600;   // 贴脸 ~100px
stepN(70);
const zNear = fitB.camZoomTarget;
fitB.enemies.forEach(e => { e.x = 1500; }); pl.x = 360; fitB.camCX = 900;  // 全部敌人远在 ~1140px 外
stepN(90);
const zFar = fitB.camZoomTarget;
ok(zNear > zFar + .09 && zFar >= .47 && zNear <= .62,
  '双人越远镜头越拉远：近 ' + zNear.toFixed(2) + ' → 远 ' + zFar.toFixed(2));
const visibleWorld = 1280 / fitB.camZoom;
ok(visibleWorld >= Math.abs(fitB.enemies[0].x - pl.x) + 200,
  '拉远后两名角色都在画面内（视野 ' + visibleWorld.toFixed(0) + 'px，间隔 ' + Math.abs(fitB.enemies[0].x - pl.x) + 'px）');

// 4c) 宽屏手机（844×390）：战斗世界向两侧铺满，viewPadX 生效，镜头不越界
resetMobs(); resetPlayer();
game.resize(844, 390);
ok(game.vp() > 100, '宽屏手机单侧扩展视野 vp=' + game.vp().toFixed(0) + ' 逻辑像素（原先为黑边）');
game.retryStage();
skipDlg();
const bw = game.battle;
ok(Math.abs(bw.viewPadX - game.vp()) < 0.01 && bw.viewPadX > 100, '战斗接入 viewPadX=' + bw.viewPadX.toFixed(0));
let wideRenderOK = false;
try { game.scene = 'battle'; game.render(); wideRenderOK = true; } catch (e) { console.error(e); }
ok(wideRenderOK, '宽屏战斗渲染不抛错（铺满整屏）');
stepN(30);
ok(camCenterOK(bw), '宽屏下镜头视野仍在允许留白范围内');
game.resize(1280, 720);

// ================= 本轮修复回归：开场免战 / 波次站位 / AI 轮换与摩擦 / 雷柱目标 / 评级 / 奥义 HUD / Web 触屏 =================
RZ.Input.clear();
function mkBattle(opts) {
  opts = opts || {};
  const bt = new RZ.Battle({ onBattleEnd() {} }, opts.char || 'rin', opts.stage || 0,
    opts.diff || RZ.DIFFICULTIES[1], 1, 0);
  if (bt.dialogue) bt.skipDialogue();   // 旧回归用例直接进入战斗，跳过开场剧情对白
  return bt;
}
function readyFight(b) {
  b.state = 'fight'; b.stateTimer = 0;
  b.enemies.forEach(e => {
    e.state = 'idle'; e.stateFrame = 0; e.currentAction = null;
    e.y = RZ.GROUND_Y; e.vy = 0; e.onGround = true; e.vx = 0;
  });
}

// 1) 开场横幅期间不接敌
{
  const b = mkBattle();
  const hp0 = b.player.hp;
  let enemyActed = false;
  for (let i = 0; i < 60; i++) {
    b.update();
    b.enemies.forEach(e => { if (e.state === 'attack' || e.state === 'skill') enemyActed = true; });
  }
  ok(b.state === 'intro' && b.player.hp === hp0 && !enemyActed, '开场横幅期间敌人不出招、玩家不掉血');
  let guard = 0;
  while (b.state === 'intro' && guard++ < 200) b.update();
  ok(b.state === 'fight' && b.enemies.every(e => e.onGround && e.y === RZ.GROUND_Y && e.state === 'idle' && e.aiTimer > 0),
    '开场结束：敌人全部落地待机并错开首次行动');
}

// 2) 整波敌人生成不重叠 / 不贴边 / 不压玩家
{
  let bad = null, cases = 0;
  for (let st = 0; st < RZ.STAGES.length; st++) {
    const b = mkBattle({ stage: st });
    [300, 640, 1500].forEach(px => {
      b.stage.waves.forEach((w, wi) => {
        b.player.x = px;
        b.spawnWave(wi);
        const xs = b.enemies.map(e => e.x);
        const gapped = xs.every((x, i) => xs.every((y, j) => i === j || Math.abs(x - y) >= 150));
        const inside = xs.every(x => x >= 240 && x <= b.stageW - 240);
        const away = xs.every(x => Math.abs(x - px) >= 300);
        cases++;
        if (!gapped || !inside || !away) bad = { st, wi, px, xs: xs.map(v => Math.round(v)) };
      });
    });
  }
  ok(!bad, '整波敌人生成不重叠 / 不贴边 / 不压玩家（' + cases + ' 组' + (bad ? '，异常 ' + JSON.stringify(bad) : '') + '）');
}

// 3) AI 待机时速度衰减为 0（不再滑到玩家脚下叠团）
{
  const b = mkBattle();
  readyFight(b);
  b.player.x = 300; b.player.state = 'idle';
  const e = b.enemies[0];
  e.x = 1000; e.vx = 6; e.aiTimer = 99999; e.aiIntent = 'wait'; e.aiMove = 1;
  const x0 = e.x;
  for (let i = 0; i < 40; i++) e.update(b);
  ok(e.vx === 0 && Math.abs(e.x - x0) < 25,
    'AI 待机速度收敛到 0（位移 ' + Math.abs(e.x - x0).toFixed(1) + 'px）');
}

// 4) 多敌人轮流进攻：队友近身出招时另一敌人让位等待
{
  const b = mkBattle();
  readyFight(b);
  b.player.x = 500; b.player.state = 'idle'; b.player.currentAction = null;
  const e0 = b.enemies[0], e1 = b.enemies[1];
  e0.x = 640; e0.state = 'skill'; e0.dashTimer = 0;
  e1.x = 760; e1.state = 'idle'; e1.guardTimer = 0; e1.aiTimer = 0; e1.aiHold = 0; e1.aiReact = 0; e1.aiMove = 0;
  ok(b.allyAttacking(e1, 240) === true && b.allyAttacking(e0, 240) === false, '队友正在近身出招 → allyAttacking 为真');
  e1.controlAI(b);
  ok(e1.aiIntent === 'wait' && e1.aiMove === 0 && e1.aiTimer > 0, '队友出招时另一敌人进入 wait 让位，不叠在一起同时出招');
  e0.x = 1400;
  ok(b.allyAttacking(e1, 240) === false, '队友远离后不再让位');
}

// 5) 敌人雷柱技能以玩家为目标（不再砸在自己脚下）
{
  const b = mkBattle();
  readyFight(b);
  const z = new RZ.Fighter(RZ.makeEnemy('moon'), false, 1000, -1, b, {});
  z.state = 'idle'; z.y = RZ.GROUND_Y; z.onGround = true; z.qi = 100;
  b.enemies = [z];
  b.player.x = 300; b.player.hp = b.player.maxHp; b.player.state = 'idle'; b.player.onGround = true;
  const sk = z.char.skills.find(s => s.kind === 'thunder_pillar');
  const started = sk ? z.startAction(sk, 'skill', sk.name) : false;
  let ghostHit = false;
  for (let i = 0; i < 16; i++) { b.update(); if (b.player.hp < b.player.maxHp) ghostHit = true; }
  for (let i = 0; i < 26; i++) b.update();
  const xs = b.pillars.map(p => p.x);
  ok(started && !ghostHit, '雷柱技能起手阶段不会隔空隐形掉血');
  ok(xs.length >= 2, 'Boss 雷柱技能正常释放（落雷 ' + xs.length + ' 道）');
  ok(xs.length > 0 && xs.every(x => Math.abs(x - 300) <= 95),
    '敌人雷柱落点围绕玩家而非自身脚下：' + xs.map(v => Math.round(v)).join(','));
}

// 6) 评级按难度倍率前的基准分结算
{
  const easy = mkBattle({ diff: RZ.DIFFICULTIES[0] });
  easy.state = 'fight';
  easy.stats.maxCombo = 25; easy.stats.time = 1800; easy.stats.kos = 4; easy.stats.parries = 2;
  easy.finishVictory();
  const hard = mkBattle({ diff: RZ.DIFFICULTIES[2] });
  hard.state = 'fight';
  hard.player.hp = hard.player.maxHp * 0.1;
  hard.stats.maxCombo = 3; hard.stats.time = 3600; hard.stats.kos = 2;
  hard.finishVictory();
  ok(easy.result.rank === 'S' && easy.result.score === Math.round(4680 * RZ.DIFFICULTIES[0].score),
    '轻难度高评价可拿 S（' + easy.result.rank + ' / ' + easy.result.score + '）');
  ok(hard.result.rank === 'C' && hard.result.score === Math.round(2015 * RZ.DIFFICULTIES[2].score),
    '高难度低评价不会被倍率白送 S（' + hard.result.rank + ' / ' + hard.result.score + '）');
}

// 7) 奥义横幅期间隐藏常规 HUD；t=NaN 不抛错
{
  const b = mkBattle();
  readyFight(b);
  const logs = [];
  const grad = { addColorStop() {} };
  const capCtx = new Proxy({
    canvas: { width: 1280, height: 720 },
    createLinearGradient: () => grad, createRadialGradient: () => grad, measureText: () => ({ width: 12 })
  }, {
    get(t, k) {
      if (k === 'fillText' || k === 'strokeText') return s => logs.push(String(s));
      if (k in t) return t[k];
      return function () { return undefined; };
    },
    set(t, k, v) { t[k] = v; return true; }
  });
  const name = '奥义 · 千羽葬';
  b.ultBanner = { name, sub: '测试 / TEST', color: '#5fe2ff', life: 60, max: 60 };
  b.draw(capCtx, 12);
  ok(logs.indexOf(name) >= 0 && !logs.some(t => /SCORE|STAGE |HITS/.test(t)), '奥义横幅期间隐藏常规 HUD（不叠字）');
  logs.length = 0; b.ultBanner = null; b.draw(capCtx, 12);
  ok(logs.some(t => /得分/.test(t)), '非奥义时 HUD 正常绘制');
  let nanOK = true;
  try { b.draw(makeCtx(), NaN); RZ.Art.drawFighter(makeCtx(), b.player, NaN, {}); } catch (e) { nanOK = false; }
  ok(nanOK, 't=NaN 时渲染不抛错（不冻结主循环）');
}

// 8) Web 端：输入（键盘 + 虚拟按键并存）、触屏控件模块、脚本语法与缓存版本
{
  const inputSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'input.js'), 'utf8');
  const win = { addEventListener(ev, fn) { (win._h = win._h || {})[ev] = fn; } };
  new Function('window', inputSrc)(win);
  const WI = win.RZ.Input;
  WI.clear();
  WI.virtual('light', true);
  ok(WI.down('light') && WI.pressed('light'), 'Web 虚拟按键按下 → down/pressed');
  WI.endFrame();
  ok(!WI.pressed('light') && WI.down('light'), 'Web 虚拟按键按住跨帧保持 down');
  win._h.keydown({ code: 'KeyJ', repeat: false, preventDefault() {} });
  ok(WI.down('light') === true, '键盘与虚拟按键并存：键盘按下仍为 down');
  win._h.keyup({ code: 'KeyJ' });
  ok(WI.down('light') === true, '键盘抬起不覆盖仍被虚拟按键按住的 light');
  WI.virtual('light', false);
  ok(WI.down('light') === false, '虚拟按键抬起 → down=false');
  WI.clear();

  const held = {};
  const win2 = { RZ: { Input: { virtual(a, on) { held[a] = on; } } } };
  const ctlSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'controls.js'), 'utf8');
  new Function('window', 'module', ctlSrc)(win2, undefined);
  const ctl = win2.RZ.Controls && win2.RZ.Controls.create(win2.RZ, {});
  ok(!!ctl && typeof ctl.draw === 'function', 'Web Controls 模块导出 create/draw');
  const hit = ctl.down(1, 150, 600, 0);
  ctl.move(1, 210, 600, 0);
  ok(hit && held.right === true, 'Web 摇杆：左半屏按下右滑 → Input.virtual(right,true)');
  ctl.up(1);
  ok(held.right === false, 'Web 摇杆松手释放方向');
  const lb = ctl.BTN.find(b => b.act === 'light');
  ctl.down(2, lb.x, lb.y, 0);
  const pressedLight = held.light === true;
  ctl.up(2);
  ok(pressedLight && held.light === false, 'Web 触屏命中轻击按钮并可松手释放');

  let syntaxBad = null;
  ['config', 'assets', 'audio', 'input', 'fx', 'art', 'chibi_render', 'anim_render', 'fighter', 'battle', 'controls', 'game'].forEach(f => {
    try { new Function(fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8')); }
    catch (e) { syntaxBad = f + ': ' + e.message; }
  });
  ok(!syntaxBad, 'Web 端 js/*.js 全部语法正确' + (syntaxBad ? '（' + syntaxBad + '）' : ''));
  const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  ok(/js\/controls\.js\?v=67/.test(indexHtml) && !/\?v=36/.test(indexHtml), 'index.html 引入 controls.js 且缓存版本升级到 v=67');
  const webBattleSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'battle.js'), 'utf8');
  ok(!webBattleSrc.includes('A/D 移动  W 跳/受身') && webBattleSrc.includes(' 受身') && webBattleSrc.includes(' 推防'),
    '对战只给出受身和推防时机，不常驻整张按键表');
}

// ================= 设计与实机一致性回归（描述 ⇄ 真实行为 / 面板数值 ⇄ 配置） =================
const MPUI = require(path.join(ROOT, 'utils', 'mp-ui.js'));

// 9.1 霸体只在招式期间：炎牙升结束后清零，期间受击进霸体分支
{
  const b = mkBattle({ char: 'rengai' });
  readyFight(b);
  b.enemies.forEach((e, i) => { e.controlAI = function () { this.vx = 0; }; e.x = 640 + i * 160; });
  b.player.x = 500; b.player.qi = 100;
  const sk = b.player.char.skills.find(s => s.kind === 'uppercut');
  b.player.startAction(sk, 'skill', sk.name);
  ok(b.player.armor === sk.armor + (b.player.char.passive.armor || 0) && b.player.armor > 0, '霸体技能起手获得霸体（技能 ' + sk.armor + ' + 被动 ' + (b.player.char.passive.armor || 0) + ' = ' + b.player.armor + '）');
  b.enemies[0].facing = 1;
  b.applyHit(b.enemies[0], b.player, { dmg: 10, hitstun: 20, kbX: 0, kbY: 0, type: 'attack' });
  ok(b.player.state !== 'hit' && b.player.state !== 'stun', '霸体期间受击不进入硬直（走 armor 分支）');
  for (let i = 0; i < 170; i++) b.update();
  ok(b.player.armor === 0 && b.player.state === 'idle', '招式结束后霸体清零（旧版残留整局 = 永久霸体）');
}

// 9.2 蚀月弹按 gap 连发（旧版三枚同帧重叠齐射）
{
  const b = mkBattle({ char: 'yalan' });
  readyFight(b);
  b.enemies[0].controlAI = function () { this.vx = 0; };
  b.player.x = 500; b.enemies[0].x = 800; b.player.qi = 100;
  const spawnAt = [];
  const origPush = b.projectiles.push.bind(b.projectiles);
  b.projectiles.push = function (p) { spawnAt.push(b.time); return origPush(p); };
  b.player.startSkill(0);
  for (let i = 0; i < 90; i++) b.update();
  ok(spawnAt.length === 3 && spawnAt[1] - spawnAt[0] >= 7 && spawnAt[2] - spawnAt[1] >= 7,
    '蚀月弹三枚逐帧连发（生成帧 ' + spawnAt.join(',') + '）');
}

// 9.3 影缚锁只命中前方 + 定身期间 AI 不能行动
{
  const b = mkBattle({ char: 'yalan' });
  readyFight(b);
  const front = new RZ.Fighter(RZ.makeEnemy('puppet'), false, 900, -1, b, { hpMul: 5 });
  const back = new RZ.Fighter(RZ.makeEnemy('puppet'), false, 500, -1, b, { hpMul: 5 });
  [front, back].forEach(e => { e.y = RZ.GROUND_Y; e.onGround = true; e.state = 'idle'; e.controlAI = function () { this.vx = 0; }; });
  b.enemies = [front, back];
  b.player.x = 700; b.player.facing = 1; b.player.qi = 100;
  const sk = b.player.char.skills.find(s => s.kind === 'chain');
  b.player.startAction(sk, 'skill', sk.name);
  let frontBind = 0, frontHeld = 0;
  for (let i = 0; i < 130; i++) {
    b.update();
    if (front.bindTimer > 0) { frontBind++; if (front.state === 'idle' && front.bindTimer > 0) frontHeld++; }
  }
  ok(frontBind >= 80, '影缚锁定身持续 ' + frontBind + ' 帧（旧版仅 54 帧且能走动）');
  ok(frontHeld >= 20 && back.bindTimer === 0 && back.hp === back.maxHp,
    '定身期间无法行动，且身后的敌人不被锁链命中');
}

// 9.4 雷狱阵 / 奥义落雷稳定命中目标区域
{
  let minZ = 99, minUlt = 99;
  for (let trial = 0; trial < 4; trial++) {
    const b = mkBattle({ char: 'zero' });
    readyFight(b);
    b.enemies[0].controlAI = function () { this.vx = 0; };
    b.player.x = 500; b.player.facing = 1; b.enemies[0].x = 700; b.player.qi = 100;
    let n = 0;
    const orig = b.applyHit.bind(b);
    b.applyHit = function (a, t, A, fr) {
      const r = orig(a, t, A, fr);
      if (a === b.player && t === b.enemies[0] && r !== 'miss') n++;
      return r;
    };
    b.player.startSkill(2);
    for (let i = 0; i < 80; i++) b.update();
    minZ = Math.min(minZ, n);
  }
  ok(minZ === 3, '雷狱阵 4 次试放均 3/3 命中（旧版随机偏移平均 2.4/3）');
  for (let trial = 0; trial < 3; trial++) {
    const b = mkBattle({ char: 'zero' });
    readyFight(b);
    b.enemies[0].controlAI = function () { this.vx = 0; };
    b.player.x = 500; b.player.facing = 1; b.enemies[0].x = 640; b.player.qi = 100;
    let n = 0;
    const orig = b.applyHit.bind(b);
    b.applyHit = function (a, t, A, fr) {
      const r = orig(a, t, A, fr);
      if (a === b.player && t === b.enemies[0] && r !== 'miss') n++;
      return r;
    };
    b.player.startUlt();
    for (let i = 0; i < 300; i++) { b.update(); if (b.player.state !== 'ult' && i > 10) break; }
    minUlt = Math.min(minUlt, n);
  }
  ok(minUlt === 4, '天罚断界四道天雷全部命中目标区域（min=' + minUlt + '/4）');
  const yUlt = mkBattle({ char: 'yalan' }); readyFight(yUlt);
  yUlt.enemies[0].controlAI = function () { this.vx = 0; };
  yUlt.player.x = 500; yUlt.player.facing = 1; yUlt.enemies[0].x = 640; yUlt.player.qi = 100;
  let yn = 0; const yo = yUlt.applyHit.bind(yUlt);
  yUlt.applyHit = function (a, t, A, fr) { const r = yo(a, t, A, fr); if (a === yUlt.player && t === yUlt.enemies[0] && r !== 'miss') yn++; return r; };
  yUlt.player.startUlt();
  for (let i = 0; i < 340; i++) { yUlt.update(); if (yUlt.player.state !== 'ult' && i > 10) break; }
  ok(yn >= 8, '月蚀万象九道咒印命中 ' + yn + '/9（旧版 7~8 靠运气）');
}

// 9.5 镇界击眩晕时长
{
  const b = mkBattle({ char: 'zero' });
  readyFight(b);
  b.enemies[0].controlAI = function () { this.vx = 0; };
  b.player.x = 500; b.player.facing = 1; b.enemies[0].x = 580; b.player.qi = 100;
  const sk = b.player.char.skills.find(s => s.kind === 'shield_bash');
  b.player.startAction(sk, 'skill', sk.name);
  let peak = 0;
  for (let i = 0; i < 110; i++) { b.update(); if (b.enemies[0].state === 'stun') peak = Math.max(peak, b.enemies[0].stunTimer); }
  ok(peak >= 64, '镇界击造成长时间眩晕（' + peak + ' 帧，旧版 46 帧）');
}

// 9.6 面板数据与配置一致
{
  const speedPcts = RZ.ROSTER.map((c, i) => MPUI.buildSel(RZ, i, 1).stats[1].pct);
  const weightPcts = RZ.ROSTER.map((c, i) => MPUI.buildSel(RZ, i, 1).stats[5].pct);
  const zIdx = RZ.ROSTER.findIndex(c => c.id === 'zero');
  const sel0 = MPUI.buildSel(RZ, 0, 0);
  const fIdx = RZ.ROSTER.findIndex(c => c.id === 'forge');
  const sIdx = RZ.ROSTER.findIndex(c => c.id === 'shade');
  ok(new Set(speedPcts).size === RZ.ROSTER.length && weightPcts[fIdx] === Math.max.apply(null, weightPcts) && weightPcts[sIdx] === Math.min.apply(null, weightPcts),
    '六维条按角色标定、体重方向正确（速度 ' + speedPcts.join('/') + ' · 体重 ' + weightPcts.join('/') + '）');
  ok(/空中瞬步 ×/.test(sel0.tag), '选人标签标注空中瞬步次数：' + sel0.tag.slice(-9));
  ok(sel0.diffDesc === RZ.DIFFICULTIES[0].desc && /敌血/.test(sel0.diffDesc) && /敌攻/.test(RZ.DIFFICULTIES[2].desc),
    '难度说明列出真实倍率（' + sel0.diffDesc + '）');
  const wxml = fs.readFileSync(path.join(ROOT, 'pages', 'game', 'game.wxml'), 'utf8');
  ok(wxml.indexOf('{{sel.diffDesc}}') >= 0, '小程序选人页展示当前难度说明');
  const yalan = RZ.ROSTER.find(c => c.id === 'yalan');
  ok(!!yalan.normals.heavy.guardBreak, '夜澜重击带破防（与操作说明「重击破防」一致）');
  const descBad = RZ.ROSTER.filter(c => c.skills.some(s => /连发/.test(s.desc) && !(s.proj && s.proj.gap)));
  ok(descBad.length === 0, '所有写「连发」的技能都配置了 proj.gap');
  const zeroChar = RZ.ROSTER.find(c => c.id === 'zero');
  ok(zeroChar.skills[2].desc.indexOf('前方') < 0 && /落雷柱/.test(zeroChar.skills[2].desc), '雷狱阵描述与实际选敌方式一致（' + zeroChar.skills[2].desc + '）');
}

// ================= 10) 《死神vs火影》对标补完：方向技 / 撞墙反弹 / 援护 / 选人 / 输入 =================
function freezeMobs(b, x0, gap) {
  b.enemies.forEach((e, i) => {
    e.controlAI = function () { this.vx = 0; };
    e.x = x0 + i * (gap || 90); e.y = RZ.GROUND_Y; e.vy = 0; e.onGround = true;
    e.state = 'idle'; e.stateFrame = 0; e.currentAction = null; e.vx = 0;
  });
}

// 双端共用触控逻辑，校验宽屏留白与两指方向组合
{
  const control = require(path.join(ROOT,'utils','mp-controls.js')).create(RZ,{});
  function tap(id,act) {
    const b = control.BTN.find(btn => btn.act===act);
    control.down(id,b.x+100,b.y,100);
  }
  const match=mkBattle({char:'rin'});
  readyFight(match); freezeMobs(match,620,150);
  RZ.Input.clear();
  control.down(1,140,510,100);
  control.move(1,140,445);
  for(let i=0;i<24;i++){match.update();RZ.Input.endFrame();}
  tap(2,'light');
  match.update();RZ.Input.endFrame();
  ok(match.player.onGround && match.player.currentAction?.name==='launcher','上推保持24帧后再按攻击仍可地面上挑');
  control.up(2);control.up(1);
  for(const [dy,btn,action] of [[0,'skill1','ranged'],[-60,'skill1','skill2'],[60,'skill1','skill3'],[60,'assist','tag'],[60,'ult','awaken'],[0,'assist','assist'],[0,'ult','ult']]){
    RZ.Input.clear();
    control.down(1,140,510,100);control.move(1,140,510+dy);
    tap(2,btn);
    const hit=RZ.Input.pressed(action);
    control.move(1,140,510-dy);control.up(2);control.up(1);
    ok(hit && !Object.keys(RZ.Input.MAP).some(a=>RZ.Input.down(a)), '双指组合 '+action+' 反向后松开无残留');
  }
  control.reset();RZ.Input.clear();
}
// 10.1 方向派生命中：↑ 上挑 / ↓ 下段扫 / 空中 ↓ 下劈，以及「朝向 + 攻击」前冲突进修复
{
  const b = mkBattle({ char: 'rin' });
  readyFight(b); freezeMobs(b, 620, 150);
  b.player.x = 500; b.player.facing = 1; b.player.qi = 0;
  RZ.Input.clear();
  RZ.Input.virtual('up', true);
  b.player.buf.light = b.time;
  b.update();
  const isLaunch = !!b.player.currentAction && b.player.currentAction.name === 'launcher';
  RZ.Input.virtual('up', false);
  let maxRise = 0, sawHit = false;
  for (let i = 0; i < 60; i++) {
    b.update();
    const e = b.enemies[0];
    if (e.state === 'hit' || e.state === 'stun') sawHit = true;
    maxRise = Math.max(maxRise, RZ.GROUND_Y - e.y);
  }
  RZ.Input.clear();
  ok(isLaunch && sawHit && maxRise > 110, '↑+攻击 → 上挑把敌人挑飞（最高 ' + Math.round(maxRise) + 'px）');

  // 上挑命中后按住 ↑ 跳跃取消
  const bj = mkBattle({ char: 'rengai' });
  readyFight(bj); freezeMobs(bj, 620, 200);
  bj.player.x = 500; bj.player.facing = 1; bj.player.qi = 0;
  RZ.Input.clear();
  RZ.Input.virtual('up', true);
  bj.player.buf.light = bj.time;
  bj.update();
  const isLaunch2 = !!bj.player.currentAction && bj.player.currentAction.name === 'launcher';
  let jumpAt = -1, actAtJump = 'x';
  // 命中后有约 8 帧 hitstop（全局顿帧），取消窗口在顿帧结束后打开，需多跑几帧
  for (let i = 0; i < 40; i++) {
    bj.update();
    if (bj.player.state === 'jump' && jumpAt < 0) {
      jumpAt = i + 1;
      actAtJump = bj.player.currentAction ? bj.player.currentAction.name : '';
    }
  }
  RZ.Input.clear();
  ok(isLaunch2 && jumpAt > 0 && actAtJump === '', '上挑命中后按住 ↑ 触发跳跃取消（第 ' + jumpAt + ' 帧进入 jump，清空收招）');
}
{
  // 下段扫
  const b = mkBattle({ char: 'zero' });
  readyFight(b); freezeMobs(b, 600, 200);
  b.player.x = 500; b.player.facing = 1; b.player.qi = 0;
  RZ.Input.clear();
  RZ.Input.virtual('down', true);
  b.player.buf.light = b.time;
  b.update();
  const isSweep = !!b.player.currentAction && b.player.currentAction.name === 'sweep';
  let sawDown = false, hp0 = b.enemies[0].hp;
  for (let i = 0; i < 50; i++) { b.update(); if (b.enemies[0].state === 'down') sawDown = true; }
  RZ.Input.virtual('down', false); RZ.Input.clear();
  ok(isSweep && sawDown && b.enemies[0].hp < hp0, '↓+攻击（地面）→ 下段扫倒（敌人进入 down，伤害 ' + Math.round(hp0 - b.enemies[0].hp) + '）');

  // 空中下劈
  const bd = mkBattle({ char: 'rin' });
  readyFight(bd); freezeMobs(bd, 560, 300);
  bd.player.x = 500; bd.player.facing = 1; bd.player.y = 360; bd.player.vy = 0; bd.player.onGround = false;
  bd.player.state = 'jump'; bd.player.airChain = 0;
  RZ.Input.clear();
  RZ.Input.virtual('down', true);
  bd.player.buf.light = bd.time;
  bd.update();
  const isDive = !!bd.player.currentAction && bd.player.currentAction.name === 'dive';
  let landed = false, dh0 = bd.enemies[0].hp;
  for (let i = 0; i < 70; i++) { bd.update(); if (bd.player.onGround && bd.player.state === 'idle') landed = true; }
  RZ.Input.virtual('down', false); RZ.Input.clear();
  ok(isDive && landed && bd.enemies[0].hp < dh0, '空中 ↓+攻击 → 下劈落地冲击并收招（伤害 ' + Math.round(dh0 - bd.enemies[0].hp) + '）');

  // 朝向 + 攻击 前冲突进（旧版 consume 后才读 buf → fresh 恒为假，永远不触发）
  const bf = mkBattle({ char: 'rin' });
  readyFight(bf); freezeMobs(bf, 920, 150);
  bf.player.x = 500; bf.player.facing = 1; bf.player.qi = 0; bf.player.chainStep = 0; bf.player.forwardAtkCd = 0;
  RZ.Input.clear();
  RZ.Input.virtual('right', true);
  bf.player.buf.light = bf.time;
  bf.update();
  const isDashAtk = !!bf.player.currentAction && bf.player.currentAction.name === 'dashAttack';
  RZ.Input.virtual('right', false); RZ.Input.clear();
  ok(isDashAtk, '远距离按住朝向 + 轻击 → 前冲突进（dashAttack，修复旧版 fresh 恒假）');
}

// 10.2 撞墙反弹
{
  const b = mkBattle({ char: 'rengai' });
  readyFight(b); freezeMobs(b, 700, 300);
  const e = b.enemies[0];
  e.x = b.stageW - RZ.WALL_PAD - 80; e.y = RZ.GROUND_Y; e.onGround = true; e.state = 'idle'; e.invuln = 0;
  b.player.x = 900; b.player.facing = 1;
  b.applyHit(b.player, e, { dmg: 30, hitstun: 26, blockstun: 8, kbX: 20, kbY: -8, type: 'skill', color: '#ffffff' });
  let bounced = false, bounceVx = 0, highAfter = 0;
  for (let i = 0; i < 60; i++) {
    b.update();
    if (!bounced && e.hitWallCd > 0 && e.vx < 0) { bounced = true; bounceVx = e.vx; }
    if (bounced) highAfter = Math.max(highAfter, RZ.GROUND_Y - e.y);
  }
  ok(bounced && bounceVx < -4 && highAfter > 15, '强击飞撞到场地边缘 → 撞墙反弹回场（vx=' + bounceVx.toFixed(1) + '，再弹起 ' + Math.round(highAfter) + 'px）');

  const b2 = mkBattle({ char: 'rengai' });
  readyFight(b2); freezeMobs(b2, 700, 300);
  const e2 = b2.enemies[0];
  e2.x = b2.stageW - RZ.WALL_PAD - 40; e2.y = RZ.GROUND_Y; e2.onGround = true; e2.state = 'idle'; e2.invuln = 0;
  b2.applyHit(b2.player, e2, { dmg: 10, hitstun: 20, kbX: 5, kbY: -8, type: 'attack' });
  let lowBounce = false;
  for (let i = 0; i < 50; i++) { b2.update(); if (e2.vx < 0) lowBounce = true; }
  ok(!lowBounce, '低速轻击贴墙不会误触发反弹');
}

// 10.3 援护（四人各自的援护技 + 冷却 + 命中归属 + 输入）
{
  const nextOf = id => RZ.ROSTER[(RZ.ROSTER.findIndex(c => c.id === id) + 1) % RZ.ROSTER.length].id;
  for (const ch of RZ.ROSTER) {
    const aId = nextOf(ch.id);
    const b = new RZ.Battle({ onBattleEnd() {} }, ch.id, 0, RZ.DIFFICULTIES[1], 1, 0, aId);
    if (b.dialogue) b.skipDialogue();
    readyFight(b);
    freezeMobs(b, b.player.x + 150, 220);
    b.enemies.forEach(e => { e.hp = e.maxHp = 99999; });
    const hp0 = b.enemies[0].hp;
    let maxCombo = 0, hits = 0, sawBind = false, sawLaunch = false, sawPillar = false;
    const origApply = b.applyHit.bind(b);
    b.applyHit = function (a, t, A, fr) {
      const r = origApply(a, t, A, fr);
      if (a && a.isAssist && r !== 'miss') hits++;
      return r;
    };
    const called = b.callAssist();
    const cd0 = b.assistCd;
    const again = b.callAssist();
    for (let i = 0; i < 260; i++) {
      b.update();
      maxCombo = Math.max(maxCombo, b.player.comboCount);
      const e = b.enemies[0];
      if (e.bindTimer > 0) sawBind = true;
      if (e.vy < -9) sawLaunch = true;
      if (b.pillars.length > 0) sawPillar = true;
    }
    const hurt = hp0 - b.enemies[0].hp;
    ok(called && cd0 === RZ.ASSIST_CD && !again && b.assistChar.id === aId,
      ch.id + ' 呼叫援护「' + b.assistChar.assist.name + '」→ ' + (cd0 / 60) + 's 冷却，入场期间不可重复呼叫');
    ok(hits >= 1 && hurt > 0 && b.player.qi >= 7,
      ch.id + ' 的援护命中 ' + hits + ' 次 / ' + Math.round(hurt) + ' 伤害，回气与连击记在玩家名下');
    ok(maxCombo >= 1 && b.assist === null, ch.id + ' 援护命中计入玩家连击（' + maxCombo + '）且退场后清除');
    // 援护是「下一名角色」：凛→炎牙(升) / 炎牙→夜澜(缚) / 夜澜→零(雷柱)
    if (ch.id === 'rin') ok(sawLaunch, '炎牙援护「炎牙升」挑飞敌人');
    if (ch.id === 'rengai') ok(sawBind, '夜澜援护「影缚锁」定身敌人');
    if (ch.id === 'yalan') ok(sawPillar, '零援护「雷狱阵」在目标处召来落雷柱');
  }
  // 输入层：按下援护键（H）呼叫默认援护
  const b2 = mkBattle({ char: 'rin' });
  readyFight(b2); freezeMobs(b2, 700, 200);
  RZ.Input.clear();
  RZ.Input.virtual('assist', true);
  b2.update();
  RZ.Input.virtual('assist', false); RZ.Input.clear();
  ok(!!b2.assist && b2.assist.isAssist && b2.assistChar.id === RZ.ROSTER[1].id, '输入层：按下援护键 → 呼叫默认援护「' + b2.assistChar.name + '」');
  const b3 = mkBattle({ char: 'rin' });
  ok(b3.callAssist() === false && b3.assist === null, '开场横幅（intro）期间不可呼叫援护');
}

// 10.4 选人页援护选择 / 输入与帮助文案
{
  const selA = MPUI.buildSel(RZ, 0, 1, 3);
  ok(selA.assists.length === RZ.ROSTER.length && selA.assists.filter(a => a.disabled).length === 1 &&
     selA.assists.find(a => a.active).idx === 3 && selA.assistId === 'zero',
    '选人数据含 ' + RZ.ROSTER.length + ' 名援护候选（主战不可选、当前援护高亮为 ' + selA.assistName + '）');
  ok(selA.charIdx === 0 && selA.diffIdx === 1 && selA.stats.length === 6 && selA.skills.length === 4, 'buildSel 旧字段保持不变');
  const selBad = MPUI.buildSel(RZ, 2, 0, 2);
  ok(selBad.assistIdx === 3 && selBad.assistId === 'zero', '援护与主战相同时自动改派下一名角色');
  const wxml = fs.readFileSync(path.join(ROOT, 'pages', 'game', 'game.wxml'), 'utf8');
  ok(wxml.indexOf('{{sel.assists}}') >= 0 && wxml.indexOf('onPickAssist') >= 0, '小程序选人页顶部渲染援护候选芯片');
  ok(wxml.indexOf('上挑') >= 0 && wxml.indexOf('撞墙反弹') >= 0 && wxml.indexOf('援护') >= 0, '小程序帮助文案包含方向技 / 撞墙反弹 / 援护');

  const g = game;
  g.pickAssist(3);
  ok(g.assistIdx === 3 && page.data.sel.assistId === 'zero' && page.data.sel.assists.find(a => a.active).idx === 3, 'pickAssist → 选人数据同步援护角色');
  g.pickChar(3);
  ok(g.assistIdx !== 3 && g.assistIdx === (3 + 1) % RZ.ROSTER.length, '主战切到援护角色时自动改派下一名援护（→ ' + RZ.ROSTER[g.assistIdx].name + '）');
  g.pickAssist(1);
  ok(g.assistIdx === 1 && page.data.sel.assistId === 'rengai', 'pickAssist 切换到炎牙');
  g.pickChar(2);
  ok(g.charIdx === 2 && g.assistIdx === 1, '主战切回夜澜后保留已选援护炎牙');

  const wjs = fs.readFileSync(path.join(__dirname, '..', 'js', 'game.js'), 'utf8');
  ok(/assist-chip/.test(wjs) && /RZ\.ROSTER\[this\.assistIdx\]\.id/.test(wjs), 'Web 选人页构建援护芯片并把援护传给 Battle');
  const idxHtml2 = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  ok(idxHtml2.indexOf('id="assist-row"') >= 0 && idxHtml2.indexOf('撞墙反弹') >= 0 && idxHtml2.indexOf('H</kbd> <b>援护</b>') >= 0,
    'Web 选人页含援护选择，帮助含方向技 / 撞墙 / 援护');
  ok(/\?v=67/.test(idxHtml2) && !/\?v=36/.test(idxHtml2), 'index.html 资源缓存版本升到 v=67');
  const mpCtl = require(path.join(ROOT, 'utils', 'mp-controls.js')).create(RZ, {});
  ok(!!mpCtl.BTN.find(b => b.act === 'assist') && !!RZ.Input.MAP.assist && RZ.Input.MAP.assist.indexOf('KeyH') >= 0,
    '小程序：虚拟按键含「援护」键，输入映射含 H 键');
  const webCtlSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'controls.js'), 'utf8');
  const webInputSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'input.js'), 'utf8');
  ok(/act: 'assist'/.test(webCtlSrc) && /assist: \['KeyH'/.test(webInputSrc), 'Web：虚拟按键与键盘映射均含援护（H）');
  const cfg = RZ.ROSTER.map(c => c.id + ':' + (c.assist ? c.assist.kind : 'NONE') + '/' + (c.normals.launcher ? 'L' : '-') + (c.normals.sweep ? 'S' : '-') + (c.normals.dive ? 'D' : '-'));
  ok(RZ.ROSTER.every(c => c.assist && c.normals.launcher && c.normals.sweep && c.normals.dive), '四名角色配置齐备（援护 + 上挑/扫/下劈）：' + cfg.join(' '));
}

// ================= 11) 浮空追击 / 落地弹地 / 空中受身 / 新手提示 =================
{
  // 11.1 浮空追击递减：空中连续命中 → 硬直递减、重力递增、连段带浮空标记
  const b = mkBattle({ char: 'rin' });
  readyFight(b); freezeMobs(b, 700, 300);
  const e = b.enemies[0];
  e.hp = e.maxHp = 99999; e.onGround = false; e.y = 420; e.vy = 0; e.state = 'hit'; e.stateFrame = 2; e.stunTimer = 30; e.invuln = 0;
  const A = { dmg: 20, hitstun: 40, kbX: 2, kbY: -6, type: 'skill', color: '#fff' };
  b.player.x = 620; b.player.facing = 1;
  b.applyHit(b.player, e, A);
  const s1 = e.stunTimer, g1 = e.juggleGrav, n1 = e.airHitCount;
  e.state = 'hit'; e.onGround = false; e.y = 420; e.vy = 0; e.stateFrame = 2; e.stunTimer = 30;
  b.applyHit(b.player, e, A);
  const s2 = e.stunTimer, g2 = e.juggleGrav, n2 = e.airHitCount;
  e.state = 'hit'; e.onGround = false; e.y = 420; e.vy = 0; e.stateFrame = 2; e.stunTimer = 30;
  b.applyHit(b.player, e, A);
  const s3 = e.stunTimer, g3 = e.juggleGrav, n3 = e.airHitCount;
  ok(n1 === 1 && n2 === 2 && n3 === 3 && s3 < s2 && s2 < s1 && g3 > g2 && g2 > g1,
    '浮空追击递减：第 1/2/3 次空中命中硬直 ' + s1 + '→' + s2 + '→' + s3 + '，重力倍率 ' + g1.toFixed(2) + '→' + g2.toFixed(2) + '→' + g3.toFixed(2));
  ok(b.combo && b.combo.air === true && b.combo.count >= 3, '空中命中使连段带「浮空追击」标记（combo.air=true）');
  // 落回地面后清零
  e.y = RZ.GROUND_Y - 1; e.vy = 2; e.onGround = false; e.state = 'hit'; e.stunTimer = 4; e.stateFrame = 2; e.bouncedOnce = true;
  let landed = false;
  for (let i = 0; i < 80 && !landed; i++) { b.update(); if (e.onGround) landed = true; }
  ok(landed && e.airHitCount === 0 && e.juggleGrav === 1 && !e.bouncedOnce, '落地后浮空追击计数 / 重力倍率清零，弹地标记复位');

  // 11.2 空中下劈命中空中敌人 → 砸落弹地（仅弹一次）
  const bp = mkBattle({ char: 'rin' });
  readyFight(bp); freezeMobs(bp, 640, 400);
  const ep = bp.enemies[0];
  ep.hp = ep.maxHp = 99999; ep.x = 700; ep.y = 420; ep.vy = 0; ep.onGround = false; ep.state = 'hit'; ep.stateFrame = 2; ep.stunTimer = 30; ep.invuln = 0;
  bp.player.x = 640; bp.player.facing = 1; bp.player.y = 330; bp.player.vy = 0; bp.player.onGround = false; bp.player.state = 'jump'; bp.player.airChain = 0;
  RZ.Input.clear(); RZ.Input.virtual('down', true); bp.player.buf.light = bp.time;
  bp.update();
  const isDive = !!bp.player.currentAction && bp.player.currentAction.name === 'dive' && !!bp.player.currentAction.spike;
  RZ.Input.virtual('down', false);
  let sawSpike = false, bounces = 0, peak = 0, inBounce = false;
  const epHp0 = ep.hp;
  for (let i = 0; i < 150; i++) {
    bp.update();
    if (ep.spikeFlag) sawSpike = true;
    // 弹地瞬间（y=地面-1、vy=-7.6）会因顿帧停留数帧，只在进入该状态的那一帧计数
    const isB = ep.vy === -7.6 && Math.abs(ep.y - (RZ.GROUND_Y - 1)) < 0.01;
    if (isB && !inBounce) { bounces++; }
    inBounce = isB;
    if (bounces) peak = Math.max(peak, RZ.GROUND_Y - ep.y);
  }
  RZ.Input.clear();
  ok(isDive && sawSpike && bounces >= 1 && peak > 20 && ep.hp < epHp0,
    '空中下劈命中空中敌人 → 砸落弹地（弹起 ' + Math.round(peak) + 'px，伤害 ' + Math.round(epHp0 - ep.hp) + '）');
  ok(bounces === 1, '同一次浮空只弹地一次（弹地 ' + bounces + ' 次）');

  // 11.3 空中受身：被击飞滞空按跳跃挣脱（短暂无敌），每次离地一次
  const bu = mkBattle({ char: 'rin' });
  readyFight(bu); freezeMobs(bu, 760, 400);
  const eu = bu.enemies[0];
  eu.controlAI = function () { this.vx = 0; this.state = 'idle'; };
  bu.player.x = 520; bu.player.facing = 1; bu.player.invuln = 0;
  bu.applyHit(eu, bu.player, { dmg: 20, hitstun: 30, kbX: 6, kbY: -14, type: 'skill' });
  const pu = bu.player;
  RZ.Input.clear();
  let techAt = -1, invAt = 0, techState = '';
  for (let i = 0; i < 60; i++) {
    if (i === 12) RZ.Input.virtual('up', true);
    if (i === 14) RZ.Input.virtual('up', false);
    bu.update();
    if (techAt < 0 && pu.airTechUsed) { techAt = i + 1; invAt = pu.invuln; techState = pu.state; }
  }
  RZ.Input.clear();
  ok(techAt > 0 && techState === 'idle' && invAt >= 15,
    '被击飞滞空时按跳跃 → 空中受身（第 ' + techAt + ' 帧挣脱，进入 ' + techState + '，无敌 ' + invAt + ' 帧）');
  // 同一次滞空只能受身一次
  pu.x = 520; pu.y = 320; pu.vx = 0; pu.vy = 0; pu.onGround = false; pu.state = 'hit'; pu.stateFrame = 4; pu.stunTimer = 60; pu.invuln = 0; pu.airTechUsed = true;
  RZ.Input.clear();
  let blocked = true;
  for (let i = 0; i < 14; i++) {
    if (i === 1) RZ.Input.virtual('up', true);
    if (i === 3) RZ.Input.virtual('up', false);
    bu.update();
    if (pu.state !== 'hit') blocked = false;
  }
  RZ.Input.clear();
  ok(blocked && !pu.onGround, '同一次滞空只能受身一次');
  // 落地后重置：再次被击飞可再受身
  pu.airTechUsed = true; pu.state = 'jump'; pu.y = RZ.GROUND_Y - 2; pu.vy = 3; pu.vx = 0; pu.onGround = false; pu.stateFrame = 0;
  let landReset = false;
  for (let i = 0; i < 20 && !landReset; i++) { bu.update(); if (pu.onGround && pu.airTechUsed === false) landReset = true; }
  ok(landReset, '落地后重置空中受身次数');

  // 11.4 空中出招吸附邻近目标
  const ba = mkBattle({ char: 'rin' });
  readyFight(ba); freezeMobs(ba, 620, 400);
  const ea = ba.enemies[0];
  ea.x = 620; ea.y = 300; ea.vy = 0; ea.onGround = false; ea.state = 'idle';
  ba.player.x = 500; ba.player.y = 300; ba.player.vx = 0; ba.player.vy = 0; ba.player.onGround = false; ba.player.state = 'jump'; ba.player.airChain = 0; ba.player.facing = 1;
  RZ.Input.clear(); ba.player.buf.light = ba.time;
  ba.update();
  RZ.Input.clear();
  ok(ba.player.currentAction && ba.player.currentAction.name === 'airLight1' && ba.player.vx > 1,
    '空中出招吸附邻近目标（airLight1，vx ' + ba.player.vx.toFixed(1) + '）');

  // 11.5 新手提示队列：第一关首波依次播报 4 条，其余关卡不弹
  const bt = mkBattle({ char: 'rin' });
  ok(bt.tips && bt.tips.length === 4, '第一关首波排队 4 条新手提示');
  readyFight(bt); freezeMobs(bt, 1000, 200);
  const seen = [];
  for (let i = 0; i < 760; i++) {
    bt.update();
    if (bt.toast && seen.indexOf(bt.toast.text) < 0) seen.push(bt.toast.text);
  }
  ok(seen.length === 4 && /上挑/.test(seen[0]) && /受身/.test(seen[1]) && /爆气/.test(seen[2]) && /投技/.test(seen[2]) && /破招/.test(seen[3]),
    '新手提示依次播报上挑跳取消 / 空中受身 / 爆气投技 / 破招预输入（共 ' + seen.length + ' 条）');
  ok(mkBattle({ char: 'rin', stage: 1 }).tips.length === 0, '非第一关不弹新手提示');

  // 11.6 两端文案与引擎产物
  const idxHtml3 = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  ok(idxHtml3.indexOf('浮空追击') >= 0 && idxHtml3.indexOf('空中受身') >= 0 && idxHtml3.indexOf('参考连段') >= 0 && idxHtml3.indexOf('破招') >= 0 && /\?v=67/.test(idxHtml3) && !/\?v=36/.test(idxHtml3),
    'Web 帮助含浮空追击 / 空中受身 / 参考连段 / 破招，资源版本升到 v=67');
  const wxml2 = fs.readFileSync(path.join(ROOT, 'pages', 'game', 'game.wxml'), 'utf8');
  ok(wxml2.indexOf('浮空追击') >= 0 && wxml2.indexOf('空中受身') >= 0 && wxml2.indexOf('弹地') >= 0, '小程序帮助含浮空追击 / 空中受身 / 弹地');
  const bundleSrc = fs.readFileSync(path.join(ROOT, 'engine', 'rz-bundle.js'), 'utf8');
  ok(bundleSrc.indexOf('空连') >= 0 && bundleSrc.indexOf('doAirTech') >= 0 && bundleSrc.indexOf('落地弹地') >= 0 && bundleSrc.indexOf('airHitCount') >= 0,
    '引擎 bundle 含浮空标识 / 空中受身 / 落地弹地 / 浮空计数');
  const metaSrc = RZ.ROSTER.map(c => c.id + ':dive.spike=' + !!c.normals.dive.spike);
  ok(RZ.ROSTER.every(c => c.normals.dive && c.normals.dive.spike), '四名角色下劈均带砸落（' + metaSrc.join(' ') + '）');
}

// ================= 12) 对标《死神vs火影》第二轮：自动面向 / 投技 / 爆气觉醒 / 防御槽 / 奥义立绘 =================
{
  // 12.1 自动面向：背离敌人走 = 后撤步（不转身），换边自动转身
  const b = mkBattle({ char: 'rin' });
  readyFight(b); freezeMobs(b, 700, 300);
  const p = b.player, e = b.enemies[0];
  p.x = 500; e.x = 700; p.facing = 1;
  RZ.Input.clear();
  RZ.Input.virtual('left', true);
  let faceBack = 9, vxBack = 0;
  for (let i = 0; i < 20; i++) { b.update(); RZ.Input.endFrame(); faceBack = p.facing; vxBack = p.vx; }
  RZ.Input.virtual('left', false); RZ.Input.endFrame();
  ok(faceBack === 1 && vxBack < -3 && Math.abs(vxBack) < RZ.ROSTER[0].stats.speed - 0.4,
    '后撤步：背离敌人移动仍面向对手（facing=' + faceBack + '，后撤速度 ' + Math.abs(vxBack).toFixed(1) + ' < 前进 ' + RZ.ROSTER[0].stats.speed + '）');
  // 把敌人挪到玩家另一侧（跳过对手）
  b.enemies.forEach((en, i) => { en.x = Math.max(RZ.WALL_PAD + 30, p.x - 220 - i * 120); });
  let turned = false;
  for (let i = 0; i < 10 && !turned; i++) { b.update(); RZ.Input.endFrame(); if (p.facing === -1) turned = true; }
  ok(turned, '对手换边后自动转身面向（facing=' + p.facing + '）');
  RZ.Input.clear();

  // 12.2 投技：贴身按住朝向 + 重击；无视防御与霸体；远距离同输入仍是前冲突进
  const bt = mkBattle({ char: 'zero' });
  readyFight(bt); freezeMobs(bt, 590, 300);
  const pt = bt.player, et = bt.enemies[0];
  pt.x = 500; et.x = 590; et.hp = et.maxHp = 99999; et.invuln = 0;
  et.state = 'guard'; et.guardGauge = 100; et.armor = 5; et.facing = -1;
  pt.qi = 0; pt.chainStep = 0; pt.forwardAtkCd = 0;
  RZ.Input.clear(); RZ.Input.virtual('right', true); bt.player.buf.heavy = bt.time; bt.update();
  RZ.Input.virtual('right', false);
  const thName = pt.currentAction && pt.currentAction.name;
  let thDown = false;
  for (let i = 0; i < 50; i++) { bt.update(); if (et.state === 'down') thDown = true; }
  RZ.Input.clear();
  ok(thName === 'throw' && thDown && et.hp < 99990,
    '贴身按住朝向 + 重击 → 投技：无视防御与霸体把敌人砸倒（伤害 ' + Math.round(99999 - et.hp) + '）');
  // 远距离同输入 → 前冲突进（不是投技）
  const bt2 = mkBattle({ char: 'zero' });
  readyFight(bt2); freezeMobs(bt2, 940, 300);
  bt2.player.x = 500; bt2.player.facing = 1; bt2.player.qi = 0; bt2.player.chainStep = 0; bt2.player.forwardAtkCd = 0;
  RZ.Input.clear(); RZ.Input.virtual('right', true); bt2.player.buf.heavy = bt2.time; bt2.update();
  RZ.Input.virtual('right', false);
  ok(!!bt2.player.currentAction && bt2.player.currentAction.name === 'dashAttack', '远距离按住朝向 + 重击 → 前冲突进（与贴身投技共用输入）');
  RZ.Input.clear();
  ok(RZ.ROSTER.every(c => c.normals.throw && c.normals.throw.unblockable && c.normals.throw.ignoreArmor && c.normals.throw.knockdown),
    '四名角色均有投技（unblockable / ignoreArmor / knockdown）');

  // 12.3 爆气觉醒：消耗 50 气、持续 10 秒、攻击强化、角色专属增益
  const ba = mkBattle({ char: 'rengai' });
  readyFight(ba); freezeMobs(ba, 950, 300);
  const pa = ba.player;
  pa.x = 500; pa.qi = 60;
  RZ.Input.clear(); RZ.Input.virtual('awaken', true); ba.update(); RZ.Input.virtual('awaken', false);
  RZ.Input.clear();
  ok(pa.awakenT > 580 && pa.awakenT <= 600 && Math.round(pa.qi) === 10 && pa.char.awaken && pa.char.awaken.name === '焦骨·暴',
    '气过半按爆气 → 觉醒开启（消耗 50 气，剩 ' + Math.round(pa.qi) + ' 气，持续 ' + (pa.awakenT / 60).toFixed(1) + 's）');
  // 气不足 50 不可发动
  pa.awakenT = 0; pa.qi = 40;
  RZ.Input.clear(); RZ.Input.virtual('awaken', true); pa.update(ba); RZ.Input.virtual('awaken', false);
  ok(pa.awakenT === 0, '气不足 50 时无法爆气');
  // 炎牙觉醒：出招自带 10 帧霸体
  pa.qi = 50; pa.state = 'idle'; RZ.Input.clear();
  pa.doAwaken();
  pa.buf.light = ba.time; pa.update(ba); RZ.Input.clear();
  ok(!!pa.currentAction && pa.armor >= 10, '炎牙「焦骨·暴」：觉醒期间出招自带霸体（armor=' + pa.armor + '）');
  // 攻击强化对比（同一目标、同一招式，仅觉醒差异）
  const dmgBy = (awake) => {
    const bx = mkBattle({ char: 'rengai' });
    readyFight(bx); freezeMobs(bx, 950, 300);
    const px = bx.player, ex = bx.enemies[0];
    px.x = 500; ex.hp = ex.maxHp = 99999; ex.invuln = 0; ex.state = 'idle';
    if (awake) { px.qi = 50; px.doAwaken(); }
    bx.applyHit(px, ex, { dmg: 100, hitstun: 20, kbX: 3, kbY: -2, type: 'skill', name: 'skill' });
    return 99999 - ex.hp;
  };
  const dBase = dmgBy(false), dAw = dmgBy(true);
  ok(dAw > dBase * 1.15, '爆气觉醒提升伤害（同招 ' + Math.round(dBase) + ' → ' + Math.round(dAw) + '）');
  // 零觉醒：所受伤害 -25%
  const takenBy = (awake) => {
    const bx = mkBattle({ char: 'zero' });
    readyFight(bx); freezeMobs(bx, 950, 300);
    const px = bx.player, ex = bx.enemies[0];
    px.x = 500; px.invuln = 0; px.state = 'idle'; px.hp = px.maxHp = 99999;
    if (awake) { px.qi = 50; px.doAwaken(); px.invuln = 0; }
    bx.applyHit(ex, px, { dmg: 100, hitstun: 20, kbX: 3, kbY: -2, type: 'skill', name: 'skill' });
    return 99999 - px.hp;
  };
  const tBase = takenBy(false), tAw = takenBy(true);
  ok(tAw < tBase * 0.82, '零「天罚·临」：觉醒期间所受伤害降低（' + Math.round(tBase) + ' → ' + Math.round(tAw) + '）');
  // 夜澜觉醒：技能冷却推进 ×2（实际冷却减半）
  const cdOf = (awake) => {
    const bx = mkBattle({ char: 'yalan' });
    readyFight(bx); freezeMobs(bx, 950, 300);
    const px = bx.player;
    if (awake) { px.qi = 50; px.doAwaken(); bx.slowMo = 0; bx.hitstop = 0; }
    px.cds['yalan_1'] = 100;
    for (let i = 0; i < 30; i++) px.update(bx);
    return px.cds['yalan_1'];
  };
  const cdBase = cdOf(false), cdAw = cdOf(true);
  ok(Math.abs(cdBase - 64.6) < 0.01 && Math.abs(cdAw - 29.2) < 0.01 && Math.abs((100 - cdBase) * 2 - (100 - cdAw)) < 0.01,
    '夜澜「蚀月·终」：觉醒冷却推进 ×2（30 帧后剩 ' + cdAw.toFixed(1) + ' / 未觉醒 ' + cdBase.toFixed(1) + '，含被动 ×1.18）');
  // 凛觉醒：空中冲刺 +1
  const br = mkBattle({ char: 'rin' });
  readyFight(br); freezeMobs(br, 950, 300);
  const pr = br.player; pr.x = 500; pr.qi = 50; pr.doAwaken(); pr.doJump();
  ok(pr.airDashLeft === (RZ.ROSTER[0].stats.airDash || 0) + 1, '凛「霜羽·极」：觉醒期间空中冲刺 +1（airDashLeft=' + pr.airDashLeft + '）');
  // 觉醒到时自动结束
  pr.awakenT = 2;
  for (let i = 0; i < 4; i++) pr.update(br);
  ok(pr.awakenT === 0, '觉醒持续时间耗尽后自动结束');

  // 12.4 防御槽与破防
  const bd = mkBattle({ char: 'rin' });
  readyFight(bd); freezeMobs(bd, 700, 300);
  const pd = bd.player, ed = bd.enemies[0];
  pd.x = 500; pd.facing = 1; pd.invuln = 0; pd.guardGauge = 100; pd.hp = pd.maxHp;
  let broke = false, blocks = 0, gaugeAfter1 = 0;
  for (let i = 0; i < 30 && !broke; i++) {
    pd.state = 'guard'; pd.guardTimer = 0; pd.guardHeld = 99; pd.stateFrame = 0;
    const r = bd.applyHit(ed, pd, { dmg: 150, hitstun: 20, kbX: 4, kbY: -2, type: 'attack', name: 'heavy' });
    it_break: {
      if (r === 'block') { blocks++; if (blocks === 1) gaugeAfter1 = pd.guardGauge; }
      if (r === 'break' || pd.state === 'stun') broke = true;
    }
    bd.hitstop = 0;
  }
  ok(blocks === 1 && gaugeAfter1 > 25 && gaugeAfter1 < 60 && broke && pd.state === 'stun' && pd.stunTimer >= 50,
    '连续格挡磨空防御槽 → 破防长硬直（首次格挡后剩 ' + Math.round(gaugeAfter1) + '，再挡一次即破防，眩晕 ' + pd.stunTimer + ' 帧）');
  // 脱手后防御槽回复
  pd.state = 'idle'; pd.stunTimer = 0; pd.guardGauge = 20;
  for (let i = 0; i < 30; i++) pd.update(bd);
  ok(pd.guardGauge > 30, '不格挡时防御槽缓慢回复（20 → ' + Math.round(pd.guardGauge) + '）');
  // 破防的格挡会被磨破：防御槽独立于血量
  ok(pd.stunTimer === 0 && pd.hp > 0, '破防只进硬直、不直接掉血');

  // 12.5 AI：对龟防玩家使用投技；上挑命中后跳取消追击
  const bi = mkBattle({ char: 'rin' });
  readyFight(bi);
  bi.enemies.forEach((e, i) => { e.x = 565 + i * 150; e.hp = e.maxHp = 99999; e.invuln = 0; e.aiTimer = 0; e.atkCd = 0; });
  bi.player.x = 500; bi.player.hp = bi.player.maxHp = 99999; bi.player.facing = 1;
  RZ.Input.clear(); RZ.Input.virtual('guard', true);
  let aiThrew = false;
  for (let i = 0; i < 420 && !aiThrew; i++) {
    bi.update(); RZ.Input.endFrame();
    bi.enemies.forEach(e => {
      const nm = e.currentAction && e.currentAction.name;
      if (nm === 'throw') aiThrew = true;
    });
  }
  RZ.Input.clear();
  ok(aiThrew, 'AI 面对龟防玩家会改用投技破防');

  // 不防守时：AI 会上挑 → 跳跃取消 → 空中轻击追击（随机决策，多场取一次成功）
  let aiJumped = false, aiAirHit = false, aiTries = 0;
  for (let trial = 0; trial < 6 && !aiAirHit; trial++) {
    aiTries++;
    const bj2 = mkBattle({ char: 'rin' });
    readyFight(bj2);
    const e0 = bj2.enemies[0];
    bj2.enemies.forEach((e, i) => { e.x = i === 0 ? 585 : 1700; e.hp = e.maxHp = 99999; e.invuln = 0; e.aiTimer = 0; e.atkCd = 0; if (i > 0) e.controlAI = function () { this.vx = 0; }; });
    bj2.player.x = 500; bj2.player.hp = bj2.player.maxHp = 99999; bj2.player.facing = 1;
    RZ.Input.clear();
    let armed = false;
    for (let i = 0; i < 1800 && !aiAirHit; i++) {
      bj2.update(); RZ.Input.endFrame();
      const nm = e0.currentAction && e0.currentAction.name;
      if (nm === 'launcher' && e0.state === 'attack' && e0.stateFrame === 0) armed = true;
      if (armed && e0.state === 'jump' && e0.vy < -4) { aiJumped = true; armed = false; }
      if (nm === 'launcher' && e0.state !== 'attack') armed = false;
      if (e0.state === 'attack' && e0.currentAction && /^airLight/.test(e0.currentAction.name) && e0.stateFrame === 0) aiAirHit = true;
    }
    RZ.Input.clear();
  }
  ok(aiJumped && aiAirHit, 'AI 会打上挑 → 跳跃取消 → 空中追击的挑空连段（' + aiTries + ' 场内成功）');

  // 12.6 两端文案 / 输入 / 立绘切入
  const webBattle2 = fs.readFileSync(path.join(__dirname, '..', 'js', 'battle.js'), 'utf8');
  const webFighter2 = fs.readFileSync(path.join(__dirname, '..', 'js', 'fighter.js'), 'utf8');
  ok(webBattle2.indexOf('奥义立绘切入') >= 0 && webBattle2.indexOf('RZ.Assets.portrait') >= 0 && webBattle2.indexOf('drawImage(img') >= 0,
    'Web 奥义横幅含立绘切入（斜切立绘条 + 速度线）');
  ok(webFighter2.indexOf('doAwaken') >= 0 && webFighter2.indexOf('startThrow') >= 0 && webFighter2.indexOf('GUARD BREAK') >= 0 && webFighter2.indexOf('drawAwakenAura') < 0,
    'Web 引擎含爆气 / 投技 / 破防');
  ok(fs.readFileSync(path.join(__dirname, '..', 'js', 'art.js'), 'utf8').indexOf('drawAwakenAura') >= 0, 'Web 美术层含觉醒气焰绘制');
  ok(RZ.Input.MAP.awaken && RZ.Input.MAP.awaken.indexOf('KeyO') >= 0, '输入映射含爆气键 O');
  const mpCtl2 = require(path.join(ROOT, 'utils', 'mp-controls.js')).create(RZ, {});
  const webCtl2 = fs.readFileSync(path.join(__dirname, '..', 'js', 'controls.js'), 'utf8');
  ok((() => { mpCtl2.down(1,150,550); mpCtl2.move(1,150,610); const act=mpCtl2.resolve(mpCtl2.BTN.find(b=>b.act==='ult')).act; mpCtl2.reset(); return act==='awaken'; })() && webCtl2.indexOf("act: 'awaken'") >= 0, '两端虚拟按键含「爆气」键');
  const wxml3 = fs.readFileSync(path.join(ROOT, 'pages', 'game', 'game.wxml'), 'utf8');
  ok(wxml3.indexOf('爆气') >= 0 && wxml3.indexOf('投技') >= 0 && wxml3.indexOf('防御槽') >= 0 && wxml3.indexOf('自动面向') >= 0,
    '小程序帮助含爆气 / 投技 / 防御槽 / 自动面向');
  const idxHtml4 = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  ok(idxHtml4.indexOf('爆气 · 觉醒') >= 0 && idxHtml4.indexOf('<b>投技</b>') >= 0 && idxHtml4.indexOf('<b>防御槽</b>') >= 0 && idxHtml4.indexOf('自动面向') >= 0,
    'Web 帮助含爆气觉醒 / 投技 / 防御槽 / 自动面向');
  const bundle3 = fs.readFileSync(path.join(ROOT, 'engine', 'rz-bundle.js'), 'utf8');
  ok(bundle3.indexOf('doAwaken') >= 0 && bundle3.indexOf('GUARD BREAK') >= 0 && bundle3.indexOf('奥义立绘切入') >= 0 && bundle3.indexOf('drawAwakenAura') >= 0,
    '小程序 bundle 含爆气 / 破防 / 立绘切入 / 觉醒气焰');
}

// ================= 13) 第三轮补完：换人·协战（3 人小队）/ 专属被动 / 连段试炼 / 敌人受身与防反 / Boss 新招 =================
{
  // 13.1 小队构成与换人：3 人各自持有体力，换人带无敌 + 入场冲击 + 冷却，可轮换一圈
  const b = mkBattle({ char: 'rin' });
  readyFight(b); freezeMobs(b, 900, 140);
  const p = b.player;
  ok(b.team && b.team.length === 3 && b.team.map(c => c.id).join(',') === 'rin,rengai,yalan',
    '小队 = 主战 + 援护搭档 + 候补 3 人（' + b.team.map(c => c.name.split('·').pop()).join(' / ') + '）');
  ok(b.teamHp.length === 3 && b.teamHp[0] === p.hp && b.teamHp[1] === Math.round(b.team[1].stats.hp), '小队成员各自持有体力池');
  ok(b.canTag() && b.nextTeamChar().id === 'rengai' && b.tagCd === 0, '开局可换人，下一位为援护搭档');
  p.x = 880; p.facing = 1; p.hp = 420;
  b.enemies[0].x = 980; b.enemies[0].hp = b.enemies[0].maxHp = 5000; b.enemies[0].invuln = 0; b.enemies[0].state = 'idle';
  const eHp0 = b.enemies[0].hp;
  RZ.Input.clear(); RZ.Input.virtual('tag', true); b.update(); RZ.Input.virtual('tag', false); RZ.Input.endFrame(); RZ.Input.clear();
  ok(p.char.id === 'rengai' && b.teamIdx === 1, '按换人键 → 主战切换为援护搭档（' + p.char.name + '）');
  ok(b.teamHp[0] === 420 && p.hp === Math.round(b.team[1].stats.hp), '换下队友体力被保存（420），上场队友按自身体力池登场');
  ok(p.invuln > 0 && b.tagCd >= RZ.TAG_CD - 1 && b.tagCd <= RZ.TAG_CD, '换人带无敌帧（' + p.invuln + '）与 5 秒冷却（' + b.tagCd + '）');
  ok(eHp0 - b.enemies[0].hp > 0 && (b.enemies[0].state === 'hit' || b.enemies[0].state === 'down'),
    '换人入场冲击命中贴身敌人（伤害 ' + Math.round(eHp0 - b.enemies[0].hp) + '）');
  ok(b.stats.tags === 1 && b.nextTeamChar().id === 'yalan', '换人计数 +1，下一位候补为第三名刻印者');
  RZ.Input.clear(); RZ.Input.virtual('tag', true); b.update(); RZ.Input.virtual('tag', false); RZ.Input.endFrame(); RZ.Input.clear();
  ok(p.char.id === 'rengai', '换人冷却中不可再次换人');
  b.tagCd = 0;
  ok(b.tagSwitch(false) && p.char.id === 'yalan', '冷却结束 → 轮换到第三名刻印者（' + p.char.name + '）');
  b.tagCd = 0;
  ok(b.tagSwitch(false) && p.char.id === 'rin' && p.hp === 420, '三人轮换一圈回到主战并恢复其原有体力（' + p.hp + '）');
  ok(b.teamHp[1] === Math.round(b.team[1].stats.hp) && b.teamHp[2] === Math.round(b.team[2].stats.hp), '未受伤队友体力按各自上限保留');

  // 13.2 倒下自动换人：主战倒下换候补，全员倒下才失败
  const b2 = new RZ.Battle({ onBattleEnd() {} }, 'rin', 0, RZ.DIFFICULTIES[1], 1, 0, 'rengai');
  if (b2.dialogue) b2.skipDialogue();
  readyFight(b2); freezeMobs(b2, 1200, 130);
  const p2 = b2.player;
  p2.invuln = 0; p2.hp = 10;
  b2.applyHit(b2.enemies[0], p2, { dmg: 999, hitstun: 20, kbX: 4, kbY: -4, type: 'attack' }, false);
  ok(b2.state !== 'defeat' && p2.alive && p2.char.id === 'rengai' && b2.teamHp[0] === 0,
    '主战倒下 → 自动换人（' + p2.char.name + ' 登场，原主战体力 0，未判负）');
  ok(b2.teamHp.length === 3 && b2.canTag() && b2.nextTeamChar().id === 'yalan', '自动换人后仍有候补队友');
  p2.invuln = 0; p2.hp = 5;
  b2.applyHit(b2.enemies[0], p2, { dmg: 999, hitstun: 20, kbX: 4, kbY: -4, type: 'attack' }, false);
  ok(b2.state !== 'defeat' && p2.char.id === 'yalan', '第二名倒下 → 再换最后一名队友（' + p2.char.name + '）');
  p2.invuln = 0; p2.hp = 5;
  b2.applyHit(b2.enemies[0], p2, { dmg: 999, hitstun: 20, kbX: 4, kbY: -4, type: 'attack' }, false);
  ok(b2.state === 'defeat', '全员倒下 → 判决战败');
  ok(b2.stats.damageTaken >= 999, '自动换人后的战败统计仍按实际受击扣血累计（' + Math.round(b2.stats.damageTaken) + '）');

  // 13.3 援护与换人互斥：主战正好是援护搭档时，援护改由另一名队友出场
  const b3 = mkBattle({ char: 'rin' });
  readyFight(b3); freezeMobs(b3, 900, 150);
  b3.tagCd = 0; b3.tagSwitch(false);
  const ok3 = b3.callAssist();
  ok(ok3 && b3.assist && b3.assist.char.id !== b3.player.char.id && b3.team.some(c => c.id === b3.assist.char.id),
    '换人后主战正好是援护搭档时，援护改由另一名队友出场（' + (b3.assist && b3.assist.char.name) + '）');
  RZ.Input.clear();

  // 13.4 专属被动 ×4：面板可选 + 实际生效
  ok(RZ.ROSTER.every(c => c.passive && c.passive.name && c.passive.desc),
    '四名角色均配置专属被动：' + RZ.ROSTER.map(c => c.name.split('·').pop() + '「' + c.passive.name + '」').join(' '));
  const selP = MPUI.buildSel(RZ, 0, 1, 2);
  ok(selP.passiveName === RZ.ROSTER[0].passive.name && selP.passiveDesc === RZ.ROSTER[0].passive.desc, '选人数据含专属被动名称与说明（' + selP.passiveName + '）');
  const rawHit = (charId, air) => {
    const bx = mkBattle({ char: charId }); readyFight(bx); freezeMobs(bx, 900, 300);
    const px = bx.player, ex = bx.enemies[0];
    ex.hp = ex.maxHp = 99999; ex.invuln = 0; ex.state = 'idle';
    px.x = 100; px.onGround = !air; px.y = air ? RZ.GROUND_Y - 80 : RZ.GROUND_Y;
    const h0 = ex.hp;
    bx.applyHit(px, ex, { dmg: 100, hitstun: 20, kbX: 2, kbY: 0, type: 'attack', name: 'light1' }, true);
    return h0 - ex.hp;
  };
  const rinG = rawHit('rin', false), rinA = rawHit('rin', true);
  ok(rinA > rinG && Math.abs(rinA - Math.round(rinG * 1.10)) <= 1, '凛「霜羽轻盈」：空中伤害 +10%（地面 ' + rinG + ' → 空中 ' + rinA + '）');
  const takenWith = (charId, usePassive) => {
    const bx = mkBattle({ char: charId }); readyFight(bx); freezeMobs(bx, 900, 300);
    const px = bx.player, ex = bx.enemies[0];
    const saved = px.char.passive;
    if (!usePassive) px.char.passive = null;
    try {
      px.invuln = 0; px.hp = 5000; px.state = 'idle'; px.awakenT = 0;
      const h0 = px.hp;
      bx.applyHit(ex, px, { dmg: 200, hitstun: 20, kbX: 2, kbY: 0, type: 'attack' }, true);
      return h0 - px.hp;
    } finally { px.char.passive = saved; }
  };
  const rengaiNo = takenWith('rengai', false), rengaiYes = takenWith('rengai', true);
  ok(rengaiYes < rengaiNo && Math.abs(rengaiYes - Math.round(rengaiNo * 0.92)) <= 1, '炎牙「熔核不屈」：所受伤害 -8%（' + rengaiNo + ' → ' + rengaiYes + '）');
  const br = mkBattle({ char: 'rengai' }); readyFight(br); freezeMobs(br, 950, 300);
  const pr = br.player; pr.qi = 100;
  pr.startAction(Object.assign({}, pr.char.normals.light[0]), 'attack', 'light1');
  const aLight = pr.armor;
  pr.startAction(pr.char.normals.heavy, 'attack', 'heavy');
  const aHeavy = pr.armor;
  ok(aLight === 0 && aHeavy === (pr.char.normals.heavy.armor || 0) + pr.char.passive.armor,
    '炎牙被动：轻击无霸体，重击额外 +' + pr.char.passive.armor + ' 帧霸体（armor=' + aHeavy + '）');
  const by = mkBattle({ char: 'yalan' }); readyFight(by); freezeMobs(by, 950, 300);
  const py = by.player; py.qi = 100; py.x = 100;
  const skY = py.char.skills[0];
  const costY = py.skillCost(skY);
  ok(costY === Math.round(skY.cost * 0.9) && costY < skY.cost, '夜澜「蚀月回响」：技能耗气 -10%（' + skY.cost + ' → ' + costY + '）');
  py.startSkill(0);
  ok(Math.abs(py.qi - (100 - costY)) < 0.01, '技能实际按折后耗气扣除（剩 ' + py.qi + ' 气）');
  py.cds[skY.id] = 100;
  for (let i = 0; i < 30; i++) py.update(by);
  ok(Math.abs(py.cds[skY.id] - (100 - 30 * 1.18)) < 0.01, '夜澜被动：技能冷却推进 ×1.18（30 帧后剩 ' + py.cds[skY.id].toFixed(1) + '）');
  const bz = mkBattle({ char: 'zero' }); readyFight(bz); freezeMobs(bz, 950, 300);
  const pz = bz.player;
  ok(pz.maxGuard() === 125 && pz.guardGauge === 125, '零「镇界之盾」：防御槽上限 100 → ' + pz.maxGuard());
  const guardCostOf = (charId) => {
    const bg = mkBattle({ char: charId }); readyFight(bg); freezeMobs(bg, 950, 300);
    const pg = bg.player, eg = bg.enemies[0];
    pg.state = 'guard'; pg.invuln = 0; pg.guardHeld = 50; pg.facing = -1; pg.guardGauge = pg.maxGuard();
    eg.x = pg.x - 80; eg.facing = 1; eg.invuln = 0;
    const g0 = pg.guardGauge;
    bg.applyHit(eg, pg, { dmg: 100, hitstun: 20, kbX: 2, kbY: 0, type: 'attack' }, false);
    return g0 - pg.guardGauge;
  };
  const gz = guardCostOf('zero'), gr = guardCostOf('rin');
  ok(gz > 0 && gz < gr, '零被动：格挡对防御槽的消耗 -35%（' + gz.toFixed(1) + ' vs 凛 ' + gr.toFixed(1) + '）');

  // 13.5 连段试炼：木桩不还手 / 不倒下 / 气槽自动回复 / 目标判定 / 全部达成
  const bt = new RZ.Battle({ onBattleEnd() {} }, 'rin', 0, RZ.DIFFICULTIES[1], 1, 0, 'rengai', true);
  ok(bt.trial === true && bt.trialState && bt.trialState.total === RZ.TRIAL_ITEMS.length && RZ.TRIAL_ITEMS.length === 7,
    '试炼模式初始化：' + bt.trialState.total + ' 项试炼目标');
  ok(bt.enemies.length === 1 && bt.enemies[0].trialDummy && bt.enemies[0].maxHp >= 99999, '试炼场只有一个不还手的木桩');
  const pt2 = bt.player, d0 = bt.enemies[0];
  RZ.Input.clear();
  for (let i = 0; i < 70; i++) { bt.update(); RZ.Input.endFrame(); }
  ok(bt.state === 'fight', '试炼开场横幅结束后进入战斗状态（state=' + bt.state + '）');
  ok(d0.invuln === 0, '试炼开战时木桩无开场无敌，立即可命中');
  const results=[];
  for (const ch of RZ.ROSTER) {
    RZ.Input.clear();
    const probe = new RZ.Battle({onBattleEnd(){}},ch.id,0,RZ.DIFFICULTIES[1],1,0,null,true);
    const step=()=>{probe.update();RZ.Input.endFrame();};
    while(probe.state==='intro')step();
    const p=probe.player,d=probe.enemies[0];
    RZ.Input.virtual('light',true);step();RZ.Input.virtual('light',false);
    for(let i=0;i<24;i++)step();
    results.push(ch.id+':'+probe.trialState.feedback?.result);
    if(probe.trialState.feedback?.result!=='hit') continue;
    while(p.currentAction || d.state!=='idle' || p.atkCd)step();
    probe.toggleTrialGuard();
    p.x=d.x-21*(p.scale+d.scale);p.vx=0;d.vx=0;p.facing=1;
    RZ.Input.virtual('light',true);step();RZ.Input.virtual('light',false);
    for(let i=0;i<24;i++)step();
    results.push(ch.id+':'+probe.trialState.feedback?.result);
    for(let i=0;i<60 && (p.currentAction || p.atkCd);i++)step();
    p.x=d.x-330;p.vx=0;
    RZ.Input.virtual('light',true);step();RZ.Input.virtual('light',false);
    for(let i=0;i<24;i++)step();
    results.push(ch.id+':'+probe.trialState.feedback?.result);
  }
  ok(results.length===24 && results.every((r,i)=>r.endsWith(':'+['hit','block','whiff'][i%3])), '8角色真实模拟检测命中/格挡/挥空：'+results.join(','));
  RZ.Input.clear();
  const hpT0 = pt2.hp, dxT0 = d0.x, pqi0 = pt2.qi;
  for (let i = 0; i < 40; i++) { bt.update(); RZ.Input.endFrame(); }
  ok(pt2.hp === hpT0 && Math.abs(d0.x - dxT0) < 1, '木桩不出手也不移动（玩家体力不变）');
  ok(pt2.qi > pqi0 && pt2.qi <= 100, '试炼场气槽自动回复（' + Math.floor(pqi0) + ' → ' + Math.floor(pt2.qi) + '）');
  d0.invuln = 0; d0.hp = 10;
  bt.applyHit(pt2, d0, { dmg: 99999, hitstun: 10, kbX: 0, kbY: 0, type: 'attack', name: 'heavy' }, true);
  ok(d0.alive && d0.hp === d0.maxHp && d0.state !== 'ko', '木桩不会倒下（血量回满继续挨打）');
  ok(bt.state === 'fight' && bt.result == null, '试炼不会推进波次 / 胜负结算');
  RZ.Input.clear();

  const bt2 = new RZ.Battle({ onBattleEnd() {} }, 'rin', 0, RZ.DIFFICULTIES[1], 1, 0, 'rengai', true);
  bt2.state = 'fight'; bt2.stateTimer = 0;
  const p5 = bt2.player, d5 = bt2.enemies[0];
  d5.invuln = 0; d5.x = 700; p5.x = 650; p5.facing = 1; p5.onGround = true;
  bt2.applyHit(p5, d5, { dmg: 30, hitstun: 40, kbX: 1, kbY: -16, launch: true, type: 'attack', name: 'launcher' }, true);
  ok(bt2.trialState.done.launcher !== true && p5.trialLauncher === true, '上挑命中记录「上挑已命中」标记');
  d5.invuln = 0; d5.onGround = false; d5.y = RZ.GROUND_Y - 120; d5.vy = 0; d5.state = 'hit'; d5.stateFrame = 0;
  p5.onGround = false; p5.y = RZ.GROUND_Y - 110; p5.airChain = 0;
  bt2.applyHit(p5, d5, { dmg: 30, hitstun: 20, kbX: 2, kbY: -2, type: 'attack', name: 'airLight1' }, true);
  ok(bt2.trialState.done.launcherAir === true, '试炼目标「上挑 → 跳跃取消 → 空中追击」经真实命中判定达成');
  for (let i = 0; i < 3; i++) {
    d5.invuln = 0; d5.state = 'hit';
    bt2.applyHit(p5, d5, { dmg: 20, hitstun: 20, kbX: 1, kbY: -1, type: 'attack', name: 'light1' }, true);
  }
  ok(bt2.trialState.done.combo5 === true && p5.comboCount >= 5, '试炼目标「5 连击」达成（当前 ' + p5.comboCount + ' 连）');
  for (let i = 0; i < 3; i++) {
    d5.invuln = 0; d5.state = 'hit';
    bt2.applyHit(p5, d5, { dmg: 20, hitstun: 20, kbX: 1, kbY: -1, type: 'attack', name: 'light1' }, true);
  }
  ok(bt2.trialState.done.combo8 === true, '试炼目标「8 连击」达成（当前 ' + p5.comboCount + ' 连）');
  d5.invuln = 0;
  bt2.applyHit(p5, d5, { dmg: 30, hitstun: 20, kbX: 4, kbY: 0, type: 'attack', name: 'dive', spike: true }, true);
  ok(bt2.trialState.done.diveHit === true, '试炼目标「下劈命中」达成');
  d5.invuln = 0;
  bt2.applyHit(p5, d5, { dmg: 30, hitstun: 20, kbX: 1, kbY: 0, type: 'attack', name: 'throw', knockdown: true }, true);
  ok(bt2.trialState.done.throwHit === true, '试炼目标「投技命中」达成');
  d5.invuln = 0;
  bt2.applyHit(p5, d5, { dmg: 30, hitstun: 20, kbX: 1, kbY: -3, type: 'ult', name: 'ult' }, true);
  ok(bt2.trialState.done.ultHit === true, '试炼目标「奥义命中」达成');
  p5.qi = 60;
  const awOk2 = p5.doAwaken();
  ok(awOk2 && bt2.trialState.done.awaken === true, '试炼目标「爆气 · 觉醒」经真实爆气达成');
  ok(bt2.trialState.count === RZ.TRIAL_ITEMS.length && bt2.trialState.all === true && bt2.stats.trialCleared === 1,
    '7 项试炼目标全部达成 → 试炼完成（' + bt2.trialState.count + '/' + bt2.trialState.total + '）');
  ok(!!bt2.banner && /试炼完成/.test(bt2.banner.text), '试炼完成横幅触发（' + (bt2.banner && bt2.banner.text) + '）');
  ok(mkBattle({ char: 'rin' }).trial === false, '普通闯关不受试炼逻辑影响（trial=false）');

  // 13.6 敌人 AI 补强：困难会空中受身 / 格挡防反，简单不会；Boss 追加招式
  const RealRandom = Math.random;
  Math.random = () => 0;
  try {
    const be = mkBattle({ char: 'rin', diff: RZ.DIFFICULTIES[2] });
    readyFight(be); freezeMobs(be, 950, 300);
    const pe = be.player, ee = be.enemies[0];
    pe.x = 200;
    ee.hp = ee.maxHp = 5000; ee.invuln = 0; ee.x = 700; ee.y = RZ.GROUND_Y - 120; ee.onGround = false;
    ee.state = 'hit'; ee.stateFrame = 0; ee.stunTimer = 40; ee.airHitCount = 2; ee.vy = 0;
    for (let i = 0; i < 20 && !ee.airTechUsed; i++) { be.update(); RZ.Input.endFrame(); }
    ok(ee.airTechUsed === true, '困难难度：敌人被浮空追击 2 次后触发空中受身挣脱');
    const be0 = mkBattle({ char: 'rin', diff: RZ.DIFFICULTIES[0] });
    readyFight(be0); freezeMobs(be0, 950, 300);
    const ee0 = be0.enemies[0];
    ee0.hp = ee0.maxHp = 5000; ee0.invuln = 0; ee0.x = 700; ee0.y = RZ.GROUND_Y - 120; ee0.onGround = false;
    ee0.state = 'hit'; ee0.stateFrame = 0; ee0.stunTimer = 40; ee0.airHitCount = 2; ee0.vy = 0;
    for (let i = 0; i < 20; i++) { be0.update(); RZ.Input.endFrame(); }
    ok(ee0.airTechUsed !== true, '简单难度：敌人不会空中受身');
    // 防反：真实 AI（不冻结），格挡近战后硬直一结束立刻抢招
    const bc = mkBattle({ char: 'rin', diff: RZ.DIFFICULTIES[2] });
    readyFight(bc);
    const pc = bc.player, ec = bc.enemies[0];
    pc.x = 440; pc.facing = 1; pc.invuln = 0; pc.hp = pc.maxHp;
    ec.x = 520; ec.facing = -1; ec.invuln = 0; ec.hp = ec.maxHp = 5000;
    ec.state = 'guard'; ec.stateFrame = 0; ec.guardGauge = 100; ec.guardTimer = 3; ec.aiHold = 20; ec.aiTimer = 10; ec.aiReact = 0;
    bc.applyHit(pc, ec, { dmg: 60, hitstun: 16, kbX: 3, kbY: 0, type: 'attack', name: 'light1' }, false);
    ok(ec._counterQueued > 0 && ec._counterCd > 0, '困难难度：敌人成功格挡近身攻击后进入防反预备');
    let countered = false, cname = '';
    for (let i = 0; i < 40 && !countered; i++) {
      bc.update(); RZ.Input.endFrame();
      if (ec.currentAction && (ec.state === 'attack' || ec.state === 'skill')) { countered = true; cname = ec.currentAction.name; }
    }
    ok(countered, '敌人防反：格挡硬直结束后立即抢招反打（' + cname + '）');
    RZ.Input.clear();
  } finally {
    Math.random = RealRandom;
  }
  const bossInfo = [RZ.makeEnemy('forge'), RZ.makeEnemy('moon'), RZ.makeEnemy('abyss')];
  ok(bossInfo[0].skills.length === 3 && bossInfo[0].skills[2].id === 'forge_3' && bossInfo[0].skills[2].kind === 'dash_slash' &&
     bossInfo[1].skills.length === 4 && bossInfo[1].skills[3].id === 'moon_4' && bossInfo[1].skills[3].kind === 'uppercut' &&
     bossInfo[2].skills.length === 4 && bossInfo[2].skills[3].id === 'abyss_4' && bossInfo[2].skills[3].kind === 'charge_punch',
    'Boss 追加招式：铸神·熔铁突进 / 绫·月轮升 / 渊·渊狱冲拳');
  ok(RZ.DIFFICULTIES[0].aiTech.airTech === 0 && RZ.DIFFICULTIES[0].aiTech.counter === 0 &&
     RZ.DIFFICULTIES[1].aiTech.counter > 0 && RZ.DIFFICULTIES[2].aiTech.airTech > RZ.DIFFICULTIES[1].aiTech.airTech &&
     /受身/.test(RZ.DIFFICULTIES[0].desc) && /受身/.test(RZ.DIFFICULTIES[2].desc),
    '难度分层 aiTech：简单不会解围，普通/困难会受身与防反，难度说明同步');

  // 13.7 两端接入：按键 / 触屏按钮 / 选人页 / 文案
  const mpCtl = require(path.join(ROOT, 'utils', 'mp-controls.js')).create(RZ, {});
  mpCtl.down(1,150,550);
  mpCtl.move(1,150,610);
  const tagControl=mpCtl.resolve(mpCtl.BTN.find(b=>b.act==='assist'));
  ok(tagControl.act==='tag' && RZ.Input.MAP.tag.includes('KeyT'), '下拉 + 援护换人，保留键盘 T');
  mpCtl.reset();
  const webCtlSrc2 = fs.readFileSync(path.join(__dirname, '..', 'js', 'controls.js'), 'utf8');
  const webInputSrc2 = fs.readFileSync(path.join(__dirname, '..', 'js', 'input.js'), 'utf8');
  ok(/act: 'tag'/.test(webCtlSrc2) && /kind === 'tag'/.test(webCtlSrc2) && /tag: \['KeyT'/.test(webInputSrc2),
    'Web：虚拟按键与键盘映射均含换人（T）');
  const idxHtml4 = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const webCss4 = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  ok(idxHtml4.indexOf('id="btn-trial"') >= 0 && idxHtml4.indexOf('id="d-passive"') >= 0 && idxHtml4.indexOf('连段试炼') >= 0 &&
     idxHtml4.indexOf('换人 · 协战') >= 0 && idxHtml4.indexOf('id="more-stats"') >= 0 && /\.btn-trial/.test(webCss4) && /\.detail-passive/.test(webCss4),
    'Web 选人页含「连段试炼」入口与专属被动面板，帮助补换人 / 试炼 / 被动');
  const wxml4 = fs.readFileSync(path.join(ROOT, 'pages', 'game', 'game.wxml'), 'utf8');
  const wjs4 = fs.readFileSync(path.join(ROOT, 'pages', 'game', 'game.js'), 'utf8');
  const wxss4 = fs.readFileSync(path.join(ROOT, 'pages', 'game', 'game.wxss'), 'utf8');
  const mpGameSrc4 = fs.readFileSync(path.join(ROOT, 'utils', 'mp-game.js'), 'utf8');
  const mpcSrc4 = fs.readFileSync(path.join(ROOT, 'utils', 'mp-controls.js'), 'utf8');
  ok(wxml4.indexOf('onTrial') >= 0 && wxml4.indexOf('sel.passiveName') >= 0 && wxml4.indexOf('连段试炼') >= 0 &&
     wxml4.indexOf('换人') >= 0 && /\.detail-passive/.test(wxss4) && /\.btn-trial/.test(wxss4),
    '小程序选人页含「连段试炼」与专属被动，帮助补换人');
  ok(/onTrial\b/.test(wjs4) && /KeyT: 'tag'/.test(wjs4) && /G\.startTrial = function/.test(mpGameSrc4) && /!!G\.trialMode/.test(mpGameSrc4) && /act: 'tag'/.test(mpcSrc4),
    '小程序页面事件 / 预览键盘 / 控制器 / 触屏均接入换人与试炼');

  // 13.8 控制器流程：进入试炼 → 渲染 → 返回 → 重新闯关
  game.startTrial();
  ok(page.data.scene === 'battle' && game.battle && game.battle.trial === true && !!game.battle.trialState, 'game.startTrial() → 进入连段试炼');
  let trialRenderOK = true;
  try { game.render(); } catch (e) { trialRenderOK = false; console.error('trial render', e); }
  ok(trialRenderOK, '试炼场景渲染（木桩 + 目标面板 + HUD + 触屏换人键）不抛错');
  game.togglePause();
  ok(page.data.scene === 'pause' && page.data.pause.stage.indexOf('连段试炼') === 0, '试炼中暂停显示「' + page.data.pause.stage + '」');
  ok(page.data.pause.trial===true && !page.data.pause.guard,'试炼暂停面板默认木桩站立');
  game.tapTrialGuard();
  ok(page.data.pause.guard && game.battle.trialState.guard,'暂停切换木桩防御并同步界面');
  game.tapTrialGuard();
  ok(!page.data.pause.guard && !game.battle.trialState.guard,'再次切换恢复木桩站立');

  game.togglePause();
  game.backToSelect();
  ok(page.data.scene === 'select' && game.trialMode === false && game.battle === null, '离开试炼回到选人页并清除试炼状态');
  game.startRun();
  skipDlg();
  ok(page.data.scene === 'battle' && game.battle && game.battle.trial === false, '重新开始闯关为普通模式（trial=false）');
  const bundle4 = fs.readFileSync(path.join(ROOT, 'engine', 'rz-bundle.js'), 'utf8');
  ok(bundle4.indexOf('tagSwitch') >= 0 && bundle4.indexOf('markTrial') >= 0 && bundle4.indexOf('spawnTrial') >= 0 &&
     bundle4.indexOf('PASSIVE_DEFS') >= 0 && bundle4.indexOf('防反') >= 0,
    '小程序 bundle 含换人 / 试炼 / 专属被动 / 敌人防反');
}

// ================= 第五轮：宿敌阵容 8 人 / 卍解觉醒强化 / 剧情对白 =================
{
  // 14.1 阵容与数据完整性：4 主役 + 4 宿敌
  const EXTRA = ['shade', 'forge', 'moon', 'abyss'];
  ok(RZ.ROSTER.length === 8 && EXTRA.every(id => RZ.ROSTER.some(c => c.id === id)),
    '可选阵容 8 人：' + RZ.ROSTER.map(c => c.name).join(' / '));
  let dataOK = true, dataMsg = [];
  EXTRA.forEach(id => {
    const c = RZ.getCharacter(id);
    const N = c.normals || {};
    const bad = [];
    if (!c.name || !c.en || !c.title || !c.bio || !c.tagline || !c.element) bad.push('文案');
    if (c.difficulty < 1 || c.difficulty > 4) bad.push('难度');
    if (!c.skills || c.skills.length !== 3) bad.push('技能');
    if (!c.ult || !/^ult_/.test(c.ult.kind || '')) bad.push('奥义');
    if (!c.assist || !c.assist.kind) bad.push('援护');
    if (!c.passive || !c.passive.name) bad.push('被动');
    if (!c.awaken || !c.awaken.name || !c.awaken.boost) bad.push('觉醒');
    if (!N.light || N.light.length !== 3 || !N.heavy || !N.airLight || !N.airHeavy || !N.dashAttack) bad.push('普攻');
    if (!N.launcher || !N.sweep || !N.dive || !N.throw) bad.push('方向派生');
    const mk = RZ.ANIM_META || {};
    ['idle', 'run', 'atk', 'heavy', 'skill'].forEach(act => { if (!mk[id + '_' + act]) bad.push('动作图集 ' + act); });
    const safeId = c.id.replace(/[^a-z0-9]/g, '');
    if (c.skills.some(sk => sk.id.indexOf(safeId) !== 0)) bad.push('技能 id');
    if (bad.length) { dataOK = false; dataMsg.push(id + ':' + bad.join(',')); }
  });
  ok(dataOK, '宿敌 4 人配置完整：三维难度 / 3 技能 / 奥义 / 援护 / 被动 / 觉醒 / 方向派生 / 动作图集' + (dataMsg.length ? '（缺：' + dataMsg.join(' | ') + '）' : ''));
  ok(['shade', 'forge', 'moon', 'abyss'].every(id => RZ.getCharacter(id).face === 'chibi') &&
     ['rin', 'rengai', 'yalan', 'zero'].every(id => !RZ.getCharacter(id).face),
    '宿敌角色标记 Q 版降级头像，主役 4 人继续使用半身立绘');
  ok(RZ.getCharacter('forge').awaken.armor > 0 && RZ.getCharacter('moon').awaken.cdHaste === true &&
     RZ.getCharacter('abyss').awaken.takenMul < 1 && RZ.getCharacter('shade').awaken.airDash === 1,
    '宿敌觉醒增益可与主役区分（霸体 / 冷却翻倍 / 减伤 / 空中瞬步）');

  // 14.2 两端选人数据（8 人 + 头像素材路径有效）
  const rosterMP = MPUI.buildRoster(RZ);
  let faceOK = rosterMP.length === 8;
  rosterMP.forEach(r => {
    const fp = path.join(ROOT, r.portrait.replace(/^\//, ''));
    if (!fs.existsSync(fp)) { faceOK = false; console.error('missing face', r.portrait); }
  });
  ok(faceOK, '小程序选人数据 8 人且头像文件全部存在（宿敌 → chibi_<id>.webp）');
  let selOK = true;
  for (let i = 0; i < RZ.ROSTER.length; i++) {
    const dr = MPUI.buildSel(RZ, i, 1);
    if (!dr.name || dr.skills.length !== 4 || dr.assists.length !== 8 || !dr.passiveName || dr.portrait.indexOf('/assets/') !== 0) selOK = false;
  }
  ok(selOK, 'buildSel 对 8 名角色（含宿敌）均返回完整面板 / 技能 / 援护候选 / 被动 / 头像');
  const wjs5 = fs.readFileSync(path.join(__dirname, '..', 'js', 'game.js'), 'utf8');
  const css5 = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const html5 = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  ok(/Digit\[1-8\]/.test(wjs5) && /chibi_/.test(wjs5) && /\.roster\s*\{[^}]*repeat\(4,\s*1fr\)/.test(css5),
    'Web 选人页适配 8 卡（数字键 1-8、4×2 网格、宿敌 Q 版头像路径）');

  // 14.3 宿敌 4 人可实战：三技能 + 奥义都能命中木桩
  const DIFF = RZ.DIFFICULTIES[1];
  function readyTrial(charId) {
    const b = new RZ.Battle({ onBattleEnd() {} }, charId, 0, DIFF, 1, 0, 'rin', true);
    b.state = 'fight'; b.stateTimer = 0;
    return b;
  }
  function placePair(b, gap) {
    const p = b.player, d = b.enemies[0];
    p.x = 600; p.y = RZ.GROUND_Y; p.vx = 0; p.vy = 0; p.onGround = true; p.facing = 1;
    p.state = 'idle'; p.stateFrame = 0; p.currentAction = null; p.hitDone = {}; p.invuln = 0;
    d.x = 600 + (gap || 90); d.y = RZ.GROUND_Y; d.vx = 0; d.vy = 0; d.onGround = true;
    d.state = 'idle'; d.stateFrame = 0; d.invuln = 0; d.hp = d.maxHp; d.bindTimer = 0; d.stunTimer = 0;
    b.projectiles.length = 0;
    if (b.pendingShots) b.pendingShots.length = 0;
    b.pillars.length = 0;
  }
  const skillReport = [];
  EXTRA.forEach(id => {
    const b = readyTrial(id);
    const p = b.player, d = b.enemies[0];
    const hits = [];
    const orig = b.applyHit.bind(b);
    b.applyHit = function (a, t, A, fr) {
      const r = orig(a, t, A, fr);
      if (a === p && t === d && r !== 'miss') hits.push({ name: A.name || '', type: A.type || '' });
      return r;
    };
    let cast = 0, landed = 0;
    for (let si = 0; si < 3; si++) {
      p.qi = 100; p.cds = {}; placePair(b, 90);
      const before = hits.length;
      if (p.startSkill(si)) cast++;
      for (let f = 0; f < 120; f++) { b.update(); RZ.Input.endFrame(); }
      if (hits.length > before) landed++;
    }
    // 奥义
    p.qi = 100; p.cds = {}; p.state = 'idle'; p.stateFrame = 0; p.currentAction = null; placePair(b, 80);
    const bU = hits.length;
    const ultStarted = p.startUlt();
    for (let f = 0; f < 190; f++) { b.update(); RZ.Input.endFrame(); }
    const ultHits = hits.slice(bU).filter(h => h.type === 'ult').length;
    ok(cast === 3 && landed === 3 && ultStarted && ultHits >= 1,
      RZ.getCharacter(id).name + '：3 技能全部施放并命中（' + landed + '/3）+ 奥义命中 ' + ultHits + ' 次');
    skillReport.push(id + ':' + landed + '/' + ultHits);
  });

  // 14.4 觉醒 · 卍解形态：技能强化（弹数 / 落雷 / 判定盒 / 投射物）+ 渲染层
  {
    const b = readyTrial('moon');
    const p = b.player;
    p.qi = 100;
    ok(p.doAwaken() === true && p.awakenT > 0 && p.awakenMax === (RZ.AWAKEN_TIME || 600), '月蚀·绫 爆气进入卍解形态（剩余 ' + p.awakenT + ' 帧）');
    p.cds = {}; placePair(b, 200); p.qi = 100;
    p.startSkill(0);
    ok(p.currentAction.awakened === true && p.currentAction.proj.count === 4,
      '卍解强化：蚀月连弹 3 → ' + p.currentAction.proj.count + ' 发');
    ok(p.currentAction.proj.w > 34 && p.currentAction.proj.speed > 9.5,
      '卍解强化：投射物体积 / 速度放大（w=' + p.currentAction.proj.w.toFixed(1) + ' spd=' + p.currentAction.proj.speed.toFixed(1) + '）');
    p.state = 'idle'; p.stateFrame = 0; p.currentAction = null; p.cds = {}; placePair(b, 200); p.qi = 100;
    p.startSkill(1);
    ok(p.currentAction.awakened === true && p.currentAction.strikes === 4,
      '卍解强化：月轮坠 ' + p.currentAction.strikes + ' 道落雷（基础 3）');
    ok(p.currentAction.box.w > 260 && p.currentAction.box.h > 340,
      '卍解强化：落雷判定范围扩大（' + Math.round(p.currentAction.box.w) + '×' + Math.round(p.currentAction.box.h) + '）');

    const b2 = readyTrial('moon');
    const p2 = b2.player;
    p2.cds = {}; placePair(b2, 200); p2.qi = 100;
    p2.startSkill(0);
    ok(!p2.currentAction.awakened && p2.currentAction.proj.count === 3, '未觉醒时技能保持基础数值（蚀月连弹 3 发）');

    const b3 = readyTrial('shade');
    const p3 = b3.player;
    p3.qi = 100; p3.doAwaken();
    p3.cds = {}; placePair(b3, 120); p3.qi = 100;
    p3.startSkill(0);
    ok(p3.currentAction.awakened === true && p3.currentAction.box.w > 108 && p3.currentAction.dashSpeed > 17,
      '卍解强化：影袭判定盒 ' + Math.round(p3.currentAction.box.w) + ' / 突进 ' + p3.currentAction.dashSpeed.toFixed(1));
    const b4 = readyTrial('forge');
    const p4 = b4.player;
    p4.qi = 100; p4.doAwaken();
    p4.cds = {}; placePair(b4, 120); p4.qi = 100;
    p4.startSkill(2);
    ok(p4.currentAction.awakened === true && p4.currentAction.box.w > 118, '卍解强化：熔铁突进判定 / 突进速度提升');

    const chibiSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'chibi_render.js'), 'utf8');
    ok(/function drawAwakenForm/.test(chibiSrc) && /function drawAwakenGlow/.test(chibiSrc) &&
       /drawAwakenForm\(ctx, f, t, drawH, scale\)/.test(chibiSrc) && /f\.awakenT > 0/.test(chibiSrc),
      '动作渲染层接入卍解形态（法阵 / 灵翼 / 气焰 / 柔光残影）');

    // 觉醒状态下走真实更新 + 渲染路径不抛错
    p3.qi = 100; p3.awakenT = 90; p3.awakenMax = 600; p3.state = 'idle'; p3.stateFrame = 0; placePair(b3, 140);
    let awakeRunOK = true;
    try {
      for (let f = 0; f < 40; f++) { b3.update(); RZ.Input.endFrame(); }
    } catch (e) { awakeRunOK = false; console.error('awaken update', e); }
    ok(awakeRunOK && b3.player.awakenT < 90, '卍解状态更新与残影特效每帧正常推进');
  }

  // 14.5 剧情对白：开场冻结战场 / 逐字 / 补全 / 推进 / 播完开战 / 试炼不播
  {
    RZ.Input.clear();
    const sb = new RZ.Battle({ onBattleEnd() {} }, 'rin', 0, DIFF, 1, 0, 'rengai');
    ok(!!sb.dialogue && sb.dialogue.lines.length === RZ.STORY[1].pre.length && sb.dialogue.lines.length >= 3 && sb.banner === null,
      '第一关开场进入剧情对白（' + (sb.dialogue ? sb.dialogue.lines.length : 0) + ' 句），不叠开场横幅');
    let storyReady = true;
    [1, 2, 3, 4, 5].forEach(n => { if (!RZ.STORY[n] || !RZ.STORY[n].pre || RZ.STORY[n].pre.length < 3) storyReady = false; });
    ok(storyReady && RZ.STORY[3].pre.some(l => l.who === 'forge') && RZ.STORY[5].pre.some(l => l.who === 'abyss') &&
       RZ.STORY[1].pre.some(l => l.who === 'player') && RZ.STORY[1].pre.some(l => l.who === 'narr'),
      '5 关均配置开场对白（旁白 / 主角 / 宿敌 BOSS 台词）');
    for (let i = 0; i < 20; i++) { sb.update(); RZ.Input.endFrame(); }
    ok(sb.state === 'intro' && sb.stateTimer === 0 && sb.dialogue.chars > 0 && sb.dialogue.chars < sb.dialogue.lines[0].text.length,
      '对白播放期间战场冻结（stateTimer=' + sb.stateTimer + '，打字机进度 ' + Math.floor(sb.dialogue.chars) + '）');
    RZ.Input.virtual('light', true); sb.update(); RZ.Input.endFrame(); RZ.Input.virtual('light', false);
    ok(sb.dialogue && sb.dialogue.idx === 0 && sb.dialogue.chars >= sb.dialogue.lines[0].text.length,
      '第一次按键先补全当前整句');
    RZ.Input.virtual('heavy', true); sb.update(); RZ.Input.endFrame(); RZ.Input.virtual('heavy', false);
    ok(sb.dialogue && sb.dialogue.idx === 1 && sb.dialogue.chars === 0, '第二次按键推进到下一句');
    let guard = 0;
    while (sb.dialogue && guard++ < 40) {
      RZ.Input.clear();
      RZ.Input.virtual(guard % 2 ? 'light' : 'up', true);
      sb.update(); RZ.Input.endFrame();
      RZ.Input.virtual(guard % 2 ? 'light' : 'up', false);
    }
    ok(!sb.dialogue && guard < 40 && sb.banner && /STAGE 1/.test(sb.banner.text), '对白播完自动关闭并显示关卡横幅（按键 ' + guard + ' 次）');
    let fr = 0;
    while (sb.state === 'intro' && fr++ < 200) { sb.update(); RZ.Input.endFrame(); }
    ok(sb.state === 'fight' && sb.stateTimer < 5, '对白结束后正常进入战斗（state=' + sb.state + '）');

    const sb2 = new RZ.Battle({ onBattleEnd() {} }, 'rin', 2, DIFF, 1, 0, 'rengai');
    ok(!!sb2.dialogue && sb2.dialogue.lines[0].who === 'forge', '第三关对白由铸神开场');
    ok(sb2.skipDialogue() === true && !sb2.dialogue && sb2.banner && sb2.skipDialogue() === false, 'skipDialogue 可跳过对白并恢复横幅');
    const stg = new RZ.Battle({ onBattleEnd() {} }, 'rin', 0, DIFF, 1, 0, 'rengai', true);
    ok(!stg.dialogue, '连段试炼不播对白');

    // 对白绘制路径（含旁白 / 头像 / 换行）不抛错
    const dbg = new RZ.Battle({ onBattleEnd() {} }, 'rin', 3, DIFF, 1, 0, 'rengai');
    dbg.dialogue.idx = 2; dbg.dialogue.chars = 999;
    let drawDlgBOK = true;
    try { dbg.drawDialogue(game.ctx, 120); } catch (e) { drawDlgBOK = false; console.error('drawDialogue', e); }
    ok(drawDlgBOK, '剧情对白绘制（头像 / 名牌 / 换行正文 / 继续提示）不抛错');
    dbg.dialogue.idx = 0; dbg.dialogue.chars = 12;
    let drawDlgAOK = true;
    try { dbg.drawDialogue(game.ctx, 120); } catch (e) { drawDlgAOK = false; console.error('drawDialogue', e); }
    ok(drawDlgAOK, '旁白句（无头像菱形标记）与打字机中途状态绘制不抛错');
    RZ.Input.clear();
  }

  // 14.6 帮助文案 / bundle 同步
  {
    ok(html5.includes('下拉 + 奥义') && html5.includes('下拉 + 援护') && html5.includes('上推摇杆 + 攻击'),
      'Web 触屏帮助包含觉醒、换人和上挑');
    const wxml5 = fs.readFileSync(path.join(ROOT, 'pages', 'game', 'game.wxml'), 'utf8');
    ok(wxml5.includes('下拉 + 奥义') && wxml5.includes('下拉 + 援护') && wxml5.includes('上推摇杆 + 攻击'),
      '小程序帮助同步触屏觉醒、换人和上挑');
    const bundle5 = fs.readFileSync(path.join(ROOT, 'engine', 'rz-bundle.js'), 'utf8');
    ok(bundle5.indexOf('残影·朔') >= 0 && bundle5.indexOf('铁骸·铸神') >= 0 && bundle5.indexOf('月蚀·绫') >= 0 && bundle5.indexOf('裂界·渊') >= 0 &&
       bundle5.indexOf('initDialogue') >= 0 && bundle5.indexOf('drawAwakenForm') >= 0 && bundle5.indexOf('forge_ult') >= 0 && bundle5.indexOf('RZ.STORY') >= 0,
      '小程序 bundle 含宿敌阵容 / 剧情对白 / 卍解形态渲染');
    const cfgWeb = fs.readFileSync(path.join(__dirname, '..', 'js', 'config.js'), 'utf8');
    const cfgMP = fs.readFileSync(path.join(__dirname, 'mp-engine', 'src', 'config.js'), 'utf8');
    ok(cfgWeb === cfgMP, 'js/config.js 与小程序引擎源码一致（HTML 同步无漂移）');
  }
}

// ================= 15) 手感强化：破招 / 连段补正 / 地面硬直递减 / 击飞翻转 / 落地缓冲 / 收招预输入 / 派生宽容 / 动作姿态 / Boss 二阶段 =================
{
  const D15 = RZ.DIFFICULTIES[1];
  const trialB = (char) => {
    const bt = new RZ.Battle({ onBattleEnd() {} }, char || 'rin', 0, D15, 1, 0, 'rengai', true);
    bt.state = 'fight'; bt.stateTimer = 0;
    return bt;
  };
  const resetPair = (b, gap) => {
    const p = b.player, d = b.enemies[0];
    p.x = 600; p.y = RZ.GROUND_Y; p.vx = 0; p.vy = 0; p.onGround = true; p.facing = 1;
    p.state = 'idle'; p.stateFrame = 0; p.currentAction = null; p.comboCount = 0; p.comboTimer = 0;
    p.invuln = 0; p.hitDone = {}; p.chainStep = 0; p.comboStep = 0; p.forwardAtkCd = 0; p.dashTimer = 0; p.dashCd = 0; p.qi = 0;
    d.x = 600 + (gap || 100); d.y = RZ.GROUND_Y; d.vx = 0; d.vy = 0; d.onGround = true;
    d.state = 'idle'; d.stateFrame = 0; d.currentAction = null; d.stunTimer = 0; d.armor = 0; d.invuln = 0;
    d.hp = d.maxHp; d.airHitCount = 0; d.juggleGrav = 1; d.spinT = 0; d.spinAngle = 0; d.landSquash = 0;
    d.bouncedOnce = false; d.spikeFlag = false; d.lastHitStun = 0; d.hitFlash = 0;
    b.hitstop = 0; b.slowMo = 0; b.combo = null; b.stats.counters = 0;
    RZ.Input.clear();
    return { p, d };
  };
  const Atk = (o) => Object.assign({ dmg: 100, hitstun: 24, kbX: 3, kbY: 0, type: 'attack', startup: 4, active: 4, recovery: 10 }, o || {});

  // 15.1 破招：打断对手起手 → 伤害 ×1.18、硬直 +6、顿帧更重、统计计数、不污染招式对象
  {
    const b = trialB('rin');
    let { p, d } = resetPair(b);
    const a1 = Atk();
    b.hitstop = 0;
    b.applyHit(p, d, a1);
    const normalDmg = d.maxHp - d.hp, normalStun = d.stunTimer, normalStop = b.hitstop;
    ({ p, d } = resetPair(b));
    const a2 = Atk();
    d.state = 'attack'; d.stateFrame = 2;
    d.currentAction = { startup: 30, active: 6, recovery: 20, type: 'attack', name: 'heavy' };
    b.hitstop = 0;
    b.applyHit(p, d, a2);
    const ctrDmg = d.maxHp - d.hp, ctrStun = d.stunTimer, ctrStop = b.hitstop;
    ok(ctrDmg === Math.round(normalDmg * 1.18) && ctrDmg > normalDmg,
      '破招伤害加成：普通 ' + normalDmg + ' → 破招 ' + ctrDmg + '（×1.18）');
    ok(ctrStun === normalStun + 6 && ctrStop > normalStop && b.stats.counters === 1,
      '破招硬直 +6（' + normalStun + '→' + ctrStun + ' 帧）· 顿帧加重（' + normalStop + '→' + ctrStop + ' 帧）· 统计 +1');
    ok(!('counter' in a2) && !('counter' in a1), '破招标记不再写回共享招式对象（避免污染同一招式后续命中）');
    // 对手不在出招（站立 / 硬直）不触发破招
    ({ p, d } = resetPair(b));
    d.state = 'hit'; d.stateFrame = 2; d.currentAction = null;
    const a3 = Atk();
    b.applyHit(p, d, a3);
    ok(d.maxHp - d.hp === normalDmg && b.stats.counters === 0, '对手已处于硬直时不触发破招（伤害 ' + (d.maxHp - d.hp) + '）');
  }

  // 15.2 连段补正 + 地面硬直递减
  {
    const b = trialB('rin');
    const dmgs = [], stuns = [];
    for (let i = 0; i < 6; i++) {
      const { p, d } = resetPair(b);
      p.comboCount = i;
      const hp0 = d.hp;
      b.applyHit(p, d, Atk());
      dmgs.push(hp0 - d.hp);
      stuns.push(d.stunTimer);
    }
    ok(dmgs[0] === 100 && dmgs[1] === 100 && dmgs[2] === 96 && dmgs[5] === 84 && dmgs[5] < dmgs[2],
      '连段补正：第 1~6 击伤害 ' + dmgs.join(' → ') + '（第 3 击起每击 -4%，下限 55%）');
    ok(stuns[0] === 24 && stuns[2] === 24 && stuns[5] === 20 && stuns[5] < stuns[3] && stuns[3] < stuns[0],
      '地面连段硬直递减：第 1~6 击硬直 ' + stuns.join(' → ') + ' 帧（第 4 击起每击 -5%，下限 0.70）');
  }

  // 15.3 击飞翻转 + 落地压缩缓冲
  {
    const b = trialB('rin');
    const { p, d } = resetPair(b);
    b.applyHit(p, d, Atk({ dmg: 60, kbY: -14, kbX: 6, launch: true, hitstun: 34 }));
    ok(d.spinT === 18 && d.onGround === false, '上挑 / 重击击飞赋予空中翻转（spinT=' + d.spinT + '）');
    d.y = 320; d.vy = 0; d.onGround = false; d.state = 'hit'; d.stateFrame = 3; d.stunTimer = 30;
    d.update(b); d.update(b);
    ok(d.spinT < 18 && d.spinAngle > 0, '空中硬直期间翻转角度逐帧推进（spinT=' + d.spinT + ' angle=' + d.spinAngle.toFixed(2) + '）');
    // 重落地：landSquash = 8 且翻转清零（木桩走弹地分支）
    d.y = RZ.GROUND_Y - 0.5; d.vy = 12; d.onGround = false; d.state = 'hit'; d.stunTimer = 20; d.spinT = 10; d.spinAngle = 1.2; d.bouncedOnce = false;
    d.update(b);
    ok(d.landSquash === 8 && d.spinT === 0 && d.spinAngle === 0, '重落地触发压缩缓冲（landSquash=' + d.landSquash + '）并结束翻转');
    // 姿态读取：翻转 / 压缩 / 硬直颤抖
    d.spinT = 10; d.spinAngle = 1.25; d.onGround = false; d.landSquash = 0;
    const pSpin = RZ.Anim._pose(d, 0);
    ok(Math.abs(pSpin.spin - 1.25) < 1e-6, '动作渲染姿态读取空中翻转角（spin=' + pSpin.spin.toFixed(2) + '）');
    d.spinT = 0; d.onGround = true; d.landSquash = 8; d.state = 'idle';
    const pLand = RZ.Anim._pose(d, 0);
    ok(pLand.sy < 0.94 && pLand.sx > 1.05 && pLand.oy > 3, '落地缓冲姿态：压扁 ' + pLand.sy.toFixed(2) + ' / 拉宽 ' + pLand.sx.toFixed(2) + '（oy=' + pLand.oy.toFixed(1) + '）');
    d.landSquash = 0; d.state = 'hit'; d.stateFrame = 1; d.stunTimer = 30; d.onGround = true;
    const pHit = RZ.Anim._pose(d, 0);
    d.stateFrame = 2;
    const pHit2 = RZ.Anim._pose(d, 0);
    ok(pHit.rot < -0.12 && pHit2.rot !== pHit.rot, '受击姿态后仰并带硬直颤抖（rot=' + pHit.rot.toFixed(3) + ' → ' + pHit2.rot.toFixed(3) + '）');
  }

  // 15.4 动作姿态区分：同一图集下靠姿态区分招式类型（上挑 / 下扫 / 下劈 / 突进 / 投技 / 落雷）
  {
    const b = trialB('rin');
    const { p } = resetPair(b);
    const poseOf = (o) => {
      p.state = o.state || 'attack'; p.stateFrame = o.frame != null ? o.frame : 9; p.onGround = true; p.dashTimer = 0; p.landSquash = 0; p.spinT = 0;
      p.currentAction = Object.assign({ startup: 6, active: 6, recovery: 16, type: o.state || 'attack' }, o);
      return RZ.Anim._pose(p, 0);
    };
    const up = poseOf({ kind: 'uppercut', name: '空蝉升', state: 'skill' });
    const proj = poseOf({ kind: 'projectile', name: '回霜刃', state: 'skill' });
    ok(up.rot < proj.rot - 0.1 && up.oy < proj.oy - 4, '上挑 / 升龙技能姿态 vs 投射技能：后仰 ' + up.rot.toFixed(2) + ' vs ' + proj.rot.toFixed(2) + ' · 上提 ' + up.oy.toFixed(1) + ' vs ' + proj.oy.toFixed(1));
    const sweep = poseOf({ name: 'sweep' });
    const launcher = poseOf({ name: 'launcher' });
    ok(sweep.sy < 0.95 && launcher.sy > 1.03 && sweep.oy > launcher.oy + 6, '下扫下沉展开（sy=' + sweep.sy.toFixed(2) + '）vs 上挑抬升（sy=' + launcher.sy.toFixed(2) + '）');
    const dive = poseOf({ name: 'dive' });
    const slam = poseOf({ name: 'heavy' });
    ok(dive.rot > slam.rot + 0.2, '下劈俯冲前倾（rot=' + dive.rot.toFixed(2) + '）明显大于普通重击（' + slam.rot.toFixed(2) + '）');
    const dashAtk = poseOf({ name: 'dashAttack' });
    const throwP = poseOf({ name: 'throw' });
    ok(dashAtk.sx > slam.sx + 0.03 && throwP.ox > slam.ox + 3, '冲刺攻击横向拉伸（sx=' + dashAtk.sx.toFixed(2) + '）与投技探身（ox=' + throwP.ox.toFixed(1) + '）区分');
    const thun = poseOf({ kind: 'thunder_pillar', name: '月轮坠', state: 'skill' });
    ok(thun.rot < proj.rot && thun.oy < proj.oy - 1, '落雷 / 结界技能举臂后仰（rot=' + thun.rot.toFixed(2) + '）');
    const charged = poseOf({ kind: 'charge_punch', name: '崩山拳', state: 'skill' });
    ok(charged.rot > proj.rot + 0.1 && charged.sx > proj.sx + 0.03, '冲拳技能前倾突进姿态（rot=' + charged.rot.toFixed(2) + ' · sx=' + charged.sx.toFixed(2) + '）');
    p.currentAction = null; p.state = 'idle'; p.stateFrame = 0;
    const animSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'anim_render.js'), 'utf8');
    const animMP = fs.readFileSync(path.join(__dirname, 'mp-engine', 'src', 'anim_render.js'), 'utf8');
    const chibiSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'chibi_render.js'), 'utf8');
    ok(/function poseOf/.test(animSrc) && /spinAngle/.test(animSrc) && /landSquash/.test(animSrc) && /function poseOf/.test(animMP) && /spinAngle/.test(animMP) && /tilt/.test(chibiSrc),
      '两端动作渲染层均接入姿态变换（poseOf / spinAngle / landSquash）与刀光倾斜');
    const animSurf = animSrc.slice(animSrc.indexOf('function tryDraw'));
    ok(/function drawSlashArc/.test(chibiSrc) && /drawSlashArc\(ctx, f, t, drawH\)/.test(chibiSrc) && /const pose = poseOf\(f, t, c\)/.test(animSurf) && /pose\.spin/.test(animSurf),
      '动作图集路径接入刀光弧与姿态变换（drawSlashArc 同时覆盖兜底立绘路径）');
  }

  // 15.5 收招末段取消（预输入提前衔接）
  {
    const b = trialB('rin');
    let { p } = resetPair(b);
    p.chainStep = 0;
    p.startAction({ id: 't_rec', name: 'light1', startup: 4, active: 4, recovery: 14, dmg: 1, box: { cx: 50, cy: -60, w: 10, h: 10 } }, 'attack', 'light1');
    for (let i = 0; i < 14; i++) { p.update(b); RZ.Input.endFrame(); }
    ok(p.state === 'attack' && p.stateFrame === 14 && p.currentAction.id === 't_rec', '收招中（第 14 帧，总长 22 帧）尚未自然结束');
    RZ.Input.virtual('light', true);
    p.update(b); RZ.Input.endFrame(); RZ.Input.virtual('light', false);
    ok(p.state === 'attack' && p.stateFrame === 0 && p.currentAction && p.currentAction.name === 'light1' && p.currentAction.id !== 't_rec',
      '收招尾段（第 15 帧）预输入轻击 → 提前 7 帧衔接下一招（stateFrame 归零，切换为正式 light1）');
    // 起手阶段不提前取消（蓄势帧按键不生效）
    ({ p } = resetPair(b));
    p.chainStep = 0;
    p.startAction({ id: 't_rec2', name: 'heavy', startup: 10, active: 6, recovery: 20, dmg: 1, box: { cx: 50, cy: -60, w: 10, h: 10 } }, 'attack', 'heavy');
    for (let i = 0; i < 8; i++) { p.update(b); RZ.Input.endFrame(); }
    RZ.Input.virtual('light', true);
    p.update(b); RZ.Input.endFrame(); RZ.Input.virtual('light', false);
    ok(p.currentAction && p.currentAction.id === 't_rec2' && p.stateFrame === 9, '起手 / 有效帧阶段不会误触发收招取消（第 9 帧仍是原招式）');
    b.hitstop = 0;
  }

  // 15.6 操作宽容：方向派生缓冲 / 投技贴脸宽容 / 轻击自动垫步
  {
    const b = trialB('rin');
    // 方向缓冲派生：命中后方向键早已松开，仍能派生「下段扫」
    let { p, d } = resetPair(b, 66);
    p.chainStep = 0;
    p.startAction(Object.assign({}, p.char.normals.light[0]), 'attack', 'light1');
    p.checkHit(p.currentAction, b);
    ok(p.currentAction.connected, '方向缓冲测试先确认轻击实际命中');
    for (let i = 0; i < 5; i++) { p.update(b); RZ.Input.endFrame(); }
    RZ.Input.virtual('down', true); p.update(b); RZ.Input.endFrame(); RZ.Input.virtual('down', false);
    RZ.Input.virtual('light', true); p.update(b); RZ.Input.endFrame(); RZ.Input.virtual('light', false);
    ok(p.currentAction && p.currentAction.name === 'sweep', '方向键松开后 6 帧内仍可按缓冲派生「下段扫」（当前 ' + (p.currentAction ? p.currentAction.name : '无') + '）');

    // 投技贴脸宽容：不推方向、距离 92 直接抓取
    ({ p, d } = resetPair(b, 92));
    RZ.Input.virtual('heavy', true); b.update(); RZ.Input.endFrame(); RZ.Input.virtual('heavy', false);
    ok(p.currentAction && p.currentAction.name === 'throw', '贴脸不推方向 + 重击 → 投技（距离 92）');

    // 朝向 + 重击在 116~124 的宽容距离仍为投技
    ({ p, d } = resetPair(b, 118));
    RZ.Input.virtual('right', true); RZ.Input.virtual('heavy', true); b.update(); RZ.Input.endFrame();
    RZ.Input.virtual('right', false); RZ.Input.virtual('heavy', false);
    ok(p.currentAction && p.currentAction.name === 'throw', '按住朝向 + 重击的投技距离放宽到 124（实测 118 命中投技）');

    // 中距离重击自动垫步
    ({ p, d } = resetPair(b, 215));
    RZ.Input.virtual('heavy', true); b.update(); RZ.Input.endFrame(); RZ.Input.virtual('heavy', false);
    ok(p.state === 'attack' && p.vx > 2 && p.vx < 3, '中距离重击自动垫步前跨（vx=' + p.vx.toFixed(1) + '）');

    // 技能测试后清掉可能残留的命中记录
    b.hitstop = 0;
  }

  // 15.7 Boss 二阶段（半血转阶段）
  {
    const bb = mkBattle({ stage: 2 });
    bb.state = 'fight'; bb.stateTimer = 0;
    bb.enemies = [];
    const boss = new RZ.Fighter(RZ.makeEnemy('forge'), false, 820, -1, bb, { hpMul: 1 });
    boss.state = 'idle'; boss.stateFrame = 0; boss.aiTimer = 99999; boss.onGround = true; boss.y = RZ.GROUND_Y;
    bb.enemies.push(boss);
    const pl2 = bb.player;
    pl2.x = 760; pl2.y = RZ.GROUND_Y; pl2.vx = 0; pl2.vy = 0; pl2.onGround = true; pl2.state = 'idle'; pl2.stateFrame = 0;
    boss.hp = Math.floor(boss.maxHp * 0.49);
    boss.cds = { forge_1: 80, forge_2: 50, forge_3: 70 };
    boss.invuln = 0; boss.armor = 0; boss.bossPhase = 1; bb.stats.bossPhases = 0;
    boss.update(bb);
    ok(boss.rage === true && boss.bossPhase === 2 && bb.stats.bossPhases === 1, 'Boss 半血进入二阶段（bossPhase=2，统计 +1）');
    ok(boss.cds.forge_1 == null && boss.cds.forge_2 == null && boss.cds.forge_3 == null && boss.invuln >= 30 && boss.armor >= 14,
      '二阶段转场：清空技能冷却（冷却重置）· 短暂无敌 ' + boss.invuln + ' 帧 · 初始霸体 ' + boss.armor + ' 帧');
    ok(pl2.vx < -5 && pl2.onGround === false, '二阶段转场震开贴身玩家（vx=' + pl2.vx.toFixed(1) + '，浮空）');
    ok(boss.x !== 0 && /二阶段/.test(fs.readFileSync(path.join(__dirname, '..', 'js', 'battle.js'), 'utf8')), 'HUD / 提示文案包含二阶段标识');
  }

  // 15.8 两端同步与帮助 / bundle
  {
    const html6 = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const wxml6 = fs.readFileSync(path.join(ROOT, 'pages', 'game', 'game.wxml'), 'utf8');
    const wjs6 = fs.readFileSync(path.join(__dirname, '..', 'js', 'game.js'), 'utf8');
    const mui6 = fs.readFileSync(path.join(ROOT, 'utils', 'mp-ui.js'), 'utf8');
    ok(html6.indexOf('破招') >= 0 && html6.indexOf('二阶段') >= 0 && html6.indexOf('提前按下一招') >= 0 && /js\/controls\.js\?v=67/.test(html6) && !/\?v=36/.test(html6),
      'Web 帮助文案补充破招 / 收招预输入 / Boss 二阶段（资源 v=67）');
    ok(wxml6.indexOf('破招') >= 0 && wxml6.indexOf('二阶段') >= 0 && wxml6.indexOf('提前按下一招') >= 0, '小程序帮助文案同步破招 / 收招预输入 / Boss 二阶段');
    ok(/counters/.test(wjs6) && /counters/.test(mui6), '两端结算文案读取破招次数（破招 n 次）');
    const bundle6 = fs.readFileSync(path.join(ROOT, 'engine', 'rz-bundle.js'), 'utf8');
    ok(['counterHit', 'groundDecay', 'spinAngle', 'landSquash', 'bossPhase', 'poseOf', 'drawSlashArc', 'lastHitStun'].every(k => bundle6.indexOf(k) >= 0),
      '小程序 bundle 同步破招 / 连段补正 / 翻转 / 落地缓冲 / 二阶段 / 动作姿态');
    const fWeb6 = fs.readFileSync(path.join(__dirname, '..', 'js', 'fighter.js'), 'utf8');
    const fMP6 = fs.readFileSync(path.join(__dirname, 'mp-engine', 'src', 'fighter.js'), 'utf8');
    const bWeb6 = fs.readFileSync(path.join(__dirname, '..', 'js', 'battle.js'), 'utf8');
    const bMP6 = fs.readFileSync(path.join(__dirname, 'mp-engine', 'src', 'battle.js'), 'utf8');
    const cWeb6 = fs.readFileSync(path.join(__dirname, '..', 'js', 'chibi_render.js'), 'utf8');
    const cMP6 = fs.readFileSync(path.join(__dirname, 'mp-engine', 'src', 'chibi_render.js'), 'utf8');
    ok(fWeb6 === fMP6 && bWeb6 === bMP6 && cWeb6 === cMP6, 'fighter / battle / chibi_render 两端源码一致（无漂移）');
  }
}

// ================= 16) 精细打磨：关键帧自动标定 / 命中定格与防频闪 / 动态残影 / 敌人血条延迟 =================
{
  const trim = RZ.ANIM_TRIM || {};
  const atkKeys = Object.keys(RZ.ANIM_META).filter(k => /_(atk|heavy|skill)$/.test(k) && !RZ.ANIM_META[k].authored);

  // 16.1 全动作图集关键帧区间完整且短窗口（防跳帧频闪）
  let trimOK = true, spanMax = 0, totalSpanMax = 0, bad = [];
  atkKeys.forEach(k => {
    const t = trim[k], m = RZ.ANIM_META[k], last = m.count - 1;
    const act = k.split('_').pop();
    const need = act === 'atk' ? ['light1', 'light2', 'light3', 'default'] : act === 'heavy' ? ['heavy', 'default'] : ['default'];
    if (!t || need.some(v => !t[v])) { trimOK = false; bad.push(k + ':缺区间'); return; }
    need.forEach(v => {
      const r = t[v];
      if (!(r.length === 4 && r[0] >= 0 && r[0] <= r[1] && r[1] <= r[2] && r[2] <= r[3] && r[3] <= last)) {
        trimOK = false; bad.push(k + '.' + v + ':越界');
      }
      spanMax = Math.max(spanMax, r[2] - r[1]);
      totalSpanMax = Math.max(totalSpanMax, r[3] - r[0]);
    });
  });
  ok(trimOK && atkKeys.length === 32 && spanMax <= 9 && totalSpanMax <= 40,
    '32 条旧攻击图集全部自动标定 [s,bs,be,e]（命中段最大 ' + spanMax + ' 帧 / 总跨度最大 ' + totalSpanMax + ' 帧，配合起手 1.8 / 收招 1.6 帧限速杜绝频闪）'
    + (bad.length ? ' 异常：' + bad.slice(0, 4).join(',') : ''));
  ok(trim.rin_atk && trim.rin_atk.light1[0] === 0 && trim.rin_atk.light1[1] === 11 &&
     trim.rin_atk.light2[1] === 21 && trim.rin_atk.light3[1] === 30,
    '凛三连斩保留人工精修切段（11 / 21 / 30 帧对应三刀起手）');

  // 16.2 标定区间与图集真实刀光峰值对齐（与 beats 重叠或相邻）
  let align = 0;
  atkKeys.forEach(k => {
    const t = trim[k];
    if (!t) return;
    const nm = t.light1 || t.default;
    const beats = RZ.ANIM_META[k].beats || [];
    if (!beats.length) { align++; return; }
    const b = beats[0];
    if (nm[1] <= b[1] + 4 && nm[2] >= b[0] - 4) align++;
  });
  ok(align >= Math.floor(atkKeys.length * 0.8),
    '自动标定命中段与图集 beats 刀光帧对齐：' + align + '/' + atkKeys.length);

  // 16.3 帧节奏：起手缓入 / 有效帧定格峰值 / 收招缓出且不跳帧
  {
    const c = { m: RZ.ANIM_META['rin_heavy'], key: 'rin_heavy', img: null };
    const r = trim['rin_heavy'].heavy;
    const f = { char: { id: 'rin' }, state: 'attack', stateFrame: 0,
      currentAction: { startup: 6, active: 6, recovery: 12, name: 'heavy' } };
    const seq = [];
    for (let i = 0; i < 24; i++) { f.stateFrame = i; seq.push(RZ.Anim._frame(f, c, 0)); }
    let maxStep = 0;
    for (let i = 1; i < seq.length; i++) maxStep = Math.max(maxStep, Math.abs(seq[i].fi - seq[i - 1].fi));
    const act = seq.slice(6, 12), hold = act.slice(-3);
    ok(act[0].phase === 'active' && seq[0].phase === 'startup' && seq[12].phase === 'recovery',
      '帧相位正确切分：0..5 起手 / 6..11 有效 / 12..23 收招');
    ok(act[act.length - 1].fi === r[2] && hold[0].fi < r[2] && act.every((x,i) => !i || x.fi >= act[i-1].fi) && maxStep <= 2,
      '有效帧连续推进到关键命中帧 ' + r[2] + '（相邻帧最大跳变 ' + maxStep + ' 帧，无频闪）');
    ok(seq[6].impact === true && seq[7].impact === true && seq[8].impact !== true,
      '判定起手前两帧触发加法高光（impact 标记对齐命中有效帧）');
    // 受击：快速到峰值并定格
    f.state = 'hit'; f.stateFrame = 0; f.stunTimer = 24;
    const h1 = RZ.Anim._frame(f, { m: RZ.ANIM_META['rin_hurt'] }, 0);
    f.stateFrame = 8;
    const h2 = RZ.Anim._frame(f, { m: RZ.ANIM_META['rin_hurt'] }, 0);
    f.stateFrame = 20;
    const h3 = RZ.Anim._frame(f, { m: RZ.ANIM_META['rin_hurt'] }, 0);
    ok(h1.fi < h2.fi && h2.fi === h3.fi && h3.fi <= Math.round((RZ.ANIM_META['rin_hurt'].count - 1) * 0.62),
      '受击快速后仰到峰值帧 ' + h2.fi + ' 后定格，硬直期由姿态层颤抖承接');
  }

  // 16.4 动态残影 / 月牙刀光 / 敌人血条延迟白条：源码与 bundle 同步
  {
    const aWeb = fs.readFileSync(path.join(__dirname, '..', 'js', 'anim_render.js'), 'utf8');
    const aMP = fs.readFileSync(path.join(__dirname, 'mp-engine', 'src', 'anim_render.js'), 'utf8');
    const cWeb = fs.readFileSync(path.join(__dirname, '..', 'js', 'chibi_render.js'), 'utf8');
    const bWeb = fs.readFileSync(path.join(__dirname, '..', 'js', 'battle.js'), 'utf8');
    ok([aWeb,aMP].every(src => /const smears =/.test(src) && /r\.impact/.test(src) &&
      /blit\(-6, 1\.03, 0\.08, false\)/.test(src) && !/blit\(-19,/.test(src) &&
      !src.includes("brightness(0) invert(1)")),
      '两端旧动作仅保留短促弱残影，取消大幅整身重影');
    ok(/外层宽幅刀气/.test(cWeb) && /尾随速度线/.test(cWeb) && /刃尖亮点/.test(cWeb),
      '刀光升级为收尖月牙刃 + 尾随速度线 + 重招刃尖亮点');
    ok(/en\.hudDelayHp/.test(bWeb) && /f\.hudDelayHp/.test(bWeb) && /this\.hudDelayHp/.test(bWeb),
      '玩家与全部敌人血条共用延迟白条');
    const bundle16 = fs.readFileSync(path.join(ROOT, 'engine', 'rz-bundle.js'), 'utf8');
    ok(['const smears =', 'r.impact', '外层宽幅刀气', 'en.hudDelayHp', 'r.be + span * e'].every(k => bundle16.indexOf(k) >= 0),
      '小程序 bundle 已同步关键帧标定 / 防频闪 / 动态残影 / 敌人血条延迟');
    const trimWeb = fs.readFileSync(path.join(__dirname, '..', 'js', 'anim_trim.js'), 'utf8');
    const trimMP = fs.readFileSync(path.join(__dirname, 'mp-engine', 'src', 'anim_trim.js'), 'utf8');
    ok(trimWeb === trimMP, '两端 ANIM_TRIM 关键帧表完全一致');
  }

  // 16.5 敌人血条延迟白条逐帧回落（实际更新路径）
  {
    const b16 = mkBattle({ char: 'rin' });
    b16.state = 'fight'; b16.stateTimer = 0;
    const e16 = b16.enemies[0];
    e16.hudDelayHp = e16.hp;
    e16.hp = Math.max(1, e16.hp - 120);
    b16.update();
    ok(e16.hudDelayHp > e16.hp && e16.hudDelayHp < e16.maxHp,
      '敌人受击后延迟白条 ' + Math.round(e16.hudDelayHp) + ' 高于实际血量 ' + e16.hp + ' 并逐帧回落');
    let drawOK = true;
    try { b16.drawHUD(game.ctx, 60); } catch (err) { drawOK = false; console.error('drawHUD16', err); }
    ok(drawOK, '带敌人延迟血条的 HUD 绘制不抛错');
  }
}

// ================= 17) 回归加固：tryDraw 全角色/全状态/逐帧实调与 fr 源码断言 =================
{
  // 17.1 显式 mock canvas ctx（含 globalAlpha 等属性与状态栈，不靠 Proxy 吞掉未实现方法）
  const grad17 = { addColorStop() {} };
  function makeDrawCtx() {
    const stack = [];
    const stats = { drawImage: 0, fillRect: 0, stroke: 0, fill: 0 };
    const ctx = {
      canvas: { width: 1280, height: 720 },
      globalAlpha: 1, globalCompositeOperation: 'source-over', filter: 'none',
      lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', miterLimit: 10,
      shadowBlur: 0, shadowColor: 'rgba(0,0,0,0)', shadowOffsetX: 0, shadowOffsetY: 0,
      font: '10px sans-serif', textAlign: 'left', textBaseline: 'alphabetic',
      save() {
        stack.push({ globalAlpha: ctx.globalAlpha, globalCompositeOperation: ctx.globalCompositeOperation, filter: ctx.filter });
      },
      restore() {
        const s = stack.pop();
        if (s) { ctx.globalAlpha = s.globalAlpha; ctx.globalCompositeOperation = s.globalCompositeOperation; ctx.filter = s.filter; }
      },
      translate() {}, scale() {}, rotate() {}, beginPath() {}, arc() {}, moveTo() {}, lineTo() {}, closePath() {}, rect() {}, clearRect() {},
      drawImage() { stats.drawImage++; },
      fillRect() { stats.fillRect++; },
      stroke() { stats.stroke++; },
      fill() { stats.fill++; },
      createRadialGradient: () => grad17,
      createLinearGradient: () => grad17,
      measureText: () => ({ width: 12 }),
      fillText() {}, strokeText() {},
      _stats: stats
    };
    return ctx;
  }

  // 复用 Web 端既有 new Function('window', ...) 加载机制载入浏览器脚本
  class FakeImage17 {
    constructor() { this.complete = true; this.naturalWidth = 288; this.naturalHeight = 288; }
    set src(v) { this._src = v; }
    get src() { return this._src; }
  }
  const win17 = { RZ: {} };
  ['config', 'anim_meta', 'anim_loop', 'anim_trim', 'anim_render'].forEach(f => {
    new Function('window', 'RZ', 'Image', fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8'))(win17, win17.RZ, FakeImage17);
  });
  const chars17 = win17.RZ.ROSTER.map(c => c.id);
  const states17 = ['idle', 'run', 'attack', 'skill', 'ult', 'hit', 'stun', 'jump', 'down', 'ko', 'guard', 'crouch', 'win'];
  const actNames17 = ['light1', 'light2', 'heavy', 'skill1', 'ult', 'launcher', 'sweep', 'dive', 'throw', 'dashAttack'];
  ok(chars17.length === 8 && Object.keys(win17.RZ.ANIM_META).length === Object.keys(RZ.ANIM_META).length && Object.keys(RZ.ANIM_META).length >= 105,
    'Web 端加载全 8 名可选角色与 双端一致的动作图集元数据（' + chars17.join(',') + '）');

  function runTryDrawMatrix(Anim, tag) {
    const ctx = makeDrawCtx();
    let frames = 0, drawn = 0, startCleanFrames = 0, startSmearFrames = 0, err = null;
    for (let ci = 0; ci < chars17.length && !err; ci++) {
      for (let si = 0; si < states17.length && !err; si++) {
        const st = states17[si];
        for (let fr = 0; fr <= 40 && !err; fr++) {
          const nm = actNames17[(ci + si + fr) % actNames17.length];
          const f = {
            char: { id: chars17[ci] }, state: st, stateFrame: fr, uid: ci + 1,
            x: 560, y: RZ.GROUND_Y, vx: 8.5, vy: st === 'jump' ? -18 : 0,
            onGround: st !== 'jump', facing: 1, stunTimer: 24,
            guardFlash: fr % 5 === 0 ? 3 : 0, dashTimer: fr % 9 === 0 ? 4 : 0,
            landSquash: fr % 11 === 0 ? 5 : 0, spinT: st === 'hit' ? 12 : 0, spinAngle: fr * 0.09,
            currentAction: { name: nm, kind: 'dash_slash', startup: 6, active: 6, recovery: 12 }
          };
          const opt = { ghost: fr % 7 === 0, flash: fr % 11 === 0 };
          const geo = { drawH: 152, facing: 1, alpha: 1, ghost: false };
          const before = ctx._stats.drawImage;
          try {
            const r = Anim.tryDraw(ctx, f, fr * 0.5 + ci, opt, geo);
            frames++;
            if (r) drawn++;
            // 起手必须只绘制一次本体；不允许为准备姿势叠加整身重影。
            const c = Anim._select(f), pr = c && Anim._frame(f, c, fr * 0.5 + ci);
            if (r && pr && pr.phase === 'startup' && fr > 0 && !opt.ghost && !opt.flash) {
              if (ctx._stats.drawImage - before === 1) startCleanFrames++;
              else startSmearFrames++;
            }
          } catch (e) { err = tag + ' ' + chars17[ci] + '/' + st + '/fr=' + fr + ': ' + e.message; }
        }
      }
    }
    return { frames, drawn, startCleanFrames, startSmearFrames, drawImage: ctx._stats.drawImage, err };
  }
  const wr = runTryDrawMatrix(win17.RZ.Anim, 'web');
  ok(!wr.err && wr.frames === 8 * states17.length * 41 && wr.drawImage > 0,
    'Web 端 RZ.Anim.tryDraw 逐帧实调 ' + wr.frames + ' 帧零异常（drawImage ' + wr.drawImage + ' 次）' + (wr.err ? ' → ' + wr.err : ''));
  ok(wr.drawn >= wr.frames * 0.9 && wr.startCleanFrames > 80 && wr.startSmearFrames === 0,
    'Web 端实际走到绘制路径：返回 true ' + wr.drawn + '/' + wr.frames + '，起手单次绘制 ' + wr.startCleanFrames + ' 帧，异常重影 ' + wr.startSmearFrames);
  // bundle 的 _images 由小程序 createImage() 注入；逐帧实调前临时补齐已就绪的图集，结束后原样恢复
  const images17 = RZ.Anim._images;
  const savedImages17 = Object.assign({}, images17);
  const readyImg17 = { complete: true, naturalWidth: 176, naturalHeight: 176, src: 'mock' };
  Object.keys(RZ.ANIM_META).forEach(k => { images17[k] = readyImg17; });
  const mpr = runTryDrawMatrix(RZ.Anim, 'bundle');
  Object.keys(images17).forEach(k => { delete images17[k]; });
  Object.assign(images17, savedImages17);
  ok(!mpr.err && mpr.frames === 8 * states17.length * 41 && mpr.drawn >= mpr.frames * 0.9 && mpr.startCleanFrames > 80 && mpr.startSmearFrames === 0,
    '小程序 bundle RZ.Anim.tryDraw 同样 ' + mpr.frames + ' 帧零异常且实际绘制（true ' + mpr.drawn + '，drawImage ' + mpr.drawImage + '）' + (mpr.err ? ' → ' + mpr.err : ''));

  // 17.2 原起手残影崩溃分支已完全移除，Web 与小程序同样只在旧攻击有效帧叠影。
  const aWeb17 = fs.readFileSync(path.join(__dirname, '..', 'js', 'anim_render.js'), 'utf8');
  const aMP17 = fs.readFileSync(path.join(__dirname, 'mp-engine', 'src', 'anim_render.js'), 'utf8');
  const bundle17 = fs.readFileSync(path.join(ROOT, 'engine', 'rz-bundle.js'), 'utf8');
  const clean17 = src => src.includes("const smears = !m.authored && !ghost && !flash && r.phase === 'active'") &&
    src.includes("r.impact && !f.battle?.hitstop && f.state === 'attack'") &&
    !src.includes("r.phase === 'startup' && fr > 0");
  ok(clean17(aWeb17) && clean17(aMP17), '两端旧动作仅有效帧短残影，彻底移除起手重影分支');
  ok(clean17(bundle17), '小程序 rz-bundle.js 已同步清晰动作绘制路径');
}

// ---- 打完 5 关：走 1..5 全部关卡（顺带验证分包按关卡按需加载） ----
const PACK_MANIFEST = require(path.join(ROOT, 'utils', 'anim_packs.js'));
const curCharPacks = PACK_MANIFEST.byChar[RZ.ROSTER[game.charIdx].id] || [];
ok(curCharPacks.some(n => game.packsLoaded[n] || game.packsLoading[n] || packLog.indexOf(n) >= 0),
  '开局已请求当前角色动作分包 ' + curCharPacks.join(','));
const KILL = { dmg: 99999, hitstun: 8, kbX: 0, kbY: -2, type: 'attack', startup: 1, active: 1, recovery: 1, sfx: 'slash' };
let reached = [];
for (let st = 0; st < 5; st++) {
  const b = game.battle;
  skipDlg();
  let s = 0;
  for (; s < 6000; s++) {
    if (game.scene === 'clear' || game.scene === 'ending' || game.scene === 'defeat') break;
    if (b.state === 'fight') {
      b.enemies.forEach(e => { if (e.alive) { e.invuln = 0; try { b.applyHit(b.player, e, KILL); } catch (err) {} } });
    }
    game.step();
  }
  reached.push(game.scene + (game.scene === 'clear' ? ':' + page.data.clear.rank : ''));
  if (game.scene === 'defeat') break;
  if (game.scene === 'clear') {
    if (!(page.data.clear.score !== '0' && page.data.clear.story && page.data.clear.heal)) {
      ok(false, 'clear 数据不完整');
    }
    game.nextStage();
  }
}
ok(/^clear:(S|A|B|C),clear:(S|A|B|C),clear:(S|A|B|C),clear:(S|A|B|C),ending$/.test(reached.join(',')), '5 关通关流程: ' + reached.join(','));
ok(page.data.scene === 'ending', '最终进入 ending');
ok(page.data.ending.text.length > 40 && page.data.ending.best === page.data.ending.score, 'ending 文案/分数正确');
ok(store.rift_zero_save_v1 && store.rift_zero_save_v1.best > 0 && store.rift_zero_save_v1.clears === 1, '存档写入 best/clears');
ok(page.data.ending.char === RZ.ROSTER[2].name, 'ending.char 对应所选角色 ' + page.data.ending.char);

// ---- 再次挑战 → 战败 ----
game.tapAgain();
ok(page.data.scene === 'select', 'ending 再次挑战 → select');
game.tapGo();
skipDlg();
ok(page.data.scene === 'battle', '再次开始战斗');
const b2 = game.battle;
const e0 = b2.enemies.find(e => e.alive);
for (let i = 0; i < 3000 && game.scene === 'battle'; i++) {
  if (b2.state === 'fight' && game.scene === 'battle') {
    try { b2.applyHit(e0, b2.player, { dmg: 99999, hitstun: 20, kbX: 2, kbY: -2, type: 'attack', startup: 1, active: 1, recovery: 1, sfx: 'slash' }); } catch (err) {}
  }
  game.step();
}
ok(page.data.scene === 'defeat', '玩家被击倒 → scene=defeat（' + page.data.scene + '）');
ok(String(page.data.defeat.scoreLine).indexOf('本轮累计得分') === 0, 'defeat.scoreLine 文案');
game.retryStage();
skipDlg();
ok(page.data.scene === 'battle' && game.battle !== b2, '战败重试 → 新 Battle');
game.tapQuit();
ok(page.data.scene === 'select', '退出 → select');
game.tapSelectBack();
ok(page.data.scene === 'title' && page.data.title.best > 0, '返回标题且最高分刷新: ' + page.data.title.best);
game.toggleMute();
ok(page.data.muted === true, '静音切换 muted=true');
game.toggleMute();
ok(page.data.muted === false, '静音再切 muted=false');

// ---- 渲染一帧各场景（确保 draw 路径不抛错） ----
function tryRender(scene) {
  game.scene = scene;
  if (scene === 'pause') game.pausedT = 10;
  try { game.render(); return true; } catch (e) { console.error(scene, e); return false; }
}
['title', 'select', 'help', 'clear', 'defeat', 'ending'].forEach(sc => {
  ok(tryRender(sc), 'render ' + sc + ' 不抛错');
});
game.scene = 'battle';
if (!game.battle) game.startStage(0);
ok(tryRender('battle'), 'render battle + controls 不抛错');
ok(tryRender('pause'), 'render pause 不抛错');

// ---- 分包清单一致性 ----
const PACKS = require(path.join(ROOT, 'utils', 'anim_packs.js'));
const appJson = JSON.parse(require('fs').readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
const subNames = (appJson.subPackages || []).map(s => s.name);
ok(PACKS.packs.every(n => subNames.indexOf(n) >= 0), 'app.json subPackages 覆盖 packs 清单: ' + subNames.join(','));
ok(Object.keys(RZ.Anim._images).length > 0, '首关动作图集已预载: ' + Object.keys(RZ.Anim._images).length + ' 条');

// 自由对战与横屏安全区
wx.getWindowInfo = () => ({ screenWidth: 844, screenHeight: 390, safeArea: { left: 47, right: 797, top: 0, bottom: 369 } });
wx.getMenuButtonBoundingClientRect = () => ({ left: 733, bottom: 38 });
game.resize(844, 390);
ok(game.layout.frameT >= 38 && game.layout.frameT + game.layout.frameH <= 369, '避开胶囊和底部手势区');
game.openDuel();
game.chooseDuel(0, -1);
game.chooseDuel(2, 4);
game.startDuel();
ok(game.battle.duel.picks[0] === 7 && game.stageIdx === 4 && tryRender('battle'), '自由对战选人和场地');
const L = game.layout;
const evt = (x,y) => ({changedTouches:[{identifier:33,x:(x*L.scale+L.offX)*844/L.bw,y:(y*L.scale+L.offY)*390/L.bh}]});
game.togglePause();
game.controls.edit(true);
ok(page.data.editing && game.paused && tryRender('pause'), '微信安全区内打开触控布局，战斗保持暂停');
const beforeEdit = game.battle.time;
game.touchStart(evt(490,332));
game.touchMove(evt(263,332));
game.touchEnd(evt(263,332));
game.touchStart(evt(1150,68));
game.touchEnd(evt(1150,68));
ok(!page.data.editing && game.battle.time === beforeEdit && JSON.parse(store['rz.touch.v1']).opacity===40,
  '触控滑条保存到微信本机，不推进战斗');
game.togglePause();
game.touchStart(evt(100,500));
game.touchMove(evt(180,500));
stepN(81);
ok(RZ.Input.down('right'), '开局保留摇杆方向');
game.onHide();
ok(page.data.pause.duel && !RZ.Input.down('right'), '切后台自动暂停并释放摇杆');
game.tapRetryPause();
for (let i=0;i<2;i++) {
  stepN(80);
  game.battle.remaining = 1;
  game.battle.enemies[0].hp -= 10;
  stepN(106);
}
ok(game.scene === 'duel' && page.data.vs.result.includes('2 : 0'), '两胜后返回自由对战');
game.startDuel();
game.togglePause();
game.tapQuit();
ok(game.scene === 'duel' && !game.battle, '暂停退出回到自由对战');
delete wx.getWindowInfo;
delete wx.getMenuButtonBoundingClientRect;

// ---- 异步分包加载 / 失败降级 / 重试（独立控制器） ----
function report() {
  console.log(out.join('\n'));
  console.log('---');
  const fails = out.filter(l => l.indexOf('FAIL') === 0).length;
  console.log(fails ? (fails + ' FAILED') : 'ALL PASS (' + out.length + ')');
  process.exit(fails ? 1 : 0);
}

packState.delay = 20;
// 玩家选 rengai；首关敌人 wisp + shade。按角色分包后：玩家包应成功，敌人包应失败并回退静态造型
const RG_PACKS = PACK_MANIFEST.byChar.rengai || [];
const FAIL_PACKS = ['wisp', 'shade'].map(ch => (PACK_MANIFEST.byChar[ch] || [])[0]).filter(Boolean);
packState.fail = {};
FAIL_PACKS.forEach(n => { packState.fail[n] = true; });
const page2 = { data: {}, setData(patch) { Object.assign(this.data, patch); } };
const canvas2 = makeCanvas();
const game2 = createGame(page2, RZ);
game2.attach(canvas2, 1280, 720);
game2.running = false;
game2.tapStart();
game2.pickChar(1);           // rengai → p_rengai
game2.pickDiff(0);
game2.tapGo();               // 不等待分包，立即开局
ok(page2.data.scene === 'battle' && !!game2.battle, '分包未就绪时开局不被阻塞');
ok(RG_PACKS.every(n => game2.packsLoaded[n] !== true), '分包异步：开局瞬间尚未标记已加载');
ok(Object.keys(RZ.Anim._images).length === 0, '分包未就绪时不提前创建图集图片');

setTimeout(() => {
  ok(RG_PACKS.every(n => game2.packsLoaded[n] === true), '玩家分包加载成功: ' + RG_PACKS.join(','));
  ok(FAIL_PACKS.every(n => !!game2.packsFailed[n]), '敌人分包失败被记录: ' + FAIL_PACKS.join(','));
  ok(page2.data.scene === 'battle' && !!game2.battle, '分包失败后战斗照常进行（回退静态造型）');
  ok(tryRender2(game2) === true, '分包失败时渲染不抛错');
  ok(Object.keys(RZ.Anim._images).length > 0, '分包回调后已预载成功的图集: ' + Object.keys(RZ.Anim._images).length + ' 条');

  // 恢复网络后重试：清失败缓存 → 重新拉取 → 动画到位
  packState.fail = {};
  game2.retryStage();
  setTimeout(() => {
    ok(FAIL_PACKS.every(n => game2.packsLoaded[n] === true), '重试后敌人分包补齐: ' + FAIL_PACKS.join(','));
    ok(FAIL_PACKS.every(n => game2.packsFailed[n] === undefined), '重试成功后清除失败标记');
    ok(page2.data.scene === 'battle', '重试后仍在战斗场景');
    previewHostTest();
    game2.destroy();
    report();
  }, 60);
}, 60);

/* ---- 预览宿主（WorkBuddy H5 预览）兜底回归 ----
   预览把 WXML 编成 DOM 运行：没有 wx.createSelectorQuery，但 <canvas id="game"> 仍在 DOM 里。
   页面必须不抛错（之前报「页面生命周期未能完整模拟：wx.createSelectorQuery is not a function」），
   并且取到 DOM canvas、补齐接口后能正常跑完整流程。 */
function previewHostTest() {
  const pagePath = path.join(ROOT, 'pages', 'game', 'game.js');
  const src = fs.readFileSync(pagePath, 'utf8');
  ok(src.split('\n').every(l => l.indexOf('wx.createSelectorQuery(') < 0 || l.indexOf("typeof wx.createSelectorQuery === 'function'") >= 0),
    '页面不裸调 wx.createSelectorQuery()（先判 typeof）');
  ok(/this\.createSelectorQuery/.test(src) && /findDomCanvas/.test(src), '页面先用 this.createSelectorQuery，并带 DOM canvas 兜底');
  ok(/preview-page/.test(fs.readFileSync(path.join(ROOT, 'pages', 'game', 'game.wxml'), 'utf8')), 'WXML 根节点带 preview-page 预览类');
  ok(/width="\{\{cvW\}\}"\s+height="\{\{cvH\}\}"/.test(fs.readFileSync(path.join(ROOT, 'pages', 'game', 'game.wxml'), 'utf8')) &&
    /cvW:\s*bw/.test(fs.readFileSync(path.join(ROOT, 'utils', 'mp-game.js'), 'utf8')),
    '画布位图尺寸绑定进模板数据（预览重渲染不会清掉 canvas 分辨率）');

  const saved = { window: global.window, document: global.document, location: global.location, Page: global.Page };
  const listeners = {};
  let drawCalls = 0;
  const baseCtx = makeCtx();
  const ctx = new Proxy(baseCtx, {
    get(t, k) {
      if (k === 'fillRect' || k === 'drawImage' || k === 'fillText' || k === 'stroke') {
        return function () { drawCalls++; };
      }
      return t[k] !== undefined ? t[k] : function () { return undefined; };
    },
    set(t, k, v) { t[k] = v; return true; }
  });
  const domCanvas = {
    tagName: 'CANVAS', width: 300, height: 150,
    getContext() { return ctx; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 1000, height: 700 }; },
    addEventListener() {}, removeEventListener() {}
  };
  class FakeImage {
    constructor() { this.width = 0; this.height = 0; this._src = ''; this.onload = null; this.onerror = null; }
    set src(v) { this._src = v; this.width = 64; this.height = 64; if (typeof this.onload === 'function') this.onload(); }
    get src() { return this._src; }
  }
  let pageDef = null;
  global.Page = (def) => { pageDef = def; };
  global.location = { pathname: '/preview/tok123/pages/game/game' };
  global.document = { querySelector(sel) { return sel === '#game' ? domCanvas : null; } };
  global.window = {
    Image: FakeImage,
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener() {},
    requestAnimationFrame(cb) { return setTimeout(() => cb(Date.now()), 16); },
    cancelAnimationFrame(id) { clearTimeout(id); }
  };

  let readyErr = null;
  try {
    delete require.cache[require.resolve(pagePath)];
    require(pagePath);
    const inst = Object.assign({}, pageDef);
    inst.data = JSON.parse(JSON.stringify(pageDef.data));
    inst.setData = function (p) { Object.assign(this.data, p); };
    inst.onLoad && inst.onLoad();
    inst.onReady && inst.onReady();
    ok(!!pageDef && inst._game && inst._game.canvas === domCanvas, '预览宿主：onReady 不依赖 selectorQuery 也能拿到 DOM canvas');
    ok(inst.data.preview === true, '预览宿主：data.preview=true（根容器切到 preview-page）');
    ok(domCanvas.width === 1280 * RZ.Perf.scale && domCanvas.height >= 700 * RZ.Perf.scale, '预览宿主：canvas 位图按视口尺寸设置 (' + domCanvas.width + 'x' + domCanvas.height + ')');
    ok(typeof domCanvas.createImage === 'function' && typeof domCanvas.requestAnimationFrame === 'function', '预览宿主：补齐 createImage / requestAnimationFrame');
    ok(RZ.__abs('assets/bg_street.webp') === '/preview/tok123/assets/bg_street.webp', '预览宿主：资源路径带 /preview/<token> 前缀');
    inst._game.running = false;
    if (inst._game.raf) { try { domCanvas.cancelAnimationFrame(inst._game.raf); } catch (e) {} }
    inst._game.tapStart();
    inst._game.tapGo();
    ok(inst.data.scene === 'battle' && !!inst._game.battle, '预览宿主：可选人并进入战斗');
    drawCalls = 0;
    inst._game.render();
    ok(drawCalls > 0, '预览宿主：render 实际向 canvas 绘制（' + drawCalls + ' 次调用）');
    ok(listeners.keydown && listeners.keydown.length > 0 && listeners.keyup && listeners.keyup.length > 0, '预览宿主：已绑定键盘监听');
    RZ.Input.clear();
    listeners.keydown[0]({ code: 'KeyD', preventDefault() {}, ctrlKey: false, metaKey: false, altKey: false });
    ok(RZ.Input.down('right') === true, '预览键盘：D → Input.down(right)');
    listeners.keyup[0]({ code: 'KeyD' });
    ok(RZ.Input.down('right') === false, '预览键盘：抬起后 right=false');
    listeners.keydown[0]({ code: 'Escape', preventDefault() {} });
    ok(inst.data.scene === 'pause', '预览键盘：Esc → 暂停菜单');
    inst.onUnload && inst.onUnload();
  } catch (e) {
    readyErr = e;
    ok(false, '预览宿主流程不抛错: ' + (e && e.stack || e));
  }
  global.window = saved.window;
  global.document = saved.document;
  global.location = saved.location;
  global.Page = saved.Page;
  try { delete require.cache[require.resolve(pagePath)]; } catch (e) {}
}

function tryRender2(g) {
  try { g.render(); return true; } catch (e) { console.error(e); return false; }
}
