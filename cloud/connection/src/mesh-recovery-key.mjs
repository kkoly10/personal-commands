import {createHmac} from 'node:crypto';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const fail=code=>{throw Object.assign(Error(code),{code});};

// The master never leaves the cloud. A device obtains only its own derived key
// after authenticating with its existing token and current worker session.
export function deriveMeshRecoveryKey(master,deviceId){
 if(typeof master!=='string'||master.length<43||!/^[A-Za-z0-9_-]+$/.test(master))fail('MESH_RECOVERY_KEY_NOT_CONFIGURED');
 if(typeof deviceId!=='string'||!uuid.test(deviceId))fail('MESH_DEVICE_ID_INVALID');
 return createHmac('sha256',master).update('pc-mesh-recovery-v1:'+deviceId).digest('base64url');
}

export async function issueMeshRecoveryKey({store,master,deviceId,token,session}){
 if(typeof session!=='string'||!/^[A-Za-z0-9_-]{10,80}$/.test(session))fail('DEVICE_SESSION_INVALID');
 if(typeof token!=='string'||token.length<32)fail('DEVICE_AUTHENTICATION_REQUIRED');
 // Derive only after the current device session is verified. A revoked or
 // superseded device cannot bootstrap an offline recovery credential.
 const accepted=await store.heartbeat(deviceId,token,session);
 if(accepted?.accepted!==true)fail('DEVICE_AUTHENTICATION_REQUIRED');
 return {version:1,deviceId,credential:deriveMeshRecoveryKey(master,deviceId),port:48790};
}
