import {PolicyError} from '../errors.mjs';

// Export bounded policy metadata, never arbitrary details or tool arguments.
export function publicPolicyErrorDetails(error) {
  if(!(error instanceof PolicyError)||!['AUTHORIZATION_REQUIRED','POLICY_BLOCKED','HUMAN_HANDOFF_REQUIRED'].includes(error.code))return {};
  const value=error.details;
  if(!value||!['ASK','BLOCK','HUMAN_HANDOFF'].includes(value.decision)||
      typeof value.reasonCode!=='string'||!/^[A-Z][A-Z0-9_]{0,79}$/.test(value.reasonCode)||
      !Number.isSafeInteger(value.policyVersion)||value.policyVersion<1||value.policyVersion>100)return {};
  return {reasonCode:value.reasonCode,decision:value.decision,policyVersion:value.policyVersion};
}
