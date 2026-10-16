import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import {execFileSync} from 'node:child_process';
import {tempConfig} from './helpers.mjs';import {AgentRuntime} from '../src/runtime.mjs';import {authorize} from '../src/policy.mjs';import {validateZip} from '../src/zip-validation.mjs';
test('recursive search/list cannot expose protected descendants; copy/move/trash parent denied',async()=>{
 const c=await tempConfig();await fs.writeFile(path.join(c.stateDir,'private.txt'),'local-marker');const r=await new AgentRuntime(c).init();
 assert.equal((await r.call('filesystem.search',{path:c.__root,pattern:'local-marker',includeGenerated:true})).resultCount,0);
 assert.equal((await r.call('filesystem.list',{path:c.__root,depth:3})).entries.some(x=>x.path.includes('.state')),false);
 for(const n of ['copy','move'])await assert.rejects(r.call('filesystem.'+n,{source:c.__root,destination:c.__root+'-copy'}),e=>e.code==='PATH_PROTECTED');
 await assert.rejects(r.call('filesystem.trash',{path:c.__root}),e=>e.code===(process.platform==='darwin'?'PATH_PROTECTED':'PLATFORM_PROVIDER_NOT_IMPLEMENTED')); // Native Trash scope checked on macOS; absent providers must not execute elsewhere.
});
test('dangerous menu items and full-mode coordinate override fail policy',async()=>{
 const c=await tempConfig({enableUiAutomation:true});await assert.rejects(authorize(c,{sideEffect:true,capability:'ui'},{expectedApp:'Safari',item:'Delete'}),e=>e.code==='FULL_MODE_REQUIRED');
 await assert.rejects(authorize({...c,mode:'full'},{sideEffect:true,capability:'ui',coordinate:true},{expectedApp:'Safari'}),e=>e.code==='COORDINATE_CLICK_DISABLED');
});
test('ZIP traversal and symlinks denied before extraction',async(t)=>{
 if(process.platform!=='darwin')return t.skip('uses macOS python3');const c=await tempConfig();const archive=path.join(c.__root,'bad.zip');
 execFileSync('/usr/bin/python3',['-c',"import zipfile,sys; z=zipfile.ZipFile(sys.argv[1],'w'); z.writestr('../escape.txt','bad'); z.close()",archive]);
 await assert.rejects(validateZip(archive,path.join(c.__root,'extract'),c),e=>e.code==='ARCHIVE_UNSAFE');
});
test('failed duplicate reservation does not poison completed replay',async()=>{
 const c=await tempConfig();const r=await new AgentRuntime(c).init();const a={path:path.join(c.__root,'file'),content:'x',operationId:'duplicate-regression'};await r.call('filesystem.write',a);
 await assert.rejects(r.call('filesystem.write',{...a,content:'different'}),e=>e.code==='IDEMPOTENCY_CONFLICT');assert.equal((await r.call('filesystem.write',a)).idempotentReplay,true);
});
test('kill switch terminates already running processes',async()=>{
 const c=await tempConfig();const r=await new AgentRuntime(c).init();const p=await r.call('process.start',{executable:'node',args:['-e','setInterval(()=>{},1000)'],cwd:c.__root});
 await fs.writeFile(c.killSwitchFile,'on');await new Promise(resolve=>setTimeout(resolve,350));assert.notEqual(r.processManager.get(p.sessionId).status,'running');r.close();
});
import {DownloadManager} from '../src/download-manager.mjs';
test('download replies omit signed query; redirects cannot downgrade HTTPS',async()=>{
 const c=await tempConfig({quarantineDownloads:false});let requests=0;const d=new DownloadManager(c,{fetchImpl:async()=>{requests++;return new Response(null,{status:302,headers:{location:'http://example.invalid/b'}})}});
 const r=await d.start({url:'https://example.invalid/a?private=local-only-marker',destination:path.join(c.__root,'x')});assert.equal(r.url,'https://example.invalid/a');
 await new Promise(resolve=>setTimeout(resolve,100));const s=await d.status({id:r.id});assert.equal(s.status,'failed');assert.equal(requests,1);assert.equal(JSON.stringify(s).includes('local-only-marker'),false);
 await assert.rejects(d.status({id:'../audit'}),e=>e.code==='DOWNLOAD_ID_INVALID');
});
test('old destination cannot be misreported as recovered interrupted download',async()=>{
 const c=await tempConfig();const dir=path.join(c.stateDir,'downloads');await fs.mkdir(dir);const id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',destination=path.join(c.__root,'old');await fs.writeFile(destination,'old');
 await fs.writeFile(path.join(dir,id+'.json'),JSON.stringify({id,destination,url:'https://example.invalid/a',status:'running',sessionId:'dead'}));const d=new DownloadManager(c);assert.equal((await d.status({id})).status,'interrupted');
});
test('unterminated process output stays bounded',async()=>{
 const c=await tempConfig({maxToolOutputBytes:65536});const r=await new AgentRuntime(c).init();const p=await r.call('process.exec',{cwd:c.__root,executable:'node',args:['-e','process.stdout.write("x".repeat(1000000))']});assert.ok(p.rendered.length<65536);assert.ok(r.processManager.get(p.sessionId).lines.reduce((n,l)=>n+l.text.length,0)<=65536);r.close();
});
import {copyAppWithRollback} from '../src/tools/app-management.mjs';
import {createExtendedSystemTools} from '../src/tools/system-extended.mjs';
test('failed assessment restores disposable existing bundle on Mac filesystem',async(t)=>{
 if(process.platform!=='darwin')return t.skip('macOS integration');const c=await tempConfig();const source=path.join(c.__root,'source.app'),destination=path.join(c.__root,'destination.app');await fs.mkdir(source);await fs.mkdir(destination);await fs.writeFile(path.join(source,'new.txt'),'new');await fs.writeFile(path.join(destination,'old.txt'),'old');
 await assert.rejects(copyAppWithRollback(source,destination,c),e=>e.code==='APP_SIGNATURE_REJECTED');assert.equal(await fs.readFile(path.join(destination,'old.txt'),'utf8'),'old');assert.equal(await fs.stat(path.join(destination,'new.txt')).catch(()=>null),null);
});
test('single-file archive preserves basename',async(t)=>{
 if(process.platform!=='darwin')return t.skip('macOS integration');const c=await tempConfig();const tools=createExtendedSystemTools(c),source=path.join(c.__root,'a.txt'),archive=path.join(c.__root,'a.zip'),destination=path.join(c.__root,'unpacked');await fs.writeFile(source,'ok');await tools.compress({source,destination:archive});await tools.extract({source:archive,destination});assert.equal(await fs.readFile(path.join(destination,'a.txt'),'utf8'),'ok');
});
