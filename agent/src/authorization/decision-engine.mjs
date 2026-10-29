// Deterministic, profile-driven authorization decisions.
// This is intentionally separate from session privacy (who can access the Mac).
// Commercial guarded mode requires an actual sandbox/egress broker before
// arbitrary host execution can be described as contained.
export const AUTHORIZATION_DECISIONS = Object.freeze(['ALLOW', 'ASK', 'BLOCK', 'HUMAN_HANDOFF']);
export const AUTHORIZATION_PROFILES = Object.freeze([
  'observe', 'developer', 'personal_trusted_owner', 'commercial_guarded'
]);
export const POLICY_ENGINE_VERSION = 2;

function outcome(decision, reasonCode, extra = {}) {
  return Object.freeze({ decision, reasonCode, policyVersion: POLICY_ENGINE_VERSION, ...extra });
}

export function evaluateAction(manifest, options = {}) {
  if (!manifest || manifest.schemaVersion !== 1 || !manifest.tool || !manifest.resource) {
    return outcome('BLOCK', 'MANIFEST_INVALID');
  }
  const {
    profile = 'developer',
    ownerAuthenticated = false,
    ownerFullControl = false,
    privateHuman = false,
    killSwitch = false,
    standingPermission = null,
    guardedExecutorVerified = false,
    organizationHardDeny = false
  } = options;
  if (!AUTHORIZATION_PROFILES.includes(profile)) return outcome('BLOCK', 'PROFILE_UNKNOWN');

  // Emergency controls and status have deliberately tiny exemptions.
  const statusOnly = manifest.tool === 'system.health';
  if (privateHuman && !statusOnly) return outcome('BLOCK', 'PRIVATE_HUMAN_ACTIVE');
  if (killSwitch && !statusOnly) return outcome('BLOCK', 'KILL_SWITCH_ACTIVE');
  if (manifest.provenance.sensitiveSurface) return outcome('BLOCK', 'SENSITIVE_SURFACE_BLOCKED');
  if (manifest.provenance.humanVerification || manifest.impact === 'human_authentication') {
    return outcome('HUMAN_HANDOFF', 'PROVIDER_HUMAN_AUTH_REQUIRED');
  }
  if (manifest.impact === 'secret_disclosure') return outcome('BLOCK', 'SECRET_DISCLOSURE_BLOCKED');
  if (manifest.impact === 'catastrophic') return outcome('BLOCK', 'CATASTROPHIC_BLOCKED');
  if (organizationHardDeny || manifest.provenance.organizationHardDeny) {
    return outcome('BLOCK', 'ORGANIZATION_HARD_DENY');
  }
  if (profile === 'observe' && manifest.sideEffect) return outcome('BLOCK', 'OBSERVE_READ_ONLY');
  if (!statusOnly && standingPermission === 'block') return outcome('BLOCK', 'STANDING_BLOCK');
  if (!statusOnly && standingPermission === 'ask') return outcome('ASK', 'STANDING_ASK');
  if (statusOnly || !manifest.sideEffect || manifest.impact === 'read') return outcome('ALLOW', 'READ_ONLY');

  // A verified owner transition is required independently of model arguments,
  // environment variables, and the claimed profile name.
  if (profile === 'personal_trusted_owner' && !ownerAuthenticated) {
    return outcome('ASK', 'OWNER_AUTHENTICATION_REQUIRED');
  }

  const resource = manifest.resource;
  const external = ['external_write', 'destructive', 'trust_change'].includes(manifest.impact);
  const production = resource.environment === 'production';
  const unknownCloudTarget = resource.kind === 'cloud_resource' &&
    !resource.targetVerified;

  // Neither prompt-injected content nor an ordinary approval may change policy.
  if (manifest.impact === 'trust_change') return outcome('ASK', 'TRUST_CHANGE_OWNER_AUTH_REQUIRED');
  if (manifest.provenance.originatedFromUntrustedContent &&
      !manifest.provenance.ownerStandingGrantVerified && external) {
    return outcome('ASK', 'UNTRUSTED_CONTENT_CANNOT_GRANT_AUTHORITY');
  }
  if (resource.kind === 'git_repository' &&
      (manifest.operation.force || resource.protectedTarget)) {
    return outcome('ASK', 'PROTECTED_OR_FORCE_PUSH');
  }
  if (manifest.impact === 'destructive' && resource.kind === 'cloud_resource') {
    return outcome('ASK', 'CLOUD_DESTRUCTIVE_ACTION');
  }
  if (manifest.impact === 'destructive' && (production || resource.protectedTarget)) {
    return outcome('ASK', 'DESTRUCTIVE_PROTECTED_TARGET');
  }

  const localOwnerFull = profile === 'personal_trusted_owner' && ownerAuthenticated && ownerFullControl === true;
  const declaredScopeSatisfied = !resource.ownerScopeRestricted ||
    (resource.ownerScopeSatisfied === true && resource.targetVerified === true && manifest.verifiedExternalTarget === true);
  if (localOwnerFull && resource.kind === 'cloud_resource' &&
      resource.ownerScopeRestricted && resource.targetVerified && !resource.protectedTarget && !declaredScopeSatisfied) {
    return outcome('ASK', 'OWNER_TARGET_SCOPE_MISMATCH');
  }

  // Local Full already records the owner's standing delegation for ordinary
  // tasks. A missing cloud-registration entry, unknown environment or opaque
  // command is not a second request for that same consent. Keep real owner
  // restrictions and exceptional-action checks; do not invent target proof.
  if (localOwnerFull && manifest.impact !== 'destructive' &&
      resource.kind !== 'git_repository' &&
      !resource.protectedTarget && declaredScopeSatisfied &&
      manifest.operation.batchSize <= 100 &&
      !(resource.kind === 'communication' && manifest.operation.recipients > 10)) {
    return outcome('ALLOW', 'LOCAL_OWNER_FULL_CONTROL', {
      ...(manifest.opaqueHostExecution ? { containment: 'TRUSTED_HOST_NOT_SANDBOXED' } : {})
    });
  }
  if (production && external) return outcome('ASK', 'PRODUCTION_EXTERNAL_CHANGE');
  if (unknownCloudTarget) return outcome('ASK', 'CLOUD_TARGET_UNVERIFIED');
  if (resource.kind === 'cloud_resource' && external &&
      resource.environment === 'unknown') return outcome('ASK', 'CLOUD_ENVIRONMENT_UNVERIFIED');

  if (manifest.impact === 'external_write' && resource.kind === 'git_repository' &&
      (manifest.operation.force || resource.protectedTarget)) {
    return outcome('ASK', 'PROTECTED_OR_FORCE_PUSH');
  }

  if (profile === 'commercial_guarded') {
    if (manifest.opaqueHostExecution && !guardedExecutorVerified) {
      return outcome('BLOCK', 'GUARDED_EXECUTOR_REQUIRED');
    }
    if (external && !manifest.verifiedExternalTarget) {
      return outcome('ASK', 'EXTERNAL_TARGET_UNVERIFIED');
    }
    if (standingPermission === 'block') return outcome('BLOCK', 'STANDING_BLOCK');
    if (standingPermission === 'allow') return outcome('ALLOW', 'STANDING_ALLOW');
    return outcome('ASK', 'MANAGED_POLICY_APPROVAL_REQUIRED');
  }

  if (profile === 'developer') {
    if (manifest.opaqueHostExecution && manifest.capability === 'shell') {
      return outcome('BLOCK', 'DEVELOPER_RAW_SHELL_DISABLED');
    }
    if (external) return outcome('ASK', 'DEVELOPER_EXTERNAL_ACTION');
    return outcome('ALLOW', 'DEVELOPER_ROUTINE');
  }

  // Personal owner: routine work is automatic, not per-action ASK.
  if (standingPermission === 'block') return outcome('BLOCK', 'STANDING_BLOCK');
  if (standingPermission === 'ask') return outcome('ASK', 'STANDING_ASK');

  if (external && manifest.resource.kind === 'communication' &&
      manifest.operation.recipients > 10) {
    return outcome('ASK', 'LARGE_OUTBOUND_BATCH');
  }
  if (manifest.impact === 'destructive' && resource.environment === 'unknown') {
    return outcome('ASK', 'DESTRUCTIVE_ENVIRONMENT_UNVERIFIED');
  }
  if (manifest.operation.batchSize > 100) return outcome('ASK', 'HIGH_VELOCITY');
  if (external && !manifest.verifiedExternalTarget &&
      resource.kind !== 'communication') {
    return outcome('ASK', 'EXTERNAL_TARGET_UNVERIFIED');
  }
  return outcome('ALLOW', 'TRUSTED_OWNER_ROUTINE', {
    ...(manifest.opaqueHostExecution ? { containment: 'TRUSTED_HOST_NOT_SANDBOXED' } : {})
  });
}
