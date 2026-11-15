import path from 'node:path';
import {randomUUID} from 'node:crypto';

export const protectedWindowsComponentPaths=Object.freeze(['bin/windows/ProcessHost.exe',...['windows-maintenance.ps1','windows-maintenance-broker.ps1','windows-maintenance-readiness.ps1','windows-portable-os.ps1','windows-signed-driver.ps1','windows-driver-update.ps1','windows-upgrade-evidence.ps1','windows-admin-operations.ps1','windows-admin-ticket.ps1','windows-admin-exec.ps1'].map(name=>'src/platform/'+name)]);

const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===keys.slice().sort().join(',');
const drivePath=value=>typeof value==='string'&&/^[A-Za-z]:\\[^\r\n\0]*$/.test(value)&&path.win32.normalize(value)===value;
const fail=code=>{throw Object.assign(Error(code),{code});};

// Match the cold producer's manifest-bound runtime directory, not its parent.
export function validateProtectedReadbackConfig(input){
 if(!exact(input,['schemaVersion','deviceId','stateDirectory','protectedRoot','nonce','scriptSha256','powerShellPath'])||
  input.schemaVersion!==1||!uuid(input.deviceId)||!uuid(input.nonce)||!hex(input.scriptSha256)||
  !drivePath(input.stateDirectory)||!drivePath(input.protectedRoot)||!drivePath(input.powerShellPath)||
  input.powerShellPath!=='C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'||
  !/^C:\\Program Files\\PersonalCommandsMaintenance\\S-1-5-21-(?:[0-9]+-){3}[0-9]+$/.test(input.protectedRoot)||
  !/^C:\\Users\\[^\\]+\\\.personal-commands-device\\runtime$/.test(input.stateDirectory))fail('WINDOWS_PROTECTED_READBACK_CONFIG_INVALID');
 return structuredClone(input);
}

const literal=value=>`'${value.replaceAll("'","''")}'`;

// The fresh requestId is never replayed after an uncertain acknowledgement.
// The exact script in the administrator-owned handoff is hashed in the same
// process that executes it. The script itself verifies ACLs, broker liveness,
// target hashes and retained rollback before producing one JSON result.
export function createCloudProtectedReadbackReader({config,store,principal,now=Date.now,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))}){
 const pinned=validateProtectedReadbackConfig(config);
 if(!store||typeof store.call!=='function'||typeof store.receipt!=='function'||!hex(principal))throw new TypeError('Authenticated device transport required');
 // The validated state directory is under the protected agent root. A command
 // may read that state through its pinned script, but cannot use it as cwd.
 const cwd=path.win32.dirname(path.win32.dirname(pinned.stateDirectory));
 const script=path.win32.join(pinned.protectedRoot,'operator-handoffs',pinned.nonce,'payload','scripts','read-windows-protected-upgrade.ps1');
 // Encoded PowerShell can serialize module progress to CLIXML on stderr,
 // which would violate the one-line readback contract despite a valid proof.
 const command=`$ProgressPreference='SilentlyContinue';$ErrorActionPreference='Stop';$p=${literal(script)};$expected=${literal(pinned.scriptSha256)};`+
  `if((Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant() -cne $expected){throw 'MAINTENANCE_READBACK_SCRIPT_CHANGED'};`+
  `& $p -StateDirectory ${literal(pinned.stateDirectory)}`;
 const encoded=Buffer.from(command,'utf16le').toString('base64');
 return async function readInstalled({deviceId}={}){
  if(deviceId!==pinned.deviceId)fail('WINDOWS_PROTECTED_READBACK_DEVICE_MISMATCH');
  const requestId=randomUUID(),deadline=now()+145000;
  let result;
  try{result=await store.call({deviceId,requestId,principal,tool:'process.exec',args:{
   executable:pinned.powerShellPath,args:['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand',encoded],
   cwd,timeoutMs:120000,operationId:'protected-readback-'+randomUUID()
  }});}catch{/* A lost acknowledgement is reconciled by requestId, never replayed. */}
  if(result?.requestId!==undefined&&result.requestId!==requestId)fail('WINDOWS_PROTECTED_READBACK_RECEIPT_MISMATCH');
  while(!result||result.pending===true||['queued','dispatched'].includes(result.requestState)){
   if(now()>=deadline)fail('WINDOWS_PROTECTED_READBACK_UNCONFIRMED');
   let status;try{status=await store.receipt(deviceId,requestId,principal);}catch{fail('WINDOWS_PROTECTED_READBACK_UNCONFIRMED');}
   if(status?.requestId!==requestId)fail('WINDOWS_PROTECTED_READBACK_RECEIPT_MISMATCH');
   if(status.state==='completed'){result=status.result;break;}
   if(!['queued','dispatched'].includes(status.state))fail('WINDOWS_PROTECTED_READBACK_UNCONFIRMED');
   await wait(500);
  }
  if(result?.exitCode!==0||result?.timedOut!==false||result?.outputComplete!==true||result?.truncated!==false||
   result?.sourceTruncated!==false||result?.moreAvailable!==false||!Array.isArray(result?.lines)||
   result.lines.length!==1||result.lines[0]?.kind!=='stdout'||result.lines[0]?.lineTruncated===true)fail('WINDOWS_PROTECTED_READBACK_INCOMPLETE');
  let readback;try{readback=JSON.parse(result.lines[0].text);}catch{fail('WINDOWS_PROTECTED_READBACK_INVALID');}
  if(!readback||typeof readback!=='object'||Array.isArray(readback)||Object.hasOwn(readback,'observedAt'))fail('WINDOWS_PROTECTED_READBACK_INVALID');
  return {...readback,observedAt:now()};
 };
}

export function validateFreshProtectedReadback({installed,queryStartedAt,deviceId,baseline,targetFiles,now=Date.now()}){
 if(!Number.isSafeInteger(queryStartedAt)||!uuid(deviceId)||!baseline||baseline.deviceId!==deviceId||!Array.isArray(targetFiles)||targetFiles.length!==protectedWindowsComponentPaths.length)return false;
 if(!exact(installed,['schemaVersion','kind','deviceId','observedAt','manifest','journal','files'])||installed.schemaVersion!==1||installed.kind!=='windows-protected-installed-readback-v1'||installed.deviceId!==deviceId||!Number.isSafeInteger(installed.observedAt)||installed.observedAt<queryStartedAt||installed.observedAt>now+30000)return false;
 const target=new Map(targetFiles.map(row=>[row?.path,row]));
 if(target.size!==protectedWindowsComponentPaths.length||protectedWindowsComponentPaths.some(name=>{const row=target.get(name);return !exact(row,['path','sha256','size'])||!hex(row.sha256)||!Number.isSafeInteger(row.size)||row.size<1;}))return false;
 const {manifest,journal}=installed;
 if(!exact(manifest,['sha256','previousManifestSha256','ownerSid','adminDeviceId','adminTicketVersion','processHostContractVersion'])||!hex(manifest.sha256)||!hex(manifest.previousManifestSha256)||typeof manifest.ownerSid!=='string'||manifest.ownerSid.length<4||manifest.adminDeviceId!==deviceId||manifest.adminTicketVersion!==1||manifest.processHostContractVersion!==2)return false;
 if(!exact(journal,['state','oldManifestSha256','newManifestSha256','rollbackAvailable'])||journal.state!=='committed'||journal.oldManifestSha256!==manifest.previousManifestSha256||journal.newManifestSha256!==manifest.sha256||journal.oldManifestSha256===journal.newManifestSha256||journal.rollbackAvailable!==true)return false;
 if(!Array.isArray(installed.files)||installed.files.length!==target.size)return false;
 const files=new Map(installed.files.map(row=>[row?.path,row]));if(files.size!==target.size)return false;
 return protectedWindowsComponentPaths.every(name=>{const row=files.get(name),expected=target.get(name);return exact(row,['path','sha256','size','administratorOwned','canonicalPath'])&&row.path===name&&row.sha256===expected.sha256&&row.size===expected.size&&row.administratorOwned===true&&row.canonicalPath===true;});
}
