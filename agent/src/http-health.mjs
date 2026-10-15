export async function sendAgentHealth(runtime,res) {
  try {
    const health=await runtime.call('system.health',{});
    res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(health));
  } catch(error) {
    // Private Human deliberately denies reads; it must not crash the HTTP agent.
    res.writeHead(503,{'content-type':'application/json'});
    res.end(JSON.stringify({ok:false,code:error.code??'HEALTH_UNAVAILABLE'}));
  }
}
