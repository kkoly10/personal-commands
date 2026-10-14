import crypto from 'node:crypto';import os from 'node:os';import {execFileSync} from 'node:child_process';
import {keychainToken} from '../src/mcp-auth.mjs';
const service='komlan-computer-agent-mcp',account=os.userInfo().username;
try {keychainToken(service,account);console.log('Existing MCP Keychain authentication retained.');}
catch {const token=crypto.randomBytes(32).toString('base64url');execFileSync('/usr/bin/security',['add-generic-password','-s',service,'-a',account,'-w',token],{stdio:['ignore','ignore','pipe']});console.log('Created local MCP Keychain authentication item.');}
