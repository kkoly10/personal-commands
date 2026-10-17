import http from 'node:http';
import fs from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
if(!process.env.PC_G2_DATABASE_URL)process.env.PC_G2_DATABASE_URL=execFileSync('/usr/bin/security',['find-generic-password','-s','com.personalcommands.g2.qa','-a','pc_g2_qa_20261017','-w'],{encoding:'utf8',stdio:['pipe','pipe','pipe']}).trim();
const {default:handler}=await import('./api/tasks.mjs');
const server=http.createServer(async(req,res)=>{
 if(req.url.split('?')[0]==='/api/tasks')return handler(req,res);
 if(req.url==='/'){res.setHeader('content-type','text/html; charset=utf-8');res.setHeader('cache-control','no-store');return res.end(await fs.readFile(new URL('./public/index.html',import.meta.url)));}
 res.writeHead(404);res.end('Not found');
});
server.listen(Number(process.env.PORT??61927),'127.0.0.1',()=>console.log('G2_FLAGSHIP_READY '+server.address().port));
process.on('SIGTERM',()=>server.close(()=>process.exit(0)));
