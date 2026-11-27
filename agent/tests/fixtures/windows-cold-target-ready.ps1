param(
 [Parameter(Mandatory=$true)][string]$Source,
 [Parameter(Mandatory=$true)][string]$LifecycleSource
)
$ErrorActionPreference='Stop'
Set-StrictMode -Version 2
trap {
 [pscustomobject]@{schemaVersion=1;nativePowerShellMajor=$PSVersionTable.PSVersion.Major;productionViewType='unavailable';passed=0;failed=1;checks=@([pscustomobject]@{name='fixture_setup';passed=$false})}|ConvertTo-Json -Depth 5 -Compress
 exit 2
}

# Load only these pure/read-only function definitions. Do not invoke either
# script's setup, coordinator actions, native process queries or state readers.
function Read-FixtureFunction([string]$Path,[string[]]$Names){
 $tokens=$null;$errors=$null
 $ast=[Management.Automation.Language.Parser]::ParseFile($Path,[ref]$tokens,[ref]$errors)
 if($errors.Count){throw 'FIXTURE_SOURCE_SYNTAX'}
 foreach($name in $Names){
  $definitions=@($ast.FindAll({param($value)
   $value -is [Management.Automation.Language.FunctionDefinitionAst] -and $value.Name -ceq $name
  },$true))
  if($definitions.Count -ne 1){throw 'FIXTURE_FUNCTION_BOUNDARY'}
  [scriptblock]::Create($definitions[0].Extent.Text)
 }
}
foreach($definition in @(Read-FixtureFunction $Source @('Property-Value','Target-Ready'))){. $definition}
foreach($definition in @(Read-FixtureFunction $LifecycleSource @('ConvertTo-PcUtcTimestamp','Get-PcConnectionView'))){. $definition}

$checks=New-Object 'Collections.Generic.List[object]'
function Check([string]$Name,[scriptblock]$Assertion){
 try{
  if(-not (& $Assertion)){throw 'FIXTURE_ASSERTION_FAILED'}
  $checks.Add([pscustomobject]@{name=$Name;passed=$true})
 }catch{
  # Fixed check names/booleans only; no exception, command, path or state output.
  $checks.Add([pscustomobject]@{name=$Name;passed=$false})
 }
}
function Object-Shape([string]$Kind,[hashtable]$Fields){
 switch -Exact ($Kind){
  'hashtable' {return $Fields.Clone()}
  'object' {return [pscustomobject]$Fields}
  'ordered' {$result=[ordered]@{};foreach($entry in $Fields.GetEnumerator()){$result[$entry.Key]=$entry.Value};return $result}
  default {throw 'FIXTURE_SHAPE_UNKNOWN'}
 }
}

$device='11111111-1111-4111-8111-111111111111'
$sourceCommit='a'*40
$fixtureWorker='C:\pc-target-ready-fixture\scripts\start-device.mjs'
$fixtureState='C:\pc-target-ready-fixture\state'
$fixtureNow=[DateTime]::UtcNow
$fixtureStatus=[pscustomobject]@{
 status='connected';reasonCode=$null;updatedAt=$fixtureNow.ToString('o');deviceId=$device;processId=31337
 control=[pscustomobject]@{sourceCommit=$sourceCommit}
 supervisor=[pscustomobject]@{sourceCommit=$sourceCommit}
}
$fixtureCommand='"C:\pc-target-ready-fixture\runtime\node.exe" "'+$fixtureWorker+'"'

# All external dependencies of Get-PcConnectionView are synthetic and bounded.
# This still exercises its actual timestamp/PID/path gates and Hashtable return.
function Test-Path([string]$LiteralPath){
 if($LiteralPath -cne (Join-Path $fixtureState 'CONNECTION_PAUSED')){throw 'FIXTURE_PATH_CHANGED'}
 return $false
}
function Get-PcConnectionDrainRequest([string]$StateDir){
 if($StateDir -cne $fixtureState){throw 'FIXTURE_STATE_CHANGED'}
 return $null
}
function Read-PcConnectionStatus([string]$StateDir){
 if($StateDir -cne $fixtureState){throw 'FIXTURE_STATE_CHANGED'}
 return $fixtureStatus
}
function Get-PcWorkerCustodyRecovery([string]$StateDir){
 if($StateDir -cne $fixtureState){throw 'FIXTURE_STATE_CHANGED'}
 return $null
}
function Get-CimInstance([string]$ClassName,[string]$Filter,[string]$ErrorAction){
 if($ClassName -cne 'Win32_Process' -or $Filter -cne 'ProcessId=31337' -or $ErrorAction -cne 'Stop'){throw 'FIXTURE_PROCESS_QUERY_CHANGED'}
 return [pscustomobject]@{CommandLine=$fixtureCommand;CreationDate=$fixtureNow.AddMinutes(-1)}
}
$productionView=Get-PcConnectionView -StateDir $fixtureState -WorkerPath $fixtureWorker
$cleanChannel=@{state=[pscustomobject]@{selected=[pscustomobject]@{}}}
Check 'actual_lifecycle_returns_connected_hashtable' {
 $productionView -is [hashtable] -and $productionView.status -ceq 'connected' -and
 $productionView.processId -eq 31337 -and $productionView.deviceId -ceq $device
}
Check 'actual_lifecycle_view_is_ready' {Target-Ready $productionView $cleanChannel $device $sourceCommit}

# Exercise both historical JSON-object fixtures and the real native return
# shape, including mixed nested values and ordered dictionaries.
foreach($outer in @('hashtable','object','ordered')){
 foreach($controlKind in @('hashtable','object')){
  foreach($supervisorKind in @('hashtable','object')){
   $view=Object-Shape $outer @{
    status='connected';deviceId=$device
    control=(Object-Shape $controlKind @{sourceCommit=$sourceCommit})
    supervisor=(Object-Shape $supervisorKind @{sourceCommit=$sourceCommit})
   }
   Check ('ready_'+$outer+'_'+$controlKind+'_'+$supervisorKind) {Target-Ready $view $cleanChannel $device $sourceCommit}
  }
 }
}

foreach($kind in @('hashtable','object','ordered')){
 $view=Object-Shape $kind @{status='connected';deviceId=$device;control=@{sourceCommit=$sourceCommit};supervisor=[pscustomobject]@{sourceCommit=$sourceCommit}}
 $wrongDevice=Object-Shape $kind @{status='connected';deviceId='22222222-2222-4222-8222-222222222222';control=@{sourceCommit=$sourceCommit};supervisor=[pscustomobject]@{sourceCommit=$sourceCommit}}
 Check ('reject_wrong_device_'+$kind) {-not (Target-Ready $wrongDevice $cleanChannel $device $sourceCommit)}
 $missingDevice=Object-Shape $kind @{status='connected';control=@{sourceCommit=$sourceCommit};supervisor=[pscustomobject]@{sourceCommit=$sourceCommit}}
 Check ('reject_missing_device_'+$kind) {-not (Target-Ready $missingDevice $cleanChannel $device $sourceCommit)}
 $wrongControl=Object-Shape $kind @{status='connected';deviceId=$device;control=@{sourceCommit=('b'*40)};supervisor=[pscustomobject]@{sourceCommit=$sourceCommit}}
 Check ('reject_wrong_control_'+$kind) {-not (Target-Ready $wrongControl $cleanChannel $device $sourceCommit)}
 $wrongSupervisor=Object-Shape $kind @{status='connected';deviceId=$device;control=@{sourceCommit=$sourceCommit};supervisor=[pscustomobject]@{sourceCommit=('b'*40)}}
 Check ('reject_wrong_supervisor_'+$kind) {-not (Target-Ready $wrongSupervisor $cleanChannel $device $sourceCommit)}
 $missingSource=Object-Shape $kind @{status='connected';deviceId=$device;control=@{};supervisor=[pscustomobject]@{sourceCommit=$sourceCommit}}
 Check ('reject_missing_source_'+$kind) {-not (Target-Ready $missingSource $cleanChannel $device $sourceCommit)}
 $nullControl=Object-Shape $kind @{status='connected';deviceId=$device;control=$null;supervisor=[pscustomobject]@{sourceCommit=$sourceCommit}}
 Check ('reject_null_control_'+$kind) {-not (Target-Ready $nullControl $cleanChannel $device $sourceCommit)}
 $missingSupervisor=Object-Shape $kind @{status='connected';deviceId=$device;control=@{sourceCommit=$sourceCommit}}
 Check ('reject_missing_supervisor_'+$kind) {-not (Target-Ready $missingSupervisor $cleanChannel $device $sourceCommit)}
 $disconnected=Object-Shape $kind @{status='offline';deviceId=$device;control=@{sourceCommit=$sourceCommit};supervisor=[pscustomobject]@{sourceCommit=$sourceCommit}}
 Check ('reject_disconnected_'+$kind) {-not (Target-Ready $disconnected $cleanChannel $device $sourceCommit)}
 $markerChannel=@{state=[pscustomobject]@{selected=(Object-Shape $kind @{operatorRepairId='33333333-3333-4333-8333-333333333333'})}}
 # Use an object-only view here: a broken view accessor must not mask a marker
 # accessor that incorrectly treats a dictionary's present marker as absent.
 $objectView=[pscustomobject]@{status='connected';deviceId=$device;control=[pscustomobject]@{sourceCommit=$sourceCommit};supervisor=[pscustomobject]@{sourceCommit=$sourceCommit}}
 Check ('reject_present_marker_'+$kind) {-not (Target-Ready $objectView $markerChannel $device $sourceCommit)}
 foreach($marker in @('',0,$false)){
  $presentChannel=@{state=[pscustomobject]@{selected=(Object-Shape $kind @{operatorRepairId=$marker})}}
  $markerType=if($marker -is [string]){'empty_string'}elseif($marker -is [bool]){'boolean'}else{'zero'}
  Check ('reject_present_marker_'+$kind+'_'+$markerType) {-not (Target-Ready $objectView $presentChannel $device $sourceCommit)}
 }
 $nullMarkerChannel=@{state=[pscustomobject]@{selected=(Object-Shape $kind @{operatorRepairId=$null})}}
 Check ('preserve_null_marker_'+$kind) {Target-Ready $objectView $nullMarkerChannel $device $sourceCommit}
}
Check 'reject_null_view' {-not (Target-Ready $null $cleanChannel $device $sourceCommit)}
Check 'null_input_property_is_null' {$null -eq (Property-Value $null 'status')}

foreach($kind in @('hashtable','ordered')){
 $named=Object-Shape $kind @{Count='count_value';Keys='keys_value';Values='values_value';Contains='contains_value';GetType='type_value';PSObject='psobject_value';IsReadOnly='readonly_value'}
 foreach($memberName in @('Count','Keys','Values','Contains','GetType','PSObject','IsReadOnly')){
  $expectedValue=$named[$memberName]
  Check ('member_name_key_'+$kind+'_'+$memberName) {(Property-Value $named $memberName) -ceq $expectedValue}
 }
 Check ('missing_dictionary_key_'+$kind) {$null -eq (Property-Value $named 'Missing')}
 Check ('false_dictionary_value_'+$kind) {$false -ceq (Property-Value (Object-Shape $kind @{flag=$false}) 'flag')}
 Check ('zero_dictionary_value_'+$kind) {0 -ceq (Property-Value (Object-Shape $kind @{value=0}) 'value')}
}
Check 'missing_object_property_is_null' {$null -eq (Property-Value ([pscustomobject]@{status='connected'}) 'missing')}
Check 'object_false_value_preserved' {$false -ceq (Property-Value ([pscustomobject]@{flag=$false}) 'flag')}

$failed=@($checks|Where-Object {-not $_.passed})
[pscustomobject]@{
 schemaVersion=1
 nativePowerShellMajor=$PSVersionTable.PSVersion.Major
 productionViewType=$productionView.GetType().FullName
 passed=($checks.Count-$failed.Count)
 failed=$failed.Count
 checks=@($checks.ToArray())
}|ConvertTo-Json -Depth 5 -Compress
if($failed.Count){exit 1}
exit 0
