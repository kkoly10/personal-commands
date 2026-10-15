import test from 'node:test';
import assert from 'node:assert/strict';
import {createValidationFixtureServer} from '../scripts/validation-web-fixture.mjs';

test('browser fixture uses unique page titles and filenames and requires a session cookie',async()=>{
 const server=createValidationFixtureServer();
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 try{
  const form=await fetch(base+'/form?page=page-first');
  const html=await form.text();
  assert.match(html,/<title>Komlan Agent Local Validation page-first<\/title>/);
  assert.ok(html.includes('/download?file=page-first'));
  assert.equal((await fetch(base+'/download?file=page-first')).status,401);
  const first=await fetch(base+'/download?file=page-first',{headers:{cookie:'komlan_validation=session'}});
  const second=await fetch(base+'/download?file=page-second',{headers:{cookie:'komlan_validation=session'}});
  assert.equal(first.status,200);
  assert.equal(await first.text(),'browser-download-ok');
  assert.match(first.headers.get('content-disposition'),/komlan-browser-validation-page-first\.txt/);
  assert.notEqual(first.headers.get('content-disposition'),second.headers.get('content-disposition'));
  await second.text();
  const hostile=await (await fetch(base+'/form?page='+encodeURIComponent('<script>unsafe</script>'))).text();
  assert.ok(!hostile.includes('<script>unsafe</script>'));
 }finally{await new Promise(resolve=>server.close(resolve));}
});
