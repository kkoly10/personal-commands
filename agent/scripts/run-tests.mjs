import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
export function testArguments(platform,files){
 // Native Windows acceptance shares one actual foreground desktop across
 // test-file workers. Separate process fixtures are not separate desktops.
 return ['--import','./tests/isolate-state-env.mjs','--test',...(platform==='win32'?['--test-concurrency=1']:[]),...files];
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 const root=fileURLToPath(new URL('../',import.meta.url));
 const files=fs.readdirSync(path.join(root,'tests')).filter(n=>n.endsWith('.test.mjs')).sort().map(n=>'tests/'+n);
 const r=spawnSync(process.execPath,testArguments(process.platform,files),{cwd:root,stdio:'inherit'});
 if(r.error)console.error(r.error.code??'TEST_RUNNER_FAILED');
 process.exitCode=r.status??1;
}
