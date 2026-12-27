# -*- coding: utf-8 -*-
"""从动作精灵图集自动标定命中关键帧，生成 RZ.ANIM_TRIM 帧区间表。

不依赖 RZ.ANIM_META.beats（旧 beats 多为空或过宽）：直接逐帧读取 WebP 图集，
综合「角色区域运动能量 + 武器/高光亮度峰值 + 帧间差分」，用 3 帧滑动平均与
局部基线突出度找挥击 / 冲击峰，再围绕峰值生成短而准的 [s, bs, be, e]。

输出兼容 js/anim_render.js 的 frameIndex()：
  起手 s..bs 留 4~10 帧蓄势（<= ceil(su*1.8) 限速）；
  命中 bs..be 控制 3~9 帧，前 40% 推进、后 60% 定格爆发帧；
  收招 be..e 留 6~12 帧回位（<= ceil(rec*1.6) 限速）。

用法：D:/AI/VideoGen/.venv/Scripts/python.exe tools/anim_trim_gen.py [--dry-run]
"""
import argparse
import io
import json
import os
import re

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ANIM = os.path.join(ROOT, 'assets', 'anim')
META = os.path.join(ROOT, 'js', 'anim_meta.js')
OUT_WEB = os.path.join(ROOT, 'js', 'anim_trim.js')
OUT_MP = os.path.join(ROOT, 'tools', 'mp-engine', 'src', 'anim_trim.js')

# 手工精修优先（凛的 atk 是完整三连斩，人工切段比能量峰值更准）
HAND = {
    'rin_atk': {
        'light1': [0, 11, 17, 24],
        'light2': [16, 21, 26, 32],
        'light3': [26, 30, 39, 49],
        'default': [0, 11, 17, 24],
    }
}


def frame_signals(key, m):
    """逐帧提取 4 路信号：全帧差分、角色区差分、预乘亮度、高光质量。"""
    im = Image.open(os.path.join(ANIM, key + '.webp')).convert('RGBA')
    cols, rows, n = m['cols'], m['rows'], m['count']
    arr = np.asarray(im, dtype=np.float32)[:rows * 288, :cols * 288, :]
    F = [arr[(i // cols) * 288:(i // cols + 1) * 288,
             (i % cols) * 288:(i % cols + 1) * 288] for i in range(n)]
    P = [f[:, :, :3] * (f[:, :, 3:4] / 255.0) for f in F]
    A = [f[:, :, 3] / 255.0 for f in F]

    # 角色主体是不透明度最高的连续质量：取各帧高 alpha 质心的中值，定义角色核心窗口
    ys, xs = np.mgrid[0:288, 0:288]
    cs = []
    for al in A:
        w = np.clip((al - 0.75) / 0.25, 0.0, 1.0)
        tot = float(w.sum()) + 1e-5
        cs.append((float((xs * w).sum() / tot), float((ys * w).sum() / tot)))
    cx, cy = np.median(np.asarray(cs), axis=0)
    x0, x1 = int(np.clip(cx - 72, 0, 216)), int(np.clip(cx + 72, 72, 288))
    y0, y1 = int(np.clip(cy - 90, 0, 108)), int(np.clip(cy + 90, 180, 288))

    diff_all, diff_char, luma, hi = [], [], [], []
    for i, f in enumerate(P):
        L = f.mean(axis=-1)
        luma.append(float(L.mean()))
        hi.append(float((np.clip(L - 160.0, 0.0, 255.0) * (A[i] > 0.4)).mean()))
        d = np.abs(f - P[i - 1]).mean(axis=-1) if i else np.zeros((288, 288), dtype=np.float32)
        diff_all.append(float(d.mean()))
        diff_char.append(float(d[y0:y1, x0:x1].mean()))
    return diff_all, diff_char, luma, hi


def impact_score(key, m):
    """3 帧滑动平均 + 归一化，融合运动能量与武器/高光亮度。"""
    diff_all, diff_char, luma, hi = frame_signals(key, m)
    sm = lambda x: np.convolve(np.asarray(x, dtype=np.float64), [0.25, 0.5, 0.25], mode='same')
    nm = lambda x: sm(x) / max(float(sm(x).max()), 1e-5)
    return 0.28 * nm(diff_all) + 0.27 * nm(diff_char) + 0.20 * nm(luma) + 0.25 * nm(hi)


def peaks_of(score, want=3):
    """按局部基线突出度找挥击/冲击峰，避开起手静止帧与平缓起伏。"""
    n = len(score)
    init = max(4, int(n * 0.14))
    # 基线只用动作已展开后的帧，避免 frame0/1 静止把起手第 3~4 帧误抬成峰
    pad = np.concatenate([np.full(init, score[init]), score[init:]])
    base = np.convolve(pad, np.ones(min(11, n)) / min(11, n), mode='same')
    prom = np.maximum(0.0, score - base)
    prom[:init] = 0.0
    prom[max(0, n - 3):] = 0.0
    top = float(prom.max())
    if top <= 1e-5:
        return [int(np.argmax(score))]
    cand = [i for i in range(init, n - 3)
            if prom[i] >= prom[i - 1] and prom[i] > prom[i + 1] and prom[i] > top * 0.30]
    gap = max(5, n // 8)
    chosen = []
    for i in sorted(cand, key=lambda j: -prom[j]):
        if all(abs(i - j) >= gap for j in chosen):
            chosen.append(i)
            if len(chosen) >= want:
                break
    return sorted(chosen) if chosen else [int(np.argmax(prom))]


def window(peak, last):
    """围绕峰值生成 [s, bs, be, e]：蓄势 6 帧、命中 6 帧、收招 9 帧；
    靠近首尾时整体平移窗口，确保三段规格不被帧边界压缩。"""
    p = int(np.clip(peak, 8, max(8, last - 9)))
    bs, be, s, e = p - 2, p + 3, p - 8, p + 12
    if e > last:
        shift = e - last
        s, bs, be, e = s - shift, bs - shift, be - shift, e - shift
    if s < 0:
        shift = -s
        s, bs, be, e = 0, bs + shift, be + shift, min(last, e + shift)
    e = min(last, e)
    if e - be < 6:
        be = e - 6
    if be - bs + 1 > 9:
        bs = be - 8
    if bs - s > 10:
        s = bs - 6
    return [int(s), int(bs), int(be), int(e)]


def build_entry(key, m):
    last = m['count'] - 1
    act = key.rsplit('_', 1)[1]
    score = impact_score(key, m)
    peaks = peaks_of(score, want=3)
    top = max(peaks, key=lambda p: float(score[p]))
    entry = {}
    cid = key.split('_', 1)[0]

    if act == 'atk':
        p1, p2, p3 = (peaks + [peaks[-1]] * 3)[:3]
        if len(peaks) == 1:
            p1 = max(2, peaks[0] - min(6, last // 5))
            p3 = min(last - 3, peaks[0] + min(6, last // 5))
            p2 = peaks[0]
        elif len(peaks) == 2:
            p3 = min(last - 3, peaks[1] + max(3, last // 8))
        entry['light1'] = window(p1, last)
        entry['light2'] = window(p2, last)
        entry['light3'] = window(p3, last)
        entry['airLight1'] = entry['light1'][:]
        entry['airLight2'] = entry['light2'][:]
        entry['airLight3'] = entry['light3'][:]
        entry['launcher'] = window(top, last)
        entry['sweep'] = window(min(peaks[0], p1), last)
        entry['throw'] = window(peaks[len(peaks) // 2], last)
        entry['default'] = window(peaks[0], last)
    elif act == 'heavy':
        entry['heavy'] = window(top, last)
        entry['airHeavy'] = window(peaks[-1], last)
        entry['dive'] = window(peaks[-1], last)
        entry['dashAttack'] = window(peaks[0], last)
        entry['default'] = window(top, last)
    else:  # skill
        for i, p in enumerate(peaks[:3]):
            entry[cid + '_' + str(i + 1)] = window(p, last)
        entry['launcher'] = window(top, last)
        entry['default'] = window(top, last)

    if key in HAND:
        entry.update(HAND[key])
    return entry, peaks


def gen(dry_run=False):
    src = io.open(META, encoding='utf-8').read()
    meta = json.loads('{' + ','.join(re.findall(r'"[a-z]+_[a-z]+": \{[^}]*\}', src)) + '}')
    out = {}
    for key in sorted(meta):
        m = meta[key]
        if key.rsplit('_', 1)[1] not in ('atk', 'heavy', 'skill'):
            continue
        entry, peaks = build_entry(key, m)
        out[key] = entry
        s, bs, be, e = entry.get('default', [0, 0, 0, 0])
        print('  %-16s n=%2d peaks=%-18s default=%s' % (key, m['count'], peaks, [s, bs, be, e]))

    # 自检：命中窗口长度 3~9、蓄势 4~10、收招 6~12
    bad = []
    for key, variants in out.items():
        for name, r in variants.items():
            s, bs, be, e = r
            if not (0 <= s < bs <= be < e <= meta[key]['count'] - 1) or \
               not (3 <= be - bs + 1 <= 9) or not (4 <= bs - s <= 10) or not (6 <= e - be <= 12):
                bad.append((key, name, r))
    print('range check:', len(bad), 'out-of-spec windows', bad[:8])
    if dry_run:
        print('dry-run: no files written')
        return out

    lines = [
        '/* ============================================================',
        '   动作关键帧区间表  RZ.ANIM_TRIM（由 tools/anim_trim_gen.py 自动标定）',
        '   [s, bs, be, e] = 起手首帧 / 命中段首帧 / 命中段末帧 / 收招末帧',
        '   按图集逐帧角色运动能量 + 武器高光亮度 + 帧间差分定位挥击峰值，',
        '   并把每段限制在短窗口内，保证命中判定与实际刀光帧对齐、不跳帧频闪。',
        '   ============================================================ */',
        'window.RZ = window.RZ || {};',
        '',
        'RZ.ANIM_TRIM = {'
    ]
    for key in sorted(out):
        lines.append('  ' + json.dumps(key) + ': {')
        for variant, r in sorted(out[key].items()):
            lines.append('    ' + json.dumps(variant) + ': ' + json.dumps(r) + ',')
        lines.append('  },')
    lines += ['};', '']
    text = '\n'.join(lines)
    for p in (OUT_WEB, OUT_MP):
        io.open(p, 'w', encoding='utf-8', newline='\n').write(text)
    print('generated', len(out), 'clips;', sum(len(v) for v in out.values()), 'variants;',
          os.path.getsize(OUT_WEB), 'bytes')
    for k in ('rin_atk', 'rin_heavy', 'forge_atk', 'abyss_skill'):
        print('  ', k, out.get(k))
    return out


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--dry-run', action='store_true', help='仅分析并打印，不覆盖 anim_trim.js')
    gen(ap.parse_args().dry_run)
