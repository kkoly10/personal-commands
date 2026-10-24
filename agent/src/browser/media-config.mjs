import fs from 'node:fs/promises';
import path from 'node:path';
import {browserError} from './chromium.mjs';

export const relayConfigName='browser-relay.json';
export function validateBrowserRelayUrl(value){
  let url;try{url=new URL(value);}catch{throw browserError('BROWSER_RELAY_CONFIGURATION_INVALID');}
  if(typeof value!=='string'||value.length>2048||url.protocol!=='wss:'||url.username||url.password||url.search||url.hash||url.pathname!=='/browser/v1/media')throw browserError('BROWSER_RELAY_CONFIGURATION_INVALID');
  return url.href;
}
// Operator configuration lives in the already protected native state folder.
// No MCP request, website, or viewer message can select this endpoint.
export async function loadBrowserRelayUrl(stateDir,environment=process.env.PC_BROWSER_RELAY_URL){
  if(environment!==undefined&&environment!=='')return validateBrowserRelayUrl(environment);
  const file=path.join(stateDir,relayConfigName);
  let stat;try{stat=await fs.lstat(file);}catch(e){if(e.code==='ENOENT')return null;throw e;}
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size>4096)throw browserError('BROWSER_RELAY_CONFIGURATION_INVALID');
  let config;try{config=JSON.parse(await fs.readFile(file,'utf8'));}catch{throw browserError('BROWSER_RELAY_CONFIGURATION_INVALID');}
  if(config?.schemaVersion!==1||Object.keys(config).sort().join(',')!=='schemaVersion,url')throw browserError('BROWSER_RELAY_CONFIGURATION_INVALID');
  return validateBrowserRelayUrl(config.url);
}
