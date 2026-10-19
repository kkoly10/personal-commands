const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
// Keep transport diagnostics useful without forwarding exception messages,
// numeric platform codes, credentials or arbitrary backend response fields.
export function connectionFailure(error){
 const code=typeof error?.code==='string'&&/^[A-Z][A-Z0-9_]{1,79}$/.test(error.code)?error.code:'CONNECTION_REQUEST_FAILED';
 const result={error:{code,message:code}};
 if(uuid.test(error?.requestId??'')&&uuid.test(error?.deviceId??'')&&error?.effectOutcome==='unknown'){
  Object.assign(result,{requestId:error.requestId,deviceId:error.deviceId,effectOutcome:'unknown',reconciliation:{tool:'devices.receipt',arguments:{deviceId:error.deviceId,requestId:error.requestId}},instruction:'The action outcome is unknown. Check the existing receipt after the connection recovers. Do not submit a new action.'});
 }
 return result;
}
