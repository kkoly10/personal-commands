import {spawn} from 'node:child_process';

// Real newline-delimited MCP transport for owned integration fixtures. This is
// a client only: expected file bytes and installed SHAs are checked by callers.
export async function withStdioFixture(command,{cwd,env,args=['local']},fn){
 const child=spawn(command,args,{cwd,env,stdio:['pipe','pipe','pipe']});
 let next=0,buffer='',stderr='';const pending=new Map();
 child.stderr.on('data',data=>{stderr=(stderr+data.toString()).slice(-8000);});
 const rejectAll=error=>{for(const p of pending.values())p.reject(error);pending.clear();};
 child.once('error',rejectAll);
 child.once('exit',(code,signal)=>rejectAll(Error('MCP fixture exited '+code+'/'+signal+': '+stderr)));
 child.stdout.on('data',data=>{
  buffer+=data.toString();let newline;
  while((newline=buffer.indexOf('\n'))>=0){
   const line=buffer.slice(0,newline);buffer=buffer.slice(newline+1);if(!line.trim())continue;
   let message;try{message=JSON.parse(line);}catch{rejectAll(Error('Invalid MCP fixture output'));continue;}
   const p=pending.get(message.id);if(p){pending.delete(message.id);if(message.error)p.reject(Error(JSON.stringify(message.error)));else p.resolve(message.result);}
  }
 });
 const request=(method,params)=>new Promise((resolve,reject)=>{
  const id=++next,timer=setTimeout(()=>{pending.delete(id);reject(Error('MCP fixture timeout: '+method+': '+stderr));},20000);
  pending.set(id,{resolve:value=>{clearTimeout(timer);resolve(value);},reject:error=>{clearTimeout(timer);reject(error);}});
  child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
 });
 try{
  await request('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'owned-installation-fixture',version:'1.0.0'}});
  child.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n');
  return await fn((name,args={})=>request('tools/call',{name,arguments:args}));
 }finally{
  child.stdin.end();
  if(child.exitCode===null&&child.signalCode===null)await new Promise(resolve=>{
   const timeout=setTimeout(()=>{child.kill('SIGTERM');},3000);
   child.once('exit',()=>{clearTimeout(timeout);resolve();});
  });
 }
}
