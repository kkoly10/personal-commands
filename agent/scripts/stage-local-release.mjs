import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {inventory,sha256,atomicPrivateWrite,verifyRelease,fail,ownerProfileEnvironment} from '../src/installation/release-kit.mjs';
import {NativeOwnerTrustAuthority} from '../src/authorization/native-owner-authority.mjs';
import {assertNativeBuild} from '../src/native-build-state.mjs';

// Stage only. This command never stops the installed service or enables Full.
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const repo=path.dirname(root),home=os.homedir();
const base=path.join(home,'Library/Application Support/PersonalCommandsReleases');
const prior=path.join(home,'Library/Application Support/KomlanComputerAgent');
const plist=path.join(home,'Library/LaunchAgents/com.komlan.computer-agent.plist');
try {
  if(process.platform!=='darwin')fail('MACOS_REQUIRED');
  const git=args=>execFileSync('git',args,{cwd:repo,encoding:'utf8',timeout:15000}).trim();
  if(git(['status','--porcelain']))fail('SOURCE_CHECKPOINT_REQUIRED');
  const sourceCommit=git(['rev-parse','HEAD']);
  await assertNativeBuild(root);
  if(!await new NativeOwnerTrustAuthority({rootDir:root}).helperBuildVerified())fail('OWNER_HELPER_UNVERIFIED');
  const releaseRoot=path.join(base,'releases',sourceCommit);
  await fs.mkdir(path.dirname(releaseRoot),{recursive:true,mode:0o700});
  const candidateRoot=releaseRoot+'.staging-'+process.pid;
  if(await fs.stat(releaseRoot).catch(()=>null))fail('RELEASE_ALREADY_STAGED');
  await fs.mkdir(candidateRoot,{recursive:false,mode:0o700});
  for(const name of ['apps','src','scripts','native','bin','protocol','node_modules','package.json','package-lock.json']) {
    await fs.cp(path.join(root,name),path.join(candidateRoot,name),{recursive:true,force:false,errorOnExist:true,verbatimSymlinks:true});
  }
  const rows=await inventory(candidateRoot);
  const metadata={schemaVersion:1,sourceCommit,createdAt:new Date().toISOString(),treeDigest:sha256(JSON.stringify(rows)),files:rows};
  await atomicPrivateWrite(path.join(candidateRoot,'RELEASE.json'),JSON.stringify(metadata,null,2)+'\n');
  const currentEnv=await fs.readFile(path.join(prior,'.env'),'utf8');
  // First rollout stays in Developer mode until an actual local owner enrolls.
  await atomicPrivateWrite(path.join(candidateRoot,'.env'),ownerProfileEnvironment(currentEnv,false));
  await verifyRelease(candidateRoot);
  await fs.rename(candidateRoot,releaseRoot);
  const originalPlist=await fs.readFile(plist);
  await fs.mkdir(path.join(base,'rollouts'),{recursive:true,mode:0o700});
  const plan={schemaVersion:1,sourceCommit,releaseRoot,originalInstallRoot:prior,
    originalPlistSha256:sha256(originalPlist),originalConfigSha256:sha256(currentEnv),
    preparedAt:new Date().toISOString(),phase:'staged',nativeOwnerRequired:true};
  await atomicPrivateWrite(path.join(base,'rollouts',sourceCommit+'.plan.json'),JSON.stringify(plan,null,2)+'\n');
  const verified=await verifyRelease(releaseRoot);
  console.log(JSON.stringify({ok:true,phase:'staged',releaseRoot,...verified,serviceChanged:false,ownerEnabled:false}));
}catch(e){console.log(JSON.stringify({ok:false,code:e.code??'RELEASE_STAGE_FAILED'}));process.exitCode=1;}
