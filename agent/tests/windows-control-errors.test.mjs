import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const quote=s=>"'"+s.replaceAll("'","''")+"'";

// Exercise the actual first-party button callback and its actual refresh timer,
// using only an empty owned state and an injected scheduler failure. This never
// clicks an owner's control window or calls a live scheduled task.
for(const button of ['restartButton','disconnectButton'])test(`Windows ${button} failure survives the next real panel refresh`,{skip:process.platform!=='win32',timeout:15000},async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-control-error-owned-'));
 try{
  let source=await fs.readFile(path.join(root,'scripts/device-control.ps1'),'utf8');
  source=source.replace(/^param\([^\n]*\)\r?\n/,`$StateDir=${quote(dir)};$TaskName='PC Owned Absent Error QA'\n`);
  source=source.replace(/^\. \(Join-Path \(Split-Path \$PSScriptRoot -Parent\) 'native\\windows\\([^']+)'\)\r?$/gm,(_line,name)=>'. '+quote(path.join(root,'native/windows',name)));
  const tail="try { [void]$form.ShowDialog() } finally { $timer.Dispose(); $form.Dispose() }";
  assert(source.includes(tail),'panel test instrumentation anchor changed');
  source=source.replace(tail,`
$script:attempts=0
function Set-PcConnectionAction {$script:attempts++;if($script:attempts -eq 1){throw 'Owned scheduler request refused'}}
$script:before=$null;$script:after=$null;$script:afterSuccess=$null
$probeTimer=New-Object Windows.Forms.Timer
$probeTimer.Interval=2700
$probeTimer.Add_Tick({$probeTimer.Stop();$script:after=$label.Text;$${button}.PerformClick();& $refresh;$script:afterSuccess=$label.Text;$form.Close()})
$form.Add_Shown({$${button}.PerformClick();$script:before=$label.Text;$probeTimer.Start()})
try { [void]$form.ShowDialog();@{before=$script:before;after=$script:after;afterSuccess=$script:afterSuccess;attempts=$script:attempts}|ConvertTo-Json -Compress }
finally {$probeTimer.Dispose();$timer.Dispose();$form.Dispose()}
`);
  const script=path.join(dir,'probe.ps1');await fs.writeFile(script,source);
  const ps=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
  const result=spawnSync(ps,['-NoProfile','-WindowStyle','Hidden','-File',script],{encoding:'utf8',windowsHide:false,timeout:12000});
  assert.equal(result.status,0,result.stderr||result.stdout);
  const observed=JSON.parse(result.stdout.trim());
  console.log(JSON.stringify({ownedPanelErrorProbe:{button,...observed}}));
  assert.match(observed.before,/Owned scheduler request refused/);
  assert.match(observed.after,/Owned scheduler request refused/,'refresh erased the actual failure');
  assert.doesNotMatch(observed.afterSuccess,/Owned scheduler request refused/,'successful explicit retry retained a stale failure');
  assert.equal(observed.attempts,2);
  assert.equal(await fs.access(path.join(dir,'runtime/full-control.json')).then(()=>true,()=>false),false,'mere probe must not select Full');
 }finally{await fs.rm(dir,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
});
