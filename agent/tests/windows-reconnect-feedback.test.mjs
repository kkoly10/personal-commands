import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

const root=fileURLToPath(new URL('../',import.meta.url)),win=process.platform==='win32';
const ps=path.join(process.env.SystemRoot??'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
const quote=s=>"'"+s.replaceAll("'","''")+"'";
async function owned(t){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-reconnect-feedback-owned-'));await fs.mkdir(path.join(dir,'runtime'));t.after(()=>fs.rm(dir,{recursive:true,force:true,maxRetries:10,retryDelay:100}));return dir;}

test('native startup diagnostic reads bounded fixed metadata and refuses malformed or private fields',{skip:!win},async t=>{
 const dir=await owned(t),file=path.join(dir,'startup-error.json');
 const read=()=>{const r=spawnSync(ps,['-NoProfile','-NonInteractive','-Command',`. ${quote(path.join(root,'native/windows/device-lifecycle.ps1'))};$v=Get-PcStartupFailure ${quote(dir)};if($null -eq $v){'null'}else{ConvertTo-Json -InputObject $v -Compress}`],{encoding:'utf8',timeout:10000,windowsHide:true});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);};
 for(const code of ['SELF_SIGNED_CERT_IN_CHAIN','WINDOWS_HELPER_FAILED','ERR_MODULE_NOT_FOUND','UPDATE_CHANNEL_RECOVERY_REQUIRED']){
  await fs.writeFile(file,JSON.stringify({at:new Date().toISOString(),phase:'startup_or_worker',processId:123,code,message:'PRIVATE_STDERR',token:'PRIVATE_CREDENTIAL'}));
  const value=read();assert.equal(value.code,code);assert.equal(value.processId,123);assert(!JSON.stringify(value).includes('PRIVATE'));
 }
 await fs.writeFile(file,JSON.stringify({at:new Date().toISOString(),phase:'startup_or_worker',processId:123,code:'PRIVATE_CREDENTIAL'}));assert.equal(read().code,'UNCLASSIFIED_FAILURE');
 for(const value of [{at:'not-a-date',phase:'startup_or_worker',processId:123},{at:new Date().toISOString(),phase:'other',processId:123},{at:new Date().toISOString(),phase:'startup_or_worker',processId:'123'}]){await fs.writeFile(file,JSON.stringify(value));assert.equal(read(),null);}
 await fs.writeFile(file,'x'.repeat(8193));assert.equal(read(),null);
 await fs.unlink(file);await fs.mkdir(file);assert.equal(read(),null);
});

test('recovery advice matches only the current release and works without any heartbeat',{skip:!win},async t=>{
 const dir=await owned(t),channel=path.join(dir,'release-channel.json'),file=path.join(dir,'worker-custody-recovery.json');
 const channelText='{"fixture":"current selection"}';
 await fs.writeFile(channel,channelText);
 const latch={version:1,at:new Date().toISOString(),code:'UPDATE_CHANNEL_RECOVERY_REQUIRED',
  releaseChannelSha256:createHash('sha256').update(channelText).digest('hex'),workerPid:123};
 const read=()=>{
  const r=spawnSync(ps,['-NoProfile','-NonInteractive','-Command',
   `. ${quote(path.join(root,'native/windows/device-lifecycle.ps1'))};Set-StrictMode -Version Latest;$ErrorActionPreference='Stop';Get-PcConnectionView -StateDir ${quote(dir)} | ConvertTo-Json -Compress`],
   {encoding:'utf8',timeout:10000,windowsHide:true});
  assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);
 };
 await fs.writeFile(file,JSON.stringify(latch));assert.equal(read().status,'recovery_required');
 await fs.writeFile(file,JSON.stringify({...latch,workerPid:'123'}));assert.equal(read().status,'offline');
 await fs.writeFile(file,JSON.stringify({...latch,privatePayload:'must not render'}));assert.equal(read().status,'offline');
 await fs.writeFile(file,JSON.stringify(latch));await fs.writeFile(channel,'{"fixture":"new signed selection"}');
 assert.equal(read().status,'offline');
});

for(const mode of ['pending','startup-failure','recovered'])test(`real owned Reconnect panel reports ${mode} without claiming unverified completion`,{skip:!win,timeout:15000},async t=>{
 const dir=await owned(t),markers=['KILL_SWITCH','PRIVATE_HUMAN'];for(const name of markers)await fs.writeFile(path.join(dir,'runtime',name),'owned preserve '+name);
 const panel=process.env.PC_RECONNECT_PANEL_SOURCE??path.join(root,'scripts/device-control.ps1');
 let source=await fs.readFile(panel,'utf8');
 source=source.replace(/^param\([^\n]*\)\r?\n/,`$StateDir=${quote(dir)};$TaskName='PC Owned Feedback No Live Task'\n`);
 source=source.replace(/^\. \(Join-Path \(Split-Path \$PSScriptRoot -Parent\) 'native\\windows\\([^']+)'\)\r?$/gm,(_line,name)=>'. '+quote(path.join(root,'native/windows',name)));
 const tail="try { [void]$form.ShowDialog() } finally { $timer.Dispose(); $form.Dispose() }";assert(source.includes(tail));
 source=source.replace(tail,`
$script:attempts=0;$script:fixtureConnection=@{status='offline';deviceId='owned'}
function Get-PcConnectionView {return $script:fixtureConnection}
function Set-PcConnectionAction {
 $script:attempts++
 if('${mode}' -eq 'startup-failure'){@{at=[DateTime]::UtcNow.ToString('o');phase='startup_or_worker';processId=123;code='SELF_SIGNED_CERT_IN_CHAIN';message='PRIVATE_STDERR'}|ConvertTo-Json -Compress|Set-Content -LiteralPath (Join-Path $StateDir 'startup-error.json')}
}
$script:before=$null;$script:after=$null
$probeTimer=New-Object Windows.Forms.Timer;$probeTimer.Interval=2300
$probeTimer.Add_Tick({
 $probeTimer.Stop()
 if('${mode}' -eq 'recovered'){$script:fixtureConnection=@{status='connected';deviceId='owned';updatedAt=[DateTime]::UtcNow.ToString('o');control=@{effectiveMode='developer';configuredMode='developer'}}}
 & $refresh;$script:after=$label.Text;$form.Close()
})
$form.Add_Shown({$restartButton.PerformClick();$script:before=$label.Text;$probeTimer.Start()})
try {[void]$form.ShowDialog();@{before=$script:before;after=$script:after;attempts=$script:attempts;labelHeight=$label.Height}|ConvertTo-Json -Compress}
finally {$probeTimer.Dispose();$timer.Dispose();$form.Dispose()}
`);
 const script=path.join(dir,'owned-panel.ps1');await fs.writeFile(script,source);
 const r=spawnSync(ps,['-NoProfile','-WindowStyle','Hidden','-File',script],{encoding:'utf8',timeout:12000,windowsHide:false});assert.equal(r.status,0,r.stderr||r.stdout);
 const actual=JSON.parse(r.stdout.trim());t.diagnostic(JSON.stringify(actual));assert.equal(actual.attempts,1);assert(!JSON.stringify(actual).includes('PRIVATE_STDERR'));
 if(mode==='startup-failure'){assert.match(actual.before,/Reconnect worker failed to start: SELF_SIGNED_CERT_IN_CHAIN/);assert.match(actual.after,/SELF_SIGNED_CERT_IN_CHAIN/);}
 else{assert.match(actual.before,/Reconnect requested; waiting for a verified worker heartbeat/);if(mode==='recovered')assert.match(actual.after,/Reconnect verified by a fresh running-worker heartbeat/);else assert.match(actual.after,/Reconnect requested; waiting/);}
 assert.doesNotMatch(actual.before,/Reconnect verified/);
 for(const name of markers)assert.equal(await fs.readFile(path.join(dir,'runtime',name),'utf8'),'owned preserve '+name);
 assert.equal(await fs.stat(path.join(dir,'runtime/full-control.json')).then(()=>true,()=>false),false);
});
