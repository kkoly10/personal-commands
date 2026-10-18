import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {windowsHelper} from '../../../agent/src/platform/windows.mjs';
const c=JSON.parse(await windowsHelper('secret',await fs.readFile(path.join(os.homedir(),'.personal-commands-device/cloud-service.dpapi'),'utf8'),['-Action','unprotect']));
const child=spawn(process.execPath,['--test','tests/store.test.mjs','tests/live-store.test.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PC_LIVE_DB:'1',PC_SUPABASE_URL:'https://gotyqamdmjxadntkvhkk.supabase.co',PC_SUPABASE_KEY:'sb_publishable_6O9TAdj0eEl3PcBvKC6EOw_SZtbZA3B',PC_DB_TRANSPORT:c.transport},stdio:'inherit'});
child.on('exit',code=>{process.exitCode=code;});
