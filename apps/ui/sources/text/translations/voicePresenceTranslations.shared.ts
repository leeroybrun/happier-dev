

export type VoicePresenceTranslation = Readonly<{
    welcomeText: string;
    customVoice: string;
    boundWelcomeText: (params: Readonly<{ name: string }>) => string;
    greetingLiteralUnavailable: string;
    title: string;
    howYouTalk: string;
    holdToTalkTitle: string;
    holdToTalkDescription: string;
    holdToTalkHint: string;
    /** The Voice card's one text field. */
    typeToVoice: string;
    /** Letting Voice see a window or display, and ending that, where other sharing stands beside it. */
    share: string;
    stopSharing: string;
    spokenReplies: Readonly<{ title: string; description: string; automatic: string; always: string; off: string; alwaysSpeaks: (params: Readonly<{ service: string }>) => string }>;
    holdToTalkUnavailable: (params: Readonly<{ service: string }>) => string;
    talkWithVoice: string;
    dictate: string;
    globalVoice: string;
    interrupt: string;
    options: string;
    you: string;
    showConversation: string;
    dragToMove: string;
    openConversation: string;
    settings: string;
    ended: string;
    /** Status word while the microphone is muted (Voice can still speak). */
    muted: string;
    /** The rest mic's action while Voice is not set up yet. */
    setUp: string;
    setUpHint: string;
    startAgain: string;
    newConversation: string;
    continueConversation: string;
    resumeConversation: string;
    /** The ended glance's visible word beside its plus; `newConversation` stays the accessible name. */
    newConversationShort: string;
    /** Under a waiting request in the Voice section: how it can be answered (spoken approval on or off). */
    needsYouHint: Readonly<{ spoken: string; tap: string }>;
    endedCaption: (params: Readonly<{ elapsed: string }>) => string;
    dismiss: string;
    mute: string;
    unmute: string;
    end: string;
    /** The transport's Send while the call waits on it: send what you said now. */
    sendNow: string;
    captions: Readonly<{ connecting: string; listening: string; listeningSend: string; listeningInsert: string; transcribing: string; thinking: string; thinkingInputUnavailable: string; speaking: string; interrupted: string; muted: string; reconnecting: string; blocked: string; failed: string; needsYou: string }>;
    /** The transport's short recovery verbs; the full recovery label stays the accessible name. */
    recovery: Readonly<{ allow: string; setUp: string; moveHere: string; moveHereFailed: string }>;
    /** Read-aloud (Say) outside a conversation: its status word and Stop. */
    readAloud: Readonly<{ preparing: string; speaking: string; stop: string }>;
    nativeGuidance: Readonly<{ point: string; viewerFallback: string; localMacOnly: string }>;
    runWatch: Readonly<{ start: string; stop: string; finished: string; failed: string; cancelled: string; unavailable: string }>;
    sessionWatch: Readonly<{ unnamed: string } & Record<'finished' | 'failed' | 'cancelled' | 'unavailable', (params: Readonly<{ name: string }>) => string>>;
    /** The held computer picture's mode capsule (Interact · Point · Draw), Watch region and its result; `watch` is the phone's short word. */
    heldPicture: Readonly<{ marked: string; modes: string; interact: string; point: string; draw: string; watchRegion: string; watch: string; stopWatch: string; watching: string; changed: string; unavailable: string }>;
    browser: Readonly<{
        chooseTab: string; changeShare: string; noTabs: string; shareUnavailable: string;
        shareDetails: (params: Readonly<{ processor: string }>) => string;
        selector: string; waitSeconds: string; watch: string; stopWatch: string; watchUnavailable: string; matched: string;
        textChanged: (params: Readonly<{ text: string }>) => string;
    }>;
    /** What Voice does in a shared Browser tab, and the review before a form is sent. */
    browserWork: Readonly<Record<
        | 'working' | 'paused' | 'pause' | 'next' | 'ready' | 'changed'
        | 'destination' | 'button' | 'hidden' | 'empty'
        | 'sending' | 'sent' | 'notSent' | 'draftKept' | 'unconfirmed' | 'checkPage'
        | 'cancelled' | 'youHaveControl' | 'formEmptiedUnconfirmed',
        string
    >>;
    containerA11y: (params: Readonly<{ status: string }>) => string;
}>;


export const voicePresenceTranslationsEnglish = { en: {
        welcomeText: "Hi, I'm listening — what would you like to do?",
        customVoice: 'Custom voice',
        boundWelcomeText: ({ name }) => `Hi, you're talking to ${name} — what would you like to do?`,
        greetingLiteralUnavailable: "For this Reply in language, the service waits until you speak.",
        title: 'Voice',
        howYouTalk: "How you talk",
        holdToTalkTitle: "Hold to talk",
        holdToTalkDescription: "Hold the Voice mark to say one thing; let go to send. Tapping still starts and ends Voice.",
        holdToTalkHint: "Hold for one turn; release to send. Drag away to cancel.",
        typeToVoice: "Type to Voice",
        share: "Share with Voice", stopSharing: "Stop sharing with Voice",
        spokenReplies: { title: "Spoken replies", description: "Automatic speaks when you talk and answers in text when you type. The answer is always shown as text too.", automatic: "Automatic", always: "Always", off: "Off", alwaysSpeaks: ({ service }) => `${service} always speaks its replies.` },
        holdToTalkUnavailable: ({ service }) => `${service} doesn't support holding to talk. Tap to talk instead.`,
        talkWithVoice: 'Talk with Voice',
        dictate: 'Dictate',
        globalVoice: 'Global Voice',
        interrupt: 'Interrupt',
        options: 'Voice options',
        you: 'You',
        showConversation: 'Show the conversation',
        dragToMove: 'Drag to move',
        openConversation: 'Open the conversation',
        settings: 'Voice settings',
        ended: 'Voice ended',
        muted: 'Muted',
        setUp: 'Set up Voice',
        setUpHint: 'Opens Voice settings to choose how Voice talks',
        startAgain: 'Start again',
        newConversation: 'New conversation',
        continueConversation: 'Continue',
        resumeConversation: 'Resume conversation',
        newConversationShort: "New",
        needsYouHint: { spoken: "Read aloud · say yes or no, or tap", tap: "Read aloud · tap to decide" },
        endedCaption: ({ elapsed }) => `${elapsed} · the conversation is saved`,
        dismiss: 'Dismiss',
        mute: "Mute",
        unmute: "Unmute",
        end: "End",
        sendNow: "Send now",
        captions: { thinkingInputUnavailable: "Wait for the reply", connecting: "Not listening yet", listening: "Go ahead", listeningSend: "Talk, then press Send", listeningInsert: "Talk, then press Insert", transcribing: "Turning that into text", thinking: "Working out an answer", speaking: "You can interrupt any time", interrupted: "Go ahead", muted: "Voice can still speak", reconnecting: "Connection lost · trying again", blocked: "Allow microphone access to talk", failed: "Try again, or check Voice settings", needsYou: "Waiting for your decision" },
        recovery: { allow: "Allow", setUp: "Set up", moveHere: "Move here", moveHereFailed: "The other call couldn’t be ended and keeps running. Try again." },
        readAloud: { preparing: "Getting ready to read", speaking: "Reading aloud", stop: "Stop reading" },
        nativeGuidance: { point: 'Point', viewerFallback: 'On-screen guidance is unavailable. Use the shared viewer.', localMacOnly: 'On-screen guidance needs Happier on the shared Mac. Use the shared viewer.' },
        runWatch: { start: 'Watch Run with Voice', stop: 'Stop watching Run', finished: 'The Run finished.', failed: "The Run failed.", cancelled: "The Run was cancelled.", unavailable: 'Could not watch this Run.' },
        sessionWatch: { unnamed: "The Session", finished: ({ name }) => `${name} is done.`, failed: ({ name }) => `${name} failed.`, cancelled: ({ name }) => `${name} was stopped.`, unavailable: ({ name }) => `Could not watch ${name}.` },
        heldPicture: { marked: "Picture with your marks", modes: "Pointer", interact: "Interact", point: "Point", draw: "Draw", watchRegion: "Watch region", watch: "Watch", stopWatch: "Stop watching region", watching: "Watching a region", changed: "The region changed.", unavailable: "Could not watch this region." },
        browser: {
            chooseTab: 'Share Browser tab', changeShare: 'Change sharing', noTabs: 'First open a tab in the Browser of a Session or Project. It then shows up here.', shareUnavailable: 'This tab changed. Choose it again to share it.',
            shareDetails: ({ processor }) => `Voice can send page text, page structure and screenshots from this tab to ${processor}. Submitting a form requires your confirmation.`,
            selector: 'What to look for (CSS selector)', waitSeconds: 'Wait time in seconds', watch: 'Tell me when something appears',
            stopWatch: 'Stop watching', watchUnavailable: 'Could not watch this tab.', matched: 'It appeared on the page.',
            textChanged: ({ text }) => `It says ${text} now.`,
        },
        browserWork: {
            working: "Working in the browser", paused: "Paused", pause: "Pause", next: "Review before sending",
            ready: "Ready to send", changed: "The page changed. Check it again.", destination: "Goes to", button: "Button",
            hidden: "Hidden", empty: "Empty",
            sending: "Sending…", sent: "Sent", notSent: "Not sent", draftKept: "The draft is still in the page.",
            formEmptiedUnconfirmed: "The form is empty now, but the page didn’t confirm it was sent.",
            unconfirmed: "Couldn’t confirm it was sent", checkPage: "Check the page before you try again.", cancelled: "Stopped",
            youHaveControl: "I haven’t sent anything, because you have control of the page. Say “continue” to hand it back to me.",
        },
        containerA11y: ({ status }) => `Voice, ${status}`,
    } } satisfies Pick<Readonly<Record<string, VoicePresenceTranslation>>, "en">;
