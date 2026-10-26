import fs from 'node:fs/promises';
import path from 'node:path';

// Protected maintenance enrollment hashes these files byte for byte. Keep
// their release bytes stable across Mac and Windows package builders.
export async function assertWindowsHashBoundScriptEol(payload){
 for(const name of ['windows-maintenance.ps1','windows-portable-os.ps1']){
  const bytes=await fs.readFile(path.join(payload,'agent','src','platform',name));
  if(bytes.includes(13))throw Object.assign(Error(name),{code:'WINDOWS_HASH_BOUND_SCRIPT_EOL_INVALID'});
 }
}
