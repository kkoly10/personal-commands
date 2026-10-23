import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
test('Windows private updater survives agent retirement without creating a privileged permanent service',async()=>{
 const s=await fs.readFile(new URL('../scripts/launch-windows-runtime-update.ps1',import.meta.url),'utf8');
 assert.match(s,/-LogonType Interactive -RunLevel Limited/);assert.match(s,/Start-ScheduledTask -TaskName \$taskName/);assert.match(s,/Unregister-ScheduledTask -TaskName \$taskName/);
 assert.ok(!s.includes('New-ScheduledTaskTrigger'));assert.ok(!s.includes('-Password'));assert.ok(!s.includes('Remove-Item'));
 assert.ok(s.includes("if(Test-Path -LiteralPath $statusPath)"),'a pending/known update is observed before retrying');
});
test('Windows updater scripts parse on Windows before handoff',{skip:process.platform!=='win32'},()=>{
 const script=fileURLToPath(new URL('../scripts/launch-windows-runtime-update.ps1',import.meta.url));
 const exe=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
 const source="$tokens=$null;$errors=$null;[void][System.Management.Automation.Language.Parser]::ParseFile('"+script.replaceAll("'","''")+"',[ref]$tokens,[ref]$errors);if($errors.Count){$errors|Out-String|Write-Error;exit 1}";
 execFileSync(exe,['-NoProfile','-EncodedCommand',Buffer.from(source,'utf16le').toString('base64')],{encoding:'utf8'});
});
