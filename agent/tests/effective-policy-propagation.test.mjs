import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFile as execFileCallback} from 'node:child_process';
import {promisify} from 'node:util';
import {tempConfig} from './helpers.mjs';
import {createFilesystemTools} from '../src/tools/filesystem.mjs';
import {createProcessTools} from '../src/tools/process.mjs';
import {createShellTools} from '../src/tools/shell.mjs';
import {createTerminalTools} from '../src/tools/terminal.mjs';
import {createGitTools} from '../src/tools/git.mjs';
import {SearchManager} from '../src/search-manager.mjs';
import {AgentRuntime} from '../src/runtime.mjs';
const execFile=promisify(execFileCallback);

// Disposable, private handler contexts model the runtime's resolved policy.
// No real owner preference or installed authorization state is changed.
async function fixture(t){
  const base=await tempConfig({mode:'full'});
  t.after(()=>fs.rm(base.__root,{recursive:true,force:true}));
  const startup=path.join(base.__root,'startup'),selected=path.join(base.__root,'selected');
  await fs.mkdir(startup);await fs.mkdir(selected);
  const config={...base,allowedRoots:[startup]};
  const effectiveConfig={...config,allowedRoots:[selected]};
  return {config,startup,selected,context:{effectiveConfig,ownerClientId:'fixture-owner',actorKind:'ai'}};
}
const manager={async exec({executable,args,cwd}){
  const {stdout,stderr}=await execFile(executable,args,{cwd,encoding:'utf8',timeout:15000});
  return {exitCode:0,output:stdout.trim(),rendered:stdout.split(/\r?\n/).filter(Boolean).map(s=>'[stdout] '+s).join('\n'),stdout,stderr,outputComplete:true,truncated:false};
}};

test('filesystem operations use the runtime-selected scope instead of stale startup scope',async t=>{
  const {config,selected,context}=await fixture(t),tools=createFilesystemTools(config);
  const file=path.join(selected,'fixture.txt');
  await tools.write({path:file,content:'one'},context);
  await tools.append({path:file,content:' two'},context);
  await tools.replaceExact({path:file,oldText:'one',newText:'three',expectedOccurrences:1},context);
  assert.equal(await fs.readFile(file,'utf8'),'three two');
  assert.equal((await tools.read({path:file},context)).content,'three two');
  assert.equal((await tools.info({path:file},context)).type,'file');
  assert.ok((await tools.list({path:selected},context)).entries.some(e=>e.path===file));
  assert.equal((await tools.readMultiple({paths:[file]},context)).files[0].ok,true);
  const copy=path.join(selected,'copy.txt'),moved=path.join(selected,'moved.txt');
  await tools.copy({source:file,destination:copy},context);
  await tools.move({source:copy,destination:moved},context);
  assert.equal(await fs.readFile(moved,'utf8'),'three two');
  await tools.mkdir({path:path.join(selected,'child')},context);
  assert.ok((await fs.stat(path.join(selected,'child'))).isDirectory());
});

test('narrower resolved scope and protected roots still win at handler dispatch',async t=>{
  const {config,startup,selected,context}=await fixture(t),tools=createFilesystemTools(config);
  const stale=path.join(startup,'outside.txt');await fs.writeFile(stale,'fixture');
  await assert.rejects(tools.read({path:stale},context),{code:'PATH_OUTSIDE_ROOT'});
  const privateDir=path.join(selected,'private');await fs.mkdir(privateDir);
  const privateFile=path.join(privateDir,'fixture.txt');await fs.writeFile(privateFile,'fixture');
  const protectedContext={...context,effectiveConfig:{...context.effectiveConfig,protectedRoots:[...config.protectedRoots,privateDir]}};
  await assert.rejects(tools.read({path:privateFile},protectedContext),{code:'PATH_PROTECTED'});
});

test('public arguments cannot invent the private effective-policy context',async t=>{
  const {config,selected,context}=await fixture(t),tools=createFilesystemTools(config);
  const file=path.join(selected,'not-created.txt');
  await assert.rejects(tools.write({path:file,content:'no',effectiveConfig:context.effectiveConfig}),{code:'PATH_OUTSIDE_ROOT'});
  assert.equal(await fs.stat(file).catch(()=>null),null);
});

test('process execution honors the resolved working directory and verifies a real effect',async t=>{
  const {config,selected,context}=await fixture(t),tools=createProcessTools(config,manager);
  await tools.exec({cwd:selected,executable:process.execPath,args:['-e',"require('node:fs').writeFileSync('process-effect.txt','verified')"]},context);
  assert.equal(await fs.readFile(path.join(selected,'process-effect.txt'),'utf8'),'verified');
});

test('shell and terminal execution receive the already-resolved runtime policy',async t=>{
  const {config,selected,context}=await fixture(t);
  const command=process.platform==='win32'?'[Console]::WriteLine((Get-Location).Path)':'pwd';
  for(const tools of [createShellTools(config,manager),createTerminalTools(config,manager)]){
    const result=await tools.exec({command,cwd:selected},context);
    assert.equal(result.exitCode,0);assert.equal(result.output,selected);
  }
});

test('terminal start uses the resolved scope without starting an unrelated real shell',async t=>{
  const {config,selected,context}=await fixture(t),calls=[];
  const tools=createTerminalTools(config,{start:a=>{calls.push(a);return {sessionId:'owned-fixture'};},input:()=>{}});
  await tools.start({cwd:selected},context);
  assert.equal(calls.length,1);assert.equal(calls[0].cwd,selected);
});

test('visible Mac Terminal consumes its private context without a ReferenceError',{skip:process.platform!=='darwin'},async t=>{
  const {config,selected,context}=await fixture(t),marker='PC_TERMINAL_fixture123__';
  const tools=createTerminalTools(config,manager,{createMarker:()=>marker,wait:async()=>{},appRunner:async(_exe,args)=>{
    const script=args.at(-1);
    if(script.includes('get count of windows'))return {stdout:'1'};
    if(script.includes('do script'))return {stdout:'tab 1 of window id 77'};
    if(script.includes('get contents'))return {stdout:marker+':0'};
    throw Error('Unexpected fixture command');
  }});
  const result=await tools.appRun({cwd:selected,command:'true'},context);
  assert.equal(result.executionVerified,true);assert.equal(result.cwd,selected);
});

test('Git validates the repository against the resolved scope, retaining target checks',async t=>{
  const {config,selected,context}=await fixture(t);
  await execFile('git',['init','--quiet'],{cwd:selected});
  const result=await createGitTools(config,manager).status({cwd:selected},context);
  assert.equal(result.exitCode,0);assert.equal(result.cwd,selected);
});

test('search worker receives the same resolved roots as its parent',async t=>{
  const {config,selected,context}=await fixture(t),searches=new SearchManager(config);
  t.after(()=>searches.close());
  await fs.writeFile(path.join(selected,'search.txt'),'owned-propagation-fixture');
  const result=await searches.search({path:selected,pattern:'owned-propagation-fixture',mode:'content',maxResults:10},context);
  assert.equal(result.status,'completed');assert.equal(result.resultCount,1);
});

test('runtime schemas reject caller-supplied effective permissions before any effect',async t=>{
  const {config,selected,context}=await fixture(t),runtime=await new AgentRuntime(config).init();
  t.after(()=>runtime.close());
  await assert.rejects(runtime.call('filesystem.write',{path:path.join(selected,'forged.txt'),content:'no',effectiveConfig:context.effectiveConfig}),{code:'INVALID_ARGUMENT'});
  assert.equal(await fs.stat(path.join(selected,'forged.txt')).catch(()=>null),null);
});
