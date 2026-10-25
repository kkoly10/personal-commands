import * as z from 'zod/v4';
import {taskRequestContextSchema} from './task-request-context.mjs';
const args=z.record(z.string(),z.unknown());
const expectation=z.strictObject({path:z.array(z.union([z.string().min(1).max(200),z.number().int().nonnegative()])).min(1).max(20),equals:z.union([z.string().max(100000),z.number().finite(),z.boolean(),z.null()])});
export const taskSchema=z.strictObject({operationId:z.string().min(8).max(128),requestContext:taskRequestContextSchema.optional(),steps:z.array(z.strictObject({tool:z.string(),args})).min(1).max(100),completionChecks:z.array(z.strictObject({tool:z.string(),args,expect:z.array(expectation).min(1).max(20)})).min(1).max(20).optional()});
export function expectationsMatch(value,expectations){return expectations.every(e=>{let current=value;for(const part of e.path){if(current===null||typeof current!=='object'||!Object.hasOwn(current,part))return false;current=current[part];}return current===e.equals;});}
