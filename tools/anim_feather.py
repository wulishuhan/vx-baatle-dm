# -*- coding: utf-8 -*-
"""素材修整工具：给动作图集里的「满屏光效帧」烘焙圆角羽化 alpha，消除实机里硬边方形光块。

背景：H3 生成的爆发/光环特效帧会把整格 288x288 铺满不透明光雾，游戏里按 1:1 绘制时
呈现为一块方正的贴纸。本脚本对这类帧把 alpha 乘上圆角矩形羽化遮罩（外缘 26px 淡出、
圆角半径 80px），角色本体在画格中部不受影响。

判据：单帧不透明像素（alpha>128）占比 > 0.55，且内缩 6~14px 的边框环 alpha 最大值 > 140。
幂等：已处理过的帧不会再被标记；处理前把原图备份到 tools/_trash/anim_orig/。
改完 Web 图集后需重跑 tools/mp_assets.py 同步小程序分包。
用法：D:/AI/VideoGen/.venv/Scripts/python.exe tools/anim_feather.py [--dry] [--q N]
"""
import io
import os
import shutil
import sys

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ANIM = os.path.join(ROOT, 'assets', 'anim')
BAK = os.path.join(ROOT, 'tools', '_trash', 'anim_orig')
FRAME = 288
OPAQUE = 0.55
Q = 86


def smoothstep(t):
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3 - 2 * t)


def make_mask(w, h):
    """圆角矩形羽化：外缘 f 像素内淡出、四角 r 半径圆角，避免整格光效显出方框/直角。"""
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    px = np.abs(xx - (w - 1) / 2.0)
    py = np.abs(yy - (h - 1) / 2.0)
    hx, hy = w / 2.0, h / 2.0
    r = 80.0
    f = 26.0
    qx = np.maximum(px - (hx - r), 0.0)
    qy = np.maximum(py - (hy - r), 0.0)
    sdf = np.sqrt(qx * qx + qy * qy) + np.minimum(np.maximum(px - (hx - r), py - (hy - r)), 0.0) - r
    return smoothstep(-sdf / f).astype(np.float32)


def scan(im):
    """返回 (cols, rows, 被标记帧索引列表)"""
    a = np.array(im.convert('RGBA'))
    h, w = a.shape[:2]
    cols, rows = w // FRAME, h // FRAME
    flagged = []
    for r in range(rows):
        for c in range(cols):
            fr = a[r * FRAME:(r + 1) * FRAME, c * FRAME:(c + 1) * FRAME, 3]
            # 内圈 2~8px 环（避开最外圈 1px 的抗锯齿半透明边）仍有高 alpha = 光效铺到了画格边缘
            ring = np.concatenate([
                fr[6:14, :].ravel(), fr[-14:-6, :].ravel(),
                fr[:, 6:14].ravel(), fr[:, -14:-6].ravel()])
            opaque = float((fr > 128).mean())
            if int(ring.max()) > 140 and opaque > OPAQUE:
                flagged.append(r * cols + c)
    return cols, rows, flagged, a


def main():
    dry = '--dry' in sys.argv
    q = Q
    if '--q' in sys.argv:
        q = int(sys.argv[sys.argv.index('--q') + 1])
    tot_frames = tot_flagged = 0
    tot_ok = 0
    for name in sorted(os.listdir(ANIM)):
        if not name.endswith('.webp'):
            continue
        p = os.path.join(ANIM, name)
        im = Image.open(p)
        cols, rows, flagged, a = scan(im)
        n = cols * rows
        tot_frames += n
        if not flagged:
            continue
        tot_flagged += len(flagged)
        if dry:
            print('%-22s %d/%d frames  %s' % (name, len(flagged), n,
                  ('%d-%d' % (flagged[0], flagged[-1])) if len(flagged) == n else str(flagged)))
            continue
        mask = make_mask(FRAME, FRAME)
        out = a.copy()
        for fi in flagged:
            r, c = divmod(fi, cols)
            sub = out[r * FRAME:(r + 1) * FRAME, c * FRAME:(c + 1) * FRAME]
            af = sub[..., 3].astype(np.float32) * mask
            sub[..., 3] = np.clip(np.round(af), 0, 255).astype(np.uint8)
            sub[sub[..., 3] == 0, :3] = 0
        # 备份原图（只备份会被改写的）
        os.makedirs(BAK, exist_ok=True)
        bp = os.path.join(BAK, name)
        if not os.path.exists(bp):
            shutil.copyfile(p, bp)
        res = Image.fromarray(out, 'RGBA')
        buf = io.BytesIO()
        res.save(buf, 'WEBP', quality=q, alpha_quality=92, method=6)
        data = buf.getvalue()
        with open(p, 'wb') as f:
            f.write(data)
        # 复检
        cols2, rows2, flagged2, _ = scan(Image.open(p))
        assert not flagged2, (name, flagged2)
        tot_ok += 1
        print('%-22s fixed %2d/%d frames  %6.1fKB -> %6.1fKB' % (
            name, len(flagged), n, os.path.getsize(bp) / 1024.0, len(data) / 1024.0))
    print('total frames=%d flagged=%d files_fixed=%d' % (tot_frames, tot_flagged, tot_ok))


if __name__ == '__main__':
    main()
