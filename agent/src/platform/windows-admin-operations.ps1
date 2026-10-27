# Typed privileged operations. This library is hash-pinned in the enrolled,
# administrator-owned broker. It never accepts an executable or command string.
function Assert-AdminFields($Operation,[string[]]$Fields) {
 if($null -eq $Operation){throw 'MAINTENANCE_ADMIN_ARGUMENTS_INVALID'}
 $names=@($Operation.PSObject.Properties.Name)
 if($names.Count -ne $Fields.Count -or @($names|Where-Object {$_ -notin $Fields}).Count){throw 'MAINTENANCE_ADMIN_ARGUMENTS_INVALID'}
 foreach($name in $Fields){$v=$Operation.$name;if($v -isnot [string] -or $v.Length -eq 0 -or $v.Length -gt 512 -or $v -cne $v.Trim() -or $v -match '[\x00-\x1f\x7f]'){throw 'MAINTENANCE_ADMIN_ARGUMENTS_INVALID'}}
}
function Assert-AdminOperation($Request) {
 if($Request.plan -cne 'admin_operation' -or $Request.adminOperationJson -isnot [string] -or ([Text.Encoding]::UTF8.GetByteCount($Request.adminOperationJson)) -gt 8192 -or $Request.expectedHostname -cne [Environment]::MachineName){throw 'MAINTENANCE_ADMIN_TARGET_INVALID'}
 $fingerprint=Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes(('admin_operation'+"`n"+$Request.expectedHostname+"`n"+$Request.adminOperationJson)))
 if($Request.fingerprint -cne $fingerprint){throw 'MAINTENANCE_ADMIN_ARGUMENTS_INVALID'}
 $o=ConvertFrom-Json -InputObject $Request.adminOperationJson
 switch -CaseSensitive ($o.kind) {
  'network_adapter' {
   Assert-AdminFields $o @('kind','action','instanceId','expectedName','expectedDriverVersion')
   if($o.action -cnotin @('enable','disable') -or $o.instanceId -notmatch '^[A-Za-z0-9_&{}#.()+\\-]+$' -or -not $o.instanceId.Contains('\') -or $o.expectedName.Length -gt 256 -or $o.expectedDriverVersion -notmatch '^\d+(?:\.\d+){1,7}$' -or $o.expectedDriverVersion.Length -gt 64){throw 'MAINTENANCE_ADMIN_ARGUMENTS_INVALID'}
  }
  'service_control' {
   Assert-AdminFields $o @('kind','action','serviceName','expectedName','expectedBinarySha256')
   if($o.action -cnotin @('start','stop','automatic','manual','disabled') -or $o.serviceName -notmatch '^[A-Za-z0-9_. -]{1,128}$' -or $o.expectedName.Length -gt 256 -or $o.expectedBinarySha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'MAINTENANCE_ADMIN_ARGUMENTS_INVALID'}
  }
  'driver_package_remove' {
   Assert-AdminFields $o @('kind','publishedName','expectedInfSha256')
   if($o.publishedName -cnotmatch '^oem\d{1,5}\.inf$' -or $o.expectedInfSha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'MAINTENANCE_ADMIN_ARGUMENTS_INVALID'}
  }
  default {throw 'MAINTENANCE_ADMIN_ARGUMENTS_INVALID'}
 }
 return $o
}
function Get-AdminConnectivity {
 $adapters=@(Get-NetAdapter -IncludeHidden -ErrorAction Stop|Where-Object {$_.Status -eq 'Up'}|ForEach-Object {[pscustomobject]@{guid=[string]$_.InterfaceGuid;index=[int]$_.ifIndex;name=[string]$_.Name}})
 if(@($adapters|Where-Object {[string]::IsNullOrWhiteSpace($_.guid)}).Count){throw 'MAINTENANCE_ADMIN_NETWORK_STATE_UNKNOWN'}
 $addresses=@(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop|Where-Object {$_.AddressState -eq 'Preferred'}|ForEach-Object {[pscustomobject]@{index=[int]$_.InterfaceIndex;address=[string]$_.IPAddress}})
 $routes=@(Get-NetRoute -PolicyStore ActiveStore -ErrorAction Stop|Where-Object {$_.DestinationPrefix -in @('0.0.0.0/0','::/0')}|ForEach-Object {[pscustomobject]@{index=[int]$_.InterfaceIndex;prefix=[string]$_.DestinationPrefix}})
 return [ordered]@{adapters=$adapters;addresses=$addresses;routes=$routes}
}
function Test-AdminConnectivityPreserved($Before,$After) {
 foreach($a in @($Before.adapters)){if(@($After.adapters|Where-Object {$_.guid -ceq $a.guid}).Count -ne 1){return $false}}
 foreach($a in @($Before.addresses|Where-Object {$_.address -ne '127.0.0.1' -and $_.address -notlike '169.254.*'})){if(@($After.addresses|Where-Object {$_.index -eq $a.index -and $_.address -ceq $a.address}).Count -ne 1){return $false}}
 return $true
}
function Assert-AdminNetworkTransition($Operation,$State,$Network) {
 if($State.instanceId -cne $Operation.instanceId -or $State.name -cne $Operation.expectedName -or $State.driverVersion -cne $Operation.expectedDriverVersion -or $State.class -cne 'Net' -or $State.signed -ne $true){throw 'MAINTENANCE_ADMIN_TARGET_CHANGED'}
 if($State.problemCode -notin @(0,22)){throw 'MAINTENANCE_ADMIN_DEVICE_PROBLEM'}
 if($Operation.action -eq 'disable' -and $State.problemCode -ne 22){
  if($State.adapterCount -ne 1 -or $State.adapterStatus -notin @('Disconnected','Disabled') -or $State.interfaceIndex -lt 1){throw 'MAINTENANCE_ADMIN_ACTIVE_NETWORK_PROTECTED'}
  if(@($Network.adapters|Where-Object {$_.index -eq $State.interfaceIndex}).Count -gt 0 -or @($Network.routes|Where-Object {$_.index -eq $State.interfaceIndex}).Count -gt 0 -or @($Network.addresses|Where-Object {$_.index -eq $State.interfaceIndex -and $_.address -ne '0.0.0.0' -and $_.address -notlike '169.254.*'}).Count -gt 0){throw 'MAINTENANCE_ADMIN_ACTIVE_NETWORK_PROTECTED'}
  if(@($Network.adapters|Where-Object {$_.index -ne $State.interfaceIndex}).Count -eq 0){throw 'MAINTENANCE_ADMIN_LAST_LINK_PROTECTED'}
 }
}
function Get-AdminNetworkDevice($Operation) {
 $dev=@(Get-PnpDevice -InstanceId $Operation.instanceId -ErrorAction Stop|Where-Object {$_.InstanceId -ceq $Operation.instanceId})
 $cim=@(Get-CimInstance Win32_PnPEntity -ErrorAction Stop|Where-Object {$_.PNPDeviceID -ceq $Operation.instanceId})
 $driver=@(Get-CimInstance Win32_PnPSignedDriver -ErrorAction Stop|Where-Object {$_.DeviceID -ceq $Operation.instanceId})
 if($dev.Count -ne 1 -or $cim.Count -ne 1 -or $driver.Count -ne 1){throw 'MAINTENANCE_ADMIN_TARGET_AMBIGUOUS'}
 $adapter=@(Get-NetAdapter -IncludeHidden -ErrorAction Stop|Where-Object {$_.PnPDeviceID -ceq $Operation.instanceId})
 return [ordered]@{instanceId=[string]$dev[0].InstanceId;name=[string]$dev[0].FriendlyName;class=[string]$dev[0].Class;problemCode=[int]$cim[0].ConfigManagerErrorCode;signed=[bool]$driver[0].IsSigned;driverVersion=[string]$driver[0].DriverVersion;adapterCount=$adapter.Count;adapterStatus=if($adapter.Count -eq 1){[string]$adapter[0].Status}else{'unavailable'};interfaceIndex=if($adapter.Count -eq 1){[int]$adapter[0].ifIndex}else{-1}}
}
function Assert-AdminServiceTransition($Operation,$State) {
 if($State.name -cne $Operation.serviceName -or $State.displayName -cne $Operation.expectedName -or $State.binarySha256 -cne $Operation.expectedBinarySha256){throw 'MAINTENANCE_ADMIN_TARGET_CHANGED'}
 if($State.serviceType -ne 'Own Process' -or $State.signed -ne $true -or $State.binaryProtected -ne $true -or $State.configurationProtected -ne $true -or $State.binaryInProgramFiles -ne $true -or $State.runningDependents -gt 0){throw 'MAINTENANCE_ADMIN_SERVICE_PROTECTED'}
 # OS, security, remote control, transport and broker infrastructure need their
 # own supported management APIs; this generic service plan never touches them.
 if(($State.name+' '+$State.displayName+' '+$State.binaryPath+' '+$State.publisher) -match '(?i)Personal.?Commands|Sentinel|Huntress|Defender|Security|Antivirus|CrowdStrike|Sophos|ESET|Bitdefender|Malware|McAfee|Symantec|Norton|Trend.?Micro|Cylance|Carbon.?Black|Elastic.?Agent|Tanium|Fortinet|Ninja|Tactical|Mesh.?Agent|MeshCentral|Intune|Endpoint|Remote.?Desktop|TeamViewer|AnyDesk|ConnectWise|ScreenConnect|Splashtop|RustDesk|Network|Wireless|Wi.?Fi|WLAN|DHCP|DNS|VPN|RemoteAccess|Microsoft Corporation'){throw 'MAINTENANCE_ADMIN_SERVICE_PROTECTED'}
}
function Get-AdminServiceState($Operation) {
 $services=@(Get-CimInstance Win32_Service -ErrorAction Stop|Where-Object {$_.Name -ceq $Operation.serviceName})
 if($services.Count -ne 1){throw 'MAINTENANCE_ADMIN_TARGET_AMBIGUOUS'}
 $s=$services[0];$binary=''
 if($s.PathName -match '^"([A-Za-z]:\\[^"\r\n]+\.exe)"(?:\s.*)?$'){$binary=$Matches[1]}
 elseif($s.PathName -match '^([A-Za-z]:\\[^"\r\n]+?\.exe)(?:\s.*)?$'){$binary=$Matches[1]}
 else{throw 'MAINTENANCE_ADMIN_SERVICE_PROTECTED'}
 Assert-MaintenanceCanonicalPath $binary
 $signature=Get-AuthenticodeSignature -LiteralPath $binary -ErrorAction Stop
 $pf=[Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFiles)
 $pf86=[Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFilesX86)
 $inPrograms=$binary.StartsWith($pf+'\',[StringComparison]::OrdinalIgnoreCase) -or ($pf86 -and $binary.StartsWith($pf86+'\',[StringComparison]::OrdinalIgnoreCase))
 $programRoot=if($pf86 -and $binary.StartsWith($pf86+'\',[StringComparison]::OrdinalIgnoreCase)){$pf86}else{$pf}
 $protected=Test-AdminBinaryHierarchyProtected $binary $programRoot
 $configurationProtected=Test-AdminServiceConfigurationProtected $Operation.serviceName
 $controller=Get-Service -Name $Operation.serviceName -ErrorAction Stop
 return [ordered]@{name=[string]$s.Name;displayName=[string]$s.DisplayName;state=[string]$s.State;startMode=[string]$s.StartMode;serviceType=[string]$s.ServiceType;binaryPath=$binary;binarySha256=(Get-FileHash -LiteralPath $binary -Algorithm SHA256).Hash.ToLowerInvariant();signed=($signature.Status -eq 'Valid');publisher=if($signature.SignerCertificate){[string]$signature.SignerCertificate.Subject}else{''};binaryProtected=[bool]$protected;configurationProtected=[bool]$configurationProtected;binaryInProgramFiles=[bool]$inPrograms;runningDependents=@($controller.DependentServices|Where-Object {$_.Status -ne 'Stopped'}).Count}
}
function Get-AdminDriverRemovalState($Operation) {
 $inf=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::Windows)) ('INF\'+$Operation.publishedName)
 if(-not(Test-Path -LiteralPath $inf)){return [ordered]@{publishedName=$Operation.publishedName;present=$false}}
 Assert-MaintenanceCanonicalPath $inf
 if(-not(Test-AdministratorOwnedPath $inf) -or (Get-FileHash -LiteralPath $inf -Algorithm SHA256).Hash.ToLowerInvariant() -cne $Operation.expectedInfSha256){throw 'MAINTENANCE_ADMIN_TARGET_CHANGED'}
 $lines=[IO.File]::ReadAllLines($inf)
 $classes=@($lines|Where-Object {$_ -match '^\s*Class\s*='}|ForEach-Object {($_ -split '=',2)[1].Trim()})
 if($classes.Count -ne 1 -or $classes[0] -match '(?i)System|Computer|SCSIAdapter|HDC|Volume|DiskDrive|Security|FSFilter'){throw 'MAINTENANCE_ADMIN_DRIVER_PROTECTED'}
 if(($lines -join "`n") -match '(?i)Sentinel|Huntress|Defender|CrowdStrike|Sophos|Antivirus|Personal.?Commands|Tactical|MeshCentral'){throw 'MAINTENANCE_ADMIN_DRIVER_PROTECTED'}
 $present=@(Get-PnpDevice -PresentOnly -ErrorAction Stop|ForEach-Object {[string]$_.InstanceId})
 $bound=@(Get-CimInstance Win32_PnPSignedDriver -ErrorAction Stop|Where-Object {$_.InfName -ieq $Operation.publishedName -and $_.DeviceID -in $present})
 if($bound.Count -gt 0){throw 'MAINTENANCE_ADMIN_DRIVER_IN_USE'}
 $services=@($lines|Where-Object {$_ -match '^\s*AddService\s*='}|ForEach-Object {(($_ -split '=',2)[1] -split ',',2)[0].Trim()})
 if(@($services|Where-Object {$_ -notmatch '^[A-Za-z0-9_.-]+$'}).Count -gt 0){throw 'MAINTENANCE_ADMIN_DRIVER_SCOPE_UNKNOWN'}
 if(@(Get-CimInstance Win32_SystemDriver -ErrorAction Stop|Where-Object {$_.Name -in $services -and ($_.State -eq 'Running' -or $_.StartMode -in @('Boot','System'))}).Count -gt 0){throw 'MAINTENANCE_ADMIN_DRIVER_IN_USE'}
 return [ordered]@{publishedName=$Operation.publishedName;present=$true;infSha256=$Operation.expectedInfSha256;class=$classes[0];presentDeviceCount=0;runningDrivers=0}
}
function Invoke-AdminNative([string]$Name,[string[]]$Arguments,[string]$Label,[object]$Request,[string]$TaskRoot,[string]$ReaderSid,[scriptblock]$AssertActive) {
 if($Name -cne 'pnputil.exe' -or $Label -cnotin @('export-driver','remove-driver')){throw 'MAINTENANCE_ADMIN_ARGUMENTS_INVALID'}
 & $AssertActive
 $processHost=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\bin\windows\ProcessHost.exe'))
 if(-not(Test-AdministratorOwnedPath $processHost) -or (Get-FileHash -LiteralPath $processHost -Algorithm SHA256).Hash.ToLowerInvariant() -cne $Request.processHostSha256){throw 'MAINTENANCE_PROCESS_HOST_CHANGED'}
 $launch=Join-Path $TaskRoot ($Label+'.request.json');$stdout=Join-Path $TaskRoot ($Label+'.stdout.txt');$stderr=Join-Path $TaskRoot ($Label+'.stderr.txt')
 $self=[Diagnostics.Process]::GetCurrentProcess()
 $value=[ordered]@{executable=(Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::System)) $Name);args=$Arguments;memoryLimitMb=1024;visible=$false;ownerPid=$PID;ownerStartTimeUtcTicks=$self.StartTime.ToUniversalTime().Ticks.ToString()}
 Write-MaintenanceProtectedJson -Path $launch -Value $value -ReaderSid $ReaderSid
 Write-MaintenanceProtectedBytes -Path $stdout -Bytes ([byte[]]@()) -ReaderSid $ReaderSid
 Write-MaintenanceProtectedBytes -Path $stderr -Bytes ([byte[]]@()) -ReaderSid $ReaderSid
 $child=$null
 try{
  $child=Start-Process -FilePath $processHost -ArgumentList ('--request-file "'+$launch+'"') -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru -WindowStyle Hidden
  $null=$child.Handle
  while(-not $child.HasExited){& $AssertActive;foreach($p in @($stdout,$stderr)){if((Get-Item -LiteralPath $p).Length -gt 8388608){throw 'MAINTENANCE_OUTPUT_LIMIT'}};Start-Sleep -Milliseconds 250;$child.Refresh()}
  $child.WaitForExit();if($child.ExitCode -ne 0){throw 'MAINTENANCE_ADMIN_NATIVE_FAILED'}
 }finally{if($child){try{if(-not $child.HasExited){$child.Kill();$child.WaitForExit()}}catch{}}}
}
function Test-AdminServiceConfigurationProtected([string]$Name) {
 $acl=Get-Acl -LiteralPath ('Registry::HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Services\'+$Name) -ErrorAction Stop
 $trusted=@('S-1-5-18','S-1-5-32-544')
 if($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -notin $trusted){return $false}
 $mask=[Security.AccessControl.RegistryRights]::SetValue -bor [Security.AccessControl.RegistryRights]::CreateSubKey -bor [Security.AccessControl.RegistryRights]::Delete -bor [Security.AccessControl.RegistryRights]::ChangePermissions -bor [Security.AccessControl.RegistryRights]::TakeOwnership
 foreach($rule in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){if($rule.AccessControlType -eq 'Allow' -and ($rule.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly) -eq 0 -and ($rule.RegistryRights -band $mask) -ne 0 -and $rule.IdentityReference.Value -notin $trusted){return $false}}
 return $true
}
function Test-AdminBinaryHierarchyProtected([string]$Binary,[string]$ProgramsRoot) {
 if([string]::IsNullOrWhiteSpace($ProgramsRoot) -or -not $Binary.StartsWith($ProgramsRoot+'\',[StringComparison]::OrdinalIgnoreCase)){return $false}
 $cursor=$Binary
 while($true){
  if(-not (Test-AdministratorOwnedPath $cursor)){return $false}
  if($cursor -ieq $ProgramsRoot){return $true}
  $parent=Split-Path $cursor -Parent
  if(-not $parent -or $parent -ieq $cursor -or $parent.Length -lt $ProgramsRoot.Length){return $false}
  $cursor=$parent
 }
}
# Evaluated by the independent broker even while a worker's native cmdlet blocks.
# These are the broker-bound request paths, not fields supplied by a new task.
function Get-AdminSupervisionStopReason($Request,[string]$AuthorityRoot,[string]$StateDirectory) {
 try{
  foreach($name in @('KILL_SWITCH','PRIVATE_HUMAN')){if(Test-Path -LiteralPath (Join-Path $StateDirectory $name)){return 'OWNER_CONTROL_STOPPED'}}
  if(Test-Path -LiteralPath (Join-Path $AuthorityRoot 'cancel')){return 'TASK_CANCELLED'}
  $now=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  if([long]$Request.deadline -le $now){return 'MAINTENANCE_DEADLINE_EXCEEDED'}
  $lease=Read-MaintenanceJson (Join-Path $AuthorityRoot 'lease.json') 8192
  if($Request.leaseRequired -ne $true -or $lease.id -cne $Request.id -or [long]$lease.expiresAt -le $now -or [long]$lease.expiresAt -gt $now+6000){return 'MAINTENANCE_AUTHORITY_LEASE_EXPIRED'}
  $p=[Diagnostics.Process]::GetProcessById([int]$Request.parentPid)
  if($p.StartTime.ToUniversalTime().Ticks.ToString() -cne [string]$Request.parentStartTicks){return 'RUNTIME_OWNER_CHANGED'}
  return ''
 }catch{return 'MAINTENANCE_AUTHORITY_UNAVAILABLE'}
}
function Invoke-AdminOperation([object]$Request,[string]$TaskRoot,[string]$ReaderSid,[scriptblock]$AssertActive,[scriptblock]$RecordAttempt) {
 if(-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'WINDOWS_ADMINISTRATOR_TOKEN_REQUIRED'}
 $o=Assert-AdminOperation $Request
 & $AssertActive
 $network=Get-AdminConnectivity
 $record=[ordered]@{index=0;command='windows.admin_operation';operationKind=$o.kind;operationJson=$Request.adminOperationJson;attempted=$false;exitCode=-1;scopeVerified=$false;connectivityPreserved=$false;restartRequired=$false;readbackState='unconfirmed';before=$null;after=$null;backupVerified=$false;backupSha256=$null}
 switch($o.kind){
  'network_adapter' {
   $before=Get-AdminNetworkDevice $o;Assert-AdminNetworkTransition $o $before $network;$record.before=$before
   Write-MaintenanceProtectedJson -Path (Join-Path $TaskRoot 'admin-before.json') -Value $before -ReaderSid $ReaderSid
   & $AssertActive
   $fresh=Get-AdminNetworkDevice $o;Assert-AdminNetworkTransition $o $fresh (Get-AdminConnectivity)
   $wanted=if($o.action -eq 'enable'){0}else{22}
   if($fresh.problemCode -ne $wanted){$record.attempted=$true;& $RecordAttempt $record
    if($o.action -eq 'enable'){Enable-PnpDevice -InstanceId $o.instanceId -Confirm:$false -ErrorAction Stop}else{Disable-PnpDevice -InstanceId $o.instanceId -Confirm:$false -ErrorAction Stop}
   }
   for($n=0;$n -lt 12;$n++){& $AssertActive;$after=Get-AdminNetworkDevice $o;if($after.problemCode -eq $wanted){break};Start-Sleep -Milliseconds 500}
   if($after.problemCode -ne $wanted -or $after.name -cne $o.expectedName -or $after.driverVersion -cne $o.expectedDriverVersion){throw 'MAINTENANCE_ADMIN_EFFECT_UNCONFIRMED'}
   $record.after=$after
  }
  'service_control' {
   $before=Get-AdminServiceState $o;Assert-AdminServiceTransition $o $before;$record.before=$before
   Write-MaintenanceProtectedJson -Path (Join-Path $TaskRoot 'admin-before.json') -Value $before -ReaderSid $ReaderSid
   & $AssertActive;$fresh=Get-AdminServiceState $o;Assert-AdminServiceTransition $o $fresh
   $record.attempted=$true;& $RecordAttempt $record
   switch($o.action){'start'{Start-Service -Name $o.serviceName -ErrorAction Stop};'stop'{Stop-Service -Name $o.serviceName -ErrorAction Stop};'automatic'{Set-Service -Name $o.serviceName -StartupType Automatic -ErrorAction Stop};'manual'{Set-Service -Name $o.serviceName -StartupType Manual -ErrorAction Stop};'disabled'{Set-Service -Name $o.serviceName -StartupType Disabled -ErrorAction Stop}}
   $ok=$false
   for($n=0;$n -lt 12;$n++){& $AssertActive;$after=Get-AdminServiceState $o;Assert-AdminServiceTransition $o $after
    $ok=switch($o.action){'start'{$after.state -eq 'Running'};'stop'{$after.state -eq 'Stopped'};'automatic'{$after.startMode -eq 'Auto'};'manual'{$after.startMode -eq 'Manual'};'disabled'{$after.startMode -eq 'Disabled'}}
    if($ok){break};Start-Sleep -Milliseconds 500
   }
   if(-not $ok){throw 'MAINTENANCE_ADMIN_EFFECT_UNCONFIRMED'};$record.after=$after
  }
  'driver_package_remove' {
   $before=Get-AdminDriverRemovalState $o
   if(-not $before.present){throw 'MAINTENANCE_ADMIN_TARGET_CHANGED'}
   $record.before=$before;Write-MaintenanceProtectedJson -Path (Join-Path $TaskRoot 'admin-before.json') -Value $before -ReaderSid $ReaderSid
   $backup=Join-Path $TaskRoot 'driver-backup';New-MaintenanceProtectedDirectory -Path $backup -ReaderSid $ReaderSid
   Invoke-AdminNative 'pnputil.exe' @('/export-driver',$o.publishedName,$backup) 'export-driver' $Request $TaskRoot $ReaderSid $AssertActive
   $files=@(Get-ChildItem -LiteralPath $backup -Recurse -File -ErrorAction Stop)
   if($files.Count -eq 0 -or $files.Count -gt 4096){throw 'MAINTENANCE_ADMIN_BACKUP_INVALID'}
   $manifest=@();$infFound=$false
   foreach($f in $files){Assert-MaintenanceCanonicalPath $f.FullName;$h=(Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256).Hash.ToLowerInvariant();if($f.Extension -ieq '.inf' -and $h -ceq $o.expectedInfSha256){$infFound=$true};$manifest+=([ordered]@{path=$f.FullName.Substring($backup.Length+1);sha256=$h;bytes=$f.Length})}
   if(-not $infFound){throw 'MAINTENANCE_ADMIN_BACKUP_INVALID'}
   Write-MaintenanceProtectedJson -Path (Join-Path $TaskRoot 'driver-backup-manifest.json') -Value $manifest -ReaderSid $ReaderSid
   $record.backupVerified=$true;$record.backupSha256=(Get-FileHash -LiteralPath (Join-Path $TaskRoot 'driver-backup-manifest.json') -Algorithm SHA256).Hash.ToLowerInvariant()
   & $AssertActive;$fresh=Get-AdminDriverRemovalState $o;if(-not $fresh.present){throw 'MAINTENANCE_ADMIN_TARGET_CHANGED'}
   $record.attempted=$true;& $RecordAttempt $record
   Invoke-AdminNative 'pnputil.exe' @('/delete-driver',$o.publishedName) 'remove-driver' $Request $TaskRoot $ReaderSid $AssertActive
   $record.after=Get-AdminDriverRemovalState $o;if($record.after.present){throw 'MAINTENANCE_ADMIN_EFFECT_UNCONFIRMED'}
  }
 }
 & $AssertActive
 $record.connectivityPreserved=Test-AdminConnectivityPreserved $network (Get-AdminConnectivity)
 if(-not $record.connectivityPreserved){throw 'MAINTENANCE_ADMIN_CONNECTIVITY_CHANGED'}
 $record.scopeVerified=$true;$record.readbackState='verified';$record.exitCode=0
 return $record
}
