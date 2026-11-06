// Disposable Windows acceptance for reconcile-windows-terminal-delivery.mjs.
// No installed state or task is opened; all fixtures live in a fresh temp dir.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
const sourcePath=process.env.PC_TERMINAL_REPAIR_SOURCE??fileURLToPath(new URL('./reconcile-windows-terminal-delivery.mjs',import.meta.url));
const {reconcileWindowsTerminalDelivery}=await import(pathToFileURL(sourcePath).href);

if(process.platform!=='win32')throw Error('WINDOWS_REQUIRED');
const sha=value=>createHash('sha256').update(value).digest('hex');
const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-terminal-delivery-qa-'));
try{
 const stateDir=path.join(root,'device'),controlDir=path.join(root,'control'),dispatch=path.join(stateDir,'runtime-dispatch');
 await fs.mkdir(dispatch,{recursive:true});await fs.mkdir(controlDir);
 const deviceId=randomUUID(),requestId=randomUUID(),selfRequestId=randomUUID(),jobSha256=sha(requestId),selfSha=sha(selfRequestId),dispatchSha256='a'.repeat(64),resultSha256='b'.repeat(64);
 const original=Buffer.from(JSON.stringify({version:1,jobSha256,dispatchSha256,generation:1,state:'unknown',resultSha256}));
 const journal=path.join(dispatch,jobSha256+'.json');await fs.writeFile(journal,original);
 await fs.writeFile(path.join(dispatch,selfSha+'.json'),JSON.stringify({version:1,jobSha256:selfSha,dispatchSha256:'c'.repeat(64),generation:1,state:'intent'}));
 await fs.writeFile(path.join(controlDir,'full-control.json'),JSON.stringify({version:1,mode:'full',noticeVersion:1,confirmedOnDevice:true,updatedAt:new Date().toISOString()}));
 await fs.writeFile(path.join(stateDir,'connection-status.json'),JSON.stringify({deviceId,status:'working',activeCommands:1,updatedAt:new Date().toISOString(),lastDeliveryFailure:{requestId,reasonCode:'CONNECTION_DATABASE_TIMEOUT',at:new Date().toISOString(),outcome:'delivery_unconfirmed'}}));
 const args={stateDir,controlDir,deviceId,requestId,selfRequestId,dispatchSha256,resultSha256,originalSha256:sha(original)};
 const done=JSON.parse(execFileSync(process.execPath,[sourcePath,'--state-dir',stateDir,'--control-dir',controlDir,'--device-id',deviceId,'--request-id',requestId,'--self-request-id',selfRequestId,'--dispatch-sha',dispatchSha256,'--result-sha',resultSha256,'--original-sha',sha(original)],{encoding:'utf8',timeout:10000}));
 assert.equal(done.reconciled,true);assert.equal(done.deliveryConfirmed,false);assert.equal(done.restartPerformed,false);
 assert.deepEqual(await fs.readFile(done.backup),original);assert.equal(JSON.parse(await fs.readFile(journal,'utf8')).state,'completed');
 assert.equal((await reconcileWindowsTerminalDelivery(args)).idempotent,true);
 const ledger=JSON.parse(await fs.readFile(done.ledger,'utf8'));assert.equal(ledger.kind,'runtime_result_confirmed_delivery_unconfirmed');
 await fs.writeFile(path.join(controlDir,'PRIVATE_HUMAN'),'1');
 await assert.rejects(reconcileWindowsTerminalDelivery(args),{code:'TERMINAL_DELIVERY_CONTROL_HOLD'});
 await fs.rm(path.join(controlDir,'PRIVATE_HUMAN'));
 await fs.writeFile(path.join(stateDir,'CONNECTION_PAUSED'),'1');
 await assert.rejects(reconcileWindowsTerminalDelivery(args),{code:'TERMINAL_DELIVERY_CONTROL_HOLD'});
 process.stdout.write(JSON.stringify({windowsSmoke:true,cli:true,reconciled:true,idempotent:true,backupExact:true,ledgerRetained:true,privateControlHeld:true,liveStateTouched:false})+'\n');
}finally{await fs.rm(root,{recursive:true,force:true});}
