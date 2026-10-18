import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
if(process.platform!=='darwin')throw Error('macOS required');
const root=fileURLToPath(new URL('../',import.meta.url));
const label='com.personalcommands.device-hub',dir=path.join(os.homedir(),'.komlan-agent','devices');
await fs.access(path.join(dir,'hub.json'));
const escape=x=>x.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const plist=`<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict>
<key>Label</key><string>${label}</string><key>ProgramArguments</key><array><string>${escape(process.execPath)}</string><string>${escape(path.join(root,'scripts/device-hub.mjs'))}</string></array>
<key>WorkingDirectory</key><string>${escape(root)}</string><key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>10</integer>
<key>StandardOutPath</key><string>${escape(path.join(dir,'hub.stdout.log'))}</string><key>StandardErrorPath</key><string>${escape(path.join(dir,'hub.stderr.log'))}</string></dict></plist>`;
const file=path.join(os.homedir(),'Library/LaunchAgents',label+'.plist');
await fs.writeFile(file,plist,{mode:0o600});const domain='gui/'+process.getuid();
try{execFileSync('/bin/launchctl',['bootout',domain+'/'+label],{stdio:'ignore'});}catch{}
execFileSync('/bin/launchctl',['bootstrap',domain,file],{stdio:'pipe'});
console.log('Device hub installed with automatic restart.');
