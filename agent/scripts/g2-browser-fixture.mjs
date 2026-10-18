import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {buildTasks} from '../benchmarks/g2-task-catalog.mjs';
const root=process.argv[2],port=Number(process.argv[3]??61928);
if(!root||!path.isAbsolute(root)||!path.basename(root).startsWith('PC-G2-Qualification-'))throw Error('DISPOSABLE_QA_ROOT_REQUIRED');
const tasks=new Map(buildTasks(root).filter(t=>t.category==='browser-workflow').map(t=>[t.id,t]));
const server=http.createServer(async(req,res)=>{
 try{
  const [route,id]=req.url.split('/').filter(Boolean),task=tasks.get(id);
  if(!task){res.writeHead(404);return res.end('Not found');}
  if(route==='result'){
   res.setHeader('content-type','application/json');
   return res.end(await fs.readFile(path.join(root,id,'browser-result.json'),'utf8').catch(()=>'null'));
  }
  if(route!=='task'){res.writeHead(404);return res.end();}
  if(req.method==='POST'){
   let body='';for await(const b of req){body+=b;if(body.length>16000)throw Error('TOO_LARGE');}
   const data=JSON.parse(body);
   if(typeof data.input!=='string')throw Error('INPUT_REQUIRED');
   await fs.mkdir(path.join(root,id),{recursive:true});
   await fs.writeFile(path.join(root,id,'browser-result.json'),JSON.stringify(data));
   res.end('saved');return;
  }
  res.setHeader('content-type','text/html; charset=utf-8');
  const escaped=task.prompt.replaceAll('&','&amp;').replaceAll('<','&lt;');
  res.end(`<!doctype html><meta charset="utf-8"><title>PC G2 Browser ${id}</title><style>body{font:20px system-ui;max-width:800px;margin:60px auto}input,button{font:inherit;padding:12px}input{width:70%}</style><h1>${id}</h1><p>${escaped}</p><label for="input">Task input</label><p><input id="input" placeholder="Task input"><button id="run">Run task</button></p><p id="status" role="status">Ready</p><pre id="result"></pre><script>const calculate=value=>{${task.expression}};document.querySelector('#run').onclick=async()=>{const input=document.querySelector('#input').value;const result=calculate(input);const response=await fetch('/task/${id}',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({input,result})});document.querySelector('#result').textContent=JSON.stringify(result);document.querySelector('#status').textContent=response.ok?'Saved and verified locally':'Failed';};</script>`);
 }catch{res.writeHead(400);res.end('Bad QA request');}
});
server.listen(port,'127.0.0.1',()=>console.log('BROWSER_FIXTURE_READY '+port));
process.on('SIGTERM',()=>{server.closeAllConnections();server.close(()=>process.exit(0));});
