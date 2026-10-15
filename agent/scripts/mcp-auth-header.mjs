import os from 'node:os';
import {keychainToken} from '../src/mcp-auth.mjs';
const token=keychainToken('komlan-computer-agent-mcp',os.userInfo().username);
process.stdout.write(JSON.stringify({Authorization:`Bearer ${token}`}));
