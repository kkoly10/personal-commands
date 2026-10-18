import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import * as z from 'zod/v4';
import {AgentRuntime} from '../src/runtime.mjs';
import {RemoteSessionManager} from '../src/remote/session-manager.mjs';
import {tempConfig} from '../tests/helpers.mjs';

// Architectural compatibility observations, not live execution or a release
// certification. All UI/volume handlers are mocked; no cloud or human secrets.
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8',timeout:10000}).trim();
const files=git(['ls-files']).split('\n');
const sources=files.filter(p=>/^agent\/(src|apps)\/.+\.mjs$/.test(p));
const graph=[];
for(const file of sources){
 const text=await fs.readFile(path.join(root,file),'utf8');
 const imports=[...text.matchAll(/(?:from\s+|import\s*)['"]([^'"]+)['"]/g)].map(x=>x[1]);
 graph.push({file,sha256:createHash('sha256').update(text).digest('hex'),imports,
  directChildProcess:imports.includes('node:child_process'),
  nativeBridge:imports.some(x=>x.endsWith('native-ui.mjs')),
  definedClasses:[...text.matchAll(/export\s+class\s+(\w+)/g)].map(x=>x[1])});
}
const findings=[];
const pending=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {resolve,promise};};

// Same state directory does not cause resource arbiters to share ownership.
{
 const c=await tempConfig({mode:'full',enableUiAutomation:true});
 const a=await new AgentRuntime(c).init(),b=await new AgentRuntime(c).init();
 const release=pending();let active=0,maxActive=0;
 const handler=async()=>{active++;maxActive=Math.max(active,maxActive);await release.promise;active--;return {fixtureOnly:true};};
 a.registry.get('ui.click_element').handler=handler;b.registry.get('ui.click_element').handler=handler;
 let first,second;
 try{
  first=a.call('ui.click_element',{expectedApp:'Fixture App',name:'Fixture Button'},{clientId:'client-a'});
  second=b.call('ui.click_element',{expectedApp:'Fixture App',name:'Fixture Button'},{clientId:'client-b'});
  // Capture rejections immediately; polling stays bounded and never launches UI.
  const both=Promise.allSettled([first,second]);
  for(let i=0;i<100&&maxActive<2;i++)await new Promise(r=>setTimeout(r,5));
  release.resolve();const results=await both;
  findings.push({id:'AF-01',type:'ARCHITECTURAL_INTEGRATION_GAP',title:'One authority per device is not enforced by the per-process factory',
   observed:{runtimeObjects:2,sameStateDirectory:true,maxSimultaneousForegroundHandlers:maxActive,completed:results.filter(x=>x.status==='fulfilled').length,realUiActions:0},
   conclusion:'The per-runtime coordinator works within one instance, not across HTTP/stdio services or separately started runtimes. Use one device daemon or a shared authority before supporting multiple entrypoints concurrently.',
   sources:['agent/src/factory.mjs:5-12','agent/apps/mcp-http/src/index.mjs:9-18','agent/apps/mcp-stdio/src/index.mjs:1-6','agent/src/runtime.mjs:15-32']});
 }finally{release.resolve();await Promise.allSettled([first,second].filter(Boolean));a.close();b.close();await fs.rm(c.__root,{recursive:true,force:true});}
}

// Core boundary does not reuse the registry input schema for non-MCP callers.
{
 const c=await tempConfig({mode:'developer'});const r=await new AgentRuntime(c).init();let count=0;
 try{
  const tool=r.registry.get('system.set_volume');
  tool.handler=async()=>{count++;return {fixtureOnly:true};};
  const invalid={percent:'not-a-number'};
  const schemaRejected=!z.fromJSONSchema(tool.inputSchema).safeParse(invalid).success;
  let directAllowed=false;try{await r.call('system.set_volume',invalid);directAllowed=true;}catch{}
  findings.push({id:'AF-02',type:'ARCHITECTURAL_INTEGRATION_GAP',title:'Input schema validation lives in the MCP adapter rather than the common service boundary',
   observed:{schemaRejected,directRuntimeAllowed:directAllowed,mockedHandlers:count,realVolumeChanges:0},
   conclusion:'MCP validation is useful and must be retained; new human/PWA/scheduler adapters must share core validation rather than duplicate it or rely on transport-specific checks.',
   sources:['agent/src/mcp-server.mjs:24-36','agent/src/runtime.mjs:54-105','agent/src/registry.mjs:51']});
 }finally{r.close();await fs.rm(c.__root,{recursive:true,force:true});}
}

// A protocol draft exists, but internal session shape is not its wire shape.
{
 const manager=new RemoteSessionManager();const pairing=manager.createPairing({mode:'HUMAN_WITH_AI'});
 const session=await manager.redeemPairing({pairingToken:pairing.pairingToken});
 const internal=manager.getSession({sessionId:session.sessionId,sessionCredential:session.sessionCredential});
 const schema=JSON.parse(await fs.readFile(path.join(root,'shared/protocol/session.schema.json'),'utf8'));
 const check=z.fromJSONSchema(schema).safeParse(internal);
 findings.push({id:'AF-03',type:'UNBUILT_PROTOCOL_ADAPTER',title:'Shared wire schema and internal session object need an explicit adapter',
  observed:{internalObjectDirectlyConforms:check.success,missingRequiredFields:schema.required.filter(k=>!Object.hasOwn(internal,k)),sessionSecretsPrinted:false},
  conclusion:'This does not prove a shipped viewer is broken: no viewer is shipped. Add a versioned serializer/validator and contract tests before a PWA or another native client depends on the schema.',
  sources:['shared/protocol/session.schema.json:6-36','agent/src/remote/session-manager.mjs']});
}
const topology={viewerFiles:files.filter(p=>p.startsWith('viewer/')),cloudFiles:files.filter(p=>p.startsWith('cloud/')),
 sharedProtocols:files.filter(p=>p.startsWith('shared/protocol/')),
 coreModules:sources.length,
 runtimeImportsMcp:graph.find(x=>x.file==='agent/src/runtime.mjs').imports.some(x=>x.includes('modelcontextprotocol')),
 directExecutionModuleCount:graph.filter(x=>x.directChildProcess).length,
 note:'Static import scan is an inventory, not proof of runtime reachability or a complete security audit.'};
const report={schemaVersion:1,at:new Date().toISOString(),sourceCommit:git(['rev-parse','HEAD']),
 scope:'Architectural dependency review of the full current roadmap; source inspection plus three mocked compatibility probes. Not a line-by-line implementation certification.',
 topology,findings,graph};
await fs.writeFile(path.join(root,'docs/evidence/2026-10-15/architecture-fit-observations.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({topology,observations:findings.map(x=>({id:x.id,title:x.title,observed:x.observed})),runtimeChanged:false},null,2));
