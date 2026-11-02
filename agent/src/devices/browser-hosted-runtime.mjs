import {registerBrowserTools} from '../browser/tools.mjs';
import {browserError} from '../browser/chromium.mjs';

export const browserHostedToolNames=Object.freeze(['browser.executors','browser.profiles','browser.session.open','browser.session.status','browser.session.diagnostics','browser.session.select_page','browser.viewer.connect','browser.session.recover','browser.session.observe','browser.session.act','browser.session.close','browser.artifact.read','system.health']);
const allowed=new Set(browserHostedToolNames);
export function assertBrowserHostedTool(name){if(!allowed.has(name))throw browserError('BROWSER_WORKER_TOOL_UNAVAILABLE');return name;}

// A trusted local bootstrap selects this role; a remote offer never expands it.
// The same managed-browser managers keep their native transaction, ownership,
// privacy, operation-receipt and update-readiness gates. No desktop providers,
// raw host tools, administrator tools or extra task/routine catalog is added.
export function createBrowserHostedRegistry(config,{readiness=()=>null}={}){
 if(config?.platform!=='linux'||config.runtimeRole!=='browser-only-worker'||config.mode!=='full'||config.enableBrowserControl!==true||config.managedBrowserHeadless!==true)throw browserError('BROWSER_WORKER_CONFIGURATION_INVALID');
 const registry=new Map();
 registry.browserSessions=registerBrowserTools(registry,{...config,managedBrowserMaxSessions:1});
 registry.set('system.health',{name:'system.health',description:'Browser-only worker liveness and actual startup browser canary. Supervisor and executable source provenance are reported separately by the installed host.',meta:{sideEffect:false,capability:'system',annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}},inputSchema:{type:'object',properties:{},additionalProperties:false},handler:async()=>({ok:true,role:'browser-only-worker',readiness:structuredClone(typeof readiness==='function'?await readiness():readiness),cloudMediaQualified:false,cloudRecoveryQualified:false})});
 if(registry.size!==allowed.size||[...registry.keys()].some(name=>!allowed.has(name)))throw browserError('BROWSER_WORKER_CATALOG_INVALID');
 return registry;
}
