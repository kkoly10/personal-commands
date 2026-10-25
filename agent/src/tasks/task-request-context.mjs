import * as z from 'zod/v4';
import {createHash} from 'node:crypto';

// This is task context, NOT a credential, permission override or owner proof.
// Identity still comes exclusively from the existing authenticated transport.
// The caller records the user's existing instruction; there is no approve API.
export const taskRequestContextSchema=z.strictObject({
  requestId:z.string().min(8).max(128).regex(/^[a-zA-Z0-9][a-zA-Z0-9:_.-]*$/),
  instruction:z.string().trim().min(1).max(4000),
  channel:z.enum(['chat','web'])
});
const receiptSchema=z.strictObject({
  version:z.literal(1),requestId:z.string().min(8).max(128).regex(/^[a-zA-Z0-9][a-zA-Z0-9:_.-]*$/),
  instructionSha256:z.string().regex(/^[a-f0-9]{64}$/),
  channel:z.enum(['chat','web'])
});
export const taskConsentContract=Object.freeze({
  basis:'EXISTING_CLIENT_AUTHORIZATION',scope:'REQUESTED_TASK',
  separateApprovalAction:false,perStepConfirmation:false,
  changesExecutionPermissions:false
});
export function taskRequestReceipt(input){
  if(input===undefined)return undefined;
  const parsed=taskRequestContextSchema.parse(input);
  return {version:1,requestId:parsed.requestId,
    instructionSha256:createHash('sha256').update(parsed.instruction,'utf8').digest('hex'),
    channel:parsed.channel};
}
export function validTaskRequestReceipt(receipt){return receiptSchema.safeParse(receipt).success;}
export function sameTaskRequestReceipt(a,b){
  return validTaskRequestReceipt(a)&&validTaskRequestReceipt(b)&&
    a.requestId===b.requestId&&a.channel===b.channel&&a.instructionSha256===b.instructionSha256;
}
