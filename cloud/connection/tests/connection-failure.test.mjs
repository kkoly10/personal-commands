import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ConnectionStore} from '../src/store.mjs';
import {connectionFailure} from '../src/errors.mjs';

test('boundary errors never forward raw numeric codes, messages or arbitrary backend fields',()=>{
 for(const error of [new DOMException('PRIVATE_BACKEND_DETAIL','TimeoutError'),{code:23,message:'PRIVATE_BACKEND_DETAIL',token:'PRIVATE_TOKEN'},{code:'invalid private detail'}]){
  const result=connectionFailure(error);assert.equal(result.error.code,'CONNECTION_REQUEST_FAILED');assert(!JSON.stringify(result).includes('PRIVATE'));assert.equal(result.reconciliation,undefined);
 }
 for(const code of ['DEVICE_OFFLINE','PRIVATE_HUMAN_ACTIVE','DEVICE_REQUEST_ID_CONFLICT'])assert.equal(connectionFailure({code}).error.code,code);
});

test('receipt guidance requires a valid exact request and device, with unknown outcome',()=>{
 const valid={code:'CONNECTION_DATABASE_TIMEOUT',requestId:'11111111-1111-4111-8111-111111111111',deviceId:'22222222-2222-4222-8222-222222222222',effectOutcome:'unknown'};
 assert.equal(connectionFailure(valid).reconciliation.tool,'devices.receipt');
 for(const patch of [{requestId:'invalid'},{deviceId:'invalid'},{effectOutcome:'completed'},{effectOutcome:'not_started'}])assert.equal(connectionFailure({...valid,...patch}).reconciliation,undefined);
});

test('actual HTTP loss after an owned effect is reconciled by readback without a second write',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-connection-receipt-')),file=path.join(dir,'owned-effect.json');t.diagnostic('Owned receipt fixture: '+dir);t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const deviceId='11111111-1111-4111-8111-111111111111',requestId='22222222-2222-4222-8222-222222222222';let effects=0,receiptReads=0;
 const server=http.createServer(async(req,res)=>{
  const chunks=[];for await(const chunk of req)chunks.push(chunk);const body=JSON.parse(Buffer.concat(chunks));
  if(body.p_action==='submit'){
   effects++;await fs.writeFile(file,JSON.stringify({requestId:body.p_body.id,effects}),{flag:'wx'});
   // Simulate a committed action whose acknowledgement never arrives.
   return;
  }
  assert.equal(body.p_action,'result');receiptReads++;res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({state:'completed',result:JSON.parse(await fs.readFile(file,'utf8'))}));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
 const store=new ConnectionStore({url:'https://fixture.invalid',key:'synthetic-key',transport:'synthetic',fetchImpl:(_url,options)=>fetch('http://127.0.0.1:'+server.address().port,{...options,signal:AbortSignal.timeout(150)})});
 let failure;try{await store.call({deviceId,requestId,tool:'filesystem.write',args:{path:file,content:'owned fixture'},principal:'c'.repeat(64)});assert.fail('missing acknowledgement cannot count as complete');}catch(error){failure=connectionFailure(error);}
 assert.equal(failure.error.code,'CONNECTION_DATABASE_TIMEOUT');assert.equal(failure.effectOutcome,'unknown');assert.equal(failure.requestId,requestId);
 assert.deepEqual(JSON.parse(await fs.readFile(file,'utf8')),{requestId,effects:1});
 const receipt=await store.receipt(deviceId,requestId,'c'.repeat(64));assert.equal(receipt.state,'completed');assert.equal(receipt.result.effects,1);assert.equal(effects,1);assert.equal(receiptReads,1);
});
