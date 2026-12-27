"""Publish staged H3 chibi animations through the existing Web and WeChat asset pipeline."""
import json, shutil, subprocess, sys, time
from pathlib import Path
from PIL import Image
import anim_feather, mp_assets

root = Path(__file__).resolve().parents[1]
stage = root/'tools/_h3'
sheets = stage/'sheets'
work = Path('D:/AI/VideoGen/_vx_work')
def read_meta(folder):
    raw=(folder/'anim_meta.js').read_text(encoding='utf-8')
    return json.loads(raw.split('RZ.ANIM_META = ')[1].strip().rstrip(';'))

keys=[p.stem for p in sheets.glob('*.webp') if p.stem!='rin_launcher']
assert len(keys)==35
meta=read_meta(root/'js')
backup=stage/'original'
backup.mkdir(exist_ok=True)
for name in ['anim_meta.js','anim_trim.js','anim_loop.js']:
    if not (backup/name).exists(): shutil.copyfile(root/'js'/name,backup/name)
take=read_meta(sheets)
for key in keys: meta[key]=take[key]
meta['rin_launcher']=read_meta(stage/'launcher')['rin_launcher']
meta['rin_launcher']['ay']=round(500/512,4)
keys.append('rin_launcher')
shutil.copyfile(stage/'launcher/rin_launcher.webp',sheets/'rin_launcher.webp')
anim_feather.ANIM=str(sheets)
anim_feather.BAK=str(stage/'unfeathered')
anim_feather.main()

for key in keys:
    dest=root/'assets/anim'/(key+'.webp')
    if dest.exists() and not (backup/dest.name).exists(): shutil.copyfile(dest,backup/dest.name)
    shutil.copyfile(sheets/dest.name,dest)
lines=['/* MiniMax H3 sprite atlas metadata */','window.RZ = window.RZ || {};','RZ.ANIM_REV = "'+time.strftime('%Y%m%d%H%M%S')+'";','RZ.ANIM_META = {']
lines.append(',\n'.join('  "'+key+'": '+json.dumps(meta[key]) for key in sorted(meta)))
(root/'js/anim_meta.js').write_text('\n'.join(lines)+'\n};\n',encoding='utf-8')
shutil.copyfile(work/'loop_find.py',stage/'loop_find.py')
for script in [stage/'loop_find.py',root/'tools/anim_trim_gen.py']:
    subprocess.run([sys.executable,'-B',str(script)],check=True)
shutil.copyfile(root/'js/anim_loop.js',root/'tools/mp-engine/src/anim_loop.js')
mapping={key:'p_'+key.split('_')[0] for key in meta}
for key in keys:
    with Image.open(sheets/(key+'.webp')) as im:
        w,h=im.size
        frame=mp_assets.FW
        output=im.convert('RGBA').resize((w//288*frame,h//288*frame),Image.LANCZOS)
        data=mp_assets.np.array(output)
        data[data[...,3]<16]=0
        target=root/'miniprogram/packs'/mapping[key]/'anim'/(key+'.webp')
        mp_assets.save_webp(Image.fromarray(data),str(target),mp_assets.ANIM_Q,mp_assets.ANIM_AQ)
mp_assets.write_anim_meta(mapping)
print('Published',len(keys))
