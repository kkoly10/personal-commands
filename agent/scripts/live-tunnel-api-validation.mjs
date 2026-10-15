// Read-only hosted validation. The key stays in memory and is never returned.
import {execFileSync} from 'node:child_process';
import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
const phase=process.argv[2]??'connected';
if(!['connected','private','disconnected'].includes(phase))throw Error('Expected connected, private, or disconnected validation phase.');
const key=execFileSync('/usr/bin/security',['find-generic-password','-s','personal-commands-openai-tunnel','-a',os.userInfo().username,'-w'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const tunnelId=(await fs.readFile(path.join(os.homedir(),'.komlan-agent/openai-tunnel-id'),'utf8')).trim();
const body={model:'gpt-5-mini',store:false,input:'Call system.health exactly once, then report whether the tool returned an error. Do not call any other tool.',max_output_tokens:256,reasoning:{effort:'minimal'},tools:[{type:'mcp',server_label:'personal_commands',tunnel_id:tunnelId,allowed_tools:['system.health','policy.status'],require_approval:'never'}],tool_choice:'required'};
const response=await fetch('https://api.openai.com/v1/responses',{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(150000)});
const data=await response.json();
const calls=(data.output??[]).filter(x=>x.type==='mcp_call');
const lists=(data.output??[]).filter(x=>x.type==='mcp_list_tools');
const summary={phase,httpStatus:response.status,status:data.status,toolsListSucceeded:lists.some(x=>!x.error&&x.tools?.length),discoveredTools:lists.flatMap(x=>(x.tools??[]).map(t=>t.name)),calls:calls.map(x=>({name:x.name,status:x.status,error:x.error??null,privateHumanBlocked:JSON.stringify(x.output??'').includes('PRIVATE_HUMAN_ACTIVE')})),...(data.error?{error:data.error}:{})};
// Redact defensively even though request credentials are not part of response bodies.
const safe=JSON.stringify(summary,null,2).replaceAll(key,'[REDACTED]');
await fs.mkdir('validation-artifacts',{recursive:true,mode:0o700});
await fs.writeFile(`validation-artifacts/tunnel-api-${phase}.json`,safe,{mode:0o600});
console.log(safe);
if(phase==='disconnected') {
  if(response.status!==424||data.error?.type!=='external_connector_error')process.exitCode=1;
}
else if(!response.ok)process.exitCode=1;
else if(phase==='connected'&&(!summary.toolsListSucceeded||!calls.some(x=>x.status==='completed'&&!x.error)))process.exitCode=1;
else if(phase==='private'&&!summary.calls.some(x=>x.privateHumanBlocked))process.exitCode=1;
