// Keep the hub-side rule as well as the installed-agent rule: a published hub
// must withhold the observed Mesh -fullinstall route from older Windows agents
// before they can receive a repaired local release.
const rawCommandTools=new Set([
 'shell.exec','terminal.exec','terminal.app_run',
 'terminal.input','process.exec','process.start','process.input'
]);
const fullInstallArgument=/(?:^|[^A-Za-z0-9_-])-fullinstall(?=$|[^A-Za-z0-9_-])/i;

export function assertNoUnmanagedMeshInstall(tool,args){
 if(!rawCommandTools.has(tool))return;
 const parts=tool==='process.exec'||tool==='process.start'
  ? [args?.executable,...(Array.isArray(args?.args)?args.args:[])]
  : [args?.command,args?.text];
 if(!parts.some(value=>typeof value==='string'&&fullInstallArgument.test(value)))return;
 throw Object.assign(Error('Direct Mesh service installation requires a dedicated, receipt-based transaction.'),{
  code:'UNMANAGED_MESH_INSTALL_BLOCKED',effectOutcome:'not_started'
 });
}
