import fs from 'node:fs/promises';
import path from 'node:path';
import {ownerModeMatches} from '../state-file-platform.mjs';

// Personal Trusted Host profile: this is a local-user preference, not a
// cryptographic proof against malicious code already running as that user.
// The macOS native window is the intended activation surface; MCP does not
// expose any method to set or reset this preference.
export const CONTROL_NOTICE_VERSION = 1;
export const CONTROL_FILE_NAME = 'full-control.json';
export const FULL_CONTROL_MODES = Object.freeze(['restricted', 'full']);
export const controlFile = stateDir => path.join(stateDir,CONTROL_FILE_NAME);

function safeRecord(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const keys=Object.keys(raw);
  if(keys.length!==5 || keys.some(k=>!['version','mode','noticeVersion','confirmedOnDevice','updatedAt'].includes(k)))return false;
  if(raw.version!==1||!FULL_CONTROL_MODES.includes(raw.mode) ||
      raw.noticeVersion!==CONTROL_NOTICE_VERSION ||
      raw.confirmedOnDevice!==true)return false;
  if(typeof raw.updatedAt!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(raw.updatedAt) ||
      Number.isNaN(Date.parse(raw.updatedAt)))return false;
  return true;
}

export async function readLocalControl(stateDir) {
  const file=controlFile(stateDir);
  try {
    const st=await fs.lstat(file);
    // Symlinks, permissive state and oversized/unknown records cannot enable Full.
    if(!st.isFile()||st.isSymbolicLink()||st.size>2048|| !ownerModeMatches(st,0o022) ||
        (process.platform!=='win32' && typeof process.getuid==='function' && st.uid!==process.getuid())) {
      return {enabled:false,reasonCode:'LOCAL_CONTROL_UNTRUSTED_FILE'};
    }
    const data=JSON.parse(await fs.readFile(file,'utf8'));
    if(!safeRecord(data))return {enabled:false,reasonCode:'LOCAL_CONTROL_INVALID'};
    return {
      enabled:data.mode==='full',
      mode:data.mode,
      noticeVersion:CONTROL_NOTICE_VERSION,
      reasonCode:data.mode==='full'?'LOCAL_USER_FULL_CONTROL':'LOCAL_USER_RESTRICTED'
    };
  } catch(error) {
    if(error?.code==='ENOENT')return {enabled:false,mode:'restricted',reasonCode:'LOCAL_CONTROL_NOT_SELECTED'};
    return {enabled:false,reasonCode:'LOCAL_CONTROL_UNAVAILABLE'};
  }
}

export class LocalConsentAuthority {
  constructor({stateDir,read=readLocalControl}={}){
    if(typeof stateDir!=='string'||!path.isAbsolute(stateDir))throw new TypeError('Local state directory required');
    this.stateDir=stateDir;this.read=read;
  }
  async status(){return await this.read(this.stateDir);}
  async verifiedOwnerTrust(){return (await this.status()).enabled===true;}
}
