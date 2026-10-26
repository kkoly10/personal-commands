import test from 'node:test';import assert from 'node:assert/strict';
import {matchesEnforcedCodeIntegrityBlock} from './fixtures/windows-code-integrity.mjs';

const target='C:\\Users\\Owner\\AppData\\Local\\Temp\\pc-snapshot-recovery-Ab32\\DesktopAgent.exe';
const attemptedAt=new Date().toISOString();
const event={id:3077,at:attemptedAt,message:'Code Integrity determined that a process (\\Device\\HarddiskVolume3\\Program Files\\nodejs\\node.exe) attempted to load \\Device\\HarddiskVolume3\\Users\\Owner\\AppData\\Local\\Temp\\pc-snapshot-recovery-Ab32\\DesktopAgent.exe that did not meet the Enterprise signing level requirements.'};

test('only a fresh enforced Code Integrity event for the exact disposable helper qualifies',()=>{
 assert.equal(matchesEnforcedCodeIntegrityBlock(event,target,attemptedAt),true);
 for(const corrupted of [
  {...event,id:3033},
  {...event,id:3118},
  {...event,at:new Date(Date.parse(attemptedAt)-10000).toISOString()},
  {...event,message:event.message.replace('pc-snapshot-recovery-Ab32','pc-snapshot-recovery-Other')},
  {...event,message:event.message.replace('\\Users\\Owner\\','\\Users\\Other\\')},
  {...event,message:event.message.replace('DesktopAgent.exe that','DesktopAgent.exe.backup that')},
  {...event,message:event.message.replace('node.exe','other.exe')},
  {...event,message:'A generic policy warning without a target'},
 ])assert.equal(matchesEnforcedCodeIntegrityBlock(corrupted,target,attemptedAt),false);
 assert.equal(matchesEnforcedCodeIntegrityBlock(event,target.replace('DesktopAgent.exe','UtilityAgent.exe'),attemptedAt),false);
 assert.equal(matchesEnforcedCodeIntegrityBlock(event,'C:\\Temp\\DesktopAgent.exe',attemptedAt),false);
 assert.equal(matchesEnforcedCodeIntegrityBlock({...event,at:new Date(Date.parse(attemptedAt)+10000).toISOString()},target,attemptedAt,Date.parse(attemptedAt)),false);
});
