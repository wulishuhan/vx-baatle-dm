#!/usr/bin/env python3
'''Crop and encode two approved image-generated skill icon grids; never draws art.'''
import argparse, json
from pathlib import Path
from PIL import Image

HEROES = (('rin','rengai','yalan','zero'),('shade','forge','moon','abyss'))
SLOTS = ('1','2','3','ult')


def process_sheet(source, heroes, size=80):
    im = Image.open(source).convert('RGBA')
    w, h = im.size
    if min(w, h) < 512 or abs(w-h) > max(w, h)*0.08:
        raise ValueError(f'{source}: expected a square, high-resolution 4x4 sheet')
    assets = {}
    for row, hero in enumerate(heroes):
        for col, skill in enumerate(SLOTS):
            name = f'skill_{hero}_{skill}.webp'
            tile = im.crop((round(col*w/4), round(row*h/4), round((col+1)*w/4), round((row+1)*h/4)))
            pixels = tile.load()
            tw, th = tile.size
            # Only remove vivid near-key magenta, including anti-aliased edges.
            for y in range(th):
                for x in range(tw):
                    r,g,b,a = pixels[x,y]
                    if a and r >= 160 and b >= 160 and g <= 110 and min(r,b)-g >= 90 and abs(r-b) <= 70:
                        pixels[x,y] = (0,0,0,0)
            bounding = tile.getchannel('A').getbbox()
            if not bounding:
                raise ValueError(f'{name}: empty tile')
            x0,y0,x1,y1 = bounding
            if min(x0,y0,tw-x1,th-y1) < max(2,round(min(tw,th)*0.025)):
                raise ValueError(f'{name}: possible edge touch/neighbor bleed; inspect or regenerate the raw sheet')
            if (x1-x0)/tw < .40 or (y1-y0)/th < .40:
                raise ValueError(f'{name}: subject too small or grid misaligned')
            # Preserve the tile's proportions but normalize a small transparent margin.
            art=tile.crop(bounding)
            art.thumbnail((round(size*.94),round(size*.94)),Image.Resampling.LANCZOS)
            out=Image.new('RGBA',(size,size))
            out.alpha_composite(art,((size-art.width)//2,(size-art.height)//2))
            assets[name]=out
    return assets


def process_ultimate_pair(source, size=80):
    """Crop the two centered replacement symbols; keep the unmodified source sheet."""
    im = Image.open(source).convert('RGBA')
    w, h = im.size
    if min(w, h) < 512 or abs(w-h) > max(w, h)*0.08:
        raise ValueError(f'{source}: expected a square replacement sheet')
    out = {}
    for col, hero in enumerate(('zero', 'abyss')):
        # The approved art is centered in each half, within the middle half of the sheet.
        tile = im.crop((round(col*w/2), round(h/4), round((col+1)*w/2), round(h*3/4)))
        px = tile.load()
        tw, th = tile.size
        for y in range(th):
            for x in range(tw):
                r, g, b, a = px[x,y]
                if a and r >= 145 and b >= 145 and g <= 110 and min(r,b)-g >= 85 and abs(r-b) <= 100:
                    px[x,y] = (0,0,0,0)
        bbox = tile.getchannel('A').getbbox()
        if not bbox or min(bbox[0],bbox[1],tw-bbox[2],th-bbox[3]) < max(2,round(min(tw,th)*0.025)):
            raise ValueError(f'{hero}: replacement art touches crop edge; inspect original')
        art = tile.crop(bbox)
        if min(art.size) < min(tw,th)*.4:
            raise ValueError(f'{hero}: replacement too small')
        art.thumbnail((round(size*.94),round(size*.94)),Image.Resampling.LANCZOS)
        icon=Image.new('RGBA',(size,size))
        icon.alpha_composite(art,((size-art.width)//2,(size-art.height)//2))
        out[f'skill_{hero}_ult.webp'] = icon
    return out


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--sheet-a', required=True, type=Path)
    p.add_argument('--sheet-b', required=True, type=Path)
    p.add_argument('--out', required=True, type=Path)
    p.add_argument('--ult-pair', type=Path, help='Optional approved supplemental two-icon sheet')
    p.add_argument('--size', type=int, default=80, choices=(64,80,96,128))
    p.add_argument('--quality', type=int, default=82)
    a=p.parse_args()
    icons={}
    for source, heroes in zip((a.sheet_a,a.sheet_b), HEROES):
        icons.update(process_sheet(source,heroes,a.size))
    if a.ult_pair:
        icons.update(process_ultimate_pair(a.ult_pair,a.size))
    assert len(icons)==32
    a.out.mkdir(parents=True,exist_ok=True)
    if any((a.out/n).exists() for n in icons):
        raise FileExistsError('Existing output icons: choose another directory to avoid overwriting accepted assets.')
    records=[]
    for name,icon in icons.items():
        f=a.out/name
        icon.save(f,format='WEBP',quality=a.quality,method=6)
        with Image.open(f) as decoded:
            if decoded.size!=(a.size,a.size) or decoded.convert('RGBA').getchannel('A').getbbox() is None:
                raise ValueError(f'{f}: invalid encoded output')
        records.append({'file':name,'bytes':f.stat().st_size,'width':a.size,'height':a.size})
    total=sum(x['bytes'] for x in records)
    (a.out/'manifest.json').write_text(json.dumps({'icons':records,'total_bytes':total,'requires_visual_review':True},indent=2),encoding='utf-8')
    print(f'{len(records)} icons, {total/1024:.1f} KiB. Visually review before installing.')
    if total>115*1024: print('WARNING: exceeds recommended WeChat main-package budget; use smaller dimensions/quality.')


if __name__=='__main__':
    main()
