$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$deviceState = Join-Path $env:USERPROFILE '.personal-commands-device'
$form = New-Object Windows.Forms.Form
$form.Text = 'Personal Commands — This Windows PC'
$form.Size = New-Object Drawing.Size(500,280)
$form.StartPosition = 'CenterScreen'
$label = New-Object Windows.Forms.Label
$label.Location = New-Object Drawing.Point(20,20)
$label.Size = New-Object Drawing.Size(450,90)
$form.Controls.Add($label)
$notice = New-Object Windows.Forms.Label
$notice.Text = 'Connects directly to your cloud service. Your Mac can be offline. Desktop control needs an unlocked Windows session. Private mode pauses incoming commands.'
$notice.Location = New-Object Drawing.Point(20,160)
$notice.Size = New-Object Drawing.Size(450,60)
$form.Controls.Add($notice)
$privateMarker = Join-Path $deviceState 'runtime\PRIVATE_HUMAN'
$refresh = {
  $statusPath = Join-Path $deviceState 'connection-status.json'
  if (Test-Path -LiteralPath $statusPath) {
    $state = Get-Content -LiteralPath $statusPath -Raw | ConvertFrom-Json
    $label.Text = "Connection: $($state.status)`nLast update: $($state.updatedAt)`nDevice: $($state.deviceId)"
  } else { $label.Text = 'Waiting for the device agent.' }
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
$restartButton.Add_Click({ Stop-ScheduledTask -TaskName 'Personal Commands Device'; Start-ScheduledTask -TaskName 'Personal Commands Device'; & $refresh })
$form.Controls.Add($restartButton)
$timer = New-Object Windows.Forms.Timer
$timer.Interval = 2000
$timer.Add_Tick($refresh)
$timer.Start()
& $refresh
try { [void]$form.ShowDialog() } finally { $timer.Dispose(); $form.Dispose() }
