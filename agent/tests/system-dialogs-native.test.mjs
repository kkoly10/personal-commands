import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import {fileURLToPath} from 'node:url';import {spawnSync} from 'node:child_process';
import {verifyDialogBuild} from '../src/tools/system-dialogs.mjs';import {tempConfig} from './helpers.mjs';
const binary=fileURLToPath(new URL('../bin/komlan-dialogs',import.meta.url));
const invoke=args=>{const r=spawnSync(binary,[],{input:JSON.stringify(args),encoding:'utf8',timeout:20000});assert(!r.error,r.error?.message);return {exitCode:r.status,result:JSON.parse(r.stdout)};};
test('actual compiled system-dialog helper reports permissions and geometry without changing UI',{skip:process.platform!=='darwin'},async()=>{
 await verifyDialogBuild();const {exitCode,result}=invoke({action:'status'});assert.equal(exitCode,0);assert.equal(typeof result.accessibilityTrusted,'boolean');assert.equal(typeof result.screenRecordingGranted,'boolean');assert.equal(result.inspectionScope,'known_apple_authentication_process');assert.equal(result.otherSystemDialogsQualified,false);assert.equal(result.count,result.dialogs.length);assert(Array.isArray(result.displays));
 for(const d of result.dialogs){assert.equal(d.app,'SecurityAgent');assert(d.expectedPid>1);assert(d.expectedWindowNumber>0);assert.match(d.dialogId,/^[a-f0-9]{64}$/);assert.equal(d.authenticationRequired,true);assert.equal(d.password,undefined);}
});
test('actual native helper rejects unsupported actions and honors disposable stop/privacy markers',{skip:process.platform!=='darwin'},async()=>{
 await verifyDialogBuild();const c=await tempConfig();try{
  assert.equal(invoke({action:'approve'}).result.error.code,'INVALID_ARGUMENT');
  await fs.writeFile(c.killSwitchFile,'stop');assert.equal(invoke({action:'status',killSwitchFile:c.killSwitchFile}).result.error.code,'KILL_SWITCH_ACTIVE');
  const privateHumanFile=path.join(c.stateDir,'PRIVATE_HUMAN');await fs.writeFile(privateHumanFile,'private');assert.equal(invoke({action:'status',privateHumanFile}).result.error.code,'PRIVATE_HUMAN_ACTIVE');
 }finally{await fs.rm(c.__root,{recursive:true,force:true});}
});
