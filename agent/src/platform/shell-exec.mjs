import fs from 'node:fs/promises';import path from 'node:path';import {randomUUID} from 'node:crypto';import {shellInvocation} from './contracts.mjs';
export async function executeHostShell(config,manager,command,options){
 if((config.platform??process.platform)!=='win32')return manager.exec({...shellInvocation(command,config.platform??process.platform),...options});
 const dir=path.join(config.stateDir,'shell-scripts');await fs.mkdir(dir,{recursive:true,mode:0o700});const file=path.join(dir,randomUUID()+'.ps1');
 // A file avoids Windows command-line length limits, preserves Unicode, and
 // keeps command contents out of the process-host command line.
 // -File otherwise returns 0 after a failed native command (including npm).
 // Capture $? immediately; a successful later command intentionally recovers.
 // Explicit exit/throw retain PowerShell's own behavior. Avoid ErrorAction Stop,
 // which would change ordinary shell pipelines and recovery scripts.
 const status='\r\n$pcHostCommandSucceeded = $?\r\n'+
   'if ($pcHostCommandSucceeded) { exit 0 }\r\n'+
   'if ($null -ne $LASTEXITCODE -and $LASTEXITCODE -ne 0) { exit $LASTEXITCODE }\r\nexit 1\r\n';
 await fs.writeFile(file,'\uFEFF[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)\r\n'+command+status,{mode:0o600,flag:'wx'});
 const shell=shellInvocation('', 'win32');try{return await manager.exec({executable:shell.executable,args:['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',file],...options});}finally{await fs.unlink(file).catch(()=>{});}
}
