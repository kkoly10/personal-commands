import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createBrowserTools as makeBrowserTools} from '../src/tools/browser.mjs';
const createBrowserTools=(config,options)=>makeBrowserTools(config,{processExists:()=>true,...options});

const instance={app:'Google Chrome',processId:10,processStart:'1792994003.000001',
  processIdentityBasis:'PROC_PIDTBSDINFO_START_TIME',bundleId:'com.google.Chrome',
  bundlePath:'/Applications/Google Chrome.app',
  executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  active:true,hidden:false,terminated:false};
const selected={browser:'Google Chrome',expectedPid:10,expectedProcessStart:instance.processStart,windowId:'77',tabId:'101'};
const footer={role:'AXStaticText',name:'This site is protected by reCAPTCHA and the Google Privacy Policy and Terms of Service apply.',description:''};
const docs={role:'AXLink',name:'View CAPTCHA documentation',description:''};

async function fixture(t){
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'pc-verification-metadata-'));
  t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  const guard=path.join(directory,'guard.json');
  const state={elements:[],nativeCalls:[],queries:[],frontmostPid:10,
    tab:{windowIndex:1,tabIndex:1,windowId:'77',tabId:'101',
      title:'Owned sign-in fixture',url:'https://example.invalid/sign-in'}};
  const tools=createBrowserTools({humanVerificationGuardFile:guard},{
    platform:'darwin',
    commandRunner:async()=>assert.fail('verification metadata tests must not execute native commands'),
    instanceQuery:async request=>{
      state.queries.push(request);
      if(request.action==='instances')return {instances:[{...structuredClone(instance),processId:20,processStart:'1792994004.000002',active:false},structuredClone(instance)],frontmostPid:10};
      assert.equal(request.action,'read');
      assert.equal(request.processId,instance.processId);
      return {instance:structuredClone(instance),...state.tab,activeUrl:state.tab.url,activeTabId:state.tab.tabId};
    },
    nativeUi:async request=>{
      state.nativeCalls.push(request);
      if(request.action==='frontmost')return {pid:state.frontmostPid};
      assert.equal(request.action,'snapshot');
      assert.equal(request.includeValues,false);
      // The old native name selector chooses the first matching application,
      // which can be a different profile despite a verified foreground PID.
      return {pid:request.app?20:10,elements:structuredClone(state.elements)};
    }
  });
  return {state,guard,check:()=>tools.verificationStatus(selected)};
}

test('provider attribution and explicit documentation/legal links do not pause ordinary inspection',async t=>{
  const f=await fixture(t);
  for(const element of [
    footer,
    {role:'AXStaticText',name:'This site is protected by hCaptcha and its Privacy Policy and Terms of Service apply.'},
    {role:'AXStaticText',name:'Protected by Cloudflare Turnstile'},
    {role:'AXStaticText',name:'Protected by reCAPTCHA and the Google'},
    {role:'AXStaticText',name:'reCAPTCHA Privacy Policy and Terms of Service apply.'},
    docs,
    {role:'AXLink',name:'reCAPTCHA documentation'},
    {role:'AXLink',name:'Read documentation for hCaptcha'},
    {role:'AXLink',name:'hCaptcha Privacy Policy'},
    {role:'AXLink',name:'Cloudflare Turnstile Terms of Service'}
  ]){
    f.state.elements=[{role:'AXButton',name:'Sign in'},element];
    const result=await f.check();
    assert.equal(result.detected,false,element.name);
    assert.equal(result.complete,true);
    assert.equal(result.humanRequired,false);
    assert.equal(result.automationPaused,false);
    await assert.rejects(fs.stat(f.guard),{code:'ENOENT'});
  }
  assert.equal(f.state.queries.some(request=>request.action!=='instances'&&request.action!=='read'),false);
});

test('confirmed challenge controls and prompts pause and create a bound guard',async t=>{
  const f=await fixture(t);
  for(const element of [
    {role:'AXCheckBox',name:"I'm not a robot",value:''},
    {role:'AXButton',name:'Verify you are human'},
    {role:'AXCheckBox',name:'Security check: Verify you are human'},
    {role:'AXButton',name:'Verify you are human. See guide'},
    {role:'AXCheckBox',name:'Security check: Verify that you’re human'},
    {role:'AXStaticText',name:'Checking your browser'},
    {role:'AXGroup',name:'CAPTCHA'},
    {role:'AXCheckBox',name:'reCAPTCHA Privacy Policy'},
  ]){
    f.state.elements=[footer,docs,element];
    const result=await f.check();
    assert.equal(result.detected,true,element.name);
    assert.equal(result.humanRequired,true);
    assert.equal(result.automationPaused,true);
    const record=JSON.parse(await fs.readFile(f.guard,'utf8'));
    assert.equal(record.browser,selected.browser);
    assert.equal(record.processId,selected.expectedPid);
    assert.equal(record.processStart,selected.expectedProcessStart);
    assert.equal(record.windowId,selected.windowId);
    assert.equal(record.tabId,selected.tabId);
    assert.equal(record.url,f.state.tab.url);
  }
});

test('provider logos, completed notices and documentary mentions never create a live challenge guard',async t=>{
 const f=await fixture(t);
 for(const element of [{role:'AXLink',name:'reCAPTCHA'},{role:'AXStaticText',name:'CAPTCHA completed'},{name:'This site is protected by reCAPTCHA'},{role:'AXButton',name:'View CAPTCHA documentation'},{role:'AXButton',name:'View CAPTCHA verification documentation'},{role:'AXStaticText',name:'This tutorial explains CAPTCHA and human verification.'}]){
  f.state.elements=[element];const result=await f.check();assert.equal(result.detected,null,element.name);assert.equal(result.humanRequired,null);assert.equal(result.complete,false);assert.equal(result.guardCreated,false);await assert.rejects(fs.stat(f.guard),{code:'ENOENT'});
 }
 f.state.tab.url='https://example.invalid/docs/recaptcha';f.state.elements=[];assert.equal((await f.check()).detected,null);await assert.rejects(fs.stat(f.guard),{code:'ENOENT'});
 f.state.tab.title='CAPTCHA verification tutorial';f.state.elements=[{role:'AXStaticText',name:f.state.tab.title}];assert.equal((await f.check()).detected,null);await assert.rejects(fs.stat(f.guard),{code:'ENOENT'});
});

test('ambiguous verification metadata never clears a previously confirmed challenge',async t=>{
 const f=await fixture(t);f.state.elements=[{role:'AXCheckBox',name:"I'm not a robot"}];await f.check();const original=await fs.readFile(f.guard,'utf8');f.state.elements=[{role:'AXLink',name:'reCAPTCHA'}];assert.equal((await f.check()).detected,null);assert.equal(await fs.readFile(f.guard,'utf8'),original);
});

test('benign names cannot hide challenge descriptions, suffixes or split challenge prompts',async t=>{
  const f=await fixture(t);
  for(const element of [
    {...docs,description:'Verify you are human'},
    {role:'AXStaticText',name:'This site is protected by hCaptcha. Complete the challenge.'},
    {role:'AXLink',name:'hCaptcha Privacy Policy',description:'CAPTCHA challenge'},
    {role:'AXStaticText',name:'Checking your',description:'browser'},
  ]){
    f.state.elements=[element];
    assert.equal((await f.check()).detected,true);
    assert.equal(JSON.parse(await fs.readFile(f.guard,'utf8')).tabId,selected.tabId);
  }
});

test('challenge-bearing document URL and title remain conservative',async t=>{
  const f=await fixture(t);
  f.state.elements=[footer,docs];
  f.state.tab.title='CAPTCHA verification';
  assert.equal((await f.check()).detected,true);
  f.state.tab.title='Owned sign-in fixture';
  f.state.tab.url='https://www.google.com/sorry/index';
  assert.equal((await f.check()).detected,true);
});

test('benign metadata never clears an unrelated document guard or uses background UI',async t=>{
  const f=await fixture(t);
  f.state.elements=[footer,docs];
  const unrelated={browser:'Google Chrome',processId:10,processStart:instance.processStart,windowId:'77',tabId:'another-tab',url:'https://example.invalid/other'};
  const original=JSON.stringify(unrelated,null,2);
  await fs.writeFile(f.guard,original);
  const result=await f.check();
  assert.equal(result.detected,false);
  assert.equal(result.humanRequired,true);
  assert.equal(result.automationPaused,true);
  assert.equal(await fs.readFile(f.guard,'utf8'),original);
  f.state.frontmostPid=20;
  const before=f.state.nativeCalls.length;
  const background=await f.check();
  assert.equal(background.detected,null);
  assert.equal(background.complete,false);
  assert.deepEqual(f.state.nativeCalls.slice(before).map(request=>request.action),['frontmost']);
  assert.equal(await fs.readFile(f.guard,'utf8'),original);
});

test('empty challenge values do not resolve a guard; a fresh same-document clear inspection can',async t=>{
  const f=await fixture(t);
  f.state.elements=[{role:'AXCheckBox',name:"I'm not a robot",value:'[REDACTED]'}];
  assert.equal((await f.check()).detected,true);
  f.state.elements=[footer,{role:'AXCheckBox',name:"I'm not a robot",value:''}];
  assert.equal((await f.check()).automationPaused,true);
  await fs.stat(f.guard);
  f.state.elements=[footer,docs,{role:'AXButton',name:'Sign in'}];
  const clear=await f.check();
  assert.equal(clear.detected,false);
  assert.equal(clear.complete,true);
  assert.equal(clear.automationPaused,false);
  await assert.rejects(fs.stat(f.guard),{code:'ENOENT'});
});
