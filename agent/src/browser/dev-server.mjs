// Local development host only. Production human routes use the existing client registry.
import http from 'node:http';
import {readFile} from 'node:fs/promises';
export async function createBrowserDevelopmentServer(manager,binding,{agent={ownerClientId:'development-agent',actorKind:'ai'},human={ownerClientId:'development-human',actorKind:'human'}}={}){
  const assets=new Map([['/',['viewer.html','text/html; charset=utf-8']],['/browser-client.mjs',['browser-client.mjs','text/javascript; charset=utf-8']]]);
  const server=http.createServer(async(req,res)=>{
    const send=(code,value)=>{res.writeHead(code,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(value));};
    try{
      const origin='http://'+req.headers.host;if(!/^127\.0\.0\.1:\d+$/.test(req.headers.host??'')||req.headers.origin&&req.headers.origin!==origin)return send(403,{error:{code:'LOCAL_DEVELOPMENT_ORIGIN_REQUIRED'}});
      const pathname=new URL(req.url,origin).pathname;
      if(assets.has(pathname)&&req.method==='GET'){const [file,type]=assets.get(pathname),bytes=await readFile(new URL('./'+file,import.meta.url));res.writeHead(200,{'content-type':type,'cache-control':'no-store'});res.end(bytes);return;}
      if(pathname==='/api/status'&&req.method==='GET')return send(200,await manager.status(binding,agent));
      if(pathname==='/api/frame'&&req.method==='GET'){const f=await manager.capture(binding,agent);res.writeHead(200,{'content-type':f.mimeType,'cache-control':'no-store','x-pc-frame':JSON.stringify({pageId:f.pageId,documentGeneration:f.documentGeneration,viewportGeneration:f.viewportGeneration,width:f.width,height:f.height,coordinateSpace:f.coordinateSpace})});res.end(f.bytes);return;}
      if(req.method==='POST'&&['/api/control','/api/input'].includes(pathname)){
        if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']??''))return send(415,{error:{code:'JSON_REQUIRED'}});
        let text='';for await(const part of req){text+=part;if(Buffer.byteLength(text)>32768)return send(413,{error:{code:'INPUT_TOO_LARGE'}});}const body=JSON.parse(text);
        return send(200,await manager[pathname==='/api/control'?'control':'input']({...body,...binding},human));
      }
      send(404,{error:{code:'NOT_FOUND'}});
    }catch(error){send(400,{error:{code:error.code??'BROWSER_VIEWER_ERROR'}});}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  return {url:'http://127.0.0.1:'+server.address().port,close:async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}};
}
