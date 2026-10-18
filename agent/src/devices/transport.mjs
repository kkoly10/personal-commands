import https from 'node:https';
import {isIP} from 'node:net';
import {deviceError} from './hub.mjs';

export function hubRequest(config,route,{token=config.token,body,timeoutMs=65000}={}){
  const url=new URL(route,config.url);
  if(url.protocol!=='https:'||url.username||url.password)throw deviceError('DEVICE_TLS_REQUIRED');
  return new Promise((resolve,reject)=>{
    const data=body===undefined?null:JSON.stringify(body);
    // Windows mDNS can return link-local/global IPv6 addresses without a usable
    // route. Private .local hubs use their advertised IPv4 address; TLS still
    // validates the pinned CA and service identity independently of routing.
    const family=config.family??(url.hostname.endsWith('.local')?4:undefined);
    const req=https.request(url,{method:data===null?'GET':'POST',ca:config.ca,servername:config.servername??(config.ca?'personal-commands-hub':isIP(url.hostname)?undefined:url.hostname),rejectUnauthorized:true,agent:false,family,
      headers:{authorization:'Bearer '+token,...(data===null?{}:{'content-type':'application/json','content-length':Buffer.byteLength(data)})}},res=>{
      let size=0;const chunks=[];
      res.on('data',chunk=>{size+=chunk.length;if(size>12*1024*1024){req.destroy(deviceError('DEVICE_RESPONSE_TOO_LARGE'));return;}chunks.push(chunk);});
      res.on('end',()=>{try{const result=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(res.statusCode!==200)reject(deviceError(result.error?.code??'DEVICE_HUB_ERROR'));else resolve(result);}catch(e){reject(e);}});
      res.on('error',reject);
    });
    const timer=setTimeout(()=>req.destroy(deviceError('DEVICE_NETWORK_TIMEOUT')),timeoutMs);
    req.on('close',()=>clearTimeout(timer));req.on('error',reject);if(data!==null)req.write(data);req.end();
  });
}

export async function readDeviceJson(req,maxBytes=65536){
  if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']??''))throw deviceError('JSON_REQUIRED');
  const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>maxBytes)throw deviceError('DEVICE_REQUEST_TOO_LARGE');chunks.push(chunk);}return JSON.parse(Buffer.concat(chunks));
}
