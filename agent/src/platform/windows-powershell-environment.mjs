import path from 'node:path';

// PowerShell 7 normally fixes PSModulePath for Windows PowerShell itself, but
// cannot do so through Node/Python intermediates. Let the exact Windows host
// reconstruct its own edition's defaults. This changes only a child copy.
// https://learn.microsoft.com/powershell/module/microsoft.powershell.core/about/about_psmodulepath#starting-windows-powershell-from-powershell-7
export function windowsPowerShellChildEnv(executable,inherited=process.env,platform=process.platform){
 const env={...inherited};
 if(platform!=='win32'||typeof executable!=='string'||!path.win32.isAbsolute(executable))return env;
 const value=name=>Object.entries(inherited).find(([key])=>key.toLowerCase()===name)?.[1];
 const root=value('systemroot')??value('windir')??'C:\\Windows';
 if(typeof root!=='string'||!path.win32.isAbsolute(root))return env;
 const target=path.win32.normalize(executable).toLowerCase();
 const systemHost=['System32','SysWOW64','Sysnative'].some(directory=>target===path.win32.join(root,directory,'WindowsPowerShell/v1.0/powershell.exe').toLowerCase());
 if(systemHost)for(const key of Object.keys(env))if(key.toUpperCase()==='PSMODULEPATH')delete env[key];
 return env;
}
