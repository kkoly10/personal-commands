import path from 'node:path';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {loadConfig} from '../src/config.mjs';
import {readPrivateJson} from '../src/companion/bootstrap-config.mjs';
import {freshFleetTrust} from '../src/companion/fresh-fleet-bootstrap.mjs';
import {assertExistingFleetDirectories} from '../src/companion/existing-fleet-bootstrap.mjs';
import {repairOfflineFleet} from '../src/companion/offline-fleet-repair.mjs';
import {readPublisherInput} from '../src/updates/release-publisher.mjs';
import {sha256} from '../src/updates/prototype-manifest.mjs';

const fail=code=>{throw Object.assign(Error(code),{code});};
export const offlineRepairUsage='--offer ABS --account-id SHA256 --installed-root ABS --state-dir ABS --connection-state-dir ABS --connection-file ABS --kill-switch-file ABS --expected-channel-sha256 SHA256 --repair-id UUID --cold-process-proof ABS';
export function parseOfflineRepairArgs(args){
 const values=[...args],options={},keys=['--offer','--account-id','--installed-root','--state-dir','--connection-state-dir','--connection-file','--kill-switch-file','--expected-channel-sha256','--repair-id','--cold-process-proof'];
 while(values.length){const key=values.shift();if(!keys.includes(key)||!values.length||Object.hasOwn(options,key))fail('OFFLINE_REPAIR_USAGE');options[key]=values.shift();}
 if(keys.some(k=>!options[k])||!['--account-id','--expected-channel-sha256'].every(k=>/^[a-f0-9]{64}$/.test(options[k]))||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(options['--repair-id'])||keys.filter(k=>!['--account-id','--expected-channel-sha256','--repair-id'].includes(k)).some(k=>!path.isAbsolute(options[k]))||path.dirname(options['--connection-file'])!==path.resolve(options['--connection-state-dir']))fail('OFFLINE_REPAIR_USAGE');
 return options;
}
export async function offlineRepairMain(args,{windowsRecovery=false}={}){
 if(windowsRecovery&&process.platform!=='win32')fail('WINDOWS_REPAIR_DESKTOP_REQUIRED');
 if(!['linux','win32'].includes(process.platform)||process.arch!=='x64'||process.platform==='linux'&&process.getuid()===0)fail('OFFLINE_REPAIR_SERVICE_USER_REQUIRED');
 const preflightOnly=windowsRecovery&&args[0]==='--validate-coordinator-offer';
 const options=parseOfflineRepairArgs(preflightOnly?args.slice(1):args);
 const ownRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
 const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
 if(!same(path.resolve(options['--installed-root']),ownRoot)||!same(await fs.realpath(process.execPath),path.join(ownRoot,'runtime',process.platform==='win32'?'node.exe':'node'))||process.execArgv.length||Object.entries(process.env).some(([name,value])=>['node_options','node_path'].includes(name.toLowerCase())&&value))fail('OFFLINE_REPAIR_VERIFIED_PACKAGE_REQUIRED');
 await assertExistingFleetDirectories({stateDir:options['--state-dir'],connectionStateDir:options['--connection-state-dir'],installedRoot:options['--installed-root']});
 const proof=await readPrivateJson(options['--cold-process-proof'],{maxBytes:16384}),offerBytes=await readPublisherInput(options['--offer'],65536),envelope=JSON.parse(offerBytes.toString('utf8'));
 if(process.platform==='linux'&&(!proof||Object.keys(proof).sort().join(',')!=='cgroup,retiredProcesses'))fail('OFFLINE_REPAIR_COLD_PROOF_REQUIRED');
 if(process.platform==='win32'&&!same(options['--connection-file'],path.join(options['--connection-state-dir'],'cloud-connection.dpapi')))fail('OFFLINE_REPAIR_USAGE');
 const previous={AGENT_STATE_DIR:process.env.AGENT_STATE_DIR,KILL_SWITCH_FILE:process.env.KILL_SWITCH_FILE};
 try{
  process.env.AGENT_STATE_DIR=options['--state-dir'];process.env.KILL_SWITCH_FILE=options['--kill-switch-file'];
  const config=await loadConfig({runtimeRole:process.platform==='win32'?'desktop':'browser-only-worker'});config.deviceConnectionStateDir=options['--connection-state-dir'];config.arch=process.arch;
  const trust=freshFleetTrust();
  if(process.platform==='win32'){
   const {repairWindowsOfflineFleet,recoverWindowsOfflineFleet,verifyWindowsOfflineRecoveryOffer}=await import('../src/companion/windows-offline-fleet-repair.mjs'),{readConnection}=await import('../src/companion/connection.mjs');
   const repair=preflightOnly?verifyWindowsOfflineRecoveryOffer:windowsRecovery?recoverWindowsOfflineFleet:repairWindowsOfflineFleet;
   return await repair({config,stateDir:options['--connection-state-dir'],installedRoot:options['--installed-root'],envelope,releaseTrust:{...trust,accountId:options['--account-id']},readConnection:async()=>{const connection=await readConnection(options['--connection-state-dir']);if(connection.url!==trust.serviceOrigin)fail('OFFLINE_REPAIR_IDENTITY_MISMATCH');return connection;},expectedChannelSha256:options['--expected-channel-sha256'],repairId:options['--repair-id'],proof,offerSha256:sha256(offerBytes)});
  }
  return await repairOfflineFleet({config,stateDir:options['--connection-state-dir'],installedRoot:options['--installed-root'],envelope,releaseTrust:{...trust,accountId:options['--account-id']},readConnection:async()=>{const connection=await readPrivateJson(options['--connection-file'],{maxBytes:16384});if(connection?.url!==trust.serviceOrigin)fail('OFFLINE_REPAIR_IDENTITY_MISMATCH');return connection;},expectedChannelSha256:options['--expected-channel-sha256'],repairId:options['--repair-id'],cgroup:proof.cgroup,retiredProcesses:proof.retiredProcesses});
 }finally{for(const [key,value]of Object.entries(previous)){if(value===undefined)delete process.env[key];else process.env[key]=value;}}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{console.log(JSON.stringify(await offlineRepairMain(process.argv.slice(2))));}
 catch(error){console.error(JSON.stringify({error:{code:/^[A-Z][A-Z0-9_]{0,95}$/.test(error.code??'')?error.code:'OFFLINE_REPAIR_FAILED'},usage:offlineRepairUsage,instruction:'Reconcile the exact repair record, channel checksum and service state after an uncertain result. Never reset history or increment a release to retry.'}));process.exitCode=1;}
}
