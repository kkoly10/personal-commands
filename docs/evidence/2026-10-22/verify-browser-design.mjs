// Read-only repository checks plus a documentary evidence report; no live writes.
import assert from 'node:assert/strict';
import {readFile,writeFile,access} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../../../',import.meta.url));
const read=relative=>readFile(path.join(root,relative),'utf8');
const json=async relative=>JSON.parse(await read(relative));
const outputPath='docs/evidence/2026-10-22/browser-design-verification.json';
const errors=[],counts={sourceHashes:0,historicalImports:0,routeAnchors:0,relativeLinks:0,ledgerWorkstreams:0};
const check=async(name,fn)=>{try{await fn();}catch(error){errors.push({check:name,message:error.message});}};
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',windowsHide:true});
const snapshot=await json('docs/evidence/2026-10-22/browser-source-snapshot.json');
const imports=await json('docs/evidence/2026-10-22/browser-planning-imports.json');
const manifest=await json('docs/evidence/2026-10-22/browser-endpoint-contract.json');
await check('frozen source hashes',async()=>{
  for(const entry of snapshot.files){const bytes=await readFile(path.join(root,entry.path));assert.equal(createHash('sha256').update(bytes).digest('hex'),entry.sha256,entry.path);counts.sourceHashes++;}
  assert.equal(git('diff',snapshot.source,'--','agent','shared','cloud','viewer').trim(),'','Runtime/source must stay unchanged.');
});
await check('retained historical imports',async()=>{
  for(const entry of imports.files){const bytes=await readFile(path.join(root,entry.path));assert.equal(createHash('sha256').update(bytes).digest('hex'),entry.sha256,entry.path);const original=execFileSync('git',['show',entry.source+':'+entry.path],{cwd:root,windowsHide:true});assert.equal(createHash('sha256').update(original).digest('hex'),entry.sha256,entry.path+' original Git bytes');counts.historicalImports++;}
});
await check('endpoint inventory source anchors and IDs',async()=>{
  assert.equal(manifest.reviewedSource,snapshot.source);
  const ids=new Set();
  for(const route of [...manifest.current.routes,...manifest.proposed.routes,...manifest.proposed.provider]){assert(!ids.has(route.id),'Duplicate endpoint ID '+route.id);ids.add(route.id);}
  for(const route of manifest.current.routes){assert.equal(route.status,'SOURCE_IMPLEMENTED');assert((await read(route.source)).includes(route.anchor),route.id+' anchor in '+route.source);counts.routeAnchors++;}
  assert((await read(manifest.current.localHttp.source)).includes(manifest.current.localHttp.sourceAnchor));
  assert.equal(manifest.current.localHttp.defaultPort,8790);
  assert.equal(manifest.current.localHttp.windowsInstalledListenerVerified,false);
  assert.equal(manifest.current.rewrites.browserRewriteCurrentlyPresent,false);
  assert(!JSON.parse(await read('cloud/connection/vercel.json')).rewrites.some(x=>x.source.startsWith('/browser/')));
});
await check('new tools and routes remain proposed',async()=>{
  assert.equal(manifest.proposed.implemented,false);
  for(const route of manifest.proposed.routes){assert.equal(route.implemented,false);assert.equal(route.status,'PROPOSED_NOT_IMPLEMENTED');}
  for(const route of manifest.proposed.provider)assert.equal(route.localIntegrationImplemented,false);
  const recon=await json('docs/evidence/2026-10-22/browser-recon.json');
  const proposed=[...manifest.proposed.modelTools,...manifest.proposed.uiOnlyTools];
  assert.equal(new Set(proposed).size,proposed.length);
  for(const device of recon.devices)for(const name of proposed)assert(!device.advertisedNames.includes(name),'Proposed tool already advertised: '+name);
  assert.equal(manifest.proposed.resource.registeredNow,false);
  assert.equal(manifest.proposed.media.sqlQueueFrames,false);
  assert.equal(manifest.proposed.media.nekoCanHost,false);
  assert.equal(manifest.proposed.lifecycle.resourceOrAccountProvisionedThisTurn,false);
});
await check('roadmap scope is additive and product status unchanged',async()=>{
  const ledger=await json('docs/ROADMAP-STATUS.json'),scope=await json('docs/SCOPE-CHANGE-REGISTER.json');
  const before=JSON.parse(git('show',snapshot.source+':docs/ROADMAP-STATUS.json'));
  const originalScope=JSON.parse(git('show',snapshot.source+':docs/SCOPE-CHANGE-REGISTER.json'));
  const record=scope.changes.find(x=>x.id==='SCOPE-032');assert(record);assert.equal(record.status,'DESIGN_REVIEWED_IMPLEMENTATION_PENDING');assert.deepEqual(record.displaces,[]);
  assert.equal(scope.changes.length,originalScope.changes.length+1);
  assert.deepEqual(scope.changes.slice(0,-1),originalScope.changes);
  assert.equal(ledger.features.length,before.features.length);
  for(const feature of ledger.features){if(feature.latestBrowserArchitecture){assert(record.workstreams.includes(feature.id));counts.ledgerWorkstreams++;delete feature.latestBrowserArchitecture;}}
  assert.equal(counts.ledgerWorkstreams,record.workstreams.length);
  delete ledger.browserArchitecture20261022;
  assert.deepEqual(ledger,before,'Only browser documentation references may be added to the ledger.');
});
await check('linked documents and files exist',async()=>{
  const docs=['START_HERE_FOR_CODEX.md','docs/BROWSER-RECON-AND-ARCHITECTURE-2026-10-22.md','docs/BROWSER-IMPLEMENTATION-CONTRACT-2026-10-22.md','docs/BROWSER-SERIAL-REVIEW-2026-10-22.md',...imports.files.filter(x=>x.path.endsWith('.md')).map(x=>x.path)];
  for(const doc of docs)for(const match of (await read(doc)).matchAll(/\[[^\]]*\]\(([^)]+)\)/g)){
    const link=match[1].split('#')[0];if(!link||/^[a-z][a-z0-9+.-]*:/i.test(link))continue;
    const target=path.resolve(root,path.dirname(doc),decodeURIComponent(link));
    assert(target.startsWith(root),'Link outside repository: '+doc+' '+link);
    if(target!==path.join(root,outputPath))await access(target);
    counts.relativeLinks++;
  }
});
await check('probe and existing baseline evidence',async()=>{
  const probe=await json('docs/evidence/2026-10-22/browser-route-probe.json');
  assert.equal(probe.source,snapshot.source);
  assert.equal(probe.liveProduction,false);assert.equal(probe.databaseCalls,0);
  assert.deepEqual(probe.observations.map(x=>x.status),[200,401,404,404]);
  const baseline=await json('docs/evidence/2026-10-22/browser-baselines.json');
  assert.equal(baseline.source,snapshot.source);
  assert.equal(baseline.ok,true);
  for(const result of baseline.results){assert.equal(result.exitCode,0);assert.equal(result.fail,0);assert.equal(result.tests,result.pass+result.skipped);await access(new URL('./'+result.log,import.meta.url));}
  counts.baselinePassed=baseline.results.reduce((n,x)=>n+x.pass,0);counts.baselineSkipped=baseline.results.reduce((n,x)=>n+x.skipped,0);
});
const report={at:new Date().toISOString(),reviewedSource:snapshot.source,kind:'documentary-and-existing-contract-verification',ok:errors.length===0,counts,errors,newBrowserOrMediaQualified:false,liveDigitalOceanTested:false};
await writeFile(path.join(root,outputPath),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report,null,2));
if(!report.ok)process.exitCode=1;
