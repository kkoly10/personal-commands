import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
if(process.platform!=='darwin'){console.log('Owner trust helper requires macOS.');process.exit(0);}
const source=path.join(root,'native/OwnerTrust.swift'),guiSource=path.join(root,'native/OwnerControl.swift'),publicSource=path.join(root,'native/OwnerPublicVerifier.swift');
const output=path.join(root,'bin/komlan-owner-trust'),tmp=output+'.build-'+process.pid;
const bundle=path.join(root,'bin/Personal Commands Owner.app');
const gui=path.join(bundle,'Contents/MacOS/PersonalCommandsOwner');
const sha=async p=>crypto.createHash('sha256').update(await fs.readFile(p)).digest('hex');
await fs.mkdir(path.dirname(output),{recursive:true});
await fs.mkdir(path.join(bundle,'Contents/MacOS'),{recursive:true});
await fs.mkdir(path.join(bundle,'Contents/Resources'),{recursive:true});
try {
  execFileSync('/usr/bin/xcrun',['swiftc','-parse-as-library','-O',source,publicSource,'-o',tmp],{stdio:'inherit',timeout:120000});
  execFileSync('/usr/bin/codesign',['--force','--sign','-',tmp],{stdio:'inherit',timeout:15000});
  await fs.rename(tmp,output);
  execFileSync('/usr/bin/xcrun',['swiftc','-parse-as-library','-D','OWNER_CONTROL_GUI','-O',source,publicSource,guiSource,'-o',gui],{stdio:'inherit',timeout:120000});
  await fs.writeFile(path.join(bundle,'Contents/Resources/runtime.json'),JSON.stringify({nodePath:process.execPath}),{mode:0o600});
  await fs.writeFile(path.join(bundle,'Contents/Info.plist'),`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>com.personalcommands.owner-controls</string>
<key>CFBundleName</key><string>Personal Commands Owner</string>
<key>CFBundleDisplayName</key><string>Personal Commands Owner</string>
<key>CFBundleExecutable</key><string>PersonalCommandsOwner</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>2</string>
<key>CFBundleShortVersionString</key><string>0.2.0</string>
<key>NSHighResolutionCapable</key><true/>
<key>NSPrincipalClass</key><string>NSApplication</string>
</dict></plist>\n`);
  execFileSync('/usr/bin/codesign',['--force','--sign','-',bundle],{stdio:'inherit',timeout:15000});
  const manifest={version:1,sourceSha256:await sha(source),publicSourceSha256:await sha(publicSource),binarySha256:await sha(output),
    guiSourceSha256:await sha(guiSource),guiBinarySha256:await sha(gui),
    guiInfoSha256:await sha(path.join(bundle,'Contents/Info.plist')),
    guiOptionsSha256:await sha(path.join(bundle,'Contents/Resources/runtime.json'))};
  await fs.writeFile(path.join(root,'bin/owner-trust-build.json'),JSON.stringify(manifest),{mode:0o600});
  console.log('Built native owner controls and silent status probe. No owner trust or installed service was changed.');
} finally {await fs.rm(tmp,{force:true}).catch(()=>{});}
