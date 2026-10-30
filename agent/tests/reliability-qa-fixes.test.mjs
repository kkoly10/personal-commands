import test from 'node:test';
import assert from 'node:assert/strict';
import {resultContent} from '../src/mcp-server.mjs';
import {parseDfStorage} from '../src/tools/system-extended.mjs';
import {effectiveAuthorizationConfig} from '../src/authorization/effective-config.mjs';
import {createActionManifest} from '../src/authorization/action-manifest.mjs';
import {evaluateAction} from '../src/authorization/decision-engine.mjs';
import {tempConfig} from './helpers.mjs';

test('MCP single UTF-8 file read preserves the established text presentation', () => {
  const result=resultContent('filesystem.read',{path:'/tmp/fixture',encoding:'utf8',content:'hello from Mac',lineCount:1,truncated:false});
  assert.equal(result.length,1);
  assert.equal(result[0].type,'text');
  const parsed=JSON.parse(result[0].text);
  assert.equal(parsed.text,'hello from Mac');
  assert.equal('content' in parsed,false);
  assert.equal(parsed.path,'/tmp/fixture');
  assert.equal(parsed.truncated,false);
});

test('read multiple keeps its current files array and encoded reads keep data', () => {
  const multi=JSON.parse(resultContent('filesystem.read_multiple',{count:1,files:[{path:'a',content:'value'}]})[0].text);
  assert.equal(multi.files[0].content,'value');
  const binary=JSON.parse(resultContent('filesystem.read',{encoding:'base64',data:'aGVsbG8=',size:5})[0].text);
  assert.equal(binary.data,'aGVsbG8=');
});

test('disk accounting uses exact Data volume and refuses misleading mount', () => {
  const header='Filesystem 1024-blocks Used Available Capacity iused ifree %iused Mounted on';
  const data='/dev/disk3s5 239105000 178000000 31000000 86% 2600000 306000000 1% /System/Volumes/Data';
  const root='/dev/disk3s1s1 239105000 12459200 31000000 29% 450000 306000000 0% /';
  const result=parseDfStorage([header,root,data].join('\n'),'/System/Volumes/Data');
  assert.equal(result.capacity,'86%');
  assert.equal(result.accounting,'user_data_volume');
  assert.equal(result.mount,'/System/Volumes/Data');
  assert.equal(result.availableBytes,31000000*1024);
  assert.throws(()=>parseDfStorage([header,root].join('\n'),'/System/Volumes/Data'), e=>e.code==='STORAGE_PARSE_FAILED');
  assert.equal(parseDfStorage([header,root].join('\n'),'/').accounting,'root_volume_fallback');
});

test('Stripe version is owner-allowed but provider writes cannot inherit approval', async () => {
  const config=await tempConfig({mode:'developer',policyProfile:'personal_trusted_owner',authorizationPolicyEnforced:true});
  const owner=await effectiveAuthorizationConfig(config,{verifiedOwnerTrust:async()=>true});
  assert.equal(owner.allowedExecutables.has('stripe'),true);
  const unverified=await effectiveAuthorizationConfig(config,{verifiedOwnerTrust:async()=>false});
  assert.equal(unverified.allowedExecutables.has('stripe'),false);
  const meta={sideEffect:true,capability:'process',rawProcess:true};
  const version=createActionManifest({tool:'process.exec',meta,args:{executable:'stripe',args:['--version'],cwd:'/tmp'}});
  assert.equal(version.resource.kind,'cloud_resource');
  assert.equal(version.impact,'read');
  const mutating=createActionManifest({tool:'process.exec',meta,args:{executable:'stripe',args:['customers','create'],cwd:'/tmp'}});
  assert.equal(mutating.impact,'external_write');
  const decision=evaluateAction(mutating,{profile:'personal_trusted_owner',ownerAuthenticated:true});
  assert.equal(decision.reasonCode,'CLOUD_TARGET_UNVERIFIED');
  assert.equal(decision.decision,'ASK');
  const suspicious=createActionManifest({tool:'process.exec',meta,args:{executable:'stripe',args:['--version','--live'],cwd:'/tmp'}});
  assert.equal(suspicious.impact,'external_write');
});

import {diagnoseApplication,assertRecoverableApplication,parseMacProcessTable} from '../src/app-process-diagnostics.mjs';
import {recommendedNodeHeapLimitMb,prepareManagedProcessEnvironment} from '../src/process-resource-policy.mjs';
import {ProcessManager} from '../src/process-manager.mjs';
import {AgentRuntime} from '../src/runtime.mjs';
import {targetedMenuScript} from '../src/tools/mac.mjs';

test('menu actions bind the verified front PID and recheck focus instead of selecting another same-name app',()=>{
 const script=targetedMenuScript({expectedApp:'Google Chrome',expectedWindow:'QA "window"',menu:'View',item:'Reload This Page'},{pid:73686});
 assert.match(script,/first application process whose unix id is 73686/);
 assert.match(script,/set chosen to a reference to \(first application process/);
 assert.match(script,/if \(unix id of chosen\) is not 73686 then error/);
 assert.match(script,/if not frontmost of chosen then error/);
 assert.match(script,/name of front window contains "QA \\"window\\""/);
 assert.doesNotMatch(script,/application process "Google Chrome"/);
 assert.match(targetedMenuScript({menu:'History',item:'Recent',subitem:'QA'},{pid:73686}),/tell menu item "Recent"\ntell menu 1\nclick menu item "QA"/);
 assert.throws(()=>targetedMenuScript({menu:'View',item:'Reload'},{pid:1}),e=>e.code==='APP_PID_REQUIRED');
});

test('app diagnostic targets only the exact main app and detects SIGSTOP/T', () => {
  const ps=[
    '73678 1 T /Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '22201 73678 S /Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Helper.app/Contents/MacOS/Google Chrome Helper',
    '2567 1 S /Users/test/Library/Application Support/PersonalCommandsReleases/releases/abc/bin/Personal Commands Control.app/Contents/MacOS/PersonalCommandsControl'
  ].join('\n');
  const diag=diagnoseApplication(ps,'Google Chrome');
  assert.equal(diag.count,1);
  assert.equal(diag.processes[0].pid,73678);
  assert.equal(diag.processes[0].suspended,true);
  assert.equal(diag.responsiveness,'NOT_PROBED');
  assert.equal(assertRecoverableApplication(diag,73678).pid,73678);
  assert.throws(()=>assertRecoverableApplication(diag,22201),e=>e.code==='APP_TARGET_MISMATCH');
  assert.throws(()=>assertRecoverableApplication(diagnoseApplication(ps,'Personal Commands Control'),2567),e=>e.code==='PROTECTED_APP_TARGET');
  assert.equal(parseMacProcessTable(ps).length,3);
  const duplicates=diagnoseApplication(ps+'\n73679 1 S /Applications/Google Chrome.app/Contents/MacOS/Google Chrome','Google Chrome');
  assert.equal(duplicates.ambiguous,true);
  assert.throws(()=>assertRecoverableApplication(duplicates,73678),e=>e.code==='APP_TARGET_AMBIGUOUS');
});

test('explicit force quit is a protected destructive action before any PID signal', () => {
  const meta={sideEffect:true,capability:'ui',risk:'full'};
  const args={app:'Xcode',expectedPid:74076,action:'force_quit',force:true};
  const manifest=createActionManifest({tool:'app.recover',meta,args});
  assert.equal(manifest.impact,'destructive');
  const result=evaluateAction(manifest,{profile:'personal_trusted_owner',ownerAuthenticated:true});
  assert.equal(result.decision,'ASK');
  assert.equal(result.reasonCode,'DESTRUCTIVE_ENVIRONMENT_UNVERIFIED');
});

test('explicit PID signal recovery can identify one Chrome profile without authorizing a name-based quit',()=>{
 const ps='73678 1 T /Applications/Google Chrome.app/Contents/MacOS/Google Chrome\n73679 1 S /Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
 const diag=diagnoseApplication(ps,'Google Chrome');
 assert.equal(assertRecoverableApplication(diag,73678,{allowExactPidAmongMultiple:true}).pid,73678);
 assert.equal(assertRecoverableApplication(diag,73679,{allowExactPidAmongMultiple:true}).pid,73679);
 assert.throws(()=>assertRecoverableApplication(diag,73678),e=>e.code==='APP_TARGET_AMBIGUOUS');
 assert.throws(()=>assertRecoverableApplication(diag,999,{allowExactPidAmongMultiple:true}),e=>e.code==='APP_TARGET_MISMATCH');
 assert.throws(()=>assertRecoverableApplication(diag,1,{allowExactPidAmongMultiple:true}),e=>e.code==='APP_PID_REQUIRED');
 const protectedDiag=diagnoseApplication('2567 1 S /tmp/Personal Commands Control.app/Contents/MacOS/PersonalCommandsControl','Personal Commands Control');
 assert.throws(()=>assertRecoverableApplication(protectedDiag,2567,{allowExactPidAmongMultiple:true}),e=>e.code==='PROTECTED_APP_TARGET');
});

test('node heap cap applies to managed sessions and rejects larger direct overrides', () => {
  assert.equal(recommendedNodeHeapLimitMb(8*1024**3),1024);
  assert.equal(recommendedNodeHeapLimitMb(16*1024**3),2048);
  const bounded=prepareManagedProcessEnvironment('node',['-e','console.log(1)'],
    {NODE_OPTIONS:'--trace-warnings --max-old-space-size=24000'},{PATH:'/usr/bin'},1024);
  assert.equal(bounded.env.NODE_OPTIONS,'--trace-warnings --max-old-space-size=1024');
  assert.equal(bounded.heapLimited,true);
  assert.throws(()=>prepareManagedProcessEnvironment('node',['--max-old-space-size=3000'],{},{},1024),e=>e.code==='PROCESS_RESOURCE_LIMIT');
  assert.equal(prepareManagedProcessEnvironment('git',['status'],{},{},1024).heapLimited,false);
});

test('process concurrency limit and managed heap are enforced before spawning additional work', async () => {
  const c=await tempConfig({processMaxConcurrent:1,processNodeHeapLimitMb:512});
  const manager=new ProcessManager(c);
  const first=manager.start({executable:process.execPath,args:['-e','setInterval(()=>{},1000)'],cwd:c.__root});
  try {
    assert.equal(first.resourcePolicy.nodeHeapLimitMb,512);
    assert.throws(()=>manager.start({executable:process.execPath,args:['--version'],cwd:c.__root}),e=>e.code==='PROCESS_CONCURRENCY_LIMIT');
  } finally {
    manager.terminate(first.sessionId,'SIGTERM');
    await manager.waitForExit(first.sessionId);
  }
  assert.equal(manager.read(first.sessionId).status,'exited');
});

test('new diagnostics and recovery tools are registered without owner setting mutation', async () => {
  const c=await tempConfig();
  const runtime=await new AgentRuntime(c).init();
  try{
    const names=new Set(runtime.listTools().map(x=>x.name));
    assert.equal(names.has('app.diagnose'),true);
    assert.equal(names.has('app.recover'),true);
  }finally{await runtime.close();}
});

import {managedProcessTreeUsage} from '../src/process-resource-policy.mjs';

test('RSS watcher considers only agent-owned child tree, never an unrelated heavy process', () => {
  const sample=[
    '901 1 1024',
    '902 901 1100000',
    '903 902 320000',
    '999 1 29000000'
  ].join('\n');
  const usage=managedProcessTreeUsage(sample,901);
  assert.equal(usage.processCount,3);
  assert.equal(usage.rootPresent,true);
  assert.ok(usage.rssMiB>1000);
  assert.ok(usage.rssMiB<2000); // external 29GB process must not be counted
  const c={processMemoryLimitMb:1000,processSessionMaxLines:100,maxToolOutputBytes:65536};
  const manager=new ProcessManager(c);
  const managed={sessionId:'owned',pid:901,status:'running'};
  manager.sessions.set('owned',managed);
  let terminated=0;
  manager.terminate=(id,signal)=>{terminated++;assert.equal(id,'owned');assert.equal(signal,'SIGTERM');managed.status='exited';return {accepted:true};};
  manager._enforceMemorySnapshot(sample);
  assert.equal(terminated,1);
  assert.equal(managed.resourceLimitExceeded.type,'MANAGED_PROCESS_RSS');
  manager._enforceMemorySnapshot(sample);
  assert.equal(terminated,1);
  const unrelated=new ProcessManager(c);
  unrelated._enforceMemorySnapshot(sample);
  assert.equal(unrelated.sessions.size,0);
});

import {parseSwapUsage,parseTopMemoryProcesses,resourceWarnings} from '../src/resource-diagnostics.mjs';
import {createExtendedSystemTools} from '../src/tools/system-extended.mjs';

test('resource snapshot parsers distinguish swap from top reported memory', () => {
  const swap=parseSwapUsage('vm.swapusage: total = 24576.00M  used = 23619.94M  free = 956.06M (encrypted)');
  assert.equal(swap.usedMiB,23619.94);
  const top=parseTopMemoryProcesses('PID COMMAND MEM %CPU\n35086 node 23G 0.0\n660 WindowServer 2399M 0.0\n31459 Codex (Renderer) 482M 0.1');
  assert.equal(top.length,3);
  assert.equal(top[0].pid,35086);
  assert.equal(top[2].name,'Codex (Renderer)');
  assert.deepEqual(resourceWarnings({ramTotalMiB:8192,swapUsedMiB:swap.usedMiB,
    availableDiskBytes:2*1024**3,topProcesses:top}),
    ['HEAVY_SWAP','LOW_DATA_VOLUME_SPACE','HIGH_PROCESS_MEMORY_ACCOUNTING']);
});

test('macOS storage and resource snapshots use the user Data mount on an actual Mac', async () => {
  if(process.platform!=='darwin')return;
  const storage=await createExtendedSystemTools({}).storage();
  assert.equal(storage.mount,'/System/Volumes/Data');
  assert.equal(storage.accounting,'user_data_volume');
  const health=await createExtendedSystemTools({}).resourceHealth();
  assert.equal(health.dataVolume.mount,'/System/Volumes/Data');
  assert.ok(health.ramTotalMiB>0);
  assert.ok(health.swap.totalMiB>=health.swap.usedMiB);
});

import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {VerifiedTargetRegistry} from '../src/authorization/target-registry.mjs';
import {loadOwnerSettings} from '../src/authorization/owner-settings.mjs';

test('owner-approved Git target is exact to workspace, push URL and branch', async () => {
  const c=await tempConfig();
  try {
    const git=args=>execFileSync('git',args,{cwd:c.__root,stdio:'pipe'});
    git(['init','-b','feature/approved']);
    git(['remote','add','origin','https://github.com/example/approved.git']);
    const grant={provider:'git',id:'https://github.com/example/approved.git',
      workspaceRoot:c.__root,environment:'development',remoteName:'origin',
      protectedBranches:['main','master'],allowedBranches:['feature/approved']};
    const ownerRecord={version:1,trustedTargets:[grant],standingPermissions:{}};
    await fs.writeFile(path.join(c.stateDir,'owner-settings.json'),JSON.stringify(ownerRecord));
    assert.deepEqual((await loadOwnerSettings(c.stateDir)).trustedTargets[0].allowedBranches,['feature/approved']);
    const registry=new VerifiedTargetRegistry([grant]);
    const call=branch=>registry.resolve({tool:'git.push',meta:{sideEffect:true},
      args:{cwd:c.__root,remote:'origin',branch}});
    assert.equal((await call('feature/approved')).verifiedExternalTarget,true);
    assert.deepEqual(await call('feature/unapproved'),{ownerScopeRestricted:true});
    assert.deepEqual(await call('main'),{ownerScopeRestricted:true});
    git(['remote','set-url','origin','https://github.com/example/lookalike.git']);
    assert.deepEqual(await call('feature/approved'),{ownerScopeRestricted:true});
  } finally {
    await fs.rm(c.__root,{recursive:true,force:true});
  }
});

test('authorized UI provider receives the owner-requested Control action without a second approval',{skip:process.platform!=='darwin'}, async () => {
  const c=await tempConfig({mode:'full',enableUiAutomation:true,policyProfile:'personal_trusted_owner',authorizationPolicyEnforced:true});
  const r=await new AgentRuntime(c,{ownerAuthority:{verifiedOwnerTrust:async()=>true}}).init();
  try {
    let calls=0;r.registry.get('ui.click_element').handler=async()=>({invoked:true,calls:++calls});
    const result=await r.call('ui.click_element',{
      expectedApp:'Personal Commands Control',
      name:'Optional: approve external Git branch…',
      operationId:'owner-authorized-control-action-001'
    });assert.equal(result.invoked,true);assert.equal(calls,1);
  } finally {await r.close();}
});
