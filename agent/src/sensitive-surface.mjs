import { AgentError } from './errors.mjs';

// Fail closed on entire secret-bearing surfaces, not merely AXSecureTextField.
// Browser URLs, app identity, window titles, and semantic controls are considered.
// Never put detected secrets or raw accessibility values in errors or audit records.
const SECRET_APPLICATION = /(?:^|[\s._-])(passwords|1password|bitwarden|lastpass|dashlane|proton[ _-]?pass|keeper[ _-]?security|keychain[ _-]?access|apple[ _-]?passwords|google[ _-]?authenticator|microsoft[ _-]?authenticator|authy)(?:$|[\s._-])/i;
const SECRET_WINDOW = /(?:saved passwords for this site|^passwords(?:\s*[-—|].*)?$|password manager|passkeys|recovery (?:codes?|keys?)|backup codes|secret key|private key|security tokens|access tokens|api keys|vault entries|keychain access)/i;
const SECRET_CONTROL = /(?:show|reveal|copy|export|download|view)\s+(?:saved\s+)?(?:password|passkey|secret|private key|recovery code|backup code|api key|access token|security token)/i;
const SECRET_SITE = /(?:^|\.)(1password\.com|bitwarden\.com|lastpass\.com|dashlane\.com|pass\.proton\.me|keepersecurity\.com|my\.1password\.com)$/i;
const SECRET_WEB_PATH = /(?:\/settings\/tokens(?:\/|$)|\/account\/api[-_]?keys(?:\/|$)|\/settings\/api[-_]?keys(?:\/|$)|\/(?:api[-_]?keys|access[-_]?tokens|personal[-_]?access[-_]?tokens|recovery[-_]?codes)(?:\/|$))/i;
const SECRET_LIKE_TEXT = /(?:\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_[a-zA-Z0-9]{20,}\b|\bsk_(?:live|test)_[a-zA-Z0-9_-]{12,}\b|\bsb_secret_[a-zA-Z0-9]{12,}\b|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\bxox[baprs]-[a-zA-Z0-9-]{18,}\b)/;
const BROWSER_APPLICATIONS = new Set(['safari','google chrome','chromium','brave browser','microsoft edge','firefox']);
const VISIBILITY_ROLES = new Set(['button','checkbox','switch']);
const VISIBILITY_CHILD_ROLES = new Set(['image','statictext','text']);
const VISIBILITY_LABEL = /^\s*(?:show|hide)\s+password\s*$/i;
const DOCUMENTATION_LABEL = /^\s*view\s+(?:api keys?|access tokens?)\s+documentation\s*$/i;
const semanticRole = el => String(el?.role ?? '').toLowerCase().replace(/^ax/, '');
const normalizedLabel = value => value.trim().toLowerCase().replace(/\s+/g, ' ');

function urlSensitive(value) {
  if (typeof value !== 'string' || !value) return false;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return SECRET_SITE.test(host) || SECRET_WEB_PATH.test(url.pathname) ||
      ['chrome:', 'edge:'].includes(url.protocol) &&
      /password|passkey|credential/i.test(url.hostname + url.pathname);
  } catch {
    return /(?:chrome:\/\/password-manager|edge:\/\/wallet\/passwords)/i.test(value);
  }
}

// This is the native helper's established default, not a default for managed
// browser snapshots, which have a separate value-collection contract.
export function normalizeNativeSnapshotRequest(request) {
  return request?.action === 'snapshot' && request.includeValues === undefined
    ? {...request, includeValues:false} : request;
}

export function classifySensitiveSurface(request = {}, result = {}) {
  const elements = Array.isArray(result.elements) ? result.elements : [];
  const metadataOnly = request.includeValues === false && elements.every(el =>
    el?.value === undefined || el.value === '' || el.value === '[REDACTED]');
  const appNames = [result.app, request.app, request.expectedApp].map(v => String(v ?? ''));
  if (appNames.some(v => SECRET_APPLICATION.test(v))) return { blocked: true, reasonCode: 'SECRET_APPLICATION' };
  const browserSurface = BROWSER_APPLICATIONS.has(String(result.app || request.app || request.expectedApp || '').toLowerCase());
  const titles = [result.window, request.expectedWindow].map(v => String(v ?? ''));
  // A browser's ordinary sign-in heading is not its passkey chooser or vault.
  // This only permits value-free inspection; authentication actions keep their
  // existing checks, and protected URLs and actual secret content still block.
  if (titles.some(v => SECRET_WINDOW.test(v) && !(metadataOnly && browserSurface &&
      /^\s*sign\s+in\s+with\s+passkeys\s*$/i.test(v)))) {
    return { blocked: true, reasonCode: 'SECRET_WINDOW' };
  }
  const urls = [result.document, ...(Array.isArray(result.webURLs) ? result.webURLs : [])];
  if (urls.some(urlSensitive)) return { blocked: true, reasonCode: 'SECRET_BROWSER_DESTINATION' };
  // Native adapters already omit or redact secure input values. A login's
  // visibility-button label is ordinary metadata only while that independent
  // secure-field evidence is present. Do not infer masking from a field name.
  const maskedPasswordField = elements.some(el =>
    (el?.subrole === 'AXSecureTextField' || el?.password === true) &&
    (el.value === undefined || el.value === '' || el.value === '[REDACTED]'));
  const visibilityLabels = new Set(elements
    .filter(el => VISIBILITY_ROLES.has(semanticRole(el)))
    .flatMap(el => [el?.name, el?.description])
    .filter(value => typeof value === 'string' && VISIBILITY_LABEL.test(value))
    .map(normalizedLabel));
  for (const el of elements) {
    // AX element names/descriptions can contain real credentials in password managers.
    // Do not include even a prefix of the match in the returned reason.
    for (const key of ['name', 'description', 'value']) {
      const value = el?.[key];
      if (typeof value !== 'string') continue;
      const role = semanticRole(el);
      const visibilityMetadata = metadataOnly && key !== 'value' && maskedPasswordField &&
        VISIBILITY_LABEL.test(value) && (VISIBILITY_ROLES.has(role) ||
          VISIBILITY_CHILD_ROLES.has(role) && visibilityLabels.has(normalizedLabel(value)));
      // Recognize only an explicit documentation-link label, not a credential
      // button or the broader "View API key" action. No link is followed here.
      const documentationMetadata = metadataOnly && browserSurface && key !== 'value' &&
        ['link','hyperlink'].includes(role) && DOCUMENTATION_LABEL.test(value);
      if ((SECRET_CONTROL.test(value) && !visibilityMetadata && !documentationMetadata) || SECRET_LIKE_TEXT.test(value)) {
        return { blocked: true, reasonCode: 'SECRET_ACCESSIBILITY_CONTENT' };
      }
    }
  }
  return { blocked: false, reasonCode: 'NOT_CLASSIFIED_SENSITIVE' };
}

export function assertNativeSnapshotSafe(request, result) {
  const action = String(request?.action ?? '');
  if (!['snapshot', 'inspect'].includes(action)) return result;
  const verdict = classifySensitiveSurface(request, result);
  if (verdict.blocked) {
    throw new AgentError(
      'Sensitive authentication or credential interface is not available to AI inspection. Use a human handoff or verified local credential broker.',
      'SENSITIVE_UI_BLOCKED',
      {reasonCode:verdict.reasonCode}
    );
  }
  return result;
}
