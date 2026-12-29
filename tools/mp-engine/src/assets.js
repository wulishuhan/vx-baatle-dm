/* ============================================================
   资源清单与加载器
   所有图片为原创生成素材，路径固定，加载失败自动降级为程序绘制
   v3_* 为新立绘优先项；单张 onerror 静默降级，不报错、不白屏
   ============================================================ */
window.RZ = window.RZ || {};

(function (RZ) {
  'use strict';

  const PATHS = {
    // 头像与半身立绘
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

  // Small, local skill icons; WeChat uses the same lazy loader as portraits.
  for (const char of (RZ.ROSTER || [])) {
    for (const skill of char.skills.concat([char.ult])) {
      if (skill && skill.id) PATHS['skill_' + skill.id] = 'assets/skill_' + skill.id + '.webp';
    }
  }

  const images = {};


  const Assets = {
    PATHS,
    images,
    loaded: false,
    get(key) { const img = this.request(key); return img && img.complete && img.naturalWidth > 0 ? img : null; },
    // 详情 / HUD：v3_portrait → chibi
    portrait(id) { return this.get('v3_portrait_' + id) || this.get('chibi_' + id); },
    // 选人卡 / 援护头像：v3_face → chibi
    face(id) { return this.get('v3_face_' + id) || this.get('chibi_' + id); },
    // 战斗静态兜底：chibi
    full(id) { return this.get('chibi_' + id); },
    chibi(id) { return this.get('chibi_' + id); },
    bg(theme) { return this.get('bg_' + theme); },
    load(cb) {
      // 首屏只等待标题画面，战斗资源由后续场景按需读取。
      for (const key of Object.keys(images)) delete images[key];
      this.loaded = false;
      const img = this.request('title_key');
      const finish = () => {
        if (images.title_key !== img || this.loaded) return;
        this.loaded = true;
        if (cb) cb();
      };
      img.onload = img.onerror = finish;
      if (img.complete && img.naturalWidth) finish();
    },
    request(key) {
      if (!PATHS[key]) return null;
      if (images[key]) return images[key];
      const img = images[key] = new Image();
      img.src = RZ.__abs(PATHS[key]);
      return img;
    }
  };

  RZ.Assets = Assets;
})(window.RZ);
