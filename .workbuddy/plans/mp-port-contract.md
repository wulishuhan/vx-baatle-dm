# 界痕·零式 — 微信小程序移植契约（swarm 共用）

目标：把 `D:/code/game/vx/vx-battle-dm` 的 HTML5 Canvas 格斗游戏移植为**原生微信小程序**（横屏、可发布），
项目根：`D:/code/game/vx/vx-battle-dm/miniprogram`（已用官方模板 scaffold）。
Web 版 `index.html / js / css` 保持不动；小程序使用 `miniprogram/` 下的独立产物。

## 目录与归属

```
miniprogram/
  app.js / app.json / app.wxss / project.config.json / sitemap.json / package.json   (Lead)
  pages/game/game.wxml | game.wxss | game.json                                        (UI Agent)
  pages/game/game.js                                                                  (Lead)
  utils/mp-game.js | mp-ui.js | mp-controls.js                                        (Lead)
  engine/src/*.js (引擎副本 + mp 版 input.js + 生成的 anim_meta.js)                   (Engine Agent；anim_meta.js 由 Asset Agent 生成)
  engine/prelude.js | build.js | rz-bundle.js | smoke-test.js                         (Engine Agent)
  assets/** (压缩后的 webp)                                                           (Asset Agent)
tools/mp_assets.py                                                                    (Asset Agent)
```

## 运行结构（已定）

- 页面横屏全屏，只有一个 `<canvas type="2d" id="game">` 铺满窗口；所有菜单/结算用 WXML 覆盖层（`.frame` 16:9 容器），战斗操作按钮由 `utils/mp-controls.js` 直接画在画布上并处理触摸。
- 画布 backing：`height = 720 * winH/frameH`（≥720），`width = round(winW * 720/frameH)`，逻辑视口固定 1280×720 居中；
  逻辑坐标 = `(backingX - offX) / k`，`k = 720 / frameH`（约 1.85，逻辑 1 单位 = 1 backing px）。
  引擎 `battle.draw / game.render` 直接按 1280×720 逻辑坐标绘制。
- WXML 覆盖层 `.frame` 由页面按 `frameL/frameT/frameW/frameH/em`（px）定位，`em = frameH / 100`，UI 一律用 `em` 排版。

## 页面 data 契约（Lead 的 mp-ui.js 产出，UI Agent 按此写 WXML）

```js
data = {
  scene: 'title' | 'select' | 'help' | 'pause' | 'clear' | 'defeat' | 'ending' | 'battle',
  ready: false,                 // false 时显示载入中遮罩
  em: 3.9, frameL: 0, frameT: 0, frameW: 693, frameH: 390,   // px
  muted: false,
  title: { best: '0', clears: '0', bestChar: '—' },
  roster: [ { id:'rin', name:'苍羽·凛', role:'霜羽刻印者', element:'冰 · 灵刃', color:'#57d8ff', portrait:'/assets/portrait_rin.webp' } ×4 ],
  diffs: [ { name:'轻 · 巡礼', mult:'×0.8', desc:'敌人攻击降低 25%，玩家回血更多' } ×3 ],
  sel: {
    charIdx: 0, diffIdx: 1,
    name:'苍羽·凛', en:'RIN CANGYU', role:'霜羽刻印者',
    quote:'「以羽为刃，斩断界痕。」', element:'冰 · 灵刃',
    tag:'冰 · 灵刃   ·   上手难度 ★★☆☆',
    bio:'……（约 60 字）',
    color:'#57d8ff', dark:'#123d5c',
    portrait:'/assets/portrait_rin.webp',
    stats: [ { label:'体力', pct: 67, val:'1000' }, { label:'速度', pct: 100, val:'85' }, { label:'攻击', pct: 74, val:'100' }, { label:'跳跃', pct: 84, val:'186' }, { label:'防御', pct: 77, val:'100' }, { label:'体重', pct: 86, val:'95' } ],
    skills: [
      { key:'1', icon:'⇢', name:'瞬羽斩', meta:'20 气 / 1.5s', desc:'瞬间突进并斩击，起手带短暂无敌', ult:false },
      { key:'2', icon:'❄', name:'回霜刃', meta:'25 气 / 2.2s', desc:'掷出回旋冰刃，去程与回程均可命中', ult:false },
      { key:'3', icon:'✦', name:'空蝉升', meta:'25 气 / 2.5s', desc:'上挑浮空后自身跃起，可衔接空中连段', ult:false },
      { key:'I', icon:'★', name:'奥义 · 千羽葬', meta:'100 气', desc:'七段瞬斩乱舞，终式冰羽爆裂', ult:true }
    ]
  },
  pause: { stage: 'STAGE 1 · 残响街道  /  常 · 破界' },
  clear: { stage:'STAGE 1 · 残响街道  /  常 · 破界', rank:'S', rankSub:'完美压制',
           score:'4321', total:'4321', combo:'24 HITS', time:'31s', hp:'82%', detail:'5 / 164',
           story:'……', heal:'完美防御 2 次  ·  下一关恢复 22% 体力 · 继承 99%' },
  defeat: { stage:'STAGE 1 · 残响街道  /  常 · 破界', scoreLine:'本轮累计得分 0' },
  ending: { text:'……', score:'15420', best:'15420', char:'苍羽·凛',
            meta:'难度 常 · 破界 ×1.0  ·  累计通关 1 次  ·  最佳刻印者 苍羽·凛' }
}
```

页面方法（WXML 用 `bindtap="xxx"` 调用，`data-idx` 用 `e.currentTarget.dataset.idx`）：

| 方法 | 触发 |
|---|---|
| `onStart` | 标题：单人闯关 |
| `onHelp` / `onHelpBack` | 标题：操作说明 / 说明页返回 |
| `onMute` / `onMutePause` | 静音切换（标题、暂停） |
| `onSelectBack` | 选人：返回标题 |
| `onPickChar` (`data-idx`) | 选人：点击角色卡 |
| `onPickDiff` (`data-idx`) | 选人：点击难度 |
| `onGo` | 选人：开始闯关 |
| `onResume` / `onRetryPause` / `onQuitSelect` | 暂停：继续 / 重试本关 / 返回选人 |
| `onNext` | 过关：进入下一关 |
| `onRetry` / `onQuitDefeat` | 战败：重试本关 / 返回选人 |
| `onAgain` / `onEndTitle` | 结局：再次挑战 / 返回标题 |

## 视觉与交互要求（UI Agent）

- 沿用网页版视觉语言：深空蓝黑底 + 冰青 `#5fe2ff` / 品红 `#ff4d8d` / 金 `#ffd45c`，斜切角 `clip-path`，细描边，发光文字，扫光/淡入动画；不要 emoji 图标装饰，不要白底卡片。
- 所有尺寸用 `em`（1em = frameH 的 1%，手机上约 3.9px）：正文 ≥ 2.3em，按钮高 ≥ 8.5em，主按钮高 ≥ 10em、宽 ≥ 42em；面板内边距 3–5em。手机横屏（16:9 容器约 693×390px，em=3.9px）下必须不溢出、不重叠、可点。
- `.frame` 由页面渲染并传 `em`：`<view class="frame" style="left:{{frameL}}px;top:{{frameT}}px;width:{{frameW}}px;height:{{frameH}}px;font-size:{{em}}px">` 包住全部 screen；WXML 根为 `<view class="mp-root">`，canvas、frame 之外不放别的（canvas 在 WXML 里：`<canvas type="2d" id="game" class="game-canvas" bindtouchstart="onCanvasTouchStart" bindtouchmove="onCanvasTouchMove" bindtouchend="onCanvasTouchEnd" bindtouchcancel="onCanvasTouchCancel"></canvas>`）。
- 各 screen 用 `wx:if="{{scene === 'xxx'}}"` 切换；`ready === false` 时显示「正在载入裂界…」遮罩。
- 所有可点元素加 `hover-class="tap-hover"`（或 `:active` 样式）给出按压反馈；不要用原生 `<button>` 默认样式，统一用 `<view>` 做按钮。
- 禁止：`document/window/localStorage`、WXML 中函数调用/`?.`/`??`/模板字符串、WXSS 中 `background-image:url(本地路径)`（用 `<image>` 或渐变）。

## 引擎（Engine Agent）

- `engine/src/` 从 Web 版 `js/` 复制：config / assets / chibi_meta / anim_loop / anim_trim / audio / fx / art / chibi_render / anim_render / fighter / battle；`anim_meta.js` 等 Asset Agent 生成（勿覆盖）；`input.js` 改写为小程序版（无键盘监听，增加 `virtual(action, on)`）；不复制 `game.js`。
- `prelude.js`：`window`、`document`（addEventListener 记录、createElement('canvas') 返回主画布）、`Image`（`mainCanvas.createImage()` + `complete/naturalWidth/naturalHeight` 只读 getter）、`performance.now`、`localStorage`（wx storage 兜底）、`requestAnimationFrame`（setTimeout 兜底）、`window.AudioContext`（`wx.createWebAudioContext()` + 对缺失的 createDynamicsCompressor/createConvolver 补空壳），`window.RZ = { MP: true, __mp: { init(canvas) }, __abs(path) }`。
- `anim_render.js`：`preload(ids)` 支持按角色 id 懒加载并释放范围外图集；`RZ.MP` 为真时不在模块加载时全量预载。
- `battle.js`：`RZ.MP` 为真时隐藏底部键盘提示条、技能格 `[1]` 角标、奥义提示改为「★ 奥义就绪」。
- `build.js`：`node engine/build.js` 拼接 prelude + src（顺序 config, assets, chibi_meta, anim_meta, anim_loop, anim_trim, input, audio, fx, art, chibi_render, anim_render, fighter, battle）→ `engine/rz-bundle.js`（`module.exports = window.RZ`，整个包在 IIFE 内）。
- 交付前运行 `node engine/smoke-test.js`（Node 下用假 wx / 假 canvas 载入 bundle，检查导出与构造 Battle）。

## 资源（Asset Agent）

- 输出到 `miniprogram/assets/`：`bg_*.webp`、`title_key.webp`、`portrait_*.webp`、`chibi_*.webp`、`anim/*.webp`（54 个）。
- 静图：保持原尺寸，WebP 质量约 70–80，目标全部静图 ≤ 1.2MB。
- 图集：每帧 288→256（8 列网格，行数不变），WebP 质量 82、alpha_quality 75、method 5；每个图集目标 ≤ 80KB，54 个合计 ≤ 2MB。
- 生成 `miniprogram/engine/src/anim_meta.js`：以 `js/anim_meta.js` 为源，仅把每条 `fw/fh` 改为 256，其余字段（cols/rows/count/fps/ch/ay/ax/beats）原样保留，`ANIM_REV` 保留。
- 脚本 `tools/mp_assets.py` 可重复执行。
