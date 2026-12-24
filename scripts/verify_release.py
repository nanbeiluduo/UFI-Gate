"""Check public key continuity, legacy ARM schema and every published asset."""
import base64
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import zipfile

# Public key from the official v1.2.3 build-info.json. Never put a seed here.
LEGACY_KEY = "bmadSaJ26oV/tRBxK6j3d/WOkYg7YgppH1cNFhfeuiA="
def verify(out, production):
    info=json.loads((out/'build-info.json').read_bytes())
    version=info['version']
    key=info['update_public_key']
    if not info['signed_updates'] or len(base64.b64decode(key,validate=True))!=32:
        raise ValueError("Missing signing key")
    if production and key!=LEGACY_KEY:
        raise ValueError("UPDATE_SIGNING_KEY must match the v1.2.3 public key")
    prefix='UFI-Gate-'+version+'-'
    expected={'build-info.json',prefix+'source.zip',prefix+'arm32.js',prefix+'arm64.js'}
    for folder,name,required,minimum in [
        (out,'update.json',{'arm32':'arm32-update.tar.gz','arm64':'arm64-update.tar.gz'},'1.0.9'),
        (out/'openwrt','update-openwrt.json',{'openwrt-aarch64_generic':'openwrt-aarch64_generic.apk',
         'openwrt-aarch64_generic-offline':'openwrt-aarch64_generic.tar.gz'},'2.0.0')
    ]:
        manifest=folder/name
        subprocess.run(['go','run','-mod=vendor','./tools/update-sign','--verify',str(manifest),'--key',key],check=True)
        data=json.loads(manifest.read_bytes())
        if (data['version'], data['protocol'],data['min_version'],len(data['assets']))!=(version,1,minimum,2):
            raise ValueError('Incompatible manifest '+name)
        expected.update([name,name+'.sig'])
        for asset in data['assets']:
            path=folder/(prefix+required.pop(asset['arch']))
            if asset['name']!=path.name or not 0<asset['size']==path.stat().st_size<=24<<20 or hashlib.sha256(path.read_bytes()).hexdigest()!=asset['sha256']:
                raise ValueError('Incorrect update asset '+str(path))
            expected.add(path.name)
    listed=set()
    for line in (out/'SHA256SUMS').read_text().splitlines():
        digest,name=line.split('  ',1)
        if name not in expected or name in listed:
            raise ValueError('Unexpected or duplicate checksum entry '+name)
        path=out/name
        if not path.is_file():path=out/'openwrt'/name
        if hashlib.sha256(path.read_bytes()).hexdigest()!=digest:
            raise ValueError('Hash mismatch '+name)
        listed.add(name)
    if listed!=expected:raise ValueError('Missing checksums '+str(expected-listed))
    with zipfile.ZipFile(out/(prefix+'source.zip')) as z:
        if z.testzip():raise ValueError('Damaged source archive')
        for name in z.namelist():
            if Path(name).name.lower() in {'oaf.bin', 'feature.cfg', 'feature.bin', 'fwxb.bin'}:
                raise ValueError('Unexpected OAF feature database in source archive: '+name)
        for p in ('frontend/package-lock.json','frontend/workspace.tsx','frontend/designer.jsx','backend/web/ui/designer.js','backend/web/ui/designer.css','docs/releases/v'+version+'.md','backend/web/ui/workspace.js',
                  'backend/web/ui/workspace.css','backend/main.go','scripts/build.py',
                  'backend/oaf.go','backend/oaf_format.go','backend/oaf_match.go','backend/dpi_flow.go',
                  'backend/web/guard.js','backend/web/OAF-NOTICE.txt','backend/web/OAF-LICENSE.txt',
                  'packaging/arm/plugin.template.js','packaging/arm/service.sh','packaging/arm/emergency-recover.sh'):
            if 'UFI-Gate/'+p not in z.namelist():raise ValueError('Missing source file '+p)
    print('Verified both signatures, ARM v1 compatibility and',len(listed),'checksums')
if __name__=='__main__':
    verify(Path('dist'),'--production' in sys.argv)
