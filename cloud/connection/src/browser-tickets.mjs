import {createHmac,timingSafeEqual} from 'node:crypto';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const fail=()=>Object.assign(Error('Browser connection unavailable.'),{code:'BROWSER_RELAY_TICKET_INVALID'});
export function validateRelayClaims(c,now=Date.now()){
 if(!c||Object.keys(c).sort().join(',')!=='channelId,deviceId,expiresAt,principal,role,sessionId,v'||c.v!==1||!['agent','viewer'].includes(c.role)||![c.channelId,c.deviceId,c.sessionId].every(x=>typeof x==='string'&&uuid.test(x))||!/^([a-f0-9]{64})$/.test(c.principal??'')||!Number.isSafeInteger(c.expiresAt)||c.expiresAt<=now||c.expiresAt>now+900000)throw fail();
 return c;
}
function key(secret){if(typeof secret!=='string'||Buffer.byteLength(secret)<32)throw fail();return secret;}
export function signRelayTicket(secret,claims){validateRelayClaims(claims);const body=Buffer.from(JSON.stringify(claims)).toString('base64url');return body+'.'+createHmac('sha256',key(secret)).update(body).digest('base64url');}
export function verifyRelayTicket(secret,ticket,{now=Date.now()}={}){
 try{if(typeof ticket!=='string'||ticket.length>2048||!/^[-\w]+\.[-\w]+$/.test(ticket))throw fail();const [body,signature]=ticket.split('.'),expected=createHmac('sha256',key(secret)).update(body).digest(),actual=Buffer.from(signature,'base64url');if(actual.length!==expected.length||!timingSafeEqual(actual,expected))throw fail();return Object.freeze(validateRelayClaims(JSON.parse(Buffer.from(body,'base64url')),now));}catch{throw fail();}
}
