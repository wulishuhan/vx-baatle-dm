# -*- coding: utf-8 -*-
"""把 Web 版素材压缩/拆包成小程序可发布的体积，并生成小程序专用元数据。

运行：D:/AI/VideoGen/.venv/Scripts/python.exe tools/mp_assets.py

产物：
  miniprogram/assets/*.webp                静图（主包，缩小尺寸 + 重压缩）
  miniprogram/assets/anim/                 （无，旧版会清理）
  miniprogram/packs/animN/anim/*.webp      动作图集分包（每包 <= 1.8MB，<= 2MB 包限制）
  miniprogram/packs/animN/stub/stub.*      每个分包的占位页面（满足分包 pages 配置）
  miniprogram/engine/src/anim_meta.js      fw/fh=176，src 指向分包路径
  miniprogram/engine/src/chibi_meta.js     Q 版立绘缩到 480 高后的 w/h
  miniprogram/utils/anim_packs.js          分包清单与 角色→分包 映射
"""
import io
import json
import os
import re
import shutil
import time
from PIL import Image

try:
    import numpy as np
except Exception:
    np = None

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'assets')
OUT = os.path.join(ROOT, 'miniprogram', 'assets')
PACKS = os.path.join(ROOT, 'miniprogram', 'packs')

FW = 176                 # 图集单帧尺寸
ANIM_Q = 60              # 图集 WebP 质量
ANIM_AQ = 55
PACK_CAP = int(1.8 * 1024 * 1024)
CHIBI_H = 480
PORTRAIT_W = 480

STATIC_DIRS = (
    # (前缀, 处理方式, 质量)
    ('v3_face_', 'v3face', 75),
    ('v3_portrait_', 'v3portrait', 75),
    ('bg_', 'bg', 58),
    ('title_', 'bg', 58),
    ('portrait_', 'portrait', 58),
    ('chibi_', 'chibi', 60),
)
V3_PORTRAIT_SIZE = (324, 432)  # 3:4 等比压缩，主包体积约束下的详情大图尺寸


def save_webp(im, path, quality, alpha_quality=60, method=6):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    b = io.BytesIO()
    im.save(b, 'WEBP', quality=quality, alpha_quality=alpha_quality, method=method)
    with open(path, 'wb') as f:
        f.write(b.getvalue())
    return len(b.getvalue())


def compress_static():
    report = []
    for name in sorted(os.listdir(SRC)):
        if not name.endswith('.webp'):
            continue
        if name.startswith('v3_full_'):
            # v3 全身透明立绘仅 Web 使用；小程序战斗用分包图集 / chibi 兜底，不进主包
            continue
        im = Image.open(os.path.join(SRC, name))
        kind, q = None, 60
        for prefix, kd, kq in STATIC_DIRS:
            if name.startswith(prefix):
                kind, q = kd, kq
                break
        if kind in ('v3face', 'v3portrait'):
            aq = 60
            if kind == 'v3portrait':
                im = im.resize(V3_PORTRAIT_SIZE, Image.LANCZOS)
        elif kind == 'bg':
            w, h = im.size
            nw = 1152
            im = im.resize((nw, round(h * nw / w)), Image.LANCZOS)
            aq = 70
        elif kind == 'portrait':
            w, h = im.size
            im = im.resize((PORTRAIT_W, round(h * PORTRAIT_W / w)), Image.LANCZOS)
            aq = 68
        elif kind == 'chibi':
            w, h = im.size
            im = im.resize((round(w * CHIBI_H / h), CHIBI_H), Image.LANCZOS)
            aq = 72
        else:
            aq = 65
        size = save_webp(im, os.path.join(OUT, name), q, alpha_quality=aq)
        report.append((name, size, im.size))
    return report


def retire_dir(path, label):
    """把旧目录整体移出 miniprogram（不就地批量删除，避免触发批量删除拦截，也避免残留孤儿文件）。"""
    if not os.path.isdir(path):
        return
    trash = os.path.join(ROOT, 'tools', '_trash')
    os.makedirs(trash, exist_ok=True)
    dst = os.path.join(trash, '%s_%s' % (label, time.strftime('%Y%m%d%H%M%S')))
    if os.path.isdir(dst):
        dst += '_' + str(int(time.time() * 1000) % 100000)
    shutil.move(path, dst)


def web_anim_meta():
    txt = io.open(os.path.join(ROOT, 'js', 'anim_meta.js'), encoding='utf-8').read()
    start = txt.index('RZ.ANIM_META = ') + len('RZ.ANIM_META = ')
    meta = json.loads(txt[start:txt.rindex('}')+1])
    assert len(meta) >= 54, ('anim_meta 源条目数异常', len(meta))
    return txt, start, meta


def atlas_size(m, target_height=None):
    fh = target_height if target_height is not None else m['fh']
    fw = round(m['fw'] * fh / m['fh'])
    return fw*m['cols'], fh*m['rows']


def compress_anim():
    """返回 [(name, size, bytes)]，同时写临时文件到 tools/_tmp_anim。"""
    tmp = os.path.join(ROOT, 'tools', '_tmp_anim')
    retire_dir(tmp, 'tmp_anim')
    os.makedirs(tmp)
    items = []
    _, _, meta = web_anim_meta()
    for name in sorted(os.listdir(os.path.join(SRC, 'anim'))):
        if not name.endswith('.webp'):
            continue
        key = name[:-5]
        im = Image.open(os.path.join(SRC, 'anim', name)).convert('RGBA')
        m = meta[key]
        assert im.size == atlas_size(m), (name, im.size, atlas_size(m))
        im = im.resize(atlas_size(m, FW), Image.LANCZOS)
        if np is not None:
            a = np.array(im)
            low = a[..., 3] < 16
            a[low] = 0
            im = Image.fromarray(a, 'RGBA')
        out = os.path.join(tmp, name)
        size = save_webp(im, out, 84 if m.get('authored') else ANIM_Q, alpha_quality=75 if m.get('authored') else ANIM_AQ)
        items.append((key, name, size))
    return items, tmp


def pack_anims(items, tmp):
    retire_dir(PACKS, 'packs')
    os.makedirs(PACKS)
    groups = {}
    for it in sorted(items, key=lambda x: -x[2]):
        groups.setdefault(it[0].split('_')[0], []).append(it)
    # 一个角色一个分包（p_<角色>）：同一角色的动作永远进同一个包，
    # 一场战斗只需加载「玩家角色包 + 本关敌人包」；单角色超 1.8MB 时自动拆成 p_<角色>_2
    chunks = []
    for ch in sorted(groups):
        cur, size = [], 0
        for it in groups[ch]:
            if cur and size + it[2] > PACK_CAP:
                chunks.append((ch, cur, size))
                cur, size = [], 0
            cur.append(it)
            size += it[2]
        if cur:
            chunks.append((ch, cur, size))
    packs = []
    char_map = {}
    key_pack = {}   # 单个图集 key -> 实际所在分包名（写入 anim_meta 的唯一依据）
    serial = {}
    for ch, cl, csize in chunks:
        idx = serial.get(ch, 0)
        serial[ch] = idx + 1
        pname = 'p_%s' % ch if idx == 0 else 'p_%s_%d' % (ch, idx + 1)
        root = os.path.join(PACKS, pname)
        os.makedirs(os.path.join(root, 'anim'))
        os.makedirs(os.path.join(root, 'stub'))
        with io.open(os.path.join(root, 'ready.js'), 'w', encoding='utf-8') as marker:
            marker.write('module.exports = true;\n')
        for key, name, _ in cl:
            shutil.copyfile(os.path.join(tmp, name), os.path.join(root, 'anim', name))
            key_pack[key] = pname
            ch2 = key.split('_')[0]
            char_map.setdefault(ch2, [])
            if pname not in char_map[ch2]:
                char_map[ch2].append(pname)
        io.open(os.path.join(root, 'stub', 'stub.js'), 'w', encoding='utf-8', newline='\n').write(
            "// 资源分包占位页面：仅用于满足分包 pages 配置，不会被导航到\nPage({});\n")
        io.open(os.path.join(root, 'stub', 'stub.wxml'), 'w', encoding='utf-8', newline='\n').write(
            '<view class="sub-stub"></view>\n')
        io.open(os.path.join(root, 'stub', 'stub.wxss'), 'w', encoding='utf-8', newline='\n').write(
            '.sub-stub{width:100vw;height:100vh;background:#02030a;}\n')
        io.open(os.path.join(root, 'stub', 'stub.json'), 'w', encoding='utf-8', newline='\n').write('{}\n')
        packs.append({'name': pname, 'size': csize, 'count': len(cl),
                      'keys': sorted(x[0] for x in cl)})
    for ch in char_map:
        char_map[ch].sort()
    retire_dir(tmp, 'tmp_anim')
    return packs, char_map, key_pack


def write_anim_meta(key_pack):
    txt, start, meta = web_anim_meta()
    dst = os.path.join(ROOT, 'tools', 'mp-engine', 'src', 'anim_meta.js')
    for key, m in meta.items():
        pk = key_pack.get(key)
        assert pk, ('图集 key 未找到分包', key)
        rel = 'packs/%s/anim/%s.webp' % (pk, key)
        assert os.path.isfile(os.path.join(ROOT, 'miniprogram', rel)), ('分包内缺少图集文件', rel)
        m['src'] = rel
        m['fw'] = round(m['fw'] * FW / m['fh'])
        m['fh'] = FW
    body = ',\n'.join('  '+json.dumps(k)+': '+json.dumps(v, ensure_ascii=False) for k,v in meta.items())
    io.open(dst, 'w', encoding='utf-8', newline='\n').write(txt[:start]+'{\n'+body+'\n};\n')


def write_chibi_meta():
    src = os.path.join(ROOT, 'js', 'chibi_meta.js')
    dst = os.path.join(ROOT, 'tools', 'mp-engine', 'src', 'chibi_meta.js')
    txt = io.open(src, encoding='utf-8').read()
    start = txt.index('= {') + 2
    js = txt[start: txt.rindex('}') + 1]
    meta = json.loads(js)
    k = CHIBI_H / 720.0
    for key, m in meta.items():
        m['w'] = round(m['w'] * k)
        m['h'] = CHIBI_H
    out = 'window.RZ = window.RZ || {};\n// 小程序版：Q 版立绘缩到高度 %d 后同步缩放 w/h（由 tools/mp_assets.py 生成）\nRZ.CHIBI_META = %s;\n' % (
        CHIBI_H, json.dumps(meta, ensure_ascii=False, indent=1))
    io.open(dst, 'w', encoding='utf-8', newline='\n').write(out)


def write_packs_js(packs, char_map):
    out = '/* 由 tools/mp_assets.py 自动生成：动作图集分包清单 */\nmodule.exports = {\n'
    out += '  packs: ' + json.dumps([p['name'] for p in packs]) + ',\n'
    out += '  sizes: ' + json.dumps({p['name']: p['size'] for p in packs}) + ',\n'
    out += '  byChar: ' + json.dumps(char_map, ensure_ascii=False, indent=2).replace('\n', '\n  ') + '\n};\n'
    io.open(os.path.join(ROOT, 'miniprogram', 'utils', 'anim_packs.js'), 'w', encoding='utf-8', newline='\n').write(out)


def write_app_subpackages(packs):
    """app.json 的 subPackages 跟随实际分包数量自动同步（分包数会随图集增多而增加）。"""
    p = os.path.join(ROOT, 'miniprogram', 'app.json')
    app = json.load(io.open(p, encoding='utf-8'))
    app['subPackages'] = [{'root': 'packs/%s' % x['name'], 'name': x['name'], 'pages': ['stub/stub']} for x in packs]
    io.open(p, 'w', encoding='utf-8', newline='\n').write(json.dumps(app, ensure_ascii=False, indent=2) + '\n')


def main():
    os.makedirs(OUT, exist_ok=True)
    old_anim = os.path.join(OUT, 'anim')
    if os.path.isdir(old_anim):
        shutil.rmtree(old_anim)
    # 清理旧的单文件（素材参数变化后避免残留）
    for name in os.listdir(OUT):
        if name.endswith('.webp'):
            os.remove(os.path.join(OUT, name))
    static = compress_static()
    items, tmp = compress_anim()
    packs, char_map, key_pack = pack_anims(items, tmp)
    write_anim_meta(key_pack)
    write_chibi_meta()
    write_packs_js(packs, char_map)
    write_app_subpackages(packs)

    st = sum(r[1] for r in static)
    an = sum(x[2] for x in items)
    print('静图 %d 个，合计 %.1f KB；最大 %s' % (
        len(static), st / 1024.0, max(static, key=lambda r: r[1])[0] + ' %.1fKB' % (max(r[1] for r in static) / 1024.0)))
    print('图集 %d 个，合计 %.2f MB；单张 %.1f~%.1f KB；fw=%d q=%d' % (
        len(items), an / 1048576.0, min(x[2] for x in items) / 1024.0, max(x[2] for x in items) / 1024.0, FW, ANIM_Q))
    for p in packs:
        print('  分包 %s: %d 个图集, %.2f MB' % (p['name'], p['count'], p['size'] / 1048576.0))
    print('分包清单: %s' % ' '.join(p['name'] for p in packs))
    print('角色→分包: %s' % json.dumps(char_map, ensure_ascii=False))


if __name__ == '__main__':
    main()
