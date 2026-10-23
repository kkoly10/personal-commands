import test from 'node:test';
import assert from 'node:assert/strict';
import {BrowserSessions} from '../src/browser/sessions.mjs';
import {setTimeout as delay} from 'node:timers/promises';
test('viewer disconnect during queued takeover fences the old transition and retains human ownership',async()=>{
 const manager=new BrowserSessions({stateDir:process.cwd()});let live=true,release;
 const s={id:'owned-fixture',owner:'agent',state:'ready',controller:'agent',epoch:1,inputSequence:0,held:new Set(['left']),observations:new Map(),tail:new Promise(resolve=>{release=resolve;})};
 manager.sessions.set(s.id,s);manager.fence=async c=>{if(c?.assertActive)await c.assertActive();};manager.save=async()=>{};manager.releaseInputs=async session=>session.held.clear();
 const pending=manager.control({sessionId:s.id,controller:'human',leaseEpoch:1},{ownerClientId:'viewer',actorKind:'human',assertActive:()=>{if(!live)throw Object.assign(Error('Disconnected'),{code:'CLIENT_REVOKED'});}});
 for(let i=0;i<50&&s.controller!=='transitioning';i++)await delay(1);assert.equal(s.controller,'transitioning');live=false;const detached=manager.viewerDisconnected(s.id);release();
 await assert.rejects(pending,{code:'CLIENT_REVOKED'});await detached;assert.equal(s.controller,'human');assert.equal(s.humanOwner,'viewer');assert(s.epoch>2);assert.equal(s.held.size,0);
});
