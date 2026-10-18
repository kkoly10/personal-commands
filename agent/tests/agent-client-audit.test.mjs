import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {AgentRuntime as BaseAgentRuntime} from '../src/runtime.mjs';
// These handlers are mocked below. Declare mock providers on non-Mac test
// runners rather than weakening production platform availability checks.
class AgentRuntime extends BaseAgentRuntime {
 constructor(config,options={}){
  const mockProviders=process.platform==='darwin'?[]:["mail.send"].map(tool=>({tool,platform:config.platform??process.platform,execute:async()=>{throw Error('Test must install its mock handler');}}));
  super(config,{...options,capabilityProviders:[...mockProviders,...(options.capabilityProviders??[])]});
 }
}

import { tempConfig } from './helpers.mjs';

function defer() { let resolve; const promise=new Promise(r=>{resolve=r;});return {resolve,promise}; }
async function readAudit(config) {
  return (await fs.readFile(config.auditLogFile,'utf8')).trim().split('\n').map(line=>JSON.parse(line));
}

test('tool invocation audit records transport-derived client identity without logging URL secrets',async()=>{
  const config=await tempConfig();
  const runtime=await new AgentRuntime(config).init();
  runtime.registry.get('download.start').handler=async()=>({started:true});
  try{
    await runtime.call('download.start',{
      url:'https://example.invalid/file?privateQueryToken=TEST-ONLY-SENSITIVE-DATA',
      destination:config.__root+'/download',operationId:'audit-download-client-a1'
    },{clientId:'claude'});
    const lines=await readAudit(config);
    const row=lines.find(x=>x.tool==='download.start');
    assert.equal(row.clientId,'claude');
    assert.equal(JSON.stringify(lines).includes('TEST-ONLY-SENSITIVE-DATA'),false);
  }finally{runtime.close();}
});

test('untrusted tool args do not impersonate another actor in top-level audit identity',async()=>{
  const config=await tempConfig();
  const runtime=await new AgentRuntime(config).init();
  try{
    await assert.rejects(runtime.call('filesystem.list',{path:config.__root,clientId:'owner'}),e=>e.code==='INVALID_ARGUMENT');
    await runtime.call('filesystem.list',{path:config.__root});
    const rows=await readAudit(config);
    assert.equal(rows.at(-1).clientId,'legacy-mcp');
  }finally{runtime.close();}
});

test('queue timeout is visible in audit with no accidental second send',async()=>{
  const config=await tempConfig({mode:'full',allowMailSend:true});
  const runtime=await new AgentRuntime(config).init();
  runtime.coordinator.maxWaitMs=20;
  const gate=defer();
  let actions=0;
  runtime.registry.get('mail.send').handler=async()=>{actions++;await gate.promise;return {sent:true};};
  try{
    const first=runtime.call('mail.send',{to:'first@example.invalid'}, {clientId:'chatgpt'});
    const second=runtime.call('mail.send',{to:'second@example.invalid'}, {clientId:'claude'});
    await assert.rejects(second,e=>e.code==='ACTION_RESOURCE_BUSY');
    gate.resolve();
    await first;
    assert.equal(actions,1);
    const rows=await readAudit(config);
    assert.ok(rows.some(x=>x.tool==='mail.send'&&x.clientId==='claude' &&
      x.phase==='coordination'&&x.error?.code==='ACTION_RESOURCE_BUSY'));
  }finally{gate.resolve();runtime.close();}
});

test('malformed client identity cannot be embedded in the audit log',async()=>{
  const config=await tempConfig();
  const runtime=await new AgentRuntime(config).init();
  try {
    await runtime.call('system.health',{}, {clientId:'owner\nspoofed'});
    assert.equal((await readAudit(config)).at(-1).clientId,'legacy-mcp');
  }finally{runtime.close();}
});
