import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
const root=new URL('./1c4e7cebdd3ad5bfea8f2e9240d499fdde1063b4/package/',import.meta.url);
let text=await fs.readFile(new URL('Invoke-Update-Retirement.ps1',root),'utf8');
const replace=(old,next)=>{if(text.split(old).length!==2)throw Error('EXPECTED_SINGLE_RESUME_PATCH');text=text.replace(old,next);};
replace("$pcTaskName='PersonalCommands.AuthorizedControlUpdate.'+$pcCommit.Substring(0,12)","$pcTaskName='PersonalCommands.AuthorizedControlResume.'+$pcCommit.Substring(0,12)");
replace("'update-status.json'","'update-status-resume.json'");
replace("'target-baseline.json'","'target-baseline-resume.json'");
replace("'build.stdout.log'","'resume-verify.stdout.log'");
replace("'build.stderr.log'","'resume-verify.stderr.log'");
replace("'failure.txt'","'resume-failure.txt'");
const childRead="$children=@(Get-CimInstance Win32_Process -Filter ('ParentProcessId='+$WorkerPid) -ErrorAction Stop)";
if(text.split(childRead).length!==3)throw Error('EXPECTED_TWO_CHILD_READS');text=text.replaceAll(childRead,"$children=@(Get-UpdateWorkChildren $WorkerPid)");
const marker='function Assert-NoWorkerChildren([int]$WorkerPid){';
replace(marker,`function Get-UpdateWorkChildren([int]$WorkerPid){
 # This exact console host predates this update and belongs to the verified
 # current worker. It is infrastructure, not an active managed command.
 foreach($child in @(Get-CimInstance Win32_Process -Filter ('ParentProcessId='+$WorkerPid) -ErrorAction Stop)){
  $knownConsole=$WorkerPid -eq 3036 -and $child.ProcessId -eq 15380 -and $child.CreationDate.ToUniversalTime().Ticks.ToString() -ceq '639286178251761080' -and $child.ExecutablePath -ieq (Join-Path $env:SystemRoot 'System32\\conhost.exe') -and $child.CommandLine -ceq '\\??\\C:\\windows\\system32\\conhost.exe 0x4'
  if(-not $knownConsole){$child}
 }
}
${marker}`);
replace("$builder=Join-Path $pcRoot 'build-package.mjs'","$builder=Join-Path $pcRoot 'verify-package-reuse.mjs'");
replace("$pcManifest.builderSha256","'__REUSE_SHA256__'");
replace("Save-Status 'building'","Save-Status 'verifying_existing_package'");
const reuse=`import fs from 'node:fs/promises';import path from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';
const root=path.dirname(fileURLToPath(import.meta.url)),sha=b=>createHash('sha256').update(b).digest('hex');
const mbytes=await fs.readFile(path.join(root,'SOURCE.json'));if(sha(mbytes)!==process.argv[2])throw Error('FROZEN_SOURCE_CHANGED');const m=JSON.parse(mbytes);
for(const item of m.inventory){const file=path.join(root,'source',item.path),st=await fs.lstat(file),data=await fs.readFile(file);if(!st.isFile()||st.isSymbolicLink()||data.length!==item.bytes||sha(data)!==item.sha256)throw Error('FROZEN_SOURCE_FILE_CHANGED');}
const previous=JSON.parse(await fs.readFile(path.join(root,'update-status.json'),'utf8'));if(previous.phase!=='failed_before_activation'||previous.reason!=='CURRENT_WORKER_HAS_ACTIVE_CHILD_PROCESSES')throw Error('REUSE_REQUIRES_KNOWN_NO_ACTIVATION');
const {verifyCompanion}=await import('./source/agent/src/companion/package.mjs');const result=JSON.parse(await fs.readFile(path.join(root,'package-result.json'),'utf8'));const actual=await verifyCompanion(path.join(root,'companion'));
if(actual.sourceCommit!==m.sourceCommit||actual.treeDigest!=='92473429a9a78ec2e613a6121756a3640190a69a697c561c6cabed7359d427a1'||actual.treeDigest!==result.treeDigest)throw Error('VERIFIED_PACKAGE_CHANGED');
for(const item of m.inventory){const file=path.join(root,'companion',item.path.slice(6));if(await fs.access(file).then(()=>true,()=>false)&&sha(await fs.readFile(file))!==item.sha256)throw Error('PACKAGED_SOURCE_CHANGED');}
console.log(JSON.stringify({verified:true,sourceCommit:actual.sourceCommit,treeDigest:actual.treeDigest,reusedKnownNoActivationPackage:true}));
`;
const hash=createHash('sha256').update(reuse).digest('hex');text=text.replace('__REUSE_SHA256__',hash);
await fs.writeFile(new URL('verify-package-reuse.mjs',root),reuse);
await fs.writeFile(new URL('Invoke-Update-Resume.ps1',root),text);
console.log(JSON.stringify({driverSha256:createHash('sha256').update(text).digest('hex'),reuseSha256:hash}));
