import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('native installer receipt preserves saved enrollment, native stderr/exit and exact safe resume paths',{skip:process.platform!=='win32'?'Windows PowerShell parser fixture requires Windows':false},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-enrollment-recovery-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const installer=fileURLToPath(new URL('../scripts/install-windows-device.ps1',import.meta.url)),literal=value=>"'"+value.replaceAll("'","''")+"'";
 const script=path.join(root,'qualify.ps1'),nativeFixture=path.join(root,'owned-enrollment.mjs');
 const receipt={error:{code:'DEVICE_NETWORK_TIMEOUT'},enrollmentConfirmed:true,deviceId:'cdd440c8-12f0-4ef0-9dfe-f021f012c8cf',invitationRetryAllowed:false};
 await fs.writeFile(nativeFixture,'console.error('+JSON.stringify(JSON.stringify(receipt))+');process.exitCode=23;\n',{mode:0o600});
 await fs.writeFile(script,String.raw`$ErrorActionPreference='Stop'
$tokens=$null;$errors=$null
$tree=[System.Management.Automation.Language.Parser]::ParseFile(${literal(installer)},[ref]$tokens,[ref]$errors)
if($errors.Count){throw 'Installer parse failed'}
foreach($name in @('Invoke-PcNativeCommand','Get-PcEnrollmentFailureMessage','Invoke-PcEnrollmentCommand')){
 $function=$tree.Find({param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $name},$true)
 if(-not $function){throw 'Enrollment helper missing'}
 . ([ScriptBlock]::Create($function.Extent.Text))
}
$node="C:\Owned folder's tools\node.exe"
$entry="C:\Owned folder's release\scripts\enroll-cloud-device.mjs"
$known=${literal(JSON.stringify(receipt))}
$message=Get-PcEnrollmentFailureMessage -Lines @('unstructured sanitized diagnostic',$known) -NodePath $node -EnrollmentScript $entry
if($message -notmatch 'Pairing is saved' -or $message -notmatch 'Do not choose another connection file' -or $message -notmatch '--resume-fleet-bootstrap'){throw 'Saved enrollment must offer recovery without a new invitation'}
$expected="& 'C:\Owned folder''s tools\node.exe' 'C:\Owned folder''s release\scripts\enroll-cloud-device.mjs' --resume-fleet-bootstrap"
if(-not $message.Contains($expected)){throw 'Resume command must preserve exact literal paths'}
$managed='{"error":{"code":"PAIRING_OUTCOME_UNKNOWN"},"pairingProtocolVersion":2,"invitationRetryAllowed":true,"retrySameConnectionFile":true}'
$connection="C:\Owned folder's download\connection.pcdevice"
$managedMessage=Get-PcEnrollmentFailureMessage -Lines @($managed) -NodePath $node -EnrollmentScript $entry -ConnectionFile $connection
$managedExpected="& 'C:\Owned folder''s tools\node.exe' 'C:\Owned folder''s release\scripts\enroll-cloud-device.mjs' 'C:\Owned folder''s download\connection.pcdevice'"
if(-not $managedMessage.Contains($managedExpected) -or $managedMessage -notmatch 'Do not choose another invitation' -or $managedMessage -match '--resume-fleet-bootstrap'){throw 'Managed unknown response must recover only the exact saved enrollment command'}
foreach($unknown in @('not JSON','{"error":{"code":"PAIRING_OUTCOME_UNKNOWN"}}','{"enrollmentConfirmed":true,"deviceId":"invalid","invitationRetryAllowed":false}','{"enrollmentConfirmed":true,"deviceId":"cdd440c8-12f0-4ef0-9dfe-f021f012c8cf","invitationRetryAllowed":true}')){
 $message=Get-PcEnrollmentFailureMessage -Lines @($unknown) -NodePath $node -EnrollmentScript $entry
 if($message -match '--resume-fleet-bootstrap' -or $message -notmatch 'do not blindly retry'){throw 'Unknown enrollment cannot masquerade as saved setup'}
}
$actual=Invoke-PcEnrollmentCommand -NodePath ${literal(process.execPath)} -EnrollmentScript ${literal(nativeFixture)} -ConnectionFile 'owned-unused-setup.pcdevice'
if($actual.ExitCode -ne 23 -or $actual.LaunchFailed){throw 'Native stderr receipt and original nonzero exit must survive capture'}
$success=Invoke-PcNativeCommand -Executable ${literal(process.execPath)} -Arguments @('-e','process.exit(0)')
$failure=Invoke-PcNativeCommand -Executable ${literal(process.execPath)} -Arguments @('-e','process.exit(7)')
if($success.ExitCode -ne 0 -or $failure.ExitCode -ne 7){throw 'Native success and failure must use the child process handle'}
$message=Get-PcEnrollmentFailureMessage -Lines $actual.Lines -NodePath $node -EnrollmentScript $entry
if($message -notmatch 'Pairing is saved'){throw 'Actual native stderr JSON must reach the saved-enrollment renderer'}
$missing=Invoke-PcEnrollmentCommand -NodePath ${literal(path.join(root,'missing-node.exe'))} -EnrollmentScript ${literal(nativeFixture)} -ConnectionFile 'owned-unused-setup.pcdevice'
if(-not $missing.LaunchFailed){throw 'Failed native process creation cannot inherit a stale success exit'}
if($ErrorActionPreference -ne 'Stop'){throw 'Native receipt capture must restore fail-fast behavior'}
[pscustomobject]@{savedEnrollmentReceipt=$true;literalPaths=$true;managedSameFileRecovery=$true;unknownEnrollmentPreserved=$true;nativeCommandCaptured=$true;installerExecuted=$false;taskChanged=$false}|ConvertTo-Json -Compress
`,{mode:0o600});
 const powershell=path.join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
 const result=JSON.parse(execFileSync(powershell,['-NoProfile','-NonInteractive','-File',script],{encoding:'utf8',timeout:15000}));
 for(const name of ['savedEnrollmentReceipt','literalPaths','managedSameFileRecovery','unknownEnrollmentPreserved','nativeCommandCaptured'])assert.equal(result[name],true,name);
 assert.equal(result.installerExecuted,false);assert.equal(result.taskChanged,false);
});
