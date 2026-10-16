import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { ApprovalStore } from '../src/approval-store.mjs';
import { tempConfig } from './helpers.mjs';

// Fake signer for deterministic unit tests. Real production approvals must be
// signed by an independently trusted Mac-local native authority.
function testSigner() {
  const secret = Buffer.from('only-in-memory-test-key');
  const signature = request => createHmac('sha256',secret).update(JSON.stringify(request)).digest('hex');
  return {
    calls:0,
    async authenticateExact(challenge) { this.calls++; return {signature:signature(challenge)}; },
    async verifyExact(challenge,receipt) {
      if(typeof receipt?.signature!=='string' || !/^[a-f0-9]{64}$/i.test(receipt.signature))return false;
      return timingSafeEqual(Buffer.from(signature(challenge),'hex'),Buffer.from(receipt.signature,'hex'));
    }
  };
}
async function storeFixture(t,authenticator=null) {
  const config=await tempConfig();
  const store=await new ApprovalStore(config,{ownerAuthenticator:authenticator}).init();
  return {config,store};
}
const args={to:['owner@example.invalid'],subject:'Disposable benchmark',body:'test-only payload'};

test('a remotely asserted success cannot impersonate local owner authentication',async(t)=>{
  const {store}=await storeFixture(t);
  const requested=await store.request({tool:'mail.send',args});
  await assert.rejects(store.approve(requested.approvalId,{method:'local-auth',verified:true}),
    e=>e.code==='OWNER_AUTH_UNAVAILABLE');
  assert.equal((await store.status(requested.approvalId)).status,'pending');
});

test('owner-signed exact challenge can be used only once',async(t)=>{
  const signer=testSigner();
  const {store}=await storeFixture(t,signer);
  const req=await store.request({tool:'mail.send',args});
  const approved=await store.approve(req.approvalId);
  assert.equal(approved.status,'approved');
  assert.equal(signer.calls,1);
  assert.equal(await store.consume({approvalId:req.approvalId,tool:'mail.send',args}),true);
  await assert.rejects(store.consume({approvalId:req.approvalId,tool:'mail.send',args}),
    e=>e.code==='APPROVAL_NOT_APPROVED');
});

test('recipient or payload changes invalidate the exact approval',async(t)=>{
  const {store}=await storeFixture(t,testSigner());
  const req=await store.request({tool:'mail.send',args});
  await store.approve(req.approvalId);
  for(const changed of [{...args,to:['other@example.invalid']},{...args,body:'modified'}]) {
    await assert.rejects(store.consume({approvalId:req.approvalId,tool:'mail.send',args:changed}),
      e=>e.code==='APPROVAL_MISMATCH');
  }
  assert.equal((await store.status(req.approvalId)).status,'approved');
});

test('forged disk status without a valid signature cannot be consumed',async(t)=>{
  const {store}=await storeFixture(t,testSigner());
  const req=await store.request({tool:'mail.send',args});
  const target=store.file(req.approvalId);
  const record=JSON.parse(await fs.readFile(target,'utf8'));
  record.status='approved';
  record.receipt={signature:'f'.repeat(64)};
  await fs.writeFile(target,JSON.stringify(record));
  await assert.rejects(store.consume({approvalId:req.approvalId,tool:'mail.send',args}),
    e=>e.code==='OWNER_AUTH_INVALID');
});

test('concurrent attempts never consume one receipt twice',async(t)=>{
  const {store}=await storeFixture(t,testSigner());
  const req=await store.request({tool:'mail.send',args});
  await store.approve(req.approvalId);
  const attempts=await Promise.allSettled(Array.from({length:5},()=>store.consume({
    approvalId:req.approvalId,tool:'mail.send',args
  })));
  assert.equal(attempts.filter(x=>x.status==='fulfilled'&&x.value===true).length,1);
});

test('approvals survive a process-style store re-instantiation but are still verified',async(t)=>{
  const c=await tempConfig(),signer=testSigner();
  const first=await new ApprovalStore(c,{ownerAuthenticator:signer}).init();
  const req=await first.request({tool:'mail.send',args});
  await first.approve(req.approvalId);
  const second=await new ApprovalStore(c,{ownerAuthenticator:signer}).init();
  assert.equal(await second.consume({approvalId:req.approvalId,tool:'mail.send',args}),true);
});

test('cancelled approvals remain cancelled',async(t)=>{
  const {store}=await storeFixture(t,testSigner());
  const req=await store.request({tool:'mail.send',args});
  assert.equal((await store.cancel(req.approvalId)).status,'cancelled');
  await assert.rejects(store.approve(req.approvalId),e=>e.code==='APPROVAL_NOT_PENDING');
});

test('request and consume are denied when the kill switch is active',async(t)=>{
  const {config,store}=await storeFixture(t,testSigner());
  const req=await store.request({tool:'mail.send',args});
  await store.approve(req.approvalId);
  await fs.writeFile(config.killSwitchFile,'stop');
  await assert.rejects(store.consume({approvalId:req.approvalId,tool:'mail.send',args}),
    e=>e.code==='KILL_SWITCH_ACTIVE');
  await assert.rejects(store.request({tool:'mail.send',args}),e=>e.code==='KILL_SWITCH_ACTIVE');
});

test('Private Human blocks pending approvals even if the signer was already present',async(t)=>{
  const {config,store}=await storeFixture(t,testSigner());
  const req=await store.request({tool:'mail.send',args});
  await fs.writeFile(path.join(config.stateDir,'PRIVATE_HUMAN'),'private');
  await assert.rejects(store.approve(req.approvalId),e=>e.code==='PRIVATE_HUMAN_ACTIVE');
  await assert.rejects(store.consume({approvalId:req.approvalId,tool:'mail.send',args}),
    e=>e.code==='PRIVATE_HUMAN_ACTIVE');
});

test('approval state and public status omit email body, signing proof, and secrets',async(t)=>{
  const {store}=await storeFixture(t,testSigner());
  const req=await store.request({tool:'mail.send',args});
  await store.approve(req.approvalId);
  const raw=await fs.readFile(store.file(req.approvalId),'utf8');
  assert.equal(raw.includes(args.body),false);
  assert.equal(JSON.stringify(await store.status(req.approvalId)).includes('signature'),false);
});
