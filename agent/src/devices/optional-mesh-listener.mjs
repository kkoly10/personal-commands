// Mesh recovery is an optional second transport. An occupied loopback port
// must never prevent the normal cloud worker from announcing or reconnecting.
export async function startOptionalMeshListener({createListener,report}){
 const candidate=createListener();
 try{
  await candidate.start();
  try{await report('LISTENING');}catch{}
  return candidate;
 }catch(error){
  await candidate.close().catch(()=>{});
  try{await report(error.code??'MESH_RECOVERY_LISTEN_FAILED');}catch{}
  return null;
 }
}
