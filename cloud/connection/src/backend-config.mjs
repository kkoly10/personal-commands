// The canonical MCP/device routes stay unchanged during a backend migration.
// Never silently fall back to the shared rental database if broker mode fails.
const fail=code=>Object.assign(Error(code),{code});
export function connectionBackendOptions(env=process.env){
 const mode=env.PC_CONNECTION_BACKEND??'supabase';
 if(mode==='supabase'){
  if(!env.PC_SUPABASE_URL||!env.PC_SUPABASE_KEY||!env.PC_DB_TRANSPORT)throw fail('CONNECTION_NOT_CONFIGURED');
  return {url:env.PC_SUPABASE_URL,key:env.PC_SUPABASE_KEY,transport:env.PC_DB_TRANSPORT};
 }
 if(mode==='broker'){
  if(typeof env.PC_BROKER_TOKEN!=='string'||env.PC_BROKER_TOKEN.length<43)throw fail('CONNECTION_NOT_CONFIGURED');
  let url;try{url=new URL(env.PC_BROKER_URL);}catch{throw fail('CONNECTION_NOT_CONFIGURED');}
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/')throw fail('CONNECTION_BROKER_URL_INVALID');
  return {broker:{origin:url.origin,token:env.PC_BROKER_TOKEN}};
 }
 throw fail('CONNECTION_BACKEND_INVALID');
}
