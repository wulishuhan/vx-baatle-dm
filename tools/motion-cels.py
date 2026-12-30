#!/usr/bin/env python3
"""Extract selected real video poses; never generate art. Preserve visual source."""
from pathlib import Path
import argparse,json,subprocess,tempfile
import numpy as np
from PIL import Image
from scipy.ndimage import label,binary_erosion,binary_fill_holes,distance_transform_edt
def main():
 p=argparse.ArgumentParser(description=__doc__)
 p.add_argument('--source',type=Path,required=True)
 p.add_argument('--name',default='rin_skill1',help='Output atlas ID (only alphanumeric and underscore)')
 p.add_argument('--groups',type=Path,help='Optional JSON mapping output IDs to frames/cols, all sharing one scale and anchor')
 p.add_argument('--out',type=Path,required=True)
 p.add_argument('--frames',required=True,help='One-based native video cel numbers in temporal order')
 p.add_argument('--standing',required=True,help='Native cel numbers with same starting/ending standing pose')
 p.add_argument('--dust',default='',help='Optional measured rectangle x1,y1,x2,y2:frame numbers separated by commas; only use outside body')
 p.add_argument('--mp-height',type=int,choices=[160,176],default=176)
 p.add_argument('--mp-quality',type=int,choices=range(76,89),default=84)
 args=p.parse_args()
 assert args.name.replace('_','').isalnum()
 numbers=list(map(int,args.frames.split(','))); standing=set(map(int,args.standing.split(',')))
 assert numbers==sorted(set(numbers)) and standing.issubset(numbers)
 rect=None; dust=set()
 if args.dust:
  r,f=args.dust.split(':');rect=tuple(map(int,r.split(',')));dust=set(map(int,f.split(',')))
  assert len(rect)==4 and dust.issubset(numbers)
 frames=[]
 with tempfile.TemporaryDirectory() as td:
  subprocess.run(['ffmpeg','-v','error','-i',str(args.source),'-map','0:v:0','-an',str(Path(td)/'%05d.png')],check=True)
  for k in numbers:
   t=np.asarray(Image.open(Path(td)/f'{k:05d}.png').convert('RGB'))
   h,w=t.shape[:2];rgb=t.astype(np.float32)
   edge=np.concatenate([rgb[:30].reshape(-1,3),rgb[:,:20].reshape(-1,3),rgb[:,-20:].reshape(-1,3)])
   bg=np.median(edge,axis=0)
   spread=float(np.percentile(np.linalg.norm(edge-bg,axis=1),95))
   if spread>12: raise ValueError(f'frame {k}: background not flat enough ({spread})')
   delta=np.linalg.norm(rgb-bg,axis=2)
   purple=bg[0]>bg[1]+15
   threshold=max(43,spread*3+10) if purple else max(20,spread*2+7)
   mask=delta>threshold
   if args.name.startswith('rin_') and bg[0]>bg[1]+45:
    # Rin has no saturated pink/purple design elements. Remove chroma
    # spill even in enclosed hair/leg gaps; skin does not meet blue excess.
    R,G,B=np.moveaxis(rgb,-1,0)
    mask &= ~((R-G>45)&(B-G>45)&(R>G*1.2)&(B>G*1.2))

   if args.name.startswith('rengai_'):
    # Warm red/gold/black character, with no cyan, blue or violet costume
    # features. Suppress the generator's teal radial background spill while
    # preserving orange flames, skin, dark red hair and gold armor.
    R,G,B=np.moveaxis(rgb,-1,0)
    cold=((B>110)&(B-R>18))|((G>110)&(B>110)&(G-R>12)&(B-R>12))
    magenta=(R-G>50)&(B-G>50)&(B>R*.7)
    mask &= ~(cold|magenta)
   if k in dust:
    x1,y1,x2,y2=rect
    assert 0<=x1<x2<=w and 0<=y1<y2<=h
    mask[y1:y2,x1:x2]=False
   lab,n=label(mask);counts=np.bincount(lab.ravel());counts[0]=0
   idx=counts.argmax();mask=lab==idx
   # Tiny enclosed islands of background-like blue on ice hair/clothing are
   # not actual holes. Keep larger true gaps, e.g. between arms and legs.
   holes=binary_fill_holes(mask)&~mask
   hl,_=label(holes);hs=np.bincount(hl.ravel());hs[0]=99999999
   if not purple: mask |= (hs[hl]<=90)
   if counts[idx] < h*w*.035: raise ValueError(f'frame {k}: empty/fragmented body')
   ys,xs=np.where(mask); l,r,b,u=xs.min(),xs.max()+1,ys.max()+1,ys.min()
   if min(l,u,w-r,h-b)<min(h,w)*.02:raise ValueError(f'frame {k}: body touches source border')
   # Eliminate contaminated compression/chroma rim using nearby interior color,
   # without resizing individual cels or painting new anatomy.
   inner=binary_erosion(mask,iterations=5)
   if not inner.any():raise ValueError(f'frame {k}: no body interior')
   nearest=distance_transform_edt(~inner,return_distances=False,return_indices=True)
   clean=t.copy()
   border=mask&~inner
   # Approximate a proper edge matte using the local foreground color
   # and the measured solid video background, rather than making every
   # contaminated rim pixel fully opaque.
   foreground=t[nearest[0][border],nearest[1][border]].astype(np.float32)
   diff=foreground-bg
   a=np.clip(np.sum((rgb[border]-bg)*diff,axis=1)/np.maximum(1,np.sum(diff*diff,axis=1)),0,1)
   alpha=mask.astype(np.float32)
   alpha[border]=a
   clean[border]=foreground.astype(np.uint8)
   if args.name.startswith('zero_') and max(bg)<50:
    # The generator composites a faint gold halo over a near-black field.
    # Un-premultiply only the measured dim orange rim outside the shield
    # (right side, close to silhouette); keep solid navy armor and gold trim.
    R,G,B=np.moveaxis(rgb,-1,0)
    rim=mask & (np.arange(w)[None,:]>w*.60) & (distance_transform_edt(mask)<=12) & (R<100) & (R-G>12) & (G-B>6)
    rel=np.maximum(0,rgb[rim]-bg)
    fac=np.clip(rel[:,0]/170,0.01,1)
    alpha[rim]=np.minimum(alpha[rim],fac)
    clean[rim]=np.clip(rel/fac[:,None],0,255).astype(np.uint8)
   art=Image.fromarray(np.dstack([clean,np.round(alpha*255).astype(np.uint8)])).crop((l,u,r,b))
   frames.append((k,art,(int(l),int(u),int(r),int(b)),w,spread,bg.astype(int).tolist()))
 heights=np.array([a.height for k,a,*_ in frames if k in standing],dtype=float)
 if len(heights)<2 or heights.std()/heights.mean()>.08:raise ValueError('standing body scale drift')
 scale=240/np.median(heights)
 # Native cells share one camera, horizontal anchor and scale. Runtime supplies rush movement.
 fw,fh,mh,cols=360,288,args.mp_height,5
 mw=mh*5//4
 rows=(len(frames)+cols-1)//cols
 web=Image.new('RGBA',(fw*cols,fh*rows));mp=Image.new('RGBA',(mw*cols,mh*rows))
 preview=Image.new('RGB',web.size,(22,35,52));result=[];review=[];cels={}
 for i,(k,art,box,w,spread,bg) in enumerate(frames):
  art=art.resize((round(art.width*scale),round(art.height*scale)),Image.Resampling.LANCZOS)
  x=round(fw/2+(box[0]-w/2)*scale);y=275-art.height
  if min(x,y,fw-x-art.width,fh-y-art.height)<5:raise ValueError(f'frame {k} does not fit fixed scale')
  cel=Image.new('RGBA',(fw,fh));cel.alpha_composite(art,(x,y));cels[k]=cel
  xy=((i%cols)*fw,(i//cols)*fh)
  web.alpha_composite(cel,xy);preview.paste(cel,xy,cel)
  mp.alpha_composite(cel.resize((mw,mh),Image.Resampling.LANCZOS),((i%cols)*mw,(i//cols)*mh))
  result.append(dict(source_cel=k,source_bbox=box,x=x,y=y,width=art.width,height=art.height,baseline=y+art.height,edge_color=bg,edge_variation=round(spread,2)))
  bg_img=Image.new('RGBA',cel.size,(22,35,52,255));bg_img.alpha_composite(cel);review.append(bg_img.convert('RGB'))
 args.out.mkdir(exist_ok=False,parents=True)
 groups=json.loads(args.groups.read_text()) if args.groups else {args.name:{'frames':numbers,'cols':cols}}
 atlas_records={}
 for name,spec in groups.items():
  assert name.replace('_','').isalnum()
  group=spec['frames'];gc=spec['cols']
  assert len(group)==len(set(group)) and group==sorted(group) and set(group).issubset(cels) and 2<=gc<=8
  gr=(len(group)+gc-1)//gc
  wimg=Image.new('RGBA',(fw*gc,fh*gr));mimg=Image.new('RGBA',(mw*gc,mh*gr))
  for i,k in enumerate(group):
   cel=cels[k];wimg.alpha_composite(cel,((i%gc)*fw,(i//gc)*fh))
   mimg.alpha_composite(cel.resize((mw,mh),Image.Resampling.LANCZOS),((i%gc)*mw,(i//gc)*mh))
  wimg.save(args.out/(name+'.webp'),quality=88,method=6)
  mimg.save(args.out/(name+'_mp.webp'),quality=args.mp_quality,method=6)
  atlas_records[name]=dict(source_cels=group,cols=gc,rows=gr,web_bytes=(args.out/(name+'.webp')).stat().st_size,mp_bytes=(args.out/(name+'_mp.webp')).stat().st_size)
 preview.save(args.out/'qc-preview.png')
 review[0].save(args.out/'preview.gif',save_all=True,append_images=review[1:],duration=45,loop=0)
 (args.out/'qc.json').write_text(json.dumps(dict(source=args.source.name,scale=scale,frames=result,width=fw,height=fh,mp_width=mw,mp_height=mh,mp_quality=args.mp_quality,cols=cols,rows=rows,groups=atlas_records,requires_visual_review=True),indent=2))
 print('accepted',len(frames),'scale',scale,atlas_records)
if __name__=='__main__':main()
