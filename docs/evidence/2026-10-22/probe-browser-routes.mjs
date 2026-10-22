// Reproducible source-handler probe. Synthetic credentials, loopback, no database.
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {ConnectionStore} from '../../../cloud/connection/src/store.mjs';

const env = {PC_DB_TRANSPORT:'synthetic-transport',PC_OWNER_TOKEN:'synthetic-owner',PC_SUPABASE_URL:'https://fixture.invalid',PC_SUPABASE_KEY:'synthetic-key'};
const previous = Object.fromEntries(Object.keys(env).map(k => [k,process.env[k]]));
const originalRpc = ConnectionStore.prototype.rpc;
let databaseCalls = 0, server;
try {
  Object.assign(process.env,env);
  ConnectionStore.prototype.rpc = async function () { databaseCalls++; throw Error('DATABASE_MUST_NOT_BE_USED'); };
  const {default:handler} = await import('../../../cloud/connection/api/index.mjs?recon='+randomUUID());
  server = http.createServer((req,res) => handler(req,res));
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const observations = [];
  for (const [path,authenticated,expectedStatus,expectedCode] of [
    ['/health',false,200,null],
    ['/mcp/browser',false,401,'CONNECTION_OWNER_REQUIRED'],
    ['/mcp/browser',true,404,'NOT_FOUND'],
    ['/browser/v1/sessions',true,404,'NOT_FOUND']
  ]) {
    const response = await fetch('http://127.0.0.1:'+server.address().port+path,{headers:authenticated?{authorization:'Bearer synthetic-owner'}:{}});
    const body = await response.json();
    assert.equal(response.status,expectedStatus,path);
    if (expectedCode) assert.equal(body.error?.code,expectedCode,path);
    observations.push({method:'GET',path,authenticated,status:response.status,body});
  }
  assert.equal(databaseCalls,0);
  const source = JSON.parse(await readFile(new URL('./browser-source-snapshot.json',import.meta.url),'utf8')).source;
  const checkout = execFileSync('git',['rev-parse','HEAD'],{cwd:new URL('../../../',import.meta.url),encoding:'utf8',windowsHide:true}).trim();
  execFileSync('git',['diff','--exit-code',source,'--','agent','shared','cloud','viewer'],{cwd:new URL('../../../',import.meta.url),windowsHide:true});
  const result = {at:new Date().toISOString(),source,checkout,kind:'synthetic-source-handler-probe',liveProduction:false,syntheticCredentials:true,databaseCalls,observations,conclusion:'Owner authentication precedes route matching. Anonymous 401 is not evidence that /mcp/browser is implemented; authenticated source handler returns 404.'};
  await writeFile(new URL('./browser-route-probe.json',import.meta.url),JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify({ok:true,databaseCalls,observations:observations.map(({path,authenticated,status})=>({path,authenticated,status}))}));
} finally {
  if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
  ConnectionStore.prototype.rpc = originalRpc;
  for(const [key,value] of Object.entries(previous)) if(value===undefined) delete process.env[key]; else process.env[key]=value;
}
