import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import {createHash} from 'node:crypto';
import {classifyCommand,classifyHostCommand,authorize} from '../src/policy.mjs';import {isDataInspectionCommand} from '../src/authorization/data-inspection-command.mjs';import {createActionManifest} from '../src/authorization/action-manifest.mjs';import {AgentRuntime} from '../src/runtime.mjs';import {tempConfig} from './helpers.mjs';
const selectors=[
 'npm test -- --test-name-pattern=playwright-captcha',
 'npm test -- --test-name-pattern playwright-captcha',
 'npm.cmd test -- --test-name-pattern="playwright.*captcha"',
 'npm.exe test -- --grep "playwright captcha"',
 'npm test -- -t=playwright-captcha',
 'npm test -- -g playwright-captcha',
 "npm test -- --testNamePattern='playwright.*captcha' --test-skip-pattern=unrelated",
 'npm test -- ./tests/playwright-captcha.test.mjs',
 'npm test -- tests/playwright-captcha.spec.ts --grep=playwright-captcha',
];
const unsupported=[
 'npm run solve-captcha -- playwright',
 'npm run test -- --test-name-pattern=playwright-captcha',
 'npm --script-shell=playwright-captcha test',
 'npm test --script-shell=playwright-captcha -- --grep captcha',
 'npm test -- --require=playwright-captcha',
 'npm test -- --import=playwright-captcha',
 'npm test -- --loader=playwright-captcha',
 'npm test -- --eval="playwright captcha"',
 'npm test -- --node-options="playwright captcha"',
 'npm test -- --config=playwright-captcha.js',
 'npm test -- --testRunner=playwright-captcha.js',
 'npm test -- --grep --require=playwright-captcha',
 'npm test -- --grep=playwright-captcha -- --require x',
 'npm test -- --grep=$(playwright-captcha)',
 'npm test -- --grep="${playwright}-captcha"',
 'npm test -- --grep=playwright-captcha; node other.mjs',
 'npm test -- --grep=playwright-captcha | node other.mjs',
 'npm test -- --grep=playwright-captcha && node other.mjs',
 'npm test -- --grep=playwright-captcha\nnode other.mjs',
 'npm test -- --grep=playwright*captcha',
 'npm test -- ../playwright-captcha.test.mjs',
 'npm test -- /tmp/playwright-captcha.test.mjs',
 'npm test -- playwright-captcha.js',
 'npm test -- --grep="playwright captcha',
 'npm test -- --grep="playwright"captcha',
 "npm test -- --grep='playwright\" --require fixture \"captcha'",
 'npm test -- --grep="playwright\'captcha"',
 'npm test -- --grep="(playwright|selenium).*captcha"',
 'npm.cmd test -- --grep="playwright&captcha"',
 'npm test -- --grep="playwright%PATH%captcha"',
 'npm test -- --grep="playwright^captcha"',
 'playwright captcha solve',
 'node -e "require(\'playwright\'); solve(\'captcha\')"',
];

test('canonical npm test selectors and test filenames are data for ordinary side-effecting test execution',()=>{
 for(const command of selectors){assert.equal(classifyCommand(command).level,'normal',command);assert.equal(isDataInspectionCommand(command),false,command);const manifest=createActionManifest({tool:'shell.exec',meta:{sideEffect:true,capability:'shell'},args:{command}});assert.equal(manifest.impact,'local_change');assert.equal(manifest.opaqueHostExecution,true);}
});

test('npm selector exception excludes custom code, shell/config options, ambiguous syntax and direct challenge automation',()=>{
 for(const command of unsupported)assert.equal(classifyCommand(command).level,'human_verification',command);
 for(const [label,level]of [['shutdown','catastrophic'],['sudo -n','privileged'],['curl','network'],['git push','external']]){
  assert.equal(classifyCommand(`npm test -- --grep="playwright-captcha ${label}"`).level,'normal',label+' is selector data');
  assert.equal(classifyCommand(label).level,level,label+' is an invoked command');
 }
});

test('actual Windows command analysis accepts canonical selector data while preserving unsupported automation',{skip:process.platform!=='win32',timeout:45000},async()=>{
 for(const command of selectors)assert.equal((await classifyHostCommand(command,'win32')).level,'normal',command);
 for(const command of [unsupported[0],unsupported[4],unsupported[12],unsupported.at(-1)])assert.equal((await classifyHostCommand(command,'win32')).level,'human_verification',command);
});

test('test execution preserves Full/capability/Stop/privacy checks and an existing live-browser hold',async t=>{
 const c=await tempConfig({mode:'full',enableHostShell:true,enableBrowserControl:true});t.after(()=>fs.rm(c.__root,{recursive:true,force:true}));const meta={toolName:'shell.exec',capability:'shell',sideEffect:true},args={command:selectors[0]};
 await assert.doesNotReject(authorize(c,meta,args));await assert.rejects(authorize({...c,mode:'developer'},meta,args),{code:'FULL_MODE_REQUIRED'});await assert.rejects(authorize({...c,enableHostShell:false},meta,args),{code:'CAPABILITY_DISABLED'});
 await fs.writeFile(c.killSwitchFile,'owned stop');await assert.rejects(authorize(c,meta,args),{code:'KILL_SWITCH_ACTIVE'});await fs.rm(c.killSwitchFile);
 const privacy=path.join(c.stateDir,'PRIVATE_HUMAN');await fs.writeFile(privacy,'owned privacy');await assert.rejects(authorize(c,meta,args),{code:'PRIVATE_HUMAN_ACTIVE'});await fs.rm(privacy);
 const hold=JSON.stringify({reason:'Owned live browser verification'});await fs.writeFile(c.humanVerificationGuardFile,hold);await assert.doesNotReject(authorize(c,meta,args));await assert.rejects(authorize(c,{toolName:'browser.navigate',capability:'browser',sideEffect:true},{url:'https://example.invalid'}),{code:'HUMAN_VERIFICATION_REQUIRES_HUMAN'});assert.equal(await fs.readFile(c.humanVerificationGuardFile,'utf8'),hold);
});

test('authorized real npm test selects one harmless fixture and preserves package/test source bytes',{timeout:45000},async t=>{
 const c=await tempConfig({mode:'full',enableHostShell:true,processTimeoutMs:20000});t.after(()=>fs.rm(c.__root,{recursive:true,force:true}));
 const pkg=path.join(c.__root,'package.json'),source=path.join(c.__root,'owned.test.mjs'),receipt=path.join(c.__root,'selected.txt'),other=path.join(c.__root,'other.txt');
 await fs.writeFile(pkg,JSON.stringify({private:true,scripts:{test:'node --test'}})+'\n');await fs.writeFile(source,"import test from 'node:test';import fs from 'node:fs';test('playwright-captcha owned harmless selector',()=>fs.appendFileSync('selected.txt','selected\\n'));test('unselected harmless fixture',()=>fs.appendFileSync('other.txt','other\\n'));\n");
 const before=await Promise.all([fs.readFile(pkg),fs.readFile(source)]),runtime=await new AgentRuntime(c).init();t.after(()=>runtime.close());
 // A test-runner child inherits NODE_TEST_CONTEXT; remove that fixture-only
 // marker while launching the independent nested runner, as in a real agent.
 const context=process.env.NODE_TEST_CONTEXT;let result;try{delete process.env.NODE_TEST_CONTEXT;result=await runtime.call('shell.exec',{command:selectors[0],cwd:c.__root,timeoutMs:20000,operationId:'owned-npm-selector-fixture-001'});}finally{if(context===undefined)delete process.env.NODE_TEST_CONTEXT;else process.env.NODE_TEST_CONTEXT=context;}
 assert.equal(result.exitCode,0,JSON.stringify(result));assert.equal(await fs.readFile(receipt,'utf8'),'selected\n');await assert.rejects(fs.readFile(other),{code:'ENOENT'});
 assert.deepEqual(await fs.readFile(pkg),before[0]);assert.deepEqual(await fs.readFile(source),before[1]);t.diagnostic(JSON.stringify({packageSha256:createHash('sha256').update(before[0]).digest('hex'),testSourceSha256:createHash('sha256').update(before[1]).digest('hex'),independentEffects:{selected:1,other:0}}));
});
