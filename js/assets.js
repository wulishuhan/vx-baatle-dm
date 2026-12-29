/* ============================================================
   资源清单与加载器
   所有图片为原创生成素材，路径固定，加载失败自动降级为程序绘制
   v3_* 为新立绘优先项；单张 onerror 静默降级，不报错、不白屏
   ============================================================ */
window.RZ = window.RZ || {};

(function (RZ) {
  'use strict';

  const PATHS = {
    // v3 新立绘（3:4 上半身裁切 / 透明全身格斗家；缺失时自动回退旧素材）
    v3_face_rin:      'assets/v3_face_rin.webp',
    v3_face_rengai:   'assets/v3_face_rengai.webp',
    v3_face_yalan:    'assets/v3_face_yalan.webp',
    v3_face_zero:     'assets/v3_face_zero.webp',
    v3_face_shade:    'assets/v3_face_shade.webp',
    v3_face_forge:    'assets/v3_face_forge.webp',
    v3_face_moon:     'assets/v3_face_moon.webp',
    v3_face_abyss:    'assets/v3_face_abyss.webp',
    v3_portrait_rin:    'assets/v3_portrait_rin.webp',
    v3_portrait_rengai: 'assets/v3_portrait_rengai.webp',
    v3_portrait_yalan:  'assets/v3_portrait_yalan.webp',
    v3_portrait_zero:   'assets/v3_portrait_zero.webp',
    v3_portrait_shade:  'assets/v3_portrait_shade.webp',
    v3_portrait_forge:  'assets/v3_portrait_forge.webp',
    v3_portrait_moon:   'assets/v3_portrait_moon.webp',
    v3_portrait_abyss:  'assets/v3_portrait_abyss.webp',
    v3_full_rin:      'assets/v3_full_rin.webp',
    v3_full_rengai:   'assets/v3_full_rengai.webp',
    v3_full_yalan:    'assets/v3_full_yalan.webp',
    v3_full_zero:     'assets/v3_full_zero.webp',
    v3_full_shade:    'assets/v3_full_shade.webp',
    v3_full_forge:    'assets/v3_full_forge.webp',
    v3_full_moon:     'assets/v3_full_moon.webp',
    v3_full_abyss:    'assets/v3_full_abyss.webp',
    // 旧半身立绘（二级兜底）
    portrait_rin:    'assets/portrait_rin.webp',
    portrait_rengai: 'assets/portrait_rengai.webp',
    portrait_yalan:  'assets/portrait_yalan.webp',
    portrait_zero:   'assets/portrait_zero.webp',
    // 场景与标题
    bg_street:       'assets/bg_street.webp',
    bg_bell:         'assets/bg_bell.webp',
    bg_forge:        'assets/bg_forge.webp',
    bg_moon:         'assets/bg_moon.webp',
    bg_apex:         'assets/bg_apex.webp',
    title_key:       'assets/title_key.webp',
    // Q 版战斗立绘（抠图后 WebP，带透明通道；最终兜底）
    chibi_rin:       'assets/chibi_rin.webp',
    chibi_rengai:    'assets/chibi_rengai.webp',
    chibi_yalan:     'assets/chibi_yalan.webp',
    chibi_zero:      'assets/chibi_zero.webp',
    chibi_wisp:      'assets/chibi_wisp.webp',
    chibi_puppet:    'assets/chibi_puppet.webp',
    chibi_molten:    'assets/chibi_molten.webp',
    chibi_shade:     'assets/chibi_shade.webp',
    chibi_forge:     'assets/chibi_forge.webp',
    chibi_moon:      'assets/chibi_moon.webp',
    chibi_abyss:     'assets/chibi_abyss.webp'
  };

  // Web 端静态资源缓存版本：从 js/assets.js?v=NN 自动读取；小程序包内不加查询串
  let REV = '';
  try {
    const cur = typeof document !== 'undefined' && document.currentScript;
    const m = cur && String(cur.src || '').match(/[?&]v=(\d+)/);
    if (m) REV = '?v=' + m[1];
  } catch (e) {}

  // Small, local skill icons; WeChat uses the same lazy loader as portraits.
  for (const char of (RZ.ROSTER || [])) {
    for (const skill of char.skills.concat([char.ult])) {
      if (skill && skill.id) PATHS['skill_' + skill.id] = 'assets/skill_' + skill.id + '.webp';
    }
  }

  const images = {};
  let loaded = 0;
  const total = Object.keys(PATHS).length;

  const Assets = {
    PATHS,
    images,
    loaded: false,
    get(key) { const img = images[key]; return img && img.complete && img.naturalWidth > 0 ? img : null; },
    // 详情 / HUD：v3_portrait → 旧 portrait → chibi
    portrait(id) { return this.get('v3_portrait_' + id) || this.get('portrait_' + id) || this.get('chibi_' + id); },
    // 选人卡 / 援护头像：v3_face → 旧 portrait → chibi
    face(id) { return this.get('v3_face_' + id) || this.get('portrait_' + id) || this.get('chibi_' + id); },
    // 战斗静态兜底：v3_full → chibi
    full(id) { return this.get('v3_full_' + id) || this.get('chibi_' + id); },
    chibi(id) { return this.get('chibi_' + id); },
    bg(theme) { return this.get('bg_' + theme); },
    load(cb) {
      let done = false;
      const finish = () => {
        loaded++;
        if (!done && loaded >= total) { done = true; this.loaded = true; if (cb) cb(); }
      };
      Object.keys(PATHS).forEach(key => {
        const img = new Image();
        img.onload = () => { images[key] = img; finish(); };
        img.onerror = () => { if (images[key] === img) images[key] = null; finish(); };
        images[key] = img;
        const u = PATHS[key];
        img.src = (window.RZ.__abs ? window.RZ.__abs(u) : u) + (window.RZ.MP ? '' : REV);
      });
      if (cb) setTimeout(() => { if (!this.loaded) cb(); }, 2500);
    }
  };

  RZ.Assets = Assets;
})(window.RZ);
