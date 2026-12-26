import { createOutputBuilder } from '@happier-dev/cli-common/output';
import { readRecord } from '@happier-dev/protocol/inputs/inputRecords';

import type { projectPluginInstallSummary } from '@/plugins/daemon/installationReview';

import type { ActionCliPresentation } from './commandPresentation';
import { terminalText } from './createCliActionApprovalPresenter';

type InstallPreviewPayload = Readonly<{
  plugin: Readonly<{ pluginId: string; title: string; version: string }>;
  summary: Pick<PluginSummary, 'contributions'> & PluginRequests;
}>;

type PluginSummary = ReturnType<typeof projectPluginInstallSummary>;
type PluginRequests = Omit<PluginSummary, 'contributions' | 'managedDependencies' | 'requestInterceptors' | 'rawCredentialAccess'>
  // A computer on an earlier version sends fewer of these.
  & Partial<Pick<PluginSummary, 'managedDependencies' | 'requestInterceptors' | 'rawCredentialAccess'>>;

type AppliedInstallPayload = Readonly<{ plugin: InstallPreviewPayload['plugin']; summary: InstallPreviewPayload['summary']; additions?: PluginRequests }>;

function describeAccess(requests: PluginRequests): readonly string[] {
  return [
    ...requests.requiredHostAccess.map(entry => `${entry.capability}: ${entry.reason}`),
    ...requests.optionalHostAccess.map(entry => `${entry.capability}: ${entry.reason} (optional, off at first)`),
    ...(requests.requestInterceptors ?? []).map(entry => `changes web requests to ${entry.origins.join(', ')}`),
    ...(requests.rawCredentialAccess ?? []).map(entry => `receives a credential itself: ${entry.credentialSlot.title}`),
  ];
}

function renderInstallSummary(heading: readonly string[], { plugin, summary }: AppliedInstallPayload): string {
  const output = createOutputBuilder();
  // `managedDependencies` has its own lines, by name.
  const adds = summary.contributions.filter(({ family }) => family !== 'managedDependencies')
    .map(({ family, count }) => `${family.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('.', ' ').toLowerCase()} (${count})`);
  const section = (title: string, items: readonly string[]) => {
    output.blank();
    output.section(title, body => body.bullets(items.map(terminalText)));
  };
  output.line(terminalText(`${plugin.title} ${plugin.version} (${plugin.pluginId})`));
  for (const line of heading) output.line(terminalText(line));
  section('Adds', [adds.join(', ') || 'Nothing']);
  const access = describeAccess(summary);
  section('Asks Happier for', access.length === 0 ? ['Nothing'] : access);
  if (summary.managedDependencies) section('Programs it may install', summary.managedDependencies.length > 0 ? summary.managedDependencies : ['None']);
  output.blank();
  output.line('A plugin runs code with your own rights on this computer.');
  return output.render();
}

function describeAdditions(additions: PluginRequests | undefined): readonly string[] {
  return additions ? [...describeAccess(additions), ...(additions.managedDependencies ?? []).map(title => `may install ${title}`)]
    .map(line => `New: ${line}`) : [];
}

/** Undefined for a result this version doesn't know; it then keeps the canonical output. */
function describeAppliedChange(actionId: string, payload: Readonly<Record<string, unknown>>, input: Readonly<Record<string, unknown>>): string | undefined {
  const change = readRecord(payload.change);
  if (change.kind !== 'committed' && payload.scope !== 'account') return undefined;
  const pluginId = String(change.pluginId ?? payload.pluginId);
  const where = payload.scope === 'account' ? ' for your Account' : '';
  switch (actionId) {
    case 'plugins.install': return readRecord(input.source).kind === 'installed' ? `${pluginId} is up to date` : `Installed ${pluginId}`;
    case 'plugins.uninstall': return `Uninstalled ${pluginId}${change.dataRemoval ? ' and deleted its data' : ''}`;
    case 'plugins.enable': return `Turned on ${pluginId}${where}`;
    case 'plugins.disable': return `Turned off ${pluginId}${where}`;
    case 'plugins.rollback': return `${pluginId} is back on its previous version`;
    case 'plugins.trust.forget': return `${pluginId} is no longer trusted`;
    case 'plugins.update_policy.set': return input.policy === 'pinned' ? `${pluginId} stays on its current version` : `${pluginId} may be updated`;
    default: return undefined;
  }
}

/** Pending daemon reviews and refused changes must never print as completed installs. */
export const PLUGIN_DEV_LOOP_CLI_PRESENTATION: ActionCliPresentation = {
  presentSuccess(payload, { json, command, input }) {
    const result = readRecord(payload);
    if (json) return false;
    if (result.dryRun === true) {
      // An npm or archive package is only fetched when it is installed.
      const request = readRecord(result.request);
      if (request.kind) {
        console.log(terminalText(`Preview only: nothing was installed. This would download ${String(request.packageName ?? request.locator)}`
          + `${request.selector ? ` (${String(request.selector)})` : ''} and list what it adds.`));
        return true;
      }
      if (!result.plugin || !result.summary) return false;
      console.log(renderInstallSummary([`Preview only: nothing was installed.${result.alreadyInstalled ? ' This plugin is already on this computer.' : ''}`],
        result as unknown as InstallPreviewPayload));
      return true;
    }
    const applied = describeAppliedChange(command.actionId, result, input);
    if (!applied) {
      if (command.actionId !== 'plugins.install' || result.alreadyInstalled !== true || result.change) return false;
      console.log(terminalText(`${String(readRecord(result.plugin).pluginId)} is already on this computer. Add --force to install it again.`));
      return true;
    }
    if (command.actionId === 'plugins.install' && result.plugin && result.summary) {
      const install = result as unknown as AppliedInstallPayload;
      console.log(`${renderInstallSummary(describeAdditions(install.additions), install)}\n`);
    }
    console.log(terminalText(`${applied}.`));
    if (command.actionId === 'plugins.install' && result.accountReleaseSelectionNeeded === true && result.plugin) {
      const title = String(readRecord(result.plugin).title);
      console.log(terminalText(`It keeps data in your Account. Before it can save, open Settings > Plugins > ${title} in Happier and choose "Use for this Account".`));
    }
    const pending = readRecord(result.change).pendingSurfaces;
    if (Array.isArray(pending) && pending.length > 0) console.log('Happier finishes the rest in the background.');
    return true;
  },
  classifyResult(payload) {
    if (!payload || typeof payload !== 'object' || !('ok' in payload) || payload.ok !== false) return null;
    if ('pendingReview' in payload && payload.pendingReview && typeof payload.pendingReview === 'object'
      && 'pendingChangeId' in payload.pendingReview && typeof payload.pendingReview.pendingChangeId === 'string') {
      return { errorCode: 'review_required', errorMessage:
        `Install and Trust review is required. Review pending change ${payload.pendingReview.pendingChangeId} in Happier.` };
    }
    const change = 'change' in payload && payload.change && typeof payload.change === 'object'
      ? payload.change as Readonly<Record<string, unknown>>
      : null;
    if (change?.kind === 'registryProfileRequired') {
      return {
        errorCode: 'plugin_registry_profile_required',
        errorMessage: `Npm registry '${String(change.registryOrigin)}' requires a usable registry profile before installing ${String(change.packageName)}.`,
        details: change,
      };
    }
    if (change?.kind === 'failed') {
      return {
        errorCode: 'failed',
        ...('message' in change && typeof change.message === 'string' ? { errorMessage: change.message } : {}),
        details: change,
      };
    }
    if (change?.kind === 'dataRemovalPartial') {
      return { errorCode: 'plugin_data_removal_partial', errorMessage:
        'Plugin data removal stopped after a partial daemon-owned change. Retrying the same confirmed command is safe.', details: change };
    }
    if (change?.kind === 'outcomeUnknown') {
      return { errorCode: 'outcome_unknown', details: change };
    }
    if ('diagnostics' in payload && Array.isArray(payload.diagnostics)) {
      const diagnostic: unknown = payload.diagnostics[0];
      if (diagnostic && typeof diagnostic === 'object' && 'code' in diagnostic && typeof diagnostic.code === 'string') {
        return { errorCode: diagnostic.code,
          ...('message' in diagnostic && typeof diagnostic.message === 'string' ? { errorMessage: diagnostic.message } : {}) };
      }
    }
    return { errorCode: 'plugin_change_failed' };
  },
  failureFields(failure) {
    const details = failure.details && typeof failure.details === 'object'
      ? failure.details as Readonly<Record<string, unknown>>
      : null;
    if (failure.errorCode === 'plugin_registry_profile_required' && details) {
      return {
        registryOrigin: details.registryOrigin,
        packageName: details.packageName,
        registryProfileId: details.registryProfileId,
      };
    }
    if (failure.errorCode === 'plugin_data_removal_partial' && details) {
      return { causeCode: details.causeCode, completed: details.completed, pending: details.pending };
    }
    if (failure.errorCode === 'failed' && details) {
      return {
        causeCode: details.code,
        ...(typeof details.message === 'string' ? { causeMessage: details.message } : {}),
      };
    }
    return null;
  },
};
