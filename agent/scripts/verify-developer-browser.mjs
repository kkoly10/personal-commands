// Reproducible LOCAL qualification. Never dispatches GitHub-hosted CI or
// installs/restarts an owner's agent. Real Chromium fixtures use owned temp state.
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {spawnSync} from 'node:child_process';import {createHash} from 'node:crypto';
const repo=fileURLToPath(new URL('../../',import.meta.url)),group=process.argv[2]??'agent';
if(!['agent','cloud'].includes(group))throw Error('Use group agent or cloud.');
const output=path.resolve(process.argv[3]??path.join(repo,'output/developer-workflows')),cwd=path.join(repo,group==='agent'?'agent':'cloud/connection');
const extras=['source-output-fidelity','output-control-metadata','secret-transfer-content','device-catalog','device-worker-concurrency','browser-cloud-worker','browser-form-navigation','browser-viewer-lifecycle','capability-read-completeness'];
const files=fs.readdirSync(path.join(cwd,'tests')).filter(f=>f.endsWith('.test.mjs')&&(group==='cloud'||f.startsWith('managed-browser')||extras.some(e=>f===e+'.test.mjs'))).sort();
if(group==='agent')for(const name of extras)if(!files.includes(name+'.test.mjs'))throw Error('Required qualification test missing: '+name);
fs.mkdirSync(output,{recursive:true});
if(group==='cloud')for(const script of ['build-browser-ui','build-web-assets']){const checked=spawnSync(process.execPath,['scripts/'+script+'.mjs','--check'],{cwd,encoding:'utf8'});if(checked.status!==0){process.stderr.write(checked.stderr??'Build check failed');process.exit(1);}}
const args=[...(group==='agent'?['--import','./tests/isolate-state-env.mjs']:[]),'--test','--test-concurrency=1','--test-reporter=tap',...files.map(f=>'tests/'+f)];
const run=spawnSync(process.execPath,args,{cwd,encoding:'utf8',maxBuffer:32*1024*1024,timeout:15*60*1000}),log=(run.stdout??'')+(run.stderr??'');
const prefix=process.platform+'-'+group;fs.writeFileSync(path.join(output,prefix+'.tap'),log.replace(/\r\n/g,'\n'));
const count=name=>Number(log.match(new RegExp('^# '+name+' (\\d+)','m'))?.[1]??NaN),git=argv=>spawnSync('git',argv,{cwd:repo,encoding:'utf8'});
const sourcePaths=['agent/package.json','agent/package-lock.json','agent/src/browser/sessions.mjs','agent/src/browser/tools.mjs','agent/src/output-boundary.mjs','agent/src/tools/filesystem.mjs','agent/src/devices/worker.mjs','agent/src/devices/mcp.mjs','agent/src/mcp-server.mjs','cloud/connection/browser-ui/app.mjs','cloud/connection/src/browser-mcp.mjs','cloud/connection/tool-catalog.json'];
const sourceHashes=Object.fromEntries(sourcePaths.map(p=>[p,createHash('sha256').update(fs.readFileSync(path.join(repo,p))).digest('hex')]));
const summary={at:new Date().toISOString(),group,platform:process.platform,node:process.version,sourceCommit:git(['rev-parse','HEAD']).stdout?.trim(),workingTreeDirty:!!git(['status','--porcelain']).stdout?.trim(),files:files.length,tests:count('tests'),passed:count('pass'),failed:count('fail'),skipped:count('skipped'),exitCode:run.status,errorCode:run.error?.code??null,sourceHashes,githubHostedCiUsed:false,installedAgentChanged:false};
fs.writeFileSync(path.join(output,prefix+'.json'),JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify({...summary,sourceHashes:undefined}));
process.exitCode=run.status===0&&summary.tests>0&&summary.failed===0?0:1;
