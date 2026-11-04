import {MAC_BROWSER_NAMES} from './mac-browser-selection.mjs';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
// Keep transport diagnostics useful without forwarding exception messages,
// numeric platform codes, credentials or arbitrary backend response fields.
export function connectionFailure(error){
 const code=typeof error?.code==='string'&&/^[A-Z][A-Z0-9_]{1,79}$/.test(error.code)?error.code:'CONNECTION_REQUEST_FAILED';
 const result={error:{code,message:code}};
 if(code==='BROWSER_SELECTION_REQUIRED')Object.assign(result,{effectOutcome:'not_started',retrySafe:true,availableBrowsers:[...MAC_BROWSER_NAMES],instruction:'Select the exact Mac browser and retry on the same deviceId: for existing Chrome tabs use tool:"browser.list_tabs", args:{browser:"Google Chrome"}; for Safari use args:{browser:"Safari"}. No command was dispatched.'});
 if(code==='UNMANAGED_MESH_INSTALL_BLOCKED')Object.assign(result,{effectOutcome:'not_started',instruction:'No Mesh installation was dispatched. A dedicated installer transaction is required.'});
 if(code==='DEVICE_INPUT_TOO_LARGE'&&error.maximumArgumentsBytes===65536&&Number.isSafeInteger(error.actualArgumentsBytes))Object.assign(result,{maximumArgumentsBytes:65536,actualArgumentsBytes:error.actualArgumentsBytes,effectOutcome:'not_started',retrySafe:true,instruction:'Use bounded text chunks with stable operation IDs in a new owned staging file, verify it, then publish. The cloud byte budget counts the entire UTF-8 JSON arguments object.'});
 if(uuid.test(error?.requestId??'')&&uuid.test(error?.deviceId??'')&&error?.effectOutcome==='unknown'){
  if(code.startsWith('MESH_'))Object.assign(result,{requestId:error.requestId,deviceId:error.deviceId,effectOutcome:'unknown',instruction:'The Mesh target outcome is unknown. Inspect the exact target and its existing operation receipt before any new effect. Do not blindly retry this request.'});
  else Object.assign(result,{requestId:error.requestId,deviceId:error.deviceId,effectOutcome:'unknown',reconciliation:{tool:'devices.receipt',arguments:{deviceId:error.deviceId,requestId:error.requestId}},instruction:'The action outcome is unknown. Check the existing receipt after the connection recovers. Do not submit a new action.'});
 }
 return result;
}
