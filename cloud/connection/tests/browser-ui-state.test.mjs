import test from 'node:test';
import assert from 'node:assert/strict';
import {acceptBrowserStatus,liveBrowserView,browserReplyMatches,browserKeyInput,browserAddress} from '../browser-ui/state.mjs';
test('address bar accepts bare hosts, paths, ports, loopback, IPv6 and Unicode domains consistently',()=>{
 for(const [value,expected]of [[' google.com ','https://google.com/'],['example.com/path?q=hello#result','https://example.com/path?q=hello#result'],['example.com:8443/path','https://example.com:8443/path'],['localhost:4319/','http://localhost:4319/'],['127.0.0.1:9681','http://127.0.0.1:9681/'],['[::1]:9681/','http://[::1]:9681/'],['http://example.com','http://example.com/'],['//example.com','https://example.com/'],['https://例え.jp/','https://xn--r8jz45g.jp/']])assert.equal(browserAddress(value),expected);
 for(const value of ['', '   ','google com','https://','https://user:password@example.com','javascript:alert(1)','data:text/html,hello','file:///tmp/test','ftp://example.com','https://example.com\\@other.invalid','https://example.com\n/next'])assert.throws(()=>browserAddress(value),Error,value);
});
test('late frame status cannot roll human takeover or handback back to an older lease',()=>{
 const human={state:'ready',controller:'human',leaseEpoch:7},old={state:'ready',controller:'agent',leaseEpoch:6};assert.equal(acceptBrowserStatus(human,old),human);const handed={...old,leaseEpoch:8};assert.equal(acceptBrowserStatus(human,handed),handed);
});
test('missing, stale, future and disconnected frames disable input despite an old ready status',()=>{
 const now=10000,value={socketOpen:true,session:{state:'ready'},frame:{pageId:'owned'},lastFrameAt:9999};assert.equal(liveBrowserView(value,now),true);for(const changed of [{socketOpen:false},{frame:null},{lastFrameAt:5000},{lastFrameAt:10001},{session:{state:'recovery_required'}}])assert.equal(liveBrowserView({...value,...changed},now),false);
});
test('late viewer/open/recovery replies cannot replace a different computer or newer connection',()=>{
 const v={requestGeneration:3,currentGeneration:3,selectedExecutor:'local:windows',metadata:{execution:'local',deviceId:'windows'}};assert.equal(browserReplyMatches(v),true);for(const changes of [{currentGeneration:4},{selectedExecutor:'local:mac'},{metadata:{execution:'cloud',deviceId:'windows'}},{metadata:undefined}])assert.equal(browserReplyMatches({...v,...changes}),false);
});

test('keyboard relay keeps a host escape route, shortcuts and composition without losing ordinary remote keys',()=>{
 for(const textField of [true,false]){
  assert.equal(browserKeyInput({key:'Tab',shiftKey:true},{textField}),null);
  for(const modifier of ['ctrlKey','metaKey','altKey'])for(const key of ['a','Enter','Tab','Backspace'])assert.equal(browserKeyInput({key,[modifier]:true},{textField}),null);
  assert.equal(browserKeyInput({key:'Enter',isComposing:true},{textField}),null);
  for(const key of ['Enter','Tab','Escape','Backspace'])assert.deepEqual(browserKeyInput({key},{textField}),{kind:'key',key});
 }
 assert.deepEqual(browserKeyInput({key:'A',shiftKey:true}),{kind:'text',text:'A'});
 assert.deepEqual(browserKeyInput({key:'ArrowDown'}),{kind:'key',key:'ArrowDown'});
 assert.equal(browserKeyInput({key:'ArrowDown'},{textField:true}),null);
 assert.equal(browserKeyInput({key:'a'},{textField:true}),null);
 assert.equal(browserKeyInput({key:'Shift'}),null);
});
