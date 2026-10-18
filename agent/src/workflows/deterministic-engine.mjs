import path from 'node:path';
import { AgentError } from '../errors.mjs';

// An AI-independent dispatch layer. Workflow templates are defined in
// trusted local code, never received as executable steps from a PWA, email,
// chatbot response, or arbitrary web page.
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const OPERATION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;
function deny(message, code = 'WORKFLOW_INPUT_INVALID') { throw new AgentError(message,code); }
function objectInput(input, allowed) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) deny('Workflow fields are required.');
  for (const name of Object.keys(input)) {
    if (!allowed.includes(name)) deny('Workflow contains unsupported fields.');
  }
  return input;
}
function checkedText(value, limit, required = false) {
  if (typeof value !== 'string' || value.length > limit || required && !value.trim()) {
    deny('A required workflow text field is invalid.');
  }
  return value;
}
function downloadArgs(input, operationId) {
  objectInput(input, ['url','destination','expectedSha256','maxBytes']);
  let parsed;
  try { parsed = new URL(input.url); } catch { deny('Download URL is invalid.'); }
  if (parsed.protocol !== 'https:') deny('Only HTTPS download destinations are supported.');
  const destination = checkedText(input.destination, 2048, true);
  if (!path.isAbsolute(destination)) deny('Download destination must be an absolute path.');
  const args = { url: parsed.toString(), destination, overwrite: false, operationId };
  if (input.expectedSha256 !== undefined) {
    if (typeof input.expectedSha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(input.expectedSha256)) {
      deny('Expected download digest must be a SHA-256 hex string.');
    }
    args.expectedSha256 = input.expectedSha256;
  }
  if (input.maxBytes !== undefined) {
    if (!Number.isSafeInteger(input.maxBytes) || input.maxBytes < 1024 || input.maxBytes > 2 * 1024**3) {
      deny('Download size bound is invalid.');
    }
    args.maxBytes = input.maxBytes;
  }
  return args;
}
function mailArgs(input, operationId) {
  objectInput(input, ['to','subject','body','attachments','from']);
  const recipients = typeof input.to === 'string' ? [input.to] : input.to;
  if (!Array.isArray(recipients) || recipients.length < 1 || recipients.length > 10 ||
      recipients.some(x => typeof x !== 'string' || !EMAIL.test(x) || x.length > 255)) {
    deny('Email recipients must be one to ten valid addresses.');
  }
  const subject=checkedText(input.subject,1000);
  const body=checkedText(input.body,1000000);
  const attachments=input.attachments??[];
  if (!Array.isArray(attachments) || attachments.length > 10 ||
      attachments.some(x=>typeof x!=='string'||x.length>2048||!path.isAbsolute(x))) {
    deny('Email attachments must be absolute permitted paths.');
  }
  if(input.from!==undefined&&(typeof input.from!=='string'||!EMAIL.test(input.from)||input.from.length>255))deny('Sender address is invalid.');
  return { to: recipients, subject, body, attachments, operationId,...(input.from?{from:input.from}:{}) };
}
const ROUTINES = Object.freeze({
  'email.send': Object.freeze({ tool:'mail.send', prepare:mailArgs }),
  'download.https': Object.freeze({ tool:'download.start', prepare:downloadArgs })
});

export class DeterministicWorkflowEngine {
  constructor({ invokeTool, authenticateClient } = {}) {
    if (typeof invokeTool !== 'function' || typeof authenticateClient !== 'function') {
      throw new TypeError('Workflow engine requires its privileged tool adapter and authentication verifier.');
    }
    this.invokeTool=invokeTool;
    this.authenticateClient=authenticateClient;
  }

  listWorkflows() { return Object.keys(ROUTINES); }

  async execute(request, transportContext) {
    // No form input is permitted to assert that the caller is the owner.
    // authenticateClient must independently verify authenticated transport
    // identity, or a registered local automation service identity.
    const principal=await this.authenticateClient(transportContext);
    if (!principal || principal.verified!==true || typeof principal.clientId!=='string' ||
        principal.clientId.length<1 || principal.clientId.length>128) {
      deny('A verified local or remote Personal Commands client is required.', 'CLIENT_AUTHENTICATION_REQUIRED');
    }
    const {tool,args}=prepareWorkflow(request);
    // Intentionally no AI dependency or independent bypass around policy,
    // session privacy, idempotency, and resource coordinator.
    return await this.invokeTool(tool,args,principal);
  }
}

export function prepareWorkflow(request) {
 if (!request || typeof request !== 'object' || Array.isArray(request)) deny('Workflow request is invalid.');
    const allowed = ['workflow','input','operationId'];
    if (Object.keys(request).some(key=>!allowed.includes(key))) deny('Workflow request contains unsupported fields.');
    if (typeof request.workflow !== 'string' || !Object.hasOwn(ROUTINES, request.workflow)) {
      deny('Requested deterministic workflow is not registered.', 'WORKFLOW_NOT_REGISTERED');
    }
    const routine = ROUTINES[request.workflow];
    if (typeof request.operationId!=='string' || !OPERATION_ID.test(request.operationId)) {
      deny('A stable operation ID is required to prevent duplicate external effects.');
    }
    const args = routine.prepare(request.input, request.operationId);
 return {tool:routine.tool,args};
}
