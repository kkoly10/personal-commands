from pathlib import Path
import subprocess,json,hashlib,zipfile,time
root=Path.cwd()
transfer=root.parent/'PC-OwnerAdmin-Transfer-20261027'
publish=transfer/'publish';publish.mkdir(parents=True,exist_ok=True)
paths=subprocess.check_output(['git','ls-files','--cached','--others','--exclude-standard','-z']).decode().split('\0')
prefixes=('agent/src/','agent/protocol/','agent/native/','agent/scripts/','agent/tests/','cloud/connection/src/','cloud/connection/tests/')
explicit={'agent/package.json','agent/package-lock.json','cloud/connection/package.json','cloud/connection/package-lock.json','cloud/connection/schema.sql'}
files=sorted(set(p for p in paths if p and (p.startswith(prefixes) or p in explicit) and not ('.env' in p.split('/') or 'node_modules' in p.split('/')) and (root/p).is_file() and not (root/p).is_symlink()))
assert files and 'agent/src/platform/windows-admin-exec.ps1' in files
manifest={'version':1,'sourceCommit':subprocess.check_output(['git','rev-parse','HEAD']).decode().strip(),'dirty':bool(subprocess.check_output(['git','status','--porcelain'])),'files':{p:{'sha256':hashlib.sha256((root/p).read_bytes()).hexdigest(),'bytes':(root/p).stat().st_size} for p in files}}
canonical=json.dumps(manifest,sort_keys=True,separators=(',',':')).encode();tree=hashlib.sha256(canonical).hexdigest();name='source-'+tree[:20]+'.zip';destination=publish/name
with zipfile.ZipFile(destination,'w',zipfile.ZIP_DEFLATED,compresslevel=6) as archive:
 for p in files:archive.writestr(p,(root/p).read_bytes())
 archive.writestr('candidate-source-manifest.json',canonical)
result={'filename':name,'sha256':hashlib.sha256(destination.read_bytes()).hexdigest(),'bytes':destination.stat().st_size,'files':len(files),'treeSha256':tree,'directory':str(transfer),'sourceCommit':manifest['sourceCommit'],'dirty':manifest['dirty']}
(transfer/'latest.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result))
