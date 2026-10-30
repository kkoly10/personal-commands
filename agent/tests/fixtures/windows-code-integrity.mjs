import path from 'node:path';
import {execFileSync} from 'node:child_process';

// A disposable native fixture is not a qualified release binary. Some owner PCs
// refuse to execute it under enforced Code Integrity policy. Do not infer that
// policy from a generic spawn error: require a fresh event for this exact fixture.
export function matchesEnforcedCodeIntegrityBlock(event,targetPath,attemptedAt,checkedAt=Date.now()){
 const at=Date.parse(event?.at),start=Date.parse(attemptedAt),message=event?.message;
 if(event?.id!==3077||!Number.isFinite(at)||!Number.isFinite(start)||typeof message!=='string')return false;
 if(at<start-2000||at>checkedAt+2000)return false;
 const folder=path.win32.basename(path.win32.dirname(targetPath));
 const filename=path.win32.basename(targetPath);
 if(!/^pc-snapshot-recovery-[\w-]+$/i.test(folder)||filename.toLowerCase()!=='desktopagent.exe')return false;
 // Code Integrity reports a \Device\HarddiskVolume path instead of a drive letter.
 const suffix=targetPath.replace(/^[a-z]:/i,'').toLowerCase(),lower=message.toLowerCase(),index=lower.indexOf(suffix);
 return index>=0&&[' ',')','"'].includes(lower[index+suffix.length]??' ')&&lower.includes('node.exe');
}

export function recentEnforcedCodeIntegrityEvents(attemptedAt){
 const iso=new Date(attemptedAt).toISOString();
 const script=`$start=[datetime]::Parse('${iso}').ToLocalTime().AddSeconds(-2); $items=@(Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-CodeIntegrity/Operational';Id=3077;StartTime=$start} -MaxEvents 32 -ErrorAction SilentlyContinue | ForEach-Object { @{id=$_.Id;at=$_.TimeCreated.ToUniversalTime().ToString('o');message=$_.Message} }); ConvertTo-Json -InputObject $items -Compress -Depth 3`;
 try{
  const raw=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{encoding:'utf8',timeout:10000}).trim();
  const value=JSON.parse(raw);return Array.isArray(value)?value:[];
 }catch{return [];}
}
