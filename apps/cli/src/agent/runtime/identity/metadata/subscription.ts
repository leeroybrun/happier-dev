import { isDeepStrictEqual } from 'node:util';

import { readNonBlankOpaqueIdentifier } from '@happier-dev/protocol/strings/opaqueIdentifier';

import type { ApiSessionClient } from '@/api/session/sessionClient';
import type { Metadata } from '@/api/types';
import type { DaemonOpenIdentityPublication } from '@/agent/runtime/session/loop/factoryResult';
import type { RuntimeTurnOperations, RuntimeTurnMessageHandler } from '@happier-dev/agent-session-host/runtimeTurnOperations';
import type { SessionStateSyncEngine } from '@happier-dev/agents';
import { SessionCapabilityAgentFactsV1Schema, type CapabilityApplyTimingInputV1 } from '@happier-dev/protocol/reach/capabilityApplyTimingV1';
import type { RuntimeDescriptorV1, SessionRuntimeIssueV1 } from '@happier-dev/protocol';
import { logger } from '@/ui/logger';

import { applySessionOwnerRuntimeFacts, readRuntimeCapabilitiesFact, SessionOwnerRuntimeFactsSchema, type PublishSessionOwnerRuntimeFacts, type SessionOwnerRuntimeFacts } from './ownerRuntimeFacts';

export function createNativeSessionIdentityPublicationError(message: string): Error {
  const failureCause = {
    code: 'native_agent_identity_publication_unavailable',
    phase: 'client_start',
    failureReason: 'unknown',
  } satisfies NonNullable<SessionRuntimeIssueV1['failureCause']>;
  return Object.assign(new Error(message), { code: failureCause.code, failureCause });
}

/** One native Session id and the outcome of the single write that persists it. */
export type NativeSessionIdentityPublication = Readonly<{
  providerSessionId: string;
  result: Promise<Readonly<{ ok: boolean }>>;
}>;

/** The id Home already holds is durable until this runner publishes a different one. */
export function isSavedNativeSessionIdentity(input: Readonly<{
  requested: string | null;
  saved: string | null;
  published: string | null;
}>): boolean {
  return input.requested !== null && input.requested === input.saved
    && (input.published === null || input.published === input.requested);
}

export function subscribeSessionRuntimePublicationToMetadata(params: Readonly<{
  session: Pick<ApiSessionClient, 'sessionId' | 'updateMetadata'> & Partial<Pick<ApiSessionClient, 'subscribeToHomeSaving'>>;
  sessionState: Pick<SessionStateSyncEngine, 'writeHappierField'>;
  runtime: Pick<RuntimeTurnOperations, 'readSessionIdentity' | 'describeExternalTranscriptSource' | 'subscribeRuntimeIdentityPublication'>;
  providerSessionMetadataKey?: string | null;
  /** Whether the host can open and update the Account-owner tuple. */
  publishOwnerMetadata?: boolean;
  daemonOpenIdentityPublication?: DaemonOpenIdentityPublication;
  /** Protected Create: the identity the daemon was asked to persist, with its own outcome. */
  readDaemonIdentityPublication?: () => NativeSessionIdentityPublication | null;
  /** The native id this Session was opened with, never one the Agent or a follow names. */
  readSavedProviderSessionId?: () => string | null;
  publishOwnerRuntimeFacts?: PublishSessionOwnerRuntimeFacts;
  /** The address the Agent gives for its own conversation, whoever may record it. */
  observeOwnConversation?: (address: Readonly<{ providerSessionId: string;
    source: NonNullable<ReturnType<NonNullable<RuntimeTurnOperations['describeExternalTranscriptSource']>>> }>) => void;
  capabilitySelection?: CapabilityApplyTimingInputV1['agent'];
  resolveCapabilitySelectionForDescriptor?: (descriptor: RuntimeDescriptorV1) => Promise<CapabilityApplyTimingInputV1['agent']>;
}>): (() => void) & Readonly<{
  observeRuntimeEvent: RuntimeTurnMessageHandler;
  /** null waits for the opening Agent's first identity. A supplied identity must match exactly. */
  waitForProviderSessionIdPublication(providerSessionId: string | null, signal: AbortSignal): Promise<void>;
}> {
  type PublishedNativeIdentity = Readonly<{
    providerSessionId: string;
    nativeSessionLogPath: string | null;
    nativeExternalTranscriptSource: ReturnType<NonNullable<RuntimeTurnOperations['describeExternalTranscriptSource']>>;
  }>;
  let lastPublishedNativeIdentity: PublishedNativeIdentity | null = null;
  // A failed write rolls back to the last acknowledged value, never to an unacknowledged earlier attempt.
  let acknowledgedNativeIdentity: PublishedNativeIdentity | null = null;
  let nativeIdentityPublication: NativeSessionIdentityPublication | null = null;
  // An identity Home could not be reached for is written again on the next connection.
  let writeNativeIdentityAgain: (() => void) | undefined;
  let unsubscribeHomeSaving: (() => void) | undefined;
  let nextNativeIdentityPublication: Promise<string> | undefined;
  let resolveNextNativeIdentityPublication: ((providerSessionId: string) => void) | undefined;
  let publicationLifetime: AbortController | undefined;
  let runtimeEnded = false;
  let lastPublishedDescriptor: unknown = undefined;
  let acknowledgedDescriptor: unknown = undefined;
  let lastPublishedCapabilities: unknown = undefined;
  let lastPublishedFacets: unknown = undefined;
  let capabilitySelection = params.capabilitySelection;
  const publishOwnerMetadata = params.publishOwnerMetadata !== false && !params.daemonOpenIdentityPublication;
  let disposed = false;
  const canPublishRuntimeFacts = publishOwnerMetadata || params.publishOwnerRuntimeFacts !== undefined;
  let startupFacts: SessionOwnerRuntimeFacts = {};
  let replayingStartup = true;
  let daemonPublication = Promise.resolve();
  const commitPublication = (facts: SessionOwnerRuntimeFacts, fact: string): void => {
    const unavailable = () => logger.warn('[RuntimePublication] Owner metadata publication unavailable', { fact });
    const publishToDaemon = params.publishOwnerRuntimeFacts;
    if (publishToDaemon) {
      daemonPublication = daemonPublication.then(async () => {
        if (!disposed) await publishToDaemon(facts);
      }).catch(unavailable);
    } else {
      void params.session.updateMetadata(metadata => applySessionOwnerRuntimeFacts(metadata, facts)).catch(unavailable);
    }
  };
  const publishMetadata = (facts: SessionOwnerRuntimeFacts, fact: string): void => {
    if (replayingStartup) startupFacts = { ...startupFacts, ...facts };
    else commitPublication(facts, fact);
  };
  const publishCapabilitySelection = (): void => {
    if (!capabilitySelection || !canPublishRuntimeFacts || disposed) return;
    publishMetadata({ capabilitySelection: SessionCapabilityAgentFactsV1Schema.parse(capabilitySelection) }, 'capabilitySelection');
  };
  publishCapabilitySelection();

  const observeNativeIdentityPublication = (publication: NativeSessionIdentityPublication): void => {
    nativeIdentityPublication = publication;
    resolveNextNativeIdentityPublication?.(publication.providerSessionId);
    resolveNextNativeIdentityPublication = undefined;
    nextNativeIdentityPublication = undefined;
  };

  const publishProviderSessionId = (
    rawProviderSessionId: unknown,
    rawNativeSessionLogPath?: unknown,
  ): void => {
    const publication = params.readDaemonIdentityPublication?.();
    const announced = readNonBlankOpaqueIdentifier(rawProviderSessionId);
    if (announced !== null && params.observeOwnConversation) {
      const source = params.runtime.describeExternalTranscriptSource?.({ providerSessionId: announced,
        nativeSessionLogPath: (typeof rawNativeSessionLogPath === 'string' && rawNativeSessionLogPath.trim()) || null });
      if (source) params.observeOwnConversation({ providerSessionId: announced, source });
    }
    // A resumed conversation that went on under a new id is the daemon's write too.
    if (params.daemonOpenIdentityPublication === 'create' || (publication && publication.providerSessionId === announced)) {
      // The daemon is the only writer. The wait consumes that write's outcome.
      // The daemon persisted only the opening id. A newer one retires it and is not saved.
      if (publication) observeNativeIdentityPublication(announced === null || announced === publication.providerSessionId
        ? publication : { providerSessionId: announced, result: Promise.resolve({ ok: false }) });
      return;
    }
    // An Agent with no catalog-declared flat `<vendor>SessionId` slot — every
    // external, manifest-contributed Agent — still publishes its native id
    // through the documented `provider-session-id` channel. Dropping the write
    // for want of a bundled key is what made an external Agent's Session
    // unresumable; the session-state binding owns where the id lands.
    const metadataKey = typeof params.providerSessionMetadataKey === 'string'
      && params.providerSessionMetadataKey.trim().length > 0
      ? params.providerSessionMetadataKey.trim()
      : null;
    // The Agent minted this id; Happier stores it and hands it straight back.
    // Presence is the only judgement made here -- the bytes are identity.
    const providerSessionId = readNonBlankOpaqueIdentifier(rawProviderSessionId);
    if (providerSessionId === null) {
      return;
    }
    const nativeSessionLogPath = (typeof rawNativeSessionLogPath === 'string' && rawNativeSessionLogPath.trim()) || null;
    const previousNativeIdentity = lastPublishedNativeIdentity;
    const observedSource = publishOwnerMetadata
      ? params.runtime.describeExternalTranscriptSource?.({ providerSessionId, nativeSessionLogPath }) : undefined;
    const retractsSource = publishOwnerMetadata && nativeSessionLogPath === null
      && previousNativeIdentity?.providerSessionId === providerSessionId
      && (previousNativeIdentity.nativeExternalTranscriptSource === null
        || (previousNativeIdentity.nativeSessionLogPath !== null && previousNativeIdentity.nativeExternalTranscriptSource !== undefined));
    const nativeExternalTranscriptSource = observedSource === undefined && retractsSource ? null : observedSource;
    const nativeIdentityKey = { providerSessionId, nativeSessionLogPath, nativeExternalTranscriptSource };
    if (isDeepStrictEqual(lastPublishedNativeIdentity, nativeIdentityKey)) return;
    lastPublishedNativeIdentity = nativeIdentityKey;
    writeNativeIdentityAgain = undefined;
    const rollBack = (homeUnavailable: boolean): void => {
      if (lastPublishedNativeIdentity !== nativeIdentityKey) return;
      lastPublishedNativeIdentity = acknowledgedNativeIdentity;
      if (!homeUnavailable || disposed) return;
      writeNativeIdentityAgain = () => publishProviderSessionId(rawProviderSessionId, rawNativeSessionLogPath);
      unsubscribeHomeSaving ??= params.session.subscribeToHomeSaving?.(() => { writeNativeIdentityAgain?.(); });
    };
    const result = params.sessionState.writeHappierField({
      sessionId: params.session.sessionId,
      fieldId: 'identity.providerSessionId',
      value: {
        metadataKey,
        value: providerSessionId,
        nativeSessionLogPath,
        ...(nativeExternalTranscriptSource === undefined ? {} : { nativeExternalTranscriptSource }),
      },
      reason: 'reconciliation',
      metadataReason: 'runtime-provider-session-id',
      mirrorToProvider: false,
    }).then(result => {
      if (result.ok) acknowledgedNativeIdentity = nativeIdentityKey;
      else rollBack(result.reason === 'unknown_error');
      return result;
    }, () => {
      rollBack(true);
      return { ok: false };
    });
    observeNativeIdentityPublication({ providerSessionId, result });
  };

  // The Session lifecycle feeds this observer from its canonical event watch.
  const observeRuntimeEvent: RuntimeTurnMessageHandler = (message) => {
    if (disposed) return;
    if (message.kind === 'runtime-ended') {
      runtimeEnded = true;
      publicationLifetime?.abort(createNativeSessionIdentityPublicationError('Agent ended before native Session identity publication completed'));
    }
    if (message.kind === 'provider-session-id') {
      publishProviderSessionId(
        message.providerSessionId,
        'nativeSessionLogPath' in message ? message.nativeSessionLogPath : null,
      );
    }
  };

  const unsubscribeIdentityPublication = params.runtime.subscribeRuntimeIdentityPublication?.(
    (publication) => {
      if (publication.fact === 'runtimeDescriptor') {
        if (params.daemonOpenIdentityPublication) return;
        const nextDescriptor = publication.value;
        if (isDeepStrictEqual(lastPublishedDescriptor, nextDescriptor)) {
          return;
        }
        lastPublishedDescriptor = nextDescriptor;
        if (params.resolveCapabilitySelectionForDescriptor) {
          void params.resolveCapabilitySelectionForDescriptor(nextDescriptor).then(facts => {
            if (disposed || !isDeepStrictEqual(lastPublishedDescriptor, nextDescriptor)) return;
            capabilitySelection = SessionCapabilityAgentFactsV1Schema.parse(facts);
            publishCapabilitySelection();
          }).catch(() => {
            if (disposed || !isDeepStrictEqual(lastPublishedDescriptor, nextDescriptor) || !capabilitySelection) return;
            capabilitySelection = { ...capabilitySelection, vendorResume: 'unsupported' };
            publishCapabilitySelection();
          });
        }
        void params.sessionState.writeHappierField({
          sessionId: params.session.sessionId,
          fieldId: 'identity.runtimeDescriptor',
          value: nextDescriptor,
          reason: 'reconciliation',
          metadataReason: 'runtime-identity-publication',
        }).then((result) => {
          if (result.ok) acknowledgedDescriptor = nextDescriptor;
          else if (isDeepStrictEqual(lastPublishedDescriptor, nextDescriptor)) {
            lastPublishedDescriptor = acknowledgedDescriptor;
          }
        }).catch(() => {
          if (isDeepStrictEqual(lastPublishedDescriptor, nextDescriptor)) {
            lastPublishedDescriptor = acknowledgedDescriptor;
          }
        });
        return;
      }

      if (publication.fact === 'runtimeCapabilities') {
        if (!canPublishRuntimeFacts) return;
        const nextCapabilities = readRuntimeCapabilitiesFact(publication.value, capabilitySelection);
        if (nextCapabilities === undefined || isDeepStrictEqual(lastPublishedCapabilities, nextCapabilities)) return;
        lastPublishedCapabilities = nextCapabilities;
        publishMetadata({ agentRuntimeCapabilitiesV1: nextCapabilities }, 'runtimeCapabilities');
        return;
      }

      const nextFacets = publication.value;
      if (!canPublishRuntimeFacts) return;
      if (isDeepStrictEqual(lastPublishedFacets, nextFacets)) {
        return;
      }
      const facts = SessionOwnerRuntimeFactsSchema.shape.agentRuntimeFacetsV1.safeParse(nextFacets ?? null);
      if (!facts.success) return;
      lastPublishedFacets = nextFacets;
      publishMetadata({ agentRuntimeFacetsV1: facts.data }, 'runtimeFacets');
    },
  );

  try {
    publishProviderSessionId(params.runtime.readSessionIdentity().sessionId);
  } catch {
    // A later runtime event can still publish identity after cold-read failure.
  }

  // The host hub replays its current capability and facet snapshots synchronously
  // on subscription. Commit those facts together before allowing live updates.
  replayingStartup = false;
  if (Object.keys(startupFacts).length > 0) {
    commitPublication(startupFacts, 'startup');
  }

  const unsubscribe = () => {
    disposed = true;
    publicationLifetime?.abort(createNativeSessionIdentityPublicationError('Native Session identity publisher retired'));
    unsubscribeIdentityPublication?.();
    unsubscribeHomeSaving?.();
  };
  return Object.assign(unsubscribe, {
    observeRuntimeEvent,
    async waitForProviderSessionIdPublication(providerSessionId: string | null, signal: AbortSignal): Promise<void> {
      signal.throwIfAborted();
      const unavailable = () => createNativeSessionIdentityPublicationError('Native Session identity publication is unavailable');
      if (disposed) throw unavailable();
      const readSavedId = () => params.readSavedProviderSessionId?.() ?? null;
      // A reopened Agent can follow its saved conversation before it announces the id.
      if (!nativeIdentityPublication && providerSessionId !== null) {
        const saved = readSavedId();
        if (isSavedNativeSessionIdentity({ requested: providerSessionId, saved, published: null })) return;
        if (saved !== null || params.daemonOpenIdentityPublication === 'create') throw unavailable();
      }
      if (runtimeEnded) throw unavailable();
      publicationLifetime ??= new AbortController();
      signal = AbortSignal.any([signal, publicationLifetime.signal]);
      let onAbort: (() => void) | undefined;
      const aborted = new Promise<never>((_resolve, reject) => {
        onAbort = () => reject(signal.reason);
        signal.addEventListener('abort', onAbort, { once: true });
        if (signal.aborted) onAbort();
      });
      const waitForNextPublication = () => Promise.race([
        nextNativeIdentityPublication ??= new Promise<string>(resolve => { resolveNextNativeIdentityPublication = resolve; }),
        aborted,
      ]);
      try {
        // A follow can reach us before the lifecycle has delivered the Agent's opening event.
        const announcedId = nativeIdentityPublication?.providerSessionId ?? await waitForNextPublication();
        signal.throwIfAborted();
        const publishedId = providerSessionId ?? announcedId;
        while (true) {
          const publication = nativeIdentityPublication;
          if (!publication || publication.providerSessionId !== publishedId) throw unavailable();
          const result = await Promise.race([publication.result, aborted]);
          signal.throwIfAborted();
          if (nativeIdentityPublication?.providerSessionId !== publishedId) throw unavailable();
          // Learning the transcript path upgrades this same native identity.
          // Its current write, rather than the earlier path-less write, owns admission.
          if (nativeIdentityPublication !== publication) continue;
          // Repeating the saved id needs no new write; a refused repeat leaves it saved.
          if (result.ok || isSavedNativeSessionIdentity({ requested: providerSessionId,
            saved: readSavedId(), published: publication.providerSessionId })) return;
          if (!writeNativeIdentityAgain || !params.session.subscribeToHomeSaving) {
            throw Object.assign(unavailable(), { cause: result });
          }
          // Home saving already drives the re-publication. Keep this follow attached to its outcome.
          await waitForNextPublication();
          signal.throwIfAborted();
        }
      } finally {
        if (onAbort) signal.removeEventListener('abort', onAbort);
      }
    },
  });
}
