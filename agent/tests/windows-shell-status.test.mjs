import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {executeHostShell} from '../src/platform/shell-exec.mjs';

test('Windows shell reports actual command failure and preserves later recovery', {skip:process.platform!=='win32'},async()=>{
  const stateDir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-shell-status-'));
  const manager={exec:({executable,args})=>new Promise(resolve=>execFile(executable,args,{windowsHide:true,encoding:'utf8'},(error,stdout,stderr)=>resolve({exitCode:error?.code??0,stdout,stderr})))};
  const run=command=>executeHostShell({platform:'win32',stateDir},manager,command,{});
  const node=process.execPath.replaceAll("'","''");
  try{
    assert.equal((await run("& '"+node+"' -e 'process.exit(7)' ")).exitCode,7);
    await fs.writeFile(path.join(stateDir,'package.json'),JSON.stringify({private:true,scripts:{test:'node -e "process.exit(23)"'}}));
    assert.equal((await run("npm --prefix '"+stateDir.replaceAll("'","''")+"' test --silent")).exitCode,23,'Failed npm test must not look successful');
    assert.equal((await run("& '"+node+"' -e 'process.exit(7)'\nWrite-Output 'recovered'")).exitCode,0);
    assert.equal((await run("Write-Error 'intentional nonterminating failure'")).exitCode,1);
    assert.equal((await run("throw 'intentional terminating failure'")).exitCode,1);
    assert.equal((await run('exit 19')).exitCode,19);
    assert.equal((await run("Write-Output 'café 🧪'")).stdout.trim(),'café 🧪');
    assert.deepEqual(await fs.readdir(path.join(stateDir,'shell-scripts')),[]);
  }finally{await fs.rm(stateDir,{recursive:true,force:true});}
});
