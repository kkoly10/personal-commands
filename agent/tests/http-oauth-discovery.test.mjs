import test from 'node:test';
import assert from 'node:assert/strict';
import {rejectUnavailableOAuthMetadata} from '../src/http-oauth-discovery.mjs';
import fs from 'node:fs/promises';
import {sendAgentHealth} from '../src/http-health.mjs';
test('authenticated health handles Private Human denial without rejecting or exposing internal errors',async()=>{
 let status,body;
 const res={writeHead(code){status=code;},end(text){body=JSON.parse(text);}};
 await sendAgentHealth({async call(){throw Object.assign(Error('private internal error'),{code:'PRIVATE_HUMAN_ACTIVE'});}},res);
 assert.equal(status,503);assert.deepEqual(body,{ok:false,code:'PRIVATE_HUMAN_ACTIVE'});
 await sendAgentHealth({async call(){return {ok:true};}},res);
 assert.equal(status,200);assert.deepEqual(body,{ok:true});
});
test('absent OAuth metadata returns 404 without affecting MCP or health authentication',async()=>{
 for(const url of ['/.well-known/oauth-protected-resource','/.well-known/oauth-protected-resource/mcp','/.well-known/oauth-authorization-server','/.well-known/openid-configuration']){
  for(const method of ['GET','HEAD']){
   let status,ended=false;
   assert.equal(rejectUnavailableOAuthMetadata({url,method},{writeHead(code){status=code;},end(){ended=true;}}),true);
   assert.equal(status,404);assert.ok(ended);
  }
 }
 for(const url of ['/mcp','/health','/other','/.well-known/oauth-protected-resource/mcp/extra']){
  assert.equal(rejectUnavailableOAuthMetadata({url,method:'GET'},{writeHead(){throw Error('Authentication bypass');}}),false);
 }
 const source=await fs.readFile(new URL('../apps/mcp-http/src/index.mjs',import.meta.url),'utf8');
 assert.ok(source.indexOf('!validateHost(req, res)')<source.indexOf('if (rejectUnavailableOAuthMetadata'));
 assert.ok(source.indexOf('if (rejectUnavailableOAuthMetadata')<source.indexOf('await clientHandler(req,res)'));
});
test('Chrome page buttons choose one guarded semantic keyboard activation before generic AXPress',async()=>{
 const source=await fs.readFile(new URL('../native/Accessibility.swift',import.meta.url),'utf8');
 assert.match(source,/app\.bundleIdentifier == "com\.google\.Chrome"/);
 const branch=source.indexOf('if action == "press", isChromeWebButton');
 assert.ok(branch>0&&branch<source.indexOf('else { result = AXUIElementPerformAction'));
 const body=source.slice(branch,source.indexOf('var result: AXError',branch));
 assert.match(body,/CFEqual\(focused,candidate\)/);
  assert.match(source,/sameVisibleChromeButton\(matches,window\)/);
  assert.match(source,/matches\.count==1 \|\| duplicatePageButton/);
  assert.equal((body.match(/down\.postToPid/g)??[]).length,1,'no duplicated keyboard activation');assert.match(body,/try checkKill\(req\)/);
 assert.match(body,/down\.postToPid\(app\.processIdentifier\)/);
 assert.doesNotMatch(body,/AXUIElementPerformAction/);
});

test('unnamed Chrome login inputs can be selected by visible placeholder without disclosing a secure field',async()=>{
 const source=await fs.readFile(new URL('../native/Accessibility.swift',import.meta.url),'utf8');
 assert.match(source,/role=="AXTextField" && !name\.isEmpty && text\(\$0,kAXPlaceholderValueAttribute\)==name/);
 assert.match(source,/row\["placeholder"\]=text\(e,kAXPlaceholderValueAttribute\)/);
 assert.match(source,/secure\(e\) \? "\[REDACTED\]" : text\(e,kAXValueAttribute\)/);
});
