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
export function publicOutput(value,depth=0){
 if(depth>40)return '[OUTPUT_DEPTH_LIMIT]';
 if(typeof value==='string')return redactText(value);
 if(Array.isArray(value))return value.map(v=>publicOutput(v,depth+1));
 if(value&&typeof value==='object'){
  const clean={};for(const [k,v]of Object.entries(value))Object.defineProperty(clean,k,{value:secretKey.test(k)?'[REDACTED]':publicOutput(v,depth+1),enumerable:true});return clean;
 }
 return value;
}
// Project this tool's typed control metadata without exempting secret fields
// from generic redaction. The native password flag never contains a value.
export function publicToolOutput(tool,value){
 if(tool==='ui.snapshot'&&value&&Array.isArray(value.elements))value={...value,elements:value.elements.map(element=>{
  if(!element||typeof element!=='object'||Array.isArray(element))return element;
  const {password,...rest}=element;delete rest.secureInput;
  return {...rest,...(typeof password==='boolean'?{secureInput:password}:{})};
 })};
 return publicOutput(value);
}
