import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { PolicyError } from './errors.mjs';
import { assertAiAccess, killSwitchActive } from './policy.mjs';
import { jsonStable, sha256 } from './utils.mjs';

const ALLOWED_SCOPED_TOOLS = new Set([
  'ui.click_element', 'mail.send', 'facetime.confirm_call',
  'facetime.answer', 'credential.fill_keychain', 'git.push'
]);

function cleanedArgs(args = {}) {
  const clone = {...args};
  delete clone.approvalId;
  delete clone.operationId;
  return clone;
}
function safeText(value, max = 120) {
  return String(value ?? '').replace(/[\r\n\t]+/g,' ').trim().slice(0,max);
}
function summaryFor(tool, args) {
  switch (tool) {
    case 'ui.click_element': return 'Press "' + safeText(args.name) + '" in ' + safeText(args.expectedApp);
    case 'mail.send': {
      const to = Array.isArray(args.to) ? args.to : [args.to];
      return 'Send email to ' + to.filter(Boolean).map(v=>safeText(v,80)).join(', ') +
        (args.subject ? ' — "' + safeText(args.subject,120) + '"' : '');
    }
    case 'facetime.confirm_call': return 'Place FaceTime call to ' + safeText(args.target,160);
    case 'facetime.answer': return 'Answer the currently ringing FaceTime call';
    case 'credential.fill_keychain': return 'Fill verified credential for ' + safeText(args.expectedOrigin || args.server || args.service,160);
    case 'git.push': return 'Push exact Git ref ' + safeText(args.branch || 'current') + ' to ' + safeText(args.remote || 'default');
    default: return 'Authorize ' + tool;
  }
}

export class ApprovalStore {
  constructor(config, {ownerAuthenticator = null} = {}) {
    this.config = config;
    this.ownerAuthenticator = ownerAuthenticator;
    this.dir = path.join(config.stateDir,'approvals');
    this.maxTtlMs = 5 * 60_000;
    this.consumedDir=path.join(config.stateDir,'consumed-approvals');
  }
  async init() {
    await fs.mkdir(this.dir,{recursive:true,mode:0o700});
    await fs.chmod(this.dir,0o700);
    await fs.mkdir(this.consumedDir,{recursive:true,mode:0o700});
    return this;
  }
  fingerprint(tool,args) {
    return sha256(tool + ':' + jsonStable(cleanedArgs(args)));
  }
  file(id) {
    if (!/^[0-9a-f-]{36}$/i.test(String(id))) throw new PolicyError('Invalid approval ID.','APPROVAL_INVALID');
    return path.join(this.dir,id+'.json');
  }
  _challenge(record) {
    return Object.freeze({
      approvalId:record.id, tool:record.tool, fingerprint:record.fingerprint,
      summary:record.summary, expiresAt:record.expiresAt
    });
  }
  async _lock(id, fn) {
    const file = this.file(id), lock=file+'.lock';
    try { await fs.mkdir(lock,{mode:0o700}); }
    catch(error) {
      if(error?.code==='EEXIST')throw new PolicyError('Approval request is busy.','APPROVAL_BUSY');
      throw error;
    }
    try { return await fn(file); }
    finally { await fs.rm(lock,{recursive:true,force:true}).catch(()=>{}); }
  }
  async _assertActive() {
    await assertAiAccess(this.config);
    if(await killSwitchActive(this.config))throw new PolicyError('Emergency stop blocks approvals.','KILL_SWITCH_ACTIVE');
  }
  async request({tool,args={},ttlSeconds=120}) {
    await this._assertActive();
    if (!ALLOWED_SCOPED_TOOLS.has(tool)) throw new PolicyError('Tool is not eligible for one-time authorization.','APPROVAL_SCOPE_DENIED');
    const id=crypto.randomUUID(),now=Date.now();
    const ttl=Math.max(15_000,Math.min(Number(ttlSeconds||120)*1000,this.maxTtlMs));
    const record={id,tool,fingerprint:this.fingerprint(tool,args),
      summary:summaryFor(tool,args),createdAt:new Date(now).toISOString(),
      expiresAt:new Date(now+ttl).toISOString(),status:'pending'};
    await fs.writeFile(this.file(id),JSON.stringify(record),{mode:0o600,flag:'wx'});
    return {approvalId:id,tool,summary:record.summary,status:'pending',expiresAt:record.expiresAt};
  }
  async read(id) {
    let record;
    try { record=JSON.parse(await fs.readFile(this.file(id),'utf8')); }
    catch(error) {
      if(error?.code==='ENOENT')throw new PolicyError('Approval not found.','APPROVAL_NOT_FOUND');
      throw error;
    }
    if(Date.now()>new Date(record.expiresAt).getTime() && record.status!=='consumed') {
      record.status='expired';
    }
    return record;
  }

  async approve(id) {
    await this._assertActive();
    // NO authResult, caller assertion, or remotely supplied "approved" flag.
    // The trusted native authority must obtain *real* owner authentication and
    // sign the exact challenge before the file can become approved.
    if (!this.ownerAuthenticator ||
      typeof this.ownerAuthenticator.authenticateExact !== 'function' ||
      typeof this.ownerAuthenticator.verifyExact !== 'function') {
      throw new PolicyError('Authenticated local approval authority is not installed.','OWNER_AUTH_UNAVAILABLE');
    }
    return this._lock(id,async(file)=>{
      const record=await this.read(id);
      if(record.status!=='pending')throw new PolicyError('Approval is not pending.','APPROVAL_NOT_PENDING');
      const challenge=this._challenge(record);
      const receipt=await this.ownerAuthenticator.authenticateExact(challenge);
      await this._assertActive();
      if(!receipt || await this.ownerAuthenticator.verifyExact(challenge,receipt)!==true) {
        throw new PolicyError('Owner authentication could not be verified.','OWNER_AUTH_INVALID');
      }
      const saved={...record,status:'approved',approvedAt:new Date().toISOString(),
        receipt,authMethod:'native-owner-proof'};
      await fs.writeFile(file,JSON.stringify(saved),{mode:0o600});
      return {approvalId:id,tool:record.tool,summary:record.summary,
        status:'approved',expiresAt:record.expiresAt,authMethod:saved.authMethod};
    });
  }

  async consume({approvalId,tool,args}) {
    if(!approvalId)return false;
    await this._assertActive();
    return this._lock(approvalId,async(file)=>{
      await this._assertActive();
      const record=await this.read(approvalId);
      if(record.status!=='approved')throw new PolicyError('Approval is not active.','APPROVAL_NOT_APPROVED');
      if(record.tool!==tool || record.fingerprint!==this.fingerprint(tool,args)) {
        throw new PolicyError('Approval does not match exact action.','APPROVAL_MISMATCH');
      }
      if(!this.ownerAuthenticator ||
         typeof this.ownerAuthenticator.verifyExact !== 'function' ||
         !record.receipt ||
         await this.ownerAuthenticator.verifyExact(this._challenge(record),record.receipt)!==true) {
        throw new PolicyError('Signed owner receipt is missing or invalid.','OWNER_AUTH_INVALID');
      }
      const tombstone=path.join(this.consumedDir,record.id+'.json');
      let handle;try{handle=await fs.open(tombstone,'wx',0o600);await handle.writeFile(JSON.stringify({id:record.id,fingerprint:record.fingerprint,at:new Date().toISOString()}));await handle.sync();}
      catch(error){if(error.code==='EEXIST')throw new PolicyError('Approval has already been consumed.','APPROVAL_NOT_APPROVED');throw error;}finally{await handle?.close();}
      const consumed={...record,status:'consumed',consumedAt:new Date().toISOString()};
      await fs.writeFile(file,JSON.stringify(consumed),{mode:0o600});
      return true;
    });
  }
  async cancel(id) {
    return this._lock(id,async(file)=>{
      const record=await this.read(id);
      if(['consumed','expired'].includes(record.status)) {
        throw new PolicyError('Approval can no longer be cancelled.','APPROVAL_NOT_CANCELLABLE');
      }
      await fs.writeFile(file,JSON.stringify({...record,status:'cancelled'}),{mode:0o600});
      return {approvalId:id,status:'cancelled'};
    });
  }
  async status(id) {
    const r=await this.read(id);
    return {approvalId:r.id,tool:r.tool,summary:r.summary,status:r.status,
      createdAt:r.createdAt,expiresAt:r.expiresAt,
      approvedAt:r.approvedAt??null,consumedAt:r.consumedAt??null,
      authMethod:r.authMethod??null};
  }
}
export {ALLOWED_SCOPED_TOOLS};
