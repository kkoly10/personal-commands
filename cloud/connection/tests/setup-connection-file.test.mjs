import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import vm from 'node:vm';
const html=await fs.readFile(new URL('../public/setup.html',import.meta.url),'utf8'),script=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
function fixture(patch={}){
 let now=Date.now(),downloads=[],blobs=[],requests=[],history=[];const bundle={url:'https://fixture.invalid',invitation:'synthetic-invitation-'.repeat(3),expiresAt:now+60000,platform:'win32',protocolVersion:1,...patch};
 const elements=new Map();for(const id of ['#download','#connection-file','#status','#steps','#title','#intro'])elements.set(id,{disabled:id==='#connection-file',hidden:id==='#connection-file',listeners:{},addEventListener(n,fn){this.listeners[n]=fn;}});
 class LocalURL extends URL{static createObjectURL(blob){blobs.push(blob);return 'blob:owned-setup';}static revokeObjectURL(){}}
 const context={URL:LocalURL,Blob,TextEncoder,TextDecoder,Uint8Array,DataView,atob,Date:{now:()=>now},setTimeout:()=>0,addEventListener:()=>{},location:{hash:'#'+Buffer.from(JSON.stringify(bundle)).toString('base64url'),origin:'https://fixture.invalid',pathname:'/setup'},history:{replaceState:(...args)=>history.push(args)},fetch:async(...args)=>{requests.push(args);throw Error('UNEXPECTED_FETCH');},document:{querySelector:id=>elements.get(id),createElement:()=>({click(){downloads.push({href:this.href,filename:this.download});}})}};
 vm.runInNewContext(script,context);return {bundle,elements,downloads,blobs,requests,history,expire:()=>{now=bundle.expiresAt;},click:()=>elements.get('#connection-file').listeners.click()};
}
test('direct connection download creates the actual declared file without fetching or consuming its one-use invitation',async()=>{
 const f=fixture({ignoredExtra:'not-exported'}),button=f.elements.get('#connection-file');assert.equal(button.hidden,false);assert.equal(button.disabled,false);f.click();assert.deepEqual(f.downloads,[{href:'blob:owned-setup',filename:'connection.pcdevice'}]);const value=JSON.parse(await f.blobs[0].text());const {ignoredExtra,...expected}=f.bundle;assert.deepEqual(value,expected);assert.equal(f.requests.length,0);assert.equal(f.history[0][2],'/setup');assert(!f.elements.get('#status').textContent.includes(f.bundle.invitation));
});
test('expired, wrong-origin, wrong-protocol and malformed setup links never produce a connection file',()=>{
 for(const patch of [{expiresAt:0},{url:'https://other.invalid'},{url:'https://fixture.invalid/other'},{url:'https://user:pass@fixture.invalid'},{protocolVersion:2},{invitation:'short'},{expiresAt:'tomorrow'},{platform:'darwin'}]){const f=fixture(patch);assert.equal(f.elements.get('#connection-file').hidden,true);f.click();assert.equal(f.downloads.length,0);assert.equal(f.requests.length,0);}
});
test('an invitation expiring after page load refuses download without a new enrollment or external request',()=>{const f=fixture();f.expire();f.click();assert.equal(f.downloads.length,0);assert.match(f.elements.get('#status').textContent,/expired/);assert.equal(f.requests.length,0);});
