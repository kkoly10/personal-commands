import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {assertAllowedPath} from './path-policy.mjs';
import {AgentError} from './errors.mjs';
import fs from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
async function destinationNameRules(parent){
 const nonce=randomUUID();
 const probe=async(first,alias)=>{const file=path.join(parent,first);await fs.writeFile(file,'',{flag:'wx',mode:0o600});try{const [a,b]=await Promise.all([fs.stat(file),fs.stat(path.join(parent,alias)).catch(e=>{if(e.code==='ENOENT')return null;throw e;})]);return Boolean(b&&a.ino===b.ino&&a.dev===b.dev);}finally{await fs.unlink(file);}};
 return {caseInsensitive:await probe('PcCase-'+nonce,'pccase-'+nonce),normalizationInsensitive:await probe('pcnorm-'+nonce+'-é','pcnorm-'+nonce+'-e\u0301')};
}
export async function validateZip(source,destination,config) {
 const rules=await destinationNameRules(path.dirname(destination));
 const program=`import zipfile,sys,json,stat,unicodedata
rules=json.loads(sys.argv[2])
with zipfile.ZipFile(sys.argv[1]) as z:
 entries=z.infolist()
 if len(entries)>10000 or sum(x.file_size for x in entries)>536870912: raise ValueError('Archive exceeds extraction bounds')
 seen=set()
 for x in entries:
  n=x.filename
  if n.startswith(('/', '\\\\')) or '\\\\' in n or '..' in n.split('/') or ':' in n or '\\x00' in n or stat.S_ISLNK(x.external_attr>>16): raise ValueError('Unsafe archive member')
  key=unicodedata.normalize('NFC',n) if rules['normalizationInsensitive'] else n
  if rules['caseInsensitive']:key=key.casefold()
  if key in seen: raise ValueError('Duplicate or colliding archive member')
  seen.add(key)
 if z.testzip() is not None:raise ValueError('Archive CRC mismatch')
 print(json.dumps([x.filename for x in entries]))`;
 let names;try{names=JSON.parse(execFileSync('/usr/bin/python3',['-c',program,source,JSON.stringify(rules)],{encoding:'utf8',maxBuffer:4*1024*1024,stdio:['ignore','pipe','pipe']}));}catch{throw new AgentError('Archive has unsafe/colliding entries, invalid CRC, links, or excessive size.','ARCHIVE_UNSAFE');}
 for(const name of names)await assertAllowedPath(path.resolve(destination,name),config,{mustExist:false});
 return names;
}
