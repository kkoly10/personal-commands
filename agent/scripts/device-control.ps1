param([string]$StateDir,[string]$TaskName='Personal Commands Device')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
. (Join-Path (Split-Path $PSScriptRoot -Parent) 'native\windows\device-lifecycle.ps1')
$deviceState = if($StateDir){[IO.Path]::GetFullPath($StateDir)}else{Get-PcDeviceStateDir}
New-Item -ItemType Directory -Path (Join-Path $deviceState 'runtime') -Force | Out-Null
$workerPath=Join-Path $PSScriptRoot 'start-device.mjs'
$form = New-Object Windows.Forms.Form
$form.Text = 'Personal Commands — This Windows PC'
$form.Size = New-Object Drawing.Size(560,300)
$form.StartPosition = 'CenterScreen'
$label = New-Object Windows.Forms.Label
$label.Location = New-Object Drawing.Point(20,20)
$label.Size = New-Object Drawing.Size(510,90)
$form.Controls.Add($label)
$notice = New-Object Windows.Forms.Label
$notice.Text = 'Connects directly to your cloud service. Recovers automatically after sign-in, unlock, or a stopped agent. Disconnect stays disconnected until Reconnect. Private mode pauses commands. Desktop control needs an unlocked Windows session.'
$notice.Location = New-Object Drawing.Point(20,160)
$notice.Size = New-Object Drawing.Size(510,80)
$form.Controls.Add($notice)
$privateMarker = Join-Path $deviceState 'runtime\PRIVATE_HUMAN'
$refresh = {
  $state = Get-PcConnectionView -StateDir $deviceState -WorkerPath $workerPath
  $label.Text = "Connection: $($state.status)`nLast update: $($state.updatedAt)`nDevice: $($state.deviceId) $($state.reason)"
  $privacyButton.Text = if (Test-Path -LiteralPath $privateMarker) { 'Resume commands' } else { 'Private mode' }
}
$privacyButton = New-Object Windows.Forms.Button
$privacyButton.Location = New-Object Drawing.Point(20,115)
$privacyButton.Size = New-Object Drawing.Size(170,32)
$privacyButton.Add_Click({
  if (Test-Path -LiteralPath $privateMarker) { Remove-Item -LiteralPath $privateMarker } else { [IO.File]::WriteAllText($privateMarker,'Selected locally by owner') }
  & $refresh
})
$form.Controls.Add($privacyButton)
$restartButton = New-Object Windows.Forms.Button
$restartButton.Text = 'Reconnect'
$restartButton.Location = New-Object Drawing.Point(210,115)
$restartButton.Size = New-Object Drawing.Size(130,32)
$restartButton.Add_Click({
 try {
  Set-PcConnectionAction -Action Reconnect -StateDir $deviceState -TaskName $TaskName
  & $refresh
 }catch{$label.Text='Could not reconnect. '+$_.Exception.Message}
})
$form.Controls.Add($restartButton)
$disconnectButton=New-Object Windows.Forms.Button
$disconnectButton.Text='Disconnect'
$disconnectButton.Location=New-Object Drawing.Point(360,115)
$disconnectButton.Size=New-Object Drawing.Size(130,32)
$disconnectButton.Add_Click({
 try {
  Set-PcConnectionAction -Action Disconnect -StateDir $deviceState -TaskName $TaskName
  & $refresh
 }catch{$label.Text='Could not disconnect. '+$_.Exception.Message}
})
$form.Controls.Add($disconnectButton)
$timer = New-Object Windows.Forms.Timer
$timer.Interval = 2000
$timer.Add_Tick($refresh)
$timer.Start()
& $refresh
try { [void]$form.ShowDialog() } finally { $timer.Dispose(); $form.Dispose() }
