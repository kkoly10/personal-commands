import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {AgentError} from '../errors.mjs';

export const windowsProcessHostPath=fileURLToPath(new URL('../../bin/windows/ProcessHost.exe',import.meta.url));
// Report a missing development/installed dependency before announcing a running
// process or retaining/releasing a workspace for a child that never existed.
export function assertWindowsProcessHost(file=windowsProcessHostPath){
  try{const stat=fs.lstatSync(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size===0)throw Error('invalid helper');}
  catch{throw new AgentError('Windows process host is missing or invalid. Build the Windows native ProcessHost in development, or repair the installed native bundle. No command was launched.','WINDOWS_PROCESS_HOST_REQUIRED',{effectOutcome:'not_started',helper:'ProcessHost.exe'});}
  return file;
}
