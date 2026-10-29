// No shell, detached child, retry, or task registration. The monitor owns this tree.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const sha=b=>createHash('sha256').update(b).digest('hex');
const file=process.env.PC_PASSWORD_OPERATION_PLAN,expected=process.env.PC_PASSWORD_OPERATION_PLAN_SHA256;
if(!file||!path.isAbsolute(file)||!/^[a-f0-9]{64}$/.test(expected??''))process.exit(125);
const bytes=fs.readFileSync(file);if(sha(bytes)!==expected)process.exit(125);
const plan=JSON.parse(bytes.toString('utf8')),directory=path.dirname(file);
for(const [target,hash] of [[plan.bridgeScript,plan.bridgeSha256],[plan.activatorPath,plan.activatorSha256],[plan.powershellPath,plan.powershellSha256]]){
 const s=fs.lstatSync(target);if(!s.isFile()||s.isSymbolicLink()||sha(fs.readFileSync(target))!==hash)process.exit(125);
}
const out=fs.openSync(path.join(directory,'activation.stdout.log'),'wx',0o600),err=fs.openSync(path.join(directory,'activation.stderr.log'),'wx',0o600);
let result;try{result=spawnSync(plan.powershellPath,['-NoLogo','-NoProfile','-NonInteractive','-File',plan.activatorPath,'-CandidateRoot',plan.candidateRoot,'-PreviousRoot',plan.previousRoot,'-ReceiptDirectory',plan.receiptDirectory],{cwd:directory,windowsHide:true,stdio:['ignore',out,err],timeout:plan.timeoutSeconds*1000});}finally{fs.closeSync(out);fs.closeSync(err);}
const normal=Number.isInteger(result.status)&&!result.error&&!result.signal,code=normal?result.status:125;
fs.writeFileSync(path.join(directory,'child-result.json'),JSON.stringify({schemaVersion:1,planSha256:expected,normalCompletion:normal,exitCode:code,at:new Date().toISOString()})+'\n',{flag:'wx',mode:0o600});
process.exit(code);
