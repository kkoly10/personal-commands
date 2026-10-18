import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {previewTarget as t,checkProject,checkDeployment} from './preview-guards.mjs';
const root=path.join(os.homedir(),'Documents/PC-QA-Preview-20261017-c1');
const staging=path.join(os.homedir(),'Documents/PC-G2-Preview-20261017-b2');
const flag=process.argv[2];
if(!['--development-and-logs','--logs-only','--cleanup-owned-preview'].includes(flag))throw Error('EXPLICIT_FINISH_FLAG_REQUIRED');
const state=JSON.parse(await fs.readFile(path.join(root,'preview-lifecycle.json'),'utf8'));
assert.equal(state.deployments.length,1);assert.equal(state.deployments[0].id,'dpl_7Dj8oz17uniLebXsCZ6Rbz4hpAop');
function cli(args,input){const r=spawnSync('vercel',args,{cwd:staging,input,encoding:'utf8',timeout:45000,stdio:['pipe','pipe','pipe']});if(r.status!==0)throw Error('QA_VERCEL_CLI_FAILED_'+r.status);return r.stdout;}
function api(endpoint,method='GET',body){return JSON.parse(cli(['api',endpoint,'--method',method,'--scope',t.scope,'--raw',...(body?['--input','-']:[])],body?JSON.stringify(body):undefined));}
const project=()=>api('/v9/projects/'+t.project);
function invariant(p){checkProject(p);assert.equal(p.framework,'nextjs');assert.equal(p.nodeVersion,'24.x');assert.ok(p.rootDirectory==null||p.rootDirectory==='');assert.equal(p.targets.production.id,'dpl_3HyM9AWGDxtENLLQEqaVzsoWKUzo');}
const before=project();invariant(before);
if(flag==='--logs-only'){
 const records=cli(['logs',state.deployments[0].id,'--json','--since','2026-10-17T23:10:00Z','--limit','100','--scope',t.scope]).trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));
 assert.ok(records.length>=15);assert.ok(records.every(r=>r.deploymentId===state.deployments[0].id));
 assert.ok(records.every(r=>r.responseStatusCode<500));assert.ok(records.some(r=>r.responseStatusCode===400));assert.ok(records.some(r=>r.responseStatusCode===201));
 const result={at:new Date().toISOString(),ok:true,count:records.length,records:records.map(r=>Object.fromEntries(['timestamp','responseStatusCode','requestPath','requestMethod','deploymentId','level','source'].filter(k=>r[k]!==undefined).map(k=>[k,r[k]])))};
 await fs.writeFile(path.join(root,'preview-runtime-logs.json'),JSON.stringify(result,null,2)+'\n',{mode:0o600});console.log(JSON.stringify({ok:true,count:records.length,statuses:records.reduce((out,r)=>(out[r.responseStatusCode]=(out[r.responseStatusCode]??0)+1,out),{}),unexplained5xx:0}));
}else if(flag==='--development-and-logs'){
 const key='PC_G2_DEV_20261017_C1';
 assert.equal(api('/v10/projects/'+t.project+'/env').envs.filter(e=>e.key===key).length,0);
 let created=false;const result={at:new Date().toISOString(),developmentKey:key,scope:'development only'};
 try{
  const value='qa_'+randomBytes(24).toString('hex'),digest=createHash('sha256').update(value).digest('hex');
  cli(['env','add',key,'development','--yes','--project',t.project,'--scope',t.scope],value+'\n');created=true;
  const meta=api('/v10/projects/'+t.project+'/env').envs.filter(e=>e.key===key);assert.equal(meta.length,1);assert.deepEqual(meta[0].target,['development']);
  result.metadata={id:meta[0].id,key,type:meta[0].type,target:meta[0].target};
  const child=path.join(root,'dev-env-probe.mjs');
  await fs.writeFile(child,"import {createHash} from 'node:crypto';const value=process.env.PC_G2_DEV_20261017_C1;const expected=process.argv[2];if(expected==='absent'?value!==undefined:createHash('sha256').update(value??'').digest('hex')!==expected)process.exit(1);console.log(JSON.stringify({ok:true,present:value!==undefined}));\n",{mode:0o600});
  const probe=(expected)=>JSON.parse(cli(['env','run','--environment','development','--project',t.project,'--scope',t.scope,'--','node',child,expected]).trim());
  result.runtime=probe(digest);
  cli(['env','rm',key,'development','--yes','--project',t.project,'--scope',t.scope]);created=false;
  assert.equal(api('/v10/projects/'+t.project+'/env').envs.filter(e=>e.key===key).length,0);result.removedRuntime=probe('absent');
  const raw=cli(['logs',state.deployments[0].id,'--json','--since','2026-10-17T23:10:00Z','--limit','100','--scope',t.scope]);
  const records=raw.trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));
  result.logs={count:records.length,keys:[...new Set(records.flatMap(r=>Object.keys(r)))],records:records.map(r=>Object.fromEntries(['timestamp','statusCode','requestPath','requestMethod','deploymentId','level','source','requestId'].filter(k=>r[k]!==undefined).map(k=>[k,r[k]])))};
  invariant(project());result.ok=true;
  await fs.writeFile(path.join(root,'preview-development-and-logs.json'),JSON.stringify(result,null,2)+'\n',{mode:0o600});console.log(JSON.stringify(result));
 }finally{if(created)cli(['env','rm',key,'development','--yes','--project',t.project,'--scope',t.scope]);}
}else{
 const expectedHash='d1d2885c030ed49111e6f161a070ceed8a1d71ccc4528596871c73cc6ba332be';
 const hash=s=>createHash('sha256').update(s).digest('hex');
 const entries=Object.entries(before.protectionBypass??{}),owned=entries.filter(([s])=>hash(s)===expectedHash);
 assert.equal(owned.length,1);assert.equal(owned[0][1].scope,'automation-bypass');assert.equal(owned[0][1].createdAt,1792278412756);assert.equal(owned[0][1].createdBy,'IuCe8YehPZVLJcYXWkqLrWU3');
 api('/v1/projects/'+t.project+'/protection-bypass','PATCH',{revoke:{secret:owned[0][0],regenerate:false}});
 const after=project();invariant(after);assert.ok(!Object.keys(after.protectionBypass??{}).some(s=>hash(s)===expectedHash));
 const other=entries.filter(([s])=>hash(s)!==expectedHash).map(([s])=>hash(s)).sort();assert.deepEqual(Object.keys(after.protectionBypass??{}).map(hash).sort(),other);
 const d=checkDeployment(api('/v13/deployments/'+state.deployments[0].id));assert.equal(d.id,state.deployments[0].id);
 cli(['remove',d.id,'--yes','--scope',t.scope]);
 const removed=['dpl_4FnsmPSNqyMoaQuGPEtHtLq3YA7Y','dpl_urJeF1Vcsj6iSoXzKqDFtYGPG4bq',d.id];
 const remote=api('/v6/deployments?projectId='+t.project+'&limit=100');assert.ok(!remote.deployments.some(x=>removed.includes(x.uid??x.id)));
 const envs=api('/v10/projects/'+t.project+'/env').envs;assert.equal(envs.filter(e=>['PC_G2_DATABASE_URL','PC_G2_SECRET','PC_G2_DEV_20261017_C1'].includes(e.key)).length,0);
 invariant(project());
 const result={at:new Date().toISOString(),ok:true,removedDeploymentIds:removed,absentFromProjectDeploymentList:true,ownedAutomationTokenRevoked:true,otherTokensPreserved:true,ssoProtectionUnchanged:true,qaProjectEnvNamesAbsent:true,productionDeploymentUnchanged:true,projectFrameworkUnchanged:true,databaseCleanupStillRequired:true};
 await fs.writeFile(path.join(root,'preview-provider-cleanup.json'),JSON.stringify(result,null,2)+'\n',{mode:0o600});console.log(JSON.stringify(result));
}
