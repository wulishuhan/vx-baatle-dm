# Windows standalone offline test APK. No Gradle or remote dependencies.
from pathlib import Path
from zipfile import ZipFile
from tempfile import TemporaryDirectory
import os, subprocess, sys, shutil

root = Path(__file__).resolve().parents[1]
src = root / 'android'
out = root / 'dist'
sdk = Path(os.environ.get('ANDROID_HOME') or Path(os.environ['LOCALAPPDATA'])/'Android/Sdk')
tools = sdk/'build-tools/33.0.2'
jar = sdk/'platforms/android-33-ext5/android.jar'
jdk = Path(shutil.which('javac')).parent
key = Path.home()/'.android/riftzero-test.jks'

def run(*args):
    subprocess.run(list(map(str,args)),check=True,cwd=root)

run(sys.executable, root/'tools/package-h5.py')
with TemporaryDirectory() as temp:
    tmp=Path(temp)
    assets=tmp/'assets'
    with ZipFile(out/'rift-zero-h5.zip') as z:
        z.extractall(assets)
    shutil.copy(src/'bench.js',assets)
    run(jdk/'javac.exe','-encoding','UTF-8','-source','8','-target','8','-bootclasspath',jar,'-d',tmp,src/'Arena.java')
    run(jdk/'java.exe','-cp',tools/'lib/d8.jar','com.android.tools.r8.D8','--min-api','24','--lib',jar,'--output',tmp,*tmp.rglob('*.class'))
    apk=tmp/'unsigned.apk'
    run(tools/'aapt.exe','package','-f','-M',src/'AndroidManifest.xml','-I',jar,'-A',assets,'-F',apk)
    with ZipFile(apk,'a') as z:
        z.write(tmp/'classes.dex','classes.dex')
    run(tools/'zipalign.exe','4',apk,tmp/'aligned.apk')
    if not key.exists():
        key.parent.mkdir(exist_ok=True)
        run(jdk/'keytool.exe','-genkeypair','-keystore',key,'-alias','playtest','-storepass','android','-keypass','android','-keyalg','RSA','-keysize','2048','-validity','3650','-dname','CN=Rift Zero Local Test')
    signer=[jdk/'java.exe','-jar',tools/'lib/apksigner.jar']
    target=out/'rift-zero-playtest.apk'
    run(*signer,'sign','--ks',key,'--ks-pass','pass:android','--out',target,tmp/'aligned.apk')
    run(*signer,'verify','--verbose',target)
    print(target)
