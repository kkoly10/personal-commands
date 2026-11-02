import test from 'node:test';
import assert from 'node:assert/strict';
import {classifySensitiveSurface,assertNativeSnapshotSafe} from '../src/sensitive-surface.mjs';
import * as surfacePolicy from '../src/sensitive-surface.mjs';

const form=(field={role:'AXTextField',subrole:'AXSecureTextField',name:'Password',value:'[REDACTED]'},control={role:'AXButton',name:'Show password'})=>({
  app:'Google Chrome',window:'Sign in | Test fixture',document:'https://example.invalid/sign-in',elements:[field,control]
});
test('native masked login fields allow ordinary visibility-control metadata',()=>{
  for(const field of [
    {role:'AXTextField',subrole:'AXSecureTextField',name:'Password',value:'[REDACTED]'},
    {role:'AXTextField',subrole:'AXSecureTextField',name:'Password'},
    {role:'Edit',password:true,name:'[password control]'}
  ]) for(const role of ['AXButton','AXCheckBox','button','checkbox','switch']){
    const snapshot=form(field,{role,name:'Show password'});
    assert.equal(classifySensitiveSurface({includeValues:false},snapshot).blocked,false);
    assert.equal(assertNativeSnapshotSafe({action:'snapshot',includeValues:false},snapshot),snapshot);
  }
});
test('password visibility exemption is limited to metadata with a masked password field',()=>{
  for(const snapshot of [
    form({role:'AXTextField',name:'Password',value:'test-only-private-string'}),
    form({role:'AXTextField',subrole:'AXSecureTextField',value:'test-only-private-string'}),
    form(undefined,{role:'AXStaticText',name:'Show password'}),
    form(undefined,{role:'AXButton',name:'ordinary',value:'Show password'}),
    {...form(),elements:[{role:'AXButton',name:'Show password'}]}
  ]) assert.equal(classifySensitiveSurface({includeValues:false},snapshot).blocked,true);
});
test('a masked confirmation field cannot permit inspection of another revealed password',()=>{
  const snapshot={...form(),elements:[
    {role:'AXTextField',name:'New password',value:'synthetic-only-visible-password'},
    {role:'AXTextField',subrole:'AXSecureTextField',name:'Confirm password',value:'[REDACTED]'},
    {role:'AXButton',name:'Hide password'},
    {role:'AXButton',name:'Show password'}
  ]};
  for(const includeValues of [true,false]) assert.equal(classifySensitiveSurface({includeValues},snapshot).blocked,true);
  assert.equal(classifySensitiveSurface({includeValues:true},form()).blocked,true);
});
test('saved-secret actions remain blocked on an otherwise ordinary masked sign-in form',()=>{
  for(const name of ['Show saved password','Copy password','Export passwords','Reveal password','Show recovery code','Show private key','Show API key']){
    assert.equal(classifySensitiveSurface({includeValues:false},form(undefined,{role:'AXButton',name})).blocked,true,name);
  }
});
test('credential vaults and key-like text retain precedence over login metadata',()=>{
  const snapshots=[
    {...form(),app:'1Password 8'},
    {...form(),window:'Recovery Codes'},
    {...form(),document:'https://my.1password.com/'},
    {...form(),document:'chrome://password-manager/'},
    form(undefined,{role:'AXButton',name:'Show password',description:'ghp_'+'A'.repeat(24)})
  ];
  for(const snapshot of snapshots) assert.equal(classifySensitiveSurface({includeValues:false},snapshot).blocked,true);
});

test('native snapshot defaults become explicit metadata requests without changing other actions',()=>{
  const supplied={action:'snapshot',app:'Google Chrome'};
  const normalized=surfacePolicy.normalizeNativeSnapshotRequest(supplied);
  assert.deepEqual(normalized,{...supplied,includeValues:false});
  assert.equal(Object.hasOwn(supplied,'includeValues'),false);
  assert.equal(classifySensitiveSurface(normalized,form()).blocked,false);
  for(const supplied of [
    {action:'snapshot',includeValues:true},
    {action:'snapshot',includeValues:false},
    {action:'inspect'},
    {action:'press',name:'Show password'}
  ]) assert.equal(surfacePolicy.normalizeNativeSnapshotRequest(supplied),supplied);
});

test('native visibility controls may duplicate their metadata label on an icon or static child',()=>{
  for(const role of ['AXImage','AXStaticText','Image','Text']){
    const snapshot=form();
    snapshot.elements.push({role,name:'Show password'});
    assert.equal(classifySensitiveSurface({includeValues:false},snapshot).blocked,false,role);
    assert.equal(classifySensitiveSurface({includeValues:true},snapshot).blocked,true,role);
  }
  for(const snapshot of [
    form(undefined,{role:'AXImage',name:'Show password'}),
    form(undefined,{role:'AXStaticText',name:'Show password'}),
    {...form(),elements:[...form().elements,{role:'AXStaticText',name:'Show saved password'}]},
    {...form(),elements:[...form().elements,{role:'AXImage',name:'Show password',value:'synthetic-only-visible-password'}]}
  ]) assert.equal(classifySensitiveSurface({includeValues:false},snapshot).blocked,true);
});

test('documentation-link metadata does not make an ordinary dashboard a credential surface',()=>{
  for(const name of ['View API key documentation','View API keys documentation','View access token documentation','View access tokens documentation']){
    const snapshot={...form(),window:'Project dashboard',elements:[{role:'AXLink',name}]};
    assert.equal(classifySensitiveSurface({includeValues:false},snapshot).blocked,false,name);
    for(const blocked of [
      {...snapshot,app:'1Password 8'},
      {...snapshot,window:'API Keys'},
      {...snapshot,document:'https://example.invalid/settings/api-keys'},
      {...snapshot,elements:[{role:'AXButton',name}]},
      {...snapshot,elements:[{role:'AXLink',name,value:'synthetic-only-visible-password'}]},
      {...snapshot,elements:[{role:'AXLink',name,description:'Copy API key'}]}
    ]) assert.equal(classifySensitiveSurface({includeValues:false},blocked).blocked,true,name);
    assert.equal(classifySensitiveSurface({includeValues:true},snapshot).blocked,true,name);
  }
  assert.equal(classifySensitiveSurface({includeValues:false},{...form(),elements:[{role:'AXLink',name:'View API key'}]}).blocked,true);
});

test('an ordinary browser sign-in title may mention passkeys without exposing a credential screen',()=>{
  const snapshot={...form(),window:'Sign in with passkeys',elements:[{role:'AXButton',name:'Sign in'}]};
  assert.equal(classifySensitiveSurface({includeValues:false},snapshot).blocked,false);
  assert.equal(classifySensitiveSurface({app:'Google Chrome',expectedWindow:'Sign in with passkeys',includeValues:false},{}).blocked,false);
  for(const blocked of [
    {...snapshot,app:'1Password 8'},
    {...snapshot,app:'Authentication Services'},
    {...snapshot,window:'Passkeys'},
    {...snapshot,window:'Saved passkeys'},
    {...snapshot,window:'Sign in with passkeys - Recovery Codes'},
    {...snapshot,document:'chrome://password-manager/passkeys'},
    {...snapshot,elements:[{role:'AXButton',name:'Show saved password'}]},
    {...snapshot,elements:[{role:'AXTextField',value:'synthetic-only-visible-password'}]}
  ]) assert.equal(classifySensitiveSurface({includeValues:false},blocked).blocked,true);
  assert.equal(classifySensitiveSurface({includeValues:true},snapshot).blocked,true);
});

test('blocked snapshots expose only a fixed classifier reason in error details',()=>{
  const token='ghp_'+'A'.repeat(24);
  const snapshot=form(undefined,{role:'AXButton',name:'Show password',description:token});
  assert.throws(()=>assertNativeSnapshotSafe({action:'snapshot',includeValues:false},snapshot),error=>{
    assert.equal(error.code,'SENSITIVE_UI_BLOCKED');
    assert.deepEqual(error.details,{reasonCode:'SECRET_ACCESSIBILITY_CONTENT'});
    assert.equal(error.message.includes(token),false);
    assert.equal(JSON.stringify(error.details).includes(token),false);
    return true;
  });
});
