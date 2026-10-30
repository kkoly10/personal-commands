// A narrow lexical exception for source inspection. This is not a shell
// parser or containment boundary. Unknown syntax keeps the original policy.
function staticWords(source){
 // This recognizes wholly quoted or simple unquoted words, never shell
 // evaluation. Expansion syntax stays unsupported even inside quotes.
 if(typeof source!=='string'||source.length>65536||/[\0-\x08\x0a-\x1f\x7f$\x60]/.test(source))return null;
 const words=[];let remaining=source.replace(/^[ \t]+|[ \t]+$/g,'');
 while(remaining){
  const match=/^(?:"([^"]*)"|'([^']*)'|([^'" \t]+))(?:[ \t]+|$)/.exec(remaining);
  if(!match)return null;
  const value=match[1]??match[2]??match[3];
  // Backslashes in these PowerShell cmdlets' operands are literal Windows
  // path separators, not shell escapes. The command word itself must still
  // be exact; PowerShell's backtick escape remains unsupported above.
  const powershellOperand=words.length>0&&/^(?:get-content|select-string)$/i.test(words[0]);
  // Embedded opposite quotes can be reparsed by a native Windows argument
  // boundary. Keep every accepted word free of quote concatenation.
  if(/['"]/.test(value))return null;
  // Operators and globs in complete quoted words are literal patterns/paths.
  // Unquoted escapes could disguise an execution option (for example
  // \\--open-files-in-pager), so they never earn the inspection exception.
  if(match[3]!==undefined&&(/[;|&<>(){}*?\[\]#!]/.test(value)||!powershellOperand&&value.includes('\\')))return null;
  // Do not reinterpret escaped quotes/backslashes or interactive history in
  // double quotes. In single quotes, backslashes are literal data.
  if(match[1]!==undefined&&(/!/.test(value)||!powershellOperand&&(/\\(?:["\\]|[ \t])/.test(value)||value.endsWith('\\'))))return null;
  words.push(value);remaining=remaining.slice(match[0].length);
 }
 return words;
}

function inspectArguments(args,{flags=[],values={},attached=[],lower=false}={}){
 const known=new Set(flags),options=new Set();let data=0,ended=false;
 for(let i=0;i<args.length;i++){
  const value=args[i],name=lower?value.toLowerCase():value;
  if(ended){data++;continue;}
  if(name==='--'){ended=true;continue;}
  if(!name.startsWith('-')){data++;continue;}
  if(known.has(name)){options.add(name);continue;}
  const equal=name.indexOf('='),key=equal<0?name:name.slice(0,equal),check=values[key];
  if(check){const argument=equal<0?args[++i]:value.slice(equal+1);if(argument===undefined||!check(argument))return null;options.add(key);data++;continue;}
  if(attached.some(pattern=>pattern.test(value))){options.add(name);continue;}
  return null;
 }
 return data?{options}:null;
}
const nonempty=value=>value.length>0;
const count=value=>/^\+?\d+$/.test(value);

export function isDataInspectionCommand(source){
 const words=staticWords(source);if(!words?.length)return false;
 const name=words[0].toLowerCase(),args=words.slice(1);let result;
 if(name==='rg'||name==='rg.exe')result=inspectArguments(args,{
  flags:['-n','--line-number','-i','--ignore-case','-S','--smart-case','-F','--fixed-strings','-l','--files-with-matches','--files','--hidden','--no-ignore','--no-heading','--json','--no-config'],
  values:{'-e':nonempty,'--regexp':nonempty,'-g':nonempty,'--glob':nonempty,'-A':count,'--after-context':count,'-B':count,'--before-context':count,'-C':count,'--context':count,'--color':value=>['never','auto','always'].includes(value)},
  attached:[/^-[ABC]\d+$/]
 });
 else if(name==='git'||name==='git.exe'){
  const grepArgs=args[0]==='--no-pager'?args.slice(1):args;
  if(grepArgs[0]==='grep'){
   // Patterns and paths are data. Do not admit options that can launch a
   // pager, external grep, textconv helper or an arbitrary Git configuration.
   return !!inspectArguments(grepArgs.slice(1),{
    flags:['-n','--line-number','-i','--ignore-case','-I','-a','--text','-E','--extended-regexp','-G','--basic-regexp','-F','--fixed-strings','-w','--word-regexp','-v','--invert-match','-l','--files-with-matches','-L','--files-without-match','-c','--count','-q','--quiet','-h','--no-filename','-H','--with-filename','--full-name','-z','--null','--cached','--untracked','--no-index','--no-textconv','--no-color'],
    values:{'-e':nonempty,'-f':nonempty,'-A':count,'--after-context':count,'-B':count,'--before-context':count,'-C':count,'--context':count,'--color':value=>['never','auto','always'].includes(value)},
    attached:[/^-[ABC]\d+$/]
   });
  }
  if(args[0]!=='diff')return false;
  result=inspectArguments(args.slice(1),{flags:['--no-ext-diff','--no-textconv','--stat','--name-only','--name-status','--numstat','--shortstat','--patch','--raw','--check','--cached','--staged','--no-color','--no-renames','--minimal','-p'],values:{'--unified':count},attached:[/^-U\d+$/]});
  // git diff may otherwise execute configured external diff/textconv helpers.
  return !!result&&result.options.has('--no-ext-diff')&&result.options.has('--no-textconv');
 }
 else if(name==='cat')result=inspectArguments(args,{flags:['-n','-b','-E','-T','-A','-e','-t','-v','-s','--number','--number-nonblank','--show-ends','--show-tabs','--show-all','--squeeze-blank']});
 else if(name==='head'||name==='tail')result=inspectArguments(args,{flags:['-q','--quiet','--silent','-v','--verbose'],values:{'-n':count,'--lines':count,'-c':count,'--bytes':count},attached:[/^-[nc]\+?\d+$/]});
 else if(name==='get-content')result=inspectArguments(args,{lower:true,flags:['-raw','-wait','-force'],values:{'-path':nonempty,'-literalpath':nonempty,'-totalcount':count,'-tail':count,'-readcount':count,'-encoding':value=>/^(?:ascii|bigendianunicode|byte|default|oem|string|unicode|utf7|utf8|utf32)$/i.test(value)}});
 else if(name==='select-string')result=inspectArguments(args,{lower:true,flags:['-simplematch','-casesensitive','-list','-quiet','-allmatches'],values:{'-pattern':nonempty,'-path':nonempty,'-literalpath':nonempty,'-context':value=>/^\d+(?:,\d+)?$/.test(value),'-encoding':value=>/^(?:ascii|bigendianunicode|default|oem|unicode|utf7|utf8|utf32)$/i.test(value)}});
 return !!result;
}
