/* ============================================================
   界痕·零式 小程序 — 视图数据构建（纯函数，把引擎数据转成 WXML 可绑定的字符串/数组）
   ============================================================ */
'use strict';

const STARS = ['☆', '★'];
const RANK_SUB = { S: '完美压制', A: '优秀通关', B: '稳健突破', C: '险胜过关' };

function pad2(n) { return (n < 10 ? '0' : '') + n; }
function fixed1(n) { return (Math.round(n * 10) / 10).toFixed(1); }
function fixed2(n) { return (Math.round(n * 100) / 100).toFixed(2); }

// 头像素材优先级：
//   选人卡 / 援护：v3_face_<id> → 旧 portrait_<id>（主役）/ chibi_<id>（宿敌）→ chibi_<id>
//   详情大图：v3_portrait_<id> → 旧 portrait_<id>（主役）/ chibi_<id>（宿敌）→ chibi_<id>
// 图片 binderror 时按 portraitFallback 链依次降级，避免新立绘未同步时白屏
function facePath(c) {
  return '/assets/v3_face_' + c.id + '.webp';
}

function detailPath(c) {
  return '/assets/v3_portrait_' + c.id + '.webp';
}

function portraitFallback(c) {
  if (c.face === 'chibi') return '/assets/chibi_' + c.id + '.webp';
  return '/assets/portrait_' + c.id + '.webp|/assets/chibi_' + c.id + '.webp';
}

function buildRoster(RZ) {
  return RZ.ROSTER.map(function (c) {
    return {
      id: c.id,
      name: c.name,
      role: c.title,
      element: c.element,
      color: c.color,
      portrait: facePath(c),
      portraitFallback: portraitFallback(c)
    };
  });
}

function buildDiffs(RZ) {
  return RZ.DIFFICULTIES.map(function (d) {
    return { name: d.name, mult: '×' + fixed1(d.score), desc: d.desc };
  });
}

function buildTitle(save) {
  return {
    best: String(Math.max(0, Math.round(Number(save.best) || 0))),
    clears: String(Math.max(0, Math.round(Number(save.clears) || 0))),
    bestChar: save.bestChar || '—'
  };
}

function buildSel(RZ, charIdx, diffIdx, assistIdx) {
  const c = RZ.ROSTER[charIdx] || RZ.ROSTER[0];
  const s = c.stats;
  // 援护队友：不能与主战相同；缺省取下一名角色
  const rn = RZ.ROSTER.length;
  let aidx = assistIdx == null ? (charIdx + 1) % rn : (Number(assistIdx) | 0);
  if (aidx < 0 || aidx >= rn || aidx === charIdx) aidx = (charIdx + 1) % rn;
  const ac = RZ.ROSTER[aidx];
  const assists = RZ.ROSTER.map(function (r, i) {
    return {
      idx: i,
      id: r.id,
      name: r.name.split('\u00b7').pop(),
      color: r.color,
      portrait: facePath(r),
      portraitFallback: portraitFallback(r),
      active: i === aidx,
      disabled: i === charIdx
    };
  });
  // 六维条长按四名角色相对标定（旧版固定分母：速度/跳跃全员封顶 100%，体重越重条反而越短）
  const rows = [
    ['体力', 'hp', s.hp, Math.round(s.hp)],
    ['速度', 'speed', s.speed, Math.round(s.speed * 10)],
    ['攻击', 'atk', s.atk, Math.round(s.atk * 100)],
    ['跳跃', 'jump', s.jump, Math.round(s.jump * 10)],
    ['防御', 'def', s.def, Math.round(s.def * 100)],
    ['体重', 'weight', s.weight, Math.round(s.weight * 100)]
  ];
  const all = RZ.ROSTER.map(function (r) { return r.stats; });
  const stats = rows.map(function (r) {
    const vals = all.map(function (x) { return x[r[1]]; });
    const mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals);
    const pct = mx > mn ? Math.round(16 + 84 * (r[2] - mn) / (mx - mn)) : 62;
    return { label: r[0], pct: pct, val: String(r[3]) };
  });
  const skills = c.skills.map(function (sk, i) {
    return {
      key: String(i + 1),
      icon: sk.icon || '✦',
      name: sk.name,
      meta: sk.cost + ' 气 / ' + fixed1(sk.cd / 60) + 's',
      desc: sk.desc,
      ult: false
    };
  });
  skills.push({
    key: 'I',
    icon: (c.ult && c.ult.icon) || '★',
    name: c.ult.name,
    meta: '100 气',
    desc: c.ult.desc,
    ult: true
  });
  const diff = RZ.DIFFICULTIES[diffIdx] || RZ.DIFFICULTIES[0];
  return {
    charIdx: charIdx,
    diffIdx: diffIdx,
    assistIdx: aidx,
    assistId: ac.id,
    assistName: ac.name,
    assistArt: ac.assist ? ac.assist.name : '',
    assists: assists,
    name: c.name,
    en: c.en,
    role: c.title,
    quote: c.tagline,
    element: c.element,
    tag: c.element + '   ·   上手难度 ' + new Array(c.difficulty + 1).join('★') + new Array(4 - c.difficulty + 1).join('☆') +
      '   ·   空中瞬步 ×' + (s.airDash || 0),
    bio: c.bio,
    passiveName: (c.passive && c.passive.name) || '',
    passiveDesc: (c.passive && c.passive.desc) || '',
    color: c.color,
    dark: c.dark,
    portrait: detailPath(c),
    portraitFallback: portraitFallback(c),
    stats: stats,
    skills: skills,
    diffName: diff.name,
    diffDesc: diff.desc
  };
}

function stageLabel(RZ, stageIdx, diffIdx) {
  const st = RZ.STAGES[stageIdx];
  const diff = RZ.DIFFICULTIES[diffIdx];
  return 'STAGE ' + st.id + ' · ' + st.name + '  /  ' + diff.name;
}

function buildPause(RZ, stageIdx, diffIdx, trial, charIdx) {
  if (trial) {
    const c = RZ.ROSTER[charIdx] || RZ.ROSTER[0];
    return { stage: '连段试炼 · 自由练习  /  ' + c.name };
  }
  return { stage: stageLabel(RZ, stageIdx, diffIdx) };
}

function buildClear(RZ, stageIdx, diffIdx, result, totalScore, carryHpRatio, battle) {
  const diff = RZ.DIFFICULTIES[diffIdx];
  const rank = result.rank || 'C';
  return {
    stage: stageLabel(RZ, stageIdx, diffIdx),
    rank: rank,
    rankSub: RANK_SUB[rank] || '突破成功',
    score: String(result.score || 0),
    total: String(totalScore || 0),
    combo: (result.maxCombo || 0) + ' HITS',
    time: Math.floor((result.time || 0) / 60) + 's',
    hp: Math.round((result.hpRatio || 0) * 100) + '%',
    detail: ((battle && battle.stats.kos) || 0) + ' / ' + Math.round(result.damageTaken || 0),
    story: result.clearText || '',
    heal: (result.parries ? '完美防御 ' + result.parries + ' 次  ·  ' : '') +
      (result.counters ? '破招 ' + result.counters + ' 次  ·  ' : '') +
      '下一关恢复 ' + Math.round(diff.heal * 100) + '% 体力  ·  继承 ' + Math.round(carryHpRatio * 100) + '%'
  };
}

function buildDefeat(RZ, stageIdx, diffIdx, totalScore) {
  return {
    stage: stageLabel(RZ, stageIdx, diffIdx),
    scoreLine: '本轮累计得分 ' + (totalScore || 0)
  };
}

function buildEnding(RZ, charIdx, diffIdx, totalScore, save, isNewBest) {
  const c = RZ.ROSTER[charIdx];
  const diff = RZ.DIFFICULTIES[diffIdx];
  return {
    text: c.name + '以「' + c.ult.name + '」贯穿了裂界之主·渊。' + c.tagline +
      ' 三界的灵脉重新合流，沉钟回廊的钟声再次响起，熔铁工坊的炉火转为温光，虚月恢复圆满。在「' + diff.name + '」难度下，刻印者以 ' +
      totalScore + ' 分完成零式封印，名字被写入界痕纪年' + (isNewBest ? '，并刷新了历史最高纪录' : '') + '。',
    score: String(totalScore),
    best: String(save.best),
    char: c.name,
    meta: '难度 ' + diff.name + ' ×' + fixed1(diff.score) + '  ·  累计通关 ' + save.clears + ' 次  ·  最佳刻印者 ' + (save.bestChar || c.name)
  };
}

module.exports = {
  buildRoster: buildRoster,
  buildDiffs: buildDiffs,
  buildTitle: buildTitle,
  buildSel: buildSel,
  buildPause: buildPause,
  buildClear: buildClear,
  buildDefeat: buildDefeat,
  buildEnding: buildEnding,
  pad2: pad2,
  fixed1: fixed1,
  fixed2: fixed2,
  facePath: facePath,
  detailPath: detailPath
};
