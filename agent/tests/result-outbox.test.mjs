import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {DeviceResultOutbox} from '../src/devices/result-outbox.mjs';

test('outbox authenticates encrypted exact packets, refuses conflicts and prunes only expired valid payloads',async t=>{
 const stateDir=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'pc-result-outbox-')));
 t.after(()=>fs.rm(stateDir,{recursive:true,force:true}));
 let now=Date.now(),held=true;
 const connection={deviceId:randomUUID(),url:'https://owned-fixture.example',token:'owned-fixture-key-12345678901234567890'};
 const options={stateDir,connection,clock:()=>now,assertHeld:()=>{if(!held)throw Error('not held');}};
 const outbox=new DeviceResultOutbox(options);
 const packet={body:JSON.stringify({id:randomUUID(),session:randomUUID(),result:{content:'owned private result'}}),deadline:now+60000,evidence:{generation:1,dispatchSha256:'a'.repeat(64),resultSha256:'b'.repeat(64)},identity:{clientId:'hub-'+'c'.repeat(64),kind:'ai',generation:1,digest:'d'.repeat(64)},principal:'c'.repeat(64)};
 const entry=await outbox.put(packet),file=path.join(outbox.directory,entry.name),original=await fs.readFile(file,'utf8');
 assert.ok(!original.includes('owned private result'));assert.ok(!original.includes(connection.token));
 assert.equal((await outbox.put(packet)).fileSha256,entry.fileSha256);
 await assert.rejects(outbox.put({...packet,body:JSON.stringify({...JSON.parse(packet.body),result:{changed:true}})}),{code:'RESULT_OUTBOX_CONFLICT'});
 const reopened=new DeviceResultOutbox(options);
 assert.equal((await reopened.scan()).entries[0].record.body,packet.body);
 const wrong=new DeviceResultOutbox({...options,connection:{...connection,token:'other-fixture-key-12345678901234567890'}});
 assert.equal((await wrong.scan()).invalid,1);
 const tampered=JSON.parse(original);tampered.tag='0'.repeat(32);await fs.writeFile(file,JSON.stringify(tampered));
 assert.equal((await reopened.scan()).invalid,1);await assert.rejects(reopened.acknowledge(entry));assert.ok(await fs.stat(file));
 await fs.writeFile(file,original);held=false;await assert.rejects(reopened.scan(),/not held/);held=true;
 now=packet.deadline+86400001;const expired=await reopened.scan();assert.equal(expired.expired,1);assert.equal(expired.entries.length,0);
});
