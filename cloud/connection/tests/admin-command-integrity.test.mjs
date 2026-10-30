import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {issueAdminJobTicket,verifyAdminJobTicket} from '../src/admin-job-ticket.mjs';
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:3072});
const args={operationId:'owner-general-admin-001',executable:'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',expectedExecutableSha256:'a'.repeat(64),arguments:['-NoProfile','-Command','Write-Output "Full Control"'],cwd:'C:\\Windows\\System32',timeoutMs:30000};
const make=(a=args)=>{const now=Date.now();return {id:randomUUID(),deviceId:randomUUID(),principal:'b'.repeat(64),tool:'system.admin.exec',args:a,dispatchDeadline:now+50000,deadline:now+60000};};
test('general administrator commands require the exact executable bytes',()=>{const a={...args};delete a.expectedExecutableSha256;assert.throws(()=>issueAdminJobTicket(make(a),{privateKey}),{code:'ADMIN_ARGUMENTS_INVALID'});});
for(const [name,change] of Object.entries({badHash:{expectedExecutableSha256:'*'},relativeExecutable:{executable:'C:tool.exe'},nullArgument:{arguments:['x\0y']},unknownField:{forceElevation:true},fractionalTimeout:{timeoutMs:1234.5},relativeInput:{inputFiles:[{path:'..\\script.ps1',sha256:'c'.repeat(64)}]},incompleteInput:{inputFiles:[{path:'C:\\owned.ps1'}]}}))test('refuses ambiguous command binding: '+name,()=>assert.throws(()=>issueAdminJobTicket(make({...args,...change}),{privateKey}),{code:'ADMIN_ARGUMENTS_INVALID'}));
test('full admin lane accepts shell, networking, service, installer and driver commands without a category allowlist',()=>{
 for(const command of ['Get-NetAdapter','Get-Service','pnputil.exe /enum-drivers','msiexec.exe /?','Get-Item HKLM:\\SOFTWARE','Write-Output "owner explicit script"']){
  assert.equal(typeof issueAdminJobTicket(make({...args,arguments:['-NoProfile','-Command',command]}),{privateKey}),'string');
 }
});
test('signed executable and input-file hashes cannot change after authorization',async()=>{
 const job=make({...args,inputFiles:[{path:'C:\\Users\\Owner\\package.msi',sha256:'c'.repeat(64)}]});const ticket=issueAdminJobTicket(job,{privateKey});
 await verifyAdminJobTicket(ticket,job,{publicKey,consumeNonce:async()=>true});
 await assert.rejects(verifyAdminJobTicket(ticket,{...job,args:{...job.args,expectedExecutableSha256:'d'.repeat(64)}},{publicKey,consumeNonce:async()=>true}));
 await assert.rejects(verifyAdminJobTicket(ticket,{...job,args:{...job.args,inputFiles:[{...job.args.inputFiles[0],sha256:'d'.repeat(64)}]}},{publicKey,consumeNonce:async()=>true}));
});
