import http from 'node:http';
import fs from 'node:fs/promises';
if(!process.env.PC_G2_DATABASE_URL)throw Error('QA_DATABASE_URL_REQUIRED');
const {default:handler,verifiedConnection}=await import('./api/tasks.mjs');
verifiedConnection(process.env.PC_G2_DATABASE_URL);
const server=http.createServer(async(req,res)=>{
 if(req.url.split('?')[0]==='/api/tasks')return handler(req,res);
 if(req.url==='/'){res.setHeader('content-type','text/html; charset=utf-8');res.setHeader('cache-control','no-store');return res.end(await fs.readFile(new URL('./public/index.html',import.meta.url)));}
 res.writeHead(404);res.end('Not found');
});
server.listen(Number(process.env.PORT??61927),'127.0.0.1',()=>console.log('G2_FLAGSHIP_READY '+server.address().port));
process.on('SIGTERM',()=>server.close(()=>process.exit(0)));
