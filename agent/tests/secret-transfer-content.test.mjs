import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {AgentRuntime} from '../src/runtime.mjs';
import {createMailTools} from '../src/tools/mail.mjs';
import {tempConfig} from './helpers.mjs';
import {assertSafeTransferBytes,assertSafeTransferFile,SENSITIVE_MAX_BYTES} from '../src/sensitive-material.mjs';
import {deflateRawSync,gzipSync} from 'node:zlib';
import {publicOutput} from '../src/output-boundary.mjs';
import {sanitizeAuditArgs} from '../src/audit.mjs';

const git=(cwd,...args)=>execFileSync('git',args,{cwd,encoding:'utf8'}).trim();
test('Git refuses a generated credential in an innocent filename before staging',async()=>{
 const config=await tempConfig(),repo=path.join(config.__root,'content-guard');
 await fs.mkdir(repo);git(repo,'init','-q');
 const canary='sb_secret_'+randomBytes(24).toString('hex');
 await fs.writeFile(path.join(repo,'notes.txt'),'token: '+canary+'\n');
 const agent=await new AgentRuntime(config).init();
 await assert.rejects(agent.call('git.add',{cwd:repo,paths:['notes.txt'],operationId:'content-stage-negative-01'}),e=>e.code==='SENSITIVE_MATERIAL_DENIED');
 assert.equal(git(repo,'diff','--cached','--name-only'),'');
});
test('Mail rejects a credential attachment before creating a composer',{skip:process.platform!=='darwin'},async()=>{
 const config=await tempConfig(),file=path.join(config.__root,'.env.production');
 await fs.writeFile(file,'NON_SECRET_PLACEHOLDER=example\n');
 let composers=0;
 const mail=createMailTools(config,{runScript:async()=>{composers++;}});
 await assert.rejects(mail.composeDraft({to:['qa@example.invalid'],attachments:[file]}),e=>e.code==='SENSITIVE_MATERIAL_DENIED');
 assert.equal(composers,0);
});
test('Git commit scans staged bytes rather than a sanitized working copy, including from a subdirectory',async()=>{
 const config=await tempConfig(),repo=path.join(config.__root,'index-guard');await fs.mkdir(repo);
 git(repo,'init','-q');git(repo,'config','user.name','QA');git(repo,'config','user.email','qa@example.invalid');
 await fs.mkdir(path.join(repo,'nested'));
 const file=path.join(repo,'nested/readme.txt');
 await fs.writeFile(file,'token='+'ghp_'+randomBytes(20).toString('hex'));git(repo,'add','--','nested/readme.txt');
 await fs.writeFile(file,'This working copy is safe.');
 const agent=await new AgentRuntime(config).init();
 await assert.rejects(agent.call('git.commit',{cwd:path.join(repo,'nested'),message:'unsafe index',operationId:'content-index-negative-01'}),e=>e.code==='SENSITIVE_MATERIAL_DENIED');
 assert.equal(git(repo,'diff','--cached','--name-only'),'nested/readme.txt');
});
test('credential cleanup by deleting an already tracked file is permitted',async()=>{
 const config=await tempConfig(),repo=path.join(config.__root,'deletion');await fs.mkdir(repo);git(repo,'init','-q');
 git(repo,'config','user.name','QA');git(repo,'config','user.email','qa@example.invalid');
 await fs.writeFile(path.join(repo,'.env'),'PLACEHOLDER_ONLY=example');git(repo,'add','.env');git(repo,'commit','-qm','old placeholder');
 await fs.unlink(path.join(repo,'.env'));
 const agent=await new AgentRuntime(config).init();
 await agent.call('git.add',{cwd:repo,paths:['.env'],operationId:'content-delete-stage-01'});
 await agent.call('git.commit',{cwd:repo,message:'remove old credential path',operationId:'content-delete-commit-01'});
 assert.equal(git(repo,'status','--porcelain'),'');
});
function zip(name,plain){
 const packed=deflateRawSync(plain),nameBytes=Buffer.from(name),local=Buffer.alloc(30),central=Buffer.alloc(46),end=Buffer.alloc(22);
 local.writeUInt32LE(0x04034b50);local.writeUInt16LE(8,8);local.writeUInt32LE(packed.length,18);local.writeUInt32LE(plain.length,22);local.writeUInt16LE(nameBytes.length,26);
 central.writeUInt32LE(0x02014b50);central.writeUInt16LE(8,10);central.writeUInt32LE(packed.length,20);central.writeUInt32LE(plain.length,24);central.writeUInt16LE(nameBytes.length,28);
 const body=Buffer.concat([local,nameBytes,packed]),directory=Buffer.concat([central,nameBytes]);
 end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(body.length,16);
 return Buffer.concat([body,directory,end]);
}
test('archive inspection finds renamed credentials, nested ZIPs, gzip and credential member names',()=>{
 const key=Buffer.from('sb_secret_'+randomBytes(24).toString('hex'));
 for(const bytes of [zip('ordinary.txt',key),zip('inner.zip',zip('a.txt',key)),gzipSync(key),zip('.env.production',Buffer.from('placeholder'))]){
  assert.throws(()=>assertSafeTransferBytes(bytes),e=>e.code==='SENSITIVE_MATERIAL_DENIED');
 }
 assert.doesNotThrow(()=>assertSafeTransferBytes(zip('README.txt',Buffer.from('ordinary archive')),{name:'bundle.zip'}));
 const empty=Buffer.alloc(22);empty.writeUInt32LE(0x06054b50);assert.doesNotThrow(()=>assertSafeTransferBytes(empty,{name:'empty.zip'}));
});
test('bounded archive inspection refuses corrupt, unsupported, encrypted and oversized material without leaking bytes',()=>{
 const packed=zip('readme.txt',Buffer.from('a'.repeat(20000)));packed.writeUInt32LE(SENSITIVE_MAX_BYTES+1,packed.length-22-46-'readme.txt'.length+24);
 for(const [bytes,name]of [[packed,'bomb.zip'],[Buffer.from('bad archive'),'bad.zip'],[Buffer.from('encrypted'),'a.7z'],[Buffer.alloc(SENSITIVE_MAX_BYTES+1),'large.bin']])
  assert.throws(()=>assertSafeTransferBytes(bytes,{name}),e=>e.code==='SENSITIVE_INSPECTION_UNAVAILABLE'&&!e.message.includes('encrypted'));
 const encrypted=zip('a.txt',Buffer.from('ok'));encrypted.writeUInt16LE(1,encrypted.length-22-46-5+8);
 assert.throws(()=>assertSafeTransferBytes(encrypted,{name:'locked.zip'}),e=>e.code==='SENSITIVE_INSPECTION_UNAVAILABLE');
});
test('renamed private keys, JSON credentials, recovery codes and UTF-16 credentials are detected; references remain usable',()=>{
 const secret=randomBytes(20).toString('hex');
 for(const body of ['-----BEGIN '+'PRIVATE KEY-----\nfixture',JSON.stringify({api_key:secret}),'recovery_code="'+secret+'"','sb_secret_'+secret]){
  assert.throws(()=>assertSafeTransferBytes(Buffer.from(body)),e=>e.code==='SENSITIVE_MATERIAL_DENIED');
  assert.throws(()=>assertSafeTransferBytes(Buffer.concat([Buffer.from([0xff,0xfe]),Buffer.from(body,'utf16le')])),e=>e.code==='SENSITIVE_MATERIAL_DENIED');
 }
 for(const body of ['API_KEY=replace-me','API_KEY=your_api_key_here','const apiKey = process.env.API_KEY;','password: "example_password_123"','ordinary README and source'])
  assert.doesNotThrow(()=>assertSafeTransferBytes(Buffer.from(body),{name:'.env.example'}));
});
test('Mail content/archive guard is before composer creation, while a safe attachment still works',{skip:process.platform!=='darwin'},async()=>{
 const config=await tempConfig(),file=path.join(config.__root,'document.zip');
 const canary=Buffer.from('sk_test_'+randomBytes(24).toString('hex'));
 await fs.writeFile(file,zip('notes.txt',canary));let calls=0;
 const mail=createMailTools(config,{runScript:async()=>{calls++;}});
 await assert.rejects(mail.composeDraft({to:['qa@example.invalid'],attachments:[file]}),e=>e.code==='SENSITIVE_MATERIAL_DENIED');
 assert.equal(calls,0);
 await fs.writeFile(file,zip('notes.txt',Buffer.from('safe portfolio notes')));
 assert.equal((await mail.composeDraft({to:['qa@example.invalid'],attachments:[file]})).attachmentCount,1);assert.equal(calls,1);
});
test('file scanner does not follow links or block on FIFOs',{skip:process.platform==='win32'},async()=>{
 const config=await tempConfig(),file=path.join(config.__root,'source.txt'),link=path.join(config.__root,'alias.txt');
 await fs.writeFile(file,'safe');await fs.symlink(file,link);
 await assert.rejects(assertSafeTransferFile(link),e=>e.code==='SENSITIVE_INSPECTION_UNAVAILABLE');
 if(process.platform!=='win32'){
  const fifo=path.join(config.__root,'pipe');execFileSync('mkfifo',[fifo]);
  await assert.rejects(assertSafeTransferFile(fifo),e=>e.code==='SENSITIVE_INSPECTION_UNAVAILABLE');
 }
});
test('database URL credentials are refused while password placeholders and publishable JWTs remain usable',()=>{
 const password=randomBytes(20).toString('hex');
 assert.throws(()=>assertSafeTransferBytes(Buffer.from('DATABASE_URL=postgresql://qa:'+password+'@database.invalid/postgres')),e=>e.code==='SENSITIVE_MATERIAL_DENIED');
 assert.doesNotThrow(()=>assertSafeTransferBytes(Buffer.from('DATABASE_URL=postgresql://qa:YOUR_PASSWORD@database.invalid/postgres')));
 const part=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
 const token=role=>[part({alg:'HS256',typ:'JWT'}),part({role,iss:'supabase',ref:'qa_fixture_project'}),randomBytes(20).toString('base64url')].join('.');
 assert.doesNotThrow(()=>assertSafeTransferBytes(Buffer.from(token('anon'))));
 assert.throws(()=>assertSafeTransferBytes(Buffer.from(token('service_role'))),e=>e.code==='SENSITIVE_MATERIAL_DENIED');
});
test('model output redacts database passwords, quoted credential assignments and recovery-code fields',()=>{
 const canary=randomBytes(24).toString('hex');
 const source={rendered:'postgresql://qa:'+canary+'@database.invalid/postgres\n'+JSON.stringify({api_key:canary,recovery_code:canary}),database_url:'postgresql://qa:'+canary+'@database.invalid/postgres',recovery_codes:[canary]};
 assert.equal(JSON.stringify(publicOutput(source)).includes(canary),false);
 assert.equal(JSON.stringify(sanitizeAuditArgs('qa.fixture',source)).includes(canary),false);
});
test('output redaction covers credential header formats and hyphenated structured field names',()=>{
 const canary=randomBytes(24).toString('hex');
 for(const source of [{rendered:'Authorization: Bearer '+canary},{rendered:'Set-Cookie: session='+canary+'; Secure'},{'access-token':canary,'recovery-codes':[canary],token:canary,secret:canary},{rendered:'-----BEGIN '+'ENCRYPTED PRIVATE KEY-----\n'+canary+'\n-----END '+'ENCRYPTED PRIVATE KEY-----'}])
  assert.equal(JSON.stringify(publicOutput(source)).includes(canary),false);
});
test('content guard permits source credential generators and references while still rejecting inline credentials',()=>{
 for(const name of ['setup.mjs','app.ts','service.py','client.swift'])
  assert.doesNotThrow(()=>assertSafeTransferBytes(Buffer.from("const password=randomBytes(32).toString('hex'); const apiKey=myConfiguredKey123;"),{name}));
 const value=randomBytes(20).toString('hex');
 assert.throws(()=>assertSafeTransferBytes(Buffer.from('const apiKey="'+value+'";'),{name:'app.mjs'}),e=>e.code==='SENSITIVE_MATERIAL_DENIED');
 assert.throws(()=>assertSafeTransferBytes(Buffer.from('API_KEY='+value),{name:'report.txt'}),e=>e.code==='SENSITIVE_MATERIAL_DENIED');
});

test('Markdown generator examples are allowed without allowing quoted or env-style credential literals',()=>{
 assert.doesNotThrow(()=>assertSafeTransferBytes(Buffer.from("Example: `password=randomBytes(32).toString('hex')`"),{name:'README.md'}));
 const value=randomBytes(20).toString('hex');
 for(const text of ['API_KEY='+value,'Example: password="'+value+'"'])
  assert.throws(()=>assertSafeTransferBytes(Buffer.from(text),{name:'README.md'}),e=>e.code==='SENSITIVE_MATERIAL_DENIED');
});
