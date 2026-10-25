import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
export function testArguments(platform,files){
 // Separate file workers still share this computer's RAM and native desktop.
 // Unbounded macOS workers exceeded the installed 2,457 MiB tree budget in
 // actual acceptance. Serialize the complete suite rather than weakening the
 // owner's memory guard or silently dropping tests. Individual tests retain
 // their own explicit concurrency probes.
 return ['--import','./tests/isolate-state-env.mjs','--test','--test-concurrency=1',...files];
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 const root=fileURLToPath(new URL('../',import.meta.url));
 if(process.platform==='win32'){const {assertWindowsProcessHost}=await import('../src/platform/windows-process-preflight.mjs');assertWindowsProcessHost();}
 const files=fs.readdirSync(path.join(root,'tests')).filter(n=>n.endsWith('.test.mjs')).sort().map(n=>'tests/'+n);
 const r=spawnSync(process.execPath,testArguments(process.platform,files),{cwd:root,stdio:'inherit'});
 if(r.error)console.error(r.error.code??'TEST_RUNNER_FAILED');
 process.exitCode=r.status??1;
}
