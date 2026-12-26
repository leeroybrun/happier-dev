import { useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Image } from 'react-native';
import type { QualifiedConnectedAccountRef } from '@happier-dev/plugin-sdk/connected-accounts';
import { isPluginError } from '@happier-dev/plugin-sdk/errors';
import type { PluginUiContextEnrichmentV1, PluginUiHostApi } from '@happier-dev/plugin-sdk/ui';
import {
  Badge,
  Button,
  Checkbox,
  ContentInset,
  Heading,
  Item,
  ItemGroup,
  PageHeader,
  Row,
  ScrollArea,
  Select,
  Stack,
  Surface,
  Text,
  TextField,
  Toggle,
  usePluginHostApi,
  usePluginUiFocusTarget,
  usePluginTranslation,
  usePublishCurrentUiContext,
} from '@happier-dev/plugin-ui';
import {
  accountKey,
  socialDraftTargets,
  type SocialAccountFacts,
  type SocialCampaign,
  type SocialDraftTarget,
  type SocialNetworkOverride,
  type SocialOptionalPlugin,
} from '../model.js';
import { SOCIAL_PLUGIN_ID } from '../../actionIds.js';
import { nativeProvider } from '../../providerRegistry.js';
import type { SocialComposeMedia } from '../../composeLaunch.js';
import { exactComposeAccount, type PublishComposeInput } from '../../composePublication.js';
import type { StoredAttachment } from '../../postRecords.js';
import { readCampaignKeywordLists, useSocialRead, type HostedCredentialChoice, type SocialDraftEntry } from '../surfaceData.js';
import { useDraftAutosave, type SocialDraftContent, type SocialDraftSlot, type SocialDraftStore } from './draftAutosave.js';
import { fileName, ThreadPreview, type SocialNetworkMark } from './PostDetail.js';
import { SocialScheduleTime, useSocialScheduleTime } from './SocialScheduleTime.js';
import {
  accountTitle,
  formatLocalizedNumber,
  networkLabelForAccounts,
  networkName,
  type SocialClock,
  type SocialTranslate,
} from './postWords.js';

/** A project the page can schedule from: an Automation already runs there (`post-schedule`'s `project`). */
export type SocialScheduleProject = Readonly<{ machineId: string; directory: string; workspaceRefId?: string }>;

/** What the Composer hands its owner: one draft, the accounts it goes to, its campaign and when. */
export type SocialComposerDraft = Readonly<{
  text: string;
  accounts: readonly QualifiedConnectedAccountRef[];
  campaign?: string;
  keywordListIds?: readonly string[];
  /** `null`: post now. */
  scheduledAt: number | null;
  /** The project whose Machine sends a scheduled post; absent, scheduling needs a Session in a project. */
  project?: SocialScheduleProject;
  /** Existing SEO site chosen for Home publication. The server verifies its current Cloud placement. */
  siteId?: string;
  attributionSiteId?: string;
  cloudCredentials?: Readonly<Record<string, Readonly<{ resourceId: string; revision: number }>>>;
  /** Verified attachments (`media/prepare` digests) that go out with the text; absent when none is attached. */
  media?: readonly StoredAttachment[];
  /** Per network (service local id), the one part's own copy, as `post-publish` and `post-schedule` take it. */
  overridesByNetwork?: Readonly<Record<string, readonly [SocialNetworkOverride]>>;
}>;

/** The one part the publish Action receives for a Composer draft, its attached media included. */
export function socialComposerParts(draft: SocialComposerDraft) {
  return [{ text: draft.text, ...(draft.media?.length ? { media: draft.media } : {}) }];
}

/** What to attach: a file in a known project (a page has no workspace of its own). Design brings its own images. */
export type SocialMediaSource = Readonly<{ path: string; project: SocialScheduleProject }>;

export type TargetSettlement = 'published' | 'scheduled' | 'approvalRequested' | 'unconfirmed' | 'partial'
  | Readonly<{ status: 'failed'; code: string }>;
export type SocialComposerSubmission = Readonly<{
  complete: boolean;
  settled: ReadonlyMap<string, TargetSettlement>;
  /** The draft went to an agent Session to finish (scheduling needs a project); nothing is queued yet. */
  handoff?: 'session';
}>;

type ImageReceipt = { artifactId: string; revision: NonNullable<StoredAttachment['artifactRevision']> };

function imageReceipt(media: StoredAttachment): ImageReceipt | undefined {
  return media.artifactId && media.artifactRevision && (media.mimeType === 'image/png' || media.mimeType === 'image/jpeg')
    ? { artifactId: media.artifactId, revision: media.artifactRevision } : undefined;
}

function imageKey({ artifactId, revision }: ImageReceipt): string {
  return JSON.stringify([artifactId, revision.bodyVersion, revision.headerVersion]);
}

export type SocialComposerIntents = Readonly<{
  /** Submit through the Social Actions under the person's Approval settings. */
  submit: (draft: SocialComposerDraft, tracked?: PublishComposeInput) => Promise<SocialComposerSubmission>;
  previewLinks?: (draft: SocialComposerDraft, keys: ReadonlyMap<string, string>) => Promise<PublishComposeInput | null>;
  requestScheduledSites?: () => void;
  /** Open Happier SEO's Growth page on its Add a site form. */
  addSite?: () => void;
  nextSlot?: (accounts: readonly QualifiedConnectedAccountRef[], localTime: string) => Promise<number | null>;
  requestCloudCredentials?: () => void;
  /** Open Happier Design to make this post's image; its Send to Social returns to this draft with the image attached. */
  designVisual: (draft: SocialComposerDraft, draftId?: string) => void;
  draftStore?: SocialDraftStore;
  /** Verify a project file through `media/prepare`; `null` when it was refused (the owner says why). */
  prepareMedia?: (source: SocialMediaSource) => Promise<StoredAttachment | null>;
  previewImage?: (receipt: ImageReceipt, signal: AbortSignal) => Promise<string | null>;
  /** Leave the Composer; `posted` names what a fully settled submission sent. */
  close: (posted?: SocialComposerPosted) => void;
}>;

/** How many accounts a fully settled Composer draft posted to, scheduled and left for approval, for the posts page to confirm. */
export type SocialComposerPosted = Readonly<Record<'published' | 'scheduled' | 'approvalRequested', number>>;

/** The post is with this account's network or its schedule. An open approval or an unknown outcome may still come to nothing. */
function reached(value: TargetSettlement | undefined) {
  return value === 'published' || value === 'scheduled' || value === 'partial';
}

/** Accounts per outcome once every account this draft addressed settled, across retries; otherwise the Composer stays open. */
function postedOutcomes(settled: ReadonlyMap<string, TargetSettlement>): SocialComposerPosted | undefined {
  const posted = { published: 0, scheduled: 0, approvalRequested: 0 };
  for (const value of settled.values()) {
    if (typeof value === 'object' || value === 'unconfirmed' || value === 'partial') return undefined;
    posted[value] += 1;
  }
  return posted;
}

export type SocialComposerProps = Readonly<{
  accounts: readonly SocialAccountFacts[];
  /** Campaigns already tagged on posts, so a known tag brings its Keyword Lists with it. */
  campaigns: readonly SocialCampaign[];
  clock: SocialClock;
  networkMark: SocialNetworkMark;
  narrow: boolean;
  /** What the page has to say (a failed read, no connected account), under the title. */
  notices?: ReactNode;
  design: SocialOptionalPlugin;
  /** Whether Happier SEO is present, so the composer can offer to track links for one of its Sites. */
  seo: SocialOptionalPlugin;
  intents: SocialComposerIntents;
  contextHost?: Pick<PluginUiHostApi, 'publishCurrentUiContext'>;
  /** Images handed over with the new post (Happier Design's Send to Social). */
  initialMedia?: readonly SocialComposeMedia[];
  /** The post text carried through Design visual and back. */
  initialText?: string;
  /** The saved draft this post continues; `initialMedia` is added to its own images. */
  initialDraft?: SocialDraftEntry;
  /** Where a new post is saved; absent, it gets an id of its own. */
  slot?: SocialDraftSlot;
  /** Projects a scheduled post can be sent from; empty, scheduling is handed to a Session. */
  projects?: readonly SocialScheduleProject[];
  sites?: readonly Readonly<{ id: string; displayName: string }>[];
  cloudCredentials?: Readonly<Record<string, readonly HostedCredentialChoice[]>>;
}>;

function mediaKind(attachment: StoredAttachment): string {
  const type = attachment.mimeType ?? attachment.path.slice(attachment.path.lastIndexOf('.') + 1);
  return (type.includes('/') ? type.slice(type.indexOf('/') + 1) : type).toUpperCase();
}

/** Alt text and the public link are optional in the stored part, never empty. */
function sentMedia(attachment: SocialComposeMedia): StoredAttachment {
  const { altText, mediaDeliveryUrl, designReport: _designReport, ...rest } = attachment;
  const alt = altText?.trim();
  const link = mediaDeliveryUrl?.trim();
  return { ...rest, ...(alt ? { altText: alt } : {}), ...(link ? { mediaDeliveryUrl: link } : {}) };
}

const DESIGN_VISUAL_CHECKS = ['contrast', 'safeZone', 'imageResolution'] as const;

function DesignPreflightSummary({ images, missingAlt }: Readonly<{
  images: readonly { report: NonNullable<SocialComposeMedia['designReport']> }[];
  missingAlt: boolean;
}>) {
  const t = usePluginTranslation();
  const labels = {
    contrast: t('plugins.social.compose.designChecks.contrast', 'Contrast AA'),
    safeZone: t('plugins.social.compose.designChecks.safeZone', 'Safe zone'),
    imageResolution: t('plugins.social.compose.designChecks.imageResolution', 'Image resolution'),
  };
  const words = {
    issues: t('plugins.social.compose.designChecks.issues', 'Issues'),
    not_checked: t('plugins.social.compose.designChecks.notChecked', 'Not checked'),
    passed: t('plugins.social.compose.designChecks.passed', 'Passed'),
  };
  return (
    <Row gap="small" align="center" wrap testID="social.compose.designPreflight">
      <Text variant="meta" value={t('plugins.social.compose.designChecks', 'Design checks')} />
      {DESIGN_VISUAL_CHECKS.map(check => {
        const statuses = images.map(({ report }) => report.checks?.[check] ?? 'not_checked');
        const status = statuses.includes('issues') ? 'issues' : statuses.includes('not_checked') ? 'not_checked' : 'passed';
        return <Text key={check} variant="meta" tone={status === 'issues' ? 'warning' : 'secondary'}
          value={t('plugins.social.compose.designChecks.result', '{check}: {status}', { check: labels[check], status: words[status] })} />;
      })}
      <Text variant="meta" tone={missingAlt ? 'warning' : 'secondary'} value={missingAlt
        ? t('plugins.social.compose.designChecks.missingAlt', 'Missing alt text')
        : t('plugins.social.compose.designChecks.result', '{check}: {status}', {
          check: t('plugins.social.compose.designChecks.altText', 'Alt text'), status: words.passed })} />
    </Row>
  );
}

type OverrideDraft = Readonly<{ text: string; title: string }>;

/** The typed per-network copy: an empty field means the shared text, so it is left out. */
function networkOverrides(drafts: Readonly<Record<string, OverrideDraft>>, networks: readonly string[]) {
  const overrides: Record<string, SocialNetworkOverride> = {};
  for (const network of networks) {
    const draft = drafts[network];
    const text = draft?.text.trim();
    const title = draft?.title.trim();
    if (text || title) overrides[network] = { ...(text ? { text } : {}), ...(title ? { article: { title } } : {}) };
  }
  return overrides;
}

/** The copy each network was given, back in the fields it was typed in. */
function overrideFields(overrides: SocialComposerDraft['overridesByNetwork']): Record<string, OverrideDraft> {
  return Object.fromEntries(Object.entries(overrides ?? {}).map(([network, [copy]]) =>
    [network, { text: copy?.text ?? '', title: copy?.article?.title ?? '' }]));
}

/** The images a draft holds, then those just handed over; one that is already there is not added twice. */
function initialImages(draft: SocialDraftContent | undefined, added: readonly SocialComposeMedia[]): readonly SocialComposeMedia[] {
  const kept = (draft?.media ?? []) as readonly SocialComposeMedia[];
  const known = new Set(kept.map(({ artifactId, sha256 }) => `${artifactId}:${sha256}`));
  return [...kept, ...added.filter(({ artifactId, sha256 }) => !known.has(`${artifactId}:${sha256}`))];
}

function projectKey(project: SocialScheduleProject) {
  return JSON.stringify([project.machineId, project.directory]);
}

function targetAccount(account: SocialAccountFacts): QualifiedConnectedAccountRef {
  return { accountId: account.id, service: account.service ?? { pluginId: SOCIAL_PLUGIN_ID, localId: account.network } };
}

function targetKey(account: SocialAccountFacts) {
  const { accountId, service } = targetAccount(account);
  return accountKey(accountId, service.localId, service.pluginId);
}

function targetLine(t: SocialTranslate, target: SocialDraftTarget, images: number, settlement?: TargetSettlement): string {
  if (settlement === 'published') return t('plugins.social.compose.published', 'Published');
  if (settlement === 'scheduled') return t('plugins.social.compose.scheduled', 'Scheduled');
  if (settlement === 'approvalRequested') return t('plugins.social.compose.approvalRequested', 'Awaiting approval');
  if (settlement === 'partial')
    return t('plugins.social.compose.partial', 'Published in part. Open the post in History to continue.');
  if (typeof settlement === 'object')
    return t('plugins.social.compose.failed', 'Publication failed ({code}).', { code: settlement.code });
  if (settlement === 'unconfirmed')
    return t('plugins.social.compose.unconfirmed', 'Publication unconfirmed. Check the profile before trying again.');
  if (target.account.reconnectRequired)
    return t(
      'plugins.social.compose.reconnect',
      'Reconnect it in Settings to post',
    );
  if (target.requirement === 'media_required')
    return t('plugins.social.compose.mediaRequired', 'Instagram requires an image or video.');
  if (target.requirement === 'article_title_required')
    return t('plugins.social.compose.articleTitleRequired', 'DEV requires an article title. Add one under Per-network copy.');
  if (target.needsPublicMediaLink)
    return images > 1
      ? t('plugins.social.compose.publicLinks', '{network} needs a public image link to publish these images.', {
          network: networkName(target.account.network, target.account.networkLabel),
        })
      : t('plugins.social.compose.publicLink', '{network} needs a public image link to publish this image.', {
          network: networkName(target.account.network, target.account.networkLabel),
        });
  const attached = images === 0 ? '' : images === 1
    ? ` · ${t('plugins.social.compose.oneImage', '1 image')}`
    : ` · ${t('plugins.social.compose.images', '{count} images', { count: images })}`;
  if (target.count === null || target.max === null)
    return `${networkName(target.account.network, target.account.networkLabel)}${attached}`;
  const count = `${formatLocalizedNumber(target.count)}/${formatLocalizedNumber(target.max)}`;
  return target.state === 'over'
    ? t('plugins.social.compose.over', '{network} · {count}, over the limit', {
        network: networkName(target.account.network, target.account.networkLabel),
        count,
      })
    : `${networkName(target.account.network, target.account.networkLabel)} · ${count}${attached}`;
}

/** The placeholder is not the person's post, so nothing counts it. */
function unmeasured({ constraints: _constraints, ...account }: SocialAccountFacts): SocialAccountFacts {
  return account;
}

/**
 * Posts → New post: write it once, choose the accounts, and see each network's own version before it goes. The
 * counts are each network's unit from `account.info`; publishing and scheduling are the shipped Social Actions, so
 * the person's Approval settings decide what asks first.
 */
export function SocialComposer(props: SocialComposerProps): ReactElement {
  const t = usePluginTranslation();
  const attachmentSource = usePluginUiFocusTarget();
  const { clock } = props;
  const initialDraft = props.initialDraft?.draft;
  const [slot] = useState<SocialDraftSlot>(() => props.initialDraft?.slot ?? props.slot ?? { id: globalThis.crypto.randomUUID() });
  const [text, setText] = useState(initialDraft?.text ?? props.initialText ?? '');
  const [selected, setSelected] = useState<readonly string[]>(() =>
    initialDraft ? initialDraft.accounts.map(({ accountId, service }) => accountKey(accountId, service.localId, service.pluginId))
    : props.accounts
      .filter((account) => !account.reconnectRequired)
      .map(targetKey),
  );
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [images, setImages] = useState<ReadonlyMap<string, string>>(new Map());
  const [imageStatus, setImageStatus] = useState<'idle' | 'loading' | 'failed'>('idle');
  const previewRequest = useRef<AbortController | null>(null);
  useEffect(() => () => previewRequest.current?.abort(), []);
  const [campaign, setCampaign] = useState(initialDraft?.campaign ?? '');
  const [keywordSelection, setKeywordSelection] = useState<{ campaign: string; ids: readonly string[] } | undefined>(() =>
    initialDraft?.campaign ? { campaign: initialDraft.campaign, ids: initialDraft.keywordListIds ?? [] } : undefined);
  const host = usePluginHostApi();
  const tag = campaign.trim();
  const [keywordLists, reloadKeywordLists] = useSocialRead(host, tag ? readCampaignKeywordLists : null);
  const [when, setWhen] = useState<'now' | 'schedule'>('now');
  const scheduleTime = useSocialScheduleTime(clock.now + 3_600_000);
  const [busy, setBusy] = useState(false);
  const [settled, setSettled] = useState<SocialComposerSubmission['settled']>(() => new Map());
  const [handedOff, setHandedOff] = useState(false);
  const [media, setMedia] = useState<readonly SocialComposeMedia[]>(() => initialImages(initialDraft, props.initialMedia ?? []));
  // The last removed image and its place, so Undo restores it exactly; the draft owns it, nothing is saved.
  const [removed, setRemoved] = useState<Readonly<{ entry: SocialComposeMedia; index: number }> | null>(null);
  const [filePath, setFilePath] = useState('');
  const [preparing, setPreparing] = useState(false);
  const [overrideDrafts, setOverrideDrafts] = useState<Readonly<Record<string, OverrideDraft>>>(() => overrideFields(initialDraft?.overridesByNetwork as SocialComposerDraft['overridesByNetwork']));
  const projects = props.projects ?? [];
  const [projectId, setProjectId] = useState<string | null>(null);
  const [sendFrom, setSendFrom] = useState<'machine' | 'cloud'>('machine');
  const [siteId, setSiteId] = useState<string | null>(null);
  const [trackingAsked, setTrackingAsked] = useState(false);
  const [trackedPreview, setTrackedPreview] = useState<Readonly<{ input: string; value: PublishComposeInput }> | null>(null);
  const [trackingBusy, setTrackingBusy] = useState(false);
  const trackingKeys = useRef(new Map<string, string>());

  const [selectedCredentials, setSelectedCredentials] = useState<Readonly<Record<string, string>>>({});
  const project = projects.find((entry) => projectKey(entry) === projectId) ?? projects[0];
  const cloudSite = props.sites?.find(site => site.id === siteId) ?? props.sites?.[0];
  const projectOptions = projects.map((entry) => ({ value: projectKey(entry), label: entry.directory }));
  const overrides = useMemo(
    () => networkOverrides(overrideDrafts, Object.keys(overrideDrafts)),
    [overrideDrafts],
  );
  const cloudAvailable = Boolean(props.sites?.length);
  const homeDelivery = when === 'schedule' && sendFrom === 'cloud' && cloudAvailable;
  const all = useMemo(
    () =>
      socialDraftTargets({
        text,
        accounts: props.accounts,
        selected: props.accounts.map((account) => account.id),
        media,
        overrides,
        homeDelivery,
      }),
    [props.accounts, text, media, overrides, homeDelivery],
  );
  const chosen = all.filter(
    (target) =>
      selected.includes(targetKey(target.account)) && typeof settled.get(targetKey(target.account)) !== 'string' && !target.account.reconnectRequired,
  );
  const chosenCredentials: Record<string, { resourceId: string; revision: number }> = {};
  for (const target of chosen) {
    const key = targetKey(target.account);
    const selected = props.cloudCredentials?.[key]?.find(candidate => candidate.resourceId === selectedCredentials[key]);
    if (selected) chosenCredentials[key] = { resourceId: selected.resourceId, revision: selected.revision };
  }
  const networks = [...new Set(chosen.map((target) => target.account.network))];
  const { nextSlot } = props.intents;
  const sentOverrides = networkOverrides(overrideDrafts, networks);
  const linkNeeded = chosen.some((target) => target.needsPublicMediaLink);
  const over = chosen.filter((target) => target.state === 'over');
  const missingRequirement = chosen.some((target) => target.requirement !== null);
  const unlinked = chosen.filter((target) => target.needsPublicMediaLink);
  const nextDesignPreflight = useMemo(() => media.flatMap(attachment => {
    const report = attachment.designReport;
    if (report === undefined) return [];
    return [{ artifactId: attachment.artifactId, artifactRevision: attachment.artifactRevision,
      report, altTextMissing: !attachment.altText?.trim() }];
  }), [media]);
  const [designPreflight, setDesignPreflight] = useState(nextDesignPreflight);
  // Keep the host context stable while a person edits ALT without changing whether it is missing.
  if (nextDesignPreflight !== designPreflight && (
    nextDesignPreflight.length !== designPreflight.length
    || nextDesignPreflight.some((next, index) => {
      const current = designPreflight[index]!;
      return next.report !== current.report
        || next.artifactId !== current.artifactId
        || next.artifactRevision.headerVersion !== current.artifactRevision.headerVersion
        || next.artifactRevision.bodyVersion !== current.artifactRevision.bodyVersion
        || next.altTextMissing !== current.altTextMissing;
    })
  )) {
    setDesignPreflight(nextDesignPreflight);
  }
  const designContext = useMemo<PluginUiContextEnrichmentV1 | null>(() => designPreflight.length > 0
    ? { detail: { designPreflight } }
    : null, [designPreflight]);
  usePublishCurrentUiContext(props.contextHost, designContext);
  const missingDesignAlt = designPreflight.some(image => image.altTextMissing);
  // Design checks inform; the person still decides to post.
  const designWarnings = missingDesignAlt || designPreflight.some(({ report }) => report.issues.length > 0);
  const preview =
    chosen.find((target) => targetKey(target.account) === previewId) ?? chosen[0];
  const known = props.campaigns.find((entry) => entry.tag === tag);
  const choices = keywordLists?.status === 'fulfilled' ? keywordLists.value : undefined;
  const keywordListsUnavailable = keywordLists?.status === 'rejected' && isPluginError(keywordLists.reason)
    && [keywordLists.reason, ...keywordLists.reason.diagnostics ?? []].some(({ code }) =>
      code === 'plugin_action_not_found' || code === 'plugin_action_disabled' || code === 'plugin_surface_action_projection_unavailable');
  const selectedKeywordLists = keywordSelection?.campaign === tag ? keywordSelection.ids : known?.keywordListIds ?? [];
  const attachedKeywordLists = keywordListsUnavailable ? [] : choices
    ? selectedKeywordLists.filter(id => choices.some(list => list.id === id)) : selectedKeywordLists;
  const scheduledAt = when === 'schedule' ? scheduleTime.instant : null;
  const draft: SocialComposerDraft = {
    text: text.trim(),
    accounts: chosen.map((target) => targetAccount(target.account)),
    ...(tag === '' ? {} : { campaign: tag }),
    ...(attachedKeywordLists.length > 0
      ? { keywordListIds: attachedKeywordLists }
      : {}),
    scheduledAt,
    ...(scheduledAt !== null && project ? { project } : {}),
    ...(siteId && props.sites?.some(site => site.id === siteId) && props.intents.previewLinks ? { attributionSiteId: siteId } : {}),
    ...(scheduledAt !== null && sendFrom === 'cloud' && cloudSite
      ? { siteId: cloudSite.id, cloudCredentials: chosenCredentials } : {}),
    ...(media.length > 0 ? { media: media.map(sentMedia) } : {}),
    ...(Object.keys(sentOverrides).length > 0
      ? { overridesByNetwork: Object.fromEntries(Object.entries(sentOverrides).map(([network, override]) => [network, [override] as const])) }
      : {}),
  };
  const accountRefs = new Map([...initialDraft?.accounts ?? [], ...props.accounts.map(targetAccount)].map(ref =>
    [accountKey(ref.accountId, ref.service.localId, ref.service.pluginId), ref] as const));
  const written = text.trim() !== '' || tag !== '' || media.length > 0 || Object.keys(overrides).length > 0;
  // Reopened, the draft addresses only accounts that surely have not got the post, so posting again cannot repeat it.
  const keptFor = (outcomes: SocialComposerSubmission['settled']): SocialDraftContent | null => !written ? null : {
    text,
    accounts: selected.filter(key => typeof outcomes.get(key) !== 'string').flatMap(key => accountRefs.get(key) ?? []),
    ...(tag ? { campaign: tag } : {}),
    ...(tag && selectedKeywordLists.length > 0 ? { keywordListIds: [...selectedKeywordLists] } : {}),
    ...(media.length > 0 ? { media: media.map(entry => ({ ...sentMedia(entry),
      ...(entry.designReport === undefined ? {} : { designReport: entry.designReport }) })) } : {}),
    ...(Object.keys(overrides).length > 0
      ? { overridesByNetwork: Object.fromEntries(Object.entries(overrides).map(([network, copy]) => [network, [copy]])) } : {}),
  };
  const kept = keptFor(settled);
  const autosave = useDraftAutosave(slot, kept, initialDraft !== undefined && props.initialDraft?.work !== 'saveFailed'
    && media.length === (initialDraft.media?.length ?? 0), props.intents.draftStore);
  const trackingInput = draft.attributionSiteId && JSON.stringify([draft.attributionSiteId, draft.accounts,
    draft.text, draft.campaign, draft.keywordListIds, draft.media, draft.overridesByNetwork]);
  const tracked = trackingInput && trackedPreview?.input === trackingInput ? trackedPreview.value : undefined;
  const trackedPart = preview && tracked?.targets.find(target => {
    const account = exactComposeAccount(target);
    return accountKey(account.accountId, account.service.localId, account.service.pluginId) === targetKey(preview.account);
  })?.parts;

  async function prepareTracking() {
    if (!trackingInput || !props.intents.previewLinks) return;
    if (tracked) return tracked;
    setTrackingBusy(true);
    try {
      const value = await props.intents.previewLinks(draft, trackingKeys.current);
      if (!value) return;
      for (const target of value.targets) {
        if (!target.publicToken) continue;
        const account = exactComposeAccount(target);
        trackingKeys.current.set(accountKey(account.accountId, account.service.localId, account.service.pluginId), target.publicToken);
      }
      setTrackedPreview({ input: trackingInput, value });
      return value;
    } finally {
      setTrackingBusy(false);
    }
  }
  const attach = async () => {
    const path = filePath.trim();
    if (!path || !project || !props.intents.prepareMedia) return;
    setPreparing(true);
    try {
      const prepared = await props.intents.prepareMedia({ path, project });
      if (prepared) {
        setMedia((current) => [...current, prepared]);
        setFilePath('');
      }
    } finally {
      setPreparing(false);
    }
  };
  const setOverride = (network: string, field: keyof OverrideDraft, value: string) =>
    setOverrideDrafts((current) => ({
      ...current,
      [network]: { text: current[network]?.text ?? '', title: current[network]?.title ?? '', [field]: value },
    }));
  const ready =
    draft.text !== '' &&
    chosen.length > 0 &&
    over.length === 0 &&
    !missingRequirement &&
    unlinked.length === 0 &&
    (when !== 'schedule' || sendFrom !== 'cloud' || project !== undefined) &&
    (when !== 'schedule' || sendFrom !== 'cloud' || (cloudSite !== undefined &&
      chosen.every(target => nativeProvider(target.account.network)?.cloudEligible === true) &&
      chosen.every(target => chosenCredentials[targetKey(target.account)] !== undefined) &&
      media.every(attachment => attachment.artifactId && attachment.artifactRevision))) &&
    (when === 'now' || scheduledAt !== null);
  const hint =
    chosen.length === 0
      ? (settled.size === 0 ? t('plugins.social.compose.hint.none', 'Choose at least one account') : null)
      : when === 'schedule' && sendFrom === 'cloud' && project === undefined
        ? t('plugins.social.compose.hint.project', 'Choose a Machine project to prepare this scheduled post.')
      : missingRequirement
        ? t('plugins.social.compose.hint.requirements', 'Deselect accounts whose requirements this draft does not meet.')
        : over.length > 0
          ? t(
              'plugins.social.compose.hint.over',
              '{ready} ready · {network} is over its limit',
              {
                ready: chosen.length - over.length,
                network: networkName(over[0]!.account.network, over[0]!.account.networkLabel),
              },
            )
          : unlinked.length > 0
            ? t(
                'plugins.social.compose.hint.publicLink',
                '{network} needs a public image link. Deselect it to post to the others.',
                { network: networkName(unlinked[0]!.account.network, unlinked[0]!.account.networkLabel) },
              )
            : designWarnings
              ? t('plugins.social.compose.hint.designWarnings', '{count} ready · Design warnings are under each image', { count: chosen.length })
              : t('plugins.social.compose.hint.ready', '{count} ready', { count: chosen.length });
  const primary =
    when === 'now' && settled.size > 0 && chosen.length === 0
      ? null
      : when === 'now'
      ? settled.size > 0
        ? chosen.length === 1 ? t('plugins.social.compose.retryOne', 'Retry 1 account')
          : t('plugins.social.compose.retry', 'Retry {count} accounts', { count: chosen.length })
        : chosen.length === 1 ? t('plugins.social.compose.postNowOne', 'Post to 1 account')
          : t('plugins.social.compose.postNow', 'Post to {count} accounts', { count: chosen.length })
      : chosen.length === 1 ? t('plugins.social.compose.scheduleOne', 'Schedule 1 post') : t('plugins.social.compose.schedule', 'Schedule {count} posts', {
          count: chosen.length,
        });

  const pendingImages = new Map<string, ImageReceipt>();
  if (props.intents.previewImage) {
    for (const attachment of media) {
      const receipt = imageReceipt(attachment);
      if (receipt && !images.has(imageKey(receipt))) pendingImages.set(imageKey(receipt), receipt);
    }
  }

  async function loadImages() {
    const read = props.intents.previewImage;
    if (!read || previewRequest.current) return;
    const controller = new AbortController();
    previewRequest.current = controller;
    setImageStatus('loading');
    const results = await Promise.allSettled([...pendingImages].map(async ([key, receipt]) => {
      const uri = await read(receipt, controller.signal);
      if (!uri) throw new Error('Image preview unavailable');
      return [key, uri] as const;
    }));
    previewRequest.current = null;
    if (controller.signal.aborted) return;
    setImages(current => new Map([...current, ...results.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])]));
    setImageStatus(results.some(result => result.status === 'rejected') ? 'failed' : 'idle');
  }
  // The person sees the pictures they attached. After a failed read, the next one waits for their press.
  useEffect(() => {
    if (pendingImages.size && imageStatus === 'idle') void loadImages();
  });
  /** A picture that came without a name of its own is called by its place. */
  const visualName = (path: string, index: number) => /^attachment\.\w+$/u.test(path)
    ? t('plugins.social.compose.image', 'Image {number}', { number: index + 1 }) : fileName(path);

  const columnStyle = props.narrow ? { minWidth: 0 } : { flexBasis: 0, minWidth: 0 };
  const draftColumn = (
    <Stack gap="large" grow={!props.narrow} style={columnStyle}>
      <ContentInset>
        <Stack gap="large">
          <TextField
            label={t('plugins.social.compose.text', 'Post text')}
            value={text}
            onChange={setText}
            multiline
            testID="social.compose.text"
          />
          <Stack gap="small" testID="social.compose.visuals">
            <Heading level={3}>{t('plugins.social.compose.visuals', 'Visuals')}</Heading>
            {media.map((attachment, index) => {
              const file = visualName(attachment.path, index);
              const receipt = imageReceipt(attachment);
              const uri = receipt && images.get(imageKey(receipt));
              const described = Boolean(draft.media?.[index]?.altText);
              const report = attachment.designReport;
              const hasIssues = (report?.issues.length ?? 0) > 0;
              const passed = DESIGN_VISUAL_CHECKS.every(check => report?.checks?.[check] === 'passed');
              return (
                <Row key={`${attachment.artifactId ?? attachment.path}:${index}`} gap="small" align="flex-start" testID={`social.compose.media.${index}`}>
                  {receipt ? (
                    <Stack style={{ width: 74, flexShrink: 0 }}>
                      <Surface tone="muted">
                        {uri ? <Image source={{ uri }} resizeMode="contain" style={{ width: '100%', height: 72 }}
                          accessibilityRole="image" accessibilityLabel={attachment.altText || file} /> : <Stack style={{ height: 72 }} />}
                      </Surface>
                    </Stack>
                  ) : null}
                  <Stack grow gap="xsmall" style={{ flexBasis: 0, minWidth: 0 }}>
                    <Row gap="xsmall" align="center">
                      <Text variant="body" value={file} />
                      <Badge>{mediaKind(attachment)}</Badge>
                      <Badge tone={described ? 'success' : 'attention'} testID={`social.compose.media.${index}.alt-${described ? 'described' : 'missing'}`}>
                        {described ? t('plugins.social.compose.altPresent', 'ALT') : t('plugins.social.compose.altMissing', 'Missing ALT')}
                      </Badge>
                      {hasIssues ? <Badge tone="attention">{t('plugins.social.compose.designWarnings', 'Design warnings')}</Badge>
                        : passed ? <Badge tone="success">{t('plugins.social.compose.designChecked', 'Design checked')}</Badge> : null}
                    </Row>
                    {hasIssues && report ? (
                      <Stack gap="xsmall" testID={`social.compose.media.${index}.checks`}>
                        {report.issues.map((issue, slot) => <Text key={slot} variant="meta" tone={issue.severity === 'error' ? 'danger' : 'warning'} value={issue.message} />)}
                      </Stack>
                    ) : null}
                    <TextField
                      label={t('plugins.social.compose.altText', 'Alt text for {file}', { file })}
                      value={attachment.altText ?? ''}
                      onChange={(altText) =>
                        setMedia((current) => current.map((entry, slot) => (slot === index ? { ...entry, altText } : entry)))
                      }
                      testID={`social.compose.media.${index}.altText`}
                    />
                    {linkNeeded || attachment.mediaDeliveryUrl !== undefined ? (
                      <TextField
                        label={t('plugins.social.compose.publicLink.field', 'Public link for {file}', { file })}
                        value={attachment.mediaDeliveryUrl ?? ''}
                        onChange={(link) =>
                          setMedia((current) => current.map((entry, slot) => {
                            if (slot !== index) return entry;
                            const { mediaDeliveryUrl: _previous, ...rest } = entry;
                            return link.trim() ? { ...rest, mediaDeliveryUrl: link } : rest;
                          }))
                        }
                        keyboardType="url"
                        autoCapitalize="none"
                        autoCorrect={false}
                        testID={`social.compose.media.${index}.publicLink`}
                      />
                    ) : null}
                  </Stack>
                  <Button
                    title={'\u00D7'}
                    accessibilityLabel={t('plugins.social.compose.removeMedia', 'Remove {file}', { file })}
                    variant="plain"
                    size="small"
                    disabled={busy}
                    onPress={() => {
                      setRemoved({ entry: attachment, index });
                      setMedia((current) => current.filter((_, slot) => slot !== index));
                    }}
                    testID={`social.compose.media.${index}.remove`}
                  />
                </Row>
              );
            })}
            {imageStatus === 'failed' && pendingImages.size ? (
              <Row gap="small" align="center">
                <Text tone="warning" value={t('plugins.social.compose.previewUnavailable', 'Some images could not be previewed.')} />
                <Button title={t('plugins.social.compose.previewImages', 'Preview images')} variant="plain" size="small" onPress={loadImages} />
              </Row>
            ) : null}
            {removed ? (
              <Row gap="small" align="center" testID="social.compose.removed">
                <Text variant="meta" tone="secondary" value={t('plugins.social.compose.removed', 'Removed {file}.', { file: visualName(removed.entry.path, removed.index) })} />
                <Button
                  title={t('plugins.social.compose.undoRemove', 'Undo')}
                  variant="plain"
                  size="small"
                  disabled={busy}
                  onPress={() => {
                    setMedia((current) => [...current.slice(0, removed.index), removed.entry, ...current.slice(removed.index)]);
                    setRemoved(null);
                  }}
                  testID="social.compose.removed.undo"
                />
              </Row>
            ) : null}
            {props.design === 'available' || (props.intents.prepareMedia && project) ? (
              <Row gap="small" align="center" testID="social.compose.design">
                {props.design === 'available' ? (
                  <Button
                    title={t('plugins.social.compose.designVisual', 'Design visual')}
                    variant="secondary"
                    size="small"
                    onPress={async () => {
                      // The draft has to be there when Design brings the image back.
                      await autosave.flush();
                      props.intents.designVisual(draft, kept ? slot.id : undefined);
                    }}
                    testID="social.compose.designVisual"
                  />
                ) : null}
                {props.intents.prepareMedia && project ? (
                  <Button
                    title={t('plugins.social.edit.add', 'Add attachment')}
                    variant="secondary"
                    size="small"
                    disabled={busy || preparing}
                    onPress={attachmentSource.focus}
                    testID="social.compose.addAttachment"
                  />
                ) : null}
              </Row>
            ) : null}
            {props.intents.prepareMedia && project ? (
              <Stack gap="small" testID="social.compose.attach">
                {projects.length > 1 && when !== 'schedule' ? (
                  <Select
                    label={t('plugins.social.compose.attach.project', 'Project')}
                    presentation="menu"
                    options={projectOptions}
                    value={projectKey(project)}
                    onChange={(value) => {
                      if (typeof value === 'string') setProjectId(value);
                    }}
                    testID="social.compose.attach.project"
                  />
                ) : null}
                <Row gap="small" align="flex-end">
                  <Stack grow style={{ flexBasis: 0, minWidth: 0 }}>
                    <TextField
                      label={t('plugins.social.compose.attach.pathField', 'File path in the project')}
                      value={filePath}
                      onChange={setFilePath}
                      autoCapitalize="none"
                      autoCorrect={false}
                      focusTarget={attachmentSource}
                      testID="social.compose.attach.value"
                    />
                  </Stack>
                  <Button
                    title={t('plugins.social.compose.attach.add', 'Attach')}
                    variant="secondary"
                    size="small"
                    disabled={busy || preparing || filePath.trim() === ''}
                    onPress={attach}
                    testID="social.compose.attach.add"
                  />
                </Row>
                <Text
                  variant="meta"
                  tone="secondary"
                  value={t('plugins.social.compose.attach.from', 'Read from {directory} on its Machine.', { directory: project.directory })}
                  testID="social.compose.attach.from"
                />
              </Stack>
            ) : props.intents.prepareMedia ? (
              <Text
                variant="meta"
                tone="secondary"
                value={t('plugins.social.compose.attach.noProject', 'Project files can be attached once a post is scheduled from a project.')}
                testID="social.compose.attach.noProject"
              />
            ) : null}
            {designPreflight.length > 0 ? (
              <DesignPreflightSummary images={designPreflight} missingAlt={missingDesignAlt} />
            ) : null}
            {media.length > 0 ? null : props.design === 'available' ? (
              <Text
                variant="meta"
                tone="secondary"
                value={t(
                  'plugins.social.compose.designVisual.description',
                  'Make the image in Happier Design. Send to Social there adds it to this post.',
                )}
              />
            ) : (
              <Text
                variant="meta"
                tone="secondary"
                testID="social.compose.designMissing"
                value={t(
                  'plugins.social.compose.designMissing',
                  'Happier Design isn\u2019t installed, so Design visual isn\u2019t available.',
                )}
              />
            )}
          </Stack>
          <Stack gap="small">
            <TextField
              label={t('plugins.social.compose.campaign', 'Campaign tag')}
              value={campaign}
              onChange={setCampaign}
              autoCapitalize="none"
              autoCorrect={false}
              testID="social.compose.campaign"
            />
            {tag && keywordListsUnavailable ? (
              <Text
                variant="meta"
                tone="secondary"
                testID="social.compose.keywordsMissing"
                value={t(
                  'plugins.social.compose.keywords.missing',
                  'Happier SEO isn\u2019t installed, so this draft uses no Keyword Lists.',
                )}
              />
            ) : null}
            {tag && attachedKeywordLists.length > 0 ? (
              <Row gap="xsmall" align="center" testID="social.compose.keywords">
                <Badge>
                  {attachedKeywordLists.length === 1 ? t('plugins.social.compose.keywordsOne', '1 Keyword List') : t('plugins.social.compose.keywords', '{count} Keyword Lists', {
                    count: attachedKeywordLists.length,
                  })}
                </Badge>
                <Text
                  variant="meta"
                  tone="secondary"
                  value={t(
                    'plugins.social.compose.keywords.description',
                    'Agents drafting for {campaign} use these words.',
                    { campaign: tag },
                  )}
                />
              </Row>
            ) : null}
            {tag && choices?.length ? (
              <ItemGroup title={t('plugins.social.compose.keywordListPicker', 'Keyword Lists')}>
                {choices.map(({ id, name }) => (
                  <Checkbox key={id} label={name} checked={attachedKeywordLists.includes(id)}
                    onChange={checked => setKeywordSelection({
                      campaign: tag,
                      ids: checked ? [...attachedKeywordLists, id] : attachedKeywordLists.filter(selectedId => selectedId !== id),
                    })}
                  />
                ))}
              </ItemGroup>
            ) : null}
            {tag && keywordLists?.status === 'rejected' && !keywordListsUnavailable ? (
              <Button variant="secondary" title={t('plugins.social.compose.retryKeywordLists', 'Retry loading Keyword Lists')}
                onPress={reloadKeywordLists} />
            ) : null}
          </Stack>
        </Stack>
      </ContentInset>
      <ItemGroup
        title={t('plugins.social.compose.networks', 'Networks')}
        description={t(
          'plugins.social.compose.networks.description',
          'Each account gets this post in its network\u2019s own form. Press one to preview it.',
        )}
        testID="social.compose.networks"
      >
        {all.map((target) => {
          const key = targetKey(target.account);
          const settlement = settled.get(key);
          const on =
            selected.includes(key) && typeof settlement !== 'string' &&
            !target.account.reconnectRequired;
          return (
            <Item
              key={key}
              icon={props.networkMark(target.account.network, target.account.networkLabel)}
              title={accountTitle(target.account)}
              subtitle={targetLine(t, target, media.length, settlement)}
              {...(typeof settlement === 'object' || (target.state === 'over' || target.requirement !== null) && on
                ? { tone: 'danger' as const }
                : settlement === 'unconfirmed' || settlement === 'partial' || (target.state === 'near' || target.needsPublicMediaLink) && on
                  ? { tone: 'warning' as const }
                  : {})}
              onPress={() => setPreviewId(key)}
              accessory={
                <Toggle
                  label={t(
                    'plugins.social.compose.include',
                    'Include {account}',
                    { account: accountTitle(target.account) },
                  )}
                  value={on}
                  disabled={busy || typeof settlement === 'string' || target.account.reconnectRequired}
                  onChange={(value) =>
                    setSelected((current) =>
                      value
                        ? [...current, key]
                        : current.filter((id) => id !== key),
                    )
                  }
                  testID={`social.compose.include.${target.account.id}`}
                />
              }
              testID={`social.compose.target.${target.account.id}`}
            />
          );
        })}
      </ItemGroup>
      <ContentInset>
        <Stack gap="large">
          {unlinked.length > 0 && cloudAvailable && !homeDelivery &&
            media.every((attachment) => attachment.artifactId && attachment.artifactRevision) ? (
            <Row gap="small" align="center" testID="social.compose.homeDelivery">
              <Stack grow style={{ flexBasis: 0, minWidth: 0 }}>
                <Text
                  variant="meta"
                  tone="secondary"
                  value={t(
                    'plugins.social.compose.homeDelivery.description',
                    'Scheduled from Home, these images get a short-lived public link only while the post goes out.',
                  )}
                />
              </Stack>
              <Button
                title={t('plugins.social.compose.homeDelivery', 'Schedule from Home')}
                variant="secondary"
                size="small"
                disabled={busy}
                onPress={() => {
                  setWhen('schedule');
                  props.intents.requestScheduledSites?.();
                  setSendFrom('cloud');
                  props.intents.requestCloudCredentials?.();
                }}
              />
            </Row>
          ) : null}
          {networks.length > 0 ? (
            <Stack gap="small" testID="social.compose.overrides">
              <Heading level={3}>{t('plugins.social.compose.overrides', 'Per-network copy')}</Heading>
              <Text
                variant="meta"
                tone="secondary"
                value={t(
                  'plugins.social.compose.overrides.description',
                  'Leave a field empty to post the shared text there.',
                )}
              />
              {networks.map((network) => {
                const name = networkName(network, networkLabelForAccounts(network, props.accounts));
                return (
                  <Stack key={network} gap="small" testID={`social.compose.override.${network}`}>
                    {nativeProvider(network)?.requiresArticleTitle ? (
                      <TextField
                        label={t('plugins.social.compose.override.title', 'Article title for {network}', { network: name })}
                        value={overrideDrafts[network]?.title ?? ''}
                        onChange={(value) => setOverride(network, 'title', value)}
                        testID={`social.compose.override.${network}.title`}
                      />
                    ) : null}
                    <TextField
                      label={t('plugins.social.compose.override.text', 'Text for {network}', { network: name })}
                      value={overrideDrafts[network]?.text ?? ''}
                      onChange={(value) => setOverride(network, 'text', value)}
                      multiline
                      testID={`social.compose.override.${network}.text`}
                    />
                  </Stack>
                );
              })}
            </Stack>
          ) : null}
          <Stack gap="small">
            <Select
              label={t('plugins.social.compose.when', 'When')}
              presentation="segmented"
              options={[
                {
                  value: 'now',
                  label: t('plugins.social.compose.when.now', 'Post now'),
                },
                {
                  value: 'schedule',
                  label: t('plugins.social.compose.when.schedule', 'Schedule'),
                },
              ]}
              value={when}
              onChange={(value) => {
                if (value === 'schedule') props.intents.requestScheduledSites?.();
                if (value === 'now' || value === 'schedule') setWhen(value);
              }}
              testID="social.compose.when"
            />
            {when === 'schedule' ? (
              <SocialScheduleTime draft={scheduleTime} testIDPrefix="social.compose.scheduledAt"
                {...(draft.accounts.length > 0 && nextSlot ? {
                  nextSlot: localTime => nextSlot(draft.accounts, localTime),
                } : {})} />
            ) : null}
            {when === 'schedule' && props.sites?.length ? (
              <Select
                label={t('plugins.social.compose.delivery', 'Scheduled delivery')}
                presentation="menu"
                options={[{ value: 'machine', label: t('plugins.social.compose.delivery.machine', 'From a Machine') },
                  { value: 'cloud', label: t('plugins.social.compose.delivery.cloud', 'From Home (Cloud)' ) }]}
                value={sendFrom}
                onChange={value => { if (value === 'machine' || value === 'cloud') {
                  setSendFrom(value);
                  if (value === 'cloud') props.intents.requestCloudCredentials?.();
                } }}
                testID="social.compose.delivery"
              />
            ) : null}
            {props.seo === 'available' && props.intents.previewLinks && props.intents.requestScheduledSites && !props.sites?.length ? (
              trackingAsked && props.sites ? (
                <Stack gap="xsmall" align="flex-start" testID="social.compose.noSite">
                  <Text variant="meta" tone="secondary"
                    value={t('plugins.social.compose.site.empty', 'You have no Site yet. Add one to see what the links in this post bring.')} />
                  {props.intents.addSite ? (
                    <Button
                      title={t('plugins.social.compose.site.add', 'Add a site')}
                      variant="secondary"
                      size="small"
                      onPress={async () => {
                        await autosave.flush();
                        props.intents.addSite?.();
                      }}
                      testID="social.compose.addSite"
                    />
                  ) : null}
                </Stack>
              ) : (
                <Button
                  title={t('plugins.social.compose.trackLinks', 'Track links for a Site')}
                  variant="secondary"
                  size="small"
                  disabled={busy}
                  onPress={() => {
                    setTrackingAsked(true);
                    props.intents.requestScheduledSites?.();
                  }}
                  testID="social.compose.trackLinks"
                />
              )
            ) : null}
            {props.sites?.length && (homeDelivery || props.intents.previewLinks) ? (
              <Select
                label={t('plugins.social.compose.cloud.site', 'Site')}
                presentation="menu"
                options={[
                  ...(homeDelivery ? [] : [{ value: '', label: t('plugins.social.compose.site.none', 'No Site') }]),
                  ...props.sites.map(site => ({ value: site.id, label: site.displayName })),
                ]}
                value={homeDelivery ? cloudSite?.id ?? '' : siteId ?? ''}
                onChange={value => { if (typeof value === 'string') setSiteId(value || null); }}
                testID="social.compose.cloud.site"
              />
            ) : null}
            {when === 'schedule' && sendFrom === 'cloud' && cloudSite ? (
              <Stack gap="xsmall" testID="social.compose.cloud">
                <Text variant="meta" tone="secondary"
                  value={t('plugins.social.compose.cloud.disclosure', 'Your Home can read this post and its media, because it publishes them for you.')} />
                {chosen.map(target => {
                  const key = targetKey(target.account);
                  const choices = props.cloudCredentials?.[key] ?? [];
                  return choices.length === 0 ? (
                    <Text key={key} variant="meta" tone="warning"
                      value={t('plugins.social.compose.cloud.credentialMissing', 'Allow a Home publishing credential in Settings for {account}.',
                        { account: accountTitle(target.account) })} />
                  ) : (
                    <Select key={key}
                      label={t('plugins.social.compose.cloud.credential', 'Home credential for {account}',
                        { account: accountTitle(target.account) })}
                      presentation="menu"
                      options={choices.map(choice => ({ value: choice.resourceId,
                        label: choice.source === 'standalone' ? `${choice.displayName} · standalone Home credential` : choice.displayName }))}
                      value={selectedCredentials[key] ?? ''}
                      onChange={value => { if (typeof value === 'string') setSelectedCredentials(current => ({ ...current, [key]: value })); }}
                      testID={`social.compose.cloud.credential.${key}`}
                    />
                  );
                })}
              </Stack>
            ) : null}
            {when === 'schedule' && project ? (
              <Stack gap="xsmall" testID="social.compose.project">
                <Select
                  label={sendFrom === 'cloud' ? t('plugins.social.compose.project.prepare', 'Prepare from') : t('plugins.social.compose.project', 'Send from')}
                  presentation="menu"
                  options={projectOptions}
                  value={projectKey(project)}
                  onChange={(value) => {
                    if (typeof value === 'string') setProjectId(value);
                  }}
                  testID="social.compose.project.select"
                />
                <Text
                  variant="meta"
                  tone="secondary"
                  value={sendFrom === 'cloud'
                    ? t('plugins.social.compose.project.cloudDescription', 'This project prepares the post. Home publishes it at the scheduled time.')
                    : t('plugins.social.compose.project.description', 'That project\u2019s Machine sends the post, so it needs to be online at that time.')}
                />
              </Stack>
            ) : null}
          </Stack>
        </Stack>
      </ContentInset>
    </Stack>
  );

  const previewText = preview ? overrides[preview.account.network]?.text ?? text : '';
  const previewColumn = (
    <Stack
      gap="small"
      grow={!props.narrow}
      style={columnStyle}
      testID="social.compose.preview"
    >
      <ContentInset>
        <Stack gap="small">
          <Heading level={3}>
            {t('plugins.social.compose.preview', 'Preview')}
          </Heading>
          {preview === undefined ? (
            <Text
              variant="meta"
              tone="secondary"
              value={t(
                'plugins.social.compose.preview.none',
                'Choose an account to see its version.',
              )}
            />
          ) : (
            <>
              {chosen.length > 1 ? (
                <Select
                  label={t(
                    'plugins.social.compose.preview.network',
                    'Preview network',
                  )}
                  presentation="menu"
                  options={chosen.map((target) => ({
                    value: targetKey(target.account),
                    label: `${networkName(target.account.network, target.account.networkLabel)} · ${accountTitle(target.account)}`,
                  }))}
                  value={targetKey(preview.account)}
                  onChange={(value) => {
                    if (typeof value === 'string') setPreviewId(value);
                  }}
                  testID="social.compose.previewNetwork"
                />
              ) : null}
              {trackingInput ? <Button title={t('plugins.social.compose.previewLinks', 'Preview tracked links')}
                variant="secondary" disabled={trackingBusy || busy || draft.text === ''}
                onPress={async () => { await prepareTracking(); }} /> : null}
              <ThreadPreview
                account={previewText === '' && !draft.media && !trackedPart ? unmeasured(preview.account) : preview.account}
                renderMedia={media => {
                  const receipt = imageReceipt(media);
                  const uri = receipt && images.get(imageKey(receipt));
                  return uri ? <Image source={{ uri }} resizeMode="contain" style={{ width: '100%', height: '100%' }}
                    accessibilityRole="image" accessibilityLabel={media.altText || fileName(media.path)} /> : undefined;
                }}
                parts={trackedPart ?? [
                  {
                    text: previewText === '' && !draft.media
                      ? t('plugins.social.compose.preview.empty', 'Your post appears here as it will go out.')
                      : previewText,
                    ...(overrides[preview.account.network]?.article ? { article: overrides[preview.account.network]!.article! } : {}),
                    ...(draft.media ? { media: draft.media } : {}),
                  },
                ]}
                mark={props.networkMark}
                narrow={props.narrow}
              />
            </>
          )}
        </Stack>
      </ContentInset>
    </Stack>
  );

  return (
    <Stack gap="large" grow={props.narrow} style={props.narrow ? { minHeight: 0 } : undefined} testID="social.compose">
      <PageHeader
        title={initialDraft ? t('plugins.social.compose.titleDraft', 'Edit draft') : t('plugins.social.compose.title', 'New post')}
        description={t(
          'plugins.social.compose.description',
          'Write it once. Each network gets its own version, and you see each one before it goes.',
        )}
        actions={
          <Button
            title={t('plugins.social.compose.close', 'Back to posts')}
            variant="plain"
            disabled={busy}
            onPress={() => props.intents.close()}
            testID="social.compose.close"
          />
        }
      />
      {props.notices}
      {props.narrow ? (
        <ScrollArea testID="social.compose.body">
          <Stack gap="large">
            {draftColumn}
            {previewColumn}
          </Stack>
        </ScrollArea>
      ) : (
        <Row gap="none" align="flex-start">
          {draftColumn}
          {previewColumn}
        </Row>
      )}
      <ContentInset>
        <Row gap="small" align="center" testID="social.compose.footer">
          <Stack grow gap="xsmall">
            {handedOff ? <Text
              variant="meta"
              tone="warning"
              value={t(
                'plugins.social.compose.handoff',
                'Opened a Session to finish scheduling. This post is not scheduled until that Session schedules it.',
              )}
              testID="social.compose.handoff"
            /> : null}
            {hint === null ? null : <Text
              variant="meta"
              tone={over.length > 0 || missingRequirement ? 'danger' : unlinked.length > 0 || designWarnings ? 'warning' : 'secondary'}
              value={hint}
              testID="social.compose.hint"
            />}
            {autosave.state === 'empty' ? null : <Text
              variant="meta"
              tone={autosave.state === 'failed' ? 'warning' : 'secondary'}
              value={autosave.state === 'failed'
                ? t('plugins.social.compose.draftUnsaved', 'This draft isn\u2019t saved. Happier tries again when you change it or leave.')
                : t('plugins.social.compose.draftSaved', 'Saved as a draft')}
              testID="social.compose.draftState"
            />}
          </Stack>
          {primary !== null && <Button
            title={primary}
            disabled={!ready || busy || preparing || trackingBusy}
            onPress={async () => {
              setBusy(true);
              try {
                const preview = trackingInput ? await prepareTracking() : undefined;
                if (trackingInput && !preview) return;
                const submission = await props.intents.submit(draft, preview);
                const next = new Map([...settled, ...submission.settled]);
                setSettled(next);
                setHandedOff(submission.handoff === 'session');
                await autosave.settle(next.size > 0 && [...next.values()].every(reached) ? null : keptFor(next));
                const posted = submission.complete ? postedOutcomes(next) : undefined;
                if (posted) props.intents.close(posted);
              } finally {
                setBusy(false);
              }
            }}
            testID="social.compose.submit"
          />}
        </Row>
      </ContentInset>
    </Stack>
  );
}
