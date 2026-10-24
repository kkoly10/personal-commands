import test from 'node:test';
import assert from 'node:assert/strict';
import {acceptBrowserStatus,liveBrowserView,browserReplyMatches} from '../browser-ui/state.mjs';
test('late frame status cannot roll human takeover or handback back to an older lease',()=>{
 const human={state:'ready',controller:'human',leaseEpoch:7},old={state:'ready',controller:'agent',leaseEpoch:6};assert.equal(acceptBrowserStatus(human,old),human);const handed={...old,leaseEpoch:8};assert.equal(acceptBrowserStatus(human,handed),handed);
});
test('missing, stale, future and disconnected frames disable input despite an old ready status',()=>{
 const now=10000,value={socketOpen:true,session:{state:'ready'},frame:{pageId:'owned'},lastFrameAt:9999};assert.equal(liveBrowserView(value,now),true);for(const changed of [{socketOpen:false},{frame:null},{lastFrameAt:5000},{lastFrameAt:10001},{session:{state:'recovery_required'}}])assert.equal(liveBrowserView({...value,...changed},now),false);
});
test('late viewer/open/recovery replies cannot replace a different computer or newer connection',()=>{
 const v={requestGeneration:3,currentGeneration:3,selectedExecutor:'local:windows',metadata:{execution:'local',deviceId:'windows'}};assert.equal(browserReplyMatches(v),true);for(const changes of [{currentGeneration:4},{selectedExecutor:'local:mac'},{metadata:{execution:'cloud',deviceId:'windows'}},{metadata:undefined}])assert.equal(browserReplyMatches({...v,...changes}),false);
});
