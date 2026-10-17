// Opt-in QA lifecycle helper, not an application-wide credential retry policy.
export async function connectAfterRotation(createPool,{delay=ms=>new Promise(resolve=>setTimeout(resolve,ms)),onAttempt=()=>{}}={}){
 for(let attempt=1;attempt<=3;attempt++){
  const pool=createPool();
  try{const client=await pool.connect();onAttempt({attempt,ok:true});return {pool,client};}
  catch(error){
   await pool.end().catch(()=>{});onAttempt({attempt,ok:false,code:error.code});
   if(error.code!=='28P01'||attempt===3)throw error;
   await delay(15000);
  }
 }
}
