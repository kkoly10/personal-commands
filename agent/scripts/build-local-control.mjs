import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const sha=x=>createHash('sha256').update(x).digest('hex');
const brand=path.resolve(root,'../brand/assets');
if(process.platform!=='darwin') {
  console.log('Mac control panel is optional on this platform.');
  process.exit(0);
}
const source=path.join(root,'native/PersonalControlPanel.swift');
const bundle=path.join(root,'bin/Personal Commands Control.app');
const macos=path.join(bundle,'Contents/MacOS');
const resources=path.join(bundle,'Contents/Resources');
await fs.mkdir(macos,{recursive:true});
await fs.mkdir(resources,{recursive:true});
const output=path.join(macos,'PersonalCommandsControl');
const temp=output+'.build-'+process.pid;
const iconSource=path.join(brand,'mac/PersonalCommands.icns');
const markSource=path.join(brand,'png/pc-icon-light-128.png');
try {
  execFileSync('/usr/bin/xcrun',['swiftc','-parse-as-library','-O',source,'-o',temp],{
    stdio:'inherit',timeout:120000
  });
  await fs.rename(temp,output);
  // Canonical brand assets are bundled inside the signed Mac .app.
  // Do not load the icon from a moving repository or external URL.
  await fs.copyFile(iconSource,path.join(resources,'AppIcon.icns'));
  await fs.copyFile(markSource,path.join(resources,'BrandMark.png'));
  const plist=[
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0"><dict>',
    '<key>CFBundleIdentifier</key><string>com.personalcommands.control</string>',
    '<key>CFBundleName</key><string>Personal Commands Control</string>',
    '<key>CFBundleDisplayName</key><string>Personal Commands Control</string>',
    '<key>CFBundleIconFile</key><string>AppIcon.icns</string>',
    '<key>CFBundleExecutable</key><string>PersonalCommandsControl</string>',
    '<key>CFBundlePackageType</key><string>APPL</string>',
    '<key>CFBundleVersion</key><string>1</string>',
    '<key>CFBundleShortVersionString</key><string>1.0</string>',
    '<key>NSHighResolutionCapable</key><true/>',
    '<key>NSPrincipalClass</key><string>NSApplication</string>',
    '</dict></plist>'
  ].join('\n')+'\n';
  await fs.writeFile(path.join(bundle,'Contents/Info.plist'),plist);
  const runtime=JSON.stringify({nodePath:process.execPath})+'\n';
  await fs.writeFile(path.join(resources,'runtime.json'),runtime,{mode:0o600});
  // Standard ad-hoc Mac signing for a user-run local development utility.
  // No special entitlements, Secure Enclave or provisioning profile.
  execFileSync('/usr/bin/codesign',['--force','--sign','-',bundle],{
    stdio:'inherit',timeout:15000
  });
  execFileSync('/usr/bin/codesign',['--verify','--deep','--strict',bundle],{
    stdio:'inherit',timeout:15000
  });
  const files=[source,output,path.join(bundle,'Contents/Info.plist'),path.join(resources,'runtime.json'),path.join(resources,'AppIcon.icns'),path.join(resources,'BrandMark.png')];
  const hashes=await Promise.all(files.map(async file=>sha(await fs.readFile(file))));
  await fs.writeFile(path.join(root,'bin/local-control-build.json'),JSON.stringify({
    version:1,sourceSha256:hashes[0],binarySha256:hashes[1],
    plistSha256:hashes[2],runtimeSha256:hashes[3],
    appIconSha256:hashes[4],brandMarkSha256:hashes[5]
  })+'\n',{mode:0o600});
  console.log('Built one-click personal Full Control app; no Apple Team or password required.');
} finally {await fs.rm(temp,{force:true}).catch(()=>{});}
