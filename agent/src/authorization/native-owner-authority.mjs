import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const defaultRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const digest = contents => crypto.createHash('sha256').update(contents).digest('hex');

// The owner trust probe is read-only. AI cannot invoke the 'enable' or 'disable'
// operations via MCP. Those are intentionally Mac-local interactive operations.
export class NativeOwnerTrustAuthority {
  constructor({ platform = process.platform, probe = execFile, rootDir = defaultRoot } = {}) {
    this.platform = platform;
    this.probe = probe;
    this.helper = path.join(rootDir, 'bin/komlan-owner-trust');
    this.source = path.join(rootDir, 'native/OwnerTrust.swift');
    this.buildRecord = path.join(rootDir, 'bin/owner-trust-build.json');
  }

  async helperBuildVerified() {
    try {
      const expected = JSON.parse(await fs.readFile(this.buildRecord, 'utf8'));
      const [actualSource, actualHelper] = await Promise.all([fs.readFile(this.source), fs.readFile(this.helper)]);
      return expected.version === 1 &&
        digest(actualSource) === expected.sourceSha256 &&
        digest(actualHelper) === expected.binarySha256;
    } catch { return false; }
  }

  async status() {
    if (this.platform !== 'darwin') return {active:false,reasonCode:'MACOS_REQUIRED'};
    if (!await this.helperBuildVerified()) return {active:false,reasonCode:'OWNER_HELPER_UNVERIFIED'};
    try {
      const {stdout} = await new Promise((resolve,reject) => {
        this.probe(this.helper, ['status'], {
          timeout: 5000, maxBuffer: 8192, windowsHide: true
        }, (error,stdout,stderr) => error ? reject(error) : resolve({stdout}));
      });
      const parsed = JSON.parse(stdout.trim());
      if (parsed.active === true && parsed.persistent === true &&
          parsed.profile === 'personal_trusted_owner') {
        return {active:true,profile:'personal_trusted_owner',persistent:true,reasonCode:'OWNER_DEVICE_PROOF_VALID'};
      }
      return {active:false,reasonCode:'OWNER_NOT_ENABLED'};
    } catch {
      return {active:false,reasonCode:'OWNER_HELPER_UNAVAILABLE'};
    }
  }

  async verifiedOwnerTrust() {
    return (await this.status()).active === true;
  }
}
