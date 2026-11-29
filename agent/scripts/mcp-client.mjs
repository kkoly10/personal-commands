import {keychainToken} from '../src/mcp-auth.mjs';import os from 'node:os';
let nextId=1;
export async function rpc(method,params={},auth=true) {
 const headers={'content-type':'application/json',accept:'application/json, text/event-stream'};
 if(auth)headers.authorization=`Bearer ${keychainToken('komlan-computer-agent-mcp',os.userInfo().username)}`;
 const response=await fetch('http://127.0.0.1:8790/mcp',{method:'POST',redirect:'error',signal:AbortSignal.timeout(180000),headers,body:JSON.stringify({jsonrpc:'2.0',id:nextId++,method,params})});
 const text=await response.text();if(!response.ok)throw Object.assign(new Error(`MCP HTTP ${response.status}`),{status:response.status});
 const payload=JSON.parse(text.includes('data:')?text.split('\n').findLast(line=>line.startsWith('data:')).slice(5):text);
 if(payload.error)throw new Error(payload.error.message);return payload.result;
}
export async function call(name,args={}) {
 const result=await rpc('tools/call',{name,arguments:args});
 const body=JSON.parse(result.content.find(c=>c.type==='text').text);
 if(result.isError)throw Object.assign(new Error(body.error.message),{code:body.error.code});return body;
}
if(process.argv[1]?.endsWith('/mcp-client.mjs')) console.log(JSON.stringify(await call(process.argv[2],JSON.parse(process.argv[3]??'{}'))));
