import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const fail=code=>{throw Object.assign(Error(code),{code});};
export const signingScript=fileURLToPath(new URL('../../../agent/scripts/sign-windows-artifact.ps1',import.meta.url));
export const powershell=path.join(process.env.SystemRoot??'C:\\Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
// NSIS finalizers use cmd.exe; paths must remain data inside its quoted args.
export function hookPath(value){if(typeof value!=='string'||!(path.isAbsolute(value)||path.win32.isAbsolute(value))||/[\x00-\x1f'"$%!]/.test(value))fail('SIGNING_HOOK_PATH_INVALID');return value;}
export function validateSigningConfig(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||value.schemaVersion!==1||!['certificate-store','artifact-signing'].includes(value.provider)||typeof value.expectedSubject!=='string'||!value.expectedSubject.trim()||/[\x00-\x1f]/.test(value.expectedSubject))fail('SIGNING_CONFIG_INVALID');
 const common=['schemaVersion','provider','expectedSubject','signtoolPath'];
 const fields=value.provider==='certificate-store'?['certificateThumbprint','certificateStore','timestampServer']:['dlibPath','endpoint','accountName','certificateProfileName'];
 if(Object.keys(value).some(k=>![...common,...fields].includes(k)))fail('SIGNING_CONFIG_UNEXPECTED_FIELD');
 if([...common,...fields].filter(k=>k!=='schemaVersion').some(k=>typeof value[k]!=='string'))fail('SIGNING_CONFIG_INVALID');
 hookPath(value.signtoolPath);
 if(value.provider==='certificate-store'){
  if(!/^[a-f0-9]{40}$/i.test(value.certificateThumbprint??'')||!['CurrentUser','LocalMachine'].includes(value.certificateStore)||typeof value.timestampServer!=='string'||!/^https:\/\/[^/\s?#]+(?:\/[^\s?#]*)?$/.test(value.timestampServer))fail('SIGNING_CERTIFICATE_CONFIG_INVALID');
  let tsa;try{tsa=new URL(value.timestampServer);}catch{fail('SIGNING_CERTIFICATE_CONFIG_INVALID');}if(tsa.username||tsa.password)fail('SIGNING_CERTIFICATE_CONFIG_INVALID');
 }else{
  hookPath(value.dlibPath);
  if(!/^https:\/\/[a-z0-9]+\.codesigning\.azure\.net\/?$/.test(value.endpoint??'')||!/^[A-Za-z0-9-]{3,64}$/.test(value.accountName??'')||!/^[A-Za-z0-9-]{1,100}$/.test(value.certificateProfileName??''))fail('SIGNING_ARTIFACT_CONFIG_INVALID');
 }
 return value;
}
export async function readSigningConfig(file){hookPath(file);const stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink())fail('SIGNING_CONFIG_FILE_INVALID');return validateSigningConfig(JSON.parse((await fs.readFile(file,'utf8')).replace(/^\uFEFF/,'')));}
export async function checkSignatureReceipt(receipt,file,{expectedSubject,vendorArtifact=false}={}){
 const data=await fs.readFile(file);
 const samePath=typeof receipt?.file==='string'&&(process.platform==='win32'?path.resolve(receipt.file).toLowerCase()===path.resolve(file).toLowerCase():path.resolve(receipt.file)===path.resolve(file));
 if(!receipt||receipt.schemaVersion!==1||receipt.status!=='Valid'||!samePath||receipt.sha256!==createHash('sha256').update(data).digest('hex')||receipt.bytes!==data.length||typeof receipt.subject!=='string'||!receipt.subject.trim()||typeof receipt.issuer!=='string'||!receipt.issuer.trim()||!receipt.timestampSubject||!/^[a-f0-9]{40}$/i.test(receipt.timestampThumbprint??'')||!/^[a-f0-9]{40}$/i.test(receipt.thumbprint??'')||typeof receipt.verifiedAt!=='string'||!Number.isFinite(Date.parse(receipt.verifiedAt))||typeof receipt.vendorArtifact!=='boolean'||receipt.vendorArtifact!==vendorArtifact||!vendorArtifact&&receipt.subject.toLowerCase()!==expectedSubject?.toLowerCase())fail('SIGNING_RECEIPT_INVALID');
 return receipt;
}
export async function signOrVerify(file,{configFile,expectedSubject,verifyOnly=false,vendorArtifact=false,receiptFile,run=spawnSync}={}){
 if(process.platform!=='win32'&&run===spawnSync)fail('SIGNING_WINDOWS_HOST_REQUIRED');
 const args=['-NoProfile','-NonInteractive','-File',signingScript,'-FilePath',file,'-ConfigFile',configFile,...(verifyOnly?['-VerifyOnly']:[]),...(vendorArtifact?['-VendorArtifact']:[]),...(receiptFile?['-ReceiptFile',receiptFile]:[])];
 const result=run(powershell,args,{encoding:'utf8',windowsHide:true,timeout:180000});
 if(result.error||result.status!==0){const code=result.stderr?.trim();fail(/^SIGNING_[A-Z_]+$/.test(code??'')?code:'SIGNING_OPERATION_FAILED');}
 let receipt;try{receipt=JSON.parse(result.stdout.replace(/^\uFEFF/,''));}catch{fail('SIGNING_RECEIPT_INVALID');}
 return checkSignatureReceipt(receipt,file,{expectedSubject,vendorArtifact});
}
export function finalizerCommand({configFile,receiptFile,copyTo}){
 return `\"${hookPath(powershell)}\" -NoProfile -NonInteractive -File \"${hookPath(signingScript)}\" -FilePath \"%1\" -ConfigFile \"${hookPath(configFile)}\" -ReceiptFile \"${hookPath(receiptFile)}\"${copyTo?` -CopyTo \"${hookPath(copyTo)}\"`:''}`;
}
