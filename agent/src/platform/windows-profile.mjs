// The owner explicitly selected unattended full control of this Windows PC.
// This is installation configuration, never a request argument or a fabricated
// Mac consent record. Existing stop/privacy controls remain active.
export function windowsOwnerEnvironment(stateDir){
 return {AGENT_STATE_DIR:stateDir,ACCESS_SCOPE:'full_disk',AGENT_MODE:'full',ENABLE_HOST_SHELL:'true',ENABLE_UI_AUTOMATION:'true',ENABLE_CLIPBOARD:'true',ENABLE_SCREEN_CAPTURE:'true',ENABLE_BROWSER_CONTROL:'true',ENABLE_CREDENTIAL_BROKER:'true',ALLOW_COORDINATE_CLICKS:'true',ALLOW_GIT_PUSH:'true',ALLOW_NETWORK_COMMANDS:'true',ALLOW_APP_UPDATES:'true',ALLOW_APP_INSTALLS:'true',MAX_READ_BYTES:'2097152'};
}
