// Windows uninstall registry values can contain NUL or a lone UTF-16 surrogate.
// PowerShell serializes those values, but the cloud's PostgreSQL JSONB receipt
// cannot store them. Repair only the four app.inventory text fields, and mark
// each loss rather than silently changing an installed application's identity.
const textFields=['name','version','publisher','installLocation'];
const incompatible=/\u0000|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

function normalizeValue(value){
 if(typeof value==='string'){
  const normalized=value.replace(incompatible,'\uFFFD');
  return {value:normalized,changed:normalized!==value};
 }
 // Registry multi-string values are arrays. Keep their shape and valid items.
 if(Array.isArray(value)){
  let changed=false;
  const items=value.map(item=>{const result=normalizeValue(item);changed||=result.changed;return result.value;});
  return {value:changed?items:value,changed};
 }
 return {value,changed:false};
}

export function normalizeWindowsInventory(result){
 if(!result||!Array.isArray(result.apps))return result;
 let affectedApps=0;
 const apps=result.apps.map(app=>{
  if(!app||typeof app!=='object'||Array.isArray(app))return app;
  const normalized={...app},fields=[];
  for(const field of textFields){
   const item=normalizeValue(app[field]);
   if(item.changed){normalized[field]=item.value;fields.push(field);}
  }
  if(!fields.length)return app;
  affectedApps++;
  normalized.textNormalization={fields,replacement:'U+FFFD'};
  return normalized;
 });
 return affectedApps?{...result,apps,inventoryTextNormalization:{affectedApps,replacement:'U+FFFD'}}:result;
}
