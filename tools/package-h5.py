"""Build the standalone WebView/desktop test bundle with index.html at root."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import re
import json

root = Path(__file__).resolve().parents[1]
out = root / 'dist' / 'rift-zero-h5.zip'
out.parent.mkdir(exist_ok=True)
html = root / 'index.html'
files = [html]
for name in re.findall(r'(?:src|href)="((?:js|css)/[^"?]+)', html.read_text(encoding='utf8')):
    files.append(root / name)
for folder in ('assets', 'assets/anim'):
    files.extend(sorted((root / folder).glob('*.webp')))
# The source checkout and standalone archive use the exact same low-tier URLs.
compact_text = (root / 'js' / 'anim_compact.js').read_text(encoding='utf8')
compact = json.loads(compact_text.split('RZ.ANIM_COMPACT = ', 1)[1].strip().removesuffix(';'))
files.extend(root / m['src'] for m in compact.values())
with ZipFile(out, 'w', ZIP_DEFLATED) as package:
    for file in files:
        package.write(file, file.relative_to(root).as_posix())
with ZipFile(out) as package:
    if package.testzip() is not None:
        raise RuntimeError('ZIP integrity check failed')
print(f'{out}  {len(files)} files  {out.stat().st_size / 1048576:.2f} MiB')
