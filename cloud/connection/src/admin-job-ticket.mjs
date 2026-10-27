import {validateAdminCommand} from './admin-command-contract.mjs';
import {createHash,createPrivateKey,createPublicKey,randomUUID,sign,verify} from 'node:crypto';

// Source-only exact-job contract. Live use requires an administrator-enrolled,
// hash-pinned broker that verifies this signature and a deployed dispatcher.
// Keep the signing key separate from owner cookies and device secrets.
const tool='system.admin.exec';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const hex=/^[a-f0-9]{64}$/;
const fail=code=>Object.assign(Error(code),{code});
const sha256=value=>createHash('sha256').update(value).digest('hex');

function stable(value){
 if(value===null)return 'null';
 if(typeof value==='string'||typeof value==='boolean')return JSON.stringify(value);
 if(typeof value==='number'&&Number.isSafeInteger(value))return JSON.stringify(value);
 if(Array.isArray(value))return '['+value.map(stable).join(',')+']';
 if(value&&Object.getPrototypeOf(value)===Object.prototype){
  const keys=Object.keys(value).sort();
  if(keys.some(k=>k==='__proto__'||k==='constructor'||k==='prototype'))throw fail('ADMIN_JOB_INVALID');
  return '{'+keys.map(k=>JSON.stringify(k)+':'+stable(value[k])).join(',')+'}';
 }
 throw fail('ADMIN_JOB_INVALID');
}
function validJob(job){
 if(!job||!uuid.test(job.id??'')||!uuid.test(job.deviceId??'')||!hex.test(job.principal??'')||job.tool!==tool||
  !job.args||Object.getPrototypeOf(job.args)!==Object.prototype||
  !Number.isSafeInteger(job.dispatchDeadline)||!Number.isSafeInteger(job.deadline)||job.deadline<job.dispatchDeadline)throw fail('ADMIN_JOB_INVALID');
 validateAdminCommand(job.args);
 const argsCanonical=stable(job.args);
 if(Buffer.byteLength(argsCanonical)>65536)throw fail('ADMIN_JOB_INVALID');
 const body=stable({deviceId:job.deviceId,tool:job.tool,args:job.args,principal:job.principal});
 const fingerprint=sha256(body);
 if(job.fingerprint!==undefined&&job.fingerprint!==fingerprint)throw fail('ADMIN_JOB_FINGERPRINT_MISMATCH');
 return {fingerprint,argsSha256:sha256(argsCanonical),argsCanonical};
}
function keyForIssue(key){
 try{const parsed=key?.type==='private'?key:createPrivateKey(key);if(parsed.asymmetricKeyType!=='rsa'||parsed.asymmetricKeyDetails?.modulusLength<3072)throw Error();return parsed;}
 catch{throw fail('ADMIN_TICKET_SIGNER_INVALID');}
}
function keyForVerify(key){
 try{const parsed=key?.type==='public'?key:createPublicKey(key);if(parsed.asymmetricKeyType!=='rsa'||parsed.asymmetricKeyDetails?.modulusLength<3072)throw Error();return parsed;}
 catch{throw fail('ADMIN_TICKET_VERIFIER_INVALID');}
}
function claimsFor(job,{now,nonce}){
 const {fingerprint,argsSha256}=validJob(job);
 if(!Number.isSafeInteger(now)||job.dispatchDeadline<=now||job.dispatchDeadline>now+60000||!uuid.test(nonce??''))throw fail('ADMIN_JOB_INVALID');
 return {v:1,aud:'personal-commands-admin-broker',deviceId:job.deviceId,principal:job.principal,
  requestId:job.id,tool,argsSha256,fingerprint,issuedAt:now,expiresAt:job.dispatchDeadline,
  executionDeadline:job.deadline,nonce};
}
export function issueAdminJobTicket(job,{privateKey,now=Date.now(),nonce=randomUUID()}={}){
 const claims=claimsFor(job,{now,nonce}),bytes=Buffer.from(JSON.stringify(claims));
 const signature=sign('RSA-SHA256',bytes,keyForIssue(privateKey));
 return bytes.toString('base64url')+'.'+signature.toString('base64url');
}
export async function verifyAdminJobTicket(ticket,job,{publicKey,now=Date.now(),consumeNonce}={}){
 if(typeof ticket!=='string'||ticket.length>8192||!/^[-\w]+\.[-\w]+$/.test(ticket))throw fail('ADMIN_TICKET_INVALID');
 const [encoded,proof]=ticket.split('.');
 let claims,bytes,signature;
 try{bytes=Buffer.from(encoded,'base64url');signature=Buffer.from(proof,'base64url');claims=JSON.parse(bytes.toString('utf8'));}
 catch{throw fail('ADMIN_TICKET_INVALID');}
 const expected=claimsFor(job,{now:claims?.issuedAt,nonce:claims?.nonce});
 if(Object.keys(claims).sort().join(',')!==Object.keys(expected).sort().join(',')||
  stable(claims)!==stable(expected)||!Number.isSafeInteger(now)||claims.issuedAt>now+30000||claims.expiresAt<=now||
  !verify('RSA-SHA256',bytes,keyForVerify(publicKey),signature))throw fail('ADMIN_TICKET_INVALID');
 if(typeof consumeNonce!=='function')throw fail('ADMIN_TICKET_NONCE_LEDGER_REQUIRED');
 if(await consumeNonce(claims.nonce,claims.fingerprint)!==true)throw fail('ADMIN_TICKET_REPLAY');
 return {requestId:claims.requestId,deviceId:claims.deviceId,principal:claims.principal,fingerprint:claims.fingerprint,nonce:claims.nonce};
}

// The caller must be the authenticated hub path. A new, dedicated database
// action must store adminTicket atomically with the durable row and acknowledge
// that fact. An older dispatcher rejects the unknown action without enqueuing
// work. An old dispatcher rejects admin_submit rather than queuing an
// unsigned privileged command.
export async function submitSignedAdminJob(store,job,{privateKey,now=Date.now()}={}){
 const {fingerprint,argsCanonical}=validJob(job);
 const bound={id:job.id,deviceId:job.deviceId,tool:job.tool,args:JSON.parse(argsCanonical),principal:job.principal,
  deadline:job.deadline,dispatchDeadline:job.dispatchDeadline,fingerprint};
 const ticket=issueAdminJobTicket(bound,{privateKey,now});
 const proposedTicketSha256=sha256(ticket);
 const result=await store.rpc('admin_submit',{...bound,adminTicket:ticket,adminArgsCanonical:argsCanonical});
 if(result?.accepted!==true||result.adminTicketStored!==true||result.requestId!==bound.id||result.fingerprint!==fingerprint||
  typeof result.storedTicketSha256!=='string'||!hex.test(result.storedTicketSha256)||
  result.existing!==true&&result.storedTicketSha256!==proposedTicketSha256)throw fail('ADMIN_TICKET_STORAGE_UNCONFIRMED');
 return {requestId:bound.id,fingerprint,storedTicketSha256:result.storedTicketSha256,stored:true,existing:result.existing===true};
}
