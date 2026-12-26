import type { DeploymentEnvironmentDetailV1, DeploymentEnvironmentHeaderV1, DeploymentEnvironmentContentV1, DeploymentEnvironmentCollectionV1, DeploymentReceiptHistoryV1, DeploymentReceiptPresentationV1, DeploymentReceiptHeaderV1, DeploymentTargetLinkHeaderV1 } from '@happier-dev/deployments/contracts/v1';
import type { DeploymentHealthStatusV1, DeploymentEnvironmentHealthAggregateV1 } from '@happier-dev/protocol/activity/usageNoticeArtifactV1';
import type { DeploymentDomainContentV1 } from '@happier-dev/protocol/deployments/deploymentDomainV1';
import type { DeploymentDomainHeaderV1 } from '@happier-dev/protocol/deployments/deploymentDomainV1';
import type { DeploymentAccountChangeV1, DeploymentEnvironmentListInputV1, DeploymentReceiptListInputV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import type { DeploymentDatabaseSizeV1, DeploymentDomainHealthFactsV1, DeploymentSecretRevisionFactV1 } from '@happier-dev/protocol/deployments/deploymentReadsV1';
import type { DeploymentHealthLeadingCauseV1 } from '../projection/deploymentHealthAggregate.js';
import type { DeploymentMemberVersionV1 } from '../projection/deploymentStepProjection.js';
import type { DeploymentActivityV1, DeploymentChipV1 } from '../projection/deploymentSurfaceFacts.js';
import type { DeploymentReceiptFactsV1, DeploymentReceiptRetainedHistoryV1, selectDeploymentReceiptRetainedHistoryV1 } from '../projection/deploymentReceiptFacts.js';
import type { AutomationDatabaseSubjectReadV1 } from '@happier-dev/protocol/automations/automationSubjectV1';
import type { ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { DatabaseDescriptorV1 } from '@happier-dev/plugin-sdk/database';

/** Local read projection over admitted link and demand-loaded receipt content, never a stored member vector. */
export type DeploymentEnvironmentReadDetailV1 = DeploymentEnvironmentDetailV1 & Readonly<{
    runtimeTargetLink: DeploymentTargetLinkHeaderV1 | null;
    /** Built-in routing addresses from the opened serving receipt; null until observed, [] when observed absent. */
    builtInUrls: DeploymentReceiptFactsV1['builtInUrls'];
    memberVersions: Readonly<Record<string, DeploymentMemberVersionV1>>;
    secretRevisions: readonly Readonly<{ machineId: string; installationId: string; facts: readonly DeploymentSecretRevisionFactV1[] }>[];
    healthFeed?: DeploymentEnvironmentHealthFeedV1;
}>;

/** Current native facts, independent of the historical receipt's captured health. */
export type DeploymentEnvironmentHealthServiceV1 = Readonly<{
    serviceId: string;
    composeService?: string;
    cause?: Extract<DeploymentHealthLeadingCauseV1, { kind: 'service' }>;
    state: DeploymentHealthStatusV1;
    observedAt: number | null;
    reason: string | null;
    name?: string;
    expectedDown?: 'stop';
}>;
export type DeploymentEnvironmentHealthMemberV1 = Readonly<{
    machineId: string;
    installationId: string;
    status: 'loading' | 'ready' | 'unavailable';
    services: readonly DeploymentEnvironmentHealthServiceV1[];
    /** When this device received the native snapshot, if it has no live watch. */
    finiteReadAtMs?: number;
    failure?: DeploymentReadFailureV1;
}>;
export type DeploymentEnvironmentHealthFeedV1 = Readonly<{
    environmentId: string;
    status: 'loading' | 'ready' | 'partial' | 'unavailable';
    members: readonly DeploymentEnvironmentHealthMemberV1[];
    leadingCause?: DeploymentHealthLeadingCauseV1 | null;
}>;

export type DeploymentReadScopeV1 = Readonly<{
    serverId: string;
    accountId: string;
    projectSourceId?: string;
}>;

/** All three facts come from the mounted host surface, never a package timer. */
export type DeploymentReadDemandV1 = Readonly<{
    mounted: boolean; visible: boolean; focused: boolean;
    /** Collection presentations that narrow a page declare the rows whose live health they display. */
    healthEnvironmentIds?: readonly string[];
}>;
export type DeploymentReadFailureV1 = Readonly<{ code: string; retryable: boolean }>
    & Pick<ActionExecuteFailure, 'failureCause' | 'requestId' | 'effectAttempted'>;
export type DeploymentReadResultV1<T> = Readonly<{ ok: true; value: T }> | Readonly<{ ok: false; failure: DeploymentReadFailureV1 }>;
export type DeploymentReadSnapshotV1<T> = Readonly<{
    status: 'idle' | 'loading' | 'ready' | 'unavailable';
    value: T | null;
    failure: DeploymentReadFailureV1 | null;
}>;
export type DeploymentReadLeaseV1<T> = Readonly<{
    getSnapshot(): DeploymentReadSnapshotV1<T>;
    subscribe(listener: () => void): () => void;
    /** Ordinary borrowers join; user-initiated recovery may supersede a stalled read. */
    refresh(options?: Readonly<{ supersede?: boolean }>): Promise<void>;
    setDemand(demand: DeploymentReadDemandV1): void;
    release(): void;
}>;

export type DeploymentCollectionQueryV1 = Readonly<Omit<DeploymentEnvironmentListInputV1,
    'serverId' | 'projectSourceId' | 'projection' | 'environmentIds' | 'previewPullRequestIds'> & {
    /** A Resource observes all matching children, independently of page navigation. */
    allPages?: true;
    /** Only the open database Move chooser needs candidate facts. */
    includeDatabaseMoveCandidates?: true;
    /** A title-only surface opens exact Artifact headers and borrows no private Environment body. */
    namesOnly?: true | 'insights';
    /** Exact visible owner-header demand. Internally [] means no demand. */
    environmentIds?: readonly string[];
    previewPullRequestIds?: readonly string[];
}>;
export type DeploymentHistoryQueryV1 = Readonly<Pick<DeploymentReceiptListInputV1,
    'cursor' | 'limit' | 'state' | 'actorAccountId' | 'operation' | 'attemptsOnly' | 'requestedAtFromMs' | 'requestedAtToMs'>>;
export type DeploymentDomainReadItemV1 = Readonly<{
    domain: DeploymentDomainHeaderV1; title: string; content: DeploymentDomainContentV1;
    health?: DeploymentDomainHealthFactsV1;
    healthUnavailableReason?: string;
}>;
export type DeploymentAccountPageQueryV1 = Readonly<{ cursor?: string | undefined; limit?: number }>;
export type DeploymentAccountDomainPageQueryV1 = DeploymentAccountPageQueryV1 & Readonly<{
    /** Exact visible Domain ids. Internally [] means no demand. */
    domainIds?: readonly string[];
}>;
/** A selected Environment reads its database facts independently of Account page navigation. */
export type DeploymentDataServiceQueryV1 = DeploymentAccountPageQueryV1 & (
    | Readonly<{ environmentId?: undefined; database?: undefined; operationalFacts?: false }>
    | Readonly<{ environmentId: string; database?: string; operationalFacts?: undefined }>
);
export type DeploymentAccountDomainReadItemV1 = DeploymentDomainReadItemV1 & Readonly<{
    environment: DeploymentEnvironmentHeaderV1; environmentTitle: string; projectSourceName: string | null;
}>;
export type DeploymentWorkbenchTargetReadV1 =
    | Readonly<{ ok: true; value: DatabaseDescriptorV1 }>
    | Readonly<{ ok: false; failure: DeploymentReadFailureV1 & Pick<ActionExecuteFailure, 'details' | 'failureCause' | 'effectAttempted'> }>;
type DeploymentSelectedDataLinkV1 = Readonly<{
    targetLink: DeploymentTargetLinkHeaderV1;
    content: NonNullable<DeploymentEnvironmentDetailV1['targetLinks'][number]['content']>;
}>;
export type DeploymentSelectedDatabaseV1 =
    | Readonly<{ kind: 'selfHosted'; data: NonNullable<NonNullable<DeploymentEnvironmentContentV1['template']>['data']>[number]; neverDeployed?: true }>
    | Readonly<{ kind: 'managed' | 'detached'; link: DeploymentSelectedDataLinkV1 }>;
type DeploymentSelectedDatabaseDetailV1 = DeploymentEnvironmentDetailV1 & Pick<DeploymentEnvironmentReadDetailV1, 'runtimeTargetLink'>;
export type DeploymentDataServiceReadItemV1<TDetail extends DeploymentSelectedDatabaseDetailV1 = DeploymentSelectedDatabaseDetailV1> = Readonly<{
    environment: DeploymentEnvironmentHeaderV1; title: string; content: DeploymentEnvironmentContentV1 | null;
    projectSourceName?: string | null;
    /** One exact Database route. A null address means the Environment no longer holds that database. */
    selected?: Readonly<{ detail: TDetail; address: DeploymentSelectedDatabaseV1 | null }>;
    databaseSizes?: readonly DeploymentDatabaseSizeV1[];
    /** Keys are the incumbent database page's service or data-link address. */
    databaseSubjects?: Readonly<Record<string, AutomationDatabaseSubjectReadV1>>;
    /** Descriptor discovery can fail independently of the Environment's database facts. */
    databaseSubjectFailure?: DeploymentReadFailureV1;
    /** The descriptor for this selected Database page. */
    workbenchTarget?: DeploymentWorkbenchTargetReadV1;
    /** Custodian-discovered database targets for this Environment's granted Link(s). */
    databaseTargets?: readonly DatabaseDescriptorV1[];
}>;
export type DeploymentAccountReadPageV1<T> = Readonly<{ items: readonly T[]; nextCursor: string | null }>
    & Pick<DeploymentEnvironmentCollectionV1, 'coverage'>;
export type DeploymentAccountDomainReadPageV1 = Omit<DeploymentAccountReadPageV1<DeploymentAccountDomainReadItemV1>, 'nextCursor'> & DeploymentReadPageFactsV1;
export type DeploymentDataServiceReadPageV1 = Omit<DeploymentAccountReadPageV1<DeploymentDataServiceReadItemV1<DeploymentEnvironmentReadDetailV1>>, 'nextCursor'> & DeploymentReadPageFactsV1;
export type DeploymentDomainPageV1 = Readonly<{ items: readonly DeploymentDomainReadItemV1[]; nextCursor: string | null }>
    & Pick<DeploymentEnvironmentCollectionV1, 'coverage'>;
export type DeploymentDomainReadPageV1 = Omit<DeploymentDomainPageV1, 'nextCursor'> & DeploymentReadPageFactsV1;
/** Continuation tokens are request state, never part of a published page's identity. */
export type DeploymentReadPageFactsV1 = Readonly<{ hasNextPage: boolean; hasPreviousPage: boolean }>;
export type DeploymentEnvironmentReadCollectionV1 = Omit<DeploymentEnvironmentCollectionV1, 'nextCursor' | 'items'> & DeploymentReadPageFactsV1 & Readonly<{
    items: readonly (DeploymentEnvironmentCollectionV1['items'][number] & Readonly<{
        chip: DeploymentChipV1 | null;
        healthFeed?: Pick<DeploymentEnvironmentHealthFeedV1, 'leadingCause'>;
    }>)[];
}>;
export type DeploymentCollectionReceiptV1 = NonNullable<DeploymentEnvironmentCollectionV1['items'][number]['currentDeployment']>;
export type DeploymentObservedReceiptV1 = DeploymentReceiptPresentationV1 & Readonly<{
    collectionReceipt?: DeploymentCollectionReceiptV1;
}>;
export type DeploymentReceiptReadDetailV1 = (
    | (Extract<DeploymentReceiptPresentationV1, { content: null }> & Readonly<{ facts: null }>)
    | (Exclude<DeploymentReceiptPresentationV1, { content: null }> & Readonly<{ facts: DeploymentReceiptFactsV1 }>)
) & Readonly<{ chip: DeploymentChipV1 }>;
export type DeploymentHistoryPageV1 = Omit<DeploymentReceiptHistoryV1, 'nextCursor'> & DeploymentReadPageFactsV1;
export type DeploymentRetainedHistoryContextV1 = Omit<DeploymentReceiptRetainedHistoryV1, 'items' | 'complete'>;
export type DeploymentRetainedHistoryFactsV1 = ReturnType<typeof selectDeploymentReceiptRetainedHistoryV1>;
export type DeploymentRetainedHistoryLeaseV1 = DeploymentReadLeaseV1<DeploymentRetainedHistoryFactsV1> & Readonly<{
    setContext(context: DeploymentRetainedHistoryContextV1 | null): void;
}>;
export type DeploymentReadPageLeaseV1<T, PageOption extends string = never> = DeploymentReadLeaseV1<T> & Readonly<{
    nextPage(option?: PageOption): void;
    previousPage(): void;
}>;
export type DeploymentReadOptionsV1 = Readonly<{ signal: AbortSignal }>;

/** The host binds this network boundary to its current authenticated Home. */
export type DeploymentReadTransportV1 = Readonly<{
    listDomainPage?(scope: DeploymentReadScopeV1, query: DeploymentAccountDomainPageQueryV1, options: DeploymentReadOptionsV1): Promise<DeploymentReadResultV1<DeploymentAccountReadPageV1<DeploymentAccountDomainReadItemV1>>>;
    listDataServicePage?(scope: DeploymentReadScopeV1, query: DeploymentDataServiceQueryV1, options: DeploymentReadOptionsV1 & Readonly<{
        previousItems?: readonly DeploymentDataServiceReadItemV1[];
        environmentDetail?: DeploymentEnvironmentReadDetailV1;
        onAdmittedPage?(page: DeploymentAccountReadPageV1<DeploymentDataServiceReadItemV1>): void;
    }>): Promise<DeploymentReadResultV1<DeploymentAccountReadPageV1<DeploymentDataServiceReadItemV1>>>;
    /** One selected Domain page, opened by the host's mode-aware Artifact owner. */
    listDomains?(scope: DeploymentReadScopeV1, environmentId: string, query: DeploymentHistoryQueryV1,
        options: DeploymentReadOptionsV1): Promise<DeploymentReadResultV1<DeploymentDomainPageV1>>;
    /** Metadata-only summary through the same deployment list owner. */
    readActivity?(scope: DeploymentReadScopeV1, options: DeploymentReadOptionsV1): Promise<DeploymentReadResultV1<DeploymentActivityV1>>;
    listEnvironments(scope: DeploymentReadScopeV1, query: DeploymentCollectionQueryV1, options: DeploymentReadOptionsV1): Promise<DeploymentReadResultV1<unknown>>;
    readEnvironment(scope: DeploymentReadScopeV1, environmentId: string, options: DeploymentReadOptionsV1): Promise<DeploymentReadResultV1<unknown>>;
    listHistory(scope: DeploymentReadScopeV1, environmentId: string, query: DeploymentHistoryQueryV1, options: DeploymentReadOptionsV1): Promise<DeploymentReadResultV1<unknown>>;
    readReceipt(scope: DeploymentReadScopeV1, environmentId: string, deploymentId: string, options: DeploymentReadOptionsV1): Promise<DeploymentReadResultV1<unknown>>;
    /** One shared, demand-bound subscription to the existing Machine Services Resource. */
    observeEnvironmentHealth?(scope: DeploymentReadScopeV1, detail: DeploymentEnvironmentReadDetailV1,
        publish: (feed: DeploymentEnvironmentHealthFeedV1, aggregate?: DeploymentEnvironmentHealthAggregateV1) => void, options: DeploymentReadOptionsV1): () => void;
    /** One shared, demand-bound subscription for every Environment currently in a collection page. */
    observeEnvironmentCollectionHealth?(scope: DeploymentReadScopeV1,
        items: readonly DeploymentEnvironmentCollectionV1['items'][number][],
        publish: (environmentId: string, aggregate?: DeploymentEnvironmentHealthAggregateV1, leadingCause?: DeploymentHealthLeadingCauseV1 | null) => void,
        options: DeploymentReadOptionsV1): () => void;
    /** Current saved-check facts for this visible page, independent of its Home metadata read. */
    observeDomainHealth?(scope: DeploymentReadScopeV1, environmentId: string, items: readonly DeploymentDomainReadItemV1[],
        publish: (items: readonly DeploymentDomainReadItemV1[]) => void, options: DeploymentReadOptionsV1 & Readonly<{
            environmentDetail?: Pick<DeploymentEnvironmentReadDetailV1, 'environment' | 'runtimeTargetLink'>;
        }>): () => void;
}>;

export type DeploymentReadInvalidationV1 = DeploymentAccountChangeV1;

export type DeploymentReadControllerV1 = Readonly<{
    scope: DeploymentReadScopeV1;
    acquireDomainPage(query: DeploymentAccountDomainPageQueryV1, demand: DeploymentReadDemandV1): DeploymentReadPageLeaseV1<DeploymentAccountDomainReadPageV1>;
    acquireDataServicePage(query: DeploymentDataServiceQueryV1, demand: DeploymentReadDemandV1): DeploymentReadPageLeaseV1<DeploymentDataServiceReadPageV1>;
    acquireDomains(environmentId: string, query: DeploymentHistoryQueryV1, demand: DeploymentReadDemandV1): DeploymentReadPageLeaseV1<DeploymentDomainReadPageV1>;
    /** The admitted initial page of the exact query, without borrowing demand. */
    getCollectionSnapshot(query: DeploymentCollectionQueryV1): DeploymentReadSnapshotV1<DeploymentEnvironmentReadCollectionV1> | null;
    acquireCollection(query: DeploymentCollectionQueryV1, demand: DeploymentReadDemandV1):
        DeploymentReadPageLeaseV1<DeploymentEnvironmentReadCollectionV1, 'includeTotal'>;
    /** One exact, revisable selection owned by a mounted title reader. */
    acquireEnvironmentTitles(environmentIds: readonly string[], demand: DeploymentReadDemandV1):
        DeploymentReadLeaseV1<DeploymentEnvironmentCollectionV1> & Readonly<{ select(environmentIds: readonly string[]): void }>;
    acquireActivity(demand: DeploymentReadDemandV1): DeploymentReadLeaseV1<DeploymentActivityV1>;
    acquireEnvironment(environmentId: string, demand: DeploymentReadDemandV1,
        options?: Readonly<{ health?: boolean | string }>): DeploymentReadLeaseV1<DeploymentEnvironmentReadDetailV1>;
    acquireHistory(environmentId: string, query: DeploymentHistoryQueryV1, demand: DeploymentReadDemandV1): DeploymentReadPageLeaseV1<DeploymentHistoryPageV1>;
    acquireRetainedHistory(environmentId: string, demand: DeploymentReadDemandV1): DeploymentRetainedHistoryLeaseV1;
    acquireReceipt(environmentId: string, deploymentId: string, demand: DeploymentReadDemandV1): DeploymentReadLeaseV1<DeploymentReceiptReadDetailV1>;
    acquireReceiptChip(environmentId: string, deploymentId: string, demand: DeploymentReadDemandV1): DeploymentReadLeaseV1<DeploymentChipV1>;
    hasEnvironment(environmentId: string): boolean;
    hasActiveReceipt(environmentId: string, deploymentId: string): boolean;
    receiveReceiptObservation(projectSourceId: string | undefined, environmentId: string, deploymentId: string,
        deployment: DeploymentReceiptHeaderV1 | null, presentation?: DeploymentCollectionReceiptV1): void;
    invalidate(hint: DeploymentReadInvalidationV1 | readonly DeploymentReadInvalidationV1[]): void;
    /** Existing saved-resource push, narrowed to bound Environments when resource ids are supplied. */
    invalidateSavedSecrets(resourceIds?: readonly string[]): void;
    /** Connection repair or explicit refresh supersedes stale reads, only for active demand. */
    refreshDemanded(): Promise<void>;
    /** A new Home, Account, Source authority or target-currentness basis gets a new controller. */
    retire(): void;
}>;
