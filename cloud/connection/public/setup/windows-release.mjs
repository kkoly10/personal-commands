// Manifest validation chooses only an immutable first-party development artifact.
// Its digest is independently checked at publication; it is not a signing claim.
export function installerDownload(value){
 if(!value||value.schemaVersion!==1||value.channel!=='development'||value.architecture!=='x64'||value.publisherAuthenticated!==false||value.windows10Qualified!==false||typeof value.sourceCommit!=='string'||!/^[a-f0-9]{40}$/.test(value.sourceCommit)||typeof value.sha256!=='string'||!/^[a-f0-9]{64}$/.test(value.sha256)||!Number.isSafeInteger(value.bytes)||value.bytes<1||value.bytes>100*1024*1024||value.file!==`PersonalCommands-Setup-${value.sourceCommit.slice(0,12)}-x64.exe`)throw Error('The Windows development download information is unavailable. Refresh this page later.');
 return {file:value.file,url:'/setup/'+value.file,bytes:value.bytes,sha256:value.sha256};
}
