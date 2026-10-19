import {AgentError} from '../errors.mjs';
export function replaceExactlyOnce(source,needle,replacement,code='SOURCE_OVERLAY_TARGET_CHANGED'){
 if(typeof needle!=='string'||!needle||source.split(needle).length!==2)throw new AgentError('The expected source integration point changed.',code);
 // A replacement string interprets $&, $`, $' and $$. Generated code and
 // JSON-schema patterns must be inserted literally.
 return source.replace(needle,()=>replacement);
}
