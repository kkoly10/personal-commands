import fs from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
if(process.platform!=='darwin') { console.log('Native helper build skipped: macOS required.'); process.exit(0); }
await fs.mkdir(path.join(root,'bin'),{recursive:true});
execFileSync('/usr/bin/xcrun',['swiftc','-O',path.join(root,'native/Accessibility.swift'),'-o',path.join(root,'bin/komlan-ax')],{stdio:'inherit'});
execFileSync('/usr/bin/codesign',['--force','--sign','-',path.join(root,'bin/komlan-ax')],{stdio:'inherit'});
console.log('Built local Accessibility helper.');
