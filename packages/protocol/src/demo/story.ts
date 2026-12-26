import type { ArtifactHttpReadV1 } from '../artifacts/artifactAccessV1.js';
import type { AccountSelfProfileV1 } from '../account/profile.js';
import type { AccountDisplayProfileV1 } from '../account/accountDisplayProfileV1.js';
import type { AccountSettings } from '../account/settings/accountSettings.js';
import type { ArtifactPrivateRevisionMetadataV1 } from '../artifacts/artifactBinaryV1.js';
import { REVIEW_ARTIFACT_KIND_V1 } from '../artifacts/artifactKindV1.js';
import { DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1, DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1 } from '../artifacts/deploymentArtifactKindsV1.js';
import type { WorkBoardV1 } from '../boards/workBoardV1.js';
import type { PluginMarketplaceCapabilityDataV1 } from '../capabilities/pluginMarketplace.js';
import type { DaemonContributionRegistryProjectionDescribeResponse, PluginProjectionV2 } from '../daemon/contributionRegistryProjection.js';
import type { DeploymentEnvironmentGetResultV1, DeploymentReceiptGetResultV1Schema, DeploymentTargetLinkHeaderV1 } from '../deployments/deploymentActionsV1.js';
import type { DeploymentReceiptHeaderV1 } from '../deployments/deploymentHeadersV1.js';
import type { DeploymentLogsReadSuccessV1Schema } from '../deployments/deploymentReadsV1.js';
import type { DeploymentOwnServerContentV1 } from '../deployments/deploymentReceiptContentV1.js';
import type { DeploymentFolderDefinitionV1Schema } from '../deployments/storedAppInputV1.js';
import type { DeploymentTargetLinkContentV1 } from '../deployments/deploymentTargetLinkContentV1.js';
import type { DiscussionOpenedMessageV1, DiscussionOpenedSummaryV1, DiscussionReplyInputV1 } from '../discussions/actions.js';
import type { MachinePublishedRowV1 } from '../machines/machineContentKeyTransitionV1.js';
import type { MachinePoolViewV1 } from '../machines/pools/v1.js';
import type { MachinePublishedMetadataV1 } from '../machines/machinePublishedContentV1.js';
import { encodePlainMachineStoredContent, MACHINE_PLAIN_DATA_KEY_MARKER } from '../machines/machineStoredContent.js';
import type { MachineVitalsHostFactsV1, MachineVitalsSampleV1 } from '../machines/vitals/machineVitalsSampleV1.js';
import type { MachineVitalsHistoryV1 } from '../machines/vitals/machineVitalsHistoryV1.js';
import type { V2SessionRecord } from '../sessions/control/contract.js';
import type { SessionBotFaceV1 } from '../sessions/identity/sessionBotFaceV1.js';
import type { SessionMessageV1 } from '../sessions/messages/sessionMessagesPageV1.js';
import type { TranscriptRawRecordV1 } from '../sessions/messages/transcriptRawRecordV1.js';
import type { SessionSharedMetadataV1 } from '../sessions/metadata/sessionMetadataSchemasV1.js';
import type { SessionOrganizationSnapshot } from '../sessions/organization/snapshot.js';
import { SESSION_ORGANIZATION_SNAPSHOT_VERSION } from '../sessions/organization/constants.js';
import type { ProjectAccountRowV1 } from '../projects/projectAccountRowsV1.js';
import type { ProjectSourceV1 } from '../projects/sources/projectSourceV1.js';
import type { RegistryItemV1 } from '../registries/registryItemsV1.js';
import { deriveRegistrySourceIdV1, listRegistrySourcesV1, type RegistrySourceDescriptorV1, type RegistrySourcesRecordV1 } from '../registries/registrySourcesV1.js';
import type { ReviewArtifactBodyV1 } from '../reviews/reviewArtifactV1.js';
import { ARTIFACT_PLAIN_DATA_KEY_MARKER, encodePlainArtifactStoredContent } from '../storage/artifactStoredContent.js';
import { NO_TEAM_CAPABILITIES_V1 } from '../teams/capabilities.js';
import type { TeamIdentityConnectionV1 } from '../teams/identity/connection.js';
import { NO_TEAM_MEMBERSHIP_CAPABILITIES_V1, type TeamMembershipV1 } from '../teams/membership.js';
import { resolveTeamAdmissionProjectionV1, type TeamSummaryV1 } from '../teams/projections.js';
import type { WorkflowDefinitionV1 } from '../workflows/workflowV1.js';
import type { WorkflowInvocationListResultV1 } from '../workflows/actionsV1.js';
import type { WorkflowRunInvocationIndexV1, WorkflowRunSummaryV1 } from '../workflows/workflowProgressV1.js';
import type { WorkflowRunStateV1 } from '../workflows/workflowRunStateV1.js';
import type { z } from '../zodRuntimePolicy.js';

const FEATURED_TOOL_EDIT = 'toolu_demo_checkout_edit';
const FEATURED_TOOL_TEST = 'toolu_demo_checkout_test';

const SUMMARY_BEFORE = [
    'export function OrderSummary({ order }: Props) {',
    '  return (',
    '    <div className="summary summary--wide">',
    '      <LineItems items={order.items} columns={4} />',
    '      <Totals order={order} />',
    '    </div>',
    '  );',
    '}',
].join('\n');

const SUMMARY_AFTER = [
    'export function OrderSummary({ order }: Props) {',
    '  const compact = useMediaQuery("(max-width: 480px)");',
    '  return (',
    '    <div className={compact ? "summary summary--stacked" : "summary summary--wide"}>',
    '      <LineItems items={order.items} columns={compact ? 1 : 4} />',
    '      <Totals order={order} sticky={compact} />',
    '    </div>',
    '  );',
    '}',
].join('\n');

const TEST_OUTPUT = [
    '$ yarn test checkout',
    ' PASS  src/checkout/OrderSummary.test.tsx',
    '  ✓ stacks line items on a 390 px screen (41 ms)',
    '  ✓ keeps totals visible while scrolling (18 ms)',
    ' PASS  src/checkout/PaymentForm.test.tsx',
    '  ✓ submits with the keyboard (27 ms)',
    '',
    'Test Files  2 passed (2)',
    '     Tests  3 passed (3)',
].join('\n');

function userText(text: string): TranscriptRawRecordV1 {
    return { role: 'user', content: { type: 'text', text } };
}

function agentText(uuid: string, text: string): TranscriptRawRecordV1 {
    return { role: 'agent', content: { type: 'output', data: { type: 'assistant', uuid,
        message: { role: 'assistant', usage: undefined, content: [{ type: 'text', text }] } } } };
}

function toolUse(uuid: string, id: string, name: string, input: Readonly<Record<string, unknown>>): TranscriptRawRecordV1 {
    return { role: 'agent', content: { type: 'output', data: { type: 'assistant', uuid,
        message: { role: 'assistant', usage: undefined, content: [{ type: 'tool_use', id, name, input }] } } } };
}

function toolResult(uuid: string, toolUseId: string, content: string): TranscriptRawRecordV1 {
    return { role: 'agent', content: { type: 'output', data: { type: 'user', uuid,
        message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: toolUseId, content }] } } } };
}

export const QA_BED_DEMO_STORY = {
    machine: { host: 'workstation-dev', displayName: 'Maya’s MacBook Pro', platform: 'darwin', homeDir: '/Users/maya' },
    sessions: [
        { id: 'demo-session-checkout', name: 'Checkout: fit the order summary on phones', path: '/Users/maya/northstar/web', featured: true },
        { id: 'demo-session-onboarding', name: 'Onboarding review', path: '/Users/maya/northstar/web', featured: false },
        { id: 'demo-session-payment', name: 'Payment retries', path: '/Users/maya/northstar/api', featured: false },
        { id: 'demo-session-launch', name: 'Launch notes draft', path: '/Users/maya/northstar/docs', featured: false },
    ],
    /** The complete turn is also written by the QA bed over its normal Session API. */
    featuredTurn: (
        uuid: (index: number) => string,
        toolId: (id: string) => string = id => id,
    ): readonly TranscriptRawRecordV1[] => [
        userText('The order summary is cramped on phones. Make it fit a 390 px screen and keep the totals visible.'),
        agentText(uuid(1), 'I’ll stack the line items on narrow screens and keep the totals pinned while you scroll.'),
        toolUse(uuid(2), toolId(FEATURED_TOOL_EDIT), 'Edit', {
            file_path: '/Users/maya/northstar/web/src/checkout/OrderSummary.tsx',
            old_string: SUMMARY_BEFORE,
            new_string: SUMMARY_AFTER,
        }),
        toolResult(uuid(3), toolId(FEATURED_TOOL_EDIT), 'The file /Users/maya/northstar/web/src/checkout/OrderSummary.tsx has been updated.'),
        toolUse(uuid(4), toolId(FEATURED_TOOL_TEST), 'Bash', { command: 'yarn test checkout', description: 'Run the checkout tests' }),
        toolResult(uuid(5), toolId(FEATURED_TOOL_TEST), TEST_OUTPUT),
        agentText(uuid(6), 'Checkout now fits phones and the tests pass. I’d like to publish a preview so you can try it on your phone.'),
    ],
    /** The approval the featured Session waits on. */
    pendingApproval: {
        id: 'demo-approval-checkout-preview',
        tool: 'Bash',
        arguments: { command: 'yarn deploy:preview checkout', description: 'Publish the checkout preview' },
    },
    /** Each other Session holds one short exchange. */
    shortExchange: (name: string, uuid: (index: number) => string): readonly TranscriptRawRecordV1[] => [
        userText(`Pick up “${name}” where we left off.`),
        agentText(uuid(1), `Here is where “${name}” stands, and what I would do next.`),
    ],
    artifact: { title: 'Northstar launch notes', body: 'Checkout fits phones.\nPreview ready for review.\n' },
} as const;

export const DEMO_CAST = {
    maya: { id: 'demo-maya', name: 'Maya Park', email: 'maya@demo.invalid' },
    leo: { id: 'demo-leo', name: 'Leo', email: 'leo@demo.invalid' },
    jules: { id: 'demo-jules', name: 'Jules', email: 'jules@demo.invalid' },
    alex: { id: 'demo-alex', name: 'Alex', email: 'alex@demo.invalid' },
    team: { id: 'demo-northstar', name: 'Northstar Studio' },
    bots: {
        scout: { name: 'Scout', body: 'crab', palette: 'daybreak' },
        pip: { name: 'Pip', body: 'squid', palette: 'lagoon' },
        cleo: { name: 'Cleo', body: 'cat', palette: 'orchid' },
        atlas: { name: 'Atlas', body: 'robot', palette: 'indigo' },
        fern: { name: 'Fern', body: 'bean', palette: 'moss' },
        nova: { name: 'Nova', body: 'ufo', palette: 'aurora' },
        echo: { name: 'Echo', body: 'ghost', palette: 'glacier' },
        remy: { name: 'Remy', body: 'pup', palette: 'sand' },
    } satisfies Record<string, { name: string } & SessionBotFaceV1>,
} as const;

export const DEMO_MACHINE_ID = QA_BED_DEMO_STORY.machine.host;
const BUILD_MACHINE_ID = 'demo-northstar-build';
const DEMO_INSTALLATION_ID = 'demo-northstar-mbp-installation';
const [CHECKOUT, ONBOARDING, PAYMENTS, LAUNCH] = QA_BED_DEMO_STORY.sessions;
const CHECKOUT_FILE = 'src/checkout/OrderSummary.tsx';
const PROJECT_KEY = 'demo-project-northstar';
const PROJECT_SOURCE_ID = 'demo-source-northstar';
const CHECKOUT_WORKSPACE_ID = 'demo-workspace-1';
const ARTIFACT_LAUNCH_ID = 'demo-artifact-launch';
const ARTIFACT_REVIEW_ID = 'demo-artifact-review';

export type DemoMessage = Omit<SessionMessageV1, 'content'> & {
    content: { t: 'plain'; v: TranscriptRawRecordV1 };
};

function message(id: string, seq: number, createdAt: number, raw: TranscriptRawRecordV1): DemoMessage {
    return { id, localId: id, seq, createdAt, content: { t: 'plain', v: raw } };
}

export type DemoArrivalStep =
    | { atMs: number; kind: 'message'; recordId: string; textLength?: number }
    | { atMs: number; kind: 'thinking' }
    | { atMs: number; kind: 'approval'; requestId: string };

const FEATURED_MESSAGE_AT_MS = [0, 3600, 4800, 6200, 7900, 10000, 11200] as const;
const WAITING_AT_MS = 12500;

export function createDemoGenericReply(params: {
    turnId: string; prompt: string; firstSeq: number; nowMs: number;
}): readonly DemoMessage[] {
    const { turnId, prompt, firstSeq, nowMs } = params;
    return [
        message(`${turnId}-prompt`, firstSeq, nowMs, userText(prompt)),
        message(`${turnId}-reply`, firstSeq + 1, nowMs, agentText(`${turnId}-reply`,
            'This demo plays a recorded checkout turn. Install Happier to run your own prompts and work on your projects.')),
    ];
}

const APPROVAL_CONTINUATION = {
    approve: [{ atMs: 900, text: 'The checkout preview is ready. Open it on your phone to try the narrower layout.' }],
    deny: [{ atMs: 450, text: 'I left the preview unpublished. The checkout changes and passing tests are still here.' }],
    stop: [{ atMs: 0, text: 'Stopped before publishing the preview.' }],
} as const;

export function createDemoApprovalContinuation(params: {
    decision: keyof typeof APPROVAL_CONTINUATION; firstSeq: number; nowMs: number;
}): ReadonlyArray<{ atMs: number; message: DemoMessage }> {
    return APPROVAL_CONTINUATION[params.decision].map(({ atMs, text }, index) => {
        const seq = params.firstSeq + index;
        const id = `demo-checkout-${seq}`;
        return { atMs, message: message(id, seq, params.nowMs + atMs, agentText(id, text)) };
    });
}

function createDemoSession(
    spec: typeof QA_BED_DEMO_STORY.sessions[number],
    bot: keyof typeof DEMO_CAST.bots,
    summary: string,
    at: number,
    seq: number,
): V2SessionRecord {
    const face = DEMO_CAST.bots[bot];
    const metadata: SessionSharedMetadataV1 = {
        v: 1, bot: { kind: 'bot' }, botFace: { body: face.body, palette: face.palette },
        agentPresentation: { agentId: 'claude', label: face.name },
        summary: { text: summary, updatedAt: at },
    };
    return {
        id: spec.id, seq, createdAt: at - 3_600_000, updatedAt: at, activeAt: at, active: true,
        encryptionMode: 'plain', dataEncryptionKey: null, ownerAccountId: DEMO_CAST.maya.id,
        share: null, metadataLayoutVersion: 1, metadata: JSON.stringify(metadata), metadataVersion: 1,
        ownerMetadata: { t: 'plain', v: { v: 1, workspace: {
            name: spec.name, path: spec.path, homeDir: QA_BED_DEMO_STORY.machine.homeDir,
            host: QA_BED_DEMO_STORY.machine.host, machineId: DEMO_MACHINE_ID, flavor: 'claude',
        } } },
        agentState: null, agentStateVersion: 0, lastViewedSessionSeq: seq,
        latestTurnStatus: spec.featured ? null : spec.id === LAUNCH.id ? 'completed' : 'in_progress',
        projectKey: PROJECT_KEY,
    };
}

function machineRow(nowMs: number, id: string, metadata: MachinePublishedMetadataV1, active: boolean): MachinePublishedRowV1 & Required<Pick<MachinePublishedRowV1,
    'seq' | 'active' | 'activeAt' | 'createdAt' | 'updatedAt'>> {
    return {
        id, managedMachineRef: null, metadata: encodePlainMachineStoredContent(metadata),
        ...(active ? { installationId: DEMO_INSTALLATION_ID } : {}),
        metadataVersion: 1, daemonState: null, daemonStateVersion: 0, dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER,
        storageMode: 'plain', kind: 'persistent', seq: 1, active, activeAt: nowMs, presenceProtocolVersion: 1,
        createdAt: nowMs - 604_800_000, updatedAt: nowMs,
    };
}

function artifact(
    id: string, title: string, content: string, sessionId: string, at: number,
    headerFields: Readonly<Record<string, unknown>> = {},
): ArtifactHttpReadV1 {
    const provenance: ArtifactPrivateRevisionMetadataV1 = {
        v: 1, artifactId: id, bodyVersion: 1, provenance: { savedBy: { kind: 'person', accountId: DEMO_CAST.maya.id } },
    };
    return {
        id, ownerAccountId: DEMO_CAST.maya.id, ownerDisplayName: DEMO_CAST.maya.name, access: 'owner',
        encryptionMode: 'plain', dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER,
        header: encodePlainArtifactStoredContent({ ...headerFields, title, sessions: [sessionId], draft: false }),
        body: encodePlainArtifactStoredContent({ body: content }), headerVersion: 1, bodyVersion: 1,
        provenance: encodePlainArtifactStoredContent(provenance), provenanceDataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER,
        publicAudience: 'none', seq: 1, createdAt: at, updatedAt: at,
    };
}

function vitals(nowMs: number): {
    facts: MachineVitalsHostFactsV1;
    sample: MachineVitalsSampleV1;
    history: MachineVitalsHistoryV1;
} {
    const gib = 2 ** 30;
    const facts: MachineVitalsHostFactsV1 = { logicalCores: 10, memoryTotalBytes: 24 * gib, bootedAt: nowMs - 86_400_000 };
    const sample: MachineVitalsSampleV1 = {
        v: 1, sampledAt: nowMs, intervalMs: 1000,
        cpu: { reported: true, busyPct: 18, perCore: [22, 19, 24, 20, 14, 16, 20, 11, 18, 16] },
        memory: { reported: true, totalBytes: 24 * gib, availableBytes: 10 * gib, usedBytes: 14 * gib,
            pressure: { level: 'calm', source: 'kernel_level' } },
        disk: { reported: true, homeVolumeId: 'macintosh-hd',
            volumes: [{ id: 'macintosh-hd', label: 'Macintosh HD', mount: '/', totalBytes: 512 * gib, availableBytes: 286 * gib }] },
        network: { reported: true, rxBps: 18200, txBps: 3400 },
    };
    const history: MachineVitalsHistoryV1 = {
        range: '1h', bucketMs: 60_000, today: { rxBytes: 8_490_000, txBytes: 2_230_000 },
        points: [15, 22, 29, 26, 19, 18].map((cpu, index) => ({
            t: nowMs - (6 - index) * 60_000, cpu, cpuMax: cpu + 9, mem: 14 * gib, memMax: 15 * gib,
            lvl: 'calm', swp: 0, rx: 414_000, tx: 113_000,
        })),
    };
    return { facts, sample, history };
}

export const DEMO_CHECKOUT = {
    root: CHECKOUT.path,
    files: {
        'README.md': '# Northstar web\n\nThe Northstar Store checkout and onboarding experience.\n',
        'package.json': '{ "name": "@northstar/web", "private": true }\n',
        'src/checkout/OrderSummary.tsx': SUMMARY_AFTER,
        'src/checkout/OrderSummary.test.tsx': 'test("stacks line items on mobile", () => expect(summaryColumns(390)).toBe(1));\n',
        'src/checkout/PaymentForm.tsx': 'export function PaymentForm() { return <form aria-label="Payment" />; }\n',
        'src/onboarding/Welcome.tsx': 'export function Welcome() { return <h1>Welcome to Northstar</h1>; }\n',
    },
    diff: { path: CHECKOUT_FILE, before: SUMMARY_BEFORE, after: SUMMARY_AFTER },
    terminal: {
        command: 'yarn test checkout',
        frames: TEST_OUTPUT.split('\n').map(line => `${line}\r\n`),
        shellFiles: ['README.md', 'package.json', 'src'],
    },
} as const;

function displayProfile(person: typeof DEMO_CAST.maya | typeof DEMO_CAST.leo | typeof DEMO_CAST.jules | typeof DEMO_CAST.alex): AccountDisplayProfileV1 {
    return { name: person.name, firstName: person.name.split(' ')[0], lastName: person === DEMO_CAST.maya ? 'Park' : null,
        username: person.email.split('@')[0], avatarUrl: null };
}

function createDiscussion(nowMs: number, serverId: string): {
    summary: DiscussionOpenedSummaryV1;
    messages: DiscussionOpenedMessageV1[];
    reply: DiscussionReplyInputV1;
} {
    const discussionId = 'demo-discussion-checkout';
    const actor = (person: Parameters<typeof displayProfile>[0]) => ({
        v: 1 as const, accountId: person.id, profile: displayProfile(person),
    });
    const [leo, maya] = [actor(DEMO_CAST.leo), actor(DEMO_CAST.maya)];
    const messages: DiscussionOpenedMessageV1[] = [
        { accountActor: leo, text: 'Could you check checkout at 390 px? I want to keep the totals visible while scrolling.' },
        { accountActor: maya, text: 'I’m checking the stacked summary and keyboard navigation before we share the preview.' },
    ].map(({ accountActor, text }, index) => {
        const id = `${discussionId}-${index + 1}`;
        return { id, discussionId, seq: index + 1, localId: null, authorAccountId: accountActor.accountId,
            accountActor, producerV1: null, content: { v: 1, parts: [{ t: 'text', text }] },
            mentionedAccountIds: [], createdAt: nowMs - (2 - index) * 180_000,
            messageRef: { kind: 'discussion', discussion: { serverId, discussionId }, messageId: id },
        };
    });
    const { discussionId: _discussionId, messageRef: _messageRef, mentionedAccountIds: _mentions, ...latestMessage } = messages[1];
    const summary: DiscussionOpenedSummaryV1 = {
        id: discussionId, ownerAccountId: leo.accountId, encryptionMode: 'plain',
        anchor: null, access: 'edit', keyReadiness: true, dataEncryptionKey: null, creationLocalId: null,
        title: 'Checkout preview review', latestMessage, messageSeq: 2, lastReadSeq: 2,
        unreadCount: 0, unreadMentionCount: 0, recentAuthorAccountIds: [maya.accountId, leo.accountId],
        participantAccounts: [leo, maya], archivedAt: null,
        capabilities: { postMessages: true, rename: false, archive: false, restore: false,
            askAgent: false, sendToSession: false, manageAccess: false, leave: false },
    };
    const reply: DiscussionReplyInputV1 = {
        discussionId, localId: 'demo-checkout-preview-reply',
        replyTarget: { kind: 'message', messageId: messages[0].id },
        content: { v: 1, parts: [{ t: 'text', text: 'The totals stay visible at 390 px. Keyboard navigation passed too.' }] },
    };
    return { summary, messages, reply };
}

const releaseBlocks = [
    { id: 'check-checkout', name: 'Check checkout', prompt: 'Review the checkout test results and the narrow-screen summary.' },
    { id: 'write-notes', name: 'Draft launch notes', prompt: 'Summarize the checkout changes and call out what needs preview review.' },
] as const;

type DemoWorkflowRunStep = {
    atMs: number;
    state: WorkflowRunStateV1;
    blockId: typeof releaseBlocks[number]['id'];
    run: WorkflowRunSummaryV1;
    invocations: WorkflowInvocationListResultV1;
};

function createWorkflow(nowMs: number): {
    id: string;
    title: string;
    description: string;
    definition: WorkflowDefinitionV1;
    runSteps: DemoWorkflowRunStep[];
    createRunSteps: (runId: string, startedAtMs: number) => DemoWorkflowRunStep[];
} {
    const id = 'northstar-release';
    const definition: WorkflowDefinitionV1 = {
        version: 1, inputs: [], defaults: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } },
        blocks: releaseBlocks.map(({ id, name, prompt }) => ({ kind: 'step', id, name,
            document: { text: prompt, references: [], attachments: [] }, input: [], result: { kind: 'text' },
        })),
    };
    const steps = [
        { atMs: 0, state: 'running', blockId: releaseBlocks[0].id, completed: 0 },
        { atMs: 1700, state: 'running', blockId: releaseBlocks[1].id, completed: 1 },
        { atMs: 3400, state: 'succeeded', blockId: releaseBlocks[1].id, completed: 2 },
    ] as const satisfies ReadonlyArray<{ atMs: number; state: WorkflowRunStateV1; blockId: string; completed: number }>;

    function createRunSteps(runId: string, startedAtMs: number): DemoWorkflowRunStep[] {
        const timestamp = (atMs: number) => new Date(startedAtMs + atMs).toISOString();
        const rootId = `${runId}-root`;
        return steps.map(({ atMs, state, blockId, completed }, index) => {
            const updatedAt = timestamp(atMs);
            const revision = index + 1;
            const finished = state === 'succeeded';
            const run: WorkflowRunSummaryV1 = {
                id: runId, sourceArtifactId: id, ownerAccountId: DEMO_CAST.maya.id, visibleTeamId: null,
                machineId: DEMO_MACHINE_ID, origin: { kind: 'direct' }, startedBy: 'user', state, revision,
                stepProgress: { completed, total: releaseBlocks.length },
                workflowCustodyState: finished ? 'settled' : 'pending', originDeliveryAckRevision: null,
                availability: { pause: false, resumeBoundary: false, restoreWorkspace: false, cancel: false,
                    inspectExecution: true, disabledReasons: [] },
                attentionRequired: false, failureUnseen: false, invocationAttentionRequired: false, attentionSeenFailureAt: null,
                createdAt: timestamp(0), updatedAt, finishedAt: finished ? updatedAt : null,
            };
            const root: WorkflowRunInvocationIndexV1 = {
                id: rootId, runId, sequence: '0', parentRecordId: null, memberOrdinal: '0',
                attempt: '0', contentRevision: String(revision), lifecycle: finished ? 'completed' : 'running',
                createdAt: run.createdAt, updatedAt,
            };
            const invocations: WorkflowInvocationListResultV1 = {
                parentRevision: revision,
                invocations: [root, ...releaseBlocks.map(({ id: block }, ordinal): WorkflowRunInvocationIndexV1 => {
                    const started = ordinal <= completed;
                    return {
                        id: `${runId}-${block}`, runId, parentRecordId: rootId,
                        sequence: String(ordinal + 1), memberOrdinal: String(ordinal), attempt: '0',
                        contentRevision: String(Math.max(1, Math.min(2, revision - ordinal))),
                        lifecycle: ordinal < completed ? 'completed' : started ? 'running' : 'pending',
                        createdAt: run.createdAt, updatedAt: started ? timestamp(steps[Math.min(ordinal + 1, index)].atMs) : run.createdAt,
                    };
                })],
            };
            return { atMs, state, blockId, run, invocations };
        });
    }

    return { id, title: 'Northstar release', description: 'Check checkout and prepare the preview notes.', definition,
        runSteps: createRunSteps('demo-northstar-release-run', nowMs - 600_000), createRunSteps };
}

function createProjects(nowMs: number, serverId: string): { rows: ProjectAccountRowV1[]; sources: ProjectSourceV1[] } {
    const sources: ProjectSourceV1[] = [{
        id: PROJECT_SOURCE_ID, name: 'Northstar Store', revision: 1,
        owner: { kind: 'account', accountId: DEMO_CAST.maya.id }, audience: [],
        createdByAccountId: DEMO_CAST.maya.id, createdAt: nowMs - 604_800_000,
    }];
    const rows: ProjectAccountRowV1[] = [
        { id: CHECKOUT_WORKSPACE_ID, label: 'Storefront', rootPath: CHECKOUT.path },
        { id: 'demo-workspace-2', label: 'Payments API', rootPath: PAYMENTS.path },
        { id: 'demo-workspace-3', label: 'Release docs', rootPath: LAUNCH.path },
    ].map(({ id, label, rootPath }) => {
        const key = { kind: 'workspace-ref' as const, serverId, id };
        return { key, revision: 1, content: { t: 'plain', v: { key, value: {
            id, serverId, machineId: DEMO_MACHINE_ID, rootPath, label, createdAtMs: nowMs - 604_800_000,
            projectKey: PROJECT_KEY, source: { sourceId: PROJECT_SOURCE_ID, revision: 1 },
        } } } };
    });
    return { rows, sources };
}

function createPlugins(nowMs: number): {
    source: RegistrySourceDescriptorV1;
    registrySources: RegistrySourcesRecordV1;
    items: RegistryItemV1[];
    machineId: typeof DEMO_MACHINE_ID;
    capability: PluginMarketplaceCapabilityDataV1;
    contributions: DaemonContributionRegistryProjectionDescribeResponse;
} {
    const entries = [
        { pluginId: 'northstar.release-notes', title: 'Release Notes', description: 'Turn checkout changes into release notes.' },
        { pluginId: 'northstar.preview-review', title: 'Preview Review', description: 'Review storefront previews with the team.' },
    ];
    const releaseNotesPlugin = entries[0].pluginId;
    const url = 'https://plugins.demo.invalid/northstar/catalog.json';
    const sourceId = deriveRegistrySourceIdV1(url);
    const registrySources: RegistrySourcesRecordV1 = { v: 2, disabledSourceIds: [], sources: [
        { id: sourceId, title: 'Northstar Studio', format: 'claude-marketplace', kinds: ['plugin'], url, enabled: true, addedAt: nowMs },
    ] };
    const source = listRegistrySourcesV1({ record: registrySources, pluginSources: [] }).find(candidate => candidate.id === sourceId);
    if (!source) throw new Error('Northstar registry source is missing');
    const items: RegistryItemV1[] = entries.map(({ pluginId, title, description }) => {
        const git = { locator: `https://plugins.demo.invalid/northstar/${pluginId}.git`, ref: 'v1.0.0' };
        const catalog = { sourceId: source.id, itemId: pluginId };
        return { summary: { ...catalog, kind: 'plugin', title, description, pluginGit: git },
            payload: { kind: 'plugin', git, catalog }, fetchedAt: nowMs,
        };
    });
    const capability: PluginMarketplaceCapabilityDataV1 = { installedPlugins: entries.map(entry => ({
        ...entry, version: '1.0.0', enabled: true, accountEnabled: true, machineEnabled: true,
        source: { kind: 'git', locator: `https://plugins.demo.invalid/northstar/${entry.pluginId}.git` },
        install: { mode: 'installed', manifestVersion: '1' },
        compatibility: { status: 'compatible', diagnostics: [] }, diagnostics: [],
    })) };
    const actionId = 'draft-release-notes';
    const occurrenceId = (pluginId: string) => `${pluginId}:1`;
    const projection: PluginProjectionV2 = {
        v: 2, generation: 1,
        installedPackagesById: Object.fromEntries(entries.map(({ pluginId, title }) => [pluginId, {
            id: pluginId, displayName: title, version: '1.0.0', enabled: true,
            source: { kind: 'git', locator: `https://plugins.demo.invalid/northstar/${pluginId}.git` },
            occurrenceId: occurrenceId(pluginId),
        }])),
        agentsById: {}, resourcesById: {}, settingsById: {}, diagnostics: [],
        familiesById: {},
        actionsById: {
            [`${releaseNotesPlugin}/${actionId}`]: {
                id: actionId, pluginId: releaseNotesPlugin, occurrenceId: occurrenceId(releaseNotesPlugin),
                title: 'Draft release notes', scopes: ['global'], surfaces: ['ui'],
                placementBindings: ['commandPalette'], execution: { target: 'daemon' },
                dangerLevel: 'safe', available: true,
            },
        },
    };
    const contributions: DaemonContributionRegistryProjectionDescribeResponse = { protocolVersion: 1, projection };
    return { source, registrySources, items, machineId: DEMO_MACHINE_ID, capability, contributions };
}

function createTeam(nowMs: number): {
    summary: TeamSummaryV1;
    members: TeamMembershipV1[];
    connections: TeamIdentityConnectionV1[];
} {
    const teamId = DEMO_CAST.team.id;
    const joinedAt = nowMs - 2_592_000_000;
    const members: TeamMembershipV1[] = ([
        [DEMO_CAST.maya, 'member'], [DEMO_CAST.leo, 'owner'], [DEMO_CAST.jules, 'admin'], [DEMO_CAST.alex, 'member'],
    ] as const).map(([person, role]) => ({
        v: 1, id: `northstar-${person.id}`, teamId, accountId: person.id, account: displayProfile(person), role,
        status: 'active', historyAccess: 'all_existing', management: { kind: 'native' },
        capabilities: NO_TEAM_MEMBERSHIP_CAPABILITIES_V1, joinedAt,
    }));
    const connection: TeamIdentityConnectionV1 = {
        v: 1, id: 'demo-oidc-northstar', teamId,
        provider: { id: 'northstar-directory', kind: 'oidc', displayName: 'Northstar Directory' },
        externalReference: { v: 1, kind: 'oidc' },
        settings: { v: 1, kind: 'oidc', allowedUsers: [], allowedEmailDomains: ['demo.invalid'], groupsAny: [], groupsAll: [] },
        enabled: true, firstEnabledAt: joinedAt, revision: 1, state: 'connected', allowedActions: [],
        lastObservation: { v: 1, kind: 'oidc' }, lastSuccessfulTest: null, createdAt: joinedAt, updatedAt: nowMs,
    };
    const summary: TeamSummaryV1 = {
        id: teamId, name: DEMO_CAST.team.name, description: 'The team building the Northstar Store.',
        logo: null, archivedAt: null, recovery: null, viewerRole: 'member', viewerJoinedAt: joinedAt,
        policy: { v: 1, sessionCreationPolicy: 'team_default', reviewCreationPolicy: 'team_default',
            externalSharingPolicy: 'team_admins_only', defaultSessionHistoryAccess: 'all_existing',
            admissionMode: 'invite_only', authenticationPolicy: null },
        capabilities: { ...NO_TEAM_CAPABILITIES_V1, viewTeam: true, viewRoster: true },
        admission: resolveTeamAdmissionProjectionV1(),
        counts: { members: members.length, suspendedMembers: 0, groups: 0, waitingInvitations: 0 },
        directoryMembership: { providerDisplayName: connection.provider.displayName, state: 'healthy' },
    };
    return { summary, members, connections: [connection] };
}

type DemoDeploymentEnvironment = Extract<DeploymentEnvironmentGetResultV1, { ok: true }>;

function createDeployment(nowMs: number, serverId: string): {
    environment: DemoDeploymentEnvironment & { environment: { contentArtifactId: string } };
    environmentContent: {
        name: string;
        retainPreviousDeployments: number;
        definition: z.infer<typeof DeploymentFolderDefinitionV1Schema>;
        bindings: never[];
    };
    targetLink: DeploymentTargetLinkHeaderV1 & { contentArtifactId: string };
    targetContent: DeploymentTargetLinkContentV1;
    receipt: { ok: true; deployment: DeploymentReceiptHeaderV1 & { contentArtifactId: string } };
    receiptContent: DeploymentOwnServerContentV1;
    logPages: z.infer<typeof DeploymentLogsReadSuccessV1Schema>[];
} {
    const id = 'demo-northstar-environment';
    const deploymentId = 'demo-northstar-deployment';
    const targetLinkId = 'demo-northstar-runtime-target';
    const contentReference = { contentHeaderVersion: 1, contentBodyVersion: 1 };
    const at = nowMs - 900_000;
    const targetLink = { v: 1, id: targetLinkId, environmentId: id, revision: 1, role: 'runtime',
        source: { kind: 'host', id: 'ownServer' }, targetKind: 'ownServer', state: 'deployed',
        machines: [DEMO_MACHINE_ID], members: [{ machineId: DEMO_MACHINE_ID, installationId: DEMO_INSTALLATION_ID, state: 'active' }],
        activeDeploymentId: deploymentId, ...contentReference, contentArtifactId: 'demo-artifact-runtime-target',
        createdByAccountId: DEMO_CAST.maya.id, createdAtMs: at, updatedAtMs: at + 48_000,
    } satisfies DeploymentTargetLinkHeaderV1;
    const environment = {
        ok: true, targetLinks: [{ ...targetLink, machines: [...targetLink.machines], members: [...targetLink.members] }],
        environment: { v: 1, id, serverId, projectSourceId: PROJECT_SOURCE_ID, revision: 1,
            owner: { kind: 'team', teamId: DEMO_CAST.team.id }, protection: 'nonProduction', purpose: 'standard',
            deployerMode: 'managers', dataEditorMode: 'off', dataAgentAccess: 'none',
            controllerMachineId: DEMO_MACHINE_ID, runtimeTargetLinkId: targetLinkId,
            ...contentReference, contentArtifactId: 'demo-artifact-environment',
            capabilities: { role: 'reader', read: true, deploy: false, editData: false, manage: false,
                manageBindings: false, manageTargets: false, delete: false },
            createdByAccountId: DEMO_CAST.maya.id, createdAtMs: at, updatedAtMs: at,
        },
    } satisfies DeploymentEnvironmentGetResultV1;
    const receipt = {
        ok: true, deployment: { v: 1, id: deploymentId, environmentId: id, targetLinkId, revision: 1,
            operation: 'deploy', state: 'succeeded', requestKey: 'demo-deploy-northstar',
            requestedByAccountId: DEMO_CAST.leo.id, actionOperationId: 'demo-deployment-operation',
            requestedAtMs: at, startedAtMs: at + 1000, settledAtMs: at + 48_000,
            ...contentReference, contentArtifactId: 'demo-artifact-deployment-receipt',
        },
    } satisfies z.infer<typeof DeploymentReceiptGetResultV1Schema>;
    const definition = { kind: 'folder', workspaceId: CHECKOUT_WORKSPACE_ID,
        compose: { path: 'compose.yaml', profiles: [], services: ['storefront'], primaryService: 'storefront' },
    } satisfies z.infer<typeof DeploymentFolderDefinitionV1Schema>;
    const targetContent: DeploymentTargetLinkContentV1 = {};
    const environmentContent = { name: 'Northstar storefront', retainPreviousDeployments: 1,
        definition, bindings: [] };
    const sourceIntent = { ...definition, manifestFingerprint: `sha256:${'8'.repeat(64)}`,
        excludedPaths: [], fileCount: 6, totalBytes: 2048 };
    const buildLog = ['Building the Northstar storefront\nCache token: [redacted]\n',
        'Checkout checks passed\nImage published\n'];
    const receiptContent: DeploymentOwnServerContentV1 = {
        sourceIntent,
        sourceMethod: 'upload', commitSubject: 'Fit the order summary on phones',
        machines: [DEMO_MACHINE_ID], buildMachineId: DEMO_MACHINE_ID, onFailure: 'rollbackAll',
        images: [], machineResults: [{ machineId: DEMO_MACHINE_ID, installationId: DEMO_INSTALLATION_ID,
            activation: 'succeeded', health: 'healthy', steps: [] }],
        steps: [
            { id: 'build', label: 'Build storefront', state: 'succeeded', startedAtMs: at + 1000, settledAtMs: at + 38_000 },
            { id: 'rollout', label: 'Start storefront', state: 'succeeded', startedAtMs: at + 38_000, settledAtMs: at + 48_000 },
        ],
        ownServer: {
            approvedInputBasis: {
                v: 1, environmentId: id, environmentRevision: environment.environment.revision,
                targetLinkId, targetLinkRevision: targetLink.revision, sourceIntent, manifestFingerprint: sourceIntent.manifestFingerprint,
                configInputDigests: [], physicalProjectName: 'northstar-storefront', toolVersion: '2.40.1',
                services: definition.compose.services, profiles: definition.compose.profiles,
                members: [{ machineId: DEMO_MACHINE_ID, installationId: DEMO_INSTALLATION_ID }], bindings: [], images: [],
            },
            stageLogs: [{
                machineId: DEMO_MACHINE_ID, installationId: DEMO_INSTALLATION_ID, relativePath: '.happier/deploy.log',
                steps: [{ ref: 'build', range: { start: 0, end: buildLog.join('').length } }],
            }],
        },
    };
    const sourceRevision = 'demo-northstar-logs-v1';
    const logPages = [
        { ok: true, kind: 'build', environmentId: id, deploymentId, targetLinkId, logs: { kind: 'page',
            page: { sourceRevision, text: buildLog[0],
                nextCursor: { sourceRevision, token: 'build-2' }, truncated: false } } },
        { ok: true, kind: 'build', environmentId: id, deploymentId, targetLinkId, logs: { kind: 'page',
            page: { sourceRevision, text: buildLog[1], nextCursor: null, truncated: false } } },
        { ok: true, kind: 'runtime', environmentId: id, deploymentId, targetLinkId, logs: { kind: 'page',
            page: { sourceRevision, text: 'Northstar storefront ready\nGET /health 200\n', nextCursor: null, truncated: false } } },
    ] satisfies z.infer<typeof DeploymentLogsReadSuccessV1Schema>[];
    return { environment, environmentContent, targetLink, targetContent, receipt, receiptContent, logPages };
}

export type DemoStory = {
    nowMs: number;
    serverId: string;
    cast: typeof DEMO_CAST;
    sessionSpec: typeof QA_BED_DEMO_STORY.sessions;
    profile: AccountSelfProfileV1;
    settings: Pick<AccountSettings, 'analyticsOptOut' | 'newSessionAfterSendV1'>;
    organization: SessionOrganizationSnapshot;
    machines: ReturnType<typeof machineRow>[];
    vitals: ReturnType<typeof vitals>;
    machinePools: MachinePoolViewV1[];
    sessions: readonly [V2SessionRecord, V2SessionRecord, V2SessionRecord, V2SessionRecord];
    sessionMessages: { sessionId: string; messages: DemoMessage[] }[];
    featuredSessionId: typeof CHECKOUT.id;
    featuredTurn: DemoMessage[];
    arrival: DemoArrivalStep[];
    pendingApproval: typeof QA_BED_DEMO_STORY.pendingApproval;
    waitingSession: V2SessionRecord;
    ambient: { atMs: number; session: V2SessionRecord; message: DemoMessage }[];
    continuation: typeof APPROVAL_CONTINUATION;
    checkout: typeof DEMO_CHECKOUT;
    discussion: ReturnType<typeof createDiscussion>;
    workflow: ReturnType<typeof createWorkflow>;
    projects: ReturnType<typeof createProjects>;
    board: WorkBoardV1;
    plugins: ReturnType<typeof createPlugins>;
    team: ReturnType<typeof createTeam>;
    deployment: ReturnType<typeof createDeployment>;
    artifacts: ArtifactHttpReadV1[];
    /** The signed-in link to the launch notes: its lookup id and key fragment, as a recipient opens it. */
    signedInLink: { lookupId: string; fragment: string };
};

export function createDemoStory(nowMs: number, serverId = 'demo'): DemoStory {
    const { sessions: sessionSpec, pendingApproval } = QA_BED_DEMO_STORY;
    const featuredTurn = QA_BED_DEMO_STORY.featuredTurn(index => `demo-checkout-${index + 1}`)
        .map((raw, index) => message(`demo-checkout-${index + 1}`, index + 1, nowMs + FEATURED_MESSAGE_AT_MS[index], raw));
    const arrival: DemoArrivalStep[] = [
        { kind: 'message', recordId: featuredTurn[0].id, atMs: 0 },
        { kind: 'thinking', atMs: 0 },
        { kind: 'message', recordId: featuredTurn[1].id, atMs: 1200, textLength: 17 },
        { kind: 'message', recordId: featuredTurn[1].id, atMs: 2600, textLength: 48 },
        ...featuredTurn.slice(1).map(({ id }, index): DemoArrivalStep => ({
            kind: 'message', recordId: id, atMs: FEATURED_MESSAGE_AT_MS[index + 1],
        })),
        { kind: 'approval', requestId: pendingApproval.id, atMs: WAITING_AT_MS },
    ];
    const sessions = [
        createDemoSession(CHECKOUT, 'scout', 'Make checkout work on a phone.', nowMs, 0),
        createDemoSession(ONBOARDING, 'cleo', 'Review the new customer welcome flow.', nowMs - 60_000, 2),
        createDemoSession(PAYMENTS, 'atlas', 'Retry payments without double charging.', nowMs - 120_000, 2),
        createDemoSession(LAUNCH, 'fern', 'Draft the release notes for the Northstar preview.', nowMs - 240_000, 2),
    ] as const;
    const waitAt = nowMs + WAITING_AT_MS;
    const waitingSession: V2SessionRecord = {
        ...sessions[0], seq: featuredTurn.length, updatedAt: waitAt, meaningfulActivityAt: waitAt,
        latestTurnStatus: 'waiting', latestTurnStatusObservedAt: waitAt, pendingPermissionRequestCount: 1,
        pendingRequestObservedAt: waitAt, agentStateVersion: 1,
        agentState: JSON.stringify({ requests: { [pendingApproval.id]: {
            tool: pendingApproval.tool, arguments: pendingApproval.arguments, createdAt: waitAt,
        } }, completedRequests: {} }),
    };
    const ambient = [
        { atMs: 7000, session: sessions[2], text: 'Payment retries are complete. The tests confirm one charge even when delivery is retried.', unread: false },
        { atMs: 11000, session: sessions[1], text: 'Onboarding review is ready. Please confirm the welcome screen copy before we ship.', unread: true },
    ].map(({ atMs, session, text, unread }) => {
        const at = nowMs + atMs;
        const id = `${session.id}-result`;
        const row: V2SessionRecord = { ...session, seq: 3, updatedAt: at, meaningfulActivityAt: at,
            latestTurnStatus: 'completed', latestTurnStatusObservedAt: at, latestReadyEventSeq: 3, latestReadyEventAt: at,
            lastViewedSessionSeq: unread ? 2 : 3, unreadSince: unread ? at : null };
        return { atMs, session: row, message: message(id, 3, at, agentText(id, text)) };
    });
    const sessionMessages = sessions.slice(1).map(session => ({
        sessionId: session.id,
        messages: QA_BED_DEMO_STORY.shortExchange(sessionSpec.find(spec => spec.id === session.id)!.name,
            index => `${session.id}-${index + 1}`).map((raw, index) =>
            message(`${session.id}-${index + 1}`, index + 1, session.updatedAt, raw)),
    }));
    const profile: AccountSelfProfileV1 = {
        id: DEMO_CAST.maya.id, name: DEMO_CAST.maya.name, firstName: 'Maya', lastName: 'Park',
        username: 'mayapark', avatar: null, timestamp: nowMs,
    };
    const organization: SessionOrganizationSnapshot = {
        schemaVersion: SESSION_ORGANIZATION_SNAPSHOT_VERSION, version: 1,
        pins: [], folders: [], folderAssignments: [], tags: [], tagAssignments: [], orderEntries: [], labels: [],
    };
    const machinePools: MachinePoolViewV1[] = [{
        pool: { id: 'fb870500-5049-4ffc-8b64-a60e9f9be201', name: 'Northstar development',
            description: 'Maya’s workstations for Northstar Store.',
            revision: 1, createdAt: nowMs - 604_800_000, updatedAt: nowMs,
            members: [
                { machineId: DEMO_MACHINE_ID, priorityTier: 0, enabled: true, state: 'connected' },
                { machineId: BUILD_MACHINE_ID, priorityTier: 1, enabled: true, state: 'offline' },
            ],
        },
        availability: { state: 'known', connectedCount: 1, enabledCount: 2 },
    }];
    const board: WorkBoardV1 = {
        id: 'fb870500-5049-4ffc-8b64-a60e9f9be202', name: 'Northstar Board',
        source: { picked: sessions.map(({ id }) => ({ kind: 'session', qualifiedId: { serverId, id } })) },
        mode: 'by_status', snap: true, positionsByItemRef: {}, pinnedInSessions: false,
    };
    const review: ReviewArtifactBodyV1 = { v: 1, rounds: [{
        ordinal: 1, state: 'completed', startedAt: nowMs - 120_000, finishedAt: nowMs - 60_000, reviewerIds: [], runs: [],
        summary: 'Passed at 390 px. Check totals and keyboard navigation in preview.',
    }] };
    const deployment = createDeployment(nowMs, serverId);
    return {
        nowMs, serverId, cast: DEMO_CAST, sessionSpec, profile,
        settings: { analyticsOptOut: false, newSessionAfterSendV1: 'open' }, organization,
        machines: [
            machineRow(nowMs, DEMO_MACHINE_ID, { ...QA_BED_DEMO_STORY.machine,
                happyHomeDir: '/Users/maya/.happier', happyCliVersion: '0.3.0-demo', arch: 'arm64', daemonLastKnownStatus: 'running' }, true),
            machineRow(nowMs - 3_600_000, BUILD_MACHINE_ID, { host: 'northstar-build', displayName: 'Northstar build workstation',
                platform: 'linux', homeDir: '/home/maya', happyHomeDir: '/home/maya/.happier', happyCliVersion: '0.3.0-demo',
                arch: 'x64' }, false),
        ],
        vitals: vitals(nowMs), machinePools,
        sessions, sessionMessages, featuredSessionId: CHECKOUT.id, featuredTurn, arrival, pendingApproval, waitingSession,
        ambient, continuation: APPROVAL_CONTINUATION, checkout: DEMO_CHECKOUT,
        discussion: createDiscussion(nowMs, serverId), workflow: createWorkflow(nowMs),
        projects: createProjects(nowMs, serverId), board, plugins: createPlugins(nowMs), team: createTeam(nowMs), deployment,
        signedInLink: { lookupId: 'demo-northstar-notes-link', fragment: '#k=DemoNorthstarNotesLinkKeyNotASecret-demo000' },
        artifacts: [
            artifact(ARTIFACT_LAUNCH_ID, QA_BED_DEMO_STORY.artifact.title, QA_BED_DEMO_STORY.artifact.body, LAUNCH.id, nowMs - 240_000),
            artifact(ARTIFACT_REVIEW_ID, 'Checkout mobile review', JSON.stringify(review), CHECKOUT.id, nowMs - 60_000,
                { kind: REVIEW_ARTIFACT_KIND_V1, v: 1, reviewId: ARTIFACT_REVIEW_ID }),
            artifact(deployment.environment.environment.contentArtifactId, 'Northstar storefront', JSON.stringify(deployment.environmentContent),
                CHECKOUT.id, nowMs - 900_000, { kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1 }),
            artifact(deployment.receipt.deployment.contentArtifactId, 'Storefront deployment', JSON.stringify(deployment.receiptContent),
                CHECKOUT.id, nowMs - 852_000, { kind: DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1, steps: deployment.receiptContent.steps }),
            artifact(deployment.targetLink.contentArtifactId, 'Storefront runtime target', JSON.stringify(deployment.targetContent),
                CHECKOUT.id, nowMs - 900_000, { kind: DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1 }),
        ],
    };
}
