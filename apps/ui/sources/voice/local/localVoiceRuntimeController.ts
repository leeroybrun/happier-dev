import type { VoiceAgentSelectionObserver } from '@/voice/binding/voiceConversationBindingTypes';
import type { prepareLocalVoiceAgentTextTurn } from './localVoiceEngine';
import type { VoiceCurrentUiToolPort } from '@/voice/tools/currentUiContextToolPort';
import type { SessionAddress } from '@/sync/domains/session/sessionAddress';
import type { VoiceHostTextNow } from '@/voice/session/types';
import type { VoiceConversationSelection } from '@/voice/binding/voiceConversationBindingTypes';

type LocalVoiceEngineModule = typeof import('./localVoiceEngine');

let loadedLocalVoiceEngine: LocalVoiceEngineModule | null = null;
let loadingLocalVoiceEngine: Promise<LocalVoiceEngineModule> | null = null;

/** The one engine loader; its synchronous accessors read only the module it loaded. */
export function loadLocalVoiceEngine(): Promise<LocalVoiceEngineModule> {
  if (loadedLocalVoiceEngine) return Promise.resolve(loadedLocalVoiceEngine);
  loadingLocalVoiceEngine ??= import('./localVoiceEngine').then(
    (module) => {
      loadedLocalVoiceEngine = module;
      return module;
    },
    (error) => {
      loadingLocalVoiceEngine = null;
      throw error;
    },
  );
  return loadingLocalVoiceEngine;
}

/** A loaded engine starts the call in the caller's turn, as its static import did; only a cold load defers it. */
function runWithLocalVoiceEngine<T>(run: (engine: LocalVoiceEngineModule) => T): T | Promise<T> {
  return loadedLocalVoiceEngine ? run(loadedLocalVoiceEngine) : loadLocalVoiceEngine().then(run);
}

export type LocalVoiceRuntimeController = Readonly<{
  abortTurn: (sessionId: string, resumeListening?: boolean) => Promise<void>;
  commitInput: (sessionId: string) => Promise<void>;
  prepareForReadAloud: () => Promise<void>;
  isInputEndpointDriven: () => boolean;
  isInputForComposer: () => boolean;
  getInputDeviceLabel: (sessionId: string) => string | undefined;
  announceAgentAssistantText: (sessionId: string, text: string, admit?: () => boolean) => void;
  /** Explicit current-attempt context; synchronized Session updates do not use this seam. */
  appendAgentContextUpdate: (sessionId: string, update: string) => void;
  appendAgentAutomaticUiContextUpdate: (sessionId: string, update: string) => void;
  isAgentActive: (sessionId: string) => boolean;
  readSpokenPictureDestination: (sessionId: string) => string | undefined;
  setMuted: (sessionId: string, muted: boolean) => Promise<void>;
  prepareAgentTextTurn: (params: Readonly<{
    controlSessionId: string;
    text: string;
  }>) => ReturnType<typeof prepareLocalVoiceAgentTextTurn>;
  sendAgentTextUpdate: (sessionId: string, update: string | VoiceHostTextNow, context?: string, admit?: () => boolean) => Promise<void>;
  stopSession: (reason?: 'continued_elsewhere', signal?: AbortSignal) => Promise<void>;
  toggleTurn: (
    sessionId: string,
    currentUiContext?: VoiceCurrentUiToolPort,
    requestedTargetSessionAddress?: SessionAddress | null,
    conversationSelection?: VoiceConversationSelection,
    onConversationSelection?: (selection: VoiceConversationSelection) => void,
    onAgentSelection?: VoiceAgentSelectionObserver,
  ) => Promise<void>;
}>;

export function createLocalVoiceRuntimeController(): LocalVoiceRuntimeController {
  return {
    abortTurn: async (sessionId, resumeListening) => {
      if (!loadedLocalVoiceEngine && !loadingLocalVoiceEngine) return;
      await runWithLocalVoiceEngine((engine) => engine.abortLocalVoiceTurn(sessionId, resumeListening));
    },
    commitInput: async (sessionId) => await runWithLocalVoiceEngine((engine) => engine.commitLocalVoiceInput(sessionId)),
    prepareForReadAloud: async () => await runWithLocalVoiceEngine((engine) => engine.prepareLocalVoiceForReadAloud()),
    isInputEndpointDriven: () => loadedLocalVoiceEngine?.isLocalVoiceInputEndpointDriven() ?? false,
    isInputForComposer: () => loadedLocalVoiceEngine?.isLocalVoiceInputForComposer() ?? false,
    getInputDeviceLabel: (sessionId) => loadedLocalVoiceEngine?.readLocalVoiceInputDeviceLabel(sessionId),
    announceAgentAssistantText: (sessionId, text, admit) => {
      loadedLocalVoiceEngine?.announceLocalVoiceAgentAssistantText(sessionId, text, admit);
    },
    appendAgentContextUpdate: (sessionId, update) => {
      loadedLocalVoiceEngine?.appendLocalVoiceAgentAttemptContextUpdate(sessionId, update);
    },
    appendAgentAutomaticUiContextUpdate: (sessionId, update) => {
      loadedLocalVoiceEngine?.appendLocalVoiceAgentAutomaticUiContextUpdate(sessionId, update);
    },
    readSpokenPictureDestination: sessionId => loadedLocalVoiceEngine?.readLocalVoiceSpokenPictureDestination(sessionId),
    isAgentActive: (sessionId) => loadedLocalVoiceEngine?.isLocalVoiceAgentActive(sessionId) ?? false,
    setMuted: async (sessionId, muted) => await runWithLocalVoiceEngine((engine) => engine.setLocalVoiceMuted(sessionId, muted)),
    prepareAgentTextTurn: ({ controlSessionId, text }) => {
      if (loadedLocalVoiceEngine) {
        return loadedLocalVoiceEngine.prepareLocalVoiceAgentTextTurn(controlSessionId, text);
      }
      return async (durableDispatch, onAccepted) => {
        const engine = await loadLocalVoiceEngine();
        return await engine.prepareLocalVoiceAgentTextTurn(controlSessionId, text)(durableDispatch, onAccepted);
      };
    },
    sendAgentTextUpdate: async (sessionId, update, context, admit) =>
      await runWithLocalVoiceEngine((engine) => engine.sendLocalVoiceAgentTextUpdate(sessionId, update, context, admit)),
    stopSession: async (reason, signal) => {
      if (!loadedLocalVoiceEngine && !loadingLocalVoiceEngine) return;
      await runWithLocalVoiceEngine((engine) => engine.stopLocalVoiceSession(reason, signal));
    },
    toggleTurn: async (sessionId, currentUiContext, requestedTargetSessionAddress, conversationSelection, onConversationSelection, onAgentSelection) =>
      await runWithLocalVoiceEngine((engine) => engine.toggleLocalVoiceTurn(sessionId, currentUiContext, requestedTargetSessionAddress, conversationSelection, onConversationSelection, onAgentSelection)),
  };
}

export const localVoiceRuntimeController = createLocalVoiceRuntimeController();
