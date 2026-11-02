// Tool selection metadata and effective feature readiness share the registry.
// Readiness is not a replacement for argument/policy checks or an OS probe.
import {SUPPORTED_MAC_BROWSERS} from './tools/browser.mjs';
const flags={process:['enableProcessExecution'],shell:['enableHostShell'],terminal_app:['enableTerminalApp','enableHostShell'],screen:['enableScreenCapture'],ui:['enableUiAutomation'],clipboard:['enableClipboard'],browser:['enableBrowserControl'],facetime:['enableFaceTime'],download:['enableDownloads'],app_manage:['enableAppManagement'],credential:['enableCredentialBroker'],mail:['enableMailAutomation'],messages:['enableUiAutomation'],applescript:['enableAppleScript']};
export function policyReadiness(config,meta,availability={supported:true}){
 const base={argumentChecksRequired:true,backend:'NOT_PROBED',policyMode:config.mode};
 const denied=reasonCode=>({...base,state:'disabled',reasonCode});
 if(!availability.supported)return {...base,state:'unsupported',reasonCode:availability.reasonCode};
 if(config.mode==='observe'&&meta.sideEffect)return denied('MODE_READ_ONLY');
 if((flags[meta.capability]??[]).some(k=>!config[k]))return denied('CAPABILITY_DISABLED');
 if(meta.coordinate&&!config.allowCoordinateClicks)return denied('COORDINATE_CLICK_DISABLED');
 if((meta.risk==='full'||['shell','terminal_app','applescript','credential'].includes(meta.capability)||['messages','facetime'].includes(meta.capability)&&meta.sideEffect||meta.capability==='app_manage'&&['update','install'].includes(meta.appAction)||meta.capability==='mail'&&meta.mailAction==='send')&&config.mode!=='full')return denied('FULL_MODE_REQUIRED');
 if(meta.risk==='catastrophic'&&!(config.mode==='full'&&config.allowCatastrophic))return denied('CATASTROPHIC_DISABLED');
 if(meta.risk==='external'&&!config.allowGitPush)return denied('REMOTE_WRITE_DISABLED');
 if(meta.capability==='app_manage'&&meta.appAction==='update'&&!config.allowAppUpdates)return denied('APP_UPDATES_DISABLED');
 if(meta.capability==='app_manage'&&meta.appAction==='install'&&!config.allowAppInstalls)return denied('APP_INSTALLS_DISABLED');
 if(meta.capability==='mail'&&meta.mailAction==='send'&&!config.allowMailSend||meta.capability==='facetime'&&meta.sideEffect&&meta.facetimeAction!=='prepare'&&!config.allowFaceTimeCalls)return denied('EXTERNAL_COMMUNICATION_DISABLED');
 return {...base,state:'enabled',reasonCode:'ARGUMENT_AUTHORIZATION_STILL_REQUIRED'};
}

export function refineDescriptor(descriptor,config){
 const d=descriptor;
 if((config.platform??process.platform)==='darwin'&&['browser.open_url','browser.front_url','browser.front_title','browser.list_tabs','browser.navigate','browser.switch_tab','browser.verification_status','ui.focus_app'].includes(d.name)){
  d.inputSchema={...d.inputSchema,properties:{...d.inputSchema.properties,expectedPid:{type:'integer',minimum:2,description:'Exact processId returned by browser.list_tabs.'},expectedProcessStart:{type:'string',pattern:'^[0-9]{1,12}\\.[0-9]{6}$',description:'Exact processStart lifetime returned with that process. Required with an explicit PID for mutations.'}}};
  d.description+=' Multiple instances are discovered separately. Mutations with explicit expectedPid also require expectedProcessStart. No name-based fallback to another browser profile.';
  if(d.name==='browser.list_tabs')d.description+=' Missing processStart permits observation only. Safari has window/index/URL identity, without stable tab IDs. When snapshotContinuityVerified=false, expectedSnapshot pagination cannot verify continuity; offset-only listing remains observational. An unavailable instance is not signed out. For visible inspection, focus a known PID/lifetime with ui.focus_app, reconcile an uncertain focus using ui.frontmost, then use a frontmost ui.snapshot without an application-name selector and verify the same PID. This does not complete tab discovery.';
  if(d.name==='ui.focus_app'){d.inputSchema.properties.windowId={type:'string',description:'Optional native browser windowId from browser.list_tabs; verifies scripting window ordering, separately from actual process foreground.'};d.description+=' This targets the application process. Other Mac AX input tools retain their existing frontmost-window contract; do not infer PID enforcement for them.';}
  if(['browser.front_url','browser.front_title','browser.verification_status'].includes(d.name))d.inputSchema.properties={...d.inputSchema.properties,windowId:{type:'string'},tabId:{type:'string'},tabIndex:{type:'integer',minimum:1},expectedUrl:{type:'string',format:'uri'}};
  if(d.name==='browser.open_url')d.inputSchema.properties.windowId={type:'string'};
  if(d.name==='browser.list_tabs')d.description+=' Returns each matching process even when empty/unavailable. An incomplete or failed enumeration returns totalTabs:null, never verified zero. observedTabs counts returned observations only. On native failure an exact-process Accessibility fallback may return partial read-only labels and the active document; inactive URLs and native tab IDs remain unavailable. Accessibility windowNumber is never a native windowId and cannot authorize browser mutations. Pagination and snapshot include process lifetimes.';
 }
 if((config.platform??process.platform)==='darwin'&&d.name.startsWith('browser.')&&d.inputSchema.properties?.browser)d.inputSchema={...d.inputSchema,properties:{...d.inputSchema.properties,browser:{...d.inputSchema.properties.browser,enum:[...SUPPORTED_MAC_BROWSERS],description:'Exact native application name; for example Google Chrome, not chrome.'}}};
 if(d.name==='mail.compose_draft'){d.meta.idempotencyStoreResult=true;d.description+=' Returns nativeDraftId and exact payload readback when available. Use mail.draft_status to reconcile that handle; created alone is an application acknowledgment, not verified account persistence or delivery.';}
 if(['process.read','terminal.read'].includes(d.name)){d.inputSchema={...d.inputSchema,properties:{...d.inputSchema.properties,stream:{type:'string',enum:['stdout','stderr']},byteOffset:{type:'integer',minimum:0},byteLength:{type:'integer',minimum:1,maximum:262144},expectedSha256:{type:'string',pattern:'^[a-f0-9]{64}$'}}};d.description+=' activity includes partial unterminated output and conservative prompt candidates. waitingForInput=possible is an output heuristic, not OS wait proof; silence alone never qualifies. No automatic prompt answers. Use stream=stdout or stderr with nextByteOffset and expectedSha256 for the original bounded stream capture, including long lines dropped from the line buffer. Inspect captureTruncated; never rerun a mutating command just to recover its output. Captures expire after at most one hour of session retention and are not recovered after restart.';}
 if(d.name==='shell.exec')d.description=`Run a command in ${config.platform==='win32'?'Windows PowerShell':'zsh on macOS'} and return exit status plus bounded output. One-shot noninteractive execution; use terminal.start/input/read for prompting workflows. Requires Full mode and ENABLE_HOST_SHELL=true. Check timedOut, exitCode, outputComplete and continuation before claiming completion.`;
 if(['filesystem.write','filesystem.copy','archive.compress_zip','archive.extract_zip','process.exec','process.start'].includes(d.name))d.meta.annotations={...d.meta.annotations,destructiveHint:true};
 if(['process.exec','process.start'].includes(d.name))d.meta.annotations={...d.meta.annotations,openWorldHint:true};
 const props={
  'archive.compress_zip':{overwrite:{type:'boolean'}},
  'archive.extract_zip':{overwrite:{type:'boolean'}},
  'browser.list_tabs':{offset:{type:'integer',minimum:0},expectedSnapshot:{type:'string',pattern:'^[a-f0-9]{64}$'}},
  'browser.navigate':{windowId:{type:'string'},tabId:{type:'string'},tabIndex:{type:'integer',minimum:1},expectedUrl:{type:'string',format:'uri'}},
  'browser.switch_tab':{windowId:{type:'string'},tabId:{type:'string'},expectedUrl:{type:'string',format:'uri'}},
  'filesystem.list':{offset:{type:'integer',minimum:0,maximum:100000},expectedSnapshot:{type:'string',pattern:'^[a-f0-9]{64}$'}},
  'filesystem.read':{characterOffset:{type:'integer',minimum:0},expectedSha256:{type:'string',pattern:'^[a-f0-9]{64}$'},byteOffset:{type:'integer',minimum:0},byteLength:{type:'integer',minimum:1}},
  'filesystem.read_multiple':{startIndex:{type:'integer',minimum:0,maximum:50}}
 }[d.name];
 if(props)d.inputSchema={...d.inputSchema,properties:{...d.inputSchema.properties,...props}};
 if(d.name==='filesystem.read')d.description+=' For partial long lines resume with nextOffset and nextCharacterOffset plus sourceSha256 as expectedSha256. Base64 reads use nextByteOffset. A truncated result is not complete.';
 if(d.name==='filesystem.list')d.description+=' Pagination uses offset=nextOffset and expectedSnapshot=snapshotSha256; changed snapshots are rejected.';
 if(d.name==='filesystem.read_multiple')d.description+=' Aggregate output is bounded; use nextIndex as startIndex for remaining files and filesystem.read for individual partial-file cursors.';
 if(d.name==='browser.switch_tab')d.inputSchema={...d.inputSchema,required:[]};
 if(d.name==='browser.navigate'||d.name==='browser.switch_tab')d.description+=' Prefer windowId and tabId from browser.list_tabs. Safari uses windowId, tabIndex and expectedUrl; it has no stable native tab ID. Verify the observed URL and inspect page readiness separately.';
 return d;
}
