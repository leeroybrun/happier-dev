

export const en = {
    sectionTitle: 'Drafts',
    sectionTitleForHome: ({ home }: { home: string }) => `Drafts on ${home}`,
    showAll: ({ count }: { count: number }) => `Show all ${count}`,
    // A waiting Temporary-computer request is not an ordinary draft: its
    // package is already on someone else's computer. This title says exactly
    // which Home owns the live request, so switching Homes never makes one
    // silently disappear.
    waitingSectionTitleForHome: ({ home }: { home: string }) => `Waiting for a machine on ${home}`,
    badge: 'Draft',
    untitled: 'Untitled draft',
    continueEditing: 'Continue editing',
    startAnother: 'Start another',
    startingInBackground: "Starting session…",
    // The receipt for a Session started from the composer, once it has a title.
    startedTitled: ({ title }: { title: string }) => `Started · ${title}`,
    // Run-start outcome states for the interactive Agent-conversation draft. An unknown outcome
    // is never presented as a failure: it may already have started, so a second Start is a
    // deliberate, informed choice.
    executionRunStart: {
        starting: 'Starting the agent conversation…',
        reconciling: 'Checking whether this agent conversation started…',
        unresolved: 'We couldn’t confirm whether this agent conversation started. Starting another may create a second conversation.',
        targetChanged: 'The machine for this session changed before the conversation could start. Nothing was started.',
        submittedUnknown: 'We couldn’t confirm whether it started. Check Runs. If the runner is no longer active, resume the session.',
        secretReferenceOverlayUpdateRequired: 'Using shared secrets in an agent conversation needs an updated machine. Nothing was started.',
    },
    status: {
        offline: 'Offline — saved on this device',
        syncing: 'Syncing…',
        conflict: 'Needs review',
        // The Home cannot serve this draft address at all, so it is kept on
        // this device permanently rather than waiting for a reconnect.
        unsupported: 'Not synced — this Home can’t sync this draft',
        // The launch this draft handed to the background: still running, or finished without a Session.
        starting: 'Starting',
        startFailed: 'Couldn’t start',
        storageError: 'This device couldn’t save the draft locally.',
        cryptoError: 'This device couldn’t sync the draft because it couldn’t encrypt or open it.',
        transportError: 'This device couldn’t sync the draft with its Home.',
        cleanupError: 'The draft was removed from its Home, but this device couldn’t finish cleaning up its local copy.',
        unknownError: 'This device couldn’t finish saving or syncing the draft.',
    },
    availability: {
        machineUnavailable: 'Machine unavailable',
        pluginUnavailable: 'Plugin unavailable',
        attachmentNeedsAttention: 'Attachment needs attention',
    },
    new: { action: 'New session' },
    delete: {
        action: 'Delete draft',
        confirmTitle: 'Delete this draft?',
        confirmDescription: 'This removes the draft from your synced devices.',
        failedTitle: 'Couldn’t delete this draft',
        launchInCustody: 'This draft is starting a session. You can delete it once the start finishes.',
    },
    botActionTitles: { open: 'Open a saved bot draft', delete: 'Delete bot draft', directorySet: 'Set bot draft folder', modelSet: 'Set bot draft model' },
    conflict: {
        title: 'Review conflicting changes',
        description: 'Choose which version to keep. You can copy yours first.',
        mine: 'This device',
        synced: 'Synced version',
        useSynced: 'Use synced',
        keepDevice: 'Keep this device',
        copyMine: 'Copy mine',
        copied: 'Copied',
        copyFailed: 'Could not copy this value.',
        empty: 'Empty',
        unreadable: 'Can’t be shown here',
        field: {
            text: 'Message',
            mentions: 'Mentions',
            attachments: 'Attachments',
            recipient: 'Recipient',
            agentContinuation: 'Agent continuation',
            executionRunRequestedAction: 'Run delivery',
        },
    },
};


export const sessionDraftTranslationsEnglish = { en };
