import fs from 'node:fs';
import * as z from 'zod/v4';
import {AgentError} from '../errors.mjs';
const schema=JSON.parse(fs.readFileSync(new URL('../../protocol/session.schema.json',import.meta.url),'utf8'));
const validator=z.fromJSONSchema(schema);
export function validateWireSession(value){const r=validator.safeParse(value);if(!r.success)throw new AgentError('Remote session message is incompatible with protocol version 1.','REMOTE_PROTOCOL_INVALID');return Object.freeze(r.data);}
export function sessionToWire(session,{deviceId,privacyEpoch=0}={}){
 return validateWireSession({protocol_version:1,session_id:session.sessionId,mode:session.mode,
   control_owner:session.controlOwner,lease_epoch:session.leaseEpoch,privacy_epoch:privacyEpoch,
   human_scopes:[...session.humanScopes],ai_scopes:[...session.aiScopes],created_at:session.createdAt,expires_at:session.expiresAt,
   ...(deviceId?{device_id:deviceId}:{})});
}
