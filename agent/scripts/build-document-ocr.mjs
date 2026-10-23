import fs from 'node:fs/promises';import path from 'node:path';import {fileURLToPath} from 'node:url';import {execFileSync} from 'node:child_process';import {createHash} from 'node:crypto';
export async function buildDocumentOcr(root=fileURLToPath(new URL('../',import.meta.url))){
 if(process.platform!=='darwin')return {available:false,reasonCode:'MACOS_REQUIRED'};
 await fs.mkdir(path.join(root,'bin'),{recursive:true});const source=path.join(root,'native/DocumentOCR.swift'),binary=path.join(root,'bin/pc-document-ocr'),temporary=binary+'.build-'+process.pid;
 try{execFileSync('/usr/bin/xcrun',['swiftc','-O',source,'-o',temporary],{stdio:'inherit'});execFileSync('/usr/bin/codesign',['--force','--sign','-',temporary],{stdio:'inherit'});await fs.rename(temporary,binary);const sha=b=>createHash('sha256').update(b).digest('hex'),record={version:1,sourceSha256:sha(await fs.readFile(source)),binarySha256:sha(await fs.readFile(binary))};await fs.writeFile(path.join(root,'bin/document-ocr-build.json'),JSON.stringify(record));return {available:true,...record};}finally{await fs.rm(temporary,{force:true});}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(JSON.stringify(await buildDocumentOcr()));
