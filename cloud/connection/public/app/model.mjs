export const groups = [
  {id: 'files', title: 'Files & search', icon: 'folder', description: 'Find, read and organize the files on your computer.', pattern: /^(filesystem|finder|archive)\./},
  {id: 'code', title: 'Code & terminal', icon: 'square-terminal', description: 'Run commands, manage processes and work with Git.', pattern: /^(process|terminal|shell|git|dev)\./},
  {id: 'documents', title: 'Documents & OCR', icon: 'file-text', description: 'Read and work with Word, spreadsheets, PDFs and scanned text.', pattern: /^documents\./},
  {id: 'browser', title: 'Browser', icon: 'globe', description: 'Open websites and work in managed browser sessions.', pattern: /^browser\./},
  {id: 'desktop', title: 'Apps & desktop', icon: 'app-window', description: 'Open apps, inspect windows and use desktop controls.', pattern: /^(app|ui|screen|clipboard|automation|credential)\./},
  {id: 'automations', title: 'Tasks & routines', icon: 'workflow', description: 'Run saved routines and follow the progress of your tasks.', pattern: /^(task|workflow|routine)\./},
  {id: 'communication', title: 'Mail & communication', icon: 'bell', description: 'Work with supported mail, messaging and call apps on Mac.', pattern: /^(mail|messages|facetime)\./},
  {id: 'system', title: 'System & downloads', icon: 'hard-drive', description: 'Check your computer, download files and inspect its setup.', pattern: /^(system|download|audit|policy|settings|agent)\./}
];
export const groupFor = name => groups.find(g => g.pattern.test(name)) ?? groups.at(-1);
export function safeRemoteControlUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.hash ||
        [...url.searchParams.keys()].sort().join(',') !== 'gotonode,hide,viewmode' ||
        url.searchParams.getAll('gotonode').length !== 1 || url.searchParams.get('viewmode') !== '11' ||
        url.searchParams.get('hide') !== '31' || !(/^[A-Fa-f0-9]{96}$/.test(url.searchParams.get('gotonode') ?? '') ||
        /^[A-Za-z0-9@$]{64}$/.test(url.searchParams.get('gotonode') ?? ''))) return null;
    return url.href;
  } catch { return null; }
}
export function safeMeshPortalUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && url.pathname === '/' &&
      !url.search && !url.hash && url.href === url.origin + '/' ? url.href : null;
  } catch { return null; }
}
export function friendly(name) { return ({'filesystem.read':'Read a file','filesystem.list':'Browse files','filesystem.write':'Write a file','filesystem.mkdir':'Create a folder','shell.exec':'Run a command','process.exec':'Run a program','documents.read':'Read a document','browser.open_url':'Open a website','routine.list':'Saved routines','system.info':'Computer information'})[name]??name.split('.').at(-1).replace(/_/g, ' ').replace(/^./, s => s.toUpperCase()); }
export function escapeHtml(value = '') { return String(value).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])); }
export function pendingRecords(value, now = Date.now()) {
  if (!Array.isArray(value)) return [];
  const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
  return value.filter(v => v && uuid.test(v.deviceId) && uuid.test(v.requestId) && typeof v.tool === 'string' && v.tool.length < 101 && Number.isFinite(v.startedAt) && v.startedAt <= now + 60000 && now - v.startedAt < 86400000).slice(-25).map(({deviceId, requestId, tool, startedAt}) => ({deviceId, requestId, tool, startedAt}));
}
export function responseState(response) {
  const result = response.result ?? response.receipt?.result;
  const hasReceipt = Object.hasOwn(response, 'receipt');
  const terminal = ['completed', 'failed', 'expired', 'cancelled'];
  const pending = response.effectOutcome === 'unknown' || result?.effectOutcome === 'unknown' || !!result?.pending ||
    ['queued', 'dispatched', 'unknown'].includes(result?.requestState) ||
    hasReceipt && !terminal.includes(response.receipt?.state);
  const failed = !pending && !!(response.error || result?.error ||
    result?.requestState && result.requestState !== 'completed' ||
    hasReceipt && response.receipt?.state !== 'completed');
  return {pending, failed};
}
export class WorkspaceModel {
  constructor() { this.devices = []; this.selectedId = ''; this.tools = []; this.generation = 0; this.sessionGeneration = 0; this.catalogState = 'idle'; }
  resetSession() { this.sessionGeneration++; this.generation++; this.devices = []; this.selectedId = ''; this.tools = []; this.catalogState = 'idle'; }
  acceptsSession(generation) { return generation === this.sessionGeneration; }
  select(id) { this.selectedId = id; this.tools = []; this.catalogState = 'loading'; return ++this.generation; }
  acceptCatalog(payload, generation) {
    if (generation !== this.generation || payload.device?.id !== this.selectedId) return false;
    if (!Array.isArray(payload.tools)) throw Error('The capability response was incomplete.');
    this.tools = payload.tools; this.catalogState = 'ready'; return true;
  }
  get device() { return this.devices.find(d => d.id === this.selectedId); }
  canSend(deviceId, online) { return online && this.catalogState === 'ready' && deviceId === this.selectedId && this.device?.status === 'online'; }
}
export function readArguments(entries, schema, operationId) {
  const args = {};
  for (const [key, spec] of Object.entries(schema.properties ?? {})) {
    if (key === 'operationId') { args[key] = operationId; continue; }
    const raw = entries.get(key);
    if (spec.const !== undefined) { args[key] = spec.const; continue; }
    if (raw == null || raw === '') continue;
    if (spec.type === 'boolean') args[key] = raw === 'true';
    else if (['number', 'integer'].includes(spec.type)) { const n = Number(raw); if (!Number.isFinite(n)) throw Error('Enter a valid number for ' + key + '.'); args[key] = n; }
    else if (['array', 'object'].includes(spec.type) || spec.oneOf || spec.anyOf || Array.isArray(spec.type)) { try { args[key] = JSON.parse(raw); } catch { throw Error('Enter valid JSON for ' + key + '.'); } }
    else args[key] = spec.enum ? spec.enum.find(v => String(v) === raw) ?? raw : raw;
  }
  return args;
}
