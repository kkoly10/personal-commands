import { PolicyError } from '../errors.mjs';
import { createActionManifest } from './action-manifest.mjs';
import { evaluateAction } from './decision-engine.mjs';

// The model and tool arguments must never supply ownerAuthenticated or trusted
// environment declarations. Those come only from local trusted components.
export class ProfilePolicyGate {
  constructor(config, { ownerAuthority = null, targetResolver = null } = {}) {
    this.config = config;
    this.ownerAuthority = ownerAuthority;
    this.targetResolver = targetResolver;
  }

  async decide({ tool, meta, args = {}, privateHuman = false, killSwitch = false }) {
    const trustedContext = !privateHuman && !killSwitch && this.targetResolver?.resolve
      ? await this.targetResolver.resolve({ tool, meta, args }) : {};
    const context = trustedContext && typeof trustedContext === 'object' ? trustedContext : {};
    const manifest = createActionManifest({ tool, meta, args, context });
    // Only a trusted, independently verified local authority may attest to Full.
    const ownerAuthenticated = this.ownerAuthority?.verifiedOwnerTrust
      ? await this.ownerAuthority.verifiedOwnerTrust() === true : false;
    const profile = this.config.policyProfile ||
      (this.config.mode === 'observe' ? 'observe' : 'developer');
    const result = evaluateAction(manifest, {
      profile,
      ownerAuthenticated,
      // The existing local Full selection is standing task authorization.
      // Neither a profile label nor an MCP argument can create this consent.
      ownerFullControl: ownerAuthenticated &&
        this.config.controlBasis === 'local_user_consent' &&
        this.config.mode !== 'observe',
      privateHuman,
      killSwitch,
      standingPermission: context.standingPermission ?? this.config.standingPermissions?.[tool] ?? null,
      // These policy declarations are loaded from trusted configuration;
      // a web page or MCP argument is never allowed to assert them.
      organizationHardDeny: this.config.organizationHardDeny === true,
      guardedExecutorVerified: this.config.guardedExecutorVerified === true
    });
    return { manifest, result };
  }

  async enforce(input) {
    const evaluated = await this.decide(input);
    const result = evaluated.result;
    if (result.decision === 'ALLOW') return evaluated;
    const code = result.decision === 'ASK'
      ? 'AUTHORIZATION_REQUIRED'
      : result.decision === 'HUMAN_HANDOFF'
        ? 'HUMAN_HANDOFF_REQUIRED' : 'POLICY_BLOCKED';
    // Expose only policy decision/reason, never args or generated raw payload.
    throw new PolicyError('Action not automatically permitted by active policy.', code, {
      reasonCode: result.reasonCode,
      policyVersion: result.policyVersion,
      tool: evaluated.manifest.tool,
      decision: result.decision
    });
  }
}
