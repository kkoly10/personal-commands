import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyCommand} from '../src/policy.mjs';
import {isDataInspectionCommand} from '../src/authorization/data-inspection-command.mjs';
import {isNpmTestSelectorCommand} from '../src/authorization/npm-test-selector-command.mjs';

test('standalone Git grep patterns and paths do not become system commands',()=>{
  for(const command of [
    'git grep -n reboot -- agent/src',
    'git grep -n sudo -- agent/src',
    'git grep -n shutdown -- agent/src',
    'git grep -n ssh -- agent/src',
    'git grep -n -F "git push" -- agent/src',
    'git grep -n -E "sudo.*reboot" -- agent/src',
    'git grep -n -G "reboot.*" -- agent/src',
    'git grep -n -e reboot -e sudo -- agent/src',
    'git grep -n -C 2 -F "diskutil eraseDisk" -- agent/src',
    'git grep -n -F "rm -rf /" -- agent/src',
    'git grep -n reboot -- "agent/*"',
    'git --no-pager grep --no-textconv --no-color -n reboot -- agent/src',
    'git.exe grep -n sudo -- agent/src',
    'git grep -n -F ordinary -- "docs/sudo reboot.md"',
    'git grep -n reboot -- agent/src --textconv',
    'git grep -n -F "playwright captcha" -- agent/src'
  ]){
    assert.equal(isDataInspectionCommand(command),true,command);
    assert.equal(classifyCommand(command).level,'normal',command);
  }
});

test('existing recognized readers retain literal operands across risk categories',()=>{
  for(const command of [
    'rg -n -F reboot agent/src',
    'rg -n -F "sudo reboot" agent/src',
    'rg -n -F "git push" agent/src',
    'git diff --no-ext-diff --no-textconv -- "docs/reboot.md"',
    'cat "docs/sudo reboot.md"',
    'head -n 10 "docs/reboot.md"',
    'tail -n 10 "docs/shutdown.md"',
    'Get-Content -LiteralPath "docs/reboot.md"',
    'Select-String -Pattern "sudo reboot" -LiteralPath "docs/commands.md"'
  ]){
    assert.equal(isDataInspectionCommand(command),true,command);
    assert.equal(classifyCommand(command).level,'normal',command);
  }
});

test('PowerShell readers retain literal Windows path separators',()=>{
  for(const command of [
    String.raw`Get-Content .\docs\playwright-captcha-investigation.md`,
    String.raw`Get-Content -LiteralPath .\docs\shutdown.md -Raw`,
    String.raw`Get-Content C:\docs\reboot.md`,
    String.raw`Get-Content -LiteralPath "C:\docs\sudo reboot.md"`,
    String.raw`Get-Content -LiteralPath "\\server\share\reboot.md"`,
    'Get-Content -LiteralPath "C:\\docs\\reboot\\"',
    String.raw`Select-String -Pattern captcha -Path .\tests\playwright.spec.ts -SimpleMatch`,
    String.raw`Select-String -Pattern 'sudo\s+reboot' -LiteralPath .\docs\commands.md`
  ]){
    assert.equal(isDataInspectionCommand(command),true,command);
    assert.equal(classifyCommand(command).level,'normal',command);
  }
});

test('PowerShell path handling does not accept altered command words or evaluation',()=>{
  for(const command of [
    String.raw`Get\-Content .\docs\reboot.md`,
    String.raw`Get-Content .\docs\reboot.md; reboot`,
    String.raw`Get-Content .\docs\reboot.md \; reboot`,
    String.raw`Get-Content -LiteralPath "$(reboot)"`,
    String.raw`Select-String -Pattern reboot -Path .\docs\commands.md | reboot`,
    'Get-Content -LiteralPath "`reboot`"'
  ]){
    assert.equal(isDataInspectionCommand(command),false,command);
    assert.equal(classifyCommand(command).level,'catastrophic',command);
  }
  // Quote concatenation cannot earn the narrow reader exception. The quoted
  // filename is still data, so do not invent a destructive invocation for it.
  assert.equal(isDataInspectionCommand(String.raw`Get-Content .\docs\re"boot".md`),false);
});

test('actual commands, compounds, substitutions and unknown readers keep their risk classification',()=>{
  for(const [command,level]of [
    ['reboot','catastrophic'],
    ['sudo npm test','privileged'],
    ['sudo reboot','catastrophic'],
    ['git push origin feature/example','external'],
    ['ssh example.invalid','network'],
    ['git grep -n reboot -- agent/src; reboot','catastrophic'],
    ['git grep -n sudo -- agent/src && sudo npm test','privileged'],
    ['git grep -n reboot -- agent/src | reboot','catastrophic'],
    ['git grep -n sudo -- agent/src || sudo npm test','privileged'],
    ['git grep -n "$(reboot)" -- agent/src','catastrophic'],
    ['git grep -n `reboot` -- agent/src','catastrophic'],
    ['git grep -n ordinary -- agent/src > reboot','catastrophic'],
    ['git grep -n ordinary -- agent/src\nreboot','catastrophic'],
    ['custom-reader reboot agent/src','catastrophic'],
    ['custom-reader sudo agent/src','privileged']
  ]){
    assert.equal(isDataInspectionCommand(command),false,command);
    assert.equal(classifyCommand(command).level,level,command);
  }
});

test('Git execution options and ambiguous inspection syntax do not receive the exception',()=>{
  for(const command of [
    'git grep -n --open-files-in-pager=reboot reboot -- agent/src',
    'git grep -n -Oreboot reboot -- agent/src',
    'git grep -n --textconv reboot -- agent/src',
    'git grep -n --ext-grep reboot -- agent/src',
    'git -c pager.grep=reboot grep reboot -- agent/src',
    'git --exec-path=/reboot grep reboot -- agent/src',
    'git grep --unknown-option reboot -- agent/src',
    'git grep -n reboot -- agent/*',
    'git grep -n "reboot -- agent/src'
  ]){
    assert.equal(isDataInspectionCommand(command),false,command);
    assert.equal(classifyCommand(command).level,'catastrophic',command);
  }
});

test('complete quoted regex operators remain literal inspection operands',()=>{
  for(const command of [
    'git grep -n -E "sudo|reboot" -- agent/src',
    "git grep -n -E '(sudo|reboot){1,2}' -- agent/src",
    'git grep -n -F "sudo && reboot; shutdown" -- agent/src',
    'git grep -n -F "sudo > reboot < shutdown" -- agent/src',
    String.raw`git grep -n -E 'sudo\s+reboot' -- agent/src`,
    String.raw`git grep -n -E "sudo\s+reboot" -- agent/src`,
    "git grep -n -F '!reboot' -- agent/src",
    'git grep -n ordinary -- "docs/reboot;sudo.md"',
    'rg -n "sudo|reboot" agent/src'
  ]){
    assert.equal(isDataInspectionCommand(command),true,command);
    assert.equal(classifyCommand(command).level,'normal',command);
  }
});

test('quoting cannot hide shell evaluation, execution options or token-boundary changes',()=>{
  for(const command of [
    'git grep -n -E "sudo|reboot" -- agent/src; reboot',
    'git grep -n -E "sudo|reboot" -- agent/src && reboot',
    'git grep -n -E "sudo|reboot" -- agent/src | reboot',
    'git grep -n "$(reboot)" -- agent/src',
    'git grep -n "`reboot`" -- agent/src',
    'git grep -n "$PATTERN" -- reboot',
    "git grep -n '$(reboot)' -- agent/src",
    'gi"t" grep reboot -- agent/src',
    'git gr"ep" reboot -- agent/src',
    'git grep -n re"boot" -- reboot.md',
    String.raw`git grep -n reboot \--open-files-in-pager=sh -- agent/src`,
    String.raw`git grep -n "reboot\" " -- agent/src`,
    String.raw`git grep -n "reboot\\" -- agent/src`,
    String.raw`git grep -n "reboot\ " -- agent/src`,
    "git grep -n 'reboot\" --open-files-in-pager=sh \"value' -- agent/src",
    'git grep -n "reboot\'value" -- agent/src',
    'git grep -n "reboot" -- agent/src # ignored',
    'git grep -n "!reboot" -- agent/src',
    'git grep -n reboot -- <(cat agent/src)',
    'git\u000bgrep reboot -- agent/src',
    '\u00a0git grep reboot -- agent/src',
    'git\u00a0grep reboot -- agent/src',
    'git grep -n reboot -- agent/src\nreboot',
    'git grep -n "reboot" --open-files-in-pager=sh -- agent/src'
  ]){
    assert.equal(isDataInspectionCommand(command),false,command);
    assert.equal(classifyCommand(command).level,'catastrophic',command);
  }
});

test('canonical npm test names and filenames remain data across command-risk keywords',()=>{
  for(const command of [
    'npm test -- tests/reboot.test.mjs',
    'npm test -- ./tests/shutdown.spec.ts',
    'npm.cmd test -- tests/sudo.test.js',
    'npm.exe test -- tests/ssh.spec.ts',
    'npm test -- --test-name-pattern=reboot',
    'npm test -- --grep="playwright-captcha shutdown"',
    'npm test -- --grep="playwright-captcha sudo -n"',
    'npm test -- --grep="playwright-captcha curl"',
    'npm test -- --grep="playwright-captcha git push"'
  ]){
    assert.equal(isNpmTestSelectorCommand(command),true,command);
    assert.equal(isDataInspectionCommand(command),false,command);
    assert.equal(classifyCommand(command).level,'normal',command);
  }
});

test('npm selector handling does not authorize custom scripts, shell execution or code-loading options',()=>{
  for(const [command,level]of [
    ['npm run reboot','catastrophic'],
    ['npm run test -- tests/reboot.test.mjs','catastrophic'],
    ['npm --script-shell=reboot test','catastrophic'],
    ['npm test --script-shell=reboot -- tests/ordinary.test.mjs','catastrophic'],
    ['npm test -- --require=reboot','catastrophic'],
    ['npm test -- --import=reboot','catastrophic'],
    ['npm test -- --loader=reboot','catastrophic'],
    ['npm test -- --eval=reboot','catastrophic'],
    ['npm test -- --grep="$(reboot)"','catastrophic'],
    ['npm test -- tests/reboot.test.mjs; reboot','catastrophic'],
    ['npm test -- tests/ordinary.test.mjs && sudo npm test','privileged'],
    ['node -e "reboot()"','catastrophic']
  ]){
    assert.equal(isNpmTestSelectorCommand(command),false,command);
    assert.equal(classifyCommand(command).level,level,command);
  }
});
