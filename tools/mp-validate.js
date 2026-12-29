/* 小程序工程静态自检：配置 / 引用 / 数据绑定 / 分包体积 / 资源完整性 */
const fs = require('fs');
const path = require('path');
const ROOT = process.env.RZ_MP_ROOT || path.join(__dirname, '..', 'miniprogram');
const problems = [];
const warns = [];
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }
function exists(p) { return fs.existsSync(path.join(ROOT, p)); }

// 1. JSON
['app.json', 'project.config.json', 'sitemap.json', 'pages/game/game.json', 'package.json'].forEach(f => {
  if (!exists(f)) { problems.push('缺少 ' + f); return; }
  try { JSON.parse(read(f)); } catch (e) { problems.push('JSON 非法 ' + f + ': ' + e.message); }
});
const app = JSON.parse(read('app.json'));
const pc = JSON.parse(read('project.config.json'));
if (!Array.isArray(app.pages) || !app.pages.length) problems.push('app.json pages 为空');
if (!app.lazyCodeLoading) problems.push('app.json 缺少 lazyCodeLoading');
if (pc.miniprogramRoot !== './') problems.push('miniprogramRoot 应为 ./');
if ('libVersion' in pc) problems.push('project.config.json 不应写 libVersion');
if ("libVersion" in (pc.setting || {})) warns.push('setting 里存在 libVersion，确认平台允许');

// 2. 页面文件
app.pages.forEach(p => ['wxml', 'js', 'json', 'wxss'].forEach(ext => {
  if (!exists(p + '.' + ext)) problems.push('页面文件缺失 ' + p + '.' + ext);
}));

// 3. WXML 检查
const wxmlPath = 'pages/game/game.wxml';
const wxml = read(wxmlPath);
const pageJs = read('pages/game/game.js');
['div', 'span', 'button', 'p', 'h1', 'h2', 'img'].forEach(tag => {
  const re = new RegExp('<' + tag + '[\\s>]');
  if (re.test(wxml)) problems.push('WXML 出现 HTML 标签 <' + tag + '>');
});
if (!/<canvas[^>]*type="2d"[^>]*id="game"/.test(wxml)) problems.push('WXML 缺少 <canvas type="2d" id="game">');
// bindtap 方法都存在
const handlers = new Set();
let m; const reH = /bind(?:tap|touchstart|touchmove|touchend|touchcancel)="([A-Za-z0-9_]+)"/g;
while ((m = reH.exec(wxml))) {
  handlers.add(m[1]);
  if (!new RegExp('\\b' + m[1] + '\\s*\\(').test(pageJs)) problems.push('WXML 绑定的事件处理函数未在页面 JS 定义: ' + m[1]);
}
// wx:for 必须有 wx:key
const forTags = wxml.match(/<[^>]*wx:for=[^>]*>/g) || [];
forTags.forEach(tag => { if (!/wx:key=/.test(tag)) problems.push('wx:for 缺少 wx:key: ' + tag.slice(0, 90)); });
// 禁止的表达式
if (/\{\{[^}]*\?\./.test(wxml)) problems.push('WXML 表达式使用了 ?.');
if (/\{\{[^}]*\?\?/.test(wxml)) problems.push('WXML 表达式使用了 ??');
if (/wx:for="\{\{[^}]*\.(map|filter|slice|concat)\(/.test(wxml)) problems.push('WXML 表达式含函数调用');
// 关键绑定字段
['scene', 'ready', 'em', 'frameL', 'frameT', 'frameW', 'frameH', 'muted', 'title.best', 'title.clears', 'assistOpen', 'detailsOpen',
  'roster', 'diffs', 'sel.name', 'sel.passiveDesc', 'sel.assistName', 'sel.stats', 'sel.skills', 'sel.charIdx', 'sel.diffIdx',
  'pause.stage', 'clear.rank', 'clear.score', 'clear.story', 'clear.heal', 'defeat.stage', 'defeat.scoreLine',
  'ending.text', 'ending.score', 'ending.meta'].forEach(k => {
  if (wxml.indexOf('{{' + k) < 0 && wxml.indexOf(k) < 0) warns.push('WXML 未使用字段 ' + k);
});

// 4. WXSS 检查
const wxss = read('pages/game/game.wxss');
if (/background(?:-image)?\s*:[^;]*url\(\s*['"]?\/?(assets|pages|images)/.test(wxss)) problems.push('WXSS 用 url() 引用了本地图片');
['.mp-root', '.game-canvas', '.frame'].forEach(sel => { if (wxss.indexOf(sel) < 0) problems.push('WXSS 缺少选择器 ' + sel); });
if (!/pointer-events\s*:\s*none/.test(wxss)) problems.push('WXSS 未给 .frame 设置 pointer-events: none（战斗时覆盖层会拦截画布触摸）');
if (!/\.frame\s*\{[^}]*pointer-events\s*:\s*none/.test(wxss)) problems.push('.frame 缺少 pointer-events: none（战斗时触摸无法穿透到 canvas）');
if (!/\.screen\s*\{[^}]*pointer-events\s*:\s*auto/.test(wxss)) warns.push('.screen 未显式恢复 pointer-events: auto（菜单点击可能失效）');

// 5. 资源与元数据
const bundle = read('engine/rz-bundle.js');
if (bundle.length < 100000) problems.push('rz-bundle.js 异常小');
if (bundle.indexOf("require(") >= 0) problems.push('rz-bundle.js 含 require 调用，可能不是自包含 bundle');
// 引擎目录只应保留打包产物（源码/构建脚本在 tools/mp-engine，避免主包重复计入 ~370KB 源码）
const engineExtra = fs.readdirSync(path.join(ROOT, 'engine')).filter(n => n !== 'rz-bundle.js');
if (engineExtra.length) problems.push('miniprogram/engine 内存在非产物文件（应仅 rz-bundle.js）: ' + engineExtra.join(', '));
['assets/title_key.webp', 'assets/bg_street.webp', 'assets/bg_apex.webp', 'assets/bg_moon.webp', 'assets/bg_bell.webp',
  'assets/bg_forge.webp',
  'assets/chibi_rin.webp'].forEach(f => {
  if (!exists(f)) problems.push('资源缺失 ' + f);
});
const ignored = new Set(pc.packOptions.ignore.filter(x => x.type === 'file').map(x => x.value));
const declared = require(path.join(ROOT,'engine','rz-bundle.js')).Assets.PATHS;
for (const f of Object.values(declared)) {
  if (ignored.has(f) || !exists(f)) problems.push('引擎引用的图片未打包 ' + f);
}
if (pc.appid === 'touristappid') warns.push('游客 AppID，仅供开发预览');
if (read('app.js').includes('__WORKBUDDY_APPLICATION_ID__')) problems.push('残留统计占位符');
// 5b. 分包注册与占位页
const subPackages = Array.isArray(app.subPackages) ? app.subPackages : [];
const packDirs = exists('packs') ? fs.readdirSync(path.join(ROOT, 'packs')).filter(n => fs.statSync(path.join(ROOT, 'packs', n)).isDirectory()) : [];
if (!subPackages.length) problems.push('app.json 缺少 subPackages（动作图集分包 packs/p_<角色>）');
const subNames = {};
subPackages.forEach(sp => {
  if (!sp.root || !sp.name || !Array.isArray(sp.pages) || !sp.pages.length) { problems.push('subPackages 条目字段不全: ' + JSON.stringify(sp)); return; }
  subNames[sp.name] = sp.root;
  if (!exists(sp.root + '/ready.js')) problems.push('缺少分包异步入口 ' + sp.root);
  sp.pages.forEach(pg => {
    ['js', 'wxml', 'json', 'wxss'].forEach(ext => {
      if (!exists(sp.root + '/' + pg + '.' + ext)) problems.push('分包页面文件缺失 ' + sp.root + '/' + pg + '.' + ext);
    });
  });
  if (!exists(sp.root)) problems.push('分包目录不存在 ' + sp.root);
  if (sp.root.indexOf('..') >= 0 || sp.root.indexOf('/') === 0) problems.push('分包 root 不能越出主包目录或使用绝对路径: ' + sp.root);
});
packDirs.forEach(d => { if (Object.values(subNames).indexOf('packs/' + d) < 0) problems.push('packs/' + d + ' 未在 app.json subPackages 注册'); });
// 5c. 分包清单（utils/anim_packs.js）与 anim_meta 一致性
let packManifest = null;
try { packManifest = require(path.join(ROOT, 'utils', 'anim_packs.js')); } catch (e) { problems.push('无法加载 utils/anim_packs.js: ' + e.message); }
const metaSrc = fs.readFileSync(path.join(__dirname, 'mp-engine', 'src', 'anim_meta.js'), 'utf8');
const metaPairs = [...metaSrc.matchAll(/"src":\s*"([^"]+)"/g)].map(x => x[1]);
const srcMetaSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'anim_meta.js'), 'utf8');
const srcMetaCount = (srcMetaSrc.match(/"src":\s*"assets\/anim\/[a-zA-Z0-9_]+\.webp"/g) || []).length;
if (metaPairs.length < 54 || metaPairs.length !== srcMetaCount) {
  problems.push('anim_meta 条目数 = ' + metaPairs.length + '（js/anim_meta.js 为 ' + srcMetaCount + '，至少 54）');
}
let missing = metaPairs.filter(s => !exists(s));
if (missing.length) problems.push('anim_meta 引用了不存在的图集: ' + missing.slice(0, 5).join(','));
if (!/"fw":\s*176,\s*"fh":\s*176/.test(metaSrc)) problems.push('anim_meta 的 fw/fh 应为 176（与压缩后的图集尺寸一致）');
if (packManifest) {
  (packManifest.packs || []).forEach(n => {
    if (!subNames[n]) problems.push('anim_packs 中的分包 ' + n + ' 未在 app.json 注册');
    else if (subNames[n] !== 'packs/' + n) problems.push('分包 ' + n + ' 的 root 应为 packs/' + n + '（当前 ' + subNames[n] + '）');
  });
  // 每个图集所在分包必须被它所属角色的 byChar 覆盖
  const keyOf = (src) => src.split('/').pop().replace(/\.webp$/, '');
  const srcOfKey = {};
  metaPairs.forEach(s => { srcOfKey[keyOf(s)] = s; });
  Object.keys(packManifest.byChar || {}).forEach(ch => {
    const need = packManifest.byChar[ch];
    Object.keys(srcOfKey).filter(k => k.indexOf(ch + '_') === 0).forEach(k => {
      const pk = srcOfKey[k].split('/')[1];
      if (need.indexOf(pk) < 0) problems.push('byChar[' + ch + '] 缺少图集 ' + k + ' 所在分包 ' + pk);
    });
    need.forEach(pk => {
      if (metaPairs.some(s => s.split('/')[1] === pk && keyOf(s).indexOf(ch + '_') === 0)) return;
      problems.push('byChar[' + ch + '] 列出的 ' + pk + ' 并不含该角色图集（多余分包）');
    });
  });
  // 分包内不应有未被 anim_meta 引用的孤儿图集
  packDirs.forEach(d => {
    const ad = path.join(ROOT, 'packs', d, 'anim');
    if (!fs.existsSync(ad)) { problems.push('packs/' + d + '/anim 目录不存在'); return; }
    fs.readdirSync(ad).forEach(fn => {
      const rel = 'packs/' + d + '/anim/' + fn;
      if (metaPairs.indexOf(rel) < 0) problems.push('分包内存在未引用的孤儿图集 ' + rel);
    });
  });
  // 主包中不应残留旧的 assets/anim 图集
  if (fs.existsSync(path.join(ROOT, 'assets', 'anim'))) problems.push('主包内仍残留 assets/anim（应由分包承载）');
}

// 6. 体积统计（小程序计算代码包时包含 miniprogram 下除 node_modules 以外的文件）
function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.workbuddy') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push({ p, rel: path.relative(ROOT, p).replace(/\\/g, '/'), size: fs.statSync(p).size });
  }
  return out;
}
const files = walk(ROOT, []).filter(f => !ignored.has(f.rel));
const LIMIT_MAIN = 2 * 1024 * 1024, LIMIT_TOTAL = 20 * 1024 * 1024;
const KB = 1024, MB = 1024 * 1024;
const subRoots = subPackages.map(sp => sp.root + '/');
const subSizes = {};
subRoots.forEach(r => { subSizes[r] = 0; });
let mainSize = 0;
const groups = { assets: 0, packs: 0, engine: 0, code: 0, other: 0 };
files.forEach(f => {
  const hit = subRoots.find(r => f.rel.indexOf(r) === 0);
  if (hit) { subSizes[hit] += f.size; groups.packs += f.size; }
  else {
    mainSize += f.size;
    if (f.rel.indexOf('assets/') === 0) groups.assets += f.size;
    else if (f.rel.indexOf('engine/') === 0) groups.engine += f.size;
    else if (/\.(js|wxml|wxss|json)$/.test(f.rel)) groups.code += f.size;
    else groups.other += f.size;
  }
});
const total = files.reduce((a, b) => a + b.size, 0);
const kb = n => (n / KB).toFixed(1) + ' KB';
if (mainSize > LIMIT_MAIN) problems.push('主包体积超限: ' + kb(mainSize) + ' > 2048 KB');
subRoots.forEach(r => {
  if (subSizes[r] > LIMIT_MAIN) problems.push('分包 ' + r + ' 体积超限: ' + kb(subSizes[r]) + ' > 2048 KB');
});
if (total > LIMIT_TOTAL) problems.push('总包体积超限: ' + kb(total) + ' > 20480 KB');
// 主包代码/资源分组（用于汇报）
const packSummary = subRoots.map(r => r.replace(/\/$/, '') + ' ' + kb(subSizes[r])).join(' | ');

console.log('== handlers ==', [...handlers].join(', '));
console.log('== main pkg == ' + kb(mainSize) + ' / 2048 KB  (assets ' + kb(groups.assets) + ', engine ' + kb(groups.engine) + ', code ' + kb(groups.code) + ', other ' + kb(groups.other) + ')');
console.log('== sub pkgs == ' + packSummary);
console.log('== total == ' + kb(total) + ' (' + (total / MB).toFixed(2) + ' MB) / 20480 KB, files ' + files.length);
if (warns.length) console.log('WARN:\n - ' + warns.join('\n - '));
if (problems.length) { console.log('PROBLEMS:\n - ' + problems.join('\n - ')); process.exitCode = 1; }
else console.log('STATIC CHECK OK');
