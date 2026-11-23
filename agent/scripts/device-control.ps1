param([string]$StateDir,[string]$TaskName='Personal Commands Device')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
. (Join-Path (Split-Path $PSScriptRoot -Parent) 'native\windows\device-lifecycle.ps1')
. (Join-Path (Split-Path $PSScriptRoot -Parent) 'native\windows\local-control.ps1')
. (Join-Path (Split-Path $PSScriptRoot -Parent) 'native\windows\maintenance-setup.ps1')
$deviceState = if($StateDir){[IO.Path]::GetFullPath($StateDir)}else{Get-PcDeviceStateDir}
$runtimeState=Join-Path $deviceState 'runtime'
$agentRoot=Split-Path $PSScriptRoot -Parent
New-Item -ItemType Directory -Path $runtimeState -Force | Out-Null
$form = New-Object Windows.Forms.Form
$form.Text = 'Personal Commands - Control - This Windows PC'
$form.Size = New-Object Drawing.Size(620,500)
$form.StartPosition = 'CenterScreen'
$label = New-Object Windows.Forms.Label
$label.Location = New-Object Drawing.Point(20,20)
$label.Size = New-Object Drawing.Size(570,165)
$form.Controls.Add($label)
$notice = New-Object Windows.Forms.Label
$notice.Text = 'Choose Full Control to run computer commands through your connected AI. Restricted limits commands. Stop and Private mode stay independent. Disconnect stays disconnected until Reconnect. Desktop control needs an awake, signed-in, unlocked Windows session.'
$notice.Location = New-Object Drawing.Point(20,350)
$notice.Size = New-Object Drawing.Size(570,95)
$form.Controls.Add($notice)
$privateMarker = Join-Path $deviceState 'runtime\PRIVATE_HUMAN'
$script:pcControlError=$null
$script:pcReconnectRequestedAt=$null
$refresh = {
  $workerPath=Get-PcControlWorkerPath -StateDir $deviceState -TaskName $TaskName
  $state = Get-PcConnectionView -StateDir $deviceState -WorkerPath $workerPath
  $control=Get-PcControlView -StateDir $deviceState -Connection $state
  $lines=@(("Connection: "+$state.status),$control.message,("Last update: "+$state.updatedAt),("Device: "+$state.deviceId))
  if(-not $workerPath){$lines+='The selected Personal Commands task could not be verified.'}
  if($state.status -eq 'recovery_required'){
   $lines+='The worker could not verify the previous shutdown. A signed recovery release is required.'
   $script:pcReconnectRequestedAt=$null
  }elseif($state.status -eq 'disconnecting'){
   $lines+='The worker is finishing its shutdown. The connection is paused.'
  }elseif($state.status -in @('connecting','reconnecting')){
   $tlsFailures=@('SELF_SIGNED_CERT_IN_CHAIN','DEPTH_ZERO_SELF_SIGNED_CERT','UNABLE_TO_VERIFY_LEAF_SIGNATURE','UNABLE_TO_GET_ISSUER_CERT_LOCALLY','CERT_HAS_EXPIRED','ERR_TLS_CERT_ALTNAME_INVALID')
   $lines+=if($tlsFailures -ccontains $state.reason){'Encrypted connection rejected: '+$state.reason+'. Retrying; certificate verification remains enabled.'}else{'Waiting for an encrypted connection. Automatic recovery is enabled.'}
  }
  if($script:pcReconnectRequestedAt){
   if($state.status -in @('connected','working') -and (ConvertTo-PcUtcTimestamp $state.updatedAt) -ge $script:pcReconnectRequestedAt){$lines+='Reconnect verified by a fresh running-worker heartbeat.';$script:pcReconnectRequestedAt=$null}
   else{
    $failure=Get-PcStartupFailure $deviceState
    $lines+=if($failure -and $failure.at -ge $script:pcReconnectRequestedAt){
     if($failure.code -eq 'UPDATE_CHANNEL_RECOVERY_REQUIRED'){'Reconnect needs a signed recovery release.'}
     else{'Reconnect worker failed to start: '+$failure.code+'. Automatic recovery remains enabled.'}
    }else{'Reconnect requested; waiting for a verified worker heartbeat.'}
   }
  }elseif($state.status -eq 'offline'){
   $failure=Get-PcStartupFailure $deviceState
   if($failure){$lines+='Last recorded startup failure: '+$failure.code+' at '+$failure.at.ToString('o')}
  }
  if(Test-Path -LiteralPath (Join-Path $deviceState 'runtime\KILL_SWITCH')){$lines+='Stop marker is present: tools remain held. This window does not clear it.'}
  if($script:pcControlError){$lines+=('Control error: '+$script:pcControlError)}
  try{
   $maintenance=Get-PcMaintenanceSetupView -StateDir $runtimeState -AgentRoot $agentRoot
   $lines+=('Maintenance: '+$maintenance.message)
   $maintenanceButton.Enabled=($maintenance.ready -ne $true -and $maintenance.available -eq $true)
   $maintenanceButton.Text=if($maintenance.action -eq 'wake'){'Reconnect administrator maintenance'}else{'Set up administrator maintenance'}
  }catch{$lines+='Maintenance: status unavailable.';$maintenanceButton.Enabled=$false}
  $label.Text=$lines -join [Environment]::NewLine
  $privacyButton.Text = if (Test-Path -LiteralPath $privateMarker) { 'Resume commands' } else { 'Private mode' }
}
$selectControl={
 param([string]$Mode)
 $script:pcControlError=$null
 try {
  Set-PcLocalControlSelection -StateDir $deviceState -Mode $Mode|Out-Null
  [void](Restart-PcForControlSelection -StateDir $deviceState -TaskName $TaskName)
  & $refresh
 }catch{$script:pcControlError=$_.Exception.Message;& $refresh}
}
$fullButton=New-Object Windows.Forms.Button
$fullButton.Text='Enable Full Control'
$fullButton.Location=New-Object Drawing.Point(20,190)
$fullButton.Size=New-Object Drawing.Size(270,34)
$fullButton.Add_Click({
 $answer=[Windows.Forms.MessageBox]::Show($form,'Full Control lets your connected AI read and change files, run commands and use apps with your Windows account permissions. It is not a sandbox. Stop and Private mode still apply. Enable it on this computer?','Enable Full Control',[Windows.Forms.MessageBoxButtons]::YesNo,[Windows.Forms.MessageBoxIcon]::Warning,[Windows.Forms.MessageBoxDefaultButton]::Button2)
 if($answer -eq [Windows.Forms.DialogResult]::Yes){& $selectControl 'full'}
})
$form.Controls.Add($fullButton)
$restrictedButton=New-Object Windows.Forms.Button
$restrictedButton.Text='Use Restricted Mode'
$restrictedButton.Location=New-Object Drawing.Point(310,190)
$restrictedButton.Size=New-Object Drawing.Size(270,34)
$restrictedButton.Add_Click({& $selectControl 'restricted'})
$form.Controls.Add($restrictedButton)
$privacyButton = New-Object Windows.Forms.Button
$privacyButton.Location = New-Object Drawing.Point(20,250)
$privacyButton.Size = New-Object Drawing.Size(170,32)
$privacyButton.Add_Click({
  if (Test-Path -LiteralPath $privateMarker) { Remove-Item -LiteralPath $privateMarker } else { [IO.File]::WriteAllText($privateMarker,'Selected locally by owner') }
  & $refresh
})
$form.Controls.Add($privacyButton)
$restartButton = New-Object Windows.Forms.Button
$restartButton.Text = 'Reconnect'
$restartButton.Location = New-Object Drawing.Point(230,250)
$restartButton.Size = New-Object Drawing.Size(130,32)
$restartButton.Add_Click({
 $script:pcControlError=$null
 $script:pcReconnectRequestedAt=[DateTime]::UtcNow
 $restartButton.Enabled=$false
 $label.Text='Reconnect requested; restarting the worker and preserving your existing controls.'
 $form.Refresh()
 try {
  Set-PcConnectionAction -Action Reconnect -StateDir $deviceState -TaskName $TaskName
  & $refresh
 }catch{$script:pcReconnectRequestedAt=$null;$script:pcControlError='Could not reconnect. '+$_.Exception.Message;& $refresh}
 finally{$restartButton.Enabled=$true}
})
$form.Controls.Add($restartButton)
$disconnectButton=New-Object Windows.Forms.Button
$disconnectButton.Text='Disconnect'
$disconnectButton.Location=New-Object Drawing.Point(420,250)
$disconnectButton.Size=New-Object Drawing.Size(130,32)
$disconnectButton.Add_Click({
 $script:pcControlError=$null
 $script:pcReconnectRequestedAt=$null
 try {
  Set-PcConnectionAction -Action Disconnect -StateDir $deviceState -TaskName $TaskName
  & $refresh
 }catch{$script:pcControlError='Could not disconnect. '+$_.Exception.Message;& $refresh}
})
$form.Controls.Add($disconnectButton)
$maintenanceButton=New-Object Windows.Forms.Button
$maintenanceButton.Text='Set up administrator maintenance'
$maintenanceButton.Location=New-Object Drawing.Point(20,265)
$maintenanceButton.Size=New-Object Drawing.Size(270,34)
$maintenanceButton.Add_Click({
 $script:pcControlError=$null
 try{
  $result=Invoke-PcMaintenanceSetup -StateDir $runtimeState -AgentRoot $agentRoot
  if(-not $result.ready){throw 'MAINTENANCE_SETUP_READBACK_FAILED'}
 }catch{
  $script:pcControlError=$_.Exception.Message
  if($script:pcControlError -eq 'WINDOWS_ADMINISTRATOR_SETUP_FAILED'){$script:pcControlError+="; use this Windows account's administrator token. Credentials for a different administrator account cannot enroll this device."}
 }
 & $refresh
})
$form.Controls.Add($maintenanceButton)
$timer = New-Object Windows.Forms.Timer
$timer.Interval = 2000
$timer.Add_Tick($refresh)
$timer.Start()
& $refresh
try { [void]$form.ShowDialog() } finally { $timer.Dispose(); $form.Dispose() }
