import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const rootDefault=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const sha=data=>createHash('sha256').update(data).digest('hex');

export async function localControlBuildVerified(root=rootDefault) {
  try {
    if(process.platform!=='darwin')return true;
    const manifest=JSON.parse(await fs.readFile(path.join(root,'bin/local-control-build.json'),'utf8'));
    if(manifest.version!==1)return false;
    const files=[
      ['sourceSha256',path.join(root,'native/PersonalControlPanel.swift')],
      ['binarySha256',path.join(root,'bin/Personal Commands Control.app/Contents/MacOS/PersonalCommandsControl')],
      ['plistSha256',path.join(root,'bin/Personal Commands Control.app/Contents/Info.plist')],
      ['runtimeSha256',path.join(root,'bin/Personal Commands Control.app/Contents/Resources/runtime.json')],
      ['appIconSha256',path.join(root,'bin/Personal Commands Control.app/Contents/Resources/AppIcon.icns')],
      ['brandMarkSha256',path.join(root,'bin/Personal Commands Control.app/Contents/Resources/BrandMark.png')]
    ];
    for(const [key,file] of files){
      const st=await fs.lstat(file);
      if(!st.isFile()||st.isSymbolicLink()||sha(await fs.readFile(file))!==manifest[key])return false;
    }
    return true;
  }catch{return false;}
}
