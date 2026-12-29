/* ============================================================
   界痕·零式 / RIFT ZERO  —  原创 2D 格斗闯关配置
   所有角色、敌人、技能、关卡数值集中定义
   逻辑帧率 60 FPS，所有时长单位均为「帧」
   ============================================================ */
window.RZ = window.RZ || {};

(function (RZ) {
  'use strict';

  RZ.FPS = 60;
  RZ.STAGE_H = 720;
  RZ.GROUND_Y = 612;
  RZ.GRAVITY = 0.78;
  RZ.MAX_FALL = 17;
  RZ.WALL_PAD = 110;

  // 命中盒格式: {cx, cy, w, h}  cx 为朝向前方偏移，cy 为相对脚底偏移(向上为负)
  const B = (cx, cy, w, h) => ({ cx, cy, w, h });

  /* ------------------ 通用连段片段 ------------------ */
  function n(s, a, r, dmg, hs, kx, ky, box, opt) {
    return Object.assign({
      startup: s, active: a, recovery: r,
      dmg, hitstun: hs, blockstun: Math.round(hs * 0.55),
      kbX: kx, kbY: ky, box,
      launch: ky < -8, guardBreak: false,
      sfx: 'slash', cancelFrom: 0, cancelTo: 0
    }, opt || {});
  }

  /* ------------------ 可选角色 ------------------ */
  RZ.ROSTER = [
    {
      id: 'rin',
      name: '苍羽·凛',
      en: 'RIN CANGYU',
      title: '霜羽刻印者',
      element: '冰 · 灵刃',
      tagline: '「以羽为刃，斩断界痕。」',
      bio: '灵脉学院最年轻的刻印使，双刃「霜羽」由自身灵压凝成。身法轻盈，擅长高速连段与空中追击，是突入裂界首选的先锋。',
      difficulty: 2,
      color: '#57d8ff', accent: '#eafaff', dark: '#123d5c', glow: '#7ce9ff',
      hair: '#d7f3ff', skin: '#ffe3d2', cloth: '#1d4b73', cloth2: '#0d2238',
      weapon: 'twinblade', scale: 2.15,
      stats: { hp: 1000, speed: 8.5, jump: 18.6, atk: 1.00, def: 1.00, weight: 0.95, airDash: 1 },
      normals: {
        light: [
          n(4, 4, 9, 48, 15, 3.5, 0, B(52, -66, 74, 40), { name: 'light1', sfx: 'slash', cancelFrom: 6, cancelTo: 15 }),
          n(4, 4, 10, 52, 16, 4.0, -1, B(56, -74, 80, 44), { name: 'light2', sfx: 'slash', cancelFrom: 6, cancelTo: 16 }),
          n(6, 6, 16, 88, 24, 7.5, -9.5, B(62, -80, 92, 62), { name: 'light3', sfx: 'slashHeavy', launch: true, cancelFrom: 9, cancelTo: 18, super: true })
        ],
        heavy: n(10, 6, 20, 118, 28, 9.5, -12, B(66, -74, 106, 70), { sfx: 'slashHeavy', guardBreak: true, launch: true, super: true }),
        airLight: n(4, 5, 10, 54, 16, 3.5, 1, B(50, -60, 78, 50), { sfx: 'slash' }),
        airHeavy: n(8, 6, 14, 96, 24, 6.5, 4, B(56, -56, 96, 66), { sfx: 'slashHeavy', super: true }),
        dashAttack: n(6, 8, 14, 84, 22, 8.0, -4, B(60, -68, 96, 56), { sfx: 'slashHeavy' })
      },
      skills: [
        {
          id: 'rin_1', name: '瞬羽斩', icon: '⇢', cost: 20, cd: 90,
          desc: '瞬间突进并斩击，起手带短暂无敌',
          kind: 'dash_slash', startup: 6, active: 10, recovery: 16,
          dmg: 126, hitstun: 26, kbX: 9, kbY: -5, box: B(56, -70, 110, 68),
          rushDistance: 380, dashSpeed: 17, invuln: 10, sfx: 'slashHeavy', color: '#7ce9ff'
        },
        {
          id: 'rin_2', name: '回霜刃', icon: '❄', cost: 25, cd: 130,
          desc: '掷出回旋冰刃，去程与回程均可命中',
          kind: 'projectile', startup: 9, active: 6, recovery: 18,
          dmg: 82, hitstun: 20, kbX: 5.5, kbY: -3, proj: {
            speed: 11, w: 46, h: 46, life: 62, pierce: 1, boomerang: true,
            color: '#8cecff', style: 'blade', spin: 0.38
          }, sfx: 'cast', color: '#8cecff'
        },
        {
          id: 'rin_3', name: '空蝉升', icon: '✦', cost: 25, cd: 150,
          desc: '上挑浮空后自身跃起，可衔接空中连段',
          kind: 'uppercut', startup: 5, active: 10, recovery: 20,
          dmg: 112, hitstun: 34, kbX: 2.5, kbY: -14, box: B(44, -86, 88, 108),
          selfVy: -13.5, sfx: 'slashHeavy', color: '#b6f5ff'
        }
      ],
      ult: {
        id: 'rin_ult', name: '奥义 · 千羽葬', cost: 100, cd: 0,
        desc: '七段瞬斩乱舞，终式冰羽爆裂',
        kind: 'ult_rin', startup: 12, active: 86, recovery: 26,
        dmg: 62, hitstun: 0, kbX: 0, kbY: 0, sfx: 'ult', color: '#7ce9ff'
      }
    },

    {
      id: 'rengai',
      name: '赤骸·炎牙',
      en: 'RENGAI',
      title: '熔拳破坏者',
      element: '炎 · 重拳',
      tagline: '「一拳碾碎，何须道理。」',
      bio: '熔铁工坊出身的叛逃锻匠，双臂装配熔核臂铠「焦骨」。力量与霸体见长，重击可破防，是最直接暴烈的近战压制型刻印者。',
      difficulty: 1,
      color: '#ff6b3d', accent: '#ffd9a0', dark: '#4a1610', glow: '#ff9c4a',
      hair: '#2a1414', skin: '#e8b89a', cloth: '#5c1f1a', cloth2: '#25100e',
      weapon: 'gauntlet', scale: 2.15,
      stats: { hp: 1220, speed: 7.0, jump: 16.8, atk: 1.24, def: 1.10, weight: 1.18, airDash: 0 },
      normals: {
        light: [
          n(6, 5, 11, 62, 17, 4.0, 0, B(54, -68, 78, 48), { name: 'light1', sfx: 'punch', cancelFrom: 8, cancelTo: 18 }),
          n(6, 5, 12, 68, 18, 4.5, -1, B(58, -76, 84, 52), { name: 'light2', sfx: 'punch', cancelFrom: 8, cancelTo: 19 }),
          n(8, 7, 18, 116, 26, 9.0, -10, B(64, -78, 98, 72), { name: 'light3', sfx: 'impact', launch: true, cancelFrom: 11, cancelTo: 22, super: true })
        ],
        heavy: n(13, 7, 24, 156, 30, 11.5, -12.5, B(70, -74, 114, 82), { sfx: 'impact', guardBreak: true, launch: true, super: true, armor: 6 }),
        airLight: n(5, 6, 12, 66, 17, 4.0, 1, B(52, -58, 82, 54), { sfx: 'punch' }),
        airHeavy: n(10, 7, 16, 124, 27, 8.0, 5, B(58, -54, 104, 74), { sfx: 'impact', super: true }),
        dashAttack: n(8, 9, 16, 108, 24, 10.0, -5, B(66, -70, 102, 64), { sfx: 'impact', armor: 8 })
      },
      skills: [
        {
          id: 'rengai_1', name: '崩山拳', icon: '✊', cost: 22, cd: 105,
          desc: '蓄力直冲重拳，破防且带霸体',
          kind: 'charge_punch', startup: 13, active: 12, recovery: 22,
          dmg: 168, hitstun: 32, kbX: 14, kbY: -7, box: B(76, -72, 124, 76),
          dashSpeed: 13, guardBreak: true, armor: 18, sfx: 'impact', color: '#ff7845'
        },
        {
          id: 'rengai_2', name: '炎牙升', icon: '▲', cost: 25, cd: 135,
          desc: '烈焰升龙拳，将敌人高高挑飞',
          kind: 'uppercut', startup: 7, active: 12, recovery: 24,
          dmg: 138, hitstun: 38, kbX: 3, kbY: -16, box: B(48, -104, 94, 132),
          selfVy: -14.5, armor: 10, sfx: 'impact', color: '#ffb05a'
        },
        {
          id: 'rengai_3', name: '熔岩震', icon: '≋', cost: 28, cd: 155,
          desc: '重踏地面引发双向熔岩冲击波',
          kind: 'shockwave', startup: 11, active: 10, recovery: 24,
          dmg: 118, hitstun: 28, kbX: 8, kbY: -9,
          proj: { speed: 9, w: 62, h: 46, life: 44, both: true, color: '#ff7a32', style: 'wave' },
          sfx: 'impact', color: '#ff7a32'
        }
      ],
      ult: {
        id: 'rengai_ult', name: '奥义 · 焚界百裂', cost: 100, cd: 0,
        desc: '突进擒拿后百裂重拳，熔岩炸裂收尾',
        kind: 'ult_rengai', startup: 14, active: 96, recovery: 30,
        dmg: 44, hitstun: 0, kbX: 0, kbY: 0, sfx: 'ult', color: '#ff8a3d'
      }
    },

    {
      id: 'yalan',
      name: '夜澜·纱',
      en: 'YALAN SHA',
      title: '蚀月咒印师',
      element: '影 · 咒术',
      tagline: '「月影之下，无人能瞒过我。」',
      bio: '来自虚月神殿的咒印研究者，以浮游的「蚀月环」驱动影术。擅长中远距离牵制、定身与替身换位，节奏掌控力极强。',
      difficulty: 3,
      color: '#b57bff', accent: '#f0dcff', dark: '#2a1445', glow: '#cf9bff',
      hair: '#392052', skin: '#f7dfd6', cloth: '#4a246e', cloth2: '#1a0d2b',
      weapon: 'rings', scale: 2.15,
      stats: { hp: 950, speed: 8.0, jump: 19.4, atk: 0.96, def: 0.92, weight: 0.88, airDash: 2 },
      normals: {
        light: [
          n(5, 4, 9, 46, 15, 3.2, 0, B(50, -70, 76, 38), { name: 'light1', sfx: 'cast', cancelFrom: 7, cancelTo: 16 }),
          n(5, 4, 10, 50, 16, 3.8, -1, B(54, -78, 80, 42), { name: 'light2', sfx: 'cast', cancelFrom: 7, cancelTo: 17 }),
          n(7, 6, 16, 84, 23, 6.5, -8.5, B(58, -82, 90, 60), { name: 'light3', sfx: 'slashHeavy', launch: true, cancelFrom: 10, cancelTo: 19, super: true })
        ],
        heavy: n(11, 6, 21, 108, 27, 7.5, -10, B(62, -74, 100, 68), { sfx: 'cast', guardBreak: true, launch: true, super: true }),
        airLight: n(4, 5, 10, 50, 16, 3.2, 1, B(48, -60, 78, 48), { sfx: 'cast' }),
        airHeavy: n(9, 6, 15, 92, 24, 5.5, 4, B(56, -56, 94, 64), { sfx: 'cast', super: true }),
        dashAttack: n(6, 7, 14, 78, 21, 6.5, -3, B(58, -68, 92, 54), { sfx: 'cast' })
      },
      skills: [
        {
          id: 'yalan_1', name: '蚀月弹', icon: '☾', cost: 20, cd: 85,
          desc: '连发三枚微追踪咒弹，压制远程',
          kind: 'projectile', startup: 8, active: 6, recovery: 16,
          dmg: 56, hitstun: 18, kbX: 4, kbY: -2,
          proj: { speed: 9.5, w: 34, h: 34, life: 78, count: 3, gap: 7, homing: 0.045, color: '#c58cff', style: 'orb' },
          sfx: 'cast', color: '#c58cff'
        },
        {
          id: 'yalan_2', name: '影缚锁', icon: '⛓', cost: 28, cd: 165,
          desc: '向前方地面甩出暗影锁链，命中即定身',
          kind: 'chain', startup: 12, active: 8, recovery: 22,
          dmg: 96, hitstun: 48, kbX: 0, kbY: 0, bind: true,
          range: 380, box: B(180, -46, 340, 90), sfx: 'bind', color: '#9e63e8'
        },
        {
          id: 'yalan_3', name: '退影步', icon: '◈', cost: 22, cd: 120,
          desc: '向后瞬移并留下影替身，替身炸开击飞近敌',
          kind: 'backstep_bomb', startup: 3, active: 8, recovery: 16,
          dmg: 110, hitstun: 26, kbX: 8, kbY: -8, box: B(-10, -62, 130, 124),
          invuln: 14, sfx: 'cast', color: '#b57bff'
        }
      ],
      ult: {
        id: 'yalan_ult', name: '奥义 · 月蚀万象', cost: 100, cd: 0,
        desc: '展开蚀月结界，九道咒印自天而降',
        kind: 'ult_yalan', startup: 16, active: 100, recovery: 28,
        dmg: 52, hitstun: 0, kbX: 0, kbY: 0, sfx: 'ult', color: '#c58cff'
      }
    },

    {
      id: 'zero',
      name: '铁律·零',
      en: 'ZERO TETSU',
      title: '镇界雷盾使',
      element: '雷 · 重盾',
      tagline: '「界限之前，一步不退。」',
      bio: '守门骑士团最后的现役成员，持雷纹巨盾「镇界」。超高体力与防御，擅长以盾压制、雷狱控场，容错率最高的稳健型角色。',
      difficulty: 1,
      color: '#ffd45c', accent: '#fff4cc', dark: '#3c3110', glow: '#ffe68a',
      hair: '#e4e9f0', skin: '#f0d2b8', cloth: '#2c3e5a', cloth2: '#162233',
      weapon: 'shield', scale: 2.15,
      stats: { hp: 1380, speed: 6.2, jump: 15.9, atk: 1.10, def: 1.22, weight: 1.30, airDash: 0 },
      normals: {
        light: [
          n(6, 5, 11, 56, 16, 3.5, 0, B(52, -66, 76, 46), { name: 'light1', sfx: 'punch', cancelFrom: 8, cancelTo: 18 }),
          n(7, 5, 12, 64, 18, 4.2, -1, B(56, -74, 84, 52), { name: 'light2', sfx: 'punch', cancelFrom: 9, cancelTo: 20 }),
          n(9, 7, 19, 112, 26, 8.5, -9, B(64, -78, 98, 70), { name: 'light3', sfx: 'impact', launch: true, cancelFrom: 12, cancelTo: 23, super: true })
        ],
        heavy: n(14, 7, 25, 148, 30, 10.5, -11, B(68, -72, 112, 80), { sfx: 'impact', guardBreak: true, launch: true, super: true, armor: 10 }),
        airLight: n(6, 6, 12, 60, 17, 3.5, 1, B(50, -58, 82, 54), { sfx: 'punch' }),
        airHeavy: n(11, 7, 17, 118, 27, 7.5, 6, B(58, -52, 104, 78), { sfx: 'impact', super: true }),
        dashAttack: n(8, 9, 16, 102, 23, 9.5, -4, B(68, -70, 104, 68), { sfx: 'impact', armor: 10 })
      },
      skills: [
        {
          id: 'zero_1', name: '雷盾冲', icon: '⛨', cost: 20, cd: 100,
          desc: '举盾高速冲锋，霸体撞飞路径上敌人',
          kind: 'shield_charge', startup: 8, active: 16, recovery: 20,
          dmg: 134, hitstun: 28, kbX: 12, kbY: -5, box: B(68, -68, 116, 108),
          dashSpeed: 14, armor: 20, sfx: 'impact', color: '#ffd45c'
        },
        {
          id: 'zero_2', name: '镇界击', icon: '✸', cost: 22, cd: 115,
          desc: '盾面重击，破防并造成长时间眩晕',
          kind: 'shield_bash', startup: 8, active: 8, recovery: 18,
          dmg: 118, hitstun: 46, kbX: 7, kbY: -2, box: B(66, -74, 98, 80),
          stun: true, guardBreak: true, sfx: 'impact', color: '#ffe68a'
        },
        {
          id: 'zero_3', name: '雷狱阵', icon: '⚡', cost: 30, cd: 175,
          desc: '在最近敌人周围召来三道落雷柱，范围压制',
          kind: 'thunder_pillar', startup: 14, active: 14, recovery: 24,
          dmg: 68, hitstun: 22, kbX: 3, kbY: -10,
          strikes: 3, box: B(150, -170, 260, 340), sfx: 'thunder', color: '#ffe066'
        }
      ],
      ult: {
        id: 'zero_ult', name: '奥义 · 天罚断界', cost: 100, cd: 0,
        desc: '蓄力震地后，召来四道天雷连续轰击目标区域',
        kind: 'ult_zero', startup: 20, active: 92, recovery: 30,
        dmg: 62, hitstun: 0, kbX: 0, kbY: 0, sfx: 'ult', color: '#ffd45c'
      }
    }
  ];

  /* ------------------ 宿敌刻印者（第二弹可选阵容 · 4 名） ------------------
     沿用各自专属动作图集与配色，补齐完整可操作招式（3 连普攻 / 重击 / 3 技能 / 奥义 /
     援护 / 专属被动 / 爆气觉醒）。face:'chibi' 表示无独立立绘素材，选人页与 HUD 用小 Q 版头像降级。 */
  RZ.ROSTER.push(
    {
      id: 'shade',
      name: '残影·朔',
      en: 'SHADE SOKU',
      title: '裂界刺客',
      element: '影 · 双刃',
      tagline: '「影子不会死——它只是换了个位置。」',
      bio: '原本是裂界里游荡的影伺，被刻印者的灵压钉住形体后成为影子契约者。以双刃与瞬移见长，起手极快、擅长贴身缠斗与高速接连段，代价是体力偏低。',
      difficulty: 2,
      face: 'chibi',
      color: '#8f7cf0', accent: '#dad4ff', dark: '#1b1742', glow: '#a99bff',
      hair: '#221c4a', skin: '#b8b2dc', cloth: '#302661', cloth2: '#120e2b',
      weapon: 'twinblade', scale: 2.15,
      stats: { hp: 960, speed: 9.4, jump: 19.8, atk: 1.02, def: 0.92, weight: 0.86, airDash: 2 },
      normals: {
        light: [
          n(3, 3, 8, 40, 14, 3.0, 0, B(50, -64, 72, 40), { name: 'light1', sfx: 'slash', cancelFrom: 5, cancelTo: 13 }),
          n(3, 3, 9, 44, 15, 3.4, -1, B(52, -72, 76, 44), { name: 'light2', sfx: 'slash', cancelFrom: 5, cancelTo: 14 }),
          n(5, 5, 15, 78, 22, 6.2, -8.5, B(58, -78, 88, 58), { name: 'light3', sfx: 'slashHeavy', launch: true, cancelFrom: 8, cancelTo: 17, super: true })
        ],
        heavy: n(9, 6, 19, 110, 27, 8.5, -11, B(62, -72, 100, 66), { sfx: 'slashHeavy', guardBreak: true, launch: true, super: true }),
        airLight: n(3, 4, 9, 46, 14, 3.0, 1, B(48, -58, 74, 46), { sfx: 'slash' }),
        airHeavy: n(7, 6, 14, 88, 23, 6.0, 4, B(54, -54, 92, 62), { sfx: 'slashHeavy', super: true }),
        dashAttack: n(5, 7, 13, 74, 20, 7.0, -3, B(58, -66, 92, 54), { sfx: 'slashHeavy' })
      },
      skills: [
        {
          id: 'shade_1', name: '影袭', icon: '⇢', cost: 18, cd: 78,
          desc: '化作残影瞬移突进，起手短暂无敌',
          kind: 'dash_slash', startup: 5, active: 10, recovery: 14,
          dmg: 112, hitstun: 26, kbX: 9, kbY: -5, box: B(56, -70, 108, 66),
          rushDistance: 440, dashSpeed: 17, invuln: 9, sfx: 'slashHeavy', color: '#9f8cff'
        },
        {
          id: 'shade_2', name: '双影刃', icon: '✦', cost: 20, cd: 95,
          desc: '并排掷出两枚高速影刃，可穿透一名敌人',
          kind: 'projectile', startup: 8, active: 6, recovery: 16,
          dmg: 64, hitstun: 20, kbX: 5, kbY: -2,
          proj: { speed: 13, w: 40, h: 40, life: 64, count: 2, fan: 0.09, pierce: 1, color: '#9f8cff', style: 'blade', spin: 0.4 },
          sfx: 'cast', color: '#9f8cff'
        },
        {
          id: 'shade_3', name: '瞬狱升', icon: '▲', cost: 22, cd: 120,
          desc: '逆斩上挑浮空，自身随之上跃可接空中追击',
          kind: 'uppercut', startup: 5, active: 10, recovery: 20,
          dmg: 102, hitstun: 34, kbX: 2.5, kbY: -15, box: B(44, -88, 88, 112),
          selfVy: -14, sfx: 'slashHeavy', color: '#b6a8ff'
        }
      ],
      ult: {
        id: 'shade_ult', name: '奥义 · 影千刃', cost: 100, cd: 0,
        desc: '七段影袭乱斩，终式双刃交错爆破',
        kind: 'ult_rin', title: '影 · 千刃', startup: 12, active: 86, recovery: 26,
        dmg: 56, hitstun: 0, kbX: 0, kbY: 0, sfx: 'ult', color: '#8f7cf0'
      }
    },

    {
      id: 'forge',
      name: '铁骸·铸神',
      en: 'FORGE ZEN',
      title: '熔炉暴君',
      element: '炎 · 重拳',
      tagline: '「炉火不熄，铁骨不折。」',
      bio: '熔铁工坊的守护者，被击败后以「试炼之约」加入队伍。重拳自带霸体与破防，血厚力沉，是最不讲道理的正面压制型刻印者。',
      difficulty: 1,
      face: 'chibi',
      color: '#ff9a3c', accent: '#fff0b8', dark: '#3f180c', glow: '#ffb347',
      hair: '#2a120e', skin: '#8c5a42', cloth: '#6b2a18', cloth2: '#1f0e0a',
      weapon: 'gauntlet', scale: 2.28,
      stats: { hp: 1320, speed: 6.6, jump: 15.6, atk: 1.26, def: 1.16, weight: 1.32, airDash: 0 },
      normals: {
        light: [
          n(7, 5, 12, 66, 18, 4.2, 0, B(56, -70, 84, 50), { name: 'light1', sfx: 'punch', cancelFrom: 9, cancelTo: 18 }),
          n(8, 5, 13, 74, 20, 5.0, -2, B(60, -76, 90, 56), { name: 'light2', sfx: 'punch', cancelFrom: 10, cancelTo: 20 }),
          n(10, 7, 19, 120, 27, 9.0, -10, B(66, -80, 104, 74), { name: 'light3', sfx: 'impact', launch: true, cancelFrom: 13, cancelTo: 22, super: true })
        ],
        heavy: n(15, 8, 25, 164, 31, 11.5, -12.5, B(72, -78, 118, 84), { sfx: 'impact', guardBreak: true, launch: true, super: true, armor: 8 }),
        airLight: n(7, 6, 13, 72, 18, 4.5, 1, B(54, -60, 86, 56), { sfx: 'punch' }),
        airHeavy: n(12, 7, 17, 130, 27, 8.0, 5, B(60, -56, 106, 76), { sfx: 'impact', super: true }),
        dashAttack: n(9, 9, 17, 114, 24, 10.0, -5, B(68, -72, 106, 68), { sfx: 'impact', armor: 10 })
      },
      skills: [
        {
          id: 'forge_1', name: '铸神崩拳', icon: '✊', cost: 26, cd: 120,
          desc: '蓄力冲拳，破防且自带霸体',
          kind: 'charge_punch', startup: 13, active: 12, recovery: 22,
          dmg: 158, hitstun: 32, kbX: 13, kbY: -7, box: B(76, -72, 122, 78),
          dashSpeed: 12.5, guardBreak: true, armor: 18, sfx: 'impact', color: '#ff9a3c'
        },
        {
          id: 'forge_2', name: '熔炉震', icon: '≋', cost: 24, cd: 130,
          desc: '重踏地面，激起双向熔岩冲击波',
          kind: 'shockwave', startup: 11, active: 10, recovery: 24,
          dmg: 106, hitstun: 28, kbX: 8, kbY: -9,
          proj: { speed: 8.5, w: 62, h: 46, life: 46, both: true, color: '#ff7a32', style: 'wave' },
          sfx: 'impact', color: '#ff7a32'
        },
        {
          id: 'forge_3', name: '熔铁突进', icon: '⇢', cost: 22, cd: 110,
          desc: '熔核推进的霸体冲撞，撞飞路径上的敌人',
          kind: 'dash_slash', startup: 10, active: 10, recovery: 20,
          dmg: 122, hitstun: 28, kbX: 11, kbY: -6, box: B(66, -76, 118, 76),
          rushDistance: 310, dashSpeed: 15, armor: 12, sfx: 'impact', color: '#ff9a3c'
        }
      ],
      ult: {
        id: 'forge_ult', name: '奥义 · 熔铁崩天', cost: 100, cd: 0,
        desc: '擒拿后连环重拳，以熔炉崩拳终结',
        kind: 'ult_rengai', title: '熔铁 · 崩天', startup: 14, active: 96, recovery: 30,
        dmg: 48, hitstun: 0, kbX: 0, kbY: 0, sfx: 'ult', color: '#ff9a3c'
      }
    },

    {
      id: 'moon',
      name: '月蚀·绫',
      en: 'MOON AYA',
      title: '虚月巫女',
      element: '月 · 咒法',
      tagline: '「月亮缺了一半，剩下的一半归我。」',
      bio: '虚月神殿的巫女，以蚀月环驱动咒弹与月蚀落柱。擅长中远距离控场与浮空起手，一旦被贴身后需要靠走位与替身脱身。',
      difficulty: 3,
      face: 'chibi',
      color: '#d29aff', accent: '#ffffff', dark: '#2b1448', glow: '#e2b8ff',
      hair: '#efe4ff', skin: '#fbe6df', cloth: '#592c86', cloth2: '#1c0e30',
      weapon: 'rings', scale: 2.2,
      stats: { hp: 1000, speed: 7.8, jump: 18.8, atk: 1.06, def: 0.96, weight: 0.92, airDash: 1 },
      normals: {
        light: [
          n(5, 4, 10, 50, 16, 3.6, 0, B(52, -70, 78, 42), { name: 'light1', sfx: 'cast', cancelFrom: 7, cancelTo: 16 }),
          n(5, 4, 11, 54, 17, 4.0, -1, B(56, -78, 82, 46), { name: 'light2', sfx: 'cast', cancelFrom: 7, cancelTo: 17 }),
          n(8, 6, 17, 90, 23, 7.0, -9, B(60, -82, 94, 64), { name: 'light3', sfx: 'slashHeavy', launch: true, cancelFrom: 11, cancelTo: 20, super: true })
        ],
        heavy: n(12, 6, 22, 116, 28, 8.0, -10.5, B(64, -76, 102, 72), { sfx: 'cast', guardBreak: true, launch: true, super: true }),
        airLight: n(5, 5, 10, 54, 16, 3.4, 1, B(50, -60, 78, 48), { sfx: 'cast' }),
        airHeavy: n(10, 6, 15, 98, 24, 6.0, 4, B(58, -56, 96, 66), { sfx: 'cast', super: true }),
        dashAttack: n(7, 7, 14, 82, 21, 7.0, -3, B(60, -68, 94, 56), { sfx: 'cast' })
      },
      skills: [
        {
          id: 'moon_1', name: '蚀月连弹', icon: '☾', cost: 20, cd: 85,
          desc: '连发三枚微追踪咒弹，压制远程',
          kind: 'projectile', startup: 9, active: 6, recovery: 16,
          dmg: 54, hitstun: 18, kbX: 4, kbY: -2,
          proj: { speed: 9.5, w: 34, h: 34, life: 82, count: 3, gap: 7, homing: 0.04, color: '#c58cff', style: 'orb' },
          sfx: 'cast', color: '#c58cff'
        },
        {
          id: 'moon_2', name: '月轮坠', icon: '⚡', cost: 28, cd: 150,
          desc: '在最近敌人周围召来三道月蚀落柱',
          kind: 'thunder_pillar', startup: 14, active: 14, recovery: 24,
          dmg: 64, hitstun: 22, kbX: 3, kbY: -10,
          strikes: 3, box: B(150, -170, 260, 340), sfx: 'thunder', color: '#e2b8ff'
        },
        {
          id: 'moon_3', name: '月轮升', icon: '▲', cost: 22, cd: 120,
          desc: '环刃上挑浮空，自身随之上跃',
          kind: 'uppercut', startup: 6, active: 11, recovery: 22,
          dmg: 108, hitstun: 36, kbX: 3, kbY: -15, box: B(46, -98, 92, 128),
          selfVy: -13.5, sfx: 'cast', color: '#e2b8ff'
        }
      ],
      ult: {
        id: 'moon_ult', name: '奥义 · 蚀月天陨', cost: 100, cd: 0,
        desc: '展开蚀月结界，九道月轮咒印自天而降',
        kind: 'ult_yalan', title: '蚀月 · 天陨', startup: 16, active: 100, recovery: 28,
        dmg: 54, hitstun: 0, kbX: 0, kbY: 0, sfx: 'ult', color: '#d29aff'
      }
    },

    {
      id: 'abyss',
      name: '裂界·渊',
      en: 'ABYSS EN',
      title: '裂界之主',
      element: '虚 · 界痕',
      tagline: '「我即裂界，界痕即我。」',
      bio: '界痕的源头，如今以人类形态行走于战场。破防突进、扇形弹幕与裂界落雷兼备，招式全面但操作与资源管理要求最高，是为熟练者准备的「零式」角色。',
      difficulty: 4,
      face: 'chibi',
      color: '#ff4d8d', accent: '#ffe0ee', dark: '#2d0a24', glow: '#ff6fa8',
      hair: '#1e0a1c', skin: '#f0d8e4', cloth: '#4f1038', cloth2: '#140512',
      weapon: 'void', scale: 2.3,
      stats: { hp: 1180, speed: 8.2, jump: 18.5, atk: 1.18, def: 1.05, weight: 1.05, airDash: 1 },
      normals: {
        light: [
          n(6, 4, 10, 58, 17, 4.0, 0, B(54, -70, 84, 46), { name: 'light1', sfx: 'slash', cancelFrom: 8, cancelTo: 17 }),
          n(6, 4, 11, 64, 18, 4.6, -2, B(58, -76, 88, 50), { name: 'light2', sfx: 'slash', cancelFrom: 8, cancelTo: 18 }),
          n(8, 6, 16, 106, 24, 8.0, -9.5, B(64, -80, 102, 68), { name: 'light3', sfx: 'slashHeavy', launch: true, cancelFrom: 11, cancelTo: 20, super: true })
        ],
        heavy: n(12, 7, 22, 140, 29, 10.5, -11.5, B(68, -78, 112, 80), { sfx: 'slashHeavy', guardBreak: true, launch: true, super: true, armor: 8 }),
        airLight: n(5, 5, 10, 62, 17, 3.8, 1, B(52, -60, 84, 50), { sfx: 'slash' }),
        airHeavy: n(10, 7, 16, 110, 25, 7.0, 5, B(60, -56, 100, 70), { sfx: 'slashHeavy', super: true }),
        dashAttack: n(7, 8, 15, 100, 23, 9.5, -4, B(64, -70, 102, 64), { sfx: 'slashHeavy', armor: 8 })
      },
      skills: [
        {
          id: 'abyss_1', name: '裂界斩', icon: '⇢', cost: 20, cd: 85,
          desc: '切开空间的瞬步斩，起手短暂无敌',
          kind: 'dash_slash', startup: 7, active: 12, recovery: 16,
          dmg: 118, hitstun: 27, kbX: 9.5, kbY: -6, box: B(60, -74, 116, 74),
          rushDistance: 408, dashSpeed: 16, invuln: 7, sfx: 'slashHeavy', color: '#ff4d8d'
        },
        {
          id: 'abyss_2', name: '渊星弹', icon: '☾', cost: 22, cd: 95,
          desc: '扇形连射四枚渊星，覆盖中远距离',
          kind: 'projectile', startup: 9, active: 6, recovery: 16,
          dmg: 50, hitstun: 18, kbX: 4.5, kbY: -2,
          proj: { speed: 10, w: 36, h: 36, life: 86, count: 4, gap: 6, fan: 0.11, color: '#ff6fa8', style: 'orb' },
          sfx: 'cast', color: '#ff4d8d'
        },
        {
          id: 'abyss_3', name: '渊狱冲拳', icon: '✊', cost: 26, cd: 125,
          desc: '破防的霸体突进重拳，正面压制',
          kind: 'charge_punch', startup: 12, active: 12, recovery: 22,
          dmg: 142, hitstun: 31, kbX: 12.5, kbY: -8, box: B(74, -76, 122, 82),
          dashSpeed: 14.5, guardBreak: true, armor: 16, sfx: 'impact', color: '#ff4d8d'
        }
      ],
      ult: {
        id: 'abyss_ult', name: '奥义 · 界痕崩灭', cost: 100, cd: 0,
        desc: '震开界痕后召来四道裂界雷柱，连续轰击目标区域',
        kind: 'ult_zero', title: '界痕 · 崩灭', startup: 20, active: 92, recovery: 30,
        dmg: 64, hitstun: 0, kbX: 0, kbY: 0, sfx: 'ult', color: '#ff4d8d'
      }
    }
  );

  /* ------------------ 敌人模板 ------------------ */
  const ENEMY_BASE = {
    wisp: {
      id: 'wisp', name: '裂界游魂', short: '游魂',
      color: '#7fd9c4', accent: '#d8fff5', dark: '#143b36',
      hair: '#9cf0de', skin: '#c4f2e8', cloth: '#21534c', cloth2: '#102b28',
      weapon: 'claw', scale: 2.15,
      stats: { hp: 430, speed: 5.4, jump: 15.1, atk: 0.72, def: 0.85, weight: 0.95, airDash: 0 },
      ai: { aggro: 0.62, skillRate: 0.014, blockRate: 0.10, range: 90, dashRate: 0.006 },
      normals: {
        light: [
          n(9, 5, 15, 38, 18, 4.5, 0, B(50, -64, 74, 48), { name: 'light1', sfx: 'slash' }),
          n(9, 5, 17, 46, 20, 6.0, -5, B(54, -70, 80, 56), { name: 'light2', sfx: 'slash' })
        ],
        heavy: n(15, 7, 22, 70, 26, 8.0, -8, B(58, -70, 92, 66), { sfx: 'slashHeavy', launch: true }),
        airLight: n(8, 5, 12, 42, 16, 4.0, 1, B(48, -58, 76, 50), { sfx: 'slash' }),
        airHeavy: n(13, 6, 16, 66, 22, 6.0, 4, B(54, -56, 88, 64), { sfx: 'slashHeavy' }),
        dashAttack: n(10, 7, 16, 60, 20, 7.5, -3, B(56, -66, 86, 58), { sfx: 'slash' })
      },
      skills: [
        { id: 'wisp_1', name: '裂爪突', icon: '✧', cost: 0, cd: 150, kind: 'dash_slash',
          startup: 12, active: 10, recovery: 22, dmg: 72, hitstun: 24, kbX: 8, kbY: -4,
          box: B(56, -68, 100, 64), dashSpeed: 11, sfx: 'slashHeavy', color: '#7fd9c4' }
      ]
    },

    puppet: {
      id: 'puppet', name: '咒印傀儡', short: '傀儡',
      color: '#c78cff', accent: '#f2e0ff', dark: '#2f1a4a',
      hair: '#e6d4ff', skin: '#d9c8e8', cloth: '#4b2c6b', cloth2: '#1e1230',
      weapon: 'rings', scale: 2.15,
      stats: { hp: 520, speed: 4.8, jump: 14.6, atk: 0.80, def: 0.95, weight: 1.05, airDash: 0 },
      ai: { aggro: 0.55, skillRate: 0.020, blockRate: 0.14, range: 220, dashRate: 0.003 },
      normals: {
        light: [
          n(10, 5, 15, 42, 18, 4.0, 0, B(52, -68, 82, 46), { name: 'light1', sfx: 'cast' }),
          n(11, 5, 17, 50, 20, 5.0, -4, B(56, -74, 86, 54), { name: 'light2', sfx: 'cast' })
        ],
        heavy: n(17, 7, 24, 82, 26, 7.5, -9, B(60, -76, 96, 68), { sfx: 'cast', launch: true }),
        airLight: n(9, 5, 12, 46, 16, 3.5, 1, B(50, -58, 80, 50), { sfx: 'cast' }),
        airHeavy: n(14, 6, 16, 72, 22, 5.5, 4, B(56, -56, 90, 62), { sfx: 'cast' }),
        dashAttack: n(11, 7, 16, 66, 20, 6.5, -3, B(56, -68, 88, 56), { sfx: 'cast' })
      },
      skills: [
        { id: 'puppet_1', name: '咒弹', icon: '☾', cost: 0, cd: 125, kind: 'projectile',
          startup: 14, active: 6, recovery: 20, dmg: 54, hitstun: 20, kbX: 5, kbY: -2,
          proj: { speed: 8.2, w: 32, h: 32, life: 85, color: '#c58cff', style: 'orb' },
          sfx: 'cast', color: '#c58cff' }
      ]
    },

    molten: {
      id: 'molten', name: '熔核兵', short: '熔兵',
      color: '#ff8552', accent: '#ffe0a3', dark: '#4d1a10',
      hair: '#3a1a12', skin: '#c98f6d', cloth: '#5e2218', cloth2: '#24100c',
      weapon: 'gauntlet', scale: 2.15,
      stats: { hp: 640, speed: 5.0, jump: 14.4, atk: 0.92, def: 1.05, weight: 1.18, airDash: 0 },
      ai: { aggro: 0.76, skillRate: 0.016, blockRate: 0.16, range: 100, dashRate: 0.005 },
      normals: {
        light: [
          n(10, 5, 15, 52, 19, 4.5, 0, B(54, -68, 80, 50), { name: 'light1', sfx: 'punch' }),
          n(11, 5, 17, 60, 21, 5.5, -2, B(58, -74, 86, 56), { name: 'light2', sfx: 'punch' })
        ],
        heavy: n(17, 7, 26, 102, 28, 9.5, -10, B(64, -74, 100, 72), { sfx: 'impact', launch: true, guardBreak: true }),
        airLight: n(9, 6, 12, 54, 17, 4.0, 1, B(52, -58, 82, 54), { sfx: 'punch' }),
        airHeavy: n(15, 7, 17, 88, 24, 7.0, 5, B(58, -54, 96, 70), { sfx: 'impact' }),
        dashAttack: n(11, 8, 17, 84, 22, 9.0, -4, B(62, -68, 96, 62), { sfx: 'impact' })
      },
      skills: [
        { id: 'molten_1', name: '熔岩震', icon: '≋', cost: 0, cd: 155, kind: 'shockwave',
          startup: 16, active: 8, recovery: 24, dmg: 76, hitstun: 24, kbX: 7, kbY: -8,
          proj: { speed: 7.5, w: 54, h: 42, life: 40, both: true, color: '#ff7a32', style: 'wave' },
          sfx: 'impact', color: '#ff7a32' }
      ]
    },

    shade: {
      id: 'shade', name: '影伺', short: '影伺',
      color: '#8f7cf0', accent: '#dad4ff', dark: '#1b1742',
      hair: '#221c4a', skin: '#b8b2dc', cloth: '#302661', cloth2: '#120e2b',
      weapon: 'twinblade', scale: 2.15,
      stats: { hp: 560, speed: 7.4, jump: 17.0, atk: 0.84, def: 0.90, weight: 0.90, airDash: 1 },
      ai: { aggro: 0.70, skillRate: 0.022, blockRate: 0.18, range: 160, dashRate: 0.012 },
      normals: {
        light: [
          n(7, 4, 11, 44, 16, 3.8, 0, B(52, -66, 78, 44), { name: 'light1', sfx: 'slash' }),
          n(7, 4, 13, 50, 18, 4.5, -2, B(56, -72, 82, 48), { name: 'light2', sfx: 'slash' })
        ],
        heavy: n(13, 6, 20, 86, 25, 7.5, -9, B(60, -76, 96, 66), { sfx: 'slashHeavy', launch: true }),
        airLight: n(6, 5, 11, 48, 16, 3.5, 1, B(50, -58, 78, 48), { sfx: 'slash' }),
        airHeavy: n(11, 6, 15, 78, 23, 6.0, 4, B(56, -56, 92, 64), { sfx: 'slashHeavy' }),
        dashAttack: n(8, 7, 14, 72, 20, 8.0, -3, B(58, -68, 92, 56), { sfx: 'slash' })
      },
      skills: [
        { id: 'shade_1', name: '影袭', icon: '⇢', cost: 0, cd: 130, kind: 'dash_slash',
          startup: 9, active: 10, recovery: 18, dmg: 84, hitstun: 24, kbX: 8, kbY: -5,
          box: B(56, -70, 104, 66), dashSpeed: 14, invuln: 6, sfx: 'slashHeavy', color: '#8f7cf0' }
      ]
    }
  };

  /* ------------------ 精英 & Boss ------------------ */
  const BOSSES = {
    forge: {
      id: 'forge', name: '铁骸·铸神', short: '铸神', boss: true,
      color: '#ff9a3c', accent: '#fff0b8', dark: '#3f180c',
      hair: '#2a120e', skin: '#8c5a42', cloth: '#6b2a18', cloth2: '#1f0e0a',
      weapon: 'gauntlet', scale: 2.45,
      stats: { hp: 1750, speed: 4.8, jump: 14.4, atk: 1.05, def: 1.12, weight: 1.55, airDash: 0 },
      ai: { aggro: 0.88, skillRate: 0.028, blockRate: 0.20, range: 110, dashRate: 0.007, boss: true },
      normals: {
        light: [
          n(11, 5, 15, 66, 20, 5.0, 0, B(62, -74, 92, 56), { name: 'light1', sfx: 'punch', armor: 6 }),
          n(12, 5, 17, 76, 22, 6.0, -3, B(66, -80, 98, 62), { name: 'light2', sfx: 'punch', armor: 6 }),
          n(14, 7, 20, 118, 28, 9.5, -10, B(70, -84, 112, 78), { name: 'light3', sfx: 'impact', launch: true, armor: 10, super: true })
        ],
        heavy: n(19, 8, 28, 158, 32, 12.0, -12, B(76, -80, 126, 90), { sfx: 'impact', guardBreak: true, launch: true, armor: 16, super: true }),
        airLight: n(10, 6, 13, 68, 18, 4.5, 1, B(60, -64, 92, 60), { sfx: 'punch' }),
        airHeavy: n(16, 8, 18, 124, 28, 8.0, 6, B(68, -60, 114, 82), { sfx: 'impact', super: true }),
        dashAttack: n(12, 9, 18, 112, 25, 11.0, -5, B(70, -74, 114, 72), { sfx: 'impact', armor: 14 })
      },
      skills: [
        { id: 'forge_1', name: '铸神崩拳', icon: '✊', cost: 0, cd: 110, kind: 'charge_punch',
          startup: 16, active: 12, recovery: 24, dmg: 152, hitstun: 32, kbX: 13, kbY: -7,
          box: B(80, -78, 134, 84), dashSpeed: 11, guardBreak: true, armor: 22, sfx: 'impact', color: '#ff9a3c' },
        { id: 'forge_2', name: '熔炉震', icon: '≋', cost: 0, cd: 150, kind: 'shockwave',
          startup: 18, active: 10, recovery: 26, dmg: 96, hitstun: 28, kbX: 8, kbY: -9,
          proj: { speed: 8.5, w: 66, h: 50, life: 48, both: true, color: '#ff7a32', style: 'wave' },
          sfx: 'impact', color: '#ff7a32' },
        // 熔铁突进：中距离霸体冲撞，逼玩家拉开或完美防御（狂暴后冷却进一步缩短）
        { id: 'forge_3', name: '熔铁突进', icon: '⇢', cost: 0, cd: 125, kind: 'dash_slash',
          startup: 12, active: 10, recovery: 22, dmg: 124, hitstun: 28, kbX: 11, kbY: -6,
          box: B(66, -76, 122, 76), dashSpeed: 14, armor: 12, sfx: 'impact', color: '#ff9a3c' }
      ]
    },

    moon: {
      id: 'moon', name: '月蚀巫女·绫', short: '绫', boss: true,
      color: '#d29aff', accent: '#ffffff', dark: '#2b1448',
      hair: '#efe4ff', skin: '#fbe6df', cloth: '#592c86', cloth2: '#1c0e30',
      weapon: 'rings', scale: 2.30,
      stats: { hp: 1650, speed: 6.5, jump: 16.5, atk: 0.98, def: 0.96, weight: 1.00, airDash: 1 },
      ai: { aggro: 0.72, skillRate: 0.036, blockRate: 0.24, range: 270, dashRate: 0.010, boss: true },
      normals: {
        light: [
          n(9, 5, 12, 56, 18, 4.0, 0, B(58, -72, 86, 48), { name: 'light1', sfx: 'cast' }),
          n(10, 5, 14, 64, 20, 5.0, -3, B(62, -78, 92, 56), { name: 'light2', sfx: 'cast' })
        ],
        heavy: n(15, 7, 22, 112, 27, 8.0, -10, B(66, -80, 104, 74), { sfx: 'cast', launch: true }),
        airLight: n(8, 5, 11, 56, 17, 3.5, 1, B(54, -60, 84, 50), { sfx: 'cast' }),
        airHeavy: n(13, 7, 16, 100, 24, 6.0, 4, B(60, -58, 98, 68), { sfx: 'cast' }),
        dashAttack: n(10, 7, 15, 90, 22, 7.0, -3, B(62, -70, 96, 58), { sfx: 'cast' })
      },
      skills: [
        { id: 'moon_1', name: '蚀月连弹', icon: '☾', cost: 0, cd: 95, kind: 'projectile',
          startup: 11, active: 6, recovery: 18, dmg: 58, hitstun: 20, kbX: 5, kbY: -2,
          proj: { speed: 9.0, w: 36, h: 36, life: 88, count: 3, gap: 8, homing: 0.03, color: '#d29aff', style: 'orb' },
          sfx: 'cast', color: '#d29aff' },
        { id: 'moon_2', name: '月轮坠', icon: '⚡', cost: 0, cd: 155, kind: 'thunder_pillar',
          startup: 18, active: 12, recovery: 24, dmg: 76, hitstun: 24, kbX: 3, kbY: -11,
          strikes: 3, box: B(150, -190, 280, 380), sfx: 'thunder', color: '#e2b8ff' },
        { id: 'moon_3', name: '退影', icon: '◈', cost: 0, cd: 140, kind: 'backstep_bomb',
          startup: 4, active: 8, recovery: 16, dmg: 88, hitstun: 24, kbX: 8, kbY: -7,
          box: B(-10, -64, 134, 128), invuln: 12, sfx: 'cast', color: '#b57bff' },
        // 月轮升：近身升龙，把玩家挑空后接落雷 / 咒弹（与上挑连段呼应）
        { id: 'moon_4', name: '月轮升', icon: '▲', cost: 0, cd: 140, kind: 'uppercut',
          startup: 10, active: 12, recovery: 24, dmg: 112, hitstun: 36, kbX: 3, kbY: -15,
          box: B(46, -100, 92, 130), selfVy: -11, sfx: 'cast', color: '#d29aff' }
      ]
    },

    abyss: {
      id: 'abyss', name: '裂界之主·渊', short: '渊', boss: true, final: true,
      color: '#ff4d8d', accent: '#ffe0ee', dark: '#2d0a24',
      hair: '#1e0a1c', skin: '#f0d8e4', cloth: '#4f1038', cloth2: '#140512',
      weapon: 'void', scale: 2.55,
      stats: { hp: 2450, speed: 6.8, jump: 17.3, atk: 1.12, def: 1.05, weight: 1.45, airDash: 1 },
      ai: { aggro: 0.94, skillRate: 0.040, blockRate: 0.25, range: 170, dashRate: 0.014, boss: true, final: true },
      normals: {
        light: [
          n(8, 5, 11, 68, 19, 4.5, 0, B(58, -72, 90, 52), { name: 'light1', sfx: 'slash' }),
          n(8, 5, 12, 76, 20, 5.5, -2, B(62, -78, 96, 58), { name: 'light2', sfx: 'slash' }),
          n(10, 6, 16, 118, 26, 8.5, -10, B(68, -82, 110, 72), { name: 'light3', sfx: 'slashHeavy', launch: true, super: true })
        ],
        heavy: n(14, 7, 22, 152, 30, 11.0, -12, B(72, -80, 120, 84), { sfx: 'slashHeavy', guardBreak: true, launch: true, super: true, armor: 10 }),
        airLight: n(7, 5, 11, 66, 18, 4.0, 1, B(54, -62, 88, 54), { sfx: 'slash' }),
        airHeavy: n(12, 7, 16, 116, 26, 7.5, 5, B(62, -58, 104, 74), { sfx: 'slashHeavy', super: true }),
        dashAttack: n(9, 8, 15, 108, 24, 10.0, -5, B(66, -72, 108, 66), { sfx: 'slashHeavy', armor: 8 })
      },
      skills: [
        { id: 'abyss_1', name: '裂界斩', icon: '⇢', cost: 0, cd: 105, kind: 'dash_slash',
          startup: 9, active: 12, recovery: 18, dmg: 126, hitstun: 28, kbX: 10, kbY: -6,
          box: B(64, -76, 122, 78), dashSpeed: 16, invuln: 8, sfx: 'slashHeavy', color: '#ff4d8d' },
        { id: 'abyss_2', name: '渊星弹', icon: '☾', cost: 0, cd: 95, kind: 'projectile',
          startup: 10, active: 6, recovery: 16, dmg: 62, hitstun: 20, kbX: 5, kbY: -3,
          proj: { speed: 10, w: 38, h: 38, life: 90, count: 4, gap: 6, fan: 0.11, color: '#ff6fa8', style: 'orb' },
          sfx: 'cast', color: '#ff4d8d' },
        { id: 'abyss_3', name: '断界雷', icon: '⚡', cost: 0, cd: 150, kind: 'thunder_pillar',
          startup: 14, active: 14, recovery: 22, dmg: 82, hitstun: 24, kbX: 3, kbY: -11,
          strikes: 4, box: B(140, -200, 340, 400), sfx: 'thunder', color: '#ff4d8d' },
        // 渊狱冲拳：破防霸体突进重拳，对应玩家「爆气 + 觉醒」的正面压制
        { id: 'abyss_4', name: '渊狱冲拳', icon: '✊', cost: 0, cd: 135, kind: 'charge_punch',
          startup: 15, active: 12, recovery: 24, dmg: 148, hitstun: 32, kbX: 13.5, kbY: -8,
          box: B(76, -78, 128, 84), dashSpeed: 15, guardBreak: true, armor: 18, sfx: 'impact', color: '#ff4d8d' }
      ]
    }
  };

  RZ.makeEnemy = function (key, overrides) {
    const src = ENEMY_BASE[key] || BOSSES[key];
    const e = JSON.parse(JSON.stringify(src));
    if (overrides) Object.assign(e, overrides);
    return e;
  };

  /* ------------------ 关卡 ------------------ */
  RZ.STAGES = [
    {
      id: 1, name: '残响街道', en: 'ECHO STREET',
      theme: 'street', bgm: 'street',
      intro: '裂界第一层。霓虹雨幕下，游魂正循着灵压聚拢。',
      waves: [
        { label: '第一波', enemies: ['wisp', 'wisp'] },
        { label: '精英', enemies: ['wisp', 'shade'] }
      ],
      clearText: '街道的回声平息了，前方的钟楼传来沉闷钟声。'
    },
    {
      id: 2, name: '沉钟回廊', en: 'SILENT BELL',
      theme: 'bell', bgm: 'bell',
      intro: '停滞的钟摆悬在半空，咒印傀儡沿回廊缓步而来。',
      waves: [
        { label: '第一波', enemies: ['puppet', 'puppet'] },
        { label: '第二波', enemies: ['puppet', 'shade', 'wisp'] }
      ],
      clearText: '钟声重新走动。熔铁工坊的热浪从下一道门后溢出。'
    },
    {
      id: 3, name: '熔铁工坊', en: 'MOLTEN FORGE',
      theme: 'forge', bgm: 'forge',
      intro: '熔炉轰鸣，工坊的守护者「铸神」挡住了去路。',
      waves: [
        { label: '第一波', enemies: ['molten', 'molten'] },
        { label: 'BOSS', enemies: ['forge'], boss: true }
      ],
      clearText: '铸神轰然跪地。虚月的光穿透穹顶，指引通往神殿的路。'
    },
    {
      id: 4, name: '虚月神殿', en: 'ECLIPSE SHRINE',
      theme: 'moon', bgm: 'moon',
      intro: '满月被黑影吞食，巫女「绫」在祭坛上静静等候。',
      waves: [
        { label: '第一波', enemies: ['shade', 'puppet'] },
        { label: 'BOSS', enemies: ['moon'], boss: true }
      ],
      clearText: '月蚀散去，神殿尽头的界痕裂开了——最终之战就在眼前。'
    },
    {
      id: 5, name: '界痕之巅', en: 'RIFT APEX',
      theme: 'apex', bgm: 'apex',
      intro: '所有裂隙的源头。裂界之主「渊」自虚空睁开双眼。',
      waves: [
        { label: '前哨', enemies: ['shade', 'molten'] },
        { label: '最终BOSS', enemies: ['abyss'], boss: true }
      ],
      clearText: '界痕合拢，三界重归寂静。刻印者的名字被写入零式纪年。'
    }
  ];

  /* ------------------ 难度 ------------------ */
  // desc 必须与倍率字段一致（enemyAtk / enemyHp / aiTech / heal / score，aiDifficultyFactor 见 fighter.js）
  // aiTech：敌人 AI 的「空中受身」与「格挡后防反」概率——低难度不会，高难度会频繁解围
  RZ.DIFFICULTIES = [
    { id: 'easy', name: '轻 · 巡礼', desc: '敌血 -15% · 敌攻 -25% · 反应更慢 · 不会受身/防反 · 回血 35%', enemyAtk: 0.75, enemyHp: 0.85, heal: 0.35, score: 0.8, aiTech: { airTech: 0, counter: 0 } },
    { id: 'normal', name: '常 · 破界', desc: '标准平衡，推荐初次挑战 · 敌人偶尔受身/防反 · 回血 22%', enemyAtk: 1.00, enemyHp: 1.00, heal: 0.22, score: 1.0, aiTech: { airTech: 0.35, counter: 0.22 } },
    { id: 'hard', name: '极 · 零式', desc: '敌血 +20% · 敌攻 +30% · 反应更快 · 敌人频繁受身/防反 · 回血 12%', enemyAtk: 1.30, enemyHp: 1.20, heal: 0.12, score: 1.4, aiTech: { airTech: 0.65, counter: 0.42 } }
  ];

  /* ------------------ 方向派生命中（对标《死神vs火影》的 ↑/↓ 组合键） ------------------ */
  // 四名刻印者共用一套骨架，数值按各自普攻 / 重击派生：
  //   ↑ + 轻/重击：上挑（launcher）——把敌人高高挑飞，命中后可跳跃取消追击空中连段
  //   ↓ + 轻/重击（地面）：下段扫（sweep）——贴地扫倒，命中后敌人倒地
  //   空中 ↓ + 轻/重击：下劈（dive）——急速坠地，落地产生范围冲击
  // 动画沿用各角色 heavy / atk 图集（anim_render 里映射），招式名用于区分动作与提示。
  RZ.ROSTER.forEach(c => {
    const N = c.normals;
    const hv = N.heavy;
    const ah = N.airHeavy || N.airHeavy || N.light[N.light.length - 1];
    N.launcher = n(7, 7, 18, Math.round(hv.dmg * 0.84), 34, 2.5, -17.5, B(46, -96, 94, 138), {
      name: 'launcher', sfx: hv.sfx, guardBreak: false, launch: true, super: true,
      cancelFrom: 8, cancelTo: 18, jumpCancel: true, color: c.color
    });
    N.sweep = n(8, 6, 20, Math.round(N.light[N.light.length - 1].dmg * 0.92), 24, 7.5, 0, B(58, -22, 108, 48), {
      name: 'sweep', sfx: hv.sfx, knockdown: true, super: true, color: c.color
    });
    N.dive = n(5, 22, 10, Math.round(ah.dmg * 0.92), 24, 4.5, 0, B(40, 0, 92, 96), {
      name: 'dive', sfx: ah.sfx, super: true, dive: true, spike: true, color: c.color
    });
    // 投技：贴身按住朝向 + 重击（远距离同输入是前冲突进）。无视防御 / 霸体，命中直接砸倒。
    N.throw = n(8, 5, 24, Math.round(hv.dmg * ({ rin: 0.82, rengai: 0.96, yalan: 0.80, zero: 0.88 }[c.id] || 0.85)),
      40, 9, 0, B(50, -66, 92, 84), {
        name: 'throw', sfx: 'impact', super: true, unblockable: true, ignoreArmor: true,
        knockdown: true, throwMove: true, color: c.color
      });
  });

  /* ------------------ 援护技（队伍支援） ------------------
     四名刻印者互为援护：战斗中呼叫队友短暂入场出招后离场，共用冷却 RZ.ASSIST_CD。
     技能脚本直接复用 fighter.js 既有 kind，命中收益（连击 / 回气 / 击杀）记在玩家身上。 */
  RZ.ASSIST_CD = 780;   // 13 秒
  const ASSIST_DEFS = {
    rin: {
      id: 'rin_assist', name: '援护 · 瞬羽斩', icon: '⇢', cost: 0, cd: 0,
      kind: 'dash_slash', startup: 6, active: 10, recovery: 14,
      dmg: 92, hitstun: 26, kbX: 8.5, kbY: -8, box: B(56, -70, 114, 74),
      dashSpeed: 16, sfx: 'slashHeavy', color: '#7ce9ff'
    },
    rengai: {
      id: 'rengai_assist', name: '援护 · 炎牙升', icon: '▲', cost: 0, cd: 0,
      kind: 'uppercut', startup: 6, active: 12, recovery: 18,
      dmg: 104, hitstun: 38, kbX: 3, kbY: -17, box: B(46, -100, 94, 130),
      selfVy: -9.5, armor: 6, sfx: 'impact', color: '#ffb05a'
    },
    yalan: {
      id: 'yalan_assist', name: '援护 · 影缚锁', icon: '⛓', cost: 0, cd: 0,
      kind: 'chain', startup: 10, active: 8, recovery: 18,
      dmg: 64, hitstun: 40, kbX: 0, kbY: 0, bind: true,
      range: 430, box: B(180, -46, 360, 90), sfx: 'bind', color: '#9e63e8'
    },
    zero: {
      id: 'zero_assist', name: '援护 · 雷狱阵', icon: '⚡', cost: 0, cd: 0,
      kind: 'thunder_pillar', startup: 12, active: 14, recovery: 18,
      dmg: 62, hitstun: 24, kbX: 3.5, kbY: -8,
      strikes: 3, box: B(150, -170, 260, 340), sfx: 'thunder', color: '#ffe066'
    },
    shade: {
      id: 'shade_assist', name: '援护 · 影袭', icon: '⇢', cost: 0, cd: 0,
      kind: 'dash_slash', startup: 5, active: 10, recovery: 14,
      dmg: 88, hitstun: 24, kbX: 8.5, kbY: -7, box: B(56, -70, 108, 68),
      dashSpeed: 16, sfx: 'slashHeavy', color: '#9f8cff'
    },
    forge: {
      id: 'forge_assist', name: '援护 · 铸神崩拳', icon: '✊', cost: 0, cd: 0,
      kind: 'charge_punch', startup: 10, active: 11, recovery: 18,
      dmg: 102, hitstun: 30, kbX: 11, kbY: -6, box: B(72, -72, 118, 78),
      dashSpeed: 12, guardBreak: true, armor: 12, sfx: 'impact', color: '#ff9a3c'
    },
    moon: {
      id: 'moon_assist', name: '援护 · 月轮坠', icon: '⚡', cost: 0, cd: 0,
      kind: 'thunder_pillar', startup: 11, active: 14, recovery: 18,
      dmg: 54, hitstun: 24, kbX: 3, kbY: -9,
      strikes: 3, box: B(150, -170, 260, 340), sfx: 'thunder', color: '#e2b8ff'
    },
    abyss: {
      id: 'abyss_assist', name: '援护 · 裂界斩', icon: '⇢', cost: 0, cd: 0,
      kind: 'dash_slash', startup: 6, active: 11, recovery: 15,
      dmg: 96, hitstun: 26, kbX: 9, kbY: -7, box: B(60, -74, 112, 74),
      dashSpeed: 15, invuln: 6, sfx: 'slashHeavy', color: '#ff4d8d'
    }
  };
  RZ.ROSTER.forEach(c => {
    if (ASSIST_DEFS[c.id]) c.assist = Object.assign({}, ASSIST_DEFS[c.id], { assist: true });
  });

  /* ------------------ 爆气 · 觉醒（对标《死神vs火影》的爆气） ------------------
     气槽过半按「爆气」键消耗 50 气，10 秒内全属性强化并附带角色专属觉醒增益；
     与 100 气的奥义互斥：是攒满放奥义，还是半气就爆气压制，由玩家取舍。 */
  RZ.AWAKEN_COST = 50;
  RZ.AWAKEN_TIME = 600;   // 10 秒
  const AWAKEN_DEFS = {
    rin: {
      id: 'rin_awaken', name: '霜羽·极', desc: '空中冲刺 +1 · 空中伤害 +18% · 移速 +14%',
      atk: 1.16, speed: 1.14, airDmg: 1.18, airDash: 1, color: '#bff3ff', aura: '#7ce9ff'
    },
    rengai: {
      id: 'rengai_awaken', name: '焦骨·暴', desc: '出招自带 10 帧霸体 · 攻击 +20%',
      atk: 1.20, speed: 1.10, armor: 10, color: '#ffc27a', aura: '#ff8a3d'
    },
    yalan: {
      id: 'yalan_awaken', name: '蚀月·终', desc: '技能冷却 -50% · 术式/奥义伤害 +18%',
      atk: 1.14, speed: 1.12, cdHaste: true, skillDmg: 1.18, color: '#e2c2ff', aura: '#b57bff'
    },
    zero: {
      id: 'zero_awaken', name: '天罚·临', desc: '所受伤害 -25% · 技能/奥义伤害 +15%',
      atk: 1.16, speed: 1.12, takenMul: 0.75, skillDmg: 1.15, color: '#fff0a0', aura: '#ffd45c'
    },
    shade: {
      id: 'shade_awaken', name: '无相·瞬', desc: '移速 +20% · 空中瞬步 +1 · 技能强化（范围/弹数）',
      atk: 1.15, speed: 1.20, airDash: 1, color: '#cbb8ff', aura: '#8f7cf0'
    },
    forge: {
      id: 'forge_awaken', name: '焦骨·熔神', desc: '出招自带 12 帧霸体 · 攻击 +22% · 所受伤害 -12%',
      atk: 1.22, speed: 1.06, armor: 12, takenMul: 0.88, color: '#ffd08a', aura: '#ff8a3d'
    },
    moon: {
      id: 'moon_awaken', name: '蚀月·无缺', desc: '技能冷却 -50% · 术式/奥义伤害 +20% · 技能强化（范围/弹数）',
      atk: 1.16, speed: 1.10, cdHaste: true, skillDmg: 1.20, color: '#f0dcff', aura: '#d29aff'
    },
    abyss: {
      id: 'abyss_awaken', name: '裂界·真渊', desc: '攻击 +22% · 移速 +12% · 所受伤害 -18% · 技能强化（范围/弹数）',
      atk: 1.22, speed: 1.12, takenMul: 0.82, color: '#ffc0d8', aura: '#ff4d8d'
    }
  };
  RZ.ROSTER.forEach(c => {
    if (AWAKEN_DEFS[c.id]) c.awaken = Object.assign({}, AWAKEN_DEFS[c.id]);
    // 觉醒形态下的技能强化：判定盒 +16%、投射物尺寸/速度 +10%、弹数/落雷 +1、吸附范围 +15%
    if (c.awaken && !c.awaken.boost) c.awaken.boost = { box: 1.16, extra: 1, speed: 1.10 };
  });

  RZ.GUARD_MAX = 100;   // 防御槽：格挡消耗，磨空破防

  /* ------------------ 专属被动（每名刻印者常驻的角色特色） ------------------ */
  const PASSIVE_DEFS = {
    rin: {
      id: 'rin_passive', name: '霜羽轻盈', desc: '空中伤害 +10% · 命中回气 +20%', style: '空连滞空更久',
      airLift: 2, airDmg: 1.10, qiGain: 1.20
    },
    rengai: {
      id: 'rengai_passive', name: '熔核不屈', desc: '所受伤害 -8% · 技能与强化招式自带 4 帧霸体', style: '空中重击砸落',
      airSpike: true, takenMul: 0.92, armor: 4
    },
    yalan: {
      id: 'yalan_passive', name: '蚀月回响', desc: '技能冷却 -15% · 技能耗气 -10%', style: '空中技能命中回 6 气',
      airRefund: 6, cdHaste: 1.18, costMul: 0.90
    },
    zero: {
      id: 'zero_passive', name: '镇界之盾', desc: '防御槽上限 +25 · 格挡对防御槽的消耗 -35%', style: '完防多 3 帧',
      parryBonus: 3, guardMax: 25, guardDmg: 0.65
    },
    shade: {
      id: 'shade_passive', name: '残影步', desc: '技能冷却推进 +15% · 命中回气 +15%', style: '空中二击刷新瞬步',
      dashReset: true, cdHaste: 1.15, qiGain: 1.15
    },
    forge: {
      id: 'forge_passive', name: '熔炉不熄', desc: '所受伤害 -10% · 技能与强化招式自带 5 帧霸体', style: '削防增强',
      guardPressure: 1.35, takenMul: 0.90, armor: 5
    },
    moon: {
      id: 'moon_passive', name: '月华流转', desc: '技能冷却推进 +20% · 技能耗气 -12%', style: '完防减 1 秒技能冷却',
      parryHaste: 60, cdHaste: 1.20, costMul: 0.88
    },
    abyss: {
      id: 'abyss_passive', name: '界主威压', desc: '技能冷却推进 +10% · 技能耗气 -10% · 命中回气 +10%', style: '每三连击回 8 气',
      chainQi: 8, cdHaste: 1.10, costMul: 0.90, qiGain: 1.10
    }
  };
  RZ.ROSTER.forEach(c => {
    if (PASSIVE_DEFS[c.id]) {
      c.passive = Object.assign({}, PASSIVE_DEFS[c.id]);
      c.passive.desc = c.passive.style + ' · ' + c.passive.desc;
    }
  });

  /* ------------------ 换人 · 协战（3 人小队 TAG） ------------------
     每关小队 = 主战刻印者 + 援护搭档 + 第三名刻印者，三人各自持有体力；
     按「换人」键（T / 触屏）与下一位存活队友轮换登场，换人瞬间带无敌与入场冲击；
     主战倒下时自动换上存活队友，全员倒下才算挑战失败。气槽全队共享。 */
  RZ.TAG_CD = 300;   // 5 秒

  /* ------------------ 连段试炼（选人页「连段试炼」进入的自由练习场） ------------------ */
  // 普通远攻独立于三项耗气技能。
  RZ.ROSTER.forEach(c => {
    const blade = /blade|sword|katana|claw|scythe/.test(c.weapon);
    c.ranged = {
      id: c.id + '_ranged', name: blade ? '飞刃' : '气弹', kind: 'projectile',
      basicShot: true, cost: 0, cd: 32, startup: 7, active: 4, recovery: 13,
      dmg: 36, hitstun: 13, blockstun: 6, kbX: 4, kbY: -1.5, color: c.color,
      proj: { speed: 17, w: 22, h: 16, life: 88, style: blade ? 'blade' : 'orb', color: c.color }
    };
  });

  RZ.TRIAL_ITEMS = [
    { id: 'combo5', name: '打出 5 连击' },
    { id: 'combo8', name: '打出 8 连击' },
    { id: 'launcherAir', name: '上挑 → 跳跃取消 → 空中追击' },
    { id: 'diveHit', name: '空中下劈命中' },
    { id: 'throwHit', name: '投技命中' },
    { id: 'awaken', name: '爆气 · 觉醒' },
    { id: 'ultHit', name: '奥义命中' }
  ];

  /* 敌人 / Boss 同样获得「上挑」与「投技」（按各自重击派生），AI 会用它们挑空连段与破防 */
  Object.keys(ENEMY_BASE).concat(Object.keys(BOSSES)).forEach(k => {
    const e = ENEMY_BASE[k] || BOSSES[k];
    if (!e || !e.normals) return;
    const N = e.normals, hv = N.heavy || N.light[N.light.length - 1];
    if (!N.launcher) {
      N.launcher = n(9, 6, 20, Math.round(hv.dmg * 0.8), 34, 2.5, -16.5, B(48, -96, 98, 138), {
        name: 'launcher', sfx: hv.sfx, launch: true, super: true,
        cancelFrom: 9, cancelTo: 20, jumpCancel: true, color: e.color
      });
    }
    if (!N.throw) {
      N.throw = n(9, 5, 26, Math.round(hv.dmg * 0.82), 40, 9, 0, B(50, -66, 92, 84), {
        name: 'throw', sfx: 'impact', super: true, unblockable: true, ignoreArmor: true,
        knockdown: true, throwMove: true, color: e.color
      });
    }
  });

  /* ------------------ 剧情对白（每关开场 · 战斗内可跳过） ------------------
     who: 'player' 为主战刻印者；'narr' 为旁白（无头像）；其余为敌人 / 首领 id。
     对白播放期间战场冻结，按任意战斗键 / 触屏键继续；同一句未播完时先补全整句。 */
  RZ.STORY = {
    1: {
      pre: [
        { who: 'narr', text: '裂界第一层 · 残响街道。霓虹被雨幕揉碎，游魂循着灵压聚拢。' },
        { who: 'player', text: '灵压浓度比记录里高出三倍……这一层，已经被啃穿了。' },
        { who: 'wisp', text: '（游魂的低鸣在雨里此起彼伏，一步步逼近）' },
        { who: 'player', text: '先清掉这一层。别让它们聚成潮。' }
      ]
    },
    2: {
      pre: [
        { who: 'narr', text: '沉钟回廊。钟摆悬停在半空，像被谁按下了暂停。' },
        { who: 'puppet', text: '「……擅入者……退去……」' },
        { who: 'player', text: '傀儡没有痛觉——但牵着它们的那根咒线，一定有。' }
      ]
    },
    3: {
      pre: [
        { who: 'forge', text: '炉火千年不熄。就凭你，也想穿过熔铁工坊？' },
        { who: 'player', text: '炉火很旺。正好——拿来淬我的刃。' },
        { who: 'forge', text: '好胆！那就让「铸神」亲手把你锻成铁渣！' }
      ]
    },
    4: {
      pre: [
        { who: 'moon', text: '月亮缺了一半。你知道另一半去了哪里吗？' },
        { who: 'player', text: '我不关心月亮。我只关心界痕的源头。' },
        { who: 'moon', text: '那就留在神殿里，慢慢猜吧。' }
      ]
    },
    5: {
      pre: [
        { who: 'narr', text: '界痕之巅。所有裂隙的源头，在穹顶之上睁开双眼。' },
        { who: 'abyss', text: '你一路斩断的，不过是我的影子。' },
        { who: 'player', text: '那就把本体也一起斩了。' },
        { who: 'abyss', text: '来吧，刻印者——让我看看你的「零式」。' }
      ]
    }
  };

  RZ.getCharacter = function (id) {
    return RZ.ROSTER.find(c => c.id === id) || RZ.ROSTER[0];
  };
})(window.RZ);
