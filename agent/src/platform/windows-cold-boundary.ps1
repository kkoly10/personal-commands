# Fixed read-only kernel observation. No environment, tokens, outputs, ACL,
# service, task, process termination or security-policy changes are performed.
$ErrorActionPreference = 'Stop'
$stage = 'input_validation'
function Normalize-PathText([string]$value) { return $value.Replace('/', '\') }
function Same-Command([string]$actual,[string]$expected) { return (Normalize-PathText $actual.Trim()) -ieq (Normalize-PathText $expected) }
try {
  $request = [Console]::In.ReadToEnd() | ConvertFrom-Json
  if ($request.schemaVersion -notin @(1,2) -or $request.callerPid -le 0) { throw 'INPUT' }
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $stage = 'kernel_query'
  $all = @(Get-CimInstance -ClassName Win32_Process -ErrorAction Stop)
  if ($all.Count -gt 16384) { throw 'PROCESS_LIMIT' }
  $helper = $all | Where-Object { $_.ProcessId -eq $PID }
  if ($null -eq $helper -or $helper.ParentProcessId -ne $request.callerPid) { throw 'PARENT' }
  $wanted = @($request.retiredPids) + @($request.callerPid, $helper.ParentProcessId, $PID)
  $caller = $all | Where-Object { $_.ProcessId -eq $request.callerPid }
  if ($null -eq $caller) { throw 'CALLER' }
  $wanted += $caller.ParentProcessId
  $parent = $all | Where-Object { $_.ProcessId -eq $caller.ParentProcessId }
  if ($null -ne $parent) { $wanted += $parent.ParentProcessId }
  $coordinator = $null
  if ($request.schemaVersion -eq 2) {
    $stage = 'coordinator_proof'
    . (Join-Path $PSScriptRoot 'windows-offline-coordinator-proof.ps1')
    $coordinator = Confirm-OfflineCoordinatorProof $request $identity $caller $parent
    # Sample the processes after the protected task checks. Confirm this is
    # still the same coordinator/worker generation before using the sample.
    $stage = 'kernel_query'
    $all = @(Get-CimInstance -ClassName Win32_Process -ErrorAction Stop)
    if ($all.Count -gt 16384) { throw 'PROCESS_LIMIT' }
    $currentCaller = $all | Where-Object { $_.ProcessId -eq $request.callerPid }
    $currentParent = $all | Where-Object { $_.ProcessId -eq $caller.ParentProcessId }
    if ($null -eq $currentCaller -or $null -eq $currentParent -or $currentCaller.ParentProcessId -ne $caller.ParentProcessId -or
        $currentCaller.CreationDate -ne $caller.CreationDate -or $currentParent.CreationDate -ne $parent.CreationDate) { throw 'CALLER' }
  }
  $additionalRoots = @()
  if ($null -ne $request.additionalCodeRoots) {
    if ($request.additionalCodeRoots -isnot [array] -or $request.additionalCodeRoots.Count -gt 1) { throw 'INPUT' }
    $additionalRoots = @($request.additionalCodeRoots)
  }
  $trampolineRoot = $request.targetRoot
  if ($null -ne $request.startupTrampolineRoot) {
    if ($request.schemaVersion -ne 1 -or $additionalRoots.Count -ne 1 -or
        (Normalize-PathText $request.oldRoot) -ine (Normalize-PathText $request.targetRoot) -or
        (Normalize-PathText $request.startupTrampolineRoot) -ine (Normalize-PathText $additionalRoots[0])) { throw 'INPUT' }
    $trampolineRoot = $additionalRoots[0]
  }
  $roots = @($request.oldRoot, $request.targetRoot, $request.managedRoot, $request.legacyBrowserRoot, $request.visibleTerminalRoot) + $additionalRoots
  $rows = @()
  foreach ($item in $all) {
    $code = Normalize-PathText ([string]$item.ExecutablePath)
    $privateArgs = Normalize-PathText ([string]$item.CommandLine)
    $knownName = $item.Name -match '^(node|ProcessHost|DesktopAgent|UtilityAgent|MeshKvmHost|cmd|conhost|OpenConsole|powershell|pwsh|wscript|cscript|chrome|chromium|msedge)\.exe$'
    $knownNative = $item.Name -match '^(ProcessHost|DesktopAgent|UtilityAgent|MeshKvmHost)\.exe$'
    $meshActor = $privateArgs -match '(?i)[\\/]scripts[\\/]start-mesh-kvm-sidecar\.mjs|[\\/]native[\\/]windows[\\/]launch-mesh-kvm-sidecar\.ps1'
    $related = $false
    foreach ($root in $roots) {
      if ([string]::IsNullOrWhiteSpace($root)) { throw 'ROOT' }
      $canonicalRoot = Normalize-PathText ([string]$root)
      if ($code.IndexOf($canonicalRoot, [StringComparison]::OrdinalIgnoreCase) -ge 0 -or $privateArgs.IndexOf($canonicalRoot, [StringComparison]::OrdinalIgnoreCase) -ge 0) { $related = $true }
    }
    if (-not $related -and -not $knownName -and -not $meshActor -and $wanted -notcontains $item.ProcessId) { continue }
    if (-not $related -and -not $knownNative -and -not $meshActor -and $wanted -notcontains $item.ProcessId -and -not ([string]::IsNullOrWhiteSpace($code) -or [string]::IsNullOrWhiteSpace($privateArgs))) { continue }
    $stage = 'owner_query'
    try { $owner = Invoke-CimMethod -InputObject $item -MethodName GetOwnerSid -ErrorAction Stop }
    catch { if ($related -or $meshActor -or $knownNative -or $wanted -contains $item.ProcessId) { throw }; continue }
    if ($owner.ReturnValue -ne 0 -or [string]::IsNullOrWhiteSpace($owner.Sid)) {
      if ($related -or $meshActor -or $knownNative -or $wanted -contains $item.ProcessId) { throw 'OWNER_UNAVAILABLE' }
      continue
    }
    # Unrelated processes in another user's session are not owner work. A
    # matching old/new code reference is never silently discarded by SID.
    if (-not $related -and $owner.Sid -ne $identity.User.Value -and $wanted -notcontains $item.ProcessId) { continue }
    if ($knownNative -and -not $related -and $wanted -notcontains $item.ProcessId) { throw 'NATIVE_ACTOR_UNCONFIRMED' }
    if ($meshActor) { throw 'NATIVE_ACTOR_UNCONFIRMED' }
    if ($null -eq $item.CreationDate) { throw 'CREATION_UNAVAILABLE' }
    if (($related -or $knownName) -and ([string]::IsNullOrWhiteSpace($code) -or [string]::IsNullOrWhiteSpace($privateArgs))) { throw 'CODE_UNAVAILABLE' }
    # Raw argv never leaves this helper, including our supervisor's secret IPC
    # nonce and unrelated owner commands. Emit only exact fixed-role evidence.
    if (-not $related -and $wanted -notcontains $item.ProcessId) { continue }
    $stage = 'role_projection'
    $node = Join-Path $trampolineRoot 'runtime\node.exe'
    $worker = Join-Path $trampolineRoot 'scripts\start-device.mjs'
    $launch = Join-Path $trampolineRoot 'native\windows\launch-device.ps1'
    $powerShell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $tail = '-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$launch+'" -NodePath "'+$node+'" -WorkerPath "'+$worker+'" -StateDir "'+$request.connectionStateDir+'"'
    $kind = 'other'; $entry = $null
    if ($item.ProcessId -eq $PID -and $code -ieq $powerShell) { $kind = 'cold_helper'; $entry = $PSCommandPath }
    elseif ($code -ieq $node -and (Same-Command $privateArgs ('"'+$node+'" "'+$worker+'"'))) { $kind = 'target_monitor'; $entry = $worker }
    elseif ($code -ieq $powerShell -and ((Same-Command $privateArgs ('"'+$powerShell+'" '+$tail)) -or (Same-Command $privateArgs ($powerShell+' '+$tail)))) { $kind = 'target_launcher'; $entry = $launch }
    $oldReference = $false
    foreach ($oldCodeRoot in (@($request.oldRoot) + $additionalRoots)) {
      $normalizedOldRoot = Normalize-PathText ([string]$oldCodeRoot)
      if ($code.IndexOf($normalizedOldRoot,[StringComparison]::OrdinalIgnoreCase) -ge 0 -or $privateArgs.IndexOf($normalizedOldRoot,[StringComparison]::OrdinalIgnoreCase) -ge 0) { $oldReference = $true }
    }
    $targetReference = $code.IndexOf((Normalize-PathText $request.targetRoot),[StringComparison]::OrdinalIgnoreCase) -ge 0 -or $privateArgs.IndexOf((Normalize-PathText $request.targetRoot),[StringComparison]::OrdinalIgnoreCase) -ge 0
    $terminalReference = $privateArgs.IndexOf((Normalize-PathText $request.visibleTerminalRoot),[StringComparison]::OrdinalIgnoreCase) -ge 0
    $profileReference = $false
    foreach ($profileRoot in @($request.managedRoot,$request.legacyBrowserRoot)) { if ($privateArgs.IndexOf((Normalize-PathText $profileRoot),[StringComparison]::OrdinalIgnoreCase) -ge 0) { $profileReference = $true } }
    $rows += [ordered]@{ pid = [int]$item.ProcessId; parentPid = [int]$item.ParentProcessId; ownerSid = [string]$owner.Sid; sessionId = [int]$item.SessionId; creationTicks = $item.CreationDate.ToUniversalTime().Ticks.ToString([Globalization.CultureInfo]::InvariantCulture); executable = $code; commandKind = $kind; entrypoint = $entry; oldCodeReference = [bool]$oldReference; targetCodeReference = [bool]$targetReference; profileReference = [bool]$profileReference; terminalReference = [bool]$terminalReference }
  }
  $stage = 'socket_query'
  $meshConnections = @(Get-NetTCPConnection -ErrorAction Stop | Where-Object { $_.LocalPort -in @(48790,48791) -and [string]$_.State -notin @('TimeWait','DeleteTCB','Closed') })
  $snapshot = [ordered]@{ schemaVersion = 1; kind = 'windows-kernel-process-snapshot-v1'; ownerSid = $identity.User.Value; helperPid = [int]$PID; oldRoot = [string]$request.oldRoot; targetRoot = [string]$request.targetRoot; additionalCodeRoots = @($additionalRoots); connectionStateDir = [string]$request.connectionStateDir; visibleTerminalRoot = [string]$request.visibleTerminalRoot; meshSocketBlockers = $meshConnections.Count; processes = @($rows) }
  if ($null -ne $coordinator) { $snapshot.coordinator = $coordinator }
  if ($null -ne $request.startupTrampolineRoot) { $snapshot.startupTrampolineRoot = [string]$trampolineRoot }
  $snapshot | ConvertTo-Json -Depth 5 -Compress
} catch {
  $type = $_.Exception.GetType().FullName
  if ($type -notin @('System.Management.Automation.RuntimeException','System.Management.Automation.MethodInvocationException','System.Management.Automation.ParameterBindingException','System.UnauthorizedAccessException','System.ArgumentException','Microsoft.Management.Infrastructure.CimException')) { $type = 'UNCLASSIFIED' }
  $errorId = [string]$_.FullyQualifiedErrorId
  if ($errorId -notin @('INPUT','PARENT','CALLER','PROCESS_LIMIT','OWNER_UNAVAILABLE','CREATION_UNAVAILABLE','CODE_UNAVAILABLE','ROOT','NATIVE_ACTOR_UNCONFIRMED','COORDINATOR_PROOF','COORDINATOR_TASK')) { $errorId = 'UNCLASSIFIED' }
  [ordered]@{ code = 'WINDOWS_COLD_OBSERVATION_UNAVAILABLE'; stage = $stage; exceptionType = $type; errorId = $errorId; line = [int]$_.InvocationInfo.ScriptLineNumber } | ConvertTo-Json -Compress | ForEach-Object { [Console]::Error.WriteLine($_) }
  exit 1
}
