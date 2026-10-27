// Kept byte-identical to the agent contract; a regression checks both copies.
// Full administrator execution is not a sandbox or a command-category allowlist.
const fail=()=>{throw Object.assign(Error('ADMIN_ARGUMENTS_INVALID'),{code:'ADMIN_ARGUMENTS_INVALID'});};
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const localPath=v=>typeof v==='string'&&v.length>=4&&v.length<=1024&&v===v.trim()&&/^[A-Za-z]:\\/.test(v)&&!/[\x00-\x1f"<>|?*]/.test(v)&&!v.slice(2).includes(':');
export function validateAdminCommand(args){
 const fields=['operationId','executable','expectedExecutableSha256','arguments','cwd','timeoutMs','inputFiles'];
 if(!args||Object.getPrototypeOf(args)!==Object.prototype||Object.keys(args).some(k=>!fields.includes(k))||
  typeof args.operationId!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9:_.-]{7,127}$/.test(args.operationId)||
  !localPath(args.executable)||!digest(args.expectedExecutableSha256)||!Array.isArray(args.arguments)||args.arguments.length>128||
  args.arguments.some(a=>typeof a!=='string'||a.length>8192||a.includes('\0'))||
  args.cwd!==undefined&&!localPath(args.cwd)||args.timeoutMs!==undefined&&(!Number.isSafeInteger(args.timeoutMs)||args.timeoutMs<1000||args.timeoutMs>1800000))return fail();
 if(args.inputFiles!==undefined){
  if(!Array.isArray(args.inputFiles)||args.inputFiles.length>32)return fail();
  const paths=new Set([args.executable.toLowerCase()]);
  for(const file of args.inputFiles){
   if(!file||Object.getPrototypeOf(file)!==Object.prototype||Object.keys(file).sort().join(',')!=='path,sha256'||!localPath(file.path)||!digest(file.sha256)||paths.has(file.path.toLowerCase()))return fail();
   paths.add(file.path.toLowerCase());
  }
 }
 if(Buffer.byteLength(JSON.stringify(args))>65536)return fail();
 return args;
}
