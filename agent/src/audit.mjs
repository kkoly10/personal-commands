import fs from 'node:fs/promises';
import path from 'node:path';
import { sha256 } from './utils.mjs';
import {redactText} from './output-boundary.mjs';

const SECRET_KEY = /(password|passwd|secret|token|api[_-]?key|authorization|cookie|credential|private[_-]?key|session|recovery[_-]?code|database[_-]?url|connection[_-]?string)/i;
const SECRET_PATTERNS = [
  /\bsk-[A-Za-z0-9_-]{12,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+\/-]+=*/gi,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  /((?:password|passwd|token|secret|api[_-]?key)\s*[=:]\s*)[^\s'\"]+/gi
];

function redactString(value) {
  let output = String(value);
  for (const pattern of SECRET_PATTERNS) output = output.replace(pattern, (m, prefix) => prefix ? `${prefix}[REDACTED]` : '[REDACTED]');
  return redactText(output);
}

function redactObject(value, key = '') {
  if (SECRET_KEY.test(key)) return '[REDACTED]';
  if (Array.isArray(value)) return value.map((v) => redactObject(v));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redactObject(v, k)]));
  if (typeof value === 'string') return redactString(value);
  return value;
}

export function sanitizeAuditArgs(tool, args) {
  const cloned = { ...(args ?? {}) };
  if(tool.startsWith('browser.session.')&&cloned.action){cloned.action={kind:cloned.action.kind,redacted:true,sha256:sha256(JSON.stringify(cloned.action))};}
  if(tool.startsWith('browser.session.'))for(const field of ['url','expect'])if(cloned[field]!==undefined)cloned[field]={redacted:true,sha256:sha256(JSON.stringify(cloned[field]))};
  if(tool==='documents.generate'&&cloned.spec){const body=JSON.stringify(cloned.spec);cloned.spec={redacted:true,chars:body.length,sha256:sha256(body)};}
  const sensitiveFields = new Set(['text', 'content', 'data', 'stdin', 'body', 'subject', 'oldText','newText']);
  if (['ui.type', 'ui.set_text', 'clipboard.write', 'filesystem.write', 'filesystem.append', 'filesystem.replace_exact', 'process.input', 'terminal.input', 'mail.compose_draft', 'mail.send', 'messages.prepare', 'messages.send'].includes(tool)) {
    for (const field of sensitiveFields) {
      if (typeof cloned[field] === 'string') {
        cloned[field] = { redacted: true, chars: cloned[field].length, sha256: sha256(cloned[field]) };
      }
    }
  }
  if (['shell.exec', 'terminal.exec', 'terminal.app_run'].includes(tool) && typeof cloned.command === 'string') {
    cloned.command = { redacted: true, chars: cloned.command.length, sha256: sha256(cloned.command) };
  }

  if (tool === 'automation.applescript' && typeof cloned.script === 'string') {
    cloned.script = { redacted: true, chars: cloned.script.length, sha256: sha256(cloned.script) };
  }
  if (tool.startsWith('facetime.') && typeof cloned.target === 'string') {
    cloned.target = { redacted: true, chars: cloned.target.length, sha256: sha256(cloned.target) };
  }

  if (tool === 'credential.fill_keychain') {
    for (const field of ['account','service','server']) {
      if (typeof cloned[field] === 'string') cloned[field] = { redacted: true, chars: cloned[field].length, sha256: sha256(cloned[field]) };
    }
  }
  if (tool === 'download.start' && typeof cloned.url === 'string') {
    try { const u = new URL(cloned.url); cloned.url = `${u.origin}${u.pathname}`; } catch { cloned.url = '[REDACTED_URL]'; }
  }
  if(tool.startsWith('messages.')&&typeof cloned.to==='string'){
    cloned.to={redacted:true,chars:cloned.to.length,sha256:sha256(cloned.to)};
  }

  if (tool.startsWith('mail.')) {
    for(const field of ['from','subjectContains','accountId'])if(typeof cloned[field]==='string')cloned[field]={redacted:true,chars:cloned[field].length,sha256:sha256(cloned[field])};
    for (const field of ['to','cc','bcc']) {
      if (Array.isArray(cloned[field])) cloned[field] = cloned[field].map((v) => ({ redacted: true, chars: String(v).length, sha256: sha256(String(v)) }));
      else if (typeof cloned[field] === 'string') cloned[field] = { redacted: true, chars: cloned[field].length, sha256: sha256(cloned[field]) };
    }
  }

  if ((tool === 'process.exec' || tool === 'process.start') && Array.isArray(cloned.args)) {
    const secretFlag = /^(?:--?|\/)(?:password|passwd|token|secret|api[-_]?key|authorization|cookie|credential)(?:=|$)/i;
    const out = [];
    const codeFlags=new Set(['-e','--eval','-c','--execute']);
    for (let i = 0; i < cloned.args.length; i++) {
      const value = String(cloned.args[i]);
      if(codeFlags.has(value) && i+1<cloned.args.length) {out.push(value);const code=String(cloned.args[++i]);out.push({redacted:true,chars:code.length,sha256:sha256(code)});}
      else if (secretFlag.test(value)) {
        const eq = value.indexOf('=');
        if (eq >= 0) out.push(`${value.slice(0, eq + 1)}[REDACTED]`);
        else {
          out.push(value);
          if (i + 1 < cloned.args.length) { out.push('[REDACTED]'); i++; }
        }
      } else out.push(value);
    }
    cloned.args = out;
  }
  return redactObject(cloned);
}

export async function writeAudit(config, entry) {
  await fs.mkdir(path.dirname(config.auditLogFile), { recursive: true, mode: 0o700 });
  const row = JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n';
  await fs.appendFile(config.auditLogFile, row, { encoding: 'utf8', mode: 0o600 });
  await fs.chmod(config.auditLogFile, 0o600).catch(() => {});
}
