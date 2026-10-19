import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const root=fileURLToPath(new URL('../',import.meta.url));
if(process.platform!=='darwin')throw Error('MACOS_REQUIRED');
await fs.mkdir(path.join(root,'bin'),{recursive:true});
const source=path.join(root,'native/SystemDialogs.swift'),binary=path.join(root,'bin/komlan-dialogs'),temporary=binary+'.build-'+process.pid;
try{
 execFileSync('/usr/bin/xcrun',['swiftc','-O',source,'-o',temporary],{stdio:'inherit'});
 execFileSync('/usr/bin/codesign',['--force','--sign','-',temporary],{stdio:'inherit'});
 await fs.rename(temporary,binary);
 const hash=async p=>createHash('sha256').update(await fs.readFile(p)).digest('hex');
 await fs.writeFile(path.join(root,'bin/system-dialog-build.json'),JSON.stringify({sourceSha256:await hash(source),binarySha256:await hash(binary)})+'\n',{mode:0o600});
}finally{await fs.rm(temporary,{force:true}).catch(()=>{});}
console.log('Built the separate system-dialog helper; existing desktop helper preserved.');
