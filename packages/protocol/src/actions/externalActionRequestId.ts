import { z } from '../zodRuntimePolicy.js';
import { lazyZodSchema } from '../lazyZodSchema.js';
import { maxCodeUnits } from '../strings/maxCodeUnits.js';
import { EXTERNAL_ACTION_ACTION_ID_MAX_LENGTH, EXTERNAL_ACTION_REQUEST_ID_MAX_LENGTH_V1 } from './externalActionLimits.js';

export const ExternalActionRequestIdV1Schema = lazyZodSchema(() => z.string().check(
  z.minLength(1),
  maxCodeUnits(EXTERNAL_ACTION_REQUEST_ID_MAX_LENGTH_V1),
  z.refine(value => value.trim() === value, 'requestId must not have outer whitespace'),
));

/**
 * The public path segment is an opaque identifier to the server relay. Its
 * finite scalar bound matches the other external Action identity fields while
 * admission remains exclusively with the target daemon's Action registry.
 */
export const ExternalActionActionIdV1Schema = lazyZodSchema(() => z.string().check(z.minLength(1), maxCodeUnits(EXTERNAL_ACTION_ACTION_ID_MAX_LENGTH), z.refine((value) => value.trim() === value, 'actionId must not have outer whitespace')));
export type ExternalActionActionIdV1 = z.infer<typeof ExternalActionActionIdV1Schema>;
