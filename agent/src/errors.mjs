export class AgentError extends Error {
  constructor(message, code = 'AGENT_ERROR', details = undefined) {
    super(message);
    this.name = 'AgentError';
    this.code = code;
    this.details = details;
  }
}

export class PolicyError extends AgentError {
  constructor(message, code = 'POLICY_DENIED', details = undefined) {
    super(message, code, details);
    this.name = 'PolicyError';
  }
}
