#!/usr/bin/env python3
"""Crop one approved image-generated body-action sheet. No art is drawn here."""
import argparse, json
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import label, find_objects, binary_erosion, distance_transform_edt

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--raw',type=Path,required=True)
    p.add_argument('--out',type=Path,required=True)
    p.add_argument('--name',required=True)
    p.add_argument('--rows',type=int,default=3)
    p.add_argument('--cols',type=int,default=2)
    p.add_argument('--row-edges',help='Optional measured source row boundaries in pixels, including 0 and image height; retain strict body edge checks')
    p.add_argument('--col-edges',help='Optional measured source column boundaries in pixels, including 0 and image width; retain strict body edge checks')
    p.add_argument('--source-frames',help='Comma-separated accepted source cell indices, in playback order; rejected cells stay in the original sheet')
    p.add_argument('--output-cols',type=int,help='Columns in compact output when using explicit source frames')
    p.add_argument('--count',type=int,help='Number of accepted leading frames (leave remainder unused)')
    p.add_argument('--standing-frames',default='0,4,5',help='Indices of equivalent standing poses for one shared scale')
    p.add_argument('--body-height',type=int,default=240)
    p.add_argument('--airborne-frames',default='',help='Indices of airborne poses aligned to standing-equivalent body center; other frames retain feet anchor')
    p.add_argument('--trim-ground-line',action='store_true',help='Remove unintended thin colored floor strokes below feet, retaining vertically supported body pixels')
    p.add_argument('--wide',action='store_true',help='Use 9:8 cells for wide body poses without shrinking anatomy')
    p.add_argument('--red-magenta',action='store_true',help='Selective hue threshold for measured red-biased saturated magenta backgrounds; protects dark purple costumes')
    p.add_argument('--deep-magenta',action='store_true',help='Red-dominant dark saturated magenta, measured from source edges; retains lavender costume hues')
    p.add_argument('--alternate-raw',type=Path,help='Optional same-size, same-grid reference sheet for replacing specific rejected source cells')
    p.add_argument('--alternate-frames',default='',help='Source cell indices read from alternate sheet, retaining original sheets')
    p.add_argument('--strict-magenta',action='store_true',help='Protect purple costume and hair; key only near the actual saturated magenta background')
    a=p.parse_args()
    if not a.name.replace('_','').isalnum(): raise ValueError('invalid name')
    im=np.array(Image.open(a.raw).convert('RGB'))
    h,w=im.shape[:2]
    if sum([a.strict_magenta,a.red_magenta,a.deep_magenta])>1: raise ValueError('choose one chroma mode')
    alt_indices=set(map(int,a.alternate_frames.split(','))) if a.alternate_frames else set()
    if bool(a.alternate_raw)!=bool(alt_indices): raise ValueError('alternate source and cell indices must be supplied together')
    alt=np.array(Image.open(a.alternate_raw).convert('RGB')) if a.alternate_raw else None
    if alt is not None and alt.shape!=im.shape: raise ValueError('alternate sheet dimensions differ')
    rows,cols=a.rows,a.cols
    count=a.count if a.count is not None else rows*cols
    if not 1<=count<=rows*cols: raise ValueError('invalid accepted count')
    if rows<2 or cols<2 or min(h//rows,w//cols)<160: raise ValueError('invalid grid')
    if a.source_frames and a.count is not None: raise ValueError('choose --count or --source-frames')
    selected=list(map(int,a.source_frames.split(','))) if a.source_frames else list(range(count))
    if not selected or len(set(selected))!=len(selected) or min(selected)<0 or max(selected)>=rows*cols: raise ValueError('invalid source frame indices')
    outcols=a.output_cols if a.output_cols is not None else cols
    if not 1<=outcols<=len(selected): raise ValueError('invalid output columns')
    outrows=(len(selected)+outcols-1)//outcols if a.source_frames or a.output_cols else rows
    row_edges=list(map(int,a.row_edges.split(','))) if a.row_edges else [round(r*h/rows) for r in range(rows+1)]
    if len(row_edges)!=rows+1 or row_edges[0]!=0 or row_edges[-1]!=h or any(b-a<160 for a,b in zip(row_edges,row_edges[1:])): raise ValueError('invalid row edges')
    col_edges=list(map(int,a.col_edges.split(','))) if a.col_edges else [round(c*w/cols) for c in range(cols+1)]
    if len(col_edges)!=cols+1 or col_edges[0]!=0 or col_edges[-1]!=w or any(b-a<160 for a,b in zip(col_edges,col_edges[1:])): raise ValueError('invalid col edges')
    if not alt_indices.issubset(selected): raise ValueError('alternate cells not selected')
    frames=[]; heights=[]
    for index in selected:
        r,c=divmod(index,cols)
        source=alt if index in alt_indices else im
        t=source[row_edges[r]:row_edges[r+1],col_edges[c]:col_edges[c+1]]
        R,G,B=np.moveaxis(t.astype(np.int16),-1,0)
        if a.strict_magenta:
            key=(R>220)&(B>210)&(G<70)&(np.abs(R-B)<55)
        elif a.deep_magenta:
            key=(R>160)&(B>100)&(G<75)&(R-G>115)&(B-G>65)&(R-B>40)
        elif a.red_magenta:
            key=(R>185)&(B>135)&(G<100)&(R-G>110)&(B-G>80)
        else:
            key=(R>140)&(B>120)&(G<115)&(np.minimum(R,B)-G>65)&(np.abs(R-B)<125)
        lab,n=label(~key); counts=np.bincount(lab.ravel())
        counts[0]=0
        idx=np.argmax(counts)
        if counts[idx]<t.shape[0]*t.shape[1]*.04: raise ValueError(f'empty cell {r},{c}')
        bbox=find_objects(lab)[idx-1]
        if min(bbox[0].start,bbox[1].start,t.shape[0]-bbox[0].stop,t.shape[1]-bbox[1].stop)<max(2,round(min(t.shape[:2])*.02)):
            raise ValueError(f'body touches source cell edge: {r},{c}')
        mask=lab==idx
        if a.trim_ground_line:
            # Some rendered sheets put a thin floor stroke at the character's feet.
            # Limit cleanup to the lowest 3% of the body, retaining columns supported by the feet.
            stop=bbox[0].stop
            band=max(4,round((stop-bbox[0].start)*.03))
            start=stop-band
            support=mask[max(bbox[0].start,start-band):start].sum(axis=0)>=max(2,band//3)
            # Allow slight taper/antialiasing of toes. Remove unsupported horizontal strokes only.
            support=np.convolve(support.astype(int),np.ones(5,dtype=int),mode='same')>0
            mask[start:stop]&=support[None,:]
            # The residual saturated floor hue is outside the lavender costume range.
            floor=(G<35)&(R>80)&(B>90)&(np.minimum(R,B)-G>60)
            mask[start:stop]&=~floor[start:stop]
        inner=binary_erosion(mask,iterations=5 if (a.red_magenta or a.deep_magenta) else 3)
        if not inner.any(): raise ValueError('empty interior')
        border=mask&~inner
        _,ind=distance_transform_edt(~inner,return_indices=True)
        rgb=t.copy()
        rgb[border]=t[ind[0][border],ind[1][border]]
        rgba=np.dstack([rgb,mask.astype(np.uint8)*255])
        crop=Image.fromarray(rgba[bbox])
        frames.append((crop,bbox,t.shape)); heights.append(crop.height)
    stand=list(map(int,a.standing_frames.split(',')))
    if not stand or min(stand)<0 or max(stand)>=len(frames):raise ValueError('invalid standing indices')
    standing=np.array([heights[i] for i in stand],dtype=float)
    if standing.std()/standing.mean()>.08: raise ValueError('standing size drift > 8%')
    scale=a.body_height / np.median(standing)
    air=set(map(int,a.airborne_frames.split(','))) if a.airborne_frames else set()
    if not air.issubset(range(len(frames))): raise ValueError('invalid airborne indices')
    ww,mw=(324,198) if a.wide else (288,176)
    web=Image.new('RGBA',(ww*outcols,288*outrows))
    mp=Image.new('RGBA',(mw*outcols,176*outrows))
    preview=Image.new('RGB',(ww*outcols,288*outrows),(22,35,52))
    report=[]
    for k,(crop,bbox,shape) in enumerate(frames):
        art=crop.resize((round(crop.width*scale),round(crop.height*scale)),Image.Resampling.LANCZOS)
        x=round(ww/2+(bbox[1].start-shape[1]/2)*scale)
        # Match the standing body's center in midair, rather than dragging tucked legs to the grounded baseline.
        y=round(275-(a.body_height+art.height)/2) if k in air else 275-art.height
        if min(x,y,ww-x-art.width,288-y-art.height)<5:
            raise ValueError(f'frame {k} does not fit shared scale/anchor')
        f=Image.new('RGBA',(ww,288)); f.alpha_composite(art,(x,y))
        web.alpha_composite(f,((k%outcols)*ww,(k//outcols)*288))
        mp.alpha_composite(f.resize((mw,176),Image.Resampling.LANCZOS),((k%outcols)*mw,(k//outcols)*176))
        preview.paste(f,((k%outcols)*ww,(k//outcols)*288),f)
        report.append(dict(frame=k,source_cell=selected[k],source_image=(a.alternate_raw if selected[k] in alt_indices else a.raw).name,x=x,y=y,width=art.width,height=art.height,baseline=y+art.height,anchor="air-center" if k in air else "feet"))
    a.out.mkdir(parents=True,exist_ok=True)
    paths=[a.out/(a.name+'.webp'),a.out/(a.name+'_mp.webp'),a.out/'qc-preview.png',a.out/'qc.json']
    if any(x.exists() for x in paths): raise FileExistsError('choose a fresh processing directory')
    web.save(paths[0],quality=88,method=6); mp.save(paths[1],quality=84,method=6);preview.save(paths[2])
    paths[3].write_text(json.dumps(dict(scale=scale,frames=report,requires_visual_review=True),indent=2),encoding='utf8')
    print('Done:',len(frames),'frames; Web/MP bytes',paths[0].stat().st_size,paths[1].stat().st_size)

if __name__=='__main__': main()
