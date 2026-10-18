import test from 'node:test';
import assert from 'node:assert/strict';
import {InMemoryTransport,LATEST_PROTOCOL_VERSION,specTypeSchemas} from '@modelcontextprotocol/server';
import {buildMcpServer} from '../src/mcp-server.mjs';

// Exercise the actual SDK transport and registered handlers with disposable
// in-memory data. These tests neither operate the Mac nor test ChatGPT's UI.
async function wireCall(name,args,result,{error}={}) {
  const invoke=async()=>{if(error)throw error;return result;};
  const runtime={config:{version:'0.4.0'},registry:new Map()};
  if(!name.startsWith('task.'))runtime.registry.set(name,{
    name,description:'Disposable MCP presentation fixture',
    inputSchema:{type:'object',properties:{},additionalProperties:false},
    meta:{annotations:{readOnlyHint:true}}
  });
  const server=buildMcpServer(runtime,{client:{call:invoke,runTask:invoke}});
  const [peer,transport]=InMemoryTransport.createLinkedPair();
  let nextId=1;
  const pending=new Map();
  peer.onmessage=message=>{
    const waiter=pending.get(message.id);
    if(!waiter)return;
    pending.delete(message.id);
    clearTimeout(waiter.timer);
    message.error?waiter.reject(new Error(JSON.stringify(message.error))):waiter.resolve(message.result);
  };
  async function request(method,params){
    const id=nextId++;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{pending.delete(id);reject(new Error(`SDK fixture timed out: ${method}`));},5000);
      pending.set(id,{resolve,reject,timer});
      peer.send({jsonrpc:'2.0',id,method,params}).catch(error=>{
        clearTimeout(timer);pending.delete(id);reject(error);
      });
    });
  }
  try{
    await server.connect(transport);await peer.start();
    await request('initialize',{protocolVersion:LATEST_PROTOCOL_VERSION,capabilities:{},clientInfo:{name:'presentation-contract-test',version:'1'}});
    await peer.send({jsonrpc:'2.0',method:'notifications/initialized'});
    const response=await request('tools/call',{name,arguments:args});
    const checked=specTypeSchemas.CallToolResult['~standard'].validate(response);
    assert.equal(checked.issues,undefined,JSON.stringify(checked.issues));
    assert.ok(Array.isArray(response.content));
    assert.equal('_meta' in response,false);
    assert.equal('structuredContent' in response,false);
    return response;
  }finally{
    for(const waiter of pending.values()){clearTimeout(waiter.timer);waiter.reject(new Error('Fixture closed'));}
    pending.clear();await server.close();await peer.close();
  }
}

test('SDK wire preserves Unicode, HTML-looking text and JSON delimiters as inert UTF-8 data',async()=>{
  const body='é 漢字 😀\n</script><script>throw new Error("inert")</script>\u0000\u2028{"content":["data"]}'+ 'λ'.repeat(8000);
  const raw={path:'/disposable/fixture',encoding:'utf8',content:body,truncated:false};
  const result=await wireCall('filesystem.read',{},raw);
  assert.equal(result.content.length,1);assert.equal(result.content[0].type,'text');
  const shown=JSON.parse(result.content[0].text);
  assert.equal(shown.text,body);assert.equal(shown.content,undefined);
  assert.equal(raw.content,body);assert.equal(raw.text,undefined);
});

test('SDK wire treats nested content and widget-looking JSON keys as ordinary text data',async()=>{
  const raw={content:[{type:'text',text:'nested fixture'}],_meta:{'openai/outputTemplate':'not-a-resource'},resource:{uri:'https://example.com/inert'}};
  const result=await wireCall('qa.fixture',{},raw);
  assert.equal(result.content.length,1);assert.deepEqual(JSON.parse(result.content[0].text),raw);
});

test('SDK task handler preserves read metadata and text without changing its source receipt',async()=>{
  const raw={status:'completed',results:[{encoding:'utf8',content:'task fixture',path:'/disposable/fixture'},{value:42}]};
  const result=await wireCall('task.run',{operationId:'sdk-presentation-fixture',steps:[{tool:'filesystem.read',args:{path:'/disposable/fixture'}}]},raw);
  const shown=JSON.parse(result.content[0].text);
  assert.equal(shown.results[0].text,'task fixture');assert.equal(shown.results[0].path,'/disposable/fixture');
  assert.equal(shown.results[1].value,42);assert.equal(raw.results[0].content,'task fixture');
});

test('SDK wire separates screen image data from JSON text without adding a widget',async()=>{
  const raw={path:'/disposable/fixture.png',mimeType:'image/png',data:'iVBORw0KGgo='};
  const result=await wireCall('screen.capture',{},raw);
  assert.equal(result.content.length,2);
  assert.equal(JSON.parse(result.content[0].text).data,undefined);
  assert.equal(JSON.parse(result.content[0].text).imageDataReturnedSeparately,true);
  assert.deepEqual(result.content[1],{type:'image',mimeType:'image/png',data:raw.data});
});

test('SDK wire reports execution errors as valid redacted text results',async()=>{
  const error=Object.assign(new Error('fixture failure password=synthetic-password-value'),{code:'QA_FIXTURE_ERROR',details:{token:'synthetic-token-value'}});
  const result=await wireCall('qa.fixture',{},null,{error});
  assert.equal(result.isError,true);assert.equal(result.content.length,1);
  const shown=JSON.parse(result.content[0].text);
  assert.equal(shown.error.code,'QA_FIXTURE_ERROR');assert.equal(shown.error.details.token,'[REDACTED]');
  assert.doesNotMatch(result.content[0].text,/synthetic-password-value|synthetic-token-value/);
});
