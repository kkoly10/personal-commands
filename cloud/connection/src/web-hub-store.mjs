import {randomUUID} from 'node:crypto';
import {assertNoUnmanagedMeshInstall} from './windows-installer-guard.mjs';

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
    assertNoUnmanagedMeshInstall(args.tool,args.args);
    try { return await this.request('/admin/call', args); }
    catch (error) { throw Object.assign(error, {deviceId: args.deviceId, requestId: args.requestId, effectOutcome: 'unknown'}); }
  }
  browserService() {
    // The live hub already owns relay signing, executor selection and native
    // dispatch. A developer/branch web frontend must use that existing broker
    // rather than requiring another copy of its private signing credential.
    const invoke = async (name, args = {}) => {
      const value = await this.request('/mcp/browser', {jsonrpc: '2.0', id: randomUUID(), method: 'tools/call', params: {name, arguments: args}});
      if (value.error || !value.result || typeof value.result !== 'object') throw fail('BROWSER_BROKER_RESPONSE_INVALID');
      const result = value.result;
      if (result.isError) {
        for (const block of result.content ?? []) {
          if (block.type !== 'text') continue;
          let error; try { error = JSON.parse(block.text); } catch { continue; }
          if (/^[A-Z][A-Z0-9_]{1,79}$/.test(error?.error?.code ?? '')) throw Object.assign(fail(error.error.code), {requestId: error.requestId, deviceId: error.deviceId, effectOutcome: error.effectOutcome});
        }
        throw fail('BROWSER_BROKER_RESPONSE_INVALID');
      }
      if (name === 'browser.workspace.executors') {
        if (!Array.isArray(result.structuredContent?.executors)) throw fail('BROWSER_BROKER_RESPONSE_INVALID');
        return result.structuredContent;
      }
      const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
      if(name==='browser.workspace.profiles'){
        const v=result.structuredContent;
        if(!v||v.execution!==args.execution||!uuid.test(v.deviceId??'')||args.deviceId&&v.deviceId!==args.deviceId||!Array.isArray(v.profiles)||v.profiles.length>64||v.profiles.some(p=>!uuid.test(p.sessionId??'')||!/^[a-zA-Z0-9][\w-]{0,79}$/.test(p.profileId??'')||!['ready','disconnected','recovery_required','opening','recovering'].includes(p.state)))throw fail('BROWSER_BROKER_RESPONSE_INVALID');
        return v;
      }
      if(name==='browser.viewer.renew'&&['BROWSER_SESSION_CLOSED','BROWSER_SESSION_NOT_FOUND'].includes(result.structuredContent?.error?.code)){
        const v=result.structuredContent;
        if(v.execution!==args.execution||args.deviceId&&v.deviceId!==args.deviceId||v.sessionId!==args.sessionId||v.state!==(v.error.code==='BROWSER_SESSION_CLOSED'?'closed':'missing')||v.viewerAvailable!==false||result._meta?.['pc/browser'])throw fail('BROWSER_BROKER_RESPONSE_INVALID');
        return result;
      }
      const meta = result._meta?.['pc/browser'];
      if (!meta || !uuid.test(meta.sessionId ?? '') || !uuid.test(meta.deviceId ?? '') || meta.execution !== args.execution || args.deviceId && args.deviceId !== meta.deviceId || args.sessionId && args.sessionId !== meta.sessionId || result.structuredContent?.sessionId !== meta.sessionId || typeof meta.viewerToken !== 'string' || !meta.viewerToken || typeof meta.url !== 'string') throw fail('BROWSER_BROKER_RESPONSE_INVALID');
      return result;
    };
    return {executors: () => invoke('browser.workspace.executors'), profiles: args => invoke('browser.workspace.profiles',args), workspace: args => invoke('browser.workspace', args), viewer: args => invoke('browser.viewer.renew', args), recover: args => invoke('browser.workspace.recover', args)};
  }
  receipt(deviceId, requestId) { return this.request('/admin/receipt', {deviceId, requestId}); }
  invite(body) { return this.request('/admin/invite', body); }
}
