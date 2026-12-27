# -*- coding: utf-8 -*-
"""为循环动作寻找最平滑的循环区间 [s,e]：比较不同起止帧的像素差。"""
import json, os, re, sys
import numpy as np
from PIL import Image

GAME = r"D:/code/game/vx/vx-battle-dm"
meta_txt = open(os.path.join(GAME, "js", "anim_meta.js"), encoding="utf-8").read()
mark = "RZ.ANIM_META = "
meta = json.loads(meta_txt[meta_txt.index(mark) + len(mark):].strip().rstrip(";"))

def frames(key):
    m = meta[key]
    im = Image.open(os.path.join(GAME, m["src"])).convert("RGBA")
    out = []
    for i in range(m["count"]):
        c, r = i % m["cols"], i // m["cols"]
        f = im.crop((c * m["fw"], r * m["fh"], (c + 1) * m["fw"], (r + 1) * m["fh"]))
        a = np.asarray(f).astype(np.float32) / 255.0
        out.append(a)
    return out

res = {}
for key in sorted(meta):
    if not key.endswith("_idle") and not key.endswith("_run") and not key.endswith("_win") and not key.endswith("_guard"):
        continue
    fs = frames(key)
    n = len(fs)
    best = None
    # 起点候选：前 25% 帧；终点候选：后 25% 帧；循环长度至少 50%
    for s in range(0, max(1, n // 4)):
        for e in range(int(n * 0.72), n):
            if e - s < n * 0.5:
                continue
            d = float(np.abs(fs[s] - fs[e]).mean())
            if best is None or d < best[0]:
                best = (d, s, e)
    # 与“整段循环” (0, n-1) 对比
    full = float(np.abs(fs[0] - fs[n - 1]).mean())
    res[key] = {"s": best[1], "e": best[2], "diff": round(best[0], 4), "full": round(full, 4), "n": n}
    print(key, "best", best[1], best[2], "diff=%.4f" % best[0], "fullLoopDiff=%.4f" % full)
json.dump(res, open(os.path.join(os.path.dirname(__file__), "loops.json"), "w"), indent=1)

# 写入游戏运行时循环区间表
lines = ["/* 由 loop_find.py 自动生成：循环动作最佳起止帧 */", "window.RZ = window.RZ || {};", "RZ.ANIM_LOOP = {"]
keys = sorted(res.keys())
for i, k in enumerate(keys):
    v = res[k]
    lines.append('  "%s": [%d, %d]%s' % (k, v["s"], v["e"], "," if i < len(keys) - 1 else ""))
lines.append("};")
open(os.path.join(GAME, "js", "anim_loop.js"), "w", encoding="utf-8").write("\n".join(lines) + "\n")
print("loop js written", len(keys))
