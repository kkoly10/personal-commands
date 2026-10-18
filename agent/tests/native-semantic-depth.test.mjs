import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const nativeSource=new URL('../native/Accessibility.swift',import.meta.url);

test('fresh Chrome page accessibility requests the exact application role without toggling permissions',async()=>{
  const source=await readFile(nativeSource,'utf8');
  const context=source.slice(source.indexOf('func context('),source.indexOf('func browserOrigin('));
  assert.ok(context.indexOf('AXUIElementCreateApplication(chosen.processIdentifier)')<context.indexOf('if chosen.bundleIdentifier == "com.google.Chrome"'));
  assert.match(context,/if chosen.bundleIdentifier == "com.google.Chrome" \{ _ = attr\(ax,kAXRoleAttribute\) \}/);
  assert.doesNotMatch(context,/AXUIElementSetAttributeValue|AXEnhancedUserInterface|AXManualAccessibility/);
  assert.match(context,/app.localizedName == expected/);
  assert.match(context,/expectedWindow/);
});

test('semantic native actions can locate deep SQL editors after result panes render',async()=>{
  const source=await readFile(nativeSource,'utf8');
  assert.match(source,/let semanticTarget = \["press","focus","set_text"\]\.contains\(action\)/);
  assert.match(source,/let defaultLimit = semanticTarget \? 1200 : 500/);
  assert.match(source,/let limit = max\(1,min\(req\["maxElements"\] as\? Int \?\? defaultLimit,2000\)\)/);
  assert.match(source,/let elems = walk\(window,limit\)/);
});

test('semantic deep-tree traversal does not relax exact role/name matching or ambiguous-target refusal',async()=>{
  const source=await readFile(nativeSource,'utf8');
  assert.match(source,/let matches = elems\.filter \{ text\(\$0,kAXRoleAttribute\) == role/);
  assert.match(source,/guard !matches\.isEmpty else \{try fail\("CONTROL_MISSING"/);
  assert.match(source,/guard matches\.count==1 \|\| duplicatePageButton else/);
  assert.match(source,/guard CFEqual\(reWindow,window\) else/);
});
