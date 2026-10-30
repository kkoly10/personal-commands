// A full supervisor replacement may wait for a live SSE/HTTP response. Check
// and gate admission synchronously so no request slips between idle and close.
export function createHttpIngressGate(){
 const responses=new Set();let accepting=true;
 return {
  enter(_request,response){
   if(!accepting){response.writeHead(503,{'content-type':'application/json','retry-after':'2'});response.end(JSON.stringify({error:{code:'SUPERVISOR_UPDATE_PENDING'}}));return false;}
   responses.add(response);const done=()=>{responses.delete(response);response.off('finish',done);response.off('close',done);};response.once('finish',done);response.once('close',done);return true;
  },
  prepare(){
   if(!accepting||responses.size)return {decision:'defer',reason:'SUPERVISOR_CLIENT_SESSION_ACTIVE'};
   accepting=false;return {decision:'quiesced',resume:()=>{accepting=true;}};
  },
  status:()=>({accepting,activeResponses:responses.size})
 };
}
