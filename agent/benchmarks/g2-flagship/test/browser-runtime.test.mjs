import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
const html=await fs.readFile(process.env.PC_G2_TEST_HTML??new URL('../public/index.html',import.meta.url),'utf8');
const script=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
let serial=0;
function harness({dropReply=false,patchFailure=false,holdPost=false,rows=[],storage=new Map(),brokenStorage=false}={}){
 const title={value:''},status={textContent:''},submit={disabled:false};
 const list={children:[],replaceChildren(){this.children=[]},append(...nodes){this.children.push(...nodes)}};
 const form={querySelector(){return submit}};
 const document={querySelector(selector){return {'#title':title,'#status':status,'#tasks':list,'#form':form}[selector]},createElement(){return {children:[],append(...nodes){this.children.push(...nodes)}}}};
 const posts=[],releases=[];
 const sessionStorage={getItem(k){if(brokenStorage)throw Error('Storage unavailable');return storage.get(k)??null},setItem(k,v){if(brokenStorage)throw Error('Storage unavailable');storage.set(k,v)},removeItem(k){if(brokenStorage)throw Error('Storage unavailable');storage.delete(k)}};
 const response=(ok,data)=>({ok,json:async()=>data});
 const fetch=async(_url,options={})=>{
  if(!options.method)return response(true,{tasks:rows});
  const body=JSON.parse(options.body);
  if(options.method==='PATCH'){if(patchFailure)return response(false,{});rows.find(r=>r.id===body.id).done=body.done;return response(true,{});}
  posts.push(body);if(!rows.some(r=>r.operationKey===body.operationKey))rows.push({id:'00000000-0000-4000-8000-000000000001',...body,done:false});
  if(holdPost)await new Promise(resolve=>releases.push(resolve));
  if(dropReply){dropReply=false;throw Error('Synthetic lost reply');}
  return response(true,{});
 };
 vm.runInNewContext(script,{document,fetch,sessionStorage,crypto:{randomUUID:()=>`synthetic-key-${++serial}`}});
 return {title,status,submit,list,rows,posts,releases,submitForm:()=>form.onsubmit({preventDefault(){},currentTarget:form})};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));
test('lost committed reply reuses one browser operation key on retry',async()=>{
 const h=harness({dropReply:true});await settle();h.title.value='QA replay';await h.submitForm();assert.equal(h.submit.disabled,false);await h.submitForm();
 assert.equal(h.posts.length,2);assert.equal(h.posts[0].operationKey,h.posts[1].operationKey);assert.equal(h.rows.length,1);assert.equal(h.title.value,'');
});
test('double submit while a browser request is active does not create another request',async()=>{
 const h=harness({holdPost:true});await settle();h.title.value='QA one click';const first=h.submitForm(),second=h.submitForm();for(const release of h.releases)release();await Promise.all([first,second]);assert.equal(h.posts.length,1);assert.equal(h.submit.disabled,false);
});
test('failed update is displayed and does not leave a disabled button or unhandled rejection',async()=>{
 const h=harness({patchFailure:true});await settle();h.title.value='QA update';await h.submitForm();const button=h.list.children[0].children[2];await button.onclick();assert.equal(h.status.textContent,'Update failed');assert.equal(button.disabled,false);
});
test('changed text after an ambiguous reply represents a separate logical submission',async()=>{
 const h=harness({dropReply:true});await settle();h.title.value='QA first';await h.submitForm();h.title.value='QA second';await h.submitForm();assert.notEqual(h.posts[0].operationKey,h.posts[1].operationKey);assert.equal(h.rows.length,2);
});
test('a pending committed request survives reload without an automatic submission',async()=>{
 const storage=new Map(),rows=[];const first=harness({dropReply:true,storage,rows});await settle();first.title.value='QA reload replay';await first.submitForm();
 const reloaded=harness({storage,rows});await settle();assert.equal(reloaded.posts.length,0);assert.equal(reloaded.title.value,'QA reload replay');await reloaded.submitForm();assert.equal(reloaded.posts[0].operationKey,first.posts[0].operationKey);assert.equal(rows.length,1);assert.equal(storage.size,0);
});
test('unavailable tab storage preserves ordinary in-memory retries',async()=>{
 const h=harness({dropReply:true,brokenStorage:true});await settle();h.title.value='QA restricted storage';await h.submitForm();await h.submitForm();assert.equal(h.posts[0].operationKey,h.posts[1].operationKey);assert.equal(h.rows.length,1);
});
test('malformed persisted state is ignored and never submitted on page load',async()=>{
 const storage=new Map([['pc-g2-qa-pending','{malformed']]);const h=harness({storage});await settle();assert.equal(h.title.value,'');assert.equal(h.posts.length,0);h.title.value='QA fresh';await h.submitForm();assert.equal(h.rows.length,1);
});
