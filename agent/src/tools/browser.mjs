import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { AgentError } from '../errors.mjs';

const HUMAN_VERIFICATION = /\b(hcaptcha|recaptcha|captcha|turnstile|verify\s+(?:you\s+are|that\s+you\s+are)\s+human|i\s*['’]?m\s+not\s+a\s+robot|human\s+verification|checking\s+your\s+browser)\b/i;
const SUPPORTED = ['Safari', 'Google Chrome', 'Chromium', 'Brave Browser', 'Microsoft Edge'];

async function execFile(executable, args) {
  return await new Promise((resolve, reject) => {
    const child = spawn(executable, args, { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new AgentError(stderr.trim() || `Command exited ${code}`, 'BROWSER_COMMAND_FAILED'));
    });
  });
}

function quote(v) { return String(v ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"'); }
async function osa(script) { return (await execFile('/usr/bin/osascript', ['-e', script])).stdout.trim(); }

export function createBrowserTools(config) {
  function requireMac() { if (process.platform !== 'darwin') throw new AgentError('Browser Apple Events currently require macOS.', 'MACOS_REQUIRED'); }

  async function openUrl(args) {
    requireMac();
    const url = new URL(String(args.url));
    if (!['http:', 'https:'].includes(url.protocol)) throw new AgentError('Only http/https URLs are supported.', 'URL_SCHEME_DENIED');
    const cmd = args.app ? ['-a', String(args.app), url.toString()] : [url.toString()];
    await execFile('/usr/bin/open', cmd);
    return { opened: true, url: url.toString(), app: args.app ?? null };
  }

  async function frontUrl(args) {
    requireMac();
    const browser = String(args.browser ?? 'Safari');
    if (browser === 'Safari') {
      const url = await osa('tell application "Safari" to return URL of front document');
      return { browser, url };
    }
    if (SUPPORTED.includes(browser) && browser !== 'Safari') {
      const url = await osa(`tell application "${quote(browser)}" to return URL of active tab of front window`);
      return { browser, url };
    }
    throw new AgentError(`Unsupported browser for front_url: ${browser}`, 'BROWSER_UNSUPPORTED');
  }

  async function frontTitle(args) {
    requireMac();
    const browser = String(args.browser ?? 'Safari');
    if (browser === 'Safari') return { browser, title: await osa('tell application "Safari" to return name of front document') };
    if (SUPPORTED.includes(browser) && browser !== 'Safari') return { browser, title: await osa(`tell application "${quote(browser)}" to return title of active tab of front window`) };
    throw new AgentError(`Unsupported browser for front_title: ${browser}`, 'BROWSER_UNSUPPORTED');
  }

  async function listTabs(args) {
    requireMac();
    const browser = String(args.browser ?? 'Safari');
    const limit = Math.max(1, Math.min(Number(args.limit) || 50, 200));
    let output = '';
    if (browser === 'Safari') {
      output = await osa(`tell application "Safari"\nset out to ""\nrepeat with w in windows\nrepeat with t in tabs of w\nset out to out & name of t & tab & URL of t & linefeed\nend repeat\nend repeat\nreturn out\nend tell`);
    } else if (SUPPORTED.includes(browser)) {
      output = await osa(`tell application "${quote(browser)}"\nset out to ""\nrepeat with w in windows\nrepeat with t in tabs of w\nset out to out & title of t & tab & URL of t & linefeed\nend repeat\nend repeat\nreturn out\nend tell`);
    } else throw new AgentError(`Unsupported browser: ${browser}`, 'BROWSER_UNSUPPORTED');
    const tabs = output.split(/\r?\n/).filter(Boolean).slice(0, limit).map((line) => { const [title, url] = line.split('\t'); return { title, url }; });
    return { browser, count: tabs.length, tabs };
  }

  async function accessibilityText(browser, maxElements = 350) {
    const app = quote(browser);
    const max = Math.max(1, Math.min(Number(maxElements) || 350, 700));
    const script = `tell application "System Events"\n` +
      `tell application process "${app}"\nset out to ""\nset n to 0\ntry\nset elems to entire contents of front window\n` +
      `repeat with e in elems\nset n to n + 1\nif n > ${max} then exit repeat\nset nm to ""\nset d to ""\nset v to ""\n` +
      `try\nset nm to name of e\nend try\ntry\nset d to description of e\nend try\ntry\nset v to value of e as text\nend try\n` +
      `set out to out & nm & " " & d & " " & v & linefeed\nend repeat\nend try\nreturn out\nend tell\nend tell`;
    return await osa(script);
  }

  async function verificationStatus(args) {
    requireMac();
    const browser = String(args.browser ?? 'Safari');
    if (!SUPPORTED.includes(browser)) throw new AgentError(`Unsupported browser: ${browser}`, 'BROWSER_UNSUPPORTED');
    let url = '', title = '', accessibility = '';
    try { url = (await frontUrl({ browser })).url; } catch {}
    try { title = (await frontTitle({ browser })).title; } catch {}
    try { accessibility = await accessibilityText(browser, args.maxElements); } catch {}
    const haystack = `${url}\n${title}\n${accessibility}`;
    const detected = HUMAN_VERIFICATION.test(haystack);
    if (detected) {
      const record = { detectedAt: new Date().toISOString(), browser, url, title, reason: 'human verification / CAPTCHA detected', action: 'Complete the challenge manually, then call browser.verification_status again.' };
      await fs.mkdir(path.dirname(config.humanVerificationGuardFile), { recursive: true, mode: 0o700 });
      await fs.writeFile(config.humanVerificationGuardFile, JSON.stringify(record, null, 2), { encoding: 'utf8', mode: 0o600 });
      return { detected: true, humanRequired: true, browser, url, title, automationPaused: true };
    }
    await fs.rm(config.humanVerificationGuardFile, { force: true }).catch(() => {});
    return { detected: false, humanRequired: false, browser, url, title, automationPaused: false };
  }

  return { openUrl, frontUrl, frontTitle, listTabs, verificationStatus };
}
