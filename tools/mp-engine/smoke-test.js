#!/usr/bin/env node
/* ============================================================
   tools/mp-engine/smoke-test.js — 在 Node 中加载 rz-bundle.js 的最小冒烟测试
   用法：node tools/mp-engine/smoke-test.js
   用假 wx / 假 canvas 载入 bundle，检查导出、懒加载、分包路径与 Battle 构造/更新/绘制。
   ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');

/* ---------------- 假 wx（内存 storage，不提供 createWebAudioContext） ---------------- */
const storage = {};
global.wx = {
  getStorageSync: (k) => (Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : ''),
  setStorageSync: (k, v) => { storage[k] = v; },
  removeStorageSync: (k) => { delete storage[k]; },
  clearStorageSync: () => { Object.keys(storage).forEach((k) => delete storage[k]); }
};

/* ---------------- 假 2D 上下文（任意方法 no-op） ---------------- */
const GRADIENT = { addColorStop() {} };

function makeCtx() {
  const base = {
    canvas: { width: 1280, height: 720 },
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    miterLimit: 10,
    shadowBlur: 0,
    shadowColor: 'rgba(0,0,0,0)',
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    font: '10px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    fillStyle: '#000',
    strokeStyle: '#000',
    filter: 'none'
  };
  return new Proxy(base, {
    get(t, prop) {
      if (typeof prop === 'symbol') return t[prop];
      if (Object.prototype.hasOwnProperty.call(t, prop)) return t[prop];
      if (prop === 'measureText') return () => ({ width: 12 });
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => GRADIENT;
      if (prop === 'createPattern') return () => ({});
      if (prop === 'getImageData' || prop === 'createImageData') return () => ({ data: new Uint8ClampedArray(4) });
      if (prop === 'isPointInPath' || prop === 'isPointInStroke') return () => false;
      return function () { return undefined; };
    },
    set(t, prop, v) { t[prop] = v; return true; }
  });
}

/* ---------------- 假主 canvas ---------------- */
const ctx = makeCtx();
const imageRequests = [];
const fakeCanvas = {
  width: 1280,
  height: 720,
  createImage() { return { width: 0, height: 0, _src: '', get src(){return this._src}, set src(v){this._src=v;imageRequests.push(v)}, onload: null, onerror: null }; },
  getContext(type) { return type === '2d' ? ctx : null; }
};

/* ---------------- 载入 bundle ---------------- */
const MP_ROOT = path.join(__dirname, '..', '..', 'miniprogram');
const bundlePath = path.join(MP_ROOT, 'engine', 'rz-bundle.js');
assert.ok(fs.existsSync(bundlePath), '缺少 rz-bundle.js，请先运行 node tools/mp-engine/build.js');
const bundleBytes = fs.statSync(bundlePath).size;
const RZ = require(bundlePath);

/* ---------------- 导出检查 ---------------- */
assert.strictEqual(RZ.MP, true, 'RZ.MP 应为 true');
assert.strictEqual(typeof RZ.__mp.init, 'function', 'RZ.__mp.init 应为函数');
assert.strictEqual(typeof RZ.__abs, 'function', 'RZ.__abs 应为函数');
assert.strictEqual(RZ.__abs('assets/anim/rin_idle.webp'), '/assets/anim/rin_idle.webp');
assert.strictEqual(RZ.__abs('/assets/a.webp?v=123'), '/assets/a.webp');
assert.strictEqual(RZ.__abs('https://x/y.webp?v=1'), 'https://x/y.webp');
assert.strictEqual(RZ.__abs('wxfile://tmp/a.webp'), 'wxfile://tmp/a.webp');
assert.strictEqual(RZ.__abs('data:image/png;base64,xx'), 'data:image/png;base64,xx');

assert.strictEqual(typeof RZ.Anim.preload, 'function', 'RZ.Anim.preload 应为函数');
assert.strictEqual(typeof RZ.Anim.tryDraw, 'function', 'RZ.Anim.tryDraw 应为函数');
assert.strictEqual(typeof RZ.Input.virtual, 'function', 'RZ.Input.virtual 应为函数');
assert.strictEqual(typeof RZ.Assets.load, 'function', 'RZ.Assets.load 应为函数');
assert.strictEqual(typeof RZ.Battle, 'function', 'RZ.Battle 应为构造函数');
assert.strictEqual(typeof RZ.Fighter, 'function', 'RZ.Fighter 应为构造函数');
assert.strictEqual(typeof RZ.Audio.play, 'function', 'RZ.Audio.play 应为函数');
assert.ok(Array.isArray(RZ.DIFFICULTIES) && RZ.DIFFICULTIES[1], 'RZ.DIFFICULTIES[1] 应存在');

const metaCount = Object.keys(RZ.ANIM_META || {}).length;
assert.ok(metaCount >= 54, 'RZ.ANIM_META 条目数应 >= 54，实际 ' + metaCount);

/* ---------------- 初始化与懒加载 ---------------- */
RZ.__mp.init(fakeCanvas);
assert.deepStrictEqual(Object.keys(RZ.Anim._images), [], '模块加载时不应预载任何图集');

const rinMetaKeys = Object.keys(RZ.ANIM_META).filter((k) => k.indexOf('rin_') === 0);
RZ.Anim.preload(['rin']);
let clipKeys = Object.keys(RZ.Anim._images);
const warmRin = rinMetaKeys.filter(k=>['rin_idle','rin_atk','rin_heavy','rin_launcher'].includes(k)||RZ.ANIM_META[k].authored).sort();
assert.deepStrictEqual(clipKeys.sort(), warmRin, '只预热待机、紧凑独立动作和凛的三套连击源');
for (const key of rinMetaKeys) RZ.Anim.clip('rin', key.slice(4));
clipKeys = Object.keys(RZ.Anim._images);
assert.deepStrictEqual(clipKeys.sort(), rinMetaKeys.sort(), '请求后可加载全部凛的图集');
assert.ok(clipKeys.every((k) => k.indexOf('rin_') === 0), 'preload([rin]) 后只应有 rin_ 前缀图集');
const packManifest = require(path.join(MP_ROOT, 'utils', 'anim_packs.js'));
assert.ok(clipKeys.every((k) => /^\/packs\/[a-z0-9_]+\/anim\/[a-zA-Z0-9_]+\.webp$/.test(RZ.Anim._images[k].src)),
  '图集 src 应为 /packs/<分包>/anim/xxx.webp 的包内绝对路径且不带查询串');
assert.deepStrictEqual([...new Set(clipKeys.map((k) => RZ.Anim._images[k].src.split('/')[2]))].sort(),
  (packManifest.byChar.rin || []).slice().sort(),
  'rin 图集所在分包应与 byChar.rin 一致: ' + (packManifest.byChar.rin || []).join(','));
// 每个图集的 src 必须与 utils/anim_packs.js 的 byChar 清单一致（按角色需要的分包都存在）
Object.keys(packManifest.byChar).forEach((ch) => {
  const need = packManifest.byChar[ch];
  Object.keys(RZ.ANIM_META).filter((k) => k.indexOf(ch + '_') === 0).forEach((k) => {
    const pk = RZ.ANIM_META[k].src.split('/')[1];
    assert.ok(need.indexOf(pk) >= 0, ch + ' 的图集 ' + k + ' 在 ' + pk + '，但 byChar 清单未包含该分包');
    assert.ok(fs.existsSync(path.join(MP_ROOT, RZ.ANIM_META[k].src)), '分包内缺少文件 ' + RZ.ANIM_META[k].src);
  });
});

RZ.Anim.preload([]);
assert.deepStrictEqual(Object.keys(RZ.Anim._images), [], 'preload([]) 应释放全部图集');
// 小程序端：图集只能由 preload 创建；未预载时 clip() 返回 null（不误建失败图片，由 chibi 回退）
assert.strictEqual(RZ.Anim.clip('rin', 'idle'), null, '未 preload 时 clip() 应返回 null');
assert.deepStrictEqual(Object.keys(RZ.Anim._images), [], 'clip() 不应在小程序端懒建图片');

imageRequests.length=0;
RZ.Anim.preload(['rin', 'zero', 'shade', 'forge', 'moon', 'abyss']);
const rzKeys = Object.keys(RZ.Anim._images);
const requestedKeys = [...warmRin,'zero_idle','zero_atk','zero_heavy','zero_skill1','zero_skill2','zero_skill3','zero_ult','shade_idle','shade_atk','shade_heavy','shade_skill1','shade_skill2','shade_skill3','shade_ult','forge_idle','forge_skill1','forge_skill2','forge_skill3','forge_ult','forge_light1','forge_light2','forge_light3','forge_heavy','moon_idle','moon_skill1','moon_skill2','moon_skill3','moon_ult','moon_light1','moon_light2','moon_light3','abyss_idle','abyss_skill1','abyss_skill2','abyss_skill3','abyss_ult','abyss_light1','abyss_light2','abyss_light3'].sort();
assert.deepStrictEqual(imageRequests.map(src=>path.basename(src,'.webp')).sort(),requestedKeys,'所有预热请求都发出');
assert(rzKeys.every(k=>requestedKeys.includes(k)), '缓存只保留预期角色动作');
const decoded=rzKeys.reduce((a,k)=>{const m=RZ.ANIM_META[k];return a+m.fw*m.fh*m.cols*m.rows*4},0);
assert(decoded<=RZ.Perf.cacheLimit,'多角色预热超预算时必须淘汰旧图集');
RZ.Anim.clip('rin','run');
RZ.Anim.preload(['rin']);
assert.deepStrictEqual(Object.keys(RZ.Anim._images).sort(), [...warmRin,'rin_run'].sort(), '保留已使用的动作，释放离场角色');

// 静态资源加载（假 Image 不触发 onload，不等待回调）
RZ.Assets.load(() => {});

/* ---------------- 输入接口 ---------------- */
RZ.Input.clear();
RZ.Input.endFrame();
RZ.Input.virtual('light', true);
assert.strictEqual(RZ.Input.down('light'), true, 'virtual on 后 down 应为 true');
assert.strictEqual(RZ.Input.pressed('light'), true, 'virtual on 应产生按下沿');
assert.strictEqual(RZ.Input.buffered('light'), true, 'virtual on 应写入输入缓冲');
RZ.Input.endFrame();
assert.strictEqual(RZ.Input.pressed('light'), false, 'endFrame 后按下沿应清除');
assert.strictEqual(RZ.Input.down('light'), true, 'endFrame 后按住状态应保留');
RZ.Input.virtual('light', false);
assert.strictEqual(RZ.Input.down('light'), false, 'virtual off 后 down 应为 false');
RZ.Input.virtual('guard', true);
RZ.Input.clear();
assert.strictEqual(RZ.Input.down('guard'), false, 'clear 应清空虚拟按下状态');
assert.strictEqual(RZ.Input.buffered('guard'), false, 'clear 应清空输入缓冲');

/* ---------------- Battle 构造 / 更新 / 绘制 ---------------- */
const battle = new RZ.Battle({}, 'rin', 0, RZ.DIFFICULTIES[1], 1, 0);
for (let i = 0; i < 180; i++) {
  RZ.Input.endFrame();
  battle.update();
}
battle.draw(ctx, 0);
assert.strictEqual(typeof battle.drawHUD, 'function');
battle.drawHUD(ctx, 0);

/* ---------------- 全角色按需加载 ---------------- */
RZ.Anim.preload();
const allKeys = Object.keys(RZ.ANIM_META);
for (const key of allKeys) {
  const [id, ...act] = key.split('_');
  RZ.Anim.clip(id, act.join('_'));
  assert.ok(RZ.Anim._images[key], '请求后应有 ' + key);
}
assert.ok(Object.keys(RZ.Anim._images).length < metaCount, '缓存不驻留所有图集');

/* ---------------- 汇总输出 ---------------- */
console.log('[smoke-test] OK');
console.log('  RZ.ANIM_META 条目: ' + metaCount);
console.log('  已验证按需加载图集: ' + allKeys.length + '（懒加载 rin: ' + rinMetaKeys.length + '）');
console.log('  RZ.CHIBI_META 角色: ' + Object.keys(RZ.CHIBI_META || {}).length);
console.log('  RZ.ROSTER / STAGES: ' + (RZ.ROSTER || []).length + ' / ' + (RZ.STAGES || []).length);
console.log('  Battle 状态: ' + battle.state + '，帧数 time=' + battle.time + '，敌人=' + battle.enemies.length);
console.log('  rz-bundle.js 体积: ' + bundleBytes + ' 字节 (' + (bundleBytes / 1024).toFixed(1) + ' KB)');
