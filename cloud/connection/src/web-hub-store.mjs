import {randomUUID} from 'node:crypto';

const fail = code => Object.assign(Error(code), {code});

// A branch preview can use the already-owned hub without receiving its database
// credentials. The owner key remains server-side; there is no client-chosen
// upstream URL, arbitrary proxy path, or automatic retry of an uncertain write.
export class WebHubStore {
  constructor({url, ownerToken, fetchImpl = fetch}) {
    const target = new URL(url);
    if (target.protocol !== 'https:' || target.username || target.password || target.search || target.hash || target.pathname !== '/') throw fail('WEB_HUB_ORIGIN_INVALID');
    this.origin = target.origin; this.ownerToken = ownerToken; this.fetch = fetchImpl;
  }
  async request(route, body) {
    let response, value;
    try {
      response = await this.fetch(this.origin + route, {method: body ? 'POST' : 'GET', headers: {authorization: 'Bearer ' + this.ownerToken, ...(body ? {'content-type': 'application/json', accept: 'application/json, text/event-stream'} : {})}, ...(body ? {body: JSON.stringify(body)} : {}), redirect: 'error', signal: AbortSignal.timeout(65000)});
      const raw = await response.text();
      value = JSON.parse(raw.startsWith('data:') || raw.includes('\ndata:') ? raw.split(/\r?\n/).findLast(line => line.startsWith('data:')).slice(5) : raw);
    } catch { throw fail('CONNECTION_DATABASE_UNAVAILABLE'); }
    if (!response.ok) throw fail(typeof value?.error?.code === 'string' && /^[A-Z_]+$/.test(value.error.code) ? value.error.code : 'CONNECTION_DATABASE_UNAVAILABLE');
    return value;
  }
  async list() { return (await this.request('/admin/devices')).devices; }
  async describe(deviceId) {
    const value = await this.request('/mcp/hub', {jsonrpc: '2.0', id: randomUUID(), method: 'tools/call', params: {name: 'devices.capabilities', arguments: {deviceId}}});
    if (value.error || value.result?.isError) throw fail('DEVICE_CATALOG_UNAVAILABLE');
    for (const block of value.result?.content ?? []) {
      if (block.type !== 'text') continue;
      try { const payload = JSON.parse(block.text); if (Array.isArray(payload.tools)) return payload.tools; } catch {}
    }
    throw fail('DEVICE_CATALOG_UNAVAILABLE');
  }
  async call(args) {
    try { return await this.request('/admin/call', args); }
    catch (error) { throw Object.assign(error, {deviceId: args.deviceId, requestId: args.requestId, effectOutcome: 'unknown'}); }
  }
  receipt(deviceId, requestId) { return this.request('/admin/receipt', {deviceId, requestId}); }
  invite(body) { return this.request('/admin/invite', body); }
}
