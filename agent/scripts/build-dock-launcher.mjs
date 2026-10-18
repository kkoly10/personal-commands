import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
if(process.platform!=='darwin'){console.log('Mac launcher build skipped on non-macOS');process.exit(0);}
const source=path.join(root,'native/PersonalCommandsLauncher.swift');
const bundle=path.join(root,'bin/Personal Commands.app');
const executable=path.join(bundle,'Contents/MacOS/PersonalCommandsLauncher');
const iconSource=path.resolve(root,'../brand/assets/mac/PersonalCommands.icns');
const iconTarget=path.join(bundle,'Contents/Resources/AppIcon.icns');
const info=path.join(bundle,'Contents/Info.plist');
const tmp=executable+'.building-'+process.pid;
const sha=x=>createHash('sha256').update(x).digest('hex');
await fs.mkdir(path.dirname(executable),{recursive:true});
await fs.mkdir(path.dirname(iconTarget),{recursive:true});
try{
  execFileSync('/usr/bin/xcrun',['swiftc','-parse-as-library','-O',source,'-o',tmp],{stdio:'inherit',timeout:120000});
  await fs.rename(tmp,executable);
  await fs.copyFile(iconSource,iconTarget);
  const plist=[
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0"><dict>',
    '<key>CFBundleIdentifier</key><string>com.personalcommands.launcher</string>',
    '<key>CFBundleName</key><string>Personal Commands</string>',
    '<key>CFBundleDisplayName</key><string>Personal Commands</string>',
    '<key>CFBundleExecutable</key><string>PersonalCommandsLauncher</string>',
    '<key>CFBundleIconFile</key><string>AppIcon.icns</string>',
    '<key>CFBundlePackageType</key><string>APPL</string>',
    '<key>CFBundleVersion</key><string>1</string>',
    '<key>CFBundleShortVersionString</key><string>1.0</string>',
    '<key>NSHighResolutionCapable</key><true/>',
    '<key>NSPrincipalClass</key><string>NSApplication</string>',
    '</dict></plist>'
  ].join('\n')+'\n';
  await fs.writeFile(info,plist);
  execFileSync('/usr/bin/codesign',['--force','--sign','-',bundle],{stdio:'inherit',timeout:15000});
  execFileSync('/usr/bin/codesign',['--verify','--deep','--strict',bundle],{stdio:'inherit',timeout:15000});
  const entries=[source,executable,info,iconTarget];
  const hashes=await Promise.all(entries.map(async file=>sha(await fs.readFile(file))));
  await fs.writeFile(path.join(root,'bin/launcher-build.json'),JSON.stringify({
    version:1,sourceSha256:hashes[0],binarySha256:hashes[1],
    plistSha256:hashes[2],appIconSha256:hashes[3]
  })+'\n',{mode:0o600});
  console.log('Built stable Personal Commands Dock launcher; no owner mode changed.');
}finally{await fs.rm(tmp,{force:true}).catch(()=>{});}
