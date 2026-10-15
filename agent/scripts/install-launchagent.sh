#!/bin/zsh
set -euo pipefail
ROOT="${0:A:h:h}"
cd "$ROOT"
[[ -f .env ]] || { echo "Missing .env. Run bootstrap-macos.sh first." >&2; exit 1; }
NODE=$(command -v node)
"$NODE" scripts/check-native-build.mjs
INSTALL_ROOT="${KOMLAN_AGENT_INSTALL_DIR:-$HOME/Library/Application Support/KomlanComputerAgent}"
LABEL="com.komlan.computer-agent"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
mkdir -p "$INSTALL_ROOT" "$HOME/Library/LaunchAgents" "$HOME/.komlan-agent"
chmod 700 "$INSTALL_ROOT" "$HOME/.komlan-agent"
/usr/bin/rsync -a --delete --exclude=.git --exclude=.env --exclude=validation-artifacts "$ROOT/" "$INSTALL_ROOT/"
chmod 700 "$INSTALL_ROOT"
if [[ ! -f "$INSTALL_ROOT/.env" ]]; then cp "$ROOT/.env" "$INSTALL_ROOT/.env"; fi
chmod 600 "$INSTALL_ROOT/.env"
/usr/bin/python3 - "$PLIST" "$NODE" "$INSTALL_ROOT" "$HOME/.komlan-agent" <<'PY'
import plistlib,sys,os
p,node,root,state=sys.argv[1:]
config={'Label':'com.komlan.computer-agent','ProgramArguments':[node,root+'/apps/mcp-http/src/index.mjs'],'WorkingDirectory':root,'RunAtLoad':True,'KeepAlive':True,'ThrottleInterval':10,'StandardOutPath':state+'/mcp.stdout.log','StandardErrorPath':state+'/mcp.stderr.log','ProcessType':'Interactive','EnvironmentVariables':{'PATH':'/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin'}}
with open(p,'wb') as f:plistlib.dump(config,f)
os.chmod(p,0o600)
PY
launchctl bootout "gui/$UID/$LABEL" >/dev/null 2>&1 || true
sleep 0.5
for attempt in 1 2 3; do
  if launchctl bootstrap "gui/$UID" "$PLIST"; then break; fi
  if (( attempt == 3 )); then exit 1; fi
  sleep 0.5
done
launchctl kickstart -k "gui/$UID/$LABEL"
"$NODE" --input-type=module - "$INSTALL_ROOT" <<'JS'
import {pathToFileURL} from 'node:url';
const root=process.argv[2];process.chdir(root);
const {loadDotEnv}=await import(pathToFileURL(root+'/src/env.mjs'));loadDotEnv();
const {loadConfig}=await import(pathToFileURL(root+'/src/config.mjs'));const config=await loadConfig();
let ready=false;
for(let i=0;i<60;i++){
 try{const r=await fetch(`http://${config.mcpHost==='::1'?'[::1]':config.mcpHost}:${config.mcpPort}/health`,{headers:{Authorization:`Bearer ${config.localMcpToken}`},signal:AbortSignal.timeout(1000)});if(r.ok){ready=true;break;}}catch{}
 await new Promise(r=>setTimeout(r,200));
}
if(!ready)throw Error('Installed MCP service failed authenticated readiness check. Inspect protected service logs locally.');
JS
echo "Installed and started $LABEL at $INSTALL_ROOT"
