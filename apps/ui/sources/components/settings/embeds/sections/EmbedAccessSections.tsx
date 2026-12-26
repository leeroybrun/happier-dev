import * as React from 'react';
import type { ApiTokenGrantV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { deriveEmbedAccessFromGrantV1 } from '@happier-dev/protocol/embed';

import {
    ApiTokenGrantApproveRow,
    ApiTokenGrantWebsitesSection,
    summarizeApiTokenGrantTargets,
} from '@/components/settings/apiTokens/grant/ApiTokenGrantEditor';
import { useApiTokenGrantNames } from '@/components/settings/apiTokens/grant/useApiTokenGrantCatalogs';
import { useActiveMachineFacts } from '@/sync/store/hooks';
import { SettingAnchor, SettingRow } from '@/components/settings/shell/SettingRow';
import { Switch } from '@/components/ui/forms/Switch';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { t } from '@/text';

import { buildEmbedGrant, readEmbedDraftIssue, setEmbedVisitorsMayStartComputer, type EmbedDraft } from '../embedDraft';
import { EMBED_SETTINGS } from '../embedsSettings';

export type EmbedDraftSectionProps = Readonly<{
    draft: EmbedDraft;
    onChange: (next: EmbedDraft) => void;
    disabled?: boolean;
}>;

/**
 * The grant editor's parts edit a whole grant; an embed's enforced options are the projection of its
 * one parent grant, so the parts read the built grant and every change is projected back
 * (`deriveEmbedAccessFromGrantV1` is the exact inverse of `buildEmbedParentGrantV1`).
 */
export function useEmbedGrantPart(props: EmbedDraftSectionProps) {
    const { draft, onChange } = props;
    // "Only these" chats or models start with none chosen, and a narrowed reach may not yet cover the
    // creation computer: the parts see the choice as it stands, and the grant waits until it is complete
    // (`readEmbedDraftIssue`). Neither choice changes any other part of the built grant.
    const value = React.useMemo((): ApiTokenGrantV1 => {
        const { models } = draft.access;
        const targets = draft.access.targets ?? null;
        return { ...buildEmbedGrant({ ...draft, access: { ...draft.access, models: models?.length === 0 ? null : models, targets: null } }), models, targets };
    }, [draft]);
    const change = React.useCallback((next: ApiTokenGrantV1) => {
        const access = deriveEmbedAccessFromGrantV1({ ...next, models: next.models?.length === 0 ? null : next.models, targets: null });
        onChange({ ...draft, access: { ...access, models: next.models, targets: next.targets } });
    }, [draft, onChange]);
    return { value, onChange: change, disabled: props.disabled };
}

/** Where it can appear: the allowed sites (`grant.origins`), through the grant editor's websites part. */
export const EmbedSitesSection = React.memo(function EmbedSitesSection(props: EmbedDraftSectionProps) {
    const part = useEmbedGrantPart(props);
    return (
        <SettingAnchor setting={EMBED_SETTINGS.settings.sites}>
            <ApiTokenGrantWebsitesSection
                {...part}
                title={t('settingsEmbeds.sites.title')}
                description={t('settingsEmbeds.sites.description')}
            />
        </SettingAnchor>
    );
});

/**
 * Which chats it can open (`grant.targets`): every chat, or only the chosen chats and the chats on
 * the chosen machines. The row pushes the grant editor's own targets picker.
 */
export const EmbedTargetsSection = React.memo(function EmbedTargetsSection(props: EmbedDraftSectionProps & Readonly<{
    onOpenTargets: () => void;
}>) {
    const part = useEmbedGrantPart(props);
    return (
        <ItemGroup title={t('settingsEmbeds.targets.title')} description={t('settingsEmbeds.targets.description')}>
            <SettingRow
                setting={EMBED_SETTINGS.settings.allowedChats}
                testID="settings-embed-targets"
                detail={summarizeApiTokenGrantTargets(part.value, null)}
                subtitle={readEmbedDraftIssue(props.draft) === 'create_not_granted' ? t('settingsEmbeds.targets.creationMachineRequired') : undefined}
                subtitleLines={0}
                disabled={props.disabled}
                onPress={props.onOpenTargets}
            />
        </ItemGroup>
    );
});

/**
 * Whether a visitor's message could start a computer here: the Embed sends, and its chats can run on one of the
 * person's own cloud computers.
 */
function useCanVisitorsStartComputer(draft: EmbedDraft): boolean {
    const machines = useActiveMachineFacts(draft.access.send);
    if (!draft.access.send) return false;
    // A choice already made stays visible, so it can be taken back.
    if (draft.config.visitorsMayStartComputer) return true;
    const targets = draft.access.targets ?? null;
    // Chosen chats can run on any computer; chosen computers are exactly those.
    const reach = targets === null || targets.sessions.length > 0 ? null : targets.machines;
    return machines.some(machine => Boolean(machine.managedMachineRef) && !machine.isShared
        && !machine.revokedAt && (reach === null || reach.includes(machine.id)));
}

/** What people can do: every row is enforced by the grant (plan 04 §4.2). */
export const EmbedCapabilitiesSection = React.memo(function EmbedCapabilitiesSection(props: EmbedDraftSectionProps & Readonly<{
    onOpenPermissionModes: () => void;
    permissionModesSummary: string;
    showChangeModel: boolean;
}>) {
    const part = useEmbedGrantPart(props);
    const { draft, onChange, disabled } = props;
    const canStartComputer = useCanVisitorsStartComputer(draft);
    const setAccess = (patch: Partial<EmbedDraft['access']>) => onChange({ ...draft, access: { ...draft.access, ...patch } });
    return (
        <ItemGroup title={t('settingsEmbeds.capabilities.title')}>
            <Item
                testID="settings-embed-view"
                title={t('settingsEmbeds.capabilities.view')}
                detail={t('settingsEmbeds.capabilities.always')}
                showChevron={false}
                mode="info"
            />
            <SettingRow
                setting={EMBED_SETTINGS.settings.send}
                testID="settings-embed-send"
                showChevron={false}
                rightElement={(
                    <Switch
                        testID="settings-embed-send-switch"
                        accessibilityLabel={t('settingsEmbeds.capabilities.send')}
                        value={draft.access.send}
                        disabled={disabled}
                        onValueChange={(send) => setAccess({ send })}
                    />
                )}
            />
            {canStartComputer ? (
                <SettingRow
                    setting={EMBED_SETTINGS.settings.visitorsStartComputer}
                    testID="settings-embed-visitors-start-computer"
                    subtitleLines={0}
                    showChevron={false}
                    rightElement={(
                        <Switch
                            testID="settings-embed-visitors-start-computer-switch"
                            accessibilityLabel={t('settingsEmbeds.capabilities.visitorsStartComputer')}
                            value={draft.config.visitorsMayStartComputer === true}
                            disabled={disabled}
                            onValueChange={(allowed) => onChange(setEmbedVisitorsMayStartComputer(draft, allowed))}
                        />
                    )}
                />
            ) : null}
            <SettingAnchor setting={EMBED_SETTINGS.settings.approve}>
                <ApiTokenGrantApproveRow {...part} onDescription={t('settingsEmbeds.capabilities.approveOn')} />
            </SettingAnchor>
            {props.showChangeModel ? (
                <SettingRow
                    setting={EMBED_SETTINGS.settings.changeModel}
                    testID="settings-embed-change-model"
                    showChevron={false}
                    rightElement={(
                        <Switch
                            testID="settings-embed-change-model-switch"
                            accessibilityLabel={t('settingsEmbeds.capabilities.changeModel')}
                            value={draft.access.changeModel}
                            disabled={disabled}
                            onValueChange={(changeModel) => setAccess({ changeModel })}
                        />
                    )}
                />
            ) : null}
            <SettingRow
                setting={EMBED_SETTINGS.settings.permissionModes}
                testID="settings-embed-permission-modes"
                detail={props.permissionModesSummary}
                disabled={disabled}
                onPress={props.onOpenPermissionModes}
            />
        </ItemGroup>
    );
});

/** Models: "Any model" or the allowed set; other models are refused by the grant, not just hidden. */
export const EmbedModelsSection = React.memo(function EmbedModelsSection(props: EmbedDraftSectionProps & Readonly<{
    onOpenModels: () => void;
}>) {
    const names = useApiTokenGrantNames();
    const models = props.draft.access.models;
    const summary = models === null
        ? t('settingsEmbeds.models.any')
        : models.length === 1
            ? names.modelName(models[0]!) ?? models[0]!.modelId
            : t('settingsEmbeds.summary.models', { count: models.length });
    return (
        <ItemGroup title={t('settingsEmbeds.models.title')} description={t('settingsEmbeds.models.description')}>
            <SettingRow
                setting={EMBED_SETTINGS.settings.allowedModels}
                testID="settings-embed-models"
                detail={summary}
                disabled={props.disabled}
                onPress={props.onOpenModels}
            />
        </ItemGroup>
    );
});

/** Composer: presentation only; on shows the attach button, off hides it while uploads stay governed by Send. */
export const EmbedComposerSection = React.memo(function EmbedComposerSection(props: EmbedDraftSectionProps) {
    const { draft, onChange } = props;
    return (
        <ItemGroup title={t('settingsEmbeds.composer.title')}>
            <SettingRow
                setting={EMBED_SETTINGS.settings.attachments}
                testID="settings-embed-attachments"
                subtitleLines={0}
                showChevron={false}
                rightElement={(
                    <Switch
                        testID="settings-embed-attachments-switch"
                        accessibilityLabel={t('settingsEmbeds.composer.attachments')}
                        value={draft.config.ui.attachments}
                        disabled={props.disabled}
                        onValueChange={(attachments) => onChange({ ...draft, config: { ...draft.config, ui: { ...draft.config.ui, attachments } } })}
                    />
                )}
            />
        </ItemGroup>
    );
});
