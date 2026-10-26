import {AgentError} from '../errors.mjs';

// Mesh's -fullinstall changes a persistent Windows service. A raw shell or
// process call has no durable target/artifact receipt and cannot distinguish a
// lost acknowledgement from an unstarted install. The October 26 incident
// launched the same installer a second time through this route. Refuse that
// direct invocation until a dedicated installation transaction exists.
const rawCommandTools=new Set([
 'shell.exec','terminal.exec','terminal.app_run',
 'terminal.input','process.exec','process.start','process.input'
]);
const fullInstallArgument=/(?:^|[^A-Za-z0-9_-])-fullinstall(?=$|[^A-Za-z0-9_-])/i;

export function assertNoUnmanagedMeshInstall(toolName,args,platform){
 if(platform!=='win32'||!rawCommandTools.has(toolName))return;
 const parts=toolName==='process.exec'||toolName==='process.start'
  ? [args?.executable,...(Array.isArray(args?.args)?args.args:[])]
  : [args?.command,args?.text];
 if(!parts.some(value=>typeof value==='string'&&fullInstallArgument.test(value)))return;
 throw new AgentError(
  'Direct Mesh service installation is unavailable from raw commands. Use a dedicated installer transaction with a stable operation ID, artifact hash, receipt and post-install health check.',
  'UNMANAGED_MESH_INSTALL_BLOCKED',
  {effectOutcome:'not_started'}
 );
}
