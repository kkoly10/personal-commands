// Dedicated Postgres transport for a DigitalOcean broker. Only the broker can
// access PC_DATABASE_URL and PC_DB_TRANSPORT; the public Vercel API cannot.
export async function createPostgresDispatcher({databaseUrl,transport,pgModule}={}){
 if(typeof databaseUrl!=='string'||!databaseUrl||typeof transport!=='string'||transport.length<43)throw Object.assign(Error('CONNECTION_BROKER_CONFIG_INVALID'),{code:'CONNECTION_BROKER_CONFIG_INVALID'});
 const pg=pgModule??await import('pg');
 const Pool=pg.Pool??pg.default?.Pool;
 const pool=new Pool({connectionString:databaseUrl,max:6,connectionTimeoutMillis:3500,idleTimeoutMillis:15000,application_name:'personal-commands-broker'});
 const dispatch=async(action,body)=>{
  try{
   const result=await pool.query('SELECT public.pc_connection_dispatch($1,$2,$3::jsonb) AS result',[transport,action,JSON.stringify(body)]);
   return result.rows[0]?.result;
  }catch(error){
   const code=String(error?.message??'').split('\n')[0];
   if(/^[A-Z][A-Z0-9_]{1,79}$/.test(code))throw Object.assign(Error(code),{code});
   throw Object.assign(Error('CONNECTION_BROKER_STORAGE_UNAVAILABLE'),{code:'CONNECTION_BROKER_STORAGE_UNAVAILABLE'});
  }
 };
 const ready=async()=>{
  try{
   const result=await pool.query("SELECT to_regprocedure('public.pc_connection_dispatch(text,text,jsonb)') IS NOT NULL AS installed");
   return result.rows[0]?.installed===true;
  }catch{return false;}
 };
 return {dispatch,ready,close:()=>pool.end()};
}
