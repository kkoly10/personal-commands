#!/bin/zsh
set -eu
printf '\nPersonal Commands — restore Mac connection\n\n'
plist="$HOME/Library/LaunchAgents/com.komlan.computer-agent.plist"
if [[ ! -f "$plist" ]]; then
  printf 'The existing Personal Commands Mac agent was not found.\n'
  exit 1
fi
node=$(/usr/bin/plutil -extract ProgramArguments.0 raw -o - "$plist")
if [[ ! -x "$node" ]]; then
  printf 'The installed Personal Commands runtime could not be found.\n'
  exit 1
fi
"$node" --input-type=module <<'JS'
import {execFileSync} from 'node:child_process';import os from 'node:os';
const token=execFileSync('/usr/bin/security',['find-generic-password','-s','komlan-computer-agent-mcp','-a',os.userInfo().username,'-w'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const response=await fetch('http://127.0.0.1:8790/mcp',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list',params:{}}),signal:AbortSignal.timeout(15000)});
if(!response.ok)throw Error('The installed Mac agent is not responding.');
await response.text();console.log('Mac connection started. Return to your chat so the permanent startup fix can be installed.');
JS
printf '\nYou may close this window.\n'