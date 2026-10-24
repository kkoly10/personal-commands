import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {browserViewerEnvelope} from '../browser-ui/state.mjs';
const source=await fs.readFile(new URL('../browser-ui/app.mjs',import.meta.url),'utf8');
const server=source.slice(source.indexOf('function browserFailure('),source.indexOf('function forgetClosed('))+source.slice(source.indexOf('async function server('),source.indexOf('function controls('));
const loadServer=context=>vm.runInNewContext(server+';this.run=server;',Object.assign(context,{AbortController,setTimeout,clearTimeout}));
test('a late browser reply cannot repopulate another account or stale executor session map',async()=>{
 const accept=source.slice(source.indexOf('async function acceptReply('),source.indexOf('async function server('));
 let remembered=0,connected=0;const metadata={execution:'local',deviceId:'owned-device'};
 const context={browserViewerEnvelope,connectionGeneration:2,webAccountInvalidated:true,remember:()=>{remembered++;return metadata;},browserReplyMatches:()=>false,$:()=>({value:'local:owned-device'}),connect:async()=>{connected++;}};
 vm.runInNewContext(accept+';this.run=acceptReply;',context);await context.run({_meta:{'pc/browser':metadata}},1);
 assert.equal(remembered,0);assert.equal(connected,0);
 context.webAccountInvalidated=false;context.browserReplyMatches=()=>true;await context.run({_meta:{'pc/browser':metadata}},2);assert.equal(remembered,1);assert.equal(connected,1);
});
test('standalone browser reads and effects carry the account observed when this panel was opened',async()=>{
 const requests=[],context={bridge:null,webAccountInvalidated:false,webAccountScope:'owned-account',fetch:async(path,options)=>{requests.push({path,options});return Response.json({executors:[]});},Error,invalidateWebAccount:()=>{throw Error('Unexpected invalidation');}};
 loadServer(context);
 await context.run('browser.workspace.executors');await context.run('browser.workspace',{sessionId:'synthetic'});await context.run('browser.workspace.profiles',{execution:'local',deviceId:'owned-device'});
 assert.equal(requests.length,3);assert.equal(requests[2].path,'/app/api/browser/profiles');assert.equal(requests[2].options.method,'POST');for(const request of requests){assert.equal(request.options.headers['x-pc-account'],'owned-account');assert.equal(request.options.credentials,'same-origin');assert.equal(request.options.cache,'no-store');}
});
test('a server-observed account change invalidates the old browser panel before reporting the refusal',async()=>{
 let invalidated=0;const context={bridge:null,webAccountInvalidated:false,webAccountScope:'old-account',fetch:async()=>Response.json({error:{code:'WEB_ACCOUNT_CHANGED'}},{status:401}),Error,invalidateWebAccount:()=>{invalidated++;}};
 loadServer(context);await assert.rejects(context.run('browser.workspace.executors'),/WEB_ACCOUNT_CHANGED/);assert.equal(invalidated,1);
});
test('a late successful executor reply is discarded after account invalidation or replacement',async()=>{
 for(const replacement of [null,'new-account']){
  let release;const delayed=new Promise(resolve=>{release=resolve;});
  const context={bridge:null,webAccountInvalidated:false,webAccountScope:'old-account',fetch:async()=>{await delayed;return Response.json({executors:[{label:'Former private computer'}]});},Error};
  loadServer(context);const pending=context.run('browser.workspace.executors');
  if(replacement)context.webAccountScope=replacement;else context.webAccountInvalidated=true;
  release();await assert.rejects(pending,/WEB_ACCOUNT_CHANGED/);
 }
});
test('embedded in-chat browsing retains its own MCP authentication without a web login prerequisite',async()=>{
 const calls=[],context={bridge:{callServerTool:async value=>{calls.push(value);return {structuredContent:{executors:[]}};}},webAccountScope:null,fetch:()=>{throw Error('Must use MCP');},Error};
 loadServer(context);await context.run('browser.workspace.executors');assert.equal(calls.length,1);assert.equal(calls[0].name,'browser.workspace.executors');
});
test('an invalidated or not-yet-authenticated standalone panel cannot dispatch a queued browser effect',async()=>{
 let calls=0;const context={bridge:null,webAccountScope:'old-account',webAccountInvalidated:true,fetch:async()=>{calls++;return Response.json({});},Error};
 loadServer(context);await assert.rejects(context.run('browser.workspace',{sessionId:'owned'}),/WEB_ACCOUNT_CHANGED/);
 context.webAccountInvalidated=false;context.webAccountScope=null;await assert.rejects(context.run('browser.workspace'),/WEB_SESSION_REQUIRED/);assert.equal(calls,0);
});
test('workspace copy distinguishes implemented browsing from unimplemented desktop streaming',async()=>{
 const app=await fs.readFile(new URL('../public/app/app.mjs',import.meta.url),'utf8');
 assert(!app.includes('Cloud browser & live desktop'));assert(!app.includes('or create a cloud browser'));
 assert.match(app,/Open live browser/);assert.match(app,/desktop streaming/);
 const homepage=await fs.readFile(new URL('../public/index.html',import.meta.url),'utf8');assert(homepage.includes('Sign in with your email'));assert(homepage.includes('href="/app/?app=1"'));assert(!homepage.includes('Use the connection key from your existing'));assert(homepage.includes('Live browser'));
});
