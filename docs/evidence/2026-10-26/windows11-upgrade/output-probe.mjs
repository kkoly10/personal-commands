import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {AgentRuntime} from 'file:///C:/Users/Komlan/Documents/PC-Installer-39bbf12-20261026/agent/src/runtime.mjs';
import {tempConfig} from 'file:///C:/Users/Komlan/Documents/PC-Installer-39bbf12-20261026/agent/tests/helpers.mjs';
const c=await tempConfig({mode:'full',enableHostShell:true,allowedExecutables:new Set(['powershell'])});
let runtime, timer, previous=performance.now(), maxGap=0, ticks=0, result;
try {
  runtime=await new AgentRuntime(c).init();
  timer=setInterval(()=>{const now=performance.now();maxGap=Math.max(maxGap,now-previous);previous=now;ticks++;},50);
  const command="$v=Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion';[pscustomobject]@{Registry=$v}|ConvertTo-Json -Depth 4 -Compress";
  const start=performance.now();
  const first=await runtime.call('shell.exec',{command,timeoutMs:20000});
  const after=await runtime.call('shell.exec',{command:"Write-Output 'post-output-control-passed'",timeoutMs:10000});
  const health=await runtime.call('system.health',{});
  result={platform:process.platform,scope:'owned isolated AgentRuntime with real Windows PowerShell output',elapsedMs:performance.now()-start,exitCode:first.exitCode,timedOut:first.timedOut,sourceTruncated:first.sourceTruncated,renderedBytes:Buffer.byteLength(first.rendered??''),renderedSha256:createHash('sha256').update(first.rendered??'').digest('hex'),capture:first.outputCapture,maxEventLoopGapMs:maxGap,ticks,postCommandExitCode:after.exitCode,postCommandObserved:after.rendered?.includes('post-output-control-passed'),healthOk:health.ok,stateRoot:c.__root};
} catch(e) {
  result={error:e.code??e.name,message:e.message,stateRoot:c.__root}; process.exitCode=1;
} finally {
  if(timer)clearInterval(timer);
  if(runtime)await runtime.close();
  await fs.rm(c.__root,{recursive:true,force:true});
  result.cleanedOwnedState=!(await fs.stat(c.__root).catch(()=>null));
  await fs.writeFile(new URL('./output-probe-result.json',import.meta.url),JSON.stringify(result,null,2));
  console.log(JSON.stringify(result));
}
