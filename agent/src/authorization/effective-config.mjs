// Trusted Owner is a device-authenticated policy profile, not a string sent
// by the model and not a timer-based temporary elevation.
// The configured Developer mode stays intact until the Mac-local signed record
// is verified. No code path here enables or signs that record.
export async function effectiveAuthorizationConfig(config, ownerAuthority) {
  if (config.authorizationPolicyEnforced !== true ||
      config.policyProfile !== 'personal_trusted_owner') return config;
  if (config.mode === 'observe') return config;

  const verified = ownerAuthority?.verifiedOwnerTrust
    ? await ownerAuthority.verifiedOwnerTrust() === true : false;
  if (!verified) {
    return {
      ...config, mode: 'developer', allowGitPush: false, allowMailSend: false,
      allowAppUpdates: false, allowAppInstalls: false
    };
  }

  const executables = new Set(config.allowedExecutables ?? []);
  // Every executable is still checked by the action policy and original
  // process allowlist. These are explicitly authorized development CLIs.
  for (const cli of ['vercel', 'supabase', 'gh', 'stripe']) executables.add(cli);
  return {
    ...config,
    mode: 'full',
    enableHostShell: true,
    enableTerminalApp: true,
    allowGitPush: true,
    allowNetworkCommands: true,
    allowAppUpdates: true,
    allowAppInstalls: true,
    allowMailSend: true,
    allowedExecutables: executables,
    // Not raised by trusted-owner profile: human auth, catastrophic actions,
    // unsigned installers, AppleScript, bypassed CAPTCHA or secret exposure.
    allowCatastrophic: false,
    allowUnsignedApps: false
  };
}
