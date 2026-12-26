import { lazyZodSchema } from '../lazyZodSchema.js';
import { z } from '../zodRuntimePolicy.js';

import { readWorkspacePathSpellingV1 } from './readWorkspacePathSpellingV1.js';

export * from './readWorkspacePathSpellingV1.js';

export const WorkspacePathSpellingV1Schema = lazyZodSchema(() => z.string().check(
  z.overwrite(value => readWorkspacePathSpellingV1(value) ?? ''),
  z.minLength(1),
));
