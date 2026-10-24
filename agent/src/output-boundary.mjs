import {createHash,randomUUID} from 'node:crypto';
import {parse} from 'acorn';
// Output-side protection is separate from audit input redaction. This handles
// recognized secrets and explicit secret fields; it is not a proof against
// arbitrary encoded exfiltration by unrestricted owner-authorized host code.
const patterns=[
 /\b(?:sk_(?:live|test)_|sb_secret_|sk-proj-|sk-ant-)[A-Za-z0-9_-]{12,}\b/g,
 /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
 /\bAKIA[0-9A-Z]{16}\b/g,
 /\bxox[baprs]-[A-Za-z0-9-]{18,}\b/g,
 /\b(?:Authorization|Cookie|Set-Cookie)\s*:\s*[^\r\n]+/gi,
 /\bBearer\s+[A-Za-z0-9._~+\/-]{8,}=*/gi,
 /\b(?:postgres(?:ql)?|mysql|redis|mongodb(?:\+srv)?):\/\/[^\s"'<>:@]+:[^\s"'<>@]+@[^\s"'<>]+/gi,
 /\beyJ[A-Za-z0-9_-]{12,}\.eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\b/g,
 /-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----[\s\S]*?(?:-----END (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----|$)/g,
 /["']?\b(?:password|passwd|token|secret|access[_-]?token|refresh[_-]?token|api[_-]?key|client[_-]?secret|recovery[_-]?codes?)["']?\s*[=:]\s*["']?[^\s"'<>;,}\]]{8,}/gi
];
const secretKey=/^(?:password|passwd|token|secret|authorization|cookie|set[_-]?cookie|access[_-]?token|refresh[_-]?token|api[_-]?key|client[_-]?secret|private[_-]?key|recovery[_-]?codes?|database[_-]?url|connection[_-]?string)$/i;
export function redactText(text){let out=String(text);for(const p of patterns)out=out.replace(p,'[REDACTED]');return out;}
export function publicOutput(value,depth=0,sourceReader,changes){
 if(depth>40){changes?.add('OUTPUT_DEPTH_LIMIT');return '[OUTPUT_DEPTH_LIMIT]';}
 if(typeof value==='string'){const clean=redactText(value);if(clean!==value)changes?.add('SECRET_REDACTION');return clean;}
 if(Array.isArray(value))return value.map(v=>publicOutput(v,depth+1,sourceReader,changes));
 if(value&&typeof value==='object'){
  const clean={};for(const [k,v]of Object.entries(value)){
   let result;if(secretKey.test(k)){result='[REDACTED]';if(result!==v)changes?.add('SECRET_REDACTION');}
   else if(sourceReader&&['content','text'].includes(k)&&typeof v==='string'){result=sourceReader(v,value.path);if(result!==v)changes?.add('SECRET_REDACTION');}
   else result=publicOutput(v,depth+1,sourceReader,changes);
   Object.defineProperty(clean,k,{value:result,enumerable:true});
  }return clean;
 }
 return value;
}
const digest=text=>createHash('sha256').update(text,'utf8').digest('hex');
// Parse only complete JavaScript. Shield the credential *key*, never a value,
// when its RHS is provably reference syntax. All recognized token patterns and
// comments still pass through the normal filter. Incomplete/other languages
// use the conservative filter and explicitly report any transformation.
function cookieSyntax(value){
 if(value===''||value==='/')return true;
 const [first,...attributes]=value.split(';');
 return (first.trim()===''||/^[\w-]+=$/.test(first.trim()))&&attributes.every(part=>/^(?:HttpOnly|Secure|SameSite=(?:Lax|Strict|None)|Path=\/?|Max-Age=\d+)$/i.test(part.trim()));
}
function reference(node,cookie=false){
 if(!node)return false;
 if(node.type==='Identifier')return true;
 if(node.type==='Literal')return node.value===null||node.value===''||['number','boolean'].includes(typeof node.value)||cookie&&typeof node.value==='string'&&cookieSyntax(node.value);
 if(node.type==='ChainExpression')return reference(node.expression,cookie);
 if(node.type==='MemberExpression')return reference(node.object,cookie)&&(!node.computed||node.property.type==='Literal'&&typeof node.property.value==='string');
 if(node.type==='LogicalExpression')return reference(node.left,cookie)&&reference(node.right,cookie);
 if(node.type==='ArrowFunctionExpression')return reference(node.body,cookie);
 if(node.type==='CallExpression'){
  if(!reference(node.callee,cookie))return false;
  const method=node.callee.type==='MemberExpression'&&!node.callee.computed?node.callee.property.name:null;
  return node.arguments.every(arg=>reference(arg,cookie)||arg.type==='Literal'&&typeof arg.value==='string'&&(['split','join'].includes(method)&&/^[;,:/.\s-]{0,4}$/.test(arg.value)||method==='startsWith'&&/^[\w-]+=$/.test(arg.value)));
 }
 if(cookie&&node.type==='BinaryExpression'&&node.operator==='+')return reference(node.left,true)&&reference(node.right,true);
 if(cookie&&node.type==='ConditionalExpression'){
  const test=node.test,condition=test.type==='BinaryExpression'&&['===','==','!==','!='].includes(test.operator)&&reference(test.left)&&test.right.type==='Literal'&&['http','https'].includes(test.right.value);
  return condition&&reference(node.consequent,true)&&reference(node.alternate,true);
 }
 return false;
}
function sourceText(text,path){
 if(!/\.[cm]?js$/i.test(path??'')||text.length>262144)return redactText(text);
 let tree;try{tree=parse(text,{ecmaVersion:'latest',sourceType:'module'});}catch{return redactText(text);}
 const patches=[],restore=new Map(),pending=[tree],prefix='PCREF'+randomUUID().replaceAll('-','');let count=0;
 while(pending.length){
  const n=pending.pop();if(++count>50000)return redactText(text);
  let key,value;
  if(n.type==='Property'&&n.kind==='init'&&!n.method){key=n.key;value=n.value;}
  else if(n.type==='VariableDeclarator'){key=n.id;value=n.init;}
  else if(n.type==='AssignmentExpression'){key=n.left.type==='MemberExpression'?n.left.property:n.left;value=n.right;}
  const name=key?.type==='Identifier'?key.name:key?.type==='Literal'?key.value:null;
  if(typeof name==='string'&&secretKey.test(name)){
   if(reference(value,/^(?:cookie|set[_-]?cookie)$/i.test(name))){
    const marker=prefix+restore.size+'END';restore.set(marker,text.slice(key.start,key.end));patches.push({start:key.start,end:key.end,text:marker});
   }else if(value){
    const literals=[value];while(literals.length){const v=literals.pop();if(v.type==='Literal'&&typeof v.value==='string'&&v.value){patches.push({start:v.start,end:v.end,text:'"[REDACTED]"'});continue;}for(const x of Object.values(v))if(Array.isArray(x))literals.push(...x.filter(x=>x?.type));else if(x?.type)literals.push(x);}
   }
  }
  for(const x of Object.values(n))if(Array.isArray(x))pending.push(...x.filter(x=>x?.type));else if(x?.type)pending.push(x);
 }
 let out='',at=0;for(const p of patches.sort((a,b)=>a.start-b.start||b.end-a.end)){if(p.start<at)continue;out+=text.slice(at,p.start)+p.text;at=p.end;}out+=text.slice(at);out=redactText(out);
 for(const [marker,key]of restore)out=out.replaceAll(marker,key);return out;
}
function textIntegrity(clean,input){
 if(!clean||typeof clean!=='object'||!input||typeof input!=='object')return clean;
 const result={...clean};
 for(const key of ['content','text'])if(typeof input[key]==='string'&&typeof clean[key]==='string'){
  const changed=input.outputTransformed===true||clean[key]!==input[key];result.returnedTextSha256=digest(clean[key]);result.returnedTextEncoding='utf8';result.outputTransformed=changed;result.outputTransformations=changed?['SECRET_REDACTION']:[];
 }
 if(Array.isArray(input.files)&&Array.isArray(clean.files))result.files=clean.files.map((f,i)=>textIntegrity(f,input.files[i]));
 return result;
}
// Project this tool's typed control metadata without exempting secret fields
// from generic redaction. The native password flag never contains a value.
export function publicToolOutput(tool,value){
 if(tool==='ui.snapshot'&&value&&Array.isArray(value.elements))value={...value,elements:value.elements.map(element=>{
  if(!element||typeof element!=='object'||Array.isArray(element))return element;
  const {password,...rest}=element;delete rest.secureInput;
  return {...rest,...(typeof password==='boolean'?{secureInput:password}:{})};
 })};
 const fileRead=['filesystem.read','filesystem.read_multiple'].includes(tool),changes=new Set();let clean=publicOutput(value,0,fileRead?sourceText:undefined,changes);
 if(fileRead)clean=textIntegrity(clean,value);
 if(changes.size&&clean&&typeof clean==='object'&&!Array.isArray(clean))return {...clean,outputTransformed:true,outputTransformations:[...changes]};
 return clean;
}
// Transports repeat filtering without re-projecting native secure-input flags.
// File text must keep the SAME syntax-aware boundary and returned-text digest
// through runtime -> worker -> MCP; a generic second pass corrupts source again.
export function publicTransportOutput(tool,value){
 if(['filesystem.read','filesystem.read_multiple'].includes(tool))return publicToolOutput(tool,value);
 const changes=new Set(),clean=publicOutput(value,0,undefined,changes);return changes.size&&clean&&typeof clean==='object'&&!Array.isArray(clean)?{...clean,outputTransformed:true,outputTransformations:[...changes]}:clean;
}
