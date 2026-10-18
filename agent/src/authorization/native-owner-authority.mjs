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
    this.publicSource = path.join(rootDir, 'native/OwnerPublicVerifier.swift');
    this.buildRecord = path.join(rootDir, 'bin/owner-trust-build.json');
    this.guiSource = path.join(rootDir, 'native/OwnerControl.swift');
    this.guiBundle = path.join(rootDir, 'bin/Personal Commands Owner.app');
    this.guiHelper = path.join(this.guiBundle, 'Contents/MacOS/PersonalCommandsOwner');
    this.statusHelper = this.helper;
  }

  async helperBuildVerified() {
    try {
      const expected = JSON.parse(await fs.readFile(this.buildRecord, 'utf8'));
      const [actualSource, actualHelper] = await Promise.all([fs.readFile(this.source), fs.readFile(this.helper)]);
      const cliValid = expected.version === 1 && digest(actualSource) === expected.sourceSha256 && digest(actualHelper) === expected.binarySha256;
      if (!cliValid) return false;
      if (expected.publicSourceSha256 !== undefined &&
          digest(await fs.readFile(this.publicSource)) !== expected.publicSourceSha256) return false;
      if (expected.guiBinarySha256 !== undefined) {
        const checks = [[this.guiSource, expected.guiSourceSha256], [this.guiHelper, expected.guiBinarySha256],
          [path.join(this.guiBundle, 'Contents/Info.plist'), expected.guiInfoSha256],
          [path.join(this.guiBundle, 'Contents/Resources/runtime.json'), expected.guiOptionsSha256]];
        for (const [file, expectedHash] of checks) if (digest(await fs.readFile(file)) !== expectedHash) return false;
        this.statusHelper = this.guiHelper;
      } else this.statusHelper = this.helper;
      return true;
    } catch { return false; }
  }

  async status() {
    if (this.platform !== 'darwin') return {active:false,reasonCode:'MACOS_REQUIRED'};
    if (!await this.helperBuildVerified()) return {active:false,reasonCode:'OWNER_HELPER_UNVERIFIED'};
    try {
      const {stdout} = await new Promise((resolve,reject) => {
        this.probe(this.statusHelper, ['status'], {
          timeout: 5000, maxBuffer: 8192, windowsHide: true
        }, (error,stdout,stderr) => error ? reject(error) : resolve({stdout}));
      });
      const parsed = JSON.parse(stdout.trim());
      if (parsed.active === true && parsed.persistent === true &&
          parsed.profile === 'personal_trusted_owner') {
        return {active:true,profile:'personal_trusted_owner',persistent:true,reasonCode:'OWNER_DEVICE_PROOF_VALID'};
      }
      const permitted = new Set([
        'OWNER_RECORD_MISSING','OWNER_RECORD_INVALID','OWNER_RECORD_HOST_MISMATCH',
        'OWNER_PUBLIC_KEY_MISSING','OWNER_PUBLIC_KEY_UNAVAILABLE',
        'OWNER_SIGNATURE_INVALID'
      ]);
      return {active:false,reasonCode:permitted.has(parsed.reasonCode)
        ? parsed.reasonCode : 'OWNER_NOT_ENABLED'};
    } catch {
      return {active:false,reasonCode:'OWNER_HELPER_UNAVAILABLE'};
    }
  }

  async verifiedOwnerTrust() {
    return (await this.status()).active === true;
  }
}
