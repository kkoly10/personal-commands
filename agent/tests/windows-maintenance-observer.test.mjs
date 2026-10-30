import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {observeProtectedMaintenance} from '../src/platform/windows-maintenance-observer.mjs';
import {windowsPowerShellChildEnv} from '../src/platform/windows-powershell-environment.mjs';

const id='a'.repeat(64),requestSha256='b'.repeat(64),request={stateDir:path.resolve('owned-test-state'),platform:'win32',requests:[{id,requestSha256}]};
const response=(state='completed')=>({version:1,storageVerified:true,jobs:[{id,requestSha256,state,completed:state==='completed',executionEnded:state==='completed'}]});
test('protected observer accepts exact bounded metadata and leaves noncompleted lifetime unconfirmed',async()=>{
 for(const state of ['absent','submitted','running','completed','failed','cancelled','unknown','reconciliation_required']){
  const rows=await observeProtectedMaintenance(request,{invoke:async input=>{assert.deepEqual(input,{stateDir:request.stateDir,requests:request.requests});return response(state);}});
  assert.equal(rows.get(id).completed,state==='completed');assert.deepEqual(Object.keys(rows.get(id)).sort(),['completed','executionEnded','id','requestSha256','state']);
 }
 const knownFailure=response('failed');knownFailure.jobs[0].executionEnded=true;const rows=await observeProtectedMaintenance(request,{invoke:async()=>knownFailure});assert.equal(rows.get(id).completed,false);assert.equal(rows.get(id).executionEnded,true);assert.equal(rows.get(id).state,'failed');
});
test('observer rejects mismatched, duplicate, unverified, unbounded or extra output metadata',async()=>{
 for(const change of [r=>r.storageVerified=false,r=>r.jobs[0].requestSha256='0'.repeat(64),r=>r.jobs[0].id='0'.repeat(64),r=>r.jobs.push({...r.jobs[0]}),r=>r.jobs[0].state='future',r=>r.jobs[0].completed=false,r=>r.jobs[0].stdout='private-output',r=>r.ticket='private-ticket',r=>r.jobs=[]]){
  const r=response();change(r);await assert.rejects(observeProtectedMaintenance(request,{invoke:async()=>r}),{code:'MAINTENANCE_LIFETIME_UNAVAILABLE'});
 }
 for(const state of ['unknown','running','cancelled']){const r=response(state);r.jobs[0].executionEnded=true;await assert.rejects(observeProtectedMaintenance(request,{invoke:async()=>r}),{code:'MAINTENANCE_LIFETIME_UNAVAILABLE'});}
 await assert.rejects(observeProtectedMaintenance({...request,requests:[...request.requests,...request.requests]},{invoke:async()=>assert.fail('invalid input must not invoke helper')}),{code:'MAINTENANCE_LIFETIME_UNAVAILABLE'});
 await assert.rejects(observeProtectedMaintenance(request,{invoke:async()=>{throw Error('private exception');}}),error=>error.code==='MAINTENANCE_LIFETIME_UNAVAILABLE'&&!JSON.stringify(error).includes('private exception'));
});

test('exact fixed PowerShell observer validates broker v1/v2 formats with all storage dependencies stubbed',{skip:process.platform!=='win32'},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-observer-protocol-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const file=path.join(dir,'fixture.ps1');await fs.writeFile(file,String.raw`
$ErrorActionPreference='Stop'
$tokens=$null;$errors=$null;$ast=[Management.Automation.Language.Parser]::ParseFile($args[0],[ref]$tokens,[ref]$errors);if($errors.Count){throw 'PARSE_FAILED'}
foreach($name in @('Read-ObservationProtectedJson','Read-CompletedMaintenanceLifetime')){$found=$ast.Find({param($n)$n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $name},$true);if(-not $found){throw 'FUNCTION_MISSING'};Invoke-Expression $found.Extent.Text}
function Assert-MaintenanceCanonicalPath {if($script:reparse){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}}
function Test-AdministratorOwnedPath {return -not $script:unprotected}
function Test-Path {param([string]$LiteralPath) if($script:absent -eq 'job' -and $LiteralPath -notmatch '\.json$'){return $false};if($script:absent -eq 'result' -and $LiteralPath.EndsWith('result.json')){return $false};return $true}
function Read-MaintenanceBytes {return ,$script:localBytes}
function Get-MaintenanceBytesHash([byte[]]$Bytes){$h=[Security.Cryptography.SHA256]::Create();try{return ([BitConverter]::ToString($h.ComputeHash($Bytes))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}}
function Read-MaintenanceJson([string]$Path){if($Path.EndsWith('request.json')){return $script:protectedRequest};return $script:result}
$state='C:\observer-synthetic\state';$storage='C:\observer-synthetic\protected';$owner='S-1-5-21-synthetic';$id='a'*64
function Reset-Fixture {
 $script:absent=$null;$script:reparse=$false;$script:unprotected=$false
 $local=[ordered]@{version=2;id=$id;tool='system.admin.exec';ownerHash=('c'*64);executorBasis='existing_enrolled_executor';cloudRequestId='bcb00672-1a8b-4b6a-845a-034bacda1d97';cloudFingerprint=('d'*64);adminTicket='payload.signature';adminArgsCanonical='{"privateArguments":"never emit"}';createdAt='2026-10-30T00:00:00Z';stopPaths=@('original-control');helperSha256='41b25b0981f1762bacdadf5d535b2ab920bea3693226bd081e410a051df0376c'}
 $script:localBytes=[Text.Encoding]::UTF8.GetBytes(($local|ConvertTo-Json -Depth 15 -Compress));$script:binding=[pscustomobject]@{id=$id;requestSha256=(Get-MaintenanceBytesHash $script:localBytes)}
 $script:protectedRequest=($local|ConvertTo-Json -Depth 15 -Compress|ConvertFrom-Json);$script:protectedRequest.adminTicket=$null;$script:protectedRequest.stopPaths=@('broker-derived-control')
 $script:protectedRequest|Add-Member resultOwnerSid $owner;$script:protectedRequest|Add-Member authorityRoot (Join-Path $state ('maintenance\'+$id));$script:protectedRequest|Add-Member ticketSha256 (Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes('payload.signature')))
 $script:protectedRequest|Add-Member processHostSha256 'ffcb8f2a138300c17acf976e8b24cdebabd8d6b839e098487d835799b9683bef'
 $script:result=[pscustomobject]@{version=2;id=$id;cloudRequestId=$local.cloudRequestId;fingerprint=$local.cloudFingerprint;state='completed';reasonCode='';elevatedObserved=$true;exitCode=0;payloadBytesVerified=$true;stdoutSha256=('e'*64);stderrSha256=('f'*64);completionScope='ADMIN_PROCESS_EXIT';updatedAt='2026-10-30T00:01:00Z';privateOutput='never emit'}
}
$checks=@();Reset-Fixture;$observed=Read-CompletedMaintenanceLifetime $state $storage $owner $binding
$checks+=@{name='v2_ticket_redaction_bound_by_exact_hash';passed=($observed.completed -eq $true -and $observed.executionEnded -eq $true -and @($observed.Keys).Count -eq 5 -and ($observed|ConvertTo-Json -Compress) -notmatch 'private|ticket|Arguments|Output')}
foreach($status in @('running','failed','cancelled','unknown')){Reset-Fixture;$script:result.state=$status;$observed=Read-CompletedMaintenanceLifetime $state $storage $owner $binding;$checks+=@{name=('noncompleted_'+$status);passed=($observed.completed -eq $false)}}
foreach($missing in @('job','result')){Reset-Fixture;$script:absent=$missing;$observed=Read-CompletedMaintenanceLifetime $state $storage $owner $binding;$checks+=@{name=('missing_'+$missing);passed=($observed.state -ceq 'absent' -and $observed.completed -eq $false)}}
foreach($code in @(1,7)){Reset-Fixture;$script:result.state='failed';$script:result.reasonCode='ADMIN_COMMAND_FAILED';$script:result.exitCode=$code;$observed=Read-CompletedMaintenanceLifetime $state $storage $owner $binding;$checks+=@{name=('known_admin_failed_exit_'+$code);passed=($observed.state -ceq 'failed' -and $observed.completed -eq $false -and $observed.executionEnded -eq $true)}}
foreach($case in @(@{name='process_host_internal_125';change={$script:result.exitCode=125}},@{name='negative_ntstatus';change={$script:result.exitCode=-1073741819}},@{name='zero_exit_wrong_state';change={$script:result.exitCode=0}},@{name='restart_code_wrong_state';change={$script:result.exitCode=3010}},@{name='unsigned_ntstatus';change={$script:result.exitCode=[long]3221225477}},@{name='nonnumeric_exit';change={$script:result.exitCode='7'}},@{name='ambiguous_failed_reason';change={$script:result.reasonCode='ADMIN_EXECUTION_FAILED'}},@{name='unknown_after_dispatch';change={$script:result.state='unknown'}},@{name='wrong_process_host_contract';change={$script:protectedRequest.processHostSha256='0'*64}},@{name='different_helper_protocol';change={$local=$script:localBytes|ForEach-Object {$_};$local=ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString([byte[]]$local));$local.helperSha256='0'*64;$script:protectedRequest.helperSha256='0'*64;$script:localBytes=[Text.Encoding]::UTF8.GetBytes(($local|ConvertTo-Json -Depth 15 -Compress));$script:binding.requestSha256=Get-MaintenanceBytesHash $script:localBytes}})){
 Reset-Fixture;$script:result.state='failed';$script:result.reasonCode='ADMIN_COMMAND_FAILED';$script:result.exitCode=7;& $case.change;$blocked=$false;try{$observed=Read-CompletedMaintenanceLifetime $state $storage $owner $binding;$blocked=($observed.executionEnded -eq $false -and $observed.completed -eq $false)}catch{$blocked=$true};$checks+=@{name=$case.name;passed=$blocked}
}
foreach($case in @(@{name='ticket_hash_mismatch';change={$script:protectedRequest.ticketSha256='0'*64}},@{name='ticket_not_redacted';change={$script:protectedRequest.adminTicket='payload.signature'}},@{name='original_argument_changed';change={$script:protectedRequest.adminArgsCanonical='different'}},@{name='owner_changed';change={$script:protectedRequest.resultOwnerSid='other'}},@{name='unprotected_metadata';change={$script:unprotected=$true}},@{name='reparse_path';change={$script:reparse=$true}},@{name='local_bytes_changed';change={$script:localBytes=[Text.Encoding]::UTF8.GetBytes('{}')}},@{name='result_request_mismatch';change={$script:result.cloudRequestId='other'}},@{name='result_fingerprint_mismatch';change={$script:result.fingerprint='0'*64}},@{name='completed_nonzero_exit';change={$script:result.exitCode=7}},@{name='payload_unverified';change={$script:result.payloadBytesVerified=$false}},@{name='bad_scope';change={$script:result.completionScope='other'}},@{name='bad_timestamp';change={$script:result.updatedAt='invalid'}})){
 Reset-Fixture;& $case.change;$rejected=$false;try{$null=Read-CompletedMaintenanceLifetime $state $storage $owner $binding}catch{$rejected=$true};$checks+=@{name=$case.name;passed=$rejected}
}
$plans=@{probe=@();image_check=@('dism.exe');image_scan=@('dism.exe');image_repair=@('dism.exe');system_verify=@('sfc.exe');system_repair=@('dism.exe','sfc.exe');portable_os_reset=@('registry.portable_os_reset');signed_driver_install=@('windows.driver_update');upgrade_diagnostics=@('windows.upgrade_diagnostics');admin_operation=@('windows.admin_operation')}
foreach($plan in $plans.Keys){Reset-Fixture;$local=[ordered]@{version=1;id=$id;ownerHash=('c'*64);executorBasis='existing_enrolled_executor';plan=$plan;fingerprint=('d'*64)};$script:localBytes=[Text.Encoding]::UTF8.GetBytes(($local|ConvertTo-Json -Compress));$script:binding.requestSha256=Get-MaintenanceBytesHash $script:localBytes;$script:protectedRequest=$local|ConvertTo-Json -Compress|ConvertFrom-Json;$script:protectedRequest|Add-Member resultOwnerSid $owner;$script:protectedRequest|Add-Member authorityRoot (Join-Path $state ('maintenance\'+$id));$steps=@();$i=0;foreach($command in $plans[$plan]){$steps+=@{index=$i;command=$command;exitCode=0};$i++};$scope=if($plan -eq 'signed_driver_install'){'DEVICE_AND_DRIVER_ASSOCIATION_READBACK'}elseif($plan -eq 'upgrade_diagnostics'){'WINDOWS_UPGRADE_DIAGNOSTIC_SNAPSHOT'}elseif($plan -eq 'admin_operation'){'EXACT_ADMIN_TARGET_READBACK'}else{'OS_COMMAND_EXIT'};$script:result=[pscustomobject]@{version=1;id=$id;fingerprint=('d'*64);plan=$plan;state='completed';elevatedObserved=$true;steps=$steps;completionScope=$scope;updatedAt='2026-10-30T00:01:00Z'};$observed=Read-CompletedMaintenanceLifetime $state $storage $owner $binding;$checks+=@{name=('v1_completed_'+$plan);passed=($observed.completed -eq $true)}
}
[ordered]@{syntheticOnly=$true;deviceStateRead=$false;storageDependenciesStubbed=$true;checks=$checks;passed=@($checks|Where-Object {$_.passed}).Count;failed=@($checks|Where-Object {-not $_.passed}).Count}|ConvertTo-Json -Depth 6 -Compress
if(@($checks|Where-Object {-not $_.passed}).Count){exit 1}
`);
 const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
 const output=execFileSync(ps,['-NoLogo','-NoProfile','-NonInteractive','-File',file,fileURLToPath(new URL('../src/platform/windows-maintenance-observer.ps1',import.meta.url))],{windowsHide:true,timeout:10000,maxBuffer:65536,encoding:'utf8',env:windowsPowerShellChildEnv(ps)});
 const result=JSON.parse(output.replace(/^\uFEFF/,''));assert.equal(result.failed,0,output);assert.equal(result.passed,42);assert.equal(result.deviceStateRead,false);
});
