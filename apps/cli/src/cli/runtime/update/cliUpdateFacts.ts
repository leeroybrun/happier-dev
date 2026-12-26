import type { CliInstallSource, CliUpdateFacts } from '@happier-dev/protocol';
import {
  describeHappierCliOrigin,
  doesCliLauncherUseInstallation,
  type HappierCliOrigin,
  readInstalledVersionMarkersSync,
  readLastCliUpdateResult,
  resolveFirstPartyInstallLayout,
  resolveManagedCliToolNameForRing,
} from '@happier-dev/cli-common/firstPartyRuntime';
import { readCachedCliUpdateState, resolveNpmPackageNameOverride } from '@happier-dev/cli-common/update';
import type { PublicReleaseRingId } from '@happier-dev/release-runtime/releaseRings';

import { configuration } from '@/configuration';

import packageJson from '../../../../package.json' with { type: 'json' };

/**
 * A managed CLI comes from the recorded installation of its own ring. The launcher owner
 * recognizes installed aliases by home and ring, even if a copied alias runs an older version.
 */
function resolveRunningCliInstallSource(params: Readonly<{
  homeDir: string;
  publicReleaseRing: PublicReleaseRingId;
  execPath: string;
  invokedPath: string;
  npmPackageName: string;
}>): Readonly<
  | { installSource: 'managed'; installedVersion: string }
  | { installSource: Exclude<CliInstallSource, 'managed'>; packageManagerCommand: string | null }
> {
  const layout = resolveFirstPartyInstallLayout({
    componentId: 'happier-cli',
    releaseRing: params.publicReleaseRing,
    processEnv: { ...process.env, HAPPIER_HOME_DIR: params.homeDir },
  });
  const { currentVersionId } = readInstalledVersionMarkersSync(layout);
  if (currentVersionId && doesCliLauncherUseInstallation({
    launcher: [params.execPath],
    installationRoots: [layout.versionsDir],
  })) {
    return { installSource: 'managed', installedVersion: currentVersionId };
  }
  const origin = resolveRunningCliPackageManagerOrigin(params);
  return origin
    ? { installSource: origin.kind, packageManagerCommand: origin.updateCommand }
    : { installSource: 'other', packageManagerCommand: null };
}

/** This CLI's Homebrew formulae: `happier`, and its versioned/channel variants (`happier@preview`). */
function isHappierHomebrewFormula(formula: string): boolean {
  return /^happier(?:@[a-z0-9][a-z0-9.-]*)?$/u.test(formula);
}

/**
 * The package manager (npm, Homebrew) that owns the running CLI, or `null`. Both the invoked path
 * and the executable are read: a Bun-compiled `happier` reports `argv[1]` as its embedded bundle
 * (`/$bunfs/root/happier`), so only `execPath` — the resolved executable inside a Homebrew keg —
 * names where it was installed, while an npm install is named by the script node runs.
 */
export function resolveRunningCliPackageManagerOrigin(params: Readonly<{
  invokedPath: string;
  execPath: string;
  npmPackageName: string;
}>): Extract<HappierCliOrigin, { kind: 'npm' | 'brew' }> | null {
  for (const candidate of [params.invokedPath, params.execPath]) {
    const origin = describeHappierCliOrigin(candidate);
    // An origin counts only when it is this CLI's own: its npm package, or a keg of its formula
    // (not whatever launched it, e.g. Homebrew's Node at `Cellar/node/<version>/bin/node`).
    if (
      (origin.kind === 'brew' && isHappierHomebrewFormula(origin.formula))
      || (origin.kind === 'npm' && origin.packageName === params.npmPackageName)
    ) {
      return origin;
    }
  }
  return null;
}

/**
 * K5 — this CLI's update facts, from files it already keeps (no network read): the running
 * version, the ring-filtered cached daily check, the install source with the exact command that
 * updates it, whether its daemon can run the update itself, and the last update outcome.
 *
 * Windows starts the remote updater in a separate scheduled task so the existing update
 * transaction can check the updater's ancestry and safely restart the daemon service.
 */
export function readCliUpdateFacts(params: Readonly<{
  homeDir: string;
  publicReleaseRing: Exclude<PublicReleaseRingId, 'alpha'>;
  currentVersion: string;
  execPath: string;
  invokedPath: string;
  /** The npm package this CLI is published as (an npm origin of any other package is not this CLI). */
  npmPackageName: string;
}>): CliUpdateFacts {
  const cached = readCachedCliUpdateState({
    happierHomeDir: params.homeDir,
    publicReleaseRing: params.publicReleaseRing,
    currentVersion: params.currentVersion,
  });
  const installation = resolveRunningCliInstallSource(params);
  const managed = installation.installSource === 'managed';
  const lastUpdate = managed
    ? readLastCliUpdateResult({ channel: params.publicReleaseRing, processEnv: { ...process.env, HAPPIER_HOME_DIR: params.homeDir } })
    : null;
  // The attempt record can outlive an install or rollback performed outside self update.
  const restartRequired = managed && lastUpdate?.outcome === 'succeeded'
    && lastUpdate.targetVersion === installation.installedVersion
    && installation.installedVersion !== params.currentVersion;
  return {
    currentVersion: params.currentVersion,
    latestVersion: cached?.latestVersion ?? null,
    channel: params.publicReleaseRing === 'publicdev' ? 'dev' : params.publicReleaseRing,
    installSource: installation.installSource,
    updateCommand: managed ? `${resolveManagedCliToolNameForRing(params.publicReleaseRing)} self update` : installation.packageManagerCommand,
    canUpdateRemotely: managed,
    lastUpdate,
    ...(restartRequired ? { restartRequiredVersion: installation.installedVersion } : {}),
  };
}

/** The npm package this CLI is published as (the update-package override, else its own name). */
export function resolveThisCliNpmPackageName(): string {
  return resolveNpmPackageNameOverride({
    envValue: process.env.HAPPIER_CLI_UPDATE_PACKAGE_NAME,
    fallback: String(packageJson.name ?? '').trim(),
  });
}

/** The running CLI's own K5 facts. */
export function readCliUpdateFactsForThisCli(): CliUpdateFacts | undefined {
  const ring = configuration.publicReleaseRing;
  // The shared K5 wire schema has no alpha value. Local CLI updates use the release catalog.
  if (ring === 'alpha') return undefined;
  return readCliUpdateFacts({
    homeDir: configuration.happyHomeDir,
    publicReleaseRing: ring,
    currentVersion: configuration.currentCliVersion,
    execPath: process.execPath,
    invokedPath: process.argv[1] ?? process.execPath,
    npmPackageName: resolveThisCliNpmPackageName(),
  });
}
