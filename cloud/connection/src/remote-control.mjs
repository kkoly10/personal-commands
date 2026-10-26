// A MeshCentral operator session is a separate authenticated service. This
// adapter only binds a Personal Commands device to an explicitly configured
// MeshCentral node; it never fabricates a session or a login token.
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const node = /^node\/\/[A-Za-z0-9@_$-]{8,256}$/;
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
      origin.origin !== config.origin || Object.entries(config.devices).some(([deviceId, nodeId]) => !uuid.test(deviceId) || typeof nodeId !== 'string' || !node.test(nodeId))) throw Error('REMOTE_CONTROL_CONFIG_INVALID');
  return {origin: origin.origin, devices: Object.freeze({...config.devices}), embed: config.embed === true};
}

export function remoteControlStatus(device, config, frameProviderConfigured = false) {
  if (!config) return {deviceId: device.id, pcDeviceStatus: device.status, state: 'not_configured', launchable: false, provider: 'meshcentral'};
  const nodeId = config.devices[device.id];
  if (!nodeId) return {deviceId: device.id, pcDeviceStatus: device.status, state: 'not_enrolled', launchable: false, provider: 'meshcentral'};
  const url = new URL(config.origin);
  url.searchParams.set('node', nodeId);
  url.searchParams.set('viewmode', '11');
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
      keys.some(key => !['node', 'viewmode', 'hide', 'login'].includes(key) || url.searchParams.getAll(key).length !== 1) ||
      url.searchParams.get('node') !== config.devices[device.id] || url.searchParams.get('viewmode') !== '11' ||
      (url.searchParams.has('hide') && url.searchParams.get('hide') !== '15') ||
      !/^[A-Za-z0-9_@+\/=-]{16,2048}$/.test(url.searchParams.get('login') ?? '')) throw frameFailure();
  return url.href;
}
