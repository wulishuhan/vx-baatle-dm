# -*- coding: utf-8 -*-
"""V3 角色素材处理：绿幕抠图 -> 透明全身 / 头像 / 立绘 / 总览 / H3 绿幕首帧"""
import os
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

ASSETS = r"D:/code/game/vx/vx-battle-dm/assets"
RAW = os.path.join(ASSETS, "v3_raw")
REF_DIR = r"D:/AI/VideoGen/ComfyUI/input"
PREV_DIR = r"D:/AI/VideoGen/_vx_work/preview_refs_v3"
os.makedirs(REF_DIR, exist_ok=True)
os.makedirs(PREV_DIR, exist_ok=True)

CIDS = ["rin", "rengai", "yalan", "zero", "shade", "forge", "moon", "abyss"]
NAMES = {
    "rin": "苍羽·凛", "rengai": "赤骸·炎牙", "yalan": "夜澜·纱", "zero": "铁律·零",
    "shade": "残影·朔", "forge": "铁骸·铸神", "moon": "月蚀·绫", "abyss": "裂界之主·渊",
}
GREEN = (0, 255, 0)
FULL_W, FULL_H = 512, 768


def chroma_key(im):
    """纯 PIL 绿幕抠图：按绿色溢出量计算 alpha，边缘去绿溢。"""
    r, g, b = im.split()
    mx = ImageChops.lighter(r, b)
    excess = ImageChops.subtract(g, mx)
    # excess 高 = 背景绿；excess 低 = 角色
    alpha = excess.point(lambda v: 0 if v >= 145 else 255 if v <= 55
                         else int(255 * (145 - v) / 90))
    # 轻微腐蚀+膨胀，去除孤立噪点并平滑锯齿
    a = alpha.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3))
    a = a.filter(ImageFilter.GaussianBlur(0.55))
    # 边缘去绿溢：仅对半透明边缘像素压低绿色通道
    edge = a.point(lambda v: 255 if 0 < v < 252 else 0)
    cap = ImageChops.add(mx, Image.new("L", im.size, 8))
    pg = Image.composite(ImageChops.darker(g, cap), g, edge)
    out = Image.merge("RGBA", (r, pg, b, a))
    return out


def bbox_of(im):
    return im.getchannel("A").getbbox()


def alpha_bbox_in(im, box):
    a = im.getchannel("A").crop(box)
    bb = a.getbbox()
    if not bb:
        return None
    return (bb[0] + box[0], bb[1] + box[1], bb[2] + box[0], bb[3] + box[1])


def crop_resize(im, box, size):
    """从 RGBA 裁切指定框（允许越界补透明）并缩放到 size，保证边缘干净。"""
    x0, y0, x1, y1 = [int(round(v)) for v in box]
    canvas = Image.new("RGBA", (max(x1 - x0, 1), max(y1 - y0, 1)), (0, 0, 0, 0))
    sx, sy = max(0, x0), max(0, y0)
    ex, ey = min(im.width, x1), min(im.height, y1)
    if ex > sx and ey > sy:
        part = im.crop((sx, sy, ex, ey))
        canvas.paste(part, (sx - x0, sy - y0))
    return canvas.resize(size, Image.LANCZOS)


def main():
    fulls = {}
    report = []
    for cid in CIDS:
        src_path = os.path.join(RAW, "v3_%s.png" % cid)
        raw = Image.open(src_path).convert("RGB")
        keyed = chroma_key(raw)
        bb = bbox_of(keyed)
        tight = keyed.crop(bb)

        # 全身：等比缩放到 512x768 内部，留边
        pad = 4
        tight = tight.crop((pad, pad, tight.width - pad, tight.height - pad))
        k = min((FULL_W - 32) / tight.width, (FULL_H - 32) / tight.height)
        nw, nh = max(1, int(round(tight.width * k))), max(1, int(round(tight.height * k)))
        tight = tight.resize((nw, nh), Image.LANCZOS)
        full = Image.new("RGBA", (FULL_W, FULL_H), (0, 0, 0, 0))
        ox, oy = (FULL_W - nw) // 2, (FULL_H - nh) // 2
        full.alpha_composite(tight, (ox, oy))
        full_path = os.path.join(ASSETS, "v3_full_%s.webp" % cid)
        full.save(full_path, "WEBP", lossless=True, method=5)
        fulls[cid] = full
        fbb = bbox_of(full)
        body_h = fbb[3] - fbb[1]
        body_w = fbb[2] - fbb[0]
        head_h = body_h / (5.6 if cid in ("forge", "abyss") else 6.5)

        # 头部中心：取上方 1.3 个头高范围内的 alpha 包围盒中心
        hb = alpha_bbox_in(full, (fbb[0], fbb[1], fbb[2], min(FULL_H, int(fbb[1] + head_h * 1.3))))
        head_cx = (hb[0] + hb[2]) / 2 if hb else (fbb[0] + fbb[2]) / 2

        # v3_face: 3:4，头部位于上 1/3，居中
        face_h = head_h * 3.05
        face_w = face_h * 3.0 / 4.0
        top = fbb[1] - head_h * 0.12
        face_box = (head_cx - face_w / 2, top, head_cx + face_w / 2, top + face_h)
        face = crop_resize(full, face_box, (384, 512))
        face_path = os.path.join(ASSETS, "v3_face_%s.webp" % cid)
        face.save(face_path, "WEBP", lossless=True, method=5)

        # v3_portrait: 上半身 + 武器，3:4
        band_y = int(fbb[1] + body_h * 0.50)
        band = alpha_bbox_in(full, (fbb[0], fbb[1], fbb[2], min(FULL_H, band_y)))
        bx0, by0, bx1, by1 = band or fbb
        port_h = max(body_h * 0.50, (by1 - fbb[1]) * 1.03)
        if (bx1 - bx0) > port_h * 0.75 * 0.88:
            port_h = (bx1 - bx0) / (0.75 * 0.88)
        port_w = port_h * 3.0 / 4.0
        port_cx = (bx0 + bx1) / 2
        port_top = fbb[1] - body_h * 0.015
        port_box = (port_cx - port_w / 2, port_top, port_cx + port_w / 2, port_top + port_h)
        portrait = crop_resize(full, port_box, (480, 640))
        port_path = os.path.join(ASSETS, "v3_portrait_%s.webp" % cid)
        portrait.save(port_path, "WEBP", lossless=True, method=5)

        # 绿幕参考首帧 512x512，纯 #00FF00，脚底对齐 490/512
        ref_crop = full.crop(fbb)
        target_h = 420
        scale = target_h / ref_crop.height
        rw, rh = max(1, int(round(ref_crop.width * scale))), target_h
        if rw > 488:
            scale = 488 / ref_crop.width
            rw, rh = 488, max(1, int(round(ref_crop.height * scale)))
        ref_crop = ref_crop.resize((rw, rh), Image.LANCZOS)
        ref = Image.new("RGB", (512, 512), GREEN)
        rox, roy = (512 - rw) // 2, 490 - rh
        ref.paste(ref_crop, (rox, roy), ref_crop.getchannel("A"))
        ref_path = os.path.join(REF_DIR, "vx_%s_ref.png" % cid)
        ref.save(ref_path)
        ref.resize((256, 256), Image.LANCZOS).save(
            os.path.join(PREV_DIR, "vx_%s.jpg" % cid), quality=90)

        report.append((cid, (nw, nh), (body_w, body_h), (rox, roy, rw, rh)))
        print("%-8s full=%s body=%s ref=(%d,%d,%d,%d)" %
              (cid, (nw, nh), (body_w, body_h), rox, roy, rw, rh))

    # 8 人全身总览拼图
    cell_w, cell_h = 260, 400
    header = 54
    sheet = Image.new("RGB", (cell_w * 8, cell_h + header), (26, 28, 36))
    draw = ImageDraw.Draw(sheet)
    font_path = r"C:/Windows/Fonts/msyh.ttc"
    try:
        font = ImageFont.truetype(font_path, 20)
        sfont = ImageFont.truetype(font_path, 14)
    except Exception:
        font = ImageFont.load_default()
        sfont = font
    draw.text((18, 14), "RIFT ZERO / V3 角色全身总览 (sharp cel-shaded 3.5-4 heads)",
              fill=(225, 230, 245), font=font)
    for i, cid in enumerate(CIDS):
        cx = i * cell_w
        draw.line([(cx, 0), (cx, cell_h + header)], fill=(55, 58, 72), width=1)
        f = fulls[cid].crop(bbox_of(fulls[cid]))
        k = min((cell_w - 20) / f.width, (cell_h - 52) / f.height)
        f = f.resize((max(1, int(f.width * k)), max(1, int(f.height * k))), Image.LANCZOS)
        px = cx + (cell_w - f.width) // 2
        py = header + (cell_h - 52 - f.height) // 2
        sheet.paste(f, (px, py), f.getchannel("A"))
        label = "%s  %s" % (cid.upper(), NAMES[cid])
        draw.text((cx + 10, cell_h + header - 34), label, fill=(210, 220, 240), font=sfont)
    sheet_path = os.path.join(ASSETS, "v3_sheet.jpg")
    sheet.save(sheet_path, quality=92)
    print("SHEET:", sheet_path, sheet.size)


if __name__ == "__main__":
    main()
