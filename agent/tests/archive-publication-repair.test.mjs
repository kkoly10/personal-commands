import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import {randomUUID,createHash} from 'node:crypto';import {execFileSync} from 'node:child_process';
import {tempConfig} from './helpers.mjs';import {publishArchive} from '../src/archive-publication.mjs';import {createExtendedSystemTools} from '../src/tools/system-extended.mjs';
import {pathDigest} from '../src/path-digest.mjs';
async function fixture(t){const c=await tempConfig({mode:'full'});t.after(async()=>{if(process.env.PC_REPAIR_EVIDENCE)await fs.cp(c.__root,path.join(process.env.PC_REPAIR_EVIDENCE,'archive-'+randomUUID()),{recursive:true});await fs.rm(c.__root,{recursive:true,force:true});});return c;}
test('archive file sourceSha256 describes the actual captured bytes, separately from the path manifest',async t=>{
 const c=await fixture(t),source=path.join(c.__root,'owned.zip'),destination=path.join(c.__root,'extracted'),bytes=Buffer.from('owned binary archive fixture\0\xff');await fs.writeFile(source,bytes);
 const expected=createHash('sha256').update(bytes).digest('hex'),manifest=await pathDigest(source);
 const result=await publishArchive(c,{source,destination},'extract',async(captured,stage)=>{assert.deepEqual(await fs.readFile(captured),bytes);await fs.mkdir(stage);await fs.writeFile(path.join(stage,'owned'),'output');});
 assert.equal(result.sourceSha256,expected);assert.equal(result.sourceDigest,manifest.sha256);assert.equal(result.sourceDigestKind,'PATH_MANIFEST_SHA256');assert.equal(result.outputDigestKind,'PATH_MANIFEST_SHA256');assert.notEqual(expected,manifest.sha256);assert.equal(await fs.readFile(path.join(destination,'owned'),'utf8'),'output');
});
test('directory archive input identifies its tree digest without mislabelling it as a raw-file SHA',async t=>{
 const c=await fixture(t),source=path.join(c.__root,'tree'),destination=path.join(c.__root,'owned.zip');await fs.mkdir(source);await fs.writeFile(path.join(source,'Québec.txt'),'owned 🧪');const manifest=await pathDigest(source);
 const result=await publishArchive(c,{source,destination},'compress',async(_captured,stage)=>fs.writeFile(stage,'owned output'));
 assert.equal(result.sourceSha256,undefined);assert.equal(result.sourceDigest,manifest.sha256);assert.equal(result.sourceDigestKind,'PATH_MANIFEST_SHA256');assert.equal(result.verified,true);
});
test('CAP-05 failed archive creation leaves existing output byte-for-byte intact',async t=>{
 const c=await fixture(t),source=path.join(c.__root,'source'),destination=path.join(c.__root,'output.zip');await fs.writeFile(source,'source');await fs.writeFile(destination,'original archive');
 await assert.rejects(publishArchive(c,{source,destination,overwrite:true},'compress',async(_source,stage)=>{await fs.writeFile(stage,'partial');throw Error('injected worker failure');}),/injected worker failure/);assert.equal(await fs.readFile(destination,'utf8'),'original archive');assert.equal(await fs.readFile(source,'utf8'),'source');assert.deepEqual(await fs.readdir(path.join(c.stateDir,'archives')),[]);
});
test('CAP-05 a creation failure before publication never creates a destination',async t=>{
 const c=await fixture(t),source=path.join(c.__root,'source'),destination=path.join(c.__root,'output.zip');await fs.writeFile(source,'source');let called=false;
 await assert.rejects(publishArchive(c,{source,destination},'compress',async()=>{called=true;throw Error('controlled no publication');}),/controlled no publication/);assert.equal(called,true);assert.equal(await fs.stat(destination).catch(()=>null),null);
});
test('CAP-05 archive publication rejects replacing its own input or writing inside the captured source tree',async t=>{
 const c=await fixture(t),source=path.join(c.__root,'tree');await fs.mkdir(source);await fs.writeFile(path.join(source,'original'),'keep');let calls=0;
 for(const destination of [source,path.join(source,'nested.zip')])await assert.rejects(publishArchive(c,{source,destination,overwrite:true},'compress',async(_source,stage)=>{calls++;await fs.writeFile(stage,'generated owned fixture');}),{code:'ARCHIVE_DESTINATION_INSIDE_SOURCE'});
 assert.equal(calls,0);assert.equal(await fs.readFile(path.join(source,'original'),'utf8'),'keep');assert.deepEqual(await fs.readdir(source),['original']);
});
test('CAP-05 real Mac ZIP generation/extraction verifies Unicode, hidden bytes and preserved unrelated output',{skip:process.platform!=='darwin'},async t=>{
 const c=await fixture(t),tools=createExtendedSystemTools(c),source=path.join(c.__root,'bundle'),zip=path.join(c.__root,'owned.zip'),destination=path.join(c.__root,'extracted');await fs.mkdir(source);await fs.writeFile(path.join(source,'Québec.txt'),'Cotonou 🧪');await fs.writeFile(path.join(source,'.hidden'),'owned hidden');await fs.mkdir(destination);await fs.writeFile(path.join(destination,'unrelated'),'retain');
 const made=await tools.compress({source,destination:zip});assert.equal(made.verified,true);const read=JSON.parse(execFileSync('/usr/bin/python3',['-c','import zipfile,json,sys;z=zipfile.ZipFile(sys.argv[1]);print(json.dumps({"unicode":z.read("bundle/Québec.txt").decode(),"hidden":z.read("bundle/.hidden").decode(),"crc":z.testzip()}))',zip],{encoding:'utf8'}));assert.equal(read.unicode,'Cotonou 🧪');assert.equal(read.hidden,'owned hidden');assert.equal(read.crc,null);
 const unpacked=await tools.extract({source:zip,destination,overwrite:true});assert.equal(unpacked.verified,true);assert.equal(await fs.readFile(path.join(destination,'bundle','Québec.txt'),'utf8'),'Cotonou 🧪');assert.equal(await fs.readFile(path.join(destination,'unrelated'),'utf8'),'retain');
});
