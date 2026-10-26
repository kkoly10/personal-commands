// A narrow lexical exception for source inspection. This is not a shell
// parser or containment boundary. Unknown syntax keeps the original policy.
function staticWords(source){
 if(typeof source!=='string'||source.length>65536||/[\0\r\n;$\x60|&<>(){}]/.test(source))return null;
 const words=[];let remaining=source.trim();
 while(remaining){
  const match=/^(?:"([^"]*)"|'([^']*)'|([^'"\s]+))(?:\s+|$)/.exec(remaining);
  if(!match)return null;
  const value=match[1]??match[2]??match[3];
  // A shell glob can expand into additional options. Quoted globs remain
  // literal data for the reader (for example rg --glob "playwright*").
  if(match[3]!==undefined&&/[*?\[\]]/.test(value))return null;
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
