import {randomBytes,randomUUID,createHash,timingSafeEqual} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const digest = value => createHash('sha256').update(String(value)).digest('hex');
export const deviceError = (code,message=code) => Object.assign(new Error(message),{code});
const equal = (a,b) => typeof a==='string' && typeof b==='string' && a.length===b.length && timingSafeEqual(Buffer.from(a),Buffer.from(b));
const validId = x => typeof x==='string' && /^[a-zA-Z0-9_-]{1,80}$/.test(x);

// Commands and results exist only in memory. Restart loses pending work rather
// than replaying an effect whose outcome the caller cannot know.
export class DeviceHub {
  constructor({stateDir,now=Date.now,onlineMs=45000,callMs=55000}={}) {
    this.stateDir=stateDir;this.now=now;this.onlineMs=onlineMs;this.callMs=callMs;
    this.devices=new Map();this.invites=new Map();this.polls=new Map();this.jobs=new Map();
  }
  async init(){
    await fs.mkdir(this.stateDir,{recursive:true,mode:0o700});
    const saved=await fs.readFile(path.join(this.stateDir,'devices.json'),'utf8').catch(e=>{if(e.code!=='ENOENT')throw e;return '[]';});
    for(const d of JSON.parse(saved)){
      if(!validId(d.id)||typeof d.tokenHash!=='string'||!/^[a-f0-9]{64}$/.test(d.tokenHash))throw deviceError('DEVICE_REGISTRY_CORRUPT');
      this.devices.set(d.id,{...d,lastSeen:0,session:null});
    }
    return this;
  }
  async save(){
    const body=JSON.stringify([...this.devices.values()].map(({lastSeen,session,...d})=>d));
    this.saving=(this.saving??Promise.resolve()).then(async()=>{
      const file=path.join(this.stateDir,'devices.json'),temp=file+'.tmp';
      await fs.writeFile(temp,body,{mode:0o600});await fs.rename(temp,file);
    });await this.saving;
  }
  invite({label,platform,ttlMs=120000}){
    if(typeof label!=='string'||!label.trim()||label.length>80||!['win32','darwin','linux'].includes(platform))throw deviceError('PAIRING_INPUT_INVALID');
    for(const [k,v] of this.invites)if(v.expiresAt<=this.now())this.invites.delete(k);
    if(this.invites.size>=20)throw deviceError('PAIRING_LIMIT');
    const token=randomBytes(32).toString('base64url'),expiresAt=this.now()+Math.min(300000,Math.max(1000,ttlMs));
    this.invites.set(digest(token),{label,platform,expiresAt});return {invitation:token,expiresAt};
  }
  async enroll({invitation,platform,hostname,capabilities}){
    const key=digest(invitation),invite=this.invites.get(key);this.invites.delete(key);
    if(!invite||invite.expiresAt<=this.now()||invite.platform!==platform)throw deviceError('PAIRING_INVALID_OR_EXPIRED');
    if(typeof hostname!=='string'||hostname.length>120||!Array.isArray(capabilities)||capabilities.length>200||capabilities.some(x=>typeof x!=='string'||x.length>100))throw deviceError('DEVICE_METADATA_INVALID');
    if(this.devices.size>=50)throw deviceError('DEVICE_LIMIT');
    const id=randomUUID(),token=randomBytes(32).toString('base64url');
    this.devices.set(id,{id,label:invite.label,platform,hostname,capabilities,tokenHash:digest(token),createdAt:new Date(this.now()).toISOString(),revoked:false,lastSeen:0,session:null});
    await this.save();return {deviceId:id,token};
  }
  authenticate(id,token){const d=this.devices.get(id);if(!d||d.revoked||!equal(d.tokenHash,digest(token)))throw deviceError('DEVICE_AUTHENTICATION_REQUIRED');return d;}
  list(){return [...this.devices.values()].map(({id,label,platform,hostname,capabilities,revoked,lastSeen,createdAt})=>({id,label,platform,hostname,capabilities,createdAt,status:revoked?'revoked':lastSeen>0&&this.now()-lastSeen<this.onlineMs?'online':'offline',lastSeen:lastSeen?new Date(lastSeen).toISOString():null}));}
  async revoke(id){const d=this.devices.get(id);if(!d)throw deviceError('DEVICE_UNKNOWN');d.revoked=true;d.lastSeen=0;this.polls.get(id)?.finish(null);for(const j of [...this.jobs.values()])if(j.deviceId===id)j.finish({error:{code:'DEVICE_REVOKED',outcome:j.delivered?'unknown':'not_started'}});await this.save();return {id,revoked:true};}
  poll(id,token,session){
    const d=this.authenticate(id,token);if(!validId(session))throw deviceError('DEVICE_SESSION_INVALID');
    if(d.session && d.session!==session){
      for(const j of [...this.jobs.values()])if(j.deviceId===id)j.finish({error:{code:'DEVICE_RECONNECTED',outcome:j.delivered?'unknown':'not_started'}});
    }
    d.session=session;d.lastSeen=this.now();this.polls.get(id)?.finish(null);
    return new Promise(resolve=>{
      const poll={session,finish:value=>{clearTimeout(poll.timer);if(this.polls.get(id)===poll)this.polls.delete(id);resolve(value);}};
      poll.timer=setTimeout(()=>poll.finish(null),20000);this.polls.set(id,poll);this.dispatch(id);
    });
  }
  dispatch(id){
    const poll=this.polls.get(id);if(!poll)return;
    const j=[...this.jobs.values()].find(j=>j.deviceId===id&&!j.delivered);
    if(j){j.delivered=true;j.session=poll.session;poll.finish({id:j.id,tool:j.tool,args:j.args,principal:j.principal,deadline:j.deadline});}
  }
  call({deviceId,tool,args={},principal}){
    const d=this.devices.get(deviceId);
    if(!d||d.revoked)throw deviceError('DEVICE_UNKNOWN_OR_REVOKED');
    if(!d.lastSeen||this.now()-d.lastSeen>=this.onlineMs)throw deviceError('DEVICE_OFFLINE','Selected device is offline. No other device was used.');
    if(!d.capabilities.includes(tool))throw deviceError('DEVICE_CAPABILITY_UNAVAILABLE');
    if(!validId(principal)||!args||typeof args!=='object'||Array.isArray(args)||Buffer.byteLength(JSON.stringify(args))>65536)throw deviceError('DEVICE_INPUT_INVALID');
    if(this.jobs.size>=64||[...this.jobs.values()].filter(j=>j.deviceId===deviceId).length>=8)throw deviceError('DEVICE_BUSY');
    return new Promise(resolve=>{
      const j={id:randomUUID(),deviceId,tool,args,principal,deadline:this.now()+this.callMs,delivered:false,finish:result=>{clearTimeout(j.timer);this.jobs.delete(j.id);resolve(result);}};
      j.timer=setTimeout(()=>j.finish({error:{code:'DEVICE_REQUEST_TIMEOUT',outcome:j.delivered?'unknown':'not_started',retrySafe:!j.delivered}}),this.callMs);
      this.jobs.set(j.id,j);this.dispatch(deviceId);
    });
  }
  complete(id,token,{id:jobId,session,result}){
    this.authenticate(id,token);const j=this.jobs.get(jobId);
    if(!j||j.deviceId!==id||!j.delivered||j.session!==session)throw deviceError('DEVICE_RESULT_STALE');
    j.finish(result);return {accepted:true};
  }
  close(){for(const p of this.polls.values())p.finish(null);for(const j of [...this.jobs.values()])j.finish({error:{code:'DEVICE_HUB_RESTARTED',outcome:j.delivered?'unknown':'not_started'}});}
}
