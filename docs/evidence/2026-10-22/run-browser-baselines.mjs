// Existing contract baselines only; does not qualify the proposed browser product.
import {spawnSync,execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../../../',import.meta.url));
const source=JSON.parse(readFileSync(new URL('./browser-source-snapshot.json',import.meta.url),'utf8')).source;
const checkout=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8',windowsHide:true}).trim();
execFileSync('git',['diff','--exit-code',source,'--','agent','shared','cloud','viewer'],{cwd:root,windowsHide:true});
const suites=[
  {name:'cloud-connection',cwd:'cloud/connection',args:['--test','--test-reporter=tap','tests/mcp-discovery.test.mjs','tests/bound-mcp.test.mjs','tests/readiness.test.mjs','tests/connection-failure.test.mjs','tests/store.test.mjs']},
  {name:'agent-browser-ownership',cwd:'agent',args:['--import','./tests/isolate-state-env.mjs','--test','--test-reporter=tap','tests/browser-target-contract-repair.test.mjs','tests/windows-browser-settling.test.mjs','tests/remote-session.test.mjs','tests/remote-session-arbiter.test.mjs','tests/task-outcome-contract.test.mjs']}
];
const results=[];
for(const suite of suites){
  const result=spawnSync(process.execPath,suite.args,{cwd:path.join(root,suite.cwd),encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024,windowsHide:true});
  const output=(result.stdout??'')+(result.stderr?'\nSTDERR\n'+result.stderr:'');
  const log=suite.name+'-baseline.tap';
  writeFileSync(new URL('./'+log,import.meta.url),output);
  const count=key=>Number(result.stdout?.match(new RegExp('^# '+key+' (\\d+)','m'))?.[1]??0);
  results.push({name:suite.name,cwd:suite.cwd,command:['node',...suite.args],exitCode:result.status,signal:result.signal,error:result.error?.message??null,tests:count('tests'),pass:count('pass'),fail:count('fail'),skipped:count('skipped'),log});
}
const evidence={at:new Date().toISOString(),source,checkout,platform:process.platform,node:process.version,scope:'Existing portable connection, exact-target, ownership and task receipt contracts; synthetic/local fixtures only. No new browser, media, Mac-native UI or DigitalOcean qualification.',exclusions:['CAP-07 browser list pagination has an existing Darwin-only platform skip; recorded as skipped, not passed.','Mac-only browser-switch-verified tests were not selected on Windows.','No complete candidate suite required for a documentation-only checkpoint.'],results,ok:results.every(x=>x.exitCode===0&&x.tests>0&&x.fail===0)};
writeFileSync(new URL('./browser-baselines.json',import.meta.url),JSON.stringify(evidence,null,2)+'\n');
console.log(JSON.stringify(evidence,null,2));
if(!evidence.ok)process.exitCode=1;
