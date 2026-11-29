import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFileSync,fork} from 'node:child_process';
import {createHash,generateKeyPairSync,randomUUID} from 'node:crypto';
import https from 'node:https';
import {setTimeout as delay} from 'node:timers/promises';
import {buildCompanion,verifyCompanion,archiveCompanion} from '../src/companion/package.mjs';
import {tempConfig} from './helpers.mjs';
import {installDevelopmentCompanion,developmentInstallationStatus} from '../src/companion/install.mjs';
import {withStdioFixture} from './stdio-client-fixture.mjs';
import {prepareExecutableReleasePackage} from '../src/updates/executable-release.mjs';
import {signReleaseOffer} from '../src/updates/release-offer.mjs';
import {canonical,sha256} from '../src/updates/prototype-manifest.mjs';

test('packaging refuses source-contained output before copying or building',{skip:process.platform!=='darwin'},async t=>{
 const owned=await fs.mkdtemp(path.join(os.tmpdir(),'pc-bundle-path-'));t.after(()=>fs.rm(owned,{recursive:true,force:true}));
 await assert.rejects(buildCompanion({root:owned,output:path.join(owned,'nested-output'),node:process.execPath,nodeLicense:'unused',sourceCommit:'eab0aa307ae568cc4ea0e7014c90ac618a2512b5'}),{code:'COMPANION_OUTPUT_INSIDE_SOURCE'});
 assert.deepEqual(await fs.readdir(owned),[]);
});

test('actual relocatable Mac package needs no recipient Node/npm/Git/Swift and preserves its runtime boundary',{skip:process.platform!=='darwin'||!process.version.startsWith('v24.'),timeout:120000},async t=>{
 const owned=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'pc-companion-package-')));t.after(()=>fs.rm(owned,{recursive:true,force:true}));
 t.diagnostic('Owned package fixture: '+owned);
 const output=path.join(owned,'Original companion'),license=process.env.PC_NODE_TEST_LICENSE??path.join(owned,'synthetic-unit-license.txt');
 // Unit-only synthetic license, removed with this fixture. Retained release
 // evidence separately uses the matching real Node v24 LICENSE.
 if(!process.env.PC_NODE_TEST_LICENSE)await fs.writeFile(license,'Node.js synthetic unit fixture license\n'.repeat(60));
 const built=await buildCompanion({output,node:process.execPath,nodeLicense:license,sourceCommit:'eab0aa307ae568cc4ea0e7014c90ac618a2512b5',sourceDirty:true});
 assert.equal(built.publisherAuthenticated,false);assert.equal(built.sourceDirty,true);
 const root=path.join(owned,'Moved café 🧪 companion');await fs.rename(output,root);
 const launch=path.join(root,'personal-commands'),state=path.join(owned,'separate-state');
 const env={...process.env,PATH:'/usr/bin:/bin',AGENT_STATE_DIR:state};
 await t.test('launcher and doctor work from another directory with only system shell tools',async()=>{
  assert.match(execFileSync(launch,['--help'],{cwd:owned,env,encoding:'utf8'}),/connect <connection.pcdevice>/);
  const client=JSON.parse(execFileSync(launch,['client-config'],{cwd:owned,env,encoding:'utf8'}));assert.equal(client.mcpServers['personal-commands'].command,await fs.realpath(launch));assert.deepEqual(client.mcpServers['personal-commands'].args,['local']);
  const attach=JSON.parse(execFileSync(launch,['attach-config'],{cwd:owned,env,encoding:'utf8'}));assert.equal(attach.mcpServers['personal-commands'].command,await fs.realpath(launch));assert.deepEqual(attach.mcpServers['personal-commands'].args,['attach']);
  const doctor=JSON.parse(execFileSync(launch,['doctor'],{cwd:owned,env,encoding:'utf8'}));assert.equal(doctor.package.treeDigest,built.treeDigest);assert.equal(doctor.runtimeHealth,'not_probed');assert.equal(doctor.packageInstallsBackgroundService,false);assert.equal(doctor.existingBackgroundService,'not_probed');
 });
 await t.test('package omits credentials, QA, source checkout and unnecessary setup scripts',async()=>{
  const inventory=JSON.parse(await fs.readFile(path.join(root,'RELEASE.json'),'utf8'));assert.ok(!inventory.files.some(f=>/(^|\/)__pycache__(\/|$)|\.py[co]$/i.test(f.path)));
  const release=JSON.parse(await fs.readFile(path.join(root,'RELEASE.json'),'utf8'));
  assert(release.files.every(f=>!/(^|\/)(\.env|\.git|tests|validation-artifacts|owner\.json|device\.json|connection\.pcdevice)(\/|$)/.test(f.path)));
  assert.deepEqual(release.files.filter(f=>f.path.startsWith('scripts/')).map(f=>f.path),['scripts/adopt-existing-fleet.mjs','scripts/mac-cold-fleet-adoption.mjs','scripts/mac-repair-offline-fleet.mjs','scripts/mcp-client.mjs','scripts/mcp-loopback-proxy.mjs','scripts/repair-offline-fleet.mjs']);
  assert.deepEqual(await fs.readFile(path.join(root,'scripts/mac-cold-fleet-adoption.mjs')),await fs.readFile(new URL('../scripts/mac-cold-fleet-adoption.mjs',import.meta.url)));
  assert.deepEqual(await fs.readFile(path.join(root,'scripts/mac-repair-offline-fleet.mjs')),await fs.readFile(new URL('../scripts/mac-repair-offline-fleet.mjs',import.meta.url)));
  const repairModule=pathToFileURL(path.join(root,'scripts/mac-repair-offline-fleet.mjs')).href;
  assert.equal(execFileSync(path.join(root,'runtime','node'),['--input-type=module','-e',`import {parseMacRepairArgs} from ${JSON.stringify(repairModule)};console.log(typeof parseMacRepairArgs)`],{cwd:owned,env,encoding:'utf8'}).trim(),'function');
  const source=await fs.readFile(fileURLToPath(new URL('../src/runtime.mjs',import.meta.url)));const copied=await fs.readFile(path.join(root,'src/runtime.mjs'));assert.deepEqual(copied,source);
  // Inspect the package under the fixture's own state. Importing loadConfig in
  // this test process can read the owner's real Full Control selection.
  const configModule=pathToFileURL(path.join(root,'src/config.mjs')).href;
  const configProbe=`import {loadConfig} from ${JSON.stringify(configModule)};const config=await loadConfig();console.log(JSON.stringify({controlBasis:config.controlBasis,protectedRoots:config.protectedRoots}));`;
  const config=JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',configProbe],{cwd:owned,env,encoding:'utf8'}));
  assert.equal(config.controlBasis,'restricted');assert(config.protectedRoots.includes(await fs.realpath(root)));
 });
 await t.test('archive excludes AppleDouble metadata, reopens correctly and preserves output collisions',async()=>{
  execFileSync('/usr/bin/xattr',['-w','com.personalcommands.archive-fixture','owned non-security test metadata',path.join(root,'personal-commands')]);
  const archive=path.join(owned,'deliverable.tar.gz'),result=await archiveCompanion({root,output:archive});
  const names=execFileSync('/usr/bin/tar',['-tzf',archive],{encoding:'utf8'}).split('\n');assert(names.every(name=>!name.split('/').some(part=>part.startsWith('._'))));
  const reopened=path.join(owned,'reopened');await fs.mkdir(reopened);execFileSync('/usr/bin/tar',['-xzf',archive,'-C',reopened]);assert.equal((await verifyCompanion(path.join(reopened,path.basename(root)))).treeDigest,built.treeDigest);
  assert.deepEqual(await fs.readFile(path.join(reopened,path.basename(root),'scripts/mac-repair-offline-fleet.mjs')),await fs.readFile(new URL('../scripts/mac-repair-offline-fleet.mjs',import.meta.url)));
  await assert.rejects(archiveCompanion({root,output:archive}),{code:'COMPANION_ARCHIVE_EXISTS'});assert.equal(createHash('sha256').update(await fs.readFile(archive)).digest('hex'),result.sha256);
  await assert.rejects(archiveCompanion({root,output:path.join(root,'nested.tar.gz')}),{code:'COMPANION_ARCHIVE_INSIDE_PACKAGE'});assert(!(await fs.readdir(owned)).some(name=>name.startsWith('.pc-archive-')));
 });
 await t.test('actual distributed authenticated runtime writes a real owned file, preserving independent readback',async()=>{
  const {createCloudCompanion}=await import(pathToFileURL(path.join(root,'src/companion/connection.mjs')));
  const c=await tempConfig(),file=path.join(c.__root,'package-outcome.txt');t.diagnostic('Owned runtime fixture: '+c.__root);let job={id:'owned-job',principal:'a'.repeat(64),tool:'filesystem.write',args:{path:file,content:'actual relocated package café 🧪'},deadline:Date.now()+60000},result;
  const request=async(_c,route,{body}={})=>route.includes('/poll')?{job}:route.endsWith('/result')?(result=body,job=null,{ok:true}):{};
  const companion=await createCloudCompanion({config:c,connection:{url:'https://fixture.example.test',deviceId:'11111111-1111-4111-8111-111111111111',token:'synthetic-token-'.repeat(4)},stateDir:path.join(c.stateDir,'connection'),request});
  try{await companion.worker.once();assert(!result.result.error);assert.equal(await fs.readFile(file,'utf8'),'actual relocated package café 🧪');}finally{await companion.close();await fs.rm(c.__root,{recursive:true,force:true});}
 });
 await t.test('the actual packaged Mac supervisor starts remote through its shipped CLI and completes one TLS-authenticated effect',async sub=>{
  const stages=path.join(owned,'owned-fleet-packages');await fs.mkdir(stages,{mode:0o700});
  const prepared=await prepareExecutableReleasePackage(root,{directory:stages,sourceCommit:built.sourceCommit,platform:'darwin',arch:process.arch});
  const profile=JSON.parse(await fs.readFile(path.join(prepared.root,'EXECUTABLE.json'),'utf8'));
  const state=path.join(owned,'remote-runtime-state'),home=path.join(owned,'remote-runtime-home'),connectionDir=path.join(state,'devices/cloud');await fs.mkdir(connectionDir,{recursive:true,mode:0o700});await fs.mkdir(home,{mode:0o700});
  const effect=path.join(owned,'remote-runtime-effect.txt'),deviceId=randomUUID(),token='d'.repeat(43),principal=sha256('owned-packaged-remote-principal'),jobId=randomUUID();let delivered=false,announcedSession,complete,rejectComplete;
  const completed=new Promise((resolve,reject)=>{complete=resolve;rejectComplete=reject;});
  // Public repository fixture CA/key only. Trust is pinned to this owned server;
  // no OS certificate store or TLS verification setting is changed.
  const cert=await fs.readFile(new URL('./fixtures/device-tls/test.crt',import.meta.url),'utf8'),key=await fs.readFile(new URL('./fixtures/device-tls/test.key',import.meta.url),'utf8');
  const server=https.createServer({cert,key},async(req,res)=>{
   try{
    assert.equal(req.headers.authorization,'Bearer '+token);let text='';for await(const chunk of req){text+=chunk;if(Buffer.byteLength(text)>2*1024*1024)throw Error('Owned hub request exceeded fixture bound');}
    const body=text?JSON.parse(text):null,url=new URL(req.url,'https://fixture.invalid');res.setHeader('content-type','application/json');
    if(url.pathname.endsWith('/announce')){announcedSession=body.session;assert(body.capabilities.includes('filesystem.write'));res.end('{}');}
    else if(url.pathname.endsWith('/poll')){assert.equal(url.searchParams.get('session'),announcedSession);if(!delivered){delivered=true;res.end(JSON.stringify({job:{id:jobId,principal,tool:'filesystem.write',args:{path:effect,content:'one packaged remote effect',operationId:'owned-packaged-remote-effect'},deadline:Date.now()+15000}}));}else{await delay(25);res.end('{"job":null}');}}
    else if(url.pathname.endsWith('/result')){assert.equal(body.id,jobId);assert.equal(body.session,announcedSession);assert(!body.result?.error,JSON.stringify(body.result));res.end('{}');complete(body);}
    else if(url.pathname.endsWith('/release'))res.end('{"assigned":false,"digest":null,"reason":"RELEASE_CHANNEL_UNPUBLISHED"}');
    else res.end('{}');
   }catch(error){res.statusCode=500;res.end('{"error":{"code":"OWNED_HUB_ASSERTION"}}');rejectComplete(error);}
  });await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let child,exited,timer,stderr='';
  const waitForExit=async()=>{let bound;try{return await Promise.race([exited,new Promise((_,reject)=>{bound=setTimeout(()=>reject(Error('Owned packaged runtime did not drain: '+stderr)),12000);})]);}finally{clearTimeout(bound);}};
  sub.after(async()=>{clearTimeout(timer);try{if(child&&child.exitCode===null&&child.signalCode===null){if(child.connected)child.disconnect();await waitForExit();}}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}});
  const connection={url:'https://127.0.0.1:'+server.address().port,deviceId,token,ca:cert};await fs.writeFile(path.join(connectionDir,'device.json'),JSON.stringify(connection),{mode:0o600});
  const {publicKey,privateKey}=generateKeyPairSync('ed25519'),accountId=sha256('owned-packaged-remote-account'),now=Date.now();
  const envelope=signReleaseOffer({schemaVersion:1,kind:'personal-commands-runtime-v1',releaseId:'owned-packaged-remote',sourceCommit:built.sourceCommit,sequence:1,channel:'stable',accountId,deviceIds:[deviceId],issuedAt:now-1000,expiresAt:now+120000,protocolVersion:1,stateVersion:1,artifacts:[{platform:'darwin',arch:process.arch,format:'tar.gz',url:'https://release.invalid/owned.tar.gz',bytes:1,sha256:'a'.repeat(64),treeDigest:prepared.treeDigest,entrypoint:'src/devices/runtime-child.mjs'}]},{keyId:'fixture',privateKey});
  const bootstrap={schemaVersion:1,accountId,deviceId,channel:'stable',keys:{fixture:publicKey.export({format:'pem',type:'spki'})},artifactOrigins:['https://release.invalid'],initialRelease:{root:prepared.root,envelope},nativePins:{root:prepared.root,files:profile.native},pollIntervalMs:15000};
  await fs.mkdir(path.join(state,'fleet-updater'),{mode:0o700});await fs.writeFile(path.join(state,'fleet-updater/bootstrap.json'),JSON.stringify({...bootstrap,checksum:sha256(canonical(bootstrap))}),{mode:0o600});
  const childEnv={...process.env,HOME:home,AGENT_STATE_DIR:state,ACCESS_SCOPE:'custom',ALLOWED_ROOTS:owned,AGENT_MODE:'developer',POLICY_PROFILE:'developer',ENFORCE_AUTHORIZATION_PROFILE:'false',LOCAL_MCP_TOKEN:'',LOCAL_MCP_TOKEN_KEYCHAIN_SERVICE:'',KILL_SWITCH_FILE:path.join(state,'KILL_SWITCH'),AUDIT_LOG_FILE:path.join(state,'audit.jsonl'),IDEMPOTENCY_FILE:path.join(state,'idempotency.jsonl'),HUMAN_VERIFICATION_GUARD_FILE:path.join(state,'HUMAN_VERIFICATION_REQUIRED.json')};
  child=fork(path.join(prepared.root,'src/companion/supervisor-entry.mjs'),['cloud','a'.repeat(64),built.sourceCommit,sha256(Buffer.from(envelope.payload,'base64')),deviceId,prepared.treeDigest],{execPath:path.join(prepared.root,'runtime/node'),execArgv:[],env:childEnv,stdio:['ignore','ignore','pipe','ipc'],serialization:'advanced'});child.stderr.on('data',bytes=>stderr=(stderr+bytes).slice(-8192));
  exited=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));child.once('exit',()=>rejectComplete(Error('Packaged runtime exited before its effect: '+stderr)));
  const result=await Promise.race([completed,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Packaged remote effect missing: '+stderr)),20000);})]);clearTimeout(timer);
  assert.equal(result.id,jobId);assert.equal(await fs.readFile(effect,'utf8'),'one packaged remote effect');
  child.disconnect();assert.deepEqual(await waitForExit(),{code:1,signal:null},stderr);
  const selected=JSON.parse(await fs.readFile(path.join(connectionDir,'release-channel.json'),'utf8')).selected;
  const receipt=JSON.parse(await fs.readFile(path.join(connectionDir,'runtime-custody',selected.custodyId+'.json'),'utf8'));assert.equal(receipt.clean,true);assert.equal(receipt.releaseDigest,selected.digest);
  assert.equal(await fs.readFile(effect,'utf8'),'one packaged remote effect');
 });
 await t.test('managed installation launches actual MCP, preserves durable effects on restart and returns stable client config',async()=>{
  const destination=path.join(owned,'Managed installation café 🧪'),installed=await installDevelopmentCompanion({source:root,destination});
  assert.equal(installed.current.treeDigest,built.treeDigest);assert.equal(installed.startupProbe.startup,'imports_and_help');assert.equal(installed.startupProbe.runtimeHealth,'not_probed');
  const launch=installed.stableCommand,client=JSON.parse(execFileSync(launch,['client-config'],{cwd:owned,env,encoding:'utf8'}));assert.equal(client.mcpServers['personal-commands'].command,launch);
  const attached=JSON.parse(execFileSync(launch,['attach-config'],{cwd:owned,env,encoding:'utf8'}));assert.equal(attached.mcpServers['personal-commands'].command,launch);assert.deepEqual(attached.mcpServers['personal-commands'].args,['attach']);
  const state=path.join(owned,'shared-runtime-state'),fixtureHome=path.join(owned,'synthetic-user-home'),file=path.join(owned,'real-mcp-outcome.txt');await fs.mkdir(state);await fs.mkdir(fixtureHome);await fs.writeFile(file,'start\n');
  // A synthetic user's HOME isolates the existing per-user executor mutex.
  // Do not weaken it or interrupt the real user's installed running service.
  const rpcEnv={...env,HOME:fixtureHome,AGENT_STATE_DIR:state,ACCESS_SCOPE:'custom',ALLOWED_ROOTS:owned,AGENT_MODE:'developer',POLICY_PROFILE:'developer',ENFORCE_AUTHORIZATION_PROFILE:'false',LOCAL_MCP_TOKEN:'',LOCAL_MCP_TOKEN_KEYCHAIN_SERVICE:'',KILL_SWITCH_FILE:path.join(state,'KILL_SWITCH'),AUDIT_LOG_FILE:path.join(state,'audit.jsonl'),IDEMPOTENCY_FILE:path.join(state,'idempotency.jsonl'),HUMAN_VERIFICATION_GUARD_FILE:path.join(state,'HUMAN_VERIFICATION_REQUIRED.json')};
  const operationId='managed-owned-restart-operation';
  for(let start=0;start<2;start++)await withStdioFixture(launch,{cwd:owned,env:rpcEnv},async call=>{
   const health=await call('system.health');assert.equal(health.isError,undefined);const h=JSON.parse(health.content[0].text);assert.equal(h.release.sourceCommit,built.sourceCommit);assert.equal(h.killSwitchActive,false);
   const result=await call('filesystem.append',{path:file,content:'one durable append\n',operationId});assert.notEqual(result.isError,true,JSON.stringify(result));
  });
  assert.equal(await fs.readFile(file,'utf8'),'start\none durable append\n');
  await fs.writeFile(path.join(state,'KILL_SWITCH'),'STOP — synthetic isolated human-stop fixture\n');const stop=await fs.readFile(path.join(state,'KILL_SWITCH'));
  assert.equal((await developmentInstallationStatus({destination})).current.treeDigest,built.treeDigest);
  await installDevelopmentCompanion({source:root,destination});assert.deepEqual(await fs.readFile(path.join(state,'KILL_SWITCH')),stop);
  await withStdioFixture(launch,{cwd:owned,env:rpcEnv},async call=>{const blocked=await call('filesystem.append',{path:file,content:'must not happen\n',operationId:'managed-owned-stop-refusal'});assert.equal(blocked.isError,true);assert.equal(JSON.parse(blocked.content[0].text).error.code,'KILL_SWITCH_ACTIVE');});
  assert.equal(await fs.readFile(file,'utf8'),'start\none durable append\n');assert.deepEqual(await fs.readFile(path.join(state,'KILL_SWITCH')),stop);
 });
 await t.test('tampered source, unexpected configuration and missing executable bits fail verification',async()=>{
  const source=path.join(root,'src/runtime.mjs'),original=await fs.readFile(source);await fs.appendFile(source,'\n// adversarial corruption\n');await assert.rejects(verifyCompanion(root),{code:'RELEASE_CONTENT_DRIFT'});await fs.writeFile(source,original);
  await fs.writeFile(path.join(root,'.env'),'SYNTHETIC_ONLY=1');await assert.rejects(verifyCompanion(root),{code:'COMPANION_UNEXPECTED_CONFIG'});await fs.rm(path.join(root,'.env'));
  await fs.chmod(launch,0o644);await assert.rejects(verifyCompanion(root),{code:'COMPANION_EXECUTABLE_INVALID'});await fs.chmod(launch,0o755);await verifyCompanion(root);
 });
 await t.test('output collisions preserve unrelated files, with no staging residue',async()=>{
  const hash=createHash('sha256').update(await fs.readFile(path.join(root,'RELEASE.json'))).digest('hex');
  await assert.rejects(buildCompanion({output:root,node:process.execPath,nodeLicense:license,sourceCommit:built.sourceCommit}),{code:'COMPANION_OUTPUT_EXISTS'});
  assert.equal(createHash('sha256').update(await fs.readFile(path.join(root,'RELEASE.json'))).digest('hex'),hash);assert(!(await fs.readdir(owned)).some(n=>n.includes('.staging-')));
 });
});
