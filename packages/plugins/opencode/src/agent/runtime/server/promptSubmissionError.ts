import { isPluginError } from '@happier-dev/plugin-sdk';
import type { ManagedServiceErrorCode } from '@happier-dev/plugin-sdk/managed-services';

import { OpenCodeServerHttpError } from './openCodeServerClient.js';

import { projectSessionRuntimeFailureCause } from '@happier-dev/plugin-sdk/sessions';

export class OpenCodePromptTurnRetiredBeforeDispatchError extends Error {
  readonly code = 'opencode_prompt_turn_retired_before_dispatch';

  constructor() {
    super('OpenCode prompt turn was cancelled before prompt submission');
    this.name = 'OpenCodePromptTurnRetiredBeforeDispatchError';
  }
}

/** Native dispatch may have committed input without a usable identity receipt. */
export class OpenCodePromptIdentityUnresolvedError extends Error {
  readonly code = 'opencode_prompt_identity_unresolved';
  readonly failureCause?: ReturnType<typeof projectSessionRuntimeFailureCause>;

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'OpenCodePromptIdentityUnresolvedError';
    if (options?.cause !== undefined) {
      const failureCause = projectSessionRuntimeFailureCause(options.cause, 'turn_start', 'agent.turn');
      if (failureCause) {
        const { providerErrorMessage: _privateMessage, ...safeCause } = failureCause;
        this.failureCause = safeCause;
      }
    }
  }
}

/** The message itself was refused, by OpenCode or as too large to send: sent unchanged, it is refused again. */
export function isOpenCodeInputRefusal(error: unknown): boolean {
  if (error instanceof OpenCodeServerHttpError) return error.status === 400 || error.status === 413 || error.status === 422;
  return isPluginError(error)
    && error.code === ('plugin_managed_service_request_too_large' satisfies ManagedServiceErrorCode);
}
