import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {validateSigningConfig,readSigningConfig,hookPath,checkSignatureReceipt,signOrVerify,finalizerCommand,signingScript,powershell} from '../scripts/windows-signing.mjs';
import {signingTargets} from '../scripts/prepare-windows-signed-payload.mjs';
const windows=process.platform==='win32',abs=name=>path.resolve(os.tmpdir(),name),subject='CN=COURANR LLC, O=COURANR LLC, C=US';
const config=()=>({schemaVersion:1,provider:'artifact-signing',expectedSubject:subject,signtoolPath:abs('signtool.exe'),dlibPath:abs('Azure.CodeSigning.Dlib.dll'),endpoint:'https://eus.codesigning.azure.net',accountName:'couranr',certificateProfileName:'personal-commands'});
test('both supported signing configurations accept public metadata, never secrets',()=>{
 assert.deepEqual(validateSigningConfig(config()),config());
 const c={schemaVersion:1,provider:'certificate-store',expectedSubject:subject,signtoolPath:abs('signtool.exe'),certificateThumbprint:'a'.repeat(40),certificateStore:'CurrentUser',timestampServer:'https://timestamp.digicert.com'};
 assert.deepEqual(validateSigningConfig(c),c);
 assert.throws(()=>validateSigningConfig({...c,timestampServer:'https://user:secret@timestamp.example'}),{code:'SIGNING_CERTIFICATE_CONFIG_INVALID'});
 assert.throws(()=>validateSigningConfig({...config(),clientSecret:'DO-NOT-RECORD'}),{code:'SIGNING_CONFIG_UNEXPECTED_FIELD'});
});
for(const [field,value]of [['schemaVersion','1'],['expectedSubject',false],['signtoolPath',12],['dlibPath',[]],['endpoint','https://eus.codesigning.azure.net.attacker.invalid'],['accountName',123],['certificateProfileName',123],['accountName','couranr;whoami'],['endpoint','http://eus.codesigning.azure.net']]){
 test('signing configuration rejects wrong value/type for '+field+' '+JSON.stringify(value),()=>assert.throws(()=>validateSigningConfig({...config(),[field]:value})));
}
test('signing configurations require every declared field',()=>{for(const field of Object.keys(config())){const c=config();delete c[field];assert.throws(()=>validateSigningConfig(c),field);}});
test('NSIS hook paths reject interpolation, line breaks, and quote delimiters',()=>{for(const text of ['bad%PATH%','bad$TEMP','bad!EXPAND!','bad\nnext','bad"name',"bad'name"]){assert.throws(()=>hookPath(abs(text)),{code:'SIGNING_HOOK_PATH_INVALID'},text);}assert.equal(hookPath(abs('café build 🧪')),abs('café build 🧪'));});
test('finalizers use the bounded signer and preserve quoted Unicode paths',()=>{const s=finalizerCommand({configFile:abs('café signing.json'),receiptFile:abs('uninstall.json'),copyTo:abs('signed uninstall.exe')});for(const part of [signingScript,'-FilePath "%1"','-ConfigFile','-CopyTo'])assert(s.includes(part));assert(s.includes('café'));});
test('all shipped Windows executable/script types are covered; Node retains vendor identity',()=>{
 const items=['bin/windows/DesktopAgent.exe','bin/windows/UtilityAgent.exe','native/windows/system.ps1','scripts/install-windows-device.ps1','runtime/node.exe','src/runtime.mjs','docs/x.txt'].map(path=>({kind:'file',path}));
 assert.equal(signingTargets(items).length,5);assert.deepEqual(signingTargets(items).filter(x=>x.vendorArtifact),[{path:'runtime/node.exe',vendorArtifact:true}]);
});
async function fixture(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-signing-owned-'));t.diagnostic('Owned signing fixture: '+root);t.after(()=>fs.rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:100}));const file=path.join(root,'artifact.exe'),data=Buffer.from('owned byte fixture, not a PE or signature');await fs.writeFile(file,data);return{root,file,data,receipt:{schemaVersion:1,file,sha256:createHash('sha256').update(data).digest('hex'),bytes:data.length,status:'Valid',subject,issuer:'CN=fixture CA',thumbprint:'a'.repeat(40),timestampSubject:'CN=fixture TSA',timestampThumbprint:'b'.repeat(40),vendorArtifact:false,verifiedAt:new Date().toISOString()}};}
test('hash-bound receipt validation retains positive control; it alone is not signature verification',async t=>{const f=await fixture(t);assert.deepEqual(await checkSignatureReceipt(f.receipt,f.file,{expectedSubject:subject}),f.receipt);});
test('UTF-8 signing config accepts Unicode and the Windows BOM without changing publisher identity',async t=>{const f=await fixture(t),file=path.join(f.root,'config-équipe.json'),c={...config(),expectedSubject:'CN=Équipe Couranr, O=COURANR LLC, C=US'};await fs.writeFile(file,'\uFEFF'+JSON.stringify(c));assert.deepEqual(await readSigningConfig(file),c);});
test('forged or stale signature metadata cannot authenticate different bytes or a publisher',async t=>{
 const f=await fixture(t);
 for(const change of [{sha256:'0'.repeat(64)},{bytes:0},{subject:'CN=Other'},{timestampSubject:''},{timestampThumbprint:'invalid'},{status:'NotSigned'},{vendorArtifact:true},{schemaVersion:'1'},{file:abs('other.exe')},{verifiedAt:'invalid'},{thumbprint:null}])await assert.rejects(checkSignatureReceipt({...f.receipt,...change},f.file,{expectedSubject:subject}),{code:'SIGNING_RECEIPT_INVALID'},JSON.stringify(change));
 await fs.appendFile(f.file,'mutated');await assert.rejects(checkSignatureReceipt(f.receipt,f.file,{expectedSubject:subject}),{code:'SIGNING_RECEIPT_INVALID'});
});
test('signing subprocess failures and malformed output never yield success',async t=>{
 const f=await fixture(t),options={configFile:abs('config.json'),expectedSubject:subject};
 for(const result of [{status:1,stdout:JSON.stringify(f.receipt)},{status:0,stdout:'not JSON'},{status:0,stdout:JSON.stringify({...f.receipt,sha256:'0'.repeat(64)})}])await assert.rejects(signOrVerify(f.file,{...options,run:()=>result}));
 const r=await signOrVerify(f.file,{...options,verifyOnly:true,run:(exe,args)=>{assert.equal(exe,powershell);assert(args.includes('-VerifyOnly'));assert(!args.includes('-VendorArtifact'));return{status:0,stdout:JSON.stringify(f.receipt)}}});assert.equal(r.sha256,f.receipt.sha256);
});
test('native PowerShell parses the actual signer without running signing',{skip:!windows},()=>{
 const q=s=>"'"+s.replaceAll("'","''")+"'",r=spawnSync(powershell,['-NoProfile','-NonInteractive','-Command',`$t=$null;$e=$null;[void][Management.Automation.Language.Parser]::ParseFile(${q(signingScript)},[ref]$t,[ref]$e);if($e.Count){throw ($e|Out-String)};'PARSE_OK'`],{encoding:'utf8',timeout:30000});assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/PARSE_OK/);
});
test('actual Windows trust verification accepts signed vendor bytes and refuses unsigned, modified or wrong-publisher artifacts',{skip:!windows||!process.env.PC_SIGNING_TEST_SIGNTOOL||!process.env.PC_SIGNING_TEST_UNSIGNED_FILE,timeout:90000},async t=>{
 const f=await fixture(t),cfg=path.join(f.root,'verify-équipe.json');
 const settings={schemaVersion:1,provider:'certificate-store',expectedSubject:subject,signtoolPath:process.env.PC_SIGNING_TEST_SIGNTOOL,certificateThumbprint:'0'.repeat(40),certificateStore:'CurrentUser',timestampServer:'https://timestamp.digicert.com'};
 await fs.writeFile(cfg,JSON.stringify(settings));
 const options={configFile:cfg,expectedSubject:subject,verifyOnly:true};
 const positive=await signOrVerify(process.execPath,{...options,vendorArtifact:true});assert.equal(positive.status,'Valid');assert.equal(positive.vendorArtifact,true);
 await assert.rejects(signOrVerify(process.execPath,options),{code:'SIGNING_PUBLISHER_MISMATCH'});
 await assert.rejects(signOrVerify(process.env.PC_SIGNING_TEST_UNSIGNED_FILE,options),{code:'SIGNING_SIGNATURE_INVALID'});
 const changed=path.join(f.root,'café vendor.exe');await fs.copyFile(process.execPath,changed);assert.equal((await signOrVerify(changed,{...options,vendorArtifact:true})).status,'Valid');const handle=await fs.open(changed,'r+');try{const byte=Buffer.alloc(1);await handle.read(byte,0,1,4096);byte[0]^=1;await handle.write(byte,0,1,4096);}finally{await handle.close();}await assert.rejects(signOrVerify(changed,{...options,vendorArtifact:true}),{code:'SIGNING_SIGNATURE_INVALID'});
 // Incorrect config is rejected before any signature operation or service call.
 await fs.writeFile(cfg,JSON.stringify({...settings,schemaVersion:'1'}));
 const invalid=spawnSync(powershell,['-NoProfile','-NonInteractive','-File',signingScript,'-FilePath',f.file,'-ConfigFile',cfg,'-VerifyOnly'],{encoding:'utf8',timeout:30000});assert.notEqual(invalid.status,0);assert.match(invalid.stderr,/SIGNING_CONFIG_INVALID/);
});
test('actual NSIS invokes both finalizers and rejects a failed uninstaller signer',{skip:!windows||!process.env.PC_NSIS_COMPILER,timeout:60000},async t=>{
 const f=await fixture(t),hook=path.join(f.root,'hook.ps1'),script=path.join(f.root,'hook.nsi'),output=path.join(f.root,'setup.exe'),unlog=path.join(f.root,'un.json'),outlog=path.join(f.root,'out.json');
 await fs.writeFile(hook,'param([string]$FilePath,[string]$LogPath,[switch]$Fail)\n$ErrorActionPreference="Stop"\nif($Fail){exit 17}\nif(-not (Test-Path -LiteralPath $FilePath -PathType Leaf)){throw "MISSING"}\n[IO.File]::WriteAllText($LogPath,(@{sha256=(Get-FileHash -LiteralPath $FilePath -Algorithm SHA256).Hash;bytes=(Get-Item -LiteralPath $FilePath).Length}|ConvertTo-Json))\n');
 const source=fail=>`Unicode true\nName "PC owned compiler hook test"\nOutFile "${output}"\nRequestExecutionLevel user\n!uninstfinalize '\"${powershell}\" -NoProfile -NonInteractive -File \"${hook}\" -FilePath \"%1\" -LogPath \"${unlog}\"${fail?' -Fail':''}' = 0\n!finalize '\"${powershell}\" -NoProfile -NonInteractive -File \"${hook}\" -FilePath \"%1\" -LogPath \"${outlog}\"' = 0\nSection\nWriteUninstaller \"$TEMP\\PC-owned-test-uninstall.exe\"\nSectionEnd\nSection Uninstall\nSectionEnd\n`;
 await fs.writeFile(script,source(false));let r=spawnSync(process.env.PC_NSIS_COMPILER,['/V2',script],{encoding:'utf8',timeout:30000});assert.equal(r.status,0,r.stdout+r.stderr);
 const un=JSON.parse(await fs.readFile(unlog,'utf8')),outer=JSON.parse(await fs.readFile(outlog,'utf8'));assert(un.bytes>0);assert.equal(outer.sha256.toLowerCase(),createHash('sha256').update(await fs.readFile(output)).digest('hex'));
 await fs.rm(output);await fs.rm(unlog);await fs.rm(outlog);await fs.writeFile(script,source(true));r=spawnSync(process.env.PC_NSIS_COMPILER,['/V2',script],{encoding:'utf8',timeout:30000});assert.notEqual(r.status,0);await assert.rejects(fs.access(outlog));
});
test('real installer wiring and final report never infer public readiness from signing',async()=>{const builder=await fs.readFile(fileURLToPath(new URL('../scripts/build-windows-installer.mjs',import.meta.url)),'utf8'),nsi=await fs.readFile(fileURLToPath(new URL('../installer/windows/PersonalCommands.nsi',import.meta.url)),'utf8');assert.match(nsi,/!uninstfinalize[^\n]*= 0/);assert.match(nsi,/!finalize[^\n]*= 0/);assert.match(builder,/embeddedUninstallerInstalledReadbackVerified:false/);assert.match(builder,/windows10Qualified:false/);assert.match(builder,/productionPublished:false/);assert.match(builder,/verifyPayloadSignatures\(payload,configFile\)/);});
