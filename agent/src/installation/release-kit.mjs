import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';

export const sha256 = data => createHash('sha256').update(data).digest('hex');
const hex = /^[a-f0-9]{64}$/;
const relative = p => typeof p==='string' && p!=='' && !path.isAbsolute(p) && !p.split(/[\\/]/).includes('..');
const contained = (p,root) => {const r=path.relative(root,p);return r==='' || r!=='..'&&!r.startsWith('..'+path.sep)&&!path.isAbsolute(r);};
export function fail(code) {const error=new Error(code);error.code=code;throw error;}

export async function atomicPrivateWrite(file,data) {
  const tmp=file+'.tmp-'+randomUUID();
  await fs.mkdir(path.dirname(file),{recursive:true,mode:0o700});
  const h=await fs.open(tmp,'wx',0o600);
  try {await h.writeFile(data);await h.sync();} finally {await h.close();}
  try {
    // Windows security scanners can briefly retain a handle after the synced
    // temporary file closes. Retry only that platform's sharing failures; the
    // final operation remains an atomic rename, never a delete/copy fallback.
    const delays=process.platform==='win32'?[20,40,80,160,320,640]:[];
    for(let attempt=0;;attempt++){
      try{await fs.rename(tmp,file);break;}
      catch(error){
        if(attempt>=delays.length||!['EPERM','EACCES','EBUSY'].includes(error?.code))throw error;
        await new Promise(resolve=>setTimeout(resolve,delays[attempt]));
      }
    }
  } finally {await fs.rm(tmp,{force:true}).catch(()=>{});}
}

// Deployment metadata checks consistency, not independent publisher identity.
// Never record .env contents, authentication material, or native signatures here.
export async function inventory(root) {
  const real=await fs.realpath(root),rows=[];
  async function walk(dir) {
    for(const entry of (await fs.readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))) {
      if(entry.name==='.DS_Store')continue;
      const file=path.join(dir,entry.name),name=path.relative(real,file).split(path.sep).join('/');
      if(['.env','RELEASE.json'].includes(name))continue;
      const st=await fs.lstat(file);
      if(st.isDirectory())await walk(file);
      else if(st.isSymbolicLink()) {
        const target=await fs.readlink(file);
        if(!contained(await fs.realpath(file),real))fail('RELEASE_LINK_ESCAPE');
        rows.push({path:name,kind:'link',target});
      } else if(st.isFile()) rows.push({path:name,kind:'file',sha256:sha256(await fs.readFile(file)),size:st.size});
      else fail('RELEASE_UNSUPPORTED_FILE');
    }
  }
  await walk(real);return rows;
}

export async function verifyRelease(root) {
  const stat=await fs.lstat(root);if(!stat.isDirectory()||stat.isSymbolicLink())fail('RELEASE_ROOT_INVALID');
  const text=await fs.readFile(path.join(root,'RELEASE.json'),'utf8');
  if(text.length>5*1024*1024)fail('RELEASE_MANIFEST_INVALID');
  let m;try{m=JSON.parse(text);}catch{fail('RELEASE_MANIFEST_INVALID');}
  if(m.schemaVersion!==1||!/^[a-f0-9]{40}$/.test(m.sourceCommit)||!hex.test(m.treeDigest)||!Array.isArray(m.files)||m.files.length>20000)fail('RELEASE_MANIFEST_INVALID');
  const seen=new Set();
  for(const f of m.files){
    if(!relative(f.path)||seen.has(f.path)||['.env','RELEASE.json'].includes(f.path))fail('RELEASE_MANIFEST_INVALID');
    seen.add(f.path);
    if(!['file','link'].includes(f.kind)||f.kind==='file'&&!hex.test(f.sha256))fail('RELEASE_MANIFEST_INVALID');
  }
  if(sha256(JSON.stringify(m.files))!==m.treeDigest)fail('RELEASE_MANIFEST_INVALID');
  const actual=await inventory(root);
  if(JSON.stringify(actual)!==JSON.stringify(m.files))fail('RELEASE_CONTENT_DRIFT');
  return {sourceCommit:m.sourceCommit,treeDigest:m.treeDigest,createdAt:m.createdAt,fileCount:m.files.length};
}

export function currentManagedInstallRoot(plist,releaseBase,legacyRoot) {
  if(typeof plist!=='string'||typeof releaseBase!=='string'||typeof legacyRoot!=='string')
    fail('INSTALLED_SERVICE_INVALID');
  const candidates=[...plist.matchAll(/PersonalCommandsReleases\/releases\/([a-f0-9]{40})\/apps\/mcp-http\/src\/index\.mjs/g)];
  if(candidates.length>1)fail('INSTALLED_SERVICE_AMBIGUOUS');
  return candidates.length===1
    ? path.join(releaseBase,'releases',candidates[0][1]) : legacyRoot;
}

export function ownerProfileEnvironment(original,enabled) {
  if(typeof original!=='string'||original.length>1024*1024)fail('INSTALLED_CONFIG_INVALID');
  const names=['AGENT_MODE','POLICY_PROFILE','ENFORCE_AUTHORIZATION_PROFILE'];
  const output=original.split(/\r?\n/).filter(line=>!names.some(key=>new RegExp('^\\s*(?:export\\s+)?'+key+'\\s*=').test(line)));
  while(output.at(-1)==='')output.pop();
  output.push('AGENT_MODE=developer','POLICY_PROFILE='+(enabled?'personal_trusted_owner':'developer'),'ENFORCE_AUTHORIZATION_PROFILE='+(enabled?'true':'false'));
  return output.join('\n')+'\n';
}

export function launchAgentPlist({node,releaseRoot,home,label='com.komlan.computer-agent'}) {
  for(const value of [node,releaseRoot,home])if(!path.isAbsolute(value)||/[\x00-\x1f]/.test(value))fail('INSTALL_PATH_INVALID');
  if(label!=='com.komlan.computer-agent')fail('INSTALL_LABEL_INVALID');
  const xml=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array><string>${xml(node)}</string><string>${xml(path.join(releaseRoot,'apps/mcp-http/src/index.mjs'))}</string></array>
<key>WorkingDirectory</key><string>${xml(releaseRoot)}</string>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>10</integer>
<key>ProcessType</key><string>Interactive</string>
<key>StandardOutPath</key><string>${xml(path.join(home,'.komlan-agent/mcp.stdout.log'))}</string>
<key>StandardErrorPath</key><string>${xml(path.join(home,'.komlan-agent/mcp.stderr.log'))}</string>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
</dict></plist>\n`;
}

export function expectedModeAcrossUpdate(current, candidate) {
  // A branded UI update must not silently disable or elevate an already
  // owner-selected Full profile. The same local consent record is reused.
  if(!current || current.ok!==true || !['developer','full'].includes(current.mode))
    fail('CURRENT_AGENT_UNVERIFIED');
  if(!candidate || candidate.mode!=='developer')
    fail('CANDIDATE_BASE_MODE_INVALID');
  if(current.mode==='full') {
    if(current.ownerTrustActive!==true ||
       current.authorizationBasis!=='local_user_consent' ||
       candidate.policyProfile!=='personal_trusted_owner' ||
       candidate.authorizationPolicyEnforced!==true)
      fail('FULL_CONTROL_PERSISTENCE_MISMATCH');
    return 'full';
  }
  if(candidate.policyProfile==='personal_trusted_owner' ||
     candidate.authorizationPolicyEnforced===true)
    fail('UPDATE_WOULD_ENABLE_FULL_UNEXPECTEDLY');
  return 'developer';
}

export async function healthMatches({url,token,sourceCommit,mode,fetchImpl=fetch,attempts=30,delayMs=400}) {
  let consecutive=0,last=null;
  for(let i=0;i<attempts;i++) {
    try {
      const r=await fetchImpl(url,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(1500)});
      const data=await r.json();
      if(r.ok&&data.ok===true&&data.release?.sourceCommit===sourceCommit&&(!mode||data.mode===mode)){
        last={ok:true,mode:data.mode,sourceCommit:data.release.sourceCommit,ownerTrustActive:data.ownerTrustActive===true};
        if(++consecutive>=3)return last;
      }else consecutive=0;
    }catch {consecutive=0;}
    if(delayMs)await new Promise(resolve=>setTimeout(resolve,delayMs));
  }
  fail('RELEASE_READINESS_FAILED');
}

// Dependency-injected transaction used by real rollout and destructive-free tests.
// Shared execution/privacy state is NEVER restored from a stale backup.
export async function switchWithRollback({apply,verify,rollback,verifyRollback,record}) {
  await record({phase:'applying'});
  try {
    await apply();const result=await verify();
    await record({phase:'verified',result});return {ok:true,result};
  }catch(error){
    await record({phase:'rolling_back',reasonCode:error.code??'ROLLOUT_FAILED'});
    try{await rollback();await verifyRollback();await record({phase:'rolled_back'});}
    catch(rollbackError){await record({phase:'recovery_required',reasonCode:rollbackError.code??'ROLLBACK_FAILED'});fail('ROLLOUT_RECOVERY_REQUIRED');}
    fail('ROLLOUT_ROLLED_BACK');
  }
}
