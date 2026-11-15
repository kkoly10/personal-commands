import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import {createHash} from 'node:crypto';import vm from 'node:vm';
import {installerDownload} from '../public/setup/windows-release.mjs';
const manifest=JSON.parse(await fs.readFile(new URL('../public/setup/windows-development-release.json',import.meta.url),'utf8'));
const frozenA53='be9531485010af759883fe1c4b92973ab243ae5fcb1ce3abcb8898a146b05c1c'; // Independently frozen native Windows payload and Windows-compiled NSIS bytes, before web publication.
test('installed versioned 7c Windows installer retains the frozen native bytes',async()=>{
 const meta=JSON.parse(await fs.readFile(new URL('../public/setup/windows-development-release-7c4e5f6.json',import.meta.url),'utf8'));
 const release=installerDownload(meta),data=await fs.readFile(new URL('../public'+release.url,import.meta.url));
 assert.equal(meta.sourceCommit,'7c4e5f667a0931149bf35b226b175a013ea8e711');
 assert.equal(meta.payloadTreeDigest,'639dbe9866773851305a8d7db25fb84e3424bbc2f45e04f0fd474ed387a4d00d');
 assert.equal(data.length,24605333);assert.equal(meta.bytes,data.length);
 assert.equal(meta.sha256,'f42627f1c5d0b5ace8640e8f91bcd82f0a79ea0b8e546f0f1c1ee5405247f4a1');
 assert.equal(createHash('sha256').update(data).digest('hex'),meta.sha256);
 assert.equal(data.subarray(0,2).toString(),'MZ');assert.equal(data.subarray(data.readUInt32LE(0x3c),data.readUInt32LE(0x3c)+4).toString(),'PE\0\0');
 assert.equal(meta.publisherAuthenticated,false);assert.equal(meta.windows10Qualified,false);
});
test('previous recovery download stays immutable and is no longer selected',async()=>{
 const meta=JSON.parse(await fs.readFile(new URL('../public/setup/windows-recovery-20261025.json',import.meta.url),'utf8')),data=await fs.readFile(new URL('../public/setup/PersonalCommands-Recover-20261025-x64.exe',import.meta.url));
 assert.equal(data.length,80351);assert.equal(meta.bytes,data.length);assert.equal(createHash('sha256').update(data).digest('hex'),'629b0c23a2d6abaefb7b5859fba6d8c9bf947afd7d6cebd4a50c26b477d531e1');assert.equal(meta.sha256,'629b0c23a2d6abaefb7b5859fba6d8c9bf947afd7d6cebd4a50c26b477d531e1');assert.equal(meta.publisherAuthenticated,false);assert.match(meta.qualification,/live Windows 10 recovery pending/);
 const page=await fs.readFile(new URL('../public/download/windows/index.html',import.meta.url),'utf8');assert(!page.includes('href="/setup/'+meta.file+'"'));assert.match(page,/a verified Personal Commands installer through its independent update handoff/i);assert.match(page,new RegExp('Source '+manifest.sourceCommit.slice(0,12)));
});
test('v2 recovery download binds actual missing and partial payload qualification to exact executable bytes',async()=>{
 const meta=JSON.parse(await fs.readFile(new URL('../public/setup/windows-recovery-20261025-v2.json',import.meta.url),'utf8')),data=await fs.readFile(new URL('../public/setup/PersonalCommands-Recover-20261025-v2-x64.exe',import.meta.url));
 assert.equal(meta.schemaVersion,2);assert.equal(data.length,24879663);assert.equal(meta.bytes,data.length);assert.equal(createHash('sha256').update(data).digest('hex'),'5acb66ee269f116b68e115a8025f7dcf022092e3664adb1be0f5f4f1db3081cf');assert.equal(meta.sha256,'5acb66ee269f116b68e115a8025f7dcf022092e3664adb1be0f5f4f1db3081cf');assert.equal(meta.publisherAuthenticated,false);assert.match(meta.qualification,/live Windows 10 recovery pending/);assert.match(meta.qualification,/missing.*partial/);
 const page=await fs.readFile(new URL('../public/download/windows/index.html',import.meta.url),'utf8');assert(page.includes('href="/setup/'+meta.file+'"'));assert.match(page,/missing or incomplete/);assert.match(page,/24\.9 MB/);assert.doesNotMatch(page,/80 KB/);
});
test('selected executable matches its manifest and public page',async()=>{
 const release=installerDownload(manifest),bytes=await fs.readFile(new URL('../public'+release.url,import.meta.url));
 assert.equal(bytes.length,manifest.bytes);assert.equal(createHash('sha256').update(bytes).digest('hex'),manifest.sha256);
 assert.equal(bytes.subarray(0,2).toString(),'MZ');assert.equal(bytes.subarray(bytes.readUInt32LE(0x3c),bytes.readUInt32LE(0x3c)+4).toString(),'PE\0\0');
 const page=await fs.readFile(new URL('../public/download/windows/index.html',import.meta.url),'utf8');assert(page.includes('href="'+release.url+'"'));assert(page.includes(manifest.sha256));assert.match(page,/nonactivating stage-only check on Windows (?:10|11)/i);assert.match(page,/does not qualify a graphical installation, (?:a completed|a) Windows 10 installation, publisher signing, or automatic update delivery/i);assert.match(page,/connection\.pcdevice/);assert.match(page,/Enable Full Control/);assert.match(page,/leave the connection-file field blank/i);
});
test('the former a53 installer remains independently frozen for rollback',async()=>{
 const meta=JSON.parse(await fs.readFile(new URL('../public/setup/windows-development-release-a53ae0e.json',import.meta.url),'utf8'));
 const bytes=await fs.readFile(new URL('../public/setup/'+meta.file,import.meta.url));
 assert.equal(meta.sourceCommit,'a53ae0e5e3908fa91288a94591267b543f874961');assert.equal(meta.bytes,24657551);assert.equal(bytes.length,meta.bytes);
 assert.equal(meta.sha256,frozenA53);assert.equal(createHash('sha256').update(bytes).digest('hex'),frozenA53);
});
test('prior 6b development download remains byte-identical and unselected',async()=>{
 const meta=JSON.parse(await fs.readFile(new URL('../public/setup/windows-development-release-6b29614.json',import.meta.url),'utf8'));
 const file=await fs.readFile(new URL('../public/setup/'+meta.file,import.meta.url));
 assert.equal(meta.sourceCommit,'6b29614f481574f1095214d87040e1bfca54da8f');
 assert.equal(meta.bytes,24604627);assert.equal(file.length,meta.bytes);
 assert.equal(meta.sha256,'58c9993878e8858bfa55f91e96a5ef728c1ff0b69f391df41615c8e6132ce1de');
 assert.equal(createHash('sha256').update(file).digest('hex'),meta.sha256);
 assert.notEqual(manifest.file,meta.file);
});
test('previous immutable installer stays available unchanged but is not the default',async()=>{
 const priorBackground=await fs.readFile(new URL('../public/setup/PersonalCommands-Setup-b6785610806f-x64.exe',import.meta.url));assert.equal(priorBackground.length,24578936);assert.equal(createHash('sha256').update(priorBackground).digest('hex'),'71fa20385cddddf38097020afe7d682ad31092e05af6e9e3eaab8e46b610eef3');
 const priorFixed=await fs.readFile(new URL('../public/setup/PersonalCommands-Setup-2ef5d4386df4-x64.exe',import.meta.url));assert.equal(priorFixed.length,24576073);assert.equal(createHash('sha256').update(priorFixed).digest('hex'),'30599cfa800508b9aad926a0a6f42b656045f0f3e71db2fff972706a34694b3d');
 const prior=await fs.readFile(new URL('../public/setup/PersonalCommands-Setup-154ac1013530-x64.exe',import.meta.url));assert.equal(prior.length,24568697);assert.equal(createHash('sha256').update(prior).digest('hex'),'7594559b3c961d07c17b1f65aa5e671cda4dd9141e88b405555d1792f5453024');
 const previous=await fs.readFile(new URL('../public/setup/PersonalCommands-Setup-0622e00860d5-x64.exe',import.meta.url));assert.equal(previous.length,24495010);assert.equal(createHash('sha256').update(previous).digest('hex'),'901d6b3dfc232a6c3bb3de0dd210f5b065182a4b2e6cd3d96e8abef604609393');
 const oldFile='PersonalCommands-Setup-d2c4966916ef-x64.exe',bytes=await fs.readFile(new URL('../public/setup/'+oldFile,import.meta.url));
 assert.equal(bytes.length,24489029);assert.equal(createHash('sha256').update(bytes).digest('hex'),'0dd81b5fe3b24ba266ef830958b542d11fe67dca5389886c753b9098731ba69c');assert.notEqual(manifest.file,oldFile);
 const setup=await fs.readFile(new URL('../public/setup.html',import.meta.url),'utf8'),app=await fs.readFile(new URL('../public/app/app.mjs',import.meta.url),'utf8');assert.match(setup,/Enable Full Control/);assert.match(app,/Enable Full Control/);
});
test('manifest cannot select a different origin, traversal, mismatched source, missing type or falsely signed release',()=>{
 for(const patch of [{file:'https://other.invalid/x.exe'},{file:'../x.exe'},{sourceCommit:'a'.repeat(40)},{bytes:'24489029'},{bytes:0},{bytes:101*1024*1024},{sha256:'bad'},{publisherAuthenticated:true},{windows10Qualified:true},{channel:'stable'},{architecture:'arm64'},{schemaVersion:2}])assert.throws(()=>installerDownload({...manifest,...patch}));
 for(const key of ['schemaVersion','channel','file','sourceCommit','sha256','bytes','architecture','publisherAuthenticated','windows10Qualified']){const value={...manifest};delete value[key];assert.throws(()=>installerDownload(value),key);}
});
test('setup uses the declared immutable installer; it neither downloads the old bootstrap nor consumes an invitation',async()=>{
 const html=await fs.readFile(new URL('../public/setup.html',import.meta.url),'utf8'),source=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/^import .*;\r?\n/gm,'');
 const invite={url:'https://owned.invalid',invitation:'synthetic-invitation-'.repeat(3),platform:'win32',protocolVersion:1,expiresAt:Date.now()+60000};let now=Date.now(),late=false;const elements=new Map(),downloads=[],requests=[];
 for(const id of ['#download','#connection-file','#status','#steps','#title','#intro'])elements.set(id,{disabled:false,hidden:false,listeners:{},addEventListener(name,fn){this.listeners[name]=fn;}});
 const context={installerDownload,URL,Blob,TextEncoder,TextDecoder,Uint8Array,atob,Date:{now:()=>now},setTimeout(){},addEventListener(){},location:{hash:'#'+Buffer.from(JSON.stringify(invite)).toString('base64url'),origin:invite.url,pathname:'/setup.html'},history:{replaceState(){}},document:{querySelector:id=>elements.get(id),createElement:()=>({click(){downloads.push({url:this.href,file:this.download});}})},fetch:async(url,options)=>{requests.push({url,options});if(late)now=invite.expiresAt;return {ok:true,json:async()=>manifest};}};
 vm.runInNewContext(source,context);await elements.get('#download').listeners.click();assert.deepEqual(downloads,[{url:'/setup/'+manifest.file,file:manifest.file}]);assert.deepEqual(JSON.parse(JSON.stringify(requests)),[{url:'/setup/windows-development-release.json',options:{cache:'no-store'}}]);
 downloads.length=0;late=true;await elements.get('#download').listeners.click();assert.equal(downloads.length,0);assert.match(elements.get('#status').textContent,/expired/);assert.equal(elements.get('#download').disabled,true);
});
