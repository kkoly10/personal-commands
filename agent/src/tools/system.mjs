import os from 'node:os';
import fs from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { policySummary, killSwitchStatus } from '../policy.mjs';
import {connectionDiagnostics} from '../devices/connection-diagnostics.mjs';
import {windowsCrashDiagnostics} from '../devices/windows-crash-diagnostics.mjs';

async function listSystemProcesses(limit = 200) {
  const output = await new Promise((resolve, reject) => {
    const child = spawn('/bin/ps', ['-axo', 'pid=,ppid=,user=,%cpu=,%mem=,etime=,comm='], { shell: false, stdio: ['ignore','pipe','pipe'] });
    let out = '', err = '';
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.stderr.on('data', (d) => { err += d.toString(); });
    child.on('error', reject);
    child.on('close', (code) => code === 0 ? resolve(out) : reject(new Error(err || `ps exited ${code}`)));
  });
  const rows = output.split(/\r?\n/).filter(Boolean).slice(0, Math.max(1, Math.min(Number(limit) || 200, 1000))).map((line) => {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(.+)$/);
    if (!match) return { raw: line.trim() };
    return { pid: Number(match[1]), ppid: Number(match[2]), user: match[3], cpuPercent: Number(match[4]), memoryPercent: Number(match[5]), elapsed: match[6], command: match[7] };
  });
  return { count: rows.length, processes: rows };
}

export function createSystemTools(config, processManager) {
  return {
    async info() {
      return { name: config.name, version: config.version, hostname: os.hostname(), platform: process.platform, arch: process.arch, node: process.version, uptimeSeconds: Math.round(os.uptime()), totalMemoryBytes: os.totalmem(), freeMemoryBytes: os.freemem(), cpus: os.cpus().length, home: os.homedir() };
    },
    async health(_args,context={}) {
      const killSwitch=await killSwitchStatus(config);
      const diagnostics=await connectionDiagnostics(config);
      if(process.platform==='win32')diagnostics.nativeCrashes=killSwitch.active||context.canRunDiagnostics?.()===false?
        {state:'not_queried_while_stopped_or_private'}:await windowsCrashDiagnostics(diagnostics);
      return { ok: true, timestamp: new Date().toISOString(), processUptimeSeconds:Math.floor(process.uptime()),
        connectionDiagnostics:diagnostics,
        killSwitchActive: killSwitch.active, ownerEmergencyStopActive: killSwitch.ownerEmergencyStopActive,
        safetyHoldActive: killSwitch.safetyHoldActive, killSwitch,
        processSessions: processManager.list().length, mode: config.mode };
    },
    async policyStatus() { const killSwitch=await killSwitchStatus(config); return { ...policySummary(config), killSwitchActive:killSwitch.active, ownerEmergencyStopActive:killSwitch.ownerEmergencyStopActive, safetyHoldActive:killSwitch.safetyHoldActive, killSwitch }; },
    async processes(args) { return await listSystemProcesses(args.limit); },
    async auditTail(args) {
      const raw = await fs.readFile(config.auditLogFile, 'utf8').catch(() => '');
      const lines = raw.split(/\r?\n/).filter(Boolean);
      const limit = Math.max(1, Math.min(Number(args.limit) || 50, 500));
      return { count: Math.min(limit, lines.length), entries: lines.slice(-limit).map((line) => { try { return JSON.parse(line); } catch { return { raw: line }; } }) };
    }
  };
}
