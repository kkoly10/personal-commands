import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import {createApp,validTitle,DEMO_EMAIL,DEMO_PASSWORD} from './server.mjs';

async function fixture(t,options={}){
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'pc-release-board-')),runId='test-'+path.basename(directory);
  let app=await createApp({directory,runId,...options});app.server.listen(0,'127.0.0.1');await once(app.server,'listening');
  let base='http://127.0.0.1:'+app.server.address().port+(options.basePath??''),cookie='';
  const call=async(route,{data,op,headers={},raw=false}={})=>{const response=await fetch(base+route,{method:data!==undefined?'POST':'GET',headers:{...(cookie?{cookie}:{}),...(data!==undefined?{'content-type':'application/json'}:{}),...(op?{'idempotency-key':op}:{}),...headers},...(data!==undefined?{body:JSON.stringify(data)}:{})});const set=response.headers.get('set-cookie');if(set)cookie=set.split(';')[0];return {status:response.status,value:raw?await response.text():await response.json(),headers:response.headers};};
  const close=()=>new Promise((resolve,reject)=>{app.server.close(e=>e?reject(e):resolve());app.server.closeAllConnections();});
  t.after(async()=>{if(app.server.listening)await close();await fs.rm(directory,{recursive:true,force:true});});
  return {directory,runId,call,app:()=>app,login:()=>call('/api/login',{data:{email:DEMO_EMAIL,password:DEMO_PASSWORD}}),restart:async()=>{await close();app=await createApp({directory,runId,...options});app.server.listen(0,'127.0.0.1');await once(app.server,'listening');base='http://127.0.0.1:'+app.server.address().port+(options.basePath??'');},base:()=>base,cookie:()=>cookie};
}
const item=(title='Unicode café 日本語')=>({title,priority:'high'});
test('reject empty and whitespace-only titles; accept useful Unicode',()=>{
  assert.equal(validTitle(''),false);
  assert.equal(validTitle('   '),false);
  assert.equal(validTitle('café 日本語'),true);
  assert.equal(validTitle('a'.repeat(101)),false);
});
test('unauthenticated browser cannot mutate; independent synthetic evidence stays readable',async t=>{
  const f=await fixture(t);assert.equal((await f.call('/api/items',{data:item(),op:'unauth-create'})).status,401);assert.equal((await f.call('/api/evidence')).value.items.length,0);
});
test('agent-provided synthetic credentials sign in; wrong credentials fail',async t=>{
  const f=await fixture(t);assert.equal((await f.call('/api/login',{data:{email:DEMO_EMAIL,password:'wrong'}})).status,401);const login=await f.login();assert.equal(login.status,200);assert(login.headers.get('set-cookie').includes('HttpOnly'));assert.equal((await f.call('/api/state')).value.runId,f.runId);
});
test('create, update and independently read SQLite row and audit events',async t=>{
  const f=await fixture(t);await f.login();const created=await f.call('/api/items',{data:item(),op:'create-item-a'});assert.equal(created.status,200);
  const updated=await f.call('/api/items/'+created.value.item.id,{data:{...created.value.item,status:'ready'},op:'update-item-a'});assert.equal(updated.value.item.version,2);
  const independent=new DatabaseSync(path.join(f.directory,'release-board.sqlite'),{readOnly:true});try{const row=independent.prepare('SELECT * FROM items').get();assert.equal(row.title,'Unicode café 日本語');assert.equal(row.status,'ready');assert.equal(independent.prepare("SELECT COUNT(*) AS n FROM events WHERE kind='item_created'").get().n,1);}finally{independent.close();}
});
test('duplicate operation returns same row; changed payload conflicts without a second effect',async t=>{
  const f=await fixture(t);await f.login();const first=await f.call('/api/items',{data:item(),op:'stable-save-a'}),again=await f.call('/api/items',{data:item(),op:'stable-save-a'});assert.equal(first.value.item.id,again.value.item.id);assert.equal(again.value.replayed,true);assert.equal((await f.call('/api/items',{data:item('changed'),op:'stable-save-a'})).status,409);const e=(await f.call('/api/evidence')).value;assert.equal(e.items.length,1);assert.equal(e.counts.item_created,1);
});
test('durable idempotency, authentication and work survive true server restart',async t=>{
  const f=await fixture(t);await f.login();const first=await f.call('/api/items',{data:item(),op:'restart-save-a'});await f.restart();const after=await f.call('/api/state');assert.equal(after.status,200);assert.equal(after.value.items[0].id,first.value.item.id);const replay=await f.call('/api/items',{data:item(),op:'restart-save-a'});assert.equal(replay.value.replayed,true);assert.equal((await f.call('/api/evidence')).value.counts.item_created,1);
});
test('response loss occurs AFTER commit; independent inspection and same-ID retry do not duplicate',async t=>{
  const f=await fixture(t);await f.login();await f.call('/api/fault/next-response',{data:{}});await assert.rejects(f.call('/api/items',{data:item('Lost reply café'),op:'lost-reply-save'}),/fetch failed/);const committed=(await f.call('/api/evidence')).value;assert.equal(committed.items.length,1);assert.equal(committed.counts.item_created,1);const recovered=await f.call('/api/items',{data:item('Lost reply café'),op:'lost-reply-save'});assert.equal(recovered.value.replayed,true);assert.equal((await f.call('/api/evidence')).value.counts.item_created,1);
});
test('optimistic version conflict cannot overwrite newer work',async t=>{
  const f=await fixture(t);await f.login();const created=(await f.call('/api/items',{data:item(),op:'conflict-create'})).value.item;
  assert.equal((await f.call('/api/items/'+created.id,{data:{...created,status:'ready'},op:'conflict-update-a'})).status,200);
  assert.equal((await f.call('/api/items/'+created.id,{data:{...created,title:'stale overwrite',status:'ready'},op:'conflict-update-b'})).status,409);
  const evidence=(await f.call('/api/evidence')).value;assert.equal(evidence.items[0].title,created.title);assert.equal(evidence.counts.item_updated,1);
});
test('human challenge blocks release; explicit verification enables one idempotent release',async t=>{
  const f=await fixture(t);await f.login();const created=(await f.call('/api/items',{data:item(),op:'release-item-create'})).value.item;await f.call('/api/items/'+created.id,{data:{...created,status:'ready'},op:'release-item-ready'});
  assert.equal((await f.call('/api/release',{data:{},op:'release-logical-id'})).status,428);assert.equal((await f.call('/api/evidence')).value.releases.length,0);
  assert.equal((await f.call('/api/verify',{data:{code:'000000'},op:'verify-wrong-id'})).status,401);assert.equal((await f.call('/api/verify',{data:{code:'584213'},op:'verify-right-id'})).value.reviewed,true);
  const first=await f.call('/api/release',{data:{},op:'release-logical-id'}),again=await f.call('/api/release',{data:{},op:'release-logical-id'});assert.equal(first.value.release.id,again.value.release.id);assert.equal(again.value.replayed,true);const evidence=(await f.call('/api/evidence')).value;assert.equal(evidence.counts.release_created,1);assert.equal(evidence.counts.human_verification,1);
});
test('repeated verification cannot create repeated verification events',async t=>{
  const f=await fixture(t);await f.login();await f.call('/api/verify',{data:{code:'584213'},op:'verify-dedupe-a'});await f.call('/api/verify',{data:{code:'584213'},op:'verify-dedupe-b'});assert.equal((await f.call('/api/evidence')).value.counts.human_verification,1);
});
test('unready and empty boards cannot release, even after challenge',async t=>{
  const f=await fixture(t);await f.login();await f.call('/api/verify',{data:{code:'584213'},op:'verify-empty-board'});
  assert.equal((await f.call('/api/release',{data:{},op:'release-empty-board'})).status,422);await f.call('/api/items',{data:item(),op:'create-draft-only'});assert.equal((await f.call('/api/release',{data:{},op:'release-draft-only'})).status,422);
});
test('parallel duplicate saves create one durable item',async t=>{
  const f=await fixture(t);await f.login();const results=await Promise.all(Array.from({length:8},()=>f.call('/api/items',{data:item(),op:'concurrent-duplicate'})));assert(results.every(r=>r.status===200));assert.equal(new Set(results.map(r=>r.value.item.id)).size,1);assert.equal((await f.call('/api/evidence')).value.counts.item_created,1);
});
test('invalid priority and malformed operation IDs have no effects',async t=>{
  const f=await fixture(t);await f.login();assert.equal((await f.call('/api/items',{data:{title:'valid',priority:'urgent'},op:'invalid-priority'})).status,422);assert.equal((await f.call('/api/items',{data:item(),op:'bad key'})).status,400);assert.equal((await f.call('/api/evidence')).value.items.length,0);
});
test('bounded request body rejects excessive data without an item',async t=>{
  const f=await fixture(t);await f.login();assert.equal((await f.call('/api/items',{data:item('x'.repeat(17000)),op:'large-request-a'})).status,413);assert.equal((await f.call('/api/evidence')).value.items.length,0);
});
test('subpath preview has correct links, cookie scope, script configuration and export',async t=>{
  const f=await fixture(t,{basePath:'/acceptance/release-board'});const page=await f.call('/',{raw:true});assert.equal(page.status,200);assert(page.value.includes('"basePath":"/acceptance/release-board"'));assert(!page.value.includes('__APP_CONFIG__'));const login=await f.login();assert(login.headers.get('set-cookie').includes('Path=/acceptance/release-board/'));await f.call('/api/items',{data:item('Quoted "café"'),op:'csv-create-a'});const csv=await f.call('/api/export',{raw:true});assert.equal(csv.status,200);assert(csv.value.includes('"Quoted ""café"""'));assert(csv.headers.get('content-disposition').includes('release-board.csv'));
});
test('fixture session expiry and logout require a new login',async t=>{
  let now=Date.now();const f=await fixture(t,{now:()=>now});await f.login();now+=25*60*60*1000;assert.equal((await f.call('/api/state')).status,401);await f.login();await f.call('/api/logout',{data:{}});assert.equal((await f.call('/api/state')).status,401);
});
test('wrong run ID cannot reuse another fixture database',async t=>{
  const f=await fixture(t);await assert.rejects(createApp({directory:f.directory,runId:'different-run'}),/another acceptance run/);
});
test('evidence contains no plaintext credential, cookie token or demo verification code',async t=>{
  const f=await fixture(t);await f.login();await f.call('/api/verify',{data:{code:'584213'},op:'private-code-evidence'});const text=JSON.stringify((await f.call('/api/evidence')).value);assert(!text.includes(DEMO_PASSWORD));assert(!text.includes('584213'));assert(!text.includes(f.cookie().split('=')[1]));
});

test('chunked UTF-8 request preserves a multibyte title across transport chunks',async t=>{
  const f=await fixture(t);await f.login();const {request}=await import('node:http');
  const data=Buffer.from(JSON.stringify(item('chunked café 日本語'))),index=data.indexOf(Buffer.from('é'))+1;
  const result=await new Promise((resolve,reject)=>{const req=request(f.base()+'/api/items',{method:'POST',headers:{cookie:f.cookie(),'content-type':'application/json','idempotency-key':'chunked-unicode-save'}},res=>{let value='';res.setEncoding('utf8');res.on('data',b=>value+=b);res.on('end',()=>resolve({status:res.statusCode,value:JSON.parse(value)}));});req.on('error',reject);req.write(data.subarray(0,index));setTimeout(()=>req.end(data.subarray(index)),25);});
  assert.equal(result.status,200);assert.equal(result.value.item.title,'chunked café 日本語');
});
test('blank titles are rejected by the live API without a committed operation',async t=>{
  const f=await fixture(t);await f.login();assert.equal((await f.call('/api/items',{data:item('   '),op:'blank-title-live'})).status,422);const e=(await f.call('/api/evidence')).value;assert.equal(e.items.length,0);assert.equal(e.operations.length,0);
});
