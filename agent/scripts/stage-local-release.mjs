import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {inventory,sha256,atomicPrivateWrite,verifyRelease,fail,currentManagedInstallRoot} from '../src/installation/release-kit.mjs';
import {localControlBuildVerified} from '../src/authorization/local-control-build.mjs';
import {assertNativeBuild} from '../src/native-build-state.mjs';
import {assertPtyBuild} from '../src/pty-build-state.mjs';
import {verifyOcrBuild} from '../src/documents/ocr-build.mjs';
import {isShippingSource} from '../src/installation/shipping-source.mjs';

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
  await assertPtyBuild(root);
  await verifyOcrBuild(root);
  if(!await localControlBuildVerified(root))fail('LOCAL_CONTROL_BUILD_UNVERIFIED');
  const releaseRoot=path.join(base,'releases',sourceCommit);
  await fs.mkdir(path.dirname(releaseRoot),{recursive:true,mode:0o700});
  const candidateRoot=releaseRoot+'.staging-'+process.pid;
  if(await fs.stat(releaseRoot).catch(()=>null))fail('RELEASE_ALREADY_STAGED');
  await fs.mkdir(candidateRoot,{recursive:false,mode:0o700});
  // Keep obsolete Secure Enclave enrollment source in Git history, but don't
  // ship it or the old Owner app in the normal personal installer.
  const legacy=/^(?:bin\/(?:komlan-owner-trust|owner-trust-build\.json|Personal Commands Owner\.app(?:\/|$))|native\/Owner(?:Trust|Control|PublicVerifier|PublicVerifierFixture|SigningGateFixture)\.swift$|scripts\/(?:owner-control|build-owner-trust)\.mjs$|src\/authorization\/native-owner-authority\.mjs$)/;
  const releaseFilter=source=>isShippingSource(path.relative(root,source))&&!legacy.test(path.relative(root,source).split(path.sep).join('/'));
  for(const name of ['apps','src','scripts','native','bin','protocol','node_modules','package.json','package-lock.json']) {
    await fs.cp(path.join(root,name),path.join(candidateRoot,name),{
      recursive:true,force:false,errorOnExist:true,verbatimSymlinks:true,
      filter:releaseFilter
    });
  }
  const rows=await inventory(candidateRoot);
  const metadata={schemaVersion:1,sourceCommit,createdAt:new Date().toISOString(),treeDigest:sha256(JSON.stringify(rows)),files:rows};
  await atomicPrivateWrite(path.join(candidateRoot,'RELEASE.json'),JSON.stringify(metadata,null,2)+'\n');
  const originalPlist=await fs.readFile(plist);
  const previousRoot=currentManagedInstallRoot(originalPlist.toString('utf8'),base,prior);
  const currentEnv=await fs.readFile(path.join(previousRoot,'.env'),'utf8');
  // Never silently downgrade a previously enrolled personal installation.
  // Full-owner upgrades need explicit owner-proof migration acceptance.
  if(/^\s*(?:export\s+)?ENFORCE_AUTHORIZATION_PROFILE\s*=\s*true\s*$/m.test(currentEnv) &&
     /^\s*(?:export\s+)?POLICY_PROFILE\s*=\s*personal_trusted_owner\s*$/m.test(currentEnv))
    fail('OWNER_ENABLED_UPGRADE_NEEDS_VERIFIED_MIGRATION');
  // Preserve configuration exactly. Effective Full/Restricted remains selected
  // by the existing local owner record, outside this immutable release.
  await atomicPrivateWrite(path.join(candidateRoot,'.env'),currentEnv);
  // Keep the already granted accessibility executable when its source is
  // identical. Rebuilding unchanged Swift creates a different ad-hoc identity.
  const oldAxSource=await fs.readFile(path.join(previousRoot,'native/Accessibility.swift'));
  let accessibilityPreserved=false;
  if(oldAxSource.equals(await fs.readFile(path.join(root,'native/Accessibility.swift')))){
    await assertNativeBuild(previousRoot);
    for(const name of ['komlan-ax','native-build.json'])await fs.copyFile(path.join(previousRoot,'bin',name),path.join(candidateRoot,'bin',name));
    accessibilityPreserved=true;
  }
  // Recompute the manifest after the verified native composition, before
  // publication. This is a private build record, not publisher attestation.
  await atomicPrivateWrite(path.join(candidateRoot,'PRIVATE-COMPOSITION.json'),JSON.stringify({sourceCommit,baseInstalledSource:(await verifyRelease(previousRoot)).sourceCommit,accessibilityPreserved,configurationPreserved:true,permissionsChanged:false})+'\n');
  const finalRows=await inventory(candidateRoot);
  await atomicPrivateWrite(path.join(candidateRoot,'RELEASE.json'),JSON.stringify({...metadata,treeDigest:sha256(JSON.stringify(finalRows)),files:finalRows},null,2)+'\n');
  await verifyRelease(candidateRoot);
  await fs.rename(candidateRoot,releaseRoot);
  await fs.mkdir(path.join(base,'rollouts'),{recursive:true,mode:0o700});
  const plan={schemaVersion:1,sourceCommit,releaseRoot,originalInstallRoot:previousRoot,
    originalPlistSha256:sha256(originalPlist),originalConfigSha256:sha256(currentEnv),
    preparedAt:new Date().toISOString(),phase:'staged',localConsentRequired:true};
  await atomicPrivateWrite(path.join(base,'rollouts',sourceCommit+'.plan.json'),JSON.stringify(plan,null,2)+'\n');
  const verified=await verifyRelease(releaseRoot);
  console.log(JSON.stringify({ok:true,phase:'staged',releaseRoot,...verified,serviceChanged:false,ownerEnabled:false}));
}catch(e){console.log(JSON.stringify({ok:false,code:e.code??'RELEASE_STAGE_FAILED'}));process.exitCode=1;}
