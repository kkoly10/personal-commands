import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import {currentManagedInstallRoot} from '../src/installation/release-kit.mjs';

test('upgrades preserve the active managed installation as configuration source',()=>{
 const base='/Users/demo/Library/Application Support/PersonalCommandsReleases';
 const legacy='/Users/demo/Library/Application Support/KomlanComputerAgent';
 const commit='a'.repeat(40);
 const plist='<array><string>/opt/homebrew/bin/node</string><string>'+
   base+'/releases/'+commit+'/apps/mcp-http/src/index.mjs</string></array>';
 assert.equal(currentManagedInstallRoot(plist,base,legacy),path.join(base,'releases',commit));
 assert.equal(currentManagedInstallRoot('<array><string>'+legacy+'/apps/mcp-http/src/index.mjs</string></array>',base,legacy),legacy);
 assert.throws(()=>currentManagedInstallRoot(plist+plist,base,legacy),e=>e.code==='INSTALLED_SERVICE_AMBIGUOUS');
});
