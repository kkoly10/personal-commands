// Output-side protection is separate from audit input redaction. This handles
// recognized secrets and explicit secret fields; it is not a proof against
// arbitrary encoded exfiltration by unrestricted owner-authorized host code.
const patterns=[
 /\b(?:sk_(?:live|test)_|sb_secret_|sk-proj-|sk-ant-)[A-Za-z0-9_-]{12,}\b/g,
 /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
 /\bAKIA[0-9A-Z]{16}\b/g,
 /\bxox[baprs]-[A-Za-z0-9-]{18,}\b/g,
 /\b(?:postgres(?:ql)?|mysql|redis|mongodb(?:\+srv)?):\/\/[^\s"'<>:@]+:[^\s"'<>@]+@[^\s"'<>]+/gi,
 /\beyJ[A-Za-z0-9_-]{12,}\.eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\b/g,
 /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\S]*?(?:-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|$)/g,
 /["']?\b(?:password|passwd|access[_-]?token|refresh[_-]?token|api[_-]?key|client[_-]?secret|recovery[_-]?codes?)["']?\s*[=:]\s*["']?[^\s"'<>;,}\]]{8,}/gi
];
const secretKey=/^(?:password|passwd|accessToken|access_token|refreshToken|refresh_token|apiKey|api_key|clientSecret|client_secret|privateKey|private_key|recovery_?codes?|database_?url|connection_?string)$/i;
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
