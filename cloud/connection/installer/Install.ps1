param([string]$ConnectionFile=(Join-Path $PSScriptRoot 'connection.pcdevice'))
# Compatibility entry point only. Do not read, consume or delete the connection file.
Write-Output 'This setup script has been replaced by the Windows installer.'
Write-Output 'Download the current installer from https://personal-commands-connection.vercel.app/download/windows/'
Write-Output 'Keep your existing connection.pcdevice file. Select it in the installer only when connecting a new computer.'
Write-Output 'For an existing connection, leave the installer connection-file field blank to retain the saved pairing.'
Write-Output 'No files, connection settings, permissions or installed software were changed.'
exit 1
