import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {assertAllowedPath} from './path-policy.mjs';
import {AgentError} from './errors.mjs';
export async function validateZip(source,destination,config) {
 const program=`import zipfile,sys,json,stat
with zipfile.ZipFile(sys.argv[1]) as z:
 entries=z.infolist()
 if len(entries)>10000 or sum(x.file_size for x in entries)>536870912: raise ValueError('Archive exceeds extraction bounds')
 seen=set()
 for x in entries:
  n=x.filename
  if n.startswith(('/', '\\\\')) or '\\\\' in n or '..' in n.split('/') or ':' in n or '\\x00' in n or stat.S_ISLNK(x.external_attr>>16): raise ValueError('Unsafe archive member')
  if n in seen: raise ValueError('Duplicate archive member')
  seen.add(n)
 print(json.dumps([x.filename for x in entries]))`;
 let names;try{names=JSON.parse(execFileSync('/usr/bin/python3',['-c',program,source],{encoding:'utf8',maxBuffer:4*1024*1024,stdio:['ignore','pipe','pipe']}));}catch{throw new AgentError('Archive has unsafe entries, links, or excessive size.','ARCHIVE_UNSAFE');}
 for(const name of names)await assertAllowedPath(path.resolve(destination,name),config,{mustExist:false});
 return names;
}
