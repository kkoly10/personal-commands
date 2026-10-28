// A MeshCentral operator session is a separate authenticated service. This
// adapter binds a Personal Commands device to an explicitly configured
// Tactical raw node ID or standalone default-domain MeshCentral node ID.
// It never fabricates a provider session or token.
import {parseMeshRecoveryConfig, overrideMeshRecoveryNode} from './mesh-recovery.mjs';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const tacticalNode = /^[A-Fa-f0-9]{96}$/;
const standaloneNode = /^node\/\/[A-Za-z0-9@$]{64}$/;
// MeshCentral's portal looks up a node by its 64-character encoded suffix.
// Tactical supplies the 96-character SHA384 hex value and MeshCentral's
// portal converts it internally. The full node// ID belongs in the mapping,
// never in gotonode.
const handoffNodeId = value => tacticalNode.test(value) ? value : standaloneNode.test(value) ? value.slice(6) : null;
const canonicalNodeHex = value => {
  if (tacticalNode.test(value)) return value.toLowerCase();
  if (!standaloneNode.test(value)) return null;
  const suffix = value.slice(6);
  const bytes = Buffer.from(suffix.replaceAll('@', '+').replaceAll('$', '/'), 'base64');
  const canonical = bytes.toString('base64').replaceAll('+', '@').replaceAll('/', '$');
  return bytes.length === 48 && canonical === suffix ? bytes.toString('hex') : null;
};
const frameFailure = () => Object.assign(Error('REMOTE_FRAME_UNAVAILABLE'), {code: 'REMOTE_FRAME_UNAVAILABLE'});

export function parseRemoteControlConfig(value) {
  if (!value) return null;
  let config;
  try { config = JSON.parse(value); } catch { throw Error('REMOTE_CONTROL_CONFIG_INVALID'); }
  if (!config || typeof config !== 'object' || Array.isArray(config) ||
      config.provider !== 'meshcentral' || typeof config.origin !== 'string' ||
      !config.devices || typeof config.devices !== 'object' || Array.isArray(config.devices) ||
      (config.embed !== undefined && typeof config.embed !== 'boolean') ||
      Object.keys(config).some(key => !['provider', 'origin', 'devices', 'embed'].includes(key))) throw Error('REMOTE_CONTROL_CONFIG_INVALID');
  let origin;
  try { origin = new URL(config.origin); } catch { throw Error('REMOTE_CONTROL_CONFIG_INVALID'); }
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash ||
      origin.origin !== config.origin) throw Error('REMOTE_CONTROL_CONFIG_INVALID');
  // Two workspace computers must not silently open the same provider node.
  const devices = {}, nodeIds = new Set();
  for (const [deviceId, nodeId] of Object.entries(config.devices)) {
    const canonicalDeviceId = deviceId.toLowerCase();
    const canonicalNodeId = typeof nodeId === 'string' ? canonicalNodeHex(nodeId) : null;
    if (!uuid.test(deviceId) || !canonicalNodeId || Object.hasOwn(devices, canonicalDeviceId) || nodeIds.has(canonicalNodeId)) throw Error('REMOTE_CONTROL_CONFIG_INVALID');
    devices[canonicalDeviceId] = nodeId;
    nodeIds.add(canonicalNodeId);
  }
  return {origin: origin.origin, devices: Object.freeze(devices), embed: config.embed === true};
}

// A Mesh agent re-enrollment can move one previously pinned computer to a new
// node. The AI relay has its own validated one-device override; apply that
// same move to the human portal link only when the two independent mappings
// already agree on the exact old node and origin. A different portal, a
// missing pin, or conflicting ownership keeps its existing behavior.
export function alignRemoteControlNode(remote, originalMesh, updatedMesh) {
  if (!remote || !originalMesh || !updatedMesh || remote.origin !== originalMesh.origin ||
      updatedMesh.origin !== originalMesh.origin || updatedMesh.groupId !== originalMesh.groupId) return remote;
  const before = originalMesh.devices ?? {}, after = updatedMesh.devices ?? {};
  if (Object.keys(before).length !== Object.keys(after).length ||
      Object.keys(after).some(id => !Object.hasOwn(before, id))) return remote;
  const changed = Object.keys(before).filter(id => before[id]?.nodeId !== after[id]?.nodeId);
  if (changed.length !== 1) return remote;
  const id = changed[0], oldNode = before[id]?.nodeId, newNode = after[id]?.nodeId;
  if (!Object.hasOwn(remote.devices, id) || canonicalNodeHex(remote.devices[id]) !== canonicalNodeHex(oldNode) ||
      !canonicalNodeHex(newNode)) return remote;
  const devices = {...remote.devices, [id]: newNode};
  try {
    return parseRemoteControlConfig(JSON.stringify({provider: 'meshcentral', origin: remote.origin, devices, embed: remote.embed}));
  } catch {
    // Another human handoff may already own the new node. Never alias two
    // Personal Commands computers to one remote desktop.
    return remote;
  }
}

export function reconciledRemoteControlConfig(remote, mesh, override) {
  if (!remote || !mesh || !override) return remote;
  try {
    const original = parseMeshRecoveryConfig(mesh), updated = overrideMeshRecoveryNode(original, override);
    const parsed = parseRemoteControlConfig(remote), aligned = alignRemoteControlNode(parsed, original, updated);
    if (aligned === parsed) return remote;
    return JSON.stringify({provider: 'meshcentral', origin: aligned.origin, devices: aligned.devices, embed: aligned.embed});
  } catch {
    // This optional cross-service alignment must not break unrelated PWA
    // account, device or command routes. The AI Mesh route validates its own
    // config separately and still fails closed on an invalid override.
    return remote;
  }
}

export function remoteControlStatus(device, config, frameProviderConfigured = false) {
  if (!config) return {deviceId: device.id, pcDeviceStatus: device.status, state: 'not_configured', launchable: false, provider: 'meshcentral'};
  const nodeId = config.devices[device.id];
  // An owner may still use MeshCentral's own signed-in device list when this
  // Personal Commands UUID has no verified one-to-one node mapping. This is a
  // manual provider handoff, never an assertion that the selected PC is there.
  const providerPortalUrl = config.origin + '/';
  if (!nodeId) return {deviceId: device.id, pcDeviceStatus: device.status, state: 'not_enrolled', launchable: false,
    provider: 'meshcentral', providerPortalUrl, note: 'Sign in to MeshCentral and select the computer there. Personal Commands has not verified a node mapping for this computer.'};
  const url = new URL(config.origin);
  url.searchParams.set('gotonode', handoffNodeId(nodeId));
  url.searchParams.set('viewmode', '11');
  url.searchParams.set('hide', '31');
  return {
    deviceId: device.id,
    pcDeviceStatus: device.status,
    state: 'provider_signin_required',
    launchable: true,
    // Callback presence does not prove a provider login or frame will work.
    // Until a real provider preflight and exact-origin CSP are qualified, the
    // generic status endpoint must not advertise an embedded viewer.
    embeddable: false,
    frameStatus: !config.embed ? 'disabled' : frameProviderConfigured ? 'provider_session_unverified' : 'provider_session_unavailable',
    provider: 'meshcentral',
    providerPortalUrl,
    url: url.href,
    sessionVerified: false,
    meshStatus: 'unverified',
    note: 'Sign in to the separate MeshCentral service. Personal Commands may be offline while MeshCentral is reachable. This mapping does not verify its agent is online or grant Windows administrator rights.'
  };
}

// The status endpoint never contains a MeshCentral login token. A separate,
// explicit iframe navigation may receive one from a provider integration.
// Validate its exact node/origin before placing it in a no-store redirect.
export function verifiedRemoteFrameUrl(device, config, candidate, now = Date.now()) {
  if (!config?.embed || !config.devices[device.id] || !candidate || typeof candidate.url !== 'string' ||
      !Number.isSafeInteger(candidate.expiresAt) || candidate.expiresAt <= now || candidate.expiresAt > now + 60 * 60 * 1000) throw frameFailure();
  let url;
  try { url = new URL(candidate.url); } catch { throw frameFailure(); }
  const keys = [...url.searchParams.keys()];
  if (url.origin !== config.origin || url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.hash ||
      keys.length !== 4 || keys.some(key => !['gotonode', 'viewmode', 'hide', 'login'].includes(key) || url.searchParams.getAll(key).length !== 1) ||
      url.searchParams.get('gotonode') !== handoffNodeId(config.devices[device.id]) || url.searchParams.get('viewmode') !== '11' ||
      url.searchParams.get('hide') !== '31' ||
      !/^[A-Za-z0-9_@+\/=-]{16,2048}$/.test(url.searchParams.get('login') ?? '')) throw frameFailure();
  return url.href;
}
