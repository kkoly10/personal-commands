import {execFileSync} from 'node:child_process';
import {AgentError} from './errors.mjs';
export function keychainToken(service,account) {
 try { const token=execFileSync('/usr/bin/security',['find-generic-password','-s',service,'-a',account,'-w'],{timeout:15000,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();if(!token)throw Error();return token; }
 catch {throw new AgentError('Local MCP authentication item is unavailable in Keychain.','MCP_AUTH_UNAVAILABLE');}
}
