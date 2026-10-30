# Retired source-ZIP publisher. This compatibility entry point never builds or publishes.
Write-Output 'The legacy Windows source-ZIP publisher has been replaced. windows-release.json must remain retired.'
Write-Output 'Build the locked Windows service payload with agent/scripts/build-companion.mjs --windows-service, including the matching bundled Node executable and LICENSE.'
Write-Output 'Prepare that inventoried payload with prepareExecutableReleasePackage from agent/src/updates/executable-release.mjs; retain EXECUTABLE.json and the final inventory.'
Write-Output 'Compile the exact prepared tree with cloud/connection/scripts/build-windows-installer.mjs and NSIS.'
Write-Output 'Independently extract and verify the compiled installer against that prepared tree before promoting its immutable EXE, windows-development-release.json and download page.'
Write-Output 'Canonical Windows download: https://personal-commands-connection.vercel.app/download/windows/'
Write-Output 'No artifacts, manifests, connection files or installed software were changed.'
exit 1
