/* ============================================================
   H3 动作精灵渲染层
   用本地 MiniMax-H3 生成的透明序列帧图集驱动战斗角色动作；
   某动作缺图时返回 false，由 chibi_render 回退到静态立绘姿态变换。
   ============================================================ */
window.RZ = window.RZ || {};

(function (RZ) {
  'use strict';

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const images = {};
  // 按解码后的 RGBA 体积限制强引用，避免多次换人后保留整套图集。
  const recent = new Map();

  let bytes = 0;

  // 给图集 URL 带上版本号，素材更新后浏览器不会继续用旧缓存
  function cacheUrl(u) {
    return RZ.ANIM_REV ? u + '?v=' + RZ.ANIM_REV : u;
  }

  const loadedMeta = new Map();
  const failedCompact = new Set();
  const optionalWarm = new Set();
  const sizeOf = m => m.fw * m.fh * m.rows * m.cols * 4;
  const budget = () => RZ.Perf ? RZ.Perf.cacheLimit : 192 * 1048576;
  function chosenMeta(key) {
    const m = (RZ.ANIM_META || {})[key];
    const compact = (RZ.ANIM_COMPACT || {})[key];
    return m && RZ.Perf?.tier > 0 && compact && !failedCompact.has(key) ? {...m,...compact} : m;
  }
  function release(key) {
    bytes -= recent.get(key) || 0;
    recent.delete(key);
    loadedMeta.delete(key);
    optionalWarm.delete(key);
    delete images[key];
  }
  function trim(limit = budget()) {
    while (recent.size && bytes > limit) {
      // Evict speculative/unplayed prefetches before visible fighter poses.
      const speculative = [...recent.keys()].find(k=>optionalWarm.has(k));
      release(speculative || recent.keys().next().value);
    }
  }
  function preload(id) {
    if (!id) return;
    const has = a => !!(RZ.ANIM_META || {})[id+'_'+a]?.authored;
    // Warm common body/attack trajectories first. Dedicated normals no longer
    // compete against three enormous legacy atlases for an unused fallback.
    const core = new Set(['idle','run','hurt','guard']);
    for(const a of ['light1','light2','light3']) if(has(a)) core.add(a);
    if (!['light1','light2','light3'].every(has) && id !== 'forge') {
      const curated = curatedSources(id);
      if (curated.size) for(const a of curated) core.add(a);
      else {
        core.add('atk');
        const trim=(RZ.ANIM_TRIM||{})[id+'_atk'];
        // The selector routes a repeated third hit to heavy instead.
        if(trim?.light2 && trim?.light3 && trim.light2[1]===trim.light3[1]) core.add('heavy');
      }
    }
    if(has('skill1')) core.add('skill1');
    else core.add('skill');
    // Warm only core requests unconditionally; preserve space for other fighters.
    for(const a of core) clip(id,a);
    for(const a of ['skill2','skill3','ult','ranged','sweep','dashAttack','dive','airHeavy','heavy','jump','launcher']) {
      if(core.has(a)) continue;
      if(!has(a) && a !== 'jump' && a !== 'launcher') continue;
      const k=id+'_'+a, m=chosenMeta(k);
      if(m && (images[k] || bytes+sizeOf(m) <= budget()*.75)) clip(id,a,true);
    }
  }

  function clip(id, act, prefetch = false) {
    const key = id + '_' + act;
    let img = images[key], m = loadedMeta.get(key) || chosenMeta(key);
    if (!m) return null;
    // If a standalone host omitted a compact resource, try the original once.
    // Keep existing ready atlases through automatic quality changes; a new
    // allocation uses the current tier, so the cache shrinks progressively.
    if (img?._compactError) {
      failedCompact.add(key);
      release(key); img = null; m = chosenMeta(key);
    }
    const size = sizeOf(m);
    if (!prefetch) optionalWarm.delete(key);
    if (!img) {
      if(prefetch) optionalWarm.add(key);
      img = new Image();
      img.decoding = 'async';
      if(m.src.startsWith('miniprogram/')) img.onerror = () => { img._compactError = true; };
      img.src = cacheUrl(m.src);
      images[key] = img;
      loadedMeta.set(key,m);
      bytes += size;
      if (img.decode) img.decode().catch(() => {});
    }
    // Test/preview integrations may supply a ready image directly. Track it too.
    if(!recent.has(key) && !loadedMeta.has(key)) {loadedMeta.set(key,m);bytes+=size;}
    recent.delete(key);
    recent.set(key, size);
    trim();
    if (!images[key] || !img.complete || !img.naturalWidth) return null;
    return { m, img, key };
  }

  /* -------- 读取帧区间 [s,e]（含首尾） -------- */
  function rangeOf(c, variant) {
    const trims = RZ.ANIM_TRIM || {};
    const t = trims[c.key] || trims[c.m.id + '_' + c.m.act];
    const last = c.m.count - 1;
    if (t) {
      const r = (variant && t[variant]) || t.default || t.all;
      if (r) return { s: clamp(r[0] | 0, 0, last), bs: clamp(r[1] | 0, 0, last), be: clamp(r[2] | 0, 0, last), e: clamp(r[3] | 0, 0, last) };
    }
    const beats = c.m.beats;
    if (beats && beats.length) {
      // 多段命中（如连续两刀）：轻击 1/2/3 依次取对应段
      const mm = /light(\d)|airLight(\d)/.exec(variant || '');
      const li = mm ? parseInt(mm[1] || mm[2], 10) - 1 : -1;
      if (li >= 0 && beats.length > 1) {
        if (li < beats.length - 1 || (variant || '').indexOf('3') >= 0) {
          const b = beats[Math.min(li, beats.length - 1)];
          const prevEnd = li > 0 ? beats[li - 1][1] : 0;
          const s = Math.max(0, prevEnd - 2);
          return { s, bs: Math.max(s, b[0] - 2), be: Math.min(last, b[1] + 2), e: Math.min(last, b[1] + 10) };
        }
      }
      const bs = beats[0][0], be = beats[beats.length - 1][1];
      return { s: 0, bs: clamp(bs, 0, last), be: clamp(be, 0, last), e: last };
    }
    return { s: 0, bs: Math.round(last * 0.34), be: Math.round(last * 0.62), e: last };
  }

  function loopOf(c) {
    const L = (RZ.ANIM_LOOP || {})[c.key];
    if (L && L.length === 2) return { s: L[0], e: L[1] };
    return { s: 0, e: c.m.count - 1 };
  }

  // Curated source cels: the old energy-only trim cut three punches/slashes
  // from one swipe and sometimes played its recovery as the next impact.
  // Each phase now follows a visibly different, complete weapon trajectory.
  const rinNormals = {
    light1: { atlas:'atk', startup:[9,11,13,15], active:[16,18,20,23], recovery:[24,26,28,32,37,40,42,45,47] },
    light2: { atlas:'heavy', startup:[0,2,4,8], linked:[2,4,6,8], active:[9,10,11,12], recovery:[13,14,15,16,17,['atk',41],['atk',43],['atk',45],['atk',47]] },
    light3: { atlas:'launcher', startup:[0,3,5,7,8,9], linked:[4,5,6,7,8,9], active:[10,11,12,14,16,18], recovery:[19,20,22,24,25,26,27,28,29,30,31,32,33,34,35,36] }
  };
  const normalSpecs = {
    rin:rinNormals,
    zero: {
      light1: {"atlas":"atk","startup":[2,4,6,7,8,9],"active":[10,11,12,13,14],"recovery":[16,20,28,37,42,43,44,46,48,50,52]},
      light2: {"atlas":"atk","startup":[33,34,35,36,37],"linked":[34,35,36,37],"active":[38,39,40,41,42],"recovery":[43,44,45,46,47,48,49,50,51,52,53,55]},
      light3: {"atlas":"heavy","startup":[0,2,3,4,5,6,7,8,10],"linked":[3,4,5,6,7,8,10],"active":[11,12,14,14,15,16,17],"recovery":[18,19,20,21,22,23,24,25,26,27]},
    },
    yalan: {
      light1: {"atlas":"atk","startup":[4,6,8,10,11],"active":[12,13,14,15],"recovery":[16,19,26,34,41,42,43,49,51]},
      light2: {"atlas":"atk","startup":[40,41,42,43,44],"linked":[40,41,42,43,44],"active":[45,46,47,48],"recovery":[49,50,51,52,53,54,55]},
      light3: {"atlas":"heavy","startup":[0,3,5,6,8,10,12],"linked":[4,5,6,8,10,12],"active":[13,14,15,16,17,18],"recovery":[19,20,21,22,23,24,25,26,27]},
    },
    shade: {
      light1: {"atlas":"atk","startup":[10,13,16],"active":[17,18,19],"recovery":[20,21,22,35,41,45,46,50]},
      light2: {"atlas":"heavy","startup":[18,19,20],"linked":[18,19,20],"active":[21,22,23],"recovery":[24,25,26,27]},
      light3: {"atlas":"heavy","startup":[2,3,4,5,6],"linked":[3,4,5,6],"active":[7,8,9,10,11],"recovery":[12,13,14,15,16,17,18,19,23,24,25,26,27]},
    },
  };
  function curatedSources(id) {
    const result = new Set();
    for (const spec of Object.values(normalSpecs[id] || {})) {
      result.add(spec.atlas);
      for (const phase of ['startup','linked','active','recovery'])
        for (const cel of spec[phase] || []) if (Array.isArray(cel)) result.add(cel[0]);
    }
    return result;
  }
  function curatedNormal(f) {
    if (!normalSpecs[f.char?.id] || f.state !== 'attack') return null;
    const A = f.currentAction || {}, spec = normalSpecs[f.char.id][A.name];
    if (!spec) return null;
    const fr = f.stateFrame || 0, su = A.startup || 4, ac = A.active || 4, rec = A.recovery || 9;
    const phase = fr < su ? 'startup' : fr < su+ac ? 'active' : 'recovery';
    const ticks = phase === 'startup' ? su : phase === 'active' ? ac : rec;
    const elapsed = phase === 'startup' ? fr : phase === 'active' ? fr-su : fr-su-ac;
    const cels = phase === 'startup' && A.linked && spec.linked ? spec.linked : spec[phase];
    const i = Math.round(clamp(elapsed / Math.max(1,ticks-1),0,1)*(cels.length-1));
    const cel = cels[i];
    return { atlas:Array.isArray(cel)?cel[0]:spec.atlas, fi:Array.isArray(cel)?cel[1]:cel, phase };
  }

  /* -------- 计算当前应显示的帧号 -------- */
  // 每套图集只取一次腾空，依次为离地、滞空、收腿结束、触地。
  const jumpFrames = {
    rin:[9,19,25,30], forge:[10,16,21,26], molten:[9,16,20,22],
    abyss:[10,16,21,24], moon:[8,15,24,30], puppet:[16,22,26,30],
    rengai:[21,24,26,29], shade:[21,24,25,29], wisp:[9,19,25,35],
    yalan:[9,15,19,23], zero:[10,17,21,26]
  };
  function frameIndex(f, c, t) {
    if (c.curated) return {fi:clamp(c.curated.fi,0,c.m.count-1),phase:c.curated.phase};
    const m = c.m, id = f.char.id;
    const st = f.state;
    const fr = f.stateFrame || 0;
    const last = m.count - 1;

    if (st === 'idle') {
      if (m.diveLanding && f.diveLandT > 0) return {fi:f.diveLandT>=4?4:5,phase:'landing'};
      const L = loopOf(c), len = L.e - L.s + 1;
      const fi = L.s + Math.floor((t * (m.fps || 24) * 0.9 / 60 + (f.uid || 1) * 7.3) % len);
      return { fi, loop: true };
    }
    if (st === 'run') {
      const L = loopOf(c), len = L.e - L.s + 1;

      const fi = L.s + Math.floor(((f.runPhase || 0) * Math.min(24, (m.fps || 12) * 2) / 60 + (f.uid || 1) * 3.1) % len);
      return { fi, loop: true };
    }
    if (st === 'jump') {
      const [start, apex, fall, land] = jumpFrames[id] || jumpFrames.rin;
      const vy = f.vy || 0;
      let fi;
      if (vy < 0) {
        fi = apex - (apex - start) * clamp(-vy / (f.jumpSpeed || 18), 0, 1);
      } else {
        // 走出台边、下穿、空招结束都从当前下落速度接续，最后几步才伸腿。
        const gap = f.onGround ? 0 : (f.floorGap == null ? Infinity : f.floorGap);
        const near = 1 - clamp(gap / (4 * vy + 6), 0, 1);
        const drift = apex + (fall - apex) * clamp(vy / RZ.MAX_FALL, 0, 1);
        fi = drift + (land - drift) * near;
      }
      return { fi: Math.min(last, Math.round(fi)) };
    }
    if (st === 'hit' || st === 'stun') {
      // 受击：3 帧内快速后仰到受击峰值并定格，硬直期间由 poseOf 叠加颤抖
      const peak = Math.min(Math.round(last * 0.62), Math.max(4, Math.round(last * 0.45)));
      // 顿帧锁在受击姿势而非待机首帧。
      const top = Math.min(peak, Math.floor((fr + 1) * 2.6));
      if (f.state === 'stun' && fr < 6) return { fi: Math.min(Math.round(last * 0.70), Math.floor((fr + 1) * 2.8)) };
      return { fi: top };
    }
    if (st === 'down' || st === 'ko') {
      return { fi: Math.min(last, Math.floor(fr * m.count / 34)) };
    }
    if (st === 'win') {
      const L = loopOf(c), len = L.e - L.s + 1;
      return { fi: L.s + Math.floor((t * (m.fps || 24) / 60 + (f.uid || 1) * 5) % len), loop: true };
    }
    if (st === 'guard') {
      // 起手 8 帧进入防御姿态，之后在最佳循环区间内保持轻微呼吸
      const L = loopOf(c), len = L.e - L.s + 1;
      const enter = 8;
      if (fr < enter && L.s > 0) return { fi: Math.round(L.s * (fr / enter)) };
      return { fi: L.s + Math.floor((t * (m.fps || 12) / 60) % len), loop: true };
    }
    if (st === 'crouch') {
      const L = loopOf(c);
      return { fi: L.s };
    }
    if (st === 'attack' || st === 'skill' || st === 'ult') {
      const A = f.currentAction || {};
      const su = A.startup || 6, ac = A.active || 6, rec = A.recovery || 12;
      const total = Math.max(1, su + ac + rec);
      const variant = st === 'skill' || st === 'ult' ? (A.skillId || A.name || '') : (A.name || '');
      const r = rangeOf(c, variant);
      // 空中俯冲始终停留在空中姿势，触地帧由真实落地事件选择。
      if (m.diveLanding && A.dive) {
        if (fr < su) return {fi:fr < Math.ceil(su/2)?0:1,phase:'startup'};
        return {fi:fr < su+3?2:3,phase:'active'};
      }
      // 独立多段奥义按实际有效帧事件分配姿势，而不是把一次挥击拉长到整个奥义。
      if (m.authored && Array.isArray(m.activeTimeline) && fr >= su) {
        const recovering = fr >= su + ac;
        const elapsed = recovering && !m.timelineRecovery ? ac - 1 : fr - su;
        let fi=m.activeTimeline[0][1];
        for (const key of m.activeTimeline) {
          if (key[0]>elapsed) break;
          fi=key[1];
        }
        // Keep the last actual attack pose, then progress through the authored
        // follow-through instead of hard-cutting to the last cel on recovery.
        if (recovering && !m.timelineRecovery) {
          const p = clamp((fr - su - ac + 1) / Math.max(1, rec), 0, 1);
          fi = Math.round(fi + (last - fi) * (1 - (1-p)*(1-p)));
        }
        return {fi:clamp(fi,0,last),phase:recovering?'recovery':'active'};
      }
      if (m.authored && fr < su) {
        // Anticipation cels must not already show the strike before its active window.
        const end = Math.max(r.s, r.bs - 1);
        const p = su > 1 ? fr / (su - 1) : 0;
        return {fi:Math.round(r.s + (end-r.s)*p),phase:'startup'};
      }
      if (fr < su) {
        // 起手：缓入蓄势，最多推进 1.8 帧/游戏帧，避免多段区间跳帧
        const p = fr / Math.max(1, su);
        const e = 0.35 * p + 0.65 * p * p;
        const s0 = Math.max(r.s, r.bs - Math.ceil(su * 1.8));
        return { fi: Math.round(s0 + (r.bs - s0) * e), phase: 'startup' };
      }
      if (fr < su + ac) {
        // 让挥击贯穿整个有效期，命中停顿由战斗时钟控制。
        // 命中即推进到挥击重心，停顿结束后只向收势方向继续。
        const progress = ac === 1 ? 1 : (fr - su) / (ac - 1);
        // Continuously sampled motion already includes acceleration and
        // deceleration. Preserve its ordered cels during actual hitstop too.
        const p = !(m.sourceMotion || m.linearTiming) && A.impactFrame != null && fr >= A.impactFrame ? Math.max(.48, progress) : progress;
        const e = (m.sourceMotion || m.linearTiming) ? p : p * (1.35 - .35 * p);
        return { fi: Math.round(r.bs + (r.be - r.bs) * e), phase: 'active', impact: fr <= su + 1 };
      }
      if (fr < total) {
        // 收招：缓出跟随，限制推进速率，杜绝把整张图集跳着放成频闪
        const p = (fr - su - ac + (m.authored ? 1 : 0)) / Math.max(1, rec);
        const e = (m.sourceMotion || m.linearTiming) ? p : 1 - (1 - p) * (1 - p);
        const span = Math.min(Math.max(0, r.e - r.be), Math.ceil(rec * 1.6));
        return { fi: Math.round(r.be + span * e), phase: 'recovery' };
      }
      return { fi: r.e, phase: 'end' };
    }
    return null;
  }

  /* -------- 动作姿态：按状态给动作帧叠加身体倾斜 / 挤压 / 翻转（让同一图集也能区分招式） -------- */
  function poseOf(f, t, c) {
    const st = f.state;
    const fr = f.stateFrame || 0;
    const uid = f.uid || 1;
    // Dedicated art already encodes body lean, crouch, weapon extension and
    // follow-through. Applying the fallback rig on top makes it rubbery and
    // slides the feet; real fighter physics, hitstop and weapon FX supply impact.
    if (c?.curated || c?.m.authored && (st === 'attack' || st === 'skill' || st === 'ult' || c.m.diveLanding && st === 'idle'))
      return {rot:0,sx:1,sy:1,ox:0,oy:0,spin:0};
    let rot = 0, sx = 1, sy = 1, ox = 0, oy = 0;
    const breathe = Math.sin(t * 0.07 + uid * 1.3);

    if (st === 'idle') {
      sy = 1 + breathe * 0.012;
      sx = 1 - breathe * 0.006;
      oy = breathe * 1.0;
    } else if (st === 'run') {
      const spd = clamp(Math.abs(f.vx || 8.5) / 8.5, 0.6, 1.45);
      const s = Math.sin((f.runPhase || 0) * 0.42 + uid);
      rot = 0.075 * spd + s * 0.014;
      oy = -Math.abs(s) * 5 * spd;
      sy = 0.992 + Math.abs(s) * 0.024;
      sx = 1 - Math.abs(s) * 0.012;
    } else if (st === 'jump') {
      const vy = f.vy || 0;
      rot = clamp(vy / 64, -0.20, 0.24);
      const lift = clamp(-vy / 12, 0, 1);
      sy = 1 + .045 * lift;
      sx = 1 - .025 * lift;
    } else if (st === 'crouch') {
      sy = 0.80; sx = 1.08; oy = 4; rot = 0.02;
    } else if (st === 'guard') {
      rot = -0.05; sx = 1.03; sy = 0.955; ox = -4;
      if ((f.guardFlash || 0) > 0) { rot -= 0.04; ox -= 3; }
    } else if (st === 'hit' || st === 'stun') {
      const force = Math.min(3, f.hitGrade || 1);
      const recoil = Math.max(0, 1 - fr / (6 + force * 2));
      const shake = st === 'stun' ? Math.sin(fr * 1.5 + uid) * .026 : 0;
      rot = -.075 - (.065 + .055 * force) * recoil + shake;
      sx = 1 + .035 * recoil; sy = 1 - .035 * recoil;
      ox = -(3 + 3 * force) * recoil;
      if (f.onGround) oy = 1;
    } else if (st === 'down' || st === 'ko') {
      const k = Math.min(1, fr / 9);
      rot = -1.32 * k; ox = -24 * k; oy = 5 * k;
    } else if (st === 'win') {
      oy = -Math.abs(Math.sin(t * 0.085 + uid)) * 9;
      rot = 0.014 * Math.sin(t * 0.06);
    } else if (st === 'attack' || st === 'skill' || st === 'ult') {
      const A = f.currentAction || {};
      const su = A.startup || 6, ac = A.active || 6, rec = A.recovery || 12;
      let sw = 0;
      if (fr < su) sw = -0.5 * (fr / Math.max(1, su));            // 起手蓄势（后仰）
      else if (fr < su + ac) sw = 1;                              // 有效帧前压
      else sw = Math.max(0, 1 - (fr - su - ac) / Math.max(1, rec)); // 收招回位
      // 连招沿用上一击的前倾，前几帧过渡到下一招蓄势。
      if (A.linked && fr < su) {
        const carry = Math.max(0, 1 - fr / Math.min(4, su));
        sw += (.8 - sw) * carry * carry;
      }
      rot = sw * 0.125; ox = sw * 10; oy = -Math.abs(sw) * 3;
      sy = 1 + sw * 0.035; sx = 1 - sw * 0.02;
      const kind = A.kind || '';
      const nm = A.name || '';
      // 前两击换重心，终结击下压。收招时叠加量归零。
      const drive = Math.max(0, sw);
      const wind = Math.max(0, -sw);
      if (nm === 'light1' || nm === 'airLight1') {
        ox += 5 * drive; sy -= .035 * drive; rot += .04 * drive;
      } else if (nm === 'light2' || nm === 'airLight2') {
        oy -= 6 * drive; rot -= .16 * drive; sx += .04 * drive;
      } else if (nm === 'light3' || nm === 'airLight3') {
        rot += (nm === 'airLight3' ? .28 : .105) * drive - .22 * wind;
        sy -= .1 * wind; sx += .075 * drive;
        ox += 7 * drive; oy += (nm === 'airLight3' ? 8 : -4) * drive;
      } else if (kind === 'uppercut' || nm === 'launcher') {
        // 上挑 / 升龙：重心上提、身体后仰
        if (c?.m.noPoseWarp) { rot *= .25; ox *= .4; oy = 0; sx = sy = 1; }
        else { rot -= Math.max(0, sw) * 0.20; oy -= Math.max(0, sw) * 8; sy += Math.max(0, sw) * 0.04; }
      } else if (nm === 'sweep' || kind === 'shockwave') {
        // 扫腿 / 震地：下沉、横向展开
        if ((nm === 'sweep' || c?.m.noPoseWarp) && c?.m.authored) {
          // 美术已包含下蹲与伸腿，避免再次压扁身体或破坏脚底线。
          rot *= .25; ox *= .35; oy = 0; sy = sx = 1;
        } else { sy *= 0.85; sx *= 1.07; oy += 7 * Math.max(0, sw); rot += Math.max(0, sw) * 0.10; }
      } else if (nm === 'dive' || kind === 'slam') {
        // 下劈：空中前倾俯冲
        if (nm === 'dive' && c?.m.diveLanding) { rot *= .2; ox *= .3; oy = 0; sx = sy = 1; }
        else { rot += Math.max(0, sw) * 0.50; oy += 6 * Math.max(0, sw); }
      } else if (nm === 'dashAttack' || kind === 'dash_slash' || kind === 'charge_punch' || kind === 'shield_charge') {
        // 突进类：大幅前倾并横向拉伸
        if ((nm === 'dashAttack' || kind === 'shield_charge' || c?.m.noPoseWarp) && c?.m.authored) { rot *= .3; ox *= .5; oy = 0; sx = sy = 1; }
        else { rot += Math.max(0, sw) * 0.13; sx *= 1 + 0.055 * Math.max(0, sw); ox += Math.max(0, sw) * 5; }
      } else if (nm === 'throw') {
        // 投技：探身抓取
        rot += Math.max(0, sw) * 0.08; ox += Math.max(0, sw) * 8;
      } else if (kind === 'thunder_pillar' || kind === 'ult_yalan') {
        // 落雷 / 结界：举臂后仰，强调施法
        if (kind === 'thunder_pillar' && c?.m.authored) { rot *= .25; oy = 0; }
        else { rot -= Math.max(0, sw) * 0.10; oy -= Math.max(0, sw) * 5; }
      } else if (kind === 'projectile') {
        rot -= Math.max(0, sw) * 0.05; ox += Math.max(0, sw) * 3;
      } else if (kind === 'backstep_bomb') {
        if (c?.m.authored) { rot *= .2; ox *= .2; oy=0; sx=sy=1; }
        else { rot -= Math.max(0, sw) * 0.30; ox -= Math.max(0, sw) * 14; }
      }
      if (A.impactFrame != null && A.type === 'attack') {
        const recoil = clamp(1 - (fr - A.impactFrame) / 4, 0, 1);
        ox -= (A.super ? 6 : 3) * recoil;
        sy -= .035 * recoil;
        sx += .04 * recoil;
      }
      if (A.connected && A.contactFrame != null) {
        const brake = clamp(1 - (fr - A.contactFrame) / 5, 0, 1);
        rot -= .11 * brake; ox -= 6 * brake; sy -= .055 * brake;
      }
      if (st === 'ult') {
        const p = 1 + Math.sin(t * 0.42) * 0.018;
        sx *= 1.04 * p; sy *= 1.04 * p;
      }
    }

    // 瞬步（冲刺）期间的强烈前倾 / 拉伸
    if ((f.dashTimer || 0) > 0 && (st === 'run' || st === 'idle' || st === 'jump')) {
      rot += 0.24; sx *= 1.07; sy *= 0.96; ox += 6;
    }
    // 落地缓冲：落地瞬间下压再回弹
    if ((f.landSquash || 0) > 0 && !(st === 'idle' && c?.m.diveLanding)) {
      const k = Math.min(1, f.landSquash / 8);
      sy *= 1 - 0.11 * k;
      sx *= 1 + 0.085 * k;
      oy += 5 * k;
    }
    // 击飞旋转（绕身体中心翻腾）
    const spin = (f.spinT > 0 && !f.onGround) ? (f.spinAngle || 0) : 0;
    return { rot, sx, sy, ox, oy, spin };
  }

  /* -------- 选曲：当前状态对应哪条动作 -------- */
  function selectClip(f) {
    const id = f.char && f.char.id;
    if (!id) return null;
    const st = f.state;
    if (st === 'idle') {
      if (f.onGround && f.diveLandT > 0 && (RZ.ANIM_META || {})[id+'_dive']?.diveLanding) {
        const landing = clip(id,'dive'); if (landing) return landing;
      }
      return clip(id, 'idle');
    }
    if (st === 'run') return clip(id, 'run');
    if (st === 'jump') return clip(id, 'jump');
    if (st === 'hit' || st === 'stun') return clip(id, 'hurt');
    if (st === 'down' || st === 'ko') return clip(id, 'down');
    if (st === 'win') return clip(id, 'win');
    if (st === 'guard') return clip(id, 'guard');
    if (st === 'crouch') return clip(id, 'guard') || null;
    if (st === 'attack') {
      const A = f.currentAction || {};
      const nm = A.name || '';
      // 独立方向派生优先；资源尚未载入时仍保留旧动作。
      if ((RZ.ANIM_META || {})[id + '_' + nm]?.authored) {
        const dedicated = clip(id, nm); if (dedicated) return dedicated;
      }
      // Forge fights with gauntlets. Old atk/heavy sprites visibly materialized a hammer.
      // Use the new fist trajectories for related derivatives; missing assets fall back
      // to the static gauntlet renderer, never to the contradictory weapon atlas.
      if (id === 'forge') {
        const alias = {launcher:'light3',dashAttack:'light2',airLight1:'light1',airLight2:'light2',
          airLight3:'light3',airLight:'light1',airHeavy:'heavy',dive:'heavy',sweep:'heavy'};
        return alias[nm] ? clip(id,alias[nm]) : null;
      }
      const curated = curatedNormal(f);
      if (curated) {
        const source = clip(id,curated.atlas);
        if (source) return {...source,curated};
      }
      // 部分角色的二、三段原本指向完全相同的帧区间，末击改用重击。
      if (nm === 'light3') {
        const trim = (RZ.ANIM_TRIM || {})[id + '_atk'];
        if (trim && trim.light2 && trim.light3 && trim.light2[1] === trim.light3[1])
          return clip(id, 'heavy') || clip(id, 'atk');
      }
      if (nm === 'launcher') return clip(id, 'launcher') || clip(id, 'heavy') || clip(id, 'atk');
      // 重击系动作共用 heavy 图集；上挑 / 下扫 / 下劈 / 投技 / 冲刺攻击也走重击帧，再用姿态变换区分
      if (nm === 'heavy' || nm === 'airHeavy' || nm === 'airLight3' || nm === 'dashAttack' || nm === 'dive' ||
          nm === 'throw' || nm === 'sweep') return clip(id, 'heavy') || clip(id, 'atk');
      return clip(id, 'atk');
    }
    if (st === 'skill' || st === 'ult') {
      const A = f.currentAction || {};
      const kind = A.kind || '';
      // 升龙 / 冲拳类技能借用重击帧（抬身、冲拳），其余用技能帧
      // Prefer authored, per-move clips when they exist, with existing art as a safe fallback.
      const sid = typeof A.skillId === 'string' && A.skillId.startsWith(id + '_') ? A.skillId.slice(id.length + 1) : '';
      const act = st === 'ult' ? 'ult' : /^[1-3]$/.test(sid) ? 'skill' + sid : sid;
      if (act && (RZ.ANIM_META || {})[id + '_' + act]) {
        const authored = clip(id, act); if (authored) return authored;
      }
      if (id === 'forge') return null;
      if (kind === 'uppercut') return clip(id, 'launcher') || clip(id, 'heavy') || clip(id, 'skill') || clip(id, 'atk');
      if (kind === 'charge_punch' || kind === 'shield_charge') return clip(id, 'heavy') || clip(id, 'skill') || clip(id, 'atk');
      return clip(id, 'skill') || clip(id, 'atk');
    }
    return null;
  }

  /* -------- 绘制：geo = { drawH, facing, alpha, ghost } -------- */
  function tryDraw(ctx, f, t, opt, geo) {
    const c = selectClip(f);
    if (!c) return false;
    const r = frameIndex(f, c, t);
    if (!r) return false;
    const m = c.m;
    const fi = clamp(r.fi | 0, 0, m.count - 1);
    // These cels already have the weapon arc painted in; avoid overlaying
    // a second, unrelated arc. Fallback frames keep their usual trail.
    geo.bakedTrail = !!(c.curated || m.bakedTrail);
    const sx = (fi % m.cols) * m.fw;
    const sy = Math.floor(fi / m.cols) * m.fh;
    const ch = m.ch || 0.82;
    const frameH = geo.drawH / ch;
    const frameW = frameH * (m.fw / m.fh);
    const axBase = (m.ax != null ? m.ax : 0.5) * frameW;
    const ay = (m.ay != null ? m.ay : 0.957) * frameH;
    const ghost = !!opt.ghost;
    const flash = !!opt.flash;
    const alpha = geo.alpha;
    const pose = poseOf(f, t, c);
    const facing = geo.facing;
    // A second whole-body copy is not a weapon trail. Only legacy fast
    // attack cels get a single brief, subtle smear; never during hitstop.
    const smears = !m.authored && !ghost && !flash && r.phase === 'active' &&
      r.impact && !f.battle?.hitstop && f.state === 'attack' && !c.curated;
    const blit = (dx, sxMul, mul, additive) => {
      ctx.save();
      ctx.translate(f.x + facing * pose.ox + facing * dx, f.y + pose.oy);
      ctx.scale(facing * pose.sx * sxMul, pose.sy);
      if (pose.spin) {
        ctx.translate(0, -geo.drawH * 0.46);
        ctx.rotate(pose.spin);
        ctx.translate(0, geo.drawH * 0.46);
      }
      ctx.rotate(pose.rot);
      ctx.globalAlpha *= mul;
      if (additive) ctx.globalCompositeOperation = 'lighter';
      if (ghost) {
        try { ctx.filter = 'brightness(0) saturate(100%)'; } catch (e) {}
      } else if (flash) {
        try { ctx.filter = 'brightness(1.42) saturate(0.78)'; } catch (e) {}
      }
      ctx.drawImage(c.img, sx, sy, m.fw, m.fh, -axBase, -ay, frameW, frameH);
      ctx.restore();
    };
    ctx.save();
    ctx.globalAlpha *= alpha;
    if (smears) blit(-6, 1.03, 0.08, false);
    blit(0, 1, 1, false);
    // Dedicated cels stay crisp; the actual contact effect is emitted by combat.
    if (!m.authored && !ghost && !flash && r.impact && !f.battle?.hitstop)
      blit(0, 1, 0.06, true);
    ctx.restore();
    return true;
  }

  RZ.Anim = { preload, trim, get cacheBytes(){return bytes;}, tryDraw, clip, poseOf, _pose: poseOf, _select: selectClip, _frame: frameIndex, _images: images };

})(window.RZ);
