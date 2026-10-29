import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {classifyCommand,classifyHostCommand,authorize} from '../src/policy.mjs';
import {tempConfig} from './helpers.mjs';

const readers=[
 'rg -n captcha playwright.config.ts',
 'rg --line-number --fixed-strings -e captcha --glob "playwright*" agent/tests',
 'rg --files --glob "*playwright-captcha*" agent/tests',
 'rg -n "playwright.*captcha" -- "docs/source.txt"',
 'cat "docs/playwright-captcha investigation.md"',
 'head -n 40 docs/playwright-captcha.md',
 'tail --lines=20 docs/playwright-captcha.md',
 'git diff --no-ext-diff --no-textconv -- agent/tests/playwright-captcha.test.mjs',
 'git diff --stat --no-ext-diff --no-textconv HEAD -- agent/tests/playwright-captcha.test.mjs',
 'Get-Content .\\docs\\playwright-captcha-investigation.md',
 'Get-Content -LiteralPath ".\\docs\\playwright-captcha investigation.md" -Raw',
 'Select-String -Pattern captcha -Path .\\tests\\playwright.spec.ts -SimpleMatch',
];
const automation=[
 'node -e "require(\'playwright\'); solve(\'captcha\')"',
 'python -c "import pyautogui; pyautogui.click(captcha)"',
 'playwright captcha solve',
 'rg --pre="python playwright-captcha.py" captcha .',
 'rg --hostname-bin playwright-captcha captcha .',
 'git -c diff.external=playwright-captcha diff -- .',
 'git diff --ext-diff -- playwright-captcha.test.mjs',
 'git diff --no-ext-diff --no-textconv --textconv -- playwright-captcha.test.mjs',
 'git diff -- --no-ext-diff --no-textconv playwright-captcha.test.mjs',
 'cat docs/playwright-captcha.md; node solve.mjs',
 'cat "$(playwright captcha)"',
 'cat docs/playwright-captcha.md | python solve.py',
 'Get-Content (Invoke-Expression "playwright captcha")',
 'Get-Content -Path "$(playwright captcha)"',
 'rg -n captcha playwright.config.ts\nnode solve.mjs',
 'cat "docs/playwright-captcha.md',
 'rg -n captcha "playwright".config.ts',
];

test('data-reader patterns and source filenames are not live human-verification automation',()=>{
 for(const command of readers)assert.equal(classifyCommand(command).level,'normal',command);
});

test('reader exceptions never classify code, reader helpers or compound scripts as data',()=>{
 for(const command of automation)assert.equal(classifyCommand(command).level,'human_verification',command);
 // A risk word in a reader filename is data; an actual command remains risky.
 assert.equal(classifyCommand('cat docs/shutdown-playwright-captcha.md').level,'normal');
 assert.equal(classifyCommand('cat docs/shutdown.md; shutdown').level,'catastrophic');
});

test('actual Windows syntax analysis preserves data-reader and real-automation distinctions',{skip:process.platform!=='win32',timeout:45000},async()=>{
 for(const command of [...readers,...automation])assert.equal((await classifyHostCommand(command,'win32')).level,readers.includes(command)?'normal':'human_verification',command);
});

test('Full shell readers do not clear a live browser verification hold or enable solving',async t=>{
 const c=await tempConfig({mode:'full',enableHostShell:true,enableBrowserControl:true});t.after(()=>fs.rm(c.__root,{recursive:true,force:true}));
 const hold=JSON.stringify({reason:'Owned active browser challenge'});await fs.writeFile(c.humanVerificationGuardFile,hold);
 await assert.doesNotReject(authorize(c,{toolName:'shell.exec',capability:'shell',sideEffect:true},{command:readers[0]}));
 await assert.rejects(authorize(c,{toolName:'shell.exec',capability:'shell',sideEffect:true},{command:automation[0]}),{code:'HUMAN_VERIFICATION_REQUIRES_HUMAN'});
 await assert.rejects(authorize(c,{toolName:'browser.navigate',capability:'browser',sideEffect:true},{url:'https://example.invalid'}),{code:'HUMAN_VERIFICATION_REQUIRES_HUMAN'});
 assert.equal(await fs.readFile(c.humanVerificationGuardFile,'utf8'),hold);
});

test('a qualified reader returns actual owned source bytes without executing that source',async t=>{
 const c=await tempConfig();t.after(()=>fs.rm(c.__root,{recursive:true,force:true}));
 const file=path.join(c.__root,'playwright-captcha-inspection.md'),content='owned playwright captcha source text\n';
 await fs.writeFile(file,content);const before=await fs.readFile(file);
 const windows=process.platform==='win32',command=windows?`Get-Content -LiteralPath '${file}' -Raw`:`cat '${file}'`;
 assert.equal((await classifyHostCommand(command)).level,'normal');
 const executable=windows?path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'):'/bin/sh';
 const args=windows?['-NoLogo','-NoProfile','-NonInteractive','-Command',command]:['-c',command];
 const actual=await promisify(execFile)(executable,args,{encoding:'utf8',timeout:10000,windowsHide:true});
 assert.equal(actual.stdout.trim(),content.trim());assert.deepEqual(await fs.readFile(file),before);
 assert.deepEqual((await fs.readdir(c.__root)).sort(),['.state','playwright-captcha-inspection.md']);
});
