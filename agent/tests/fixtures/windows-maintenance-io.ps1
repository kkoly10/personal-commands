param([Parameter(Mandatory=$true)][string]$AgentRoot,[Parameter(Mandatory=$true)][string]$OutputRoot)
$ErrorActionPreference='Stop'
$files=@('src\platform\windows-maintenance.ps1','src\platform\windows-maintenance-broker.ps1','src\platform\windows-maintenance-readiness.ps1','src\platform\windows-portable-os.ps1','src\platform\windows-signed-driver.ps1','src\platform\windows-driver-update.ps1','scripts\install-windows-maintenance.ps1')
foreach($name in $files){$tokens=$null;$errors=$null;$null=[Management.Automation.Language.Parser]::ParseFile((Join-Path $AgentRoot $name),[ref]$tokens,[ref]$errors);if(@($errors).Count -ne 0){throw ('PARSE_FAILED: '+$name+' '+(@($errors)|ForEach-Object {$_.Message} | Out-String))}}
. (Join-Path $AgentRoot 'src\platform\windows-maintenance-readiness.ps1')
$small=Join-Path $OutputRoot 'bounded.json';[IO.File]::WriteAllText($small,'{"value":1}')
if((Read-MaintenanceJson $small 32).value -ne 1){throw 'READBACK_FAILED'}
$large=Join-Path $OutputRoot 'large.json';[IO.File]::WriteAllText($large,('x'*200))
$blocked=$false;try{Read-MaintenanceBytes $large 32 | Out-Null}catch{$blocked=$_.Exception.Message -eq 'MAINTENANCE_INPUT_TOO_LARGE'}
if(-not $blocked){throw 'SIZE_LIMIT_FAILED'}
if(Test-AdministratorOwnedPath $OutputRoot){throw 'FIXTURE_EXPECTS_USER_OWNED_TEMP'}
$target=Join-Path $OutputRoot 'must-not-be-trusted.json'
$blocked=$false;try{Write-MaintenanceProtectedBytes -Path $target -Bytes ([Text.Encoding]::UTF8.GetBytes('test')) -ReaderSid ([Security.Principal.WindowsIdentity]::GetCurrent().User.Value)}catch{$blocked=$_.Exception.Message -eq 'MAINTENANCE_DIRECTORY_UNPROTECTED'}
if(-not $blocked -or (Test-Path -LiteralPath $target)){throw 'UNPROTECTED_WRITE_ACCEPTED'}
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$descriptor=New-MaintenanceSecurity -Directory $false -ReaderSid $sid
if($descriptor.GetOwner([Security.Principal.SecurityIdentifier]).Value -cne 'S-1-5-32-544' -or -not $descriptor.AreAccessRulesProtected){throw 'ACL_TEMPLATE_INVALID'}
foreach($rule in $descriptor.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){if($rule.IdentityReference.Value -eq $sid -and ($rule.FileSystemRights -band [Security.AccessControl.FileSystemRights]::Write) -ne 0){throw 'READER_CAN_WRITE'}}
# Validate the exact FileSecurity constructor on owned fixture data without
# assigning an administrator owner or claiming privileged installation.
$own=New-Object Security.AccessControl.FileSecurity
$own.SetOwner([Security.Principal.WindowsIdentity]::GetCurrent().User)
$own.SetAccessRuleProtection($true,$false)
$own.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule([Security.Principal.WindowsIdentity]::GetCurrent().User,'FullControl','Allow')))
$owned=Join-Path $OutputRoot 'atomic-owned-fixture.bin'
$stream=New-Object IO.FileStream($owned,[IO.FileMode]::CreateNew,[Security.AccessControl.FileSystemRights]::Write,[IO.FileShare]::None,4096,[IO.FileOptions]::WriteThrough,$own)
try{$stream.WriteByte(7);$stream.Flush($true)}finally{$stream.Dispose()}
if([IO.File]::ReadAllBytes($owned)[0] -ne 7){throw 'ATOMIC_CREATE_FAILED'}
[ordered]@{scriptsParsed=$files.Count;boundedRead=$true;oversizeRejected=$true;userSpoolRejected=$true;administratorAclTemplate=$true;atomicFileSecurityConstructor=$true;administratorInstallationTested=$false} | ConvertTo-Json -Compress
