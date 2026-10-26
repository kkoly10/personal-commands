// npm test already executes the owner's package script. Selector labels are
// data, not supplied automation code. This is neither a read nor a sandbox.
const selectors=new Set(['--test-name-pattern','--test-skip-pattern','--testNamePattern','--grep','-g','-t']);
function staticWords(source){
 // npm.cmd can forward through cmd.exe, which can reparse quoted metacharacters.
 // Keep this cross-shell grammar conservative even inside quoted selector data.
 if(typeof source!=='string'||source.length>65536||/[\0\r\n;$\x60|&<>(){}^%!]/.test(source))return null;
 const words=[];let remaining=source.trim();
 while(remaining){
  const match=/^(?:(--?[A-Za-z][A-Za-z0-9-]*=)?(?:"([^"]*)"|'([^']*)'|([^'"\s]+)))(?:\s+|$)/.exec(remaining);
  if(!match)return null;
  const value=match[2]??match[3]??match[4];
  if(/['"]/.test(value))return null;
  if(match[4]!==undefined&&/[*?\[\]#]/.test(value))return null;
  words.push((match[1]??'')+value);remaining=remaining.slice(match[0].length);
 }
 return words;
}
function testFilename(value){
 return !value.startsWith('-')&&!/^[\\/]/.test(value)&&!value.split(/[\\/]/).some(part=>part==='..'||part==='')&&/^[\p{L}\p{N}_./\\-]+\.(?:test|spec)\.(?:[cm]?js|jsx|tsx?)$/u.test(value);
}
export function isNpmTestSelectorCommand(source){
 const words=staticWords(source);
 if(!words||!['npm','npm.cmd','npm.exe'].includes(words[0])||words[1]!=='test'||words[2]!=='--'||words.length<4)return false;
 for(let i=3;i<words.length;i++){
  const word=words[i],equal=word.indexOf('='),key=equal<0?word:word.slice(0,equal);
  if(selectors.has(key)){
   const value=equal<0?words[++i]:word.slice(equal+1);
   if(!value||value.startsWith('-'))return false;
  }else if(!testFilename(word))return false;
 }
 return true;
}
