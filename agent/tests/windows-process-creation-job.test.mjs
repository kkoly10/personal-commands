import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {ProcessManager} from '../src/process-manager.mjs';
import {tempConfig} from './helpers.mjs';
const run=promisify(execFile);

test('shared PowerShell worker/installer host termination at creation leaves no unassigned suspended child',{skip:process.platform!=='win32',timeout:45000},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-worker-create-job-'));t.after(()=>fs.rm(root,{recursive:true,force:true,maxRetries:15,retryDelay:100}));
 const original=await fs.readFile(new URL('../native/windows/process-job.ps1',import.meta.url),'utf8');
 const lines=original.split('\n').filter(s=>s.includes('if(!CreateProcess('));assert.equal(lines.length,1,'one actual shared creation boundary');
 const held=original.replace(lines[0],lines[0]+'\n      Console.Error.WriteLine("OWNED_CREATED:"+child.pid);Console.Error.Flush();System.Threading.Thread.Sleep(System.Threading.Timeout.Infinite);');
 await fs.writeFile(path.join(root,'held-job.ps1'),held);
 const marker=path.join(root,'must-not-exist'),worker=path.join(root,'worker.mjs');
 await fs.writeFile(worker,"import fs from 'node:fs';fs.writeFileSync("+JSON.stringify(marker)+",'unexpected');");
 const wrapper=path.join(root,'host.ps1');await fs.writeFile(wrapper,`param([string]$Node,[string]$Worker)\n$ErrorActionPreference='Stop'\n. (Join-Path $PSScriptRoot 'held-job.ps1')\n$job=[PcWorkerJob]::CreateJobObject([IntPtr]::Zero,$null)\ntry{\n $limits=New-Object PcWorkerJob+ExtendedLimits;$basic=New-Object PcWorkerJob+BasicLimits;$basic.Flags=0x2000;$limits.Basic=$basic\n if(-not [PcWorkerJob]::SetInformationJobObject($job,9,[ref]$limits,[Runtime.InteropServices.Marshal]::SizeOf($limits))){throw 'JOB_CONFIG_FAILED'}\n $child=[PcWorkerJob]::Launch($job,$Node,$Worker)\n}finally{[void][PcWorkerJob]::CloseHandle($job)}\n`);
 const probe=`using System;using System.Diagnostics;using System.IO;using System.Web.Script.Serialization;
class Probe {static int Main(string[] args){Process host=null,child=null;try{
 host=Process.Start(new ProcessStartInfo(args[0],"-NoProfile -NonInteractive -File \\\""+args[1]+"\\\" -Node \\\""+args[2]+"\\\" -Worker \\\""+args[3]+"\\\""){UseShellExecute=false,CreateNoWindow=true,RedirectStandardError=true,RedirectStandardOutput=true});
 string line;while((line=host.StandardError.ReadLine())!=null&&!line.StartsWith("OWNED_CREATED:")){}if(line==null)throw new Exception("NO_CREATED_BOUNDARY");
 child=Process.GetProcessById(Int32.Parse(line.Substring("OWNED_CREATED:".Length)));IntPtr retained=child.Handle;long start=child.StartTime.ToUniversalTime().Ticks;
 host.Kill();host.WaitForExit(3000);bool retired=child.WaitForExit(1000);
 Console.WriteLine(new JavaScriptSerializer().Serialize(new {childRetired=retired,childPid=child.Id,startTicks=start,hostExited=host.HasExited,payloadCreated=File.Exists(args[4])}));return 0;
 }catch(Exception e){Console.Error.WriteLine(e.Message);return 125;}finally{if(child!=null){if(!child.HasExited){child.Kill();child.WaitForExit(3000);}child.Dispose();}if(host!=null){if(!host.HasExited)host.Kill();host.Dispose();}}}}
`;
 const probeSource=path.join(root,'Probe.cs'),exe=path.join(root,'Probe.exe');await fs.writeFile(probeSource,probe);
 await run(path.join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),['/nologo','/target:exe','/platform:x64','/reference:System.dll','/reference:System.Core.dll','/reference:System.Web.Extensions.dll','/out:'+exe,probeSource],{windowsHide:true,timeout:10000});
 const result=JSON.parse((await run(exe,[path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),wrapper,process.execPath,worker,marker],{windowsHide:true,timeout:20000})).stdout.trim());
 t.diagnostic('Owned shared launch-boundary result: '+JSON.stringify(result));
 assert.equal(result.hostExited,true);assert.equal(result.payloadCreated,false);assert.equal(await fs.stat(marker).catch(()=>null),null);
 assert.equal(result.childRetired,true,JSON.stringify(result));
});

test('host termination immediately after CreateProcess leaves no suspended child outside its job',{skip:process.platform!=='win32',timeout:30000},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-create-job-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 t.diagnostic('Owned native launch-boundary fixture: '+root);
 const original=await fs.readFile(new URL('../native/windows/ProcessHost.cs',import.meta.url),'utf8');
 const boundary=original.match(/^[ \t]*if\(!CreateProcess\([\s\S]*?\)\)throw new Exception\("PROCESS_CREATE_FAILED_"\+Marshal\.GetLastWin32Error\(\)\);/gm);
 assert.equal(boundary?.length,1,'one complete actual process creation statement');
 // Only the disposable compiled copy contains this deterministic barrier.
 // The real child is still suspended; no command payload can execute here.
 const held=original.replace(boundary[0],boundary[0]+'\n  Console.Error.WriteLine("OWNED_CREATED:"+child.pid);Console.Error.Flush();Thread.Sleep(Timeout.Infinite);');
 assert.ok(held.indexOf('OWNED_CREATED:')>held.indexOf('PROCESS_CREATE_FAILED_'),'barrier follows the completed CreateProcess statement');
 assert.ok(held.indexOf('OWNED_CREATED:')<held.indexOf('ResumeThread(child.thread)'),'barrier precedes resuming the real child');
 await fs.writeFile(path.join(root,'HeldHost.cs'),held);
 const probe=`using System;using System.Diagnostics;using System.IO;using System.Web.Script.Serialization;
class Probe {static int Main(string[] args){Process host=null,child=null;try{
 host=Process.Start(new ProcessStartInfo(args[0],"--request-file \\\""+args[1]+"\\\""){UseShellExecute=false,CreateNoWindow=true,RedirectStandardError=true,RedirectStandardOutput=true});
 string line;while((line=host.StandardError.ReadLine())!=null&&!line.StartsWith("OWNED_CREATED:")){}if(line==null)throw new Exception("NO_CREATED_BOUNDARY");
 child=Process.GetProcessById(Int32.Parse(line.Substring("OWNED_CREATED:".Length)));IntPtr retained=child.Handle;long start=child.StartTime.ToUniversalTime().Ticks;
 host.Kill();host.WaitForExit(3000);bool retired=child.WaitForExit(1000);
 Console.WriteLine(new JavaScriptSerializer().Serialize(new {childRetired=retired,childPid=child.Id,startTicks=start,hostExited=host.HasExited,payloadCreated=File.Exists(args[2])}));return 0;
 }catch(Exception e){Console.Error.WriteLine(e.Message);return 125;}finally{if(child!=null){if(!child.HasExited){child.Kill();child.WaitForExit(3000);}child.Dispose();}if(host!=null){if(!host.HasExited)host.Kill();host.Dispose();}}}}
`;
 await fs.writeFile(path.join(root,'Probe.cs'),probe);
 const csc=path.join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),host=path.join(root,'HeldHost.exe'),probeExe=path.join(root,'Probe.exe');
 for(const [source,output]of [['HeldHost.cs',host],['Probe.cs',probeExe]])await run(csc,['/nologo','/target:exe','/platform:x64','/reference:System.dll','/reference:System.Core.dll','/reference:System.Web.Extensions.dll','/out:'+output,path.join(root,source)],{windowsHide:true,timeout:10000});
 const marker=path.join(root,'must-not-exist'),request=path.join(root,'request.json');await fs.writeFile(request,JSON.stringify({executable:process.execPath,args:['-e',"require('node:fs').writeFileSync(process.argv[1],'unexpected')",marker],memoryLimitMb:128,visible:false}));
 const result=JSON.parse((await run(probeExe,[host,request,marker],{windowsHide:true,timeout:10000})).stdout.trim());
 t.diagnostic('Owned native launch-boundary result: '+JSON.stringify(result));
 assert.equal(result.hostExited,true);assert.equal(result.payloadCreated,false);assert.equal(await fs.stat(marker).catch(()=>null),null);
 assert.equal(result.childRetired,true,JSON.stringify(result));
});

test('rapid managed cancellation at varied launch stages releases every session and spares unrelated work',{skip:process.platform!=='win32',timeout:30000},async()=>{
 const config=await tempConfig(),manager=new ProcessManager(config),unrelated=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{windowsHide:true,stdio:'ignore'});
 try{
  for(let i=0;i<30;i++){
   const session=manager.start({executable:process.execPath,args:['-e','setInterval(()=>{},1000)'],cwd:config.__root});
   await delay((i%3)*20);manager.terminate(session.sessionId,'SIGKILL');
   await Promise.race([manager.waitForExit(session.sessionId),delay(2000).then(()=>assert.fail('managed cancellation did not release its actual pipes/job'))]);
   assert.equal(manager.get(session.sessionId).status,'exited');assert.doesNotThrow(()=>process.kill(unrelated.pid,0));
  }
 }finally{manager.stopAll('SIGKILL');unrelated.kill();await Promise.all([...manager.sessions.values()].map(s=>s.done));await fs.rm(config.__root,{recursive:true,force:true});}
});
