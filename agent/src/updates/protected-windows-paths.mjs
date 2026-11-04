// Shared by the fleet publisher and the Windows artifact builder. Keep this
// list dependency-free so a clean producer can verify it before npm ci.
export const protectedWindowsComponentPaths=Object.freeze(['bin/windows/ProcessHost.exe',...['windows-maintenance.ps1','windows-maintenance-broker.ps1','windows-maintenance-readiness.ps1','windows-portable-os.ps1','windows-signed-driver.ps1','windows-driver-update.ps1','windows-upgrade-evidence.ps1','windows-admin-operations.ps1','windows-admin-ticket.ps1','windows-admin-exec.ps1'].map(name=>'src/platform/'+name)]);
