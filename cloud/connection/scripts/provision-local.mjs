// Local provisioning bridge. The caller must consume stdout in memory and
// never print/store it in a transcript, source, argv or plaintext env file.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomBytes,createHash} from 'node:crypto';
import {windowsHelper} from '../../../agent/src/platform/windows.mjs';
const file=path.join(os.homedir(),'.personal-commands-device','cloud-service.dpapi');
let value;
try{value=JSON.parse(await windowsHelper('secret',await fs.readFile(file,'utf8'),['-Action','unprotect']));}
catch(error){if(error.code!=='ENOENT')throw error;value={transport:randomBytes(32).toString('base64url'),owner:randomBytes(32).toString('base64url')};await fs.writeFile(file,await windowsHelper('secret',JSON.stringify(value),['-Action','protect']),{flag:'wx'});}
process.stdout.write(JSON.stringify({...value,transportHash:createHash('sha256').update(value.transport).digest('hex')}));
