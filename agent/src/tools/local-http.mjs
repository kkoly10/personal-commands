import {AgentError} from '../errors.mjs';

// Credential-free, read-only probe for disposable local HTTP servers.
// No arbitrary hostnames, hostname DNS, redirects, user info, URL tokens,
// cookies or request bodies. It never requires the opaque host shell lock.
export function createLocalHttpTools({fetcher=fetch,maxResponseBytes=16384}={}) {
  async function get(args={}) {
    if(typeof args.url!=='string'||args.url.length>1024)
      throw new AgentError('A bounded local HTTP URL is required.','LOCAL_HTTP_URL_INVALID');
    let url;
    try {url=new URL(args.url);} catch {
      throw new AgentError('A valid local HTTP URL is required.','LOCAL_HTTP_URL_INVALID');
    }
    if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!url.port ||
       Number(url.port)<1024||Number(url.port)>65535||
       url.username||url.password||url.hash||url.search)
      throw new AgentError('Only credential-free http://127.0.0.1:<port>/<path> is permitted.','LOCAL_HTTP_TARGET_DENIED');
    const max=Math.min(16384,Math.max(1024,maxResponseBytes));
    let response;
    try {
      response=await fetcher(url.toString(),{
        method:'GET',redirect:'manual',credentials:'omit',
        headers:{Accept:'application/json, text/plain, text/html'},
        signal:AbortSignal.timeout(4000)
      });
    } catch(error) {
      throw new AgentError('The local HTTP server did not respond within the configured timeout.','LOCAL_HTTP_UNAVAILABLE');
    }
    const contentType=String(response.headers.get('content-type')??'').slice(0,200);
    let total=0;
    const chunks=[];
    try{
      for await (const chunk of response.body??[]) {
        total+=chunk.length;
        if(total>max)throw new AgentError('Local HTTP response exceeds the safe probe limit.','LOCAL_HTTP_RESPONSE_TOO_LARGE');
        chunks.push(Buffer.from(chunk));
      }
    }catch(error) {
      if(error instanceof AgentError)throw error;
      throw new AgentError('Local HTTP response stream failed.','LOCAL_HTTP_RESPONSE_INVALID');
    }
    // Treat a 3xx as a visible refusal; redirects could escape loopback.
    if(response.status>=300&&response.status<400)
      return {url:url.toString(),status:response.status,redirectBlocked:true,ok:false,bytes:0};
    return {url:url.toString(),status:response.status,ok:response.ok,
      contentType,bytes:total,text:Buffer.concat(chunks).toString('utf8')};
  }
  return {get};
}
