import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {windowsHelper} from '../platform/windows.mjs';
import {hubRequest} from './transport.mjs';

export const MESH_RECOVERY_PORT=48790;
const credentialPattern=/^[A-Za-z0-9_-]{43,128}$/;
const fail=code=>{throw Object.assign(Error(code),{code});};

function validate(value,deviceId){
 if(value?.version!==1||value?.deviceId!==deviceId||value?.port!==MESH_RECOVERY_PORT||typeof value?.credential!=='string'||!credentialPattern.test(value.credential))fail('MESH_RECOVERY_CREDENTIAL_INVALID');
 return value.credential;
}

// DPAPI is bound to the Windows owner profile used by the scheduled device
// worker. The server holds a separate master key and derives one device key;
// neither the credential nor the master key is written to logs or source.
export async function readMeshRecoveryKey({stateDir,deviceId,unprotect=sealed=>windowsHelper('secret',sealed,['-Action','unprotect'])}){
 const file=path.join(stateDir,'mesh-recovery.dpapi');let stat;
 try{stat=await fs.lstat(file);}catch(error){if(error.code==='ENOENT')return null;throw error;}
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size>8192)fail('MESH_RECOVERY_CREDENTIAL_INVALID');
 try{return validate(JSON.parse(await unprotect(await fs.readFile(file,'utf8'))),deviceId);}catch{fail('MESH_RECOVERY_CREDENTIAL_INVALID');}
}

export async function provisionMeshRecoveryKey({stateDir,connection,session,request=hubRequest,protect=value=>windowsHelper('secret',value,['-Action','protect'])}){
 if(typeof session!=='string'||session.length<10)fail('MESH_RECOVERY_SESSION_INVALID');
 const received=await request(connection,`/devices/${connection.deviceId}/recovery-key?session=${encodeURIComponent(session)}`,{timeoutMs:10000});
 const credential=validate(received,connection.deviceId),file=path.join(stateDir,'mesh-recovery.dpapi'),temp=file+'.'+randomUUID()+'.tmp';
 const sealed=await protect(JSON.stringify({version:1,deviceId:connection.deviceId,port:MESH_RECOVERY_PORT,credential}));
 if(typeof sealed!=='string'||sealed.length<16||sealed.length>8192)fail('MESH_RECOVERY_CREDENTIAL_INVALID');
 const handle=await fs.open(temp,'wx',0o600);
 try{
  try{await handle.writeFile(sealed);await handle.sync();}finally{await handle.close();}
  await fs.rename(temp,file);
 }finally{await fs.rm(temp,{force:true}).catch(()=>{});}
 return credential;
}
