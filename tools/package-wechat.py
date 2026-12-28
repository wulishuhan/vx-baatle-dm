# Build an importable WeChat Mini Program project without credentials or local IDE state.
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
source = root / 'miniprogram'
dist = root / 'dist'
dist.mkdir(exist_ok=True)
env = os.environ.copy()
subprocess.run(['node','tools/mp-engine/build.js'], cwd=root, check=True)
config = json.loads((source/'project.config.json').read_text(encoding='utf8'))
appid = env.get('RZ_WECHAT_APPID') or config['appid']
if appid != 'touristappid' and not re.fullmatch('wx[0-9a-fA-F]{16}',appid):
    raise ValueError('Invalid WeChat AppID format')
config['appid'] = appid
skip = {x['value'] for x in config['packOptions']['ignore']}
folders = {'assets','engine','pages','packs','utils'}
files = {'app.json','app.wxss','app.js','sitemap.json','package.json','package-lock.json','project.config.json'}
wxbin = Path(env.get('RZ_WX_COMPILERS', r'D:/微信web开发者工具/resources/app.asar.unpacked/node_modules/wcc-exec'))
with tempfile.TemporaryDirectory() as temp:
    work = Path(temp)
    archive = work/'rift-zero-wechat.zip'
    with ZipFile(archive,'w',ZIP_DEFLATED) as z:
        for p in sorted(source.iterdir()):
            if p.name not in files | folders:
                continue
            for f in sorted(p.rglob('*')) if p.is_dir() else [p]:
                rel = f.relative_to(source)
                if not f.is_file() or rel.as_posix() in skip or any(x.startswith('.') for x in rel.parts):
                    continue
                if f.name == 'project.config.json':
                    z.writestr(f.name,json.dumps(config,ensure_ascii=False,indent=2))
                elif f.suffix in {'.json','.js','.wxml','.wxss','.webp'}:
                    z.write(f,rel.as_posix())
    stage = work/'verify'
    with ZipFile(archive) as z:
        if z.testzip() is not None:
            raise RuntimeError('ZIP integrity check failed')
        z.extractall(stage)
    env['RZ_MP_ROOT'] = str(stage)
    for name in ('mp-validate.js','wechat-test.cjs'):
        subprocess.run(['node',root/'tools'/name],env=env,check=True,cwd=root)
    for compiler,ext in [('wcc','wxml'),('wcsc','wxss')]:
        exe = wxbin/(compiler+'.exe')
        if not exe.exists():
            print('Compiler unavailable:',compiler)
            continue
        inputs = ['./'+p.relative_to(stage).as_posix() for p in sorted(stage.rglob('*.'+ext))]
        subprocess.run([exe,*inputs],cwd=stage,check=True,stdout=subprocess.DEVNULL)
        print(compiler,'OK',len(inputs))
    out = dist/archive.name
    out.write_bytes(archive.read_bytes())
    print(out,round(out.stat().st_size/1048576,2),'MiB')
