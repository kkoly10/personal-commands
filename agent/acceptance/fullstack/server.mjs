import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';

const here=path.dirname(fileURLToPath(import.meta.url));
export function validTitle(title){return typeof title==='string' && title.trim().length>0 && title.trim().length<=80;}
export async function createApp({directory=path.join(here,'data')}={}){
  await fs.mkdir(directory,{recursive:true});
  const file=path.join(directory,'items.json');
  let items;
  try{items=JSON.parse(await fs.readFile(file,'utf8'));if(!Array.isArray(items))throw Error('Invalid data');}
  catch(e){if(e.code!=='ENOENT')throw e;items=[];}
  let tail=Promise.resolve();
  const send=(res,status,data)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(data));};
  const server=http.createServer(async(req,res)=>{
    try{
      const url=new URL(req.url,'http://127.0.0.1');
      if(req.method==='GET'&&url.pathname==='/api/items')return send(res,200,{items});
      if(req.method==='POST'&&url.pathname==='/api/items'){
        let body='';for await(const chunk of req){body+=chunk;if(Buffer.byteLength(body)>4096)return send(res,413,{error:'Request too large'});}
        let input;try{input=JSON.parse(body);}catch{return send(res,400,{error:'Invalid JSON'});}
        if(!validTitle(input?.title))return send(res,422,{error:'Title must contain 1 to 80 characters'});
        const item={id:randomUUID(),title:input.title.trim()};
        const write=tail.then(async()=>{const next=[...items,item],temporary=file+'.'+randomUUID()+'.tmp';try{await fs.writeFile(temporary,JSON.stringify(next),'utf8');await fs.rename(temporary,file);items=next;}finally{await fs.rm(temporary,{force:true});}});
        tail=write.catch(()=>{});await write;return send(res,201,{item});
      }
      if(req.method==='GET'&&url.pathname==='/'){
        res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});
        return res.end(await fs.readFile(path.join(here,'index.html'),'utf8'));
      }
      send(res,404,{error:'Not found'});
    }catch{if(!res.headersSent)send(res,500,{error:'Storage or server failure'});else res.end();}
  });
  return server;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const server=await createApp();
  server.on('error',e=>{console.error(e.code);process.exitCode=1;});
  server.listen(Number(process.env.PORT||43189),'127.0.0.1',()=>console.log(JSON.stringify({ready:true,address:server.address()})));
  const stop=()=>server.close(()=>process.exit(0));process.once('SIGTERM',stop);process.once('SIGINT',stop);
}
