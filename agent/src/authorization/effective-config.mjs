// Trusted Owner is a device-authenticated policy profile, not a string sent
// by the model and not a timer-based temporary elevation.
// The configured Developer mode stays intact until the Mac-local signed record
// is verified. No code path here enables or signs that record.
export async function effectiveAuthorizationConfig(config, ownerAuthority) {
  // This private grant is derived on every call. A cached effective config or
  // a profile label must never retain it after local Full is no longer verified.
  // Preserve the legacy no-op identity when no grant exists. Only literal true
  // grants execution, so an inactive configuration without it needs no rewrite.
  const base = config.allowUnlistedExecutables === true
    ? {...config, allowUnlistedExecutables: false} : config;
  if (config.authorizationPolicyEnforced !== true ||
      config.policyProfile !== 'personal_trusted_owner') return base;
  if (config.mode === 'observe') return base;

  const verified = ownerAuthority?.verifiedOwnerTrust
    ? await ownerAuthority.verifiedOwnerTrust() === true : false;
  if (!verified) {
    return {
      ...base, allowUnlistedExecutables: false, mode: 'developer', allowGitPush: false, allowMailSend: false,
      allowAppUpdates: false, allowAppInstalls: false
    };
  }

  const executables = new Set(config.allowedExecutables ?? []);
  // Legacy trusted-owner configurations retain their executable list. Existing
  // verified local Full additionally delegates ordinary installed executables;
  // capability, invocation and profile checks still run before dispatch.
  for (const cli of ['vercel', 'supabase', 'gh', 'stripe']) executables.add(cli);
  return {
    ...base,
    mode: 'full',
    enableHostShell: true,
    enableTerminalApp: true,
    allowGitPush: true,
    allowNetworkCommands: true,
    allowAppUpdates: true,
    allowAppInstalls: true,
    allowMailSend: true,
    // Verified local owner Full delegates ordinary UI control without a
    // second Terminal/.env flag; owner revocation still removes this grant.
    allowCoordinateClicks: true,
    allowedExecutables: executables,
    allowUnlistedExecutables: ['local_user_consent','owner_selected_windows_install'].includes(config.controlBasis),
    // Not raised by trusted-owner profile: human auth, catastrophic actions,
    // unsigned installers, AppleScript, bypassed CAPTCHA or secret exposure.
    allowCatastrophic: false,
    allowUnsignedApps: false
  };
}
