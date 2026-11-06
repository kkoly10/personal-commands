import fs from 'node:fs/promises';
import {recordNativeBuild} from '../src/native-build-state.mjs';
import {recordPtyBuild} from '../src/pty-build-state.mjs';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
if(process.platform!=='darwin') { console.log('Native helper build skipped: macOS required.'); process.exit(0); }
await fs.mkdir(path.join(root,'bin'),{recursive:true});
const output=path.join(root,'bin/komlan-ax'),temporary=output+'.build-'+process.pid;
try{
 execFileSync('/usr/bin/xcrun',['swiftc','-O',path.join(root,'native/Accessibility.swift'),'-o',temporary],{stdio:'inherit'});
 execFileSync('/usr/bin/codesign',['--force','--sign','-',temporary],{stdio:'inherit'});
 await fs.rename(temporary,output);await recordNativeBuild(root);
}finally{await fs.rm(temporary,{force:true}).catch(()=>{});}
console.log('Built and recorded local Accessibility helper.');
const ptyOutput=path.join(root,'bin/pc-pty-relay'),ptyTemporary=ptyOutput+'.build-'+process.pid;
try{
 execFileSync('/usr/bin/xcrun',['clang','-std=c11','-O2','-Wall','-Wextra','-Werror',path.join(root,'native/macos/PtyRelay.c'),'-o',ptyTemporary],{stdio:'inherit'});
 execFileSync('/usr/bin/codesign',['--force','--sign','-',ptyTemporary],{stdio:'inherit'});
 await fs.rename(ptyTemporary,ptyOutput);await recordPtyBuild(root);
}finally{await fs.rm(ptyTemporary,{force:true}).catch(()=>{});}
console.log('Built and recorded local PTY relay.');
await import('./build-system-dialogs.mjs');
const {buildDocumentOcr}=await import('./build-document-ocr.mjs');await buildDocumentOcr(root);
