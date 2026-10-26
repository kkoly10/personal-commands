// These are request-impact descriptions, not executable authentication or a
// shell parser. The process executor still checks the executable and policy.
function options(values,booleans={}){
 const result=new Map();
 for(const [kind,groups]of [['value',values],['boolean',booleans]])for(const [name,aliases]of Object.entries(groups))for(const alias of aliases.split(' '))result.set(alias,{name,kind});
 return result;
}
function parse(argv,spec){
 const words=[],flags=new Map();let ended=false;
 const record=(flag,value)=>flags.set(flag.name,[...(flags.get(flag.name)??[]),value]);
 for(let i=0;i<argv.length;i++){
  const token=argv[i];if(typeof token!=='string'||token.includes('\0'))return null;
  if(ended){words.push(token);continue;}
  if(token==='--'){ended=true;continue;}
  if(!token.startsWith('-')||token==='-'){words.push(token);continue;}
  let key=token,attached;
  if(token.startsWith('--')){const equal=token.indexOf('=');if(equal!==-1){key=token.slice(0,equal);attached=token.slice(equal+1);}}
  else if(token.length>2){key=token.slice(0,2);attached=token.slice(2).replace(/^=/,'');}
  const flag=spec.get(key);if(!flag)return null;
  if(flag.kind==='boolean'){
   if(attached!==undefined&&attached!=='true'&&attached!=='false')return null;
   record(flag,attached===undefined||attached==='true');
  }else{
   const value=attached===undefined?argv[++i]:attached;
   if(typeof value!=='string'||!value||value.startsWith('-'))return null;
   record(flag,value);
  }
 }
 return {words,flags};
}
const ghDiff=options({repo:'--repo -R',color:'--color',exclude:'--exclude -e'},{patch:'--patch',names:'--name-only',web:'--web -w',help:'--help',escapes:'--allow-escape-sequences'});
const ghIssues=options({repo:'--repo -R',app:'--app',assignee:'--assignee -a',author:'--author -A',jq:'--jq -q',json:'--json',label:'--label -l',limit:'--limit -L',mention:'--mention',milestone:'--milestone -m',search:'--search -S',state:'--state -s',template:'--template -t',type:'--type'},{web:'--web -w',help:'--help'});
const ghApi=options({method:'--method -X',header:'--header -H',hostname:'--hostname',cache:'--cache',jq:'--jq -q',preview:'--preview -p',template:'--template -t'},{include:'--include -i',paginate:'--paginate',silent:'--silent',slurp:'--slurp',verbose:'--verbose',help:'--help',escapes:'--allow-escape-sequences'});
const vercelLogs=options({deployment:'--deployment -d',project:'--project -p',environment:'--environment',query:'--query -q',since:'--since -s',until:'--until -u',limit:'--limit -n',next:'--next -N',format:'--format -F',branch:'--branch -b',level:'--level',request:'--request-id',source:'--source',status:'--status-code',scope:'--scope -S',team:'--team',token:'--token -t',cwd:'--cwd',globalConfig:'--global-config -Q',localConfig:'--local-config -A'},{json:'--json -j',follow:'--follow -f',noFollow:'--no-follow',expand:'--expand -x',noBranch:'--no-branch',debug:'--debug',help:'--help -h',noColor:'--no-color',noninteractive:'--non-interactive'});
const supabaseLint=options({schema:'--schema -s',level:'--level',fail:'--fail-on',output:'--output -o',workdir:'--workdir',profile:'--profile',agent:'--agent',resolver:'--dns-resolver',network:'--network-id'},{local:'--local',debug:'--debug',experimental:'--experimental',help:'--help -h'});
function restEndpoint(endpoint){
 if(!endpoint||endpoint.startsWith('-')||/[\0\r\n]/.test(endpoint))return false;
 try{
  const url=new URL(endpoint,'https://api.github.com/');if(!['http:','https:'].includes(url.protocol))return false;
  const name=decodeURIComponent(url.pathname).replace(/^\/+|\/+$/g,'').toLowerCase();
  return name!==''&&!['graphql','api/graphql','api/v3/graphql'].includes(name);
 }catch{return false;}
}
function githubRead(argv){
 let p=parse(argv,ghDiff);
 if(p&&p.words[0]==='pr'&&p.words[1]==='diff'&&p.words.length>=2&&p.words.length<=3&&(!p.words[2]||!p.words[2].startsWith('-')))return true;
 p=parse(argv,ghIssues);
 if(p&&p.words.length===2&&p.words[0]==='issue'&&['list','ls'].includes(p.words[1]))return true;
 p=parse(argv,ghApi);
 if(!p||p.words.length!==2||p.words[0]!=='api'||!restEndpoint(p.words[1]))return false;
 const methods=p.flags.get('method')??[];
 if(methods.length>1||methods.some(method=>method!=='GET'))return false;
 // Payload/input flags are deliberately absent from the schema. Even GET
 // with fields needs a separately described request, rather than this route.
 for(const header of p.flags.get('header')??[])if(/[\r\n]/.test(header)||!/^\s*(?:accept|x-github-api-version)\s*:/i.test(header))return false;
 return true;
}
export function isCanonicalCliRead(executable,argv){
 if(!Array.isArray(argv)||argv.length>256)return false;
 if(executable==='gh')return githubRead(argv);
 if(executable==='vercel'){
  const p=parse(argv,vercelLogs);
  if(!p||p.words[0]!=='logs'||p.words.length>2)return false;
  if(p.words[1]&&!['runtime','requests'].includes(p.words[1])&&!/^(?:https?:\/\/\S+|dpl_[\w-]+|[\w-]+(?:\.[\w-]+)+\/?)$/.test(p.words[1]))return false;
  return (p.flags.get('format')??[]).every(value=>value==='json');
 }
 if(executable==='supabase'){
  const p=parse(argv,supabaseLint),local=p?.flags.get('local');
  return Boolean(p&&p.words.length===2&&p.words[0]==='db'&&p.words[1]==='lint'&&local?.length===1&&local[0]===true);
 }
 return false;
}
