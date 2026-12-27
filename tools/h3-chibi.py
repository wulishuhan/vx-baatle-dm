"""Reimport the original H3 chibi takes before the full-size v3 batch."""
import sys, datetime, shutil
from pathlib import Path
work = Path('D:/AI/VideoGen/_vx_work')
sys.path.insert(0, str(work))
import import_clips as importer
target = Path(__file__).resolve().parent / '_h3'
clips = target / 'clips'
clips.mkdir(exist_ok=True, parents=True)
if 'launcher' in sys.argv:
    shutil.copyfile(target/'rin_launcher.mp4',clips/'rin_launcher.mp4')
    keys=['rin_launcher']
else:
    keys=[]
    for cid in ['rin','rengai','yalan','zero','shade','forge']:
        for act in ['idle','run','hurt','atk','heavy','skill']:
            if cid=='forge' and act=='hurt': continue
            key=cid+'_'+act
            takes=(work.parent/'ComfyUI/output/VX').glob(key+'_*.mp4')
            take=max(p for p in takes if datetime.datetime.fromtimestamp(p.stat().st_mtime)<datetime.datetime(2026,12,27,18))
            shutil.copyfile(take, clips/(key+'.mp4'))
            keys.append(key)
importer.CLIPS=str(clips)
importer.main(keys,str(target/('launcher' if 'launcher' in sys.argv else 'sheets')))
