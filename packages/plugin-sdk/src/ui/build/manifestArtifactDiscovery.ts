import { readFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, relative, resolve, sep, type win32 } from 'node:path';

import { discoverPluginUiArtifactDeclarations } from '@happier-dev/protocol/plugins/contributions/catalog';

import { PluginUiBuildError } from './errors.js';

export const UNIVERSAL_PLUGIN_UI_EXPORT_CONDITIONS = Object.freeze([
  'react-native',
  'module',
  'import',
  'default',
] as const);

type UnknownRecord = Readonly<Record<string, unknown>>;
type PathResolver = Readonly<
  Pick<typeof win32, 'isAbsolute' | 'relative' | 'resolve' | 'sep'>
>;

export type DiscoveredExecutablePluginUiArtifact = Readonly<{
  artifactId: string;
  entryPath: string;
  requestedExports: readonly string[];
  collectionMigrationManifest?: UnknownRecord;
}>;

export type DiscoveredHostedStaticPluginUiArtifact = Readonly<{
  artifactId: string;
  sourceRoot: string;
}>;

/** The declaration embedded by the portable Collection migration compiler. */
export function projectCollectionMigrationArtifactManifest(manifest: UnknownRecord) {
  return {
    schemaVersion: manifest.schemaVersion,
    id: manifest.id,
    version: manifest.version,
    displayName: manifest.displayName,
    engines: manifest.engines,
    runtime: manifest.runtime,
    contributes: { accountCollections: asRecord(manifest.contributes)?.accountCollections },
  };
}

function asRecord(value: unknown): UnknownRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as UnknownRecord)
    : null;
}

function collectRelevantExportTargets(value: unknown): readonly string[] {
  if (typeof value === 'string') return [value];
  const record = asRecord(value);
  if (!record) return [];
  return UNIVERSAL_PLUGIN_UI_EXPORT_CONDITIONS.flatMap((condition) =>
    collectRelevantExportTargets(record[condition]),
  );
}

function readExportTarget(
  value: unknown,
  exportKey: string,
  artifactId: string,
  exportConditions?: readonly string[],
): string | null {
  // Development compiles the explicitly declared portable authored entry,
  // before npm's already-built platform branches. Public builds still require
  // the ordinary runtime conditions to agree below.
  const authoredSource = exportConditions?.includes('happier-source')
    ? asRecord(value)?.['happier-source']
    : undefined;
  if (typeof authoredSource === 'string') return authoredSource;
  const relevantTargets = collectRelevantExportTargets(value);
  if (new Set(relevantTargets).size > 1) {
    throw new PluginUiBuildError(
      'artifact_export_conditions_diverge',
      `Package export "${exportKey}" selects different executable entries for ${UNIVERSAL_PLUGIN_UI_EXPORT_CONDITIONS.join('/')}; Plugin UI artifacts must use one portable source entry`,
      artifactId,
    );
  }
  return relevantTargets[0] ?? null;
}

export function isManifestArtifactPathWithinProjectRoot(
  projectRoot: string,
  artifactPath: string,
  pathResolver: PathResolver = { isAbsolute, relative, resolve, sep },
): boolean {
  const resolvedProjectRoot = pathResolver.resolve(projectRoot);
  const resolvedArtifactPath = pathResolver.resolve(artifactPath);
  const relativeArtifactPath = pathResolver.relative(
    resolvedProjectRoot,
    resolvedArtifactPath,
  );
  return (
    relativeArtifactPath === '' ||
    (!pathResolver.isAbsolute(relativeArtifactPath) &&
      relativeArtifactPath !== '..' &&
      !relativeArtifactPath.startsWith(`..${pathResolver.sep}`))
  );
}

function readArtifactDeclarations(manifest: UnknownRecord) {
  const declaration = discoverPluginUiArtifactDeclarations(asRecord(manifest.contributes) ?? {});
  if (!declaration.ok) throw new PluginUiBuildError(declaration.code, declaration.message);
  return declaration;
}

function resolveExecutableArtifacts(
  projectRoot: string,
  packageJson: UnknownRecord,
  manifest: UnknownRecord,
  { artifacts: declarations, migrationArtifact }: ReturnType<typeof readArtifactDeclarations>,
  exportConditions?: readonly string[],
): readonly DiscoveredExecutablePluginUiArtifact[] {
  const references = [...declarations].filter(([, declaration]) => declaration.tier === 'reactNative');
  const exportsMap = asRecord(packageJson.exports);
  for (const exportKey of Object.keys(exportsMap ?? {})) {
    const packagedArtifactId =
      /^\.\/happier-plugin-ui\/react-native\/(.+)\/entry\.cjs\.bundle$/u.exec(
        exportKey,
      )?.[1];
    if (packagedArtifactId && declarations.get(packagedArtifactId)?.tier !== 'reactNative') {
      throw new PluginUiBuildError(
        'artifact_output_export_undeclared',
        `Packaged Plugin UI export "${exportKey}" requires a manifest artifact producer`,
        packagedArtifactId,
      );
    }
  }
  if (references.length === 0) return Object.freeze([]);
  if (!exportsMap) {
    throw new PluginUiBuildError(
      'package_exports_missing',
      'Plugin package must declare exact UI artifact exports',
    );
  }
  const wildcard = Object.keys(exportsMap).find(
    (key) => key.includes('*') && key.startsWith('./happier-plugin-ui/'),
  );
  if (wildcard) {
    throw new PluginUiBuildError(
      'artifact_export_wildcard_unsupported',
      `Plugin UI build declarations must use exact package exports, not "${wildcard}"`,
    );
  }

  const artifacts: DiscoveredExecutablePluginUiArtifact[] = [];
  for (const [artifactId, { requestedExports }] of references.sort(
    ([left], [right]) => left.localeCompare(right),
  )) {
    const exportKey = `./happier-plugin-ui/${artifactId}`;
    const target = readExportTarget(
      exportsMap[exportKey],
      exportKey,
      artifactId,
      exportConditions,
    );
    if (!target) {
      throw new PluginUiBuildError(
        'artifact_export_missing',
        `Executable Plugin UI artifact "${artifactId}" requires exact package export "${exportKey}"`,
        artifactId,
      );
    }
    const entryPath = resolve(projectRoot, target);
    if (!isManifestArtifactPathWithinProjectRoot(projectRoot, entryPath)) {
      throw new PluginUiBuildError(
        'artifact_export_escapes_root',
        `Package export "${exportKey}" escapes the plugin root`,
        artifactId,
      );
    }
    artifacts.push(
      Object.freeze({
        artifactId,
        entryPath,
        requestedExports: Object.freeze(requestedExports),
        ...(migrationArtifact?.artifactId === artifactId
          ? { collectionMigrationManifest: manifest }
          : {}),
      }),
    );
  }
  return Object.freeze(artifacts);
}

/**
 * Hosted content stages a static directory. The exact index export lets a
 * source checkout keep authored files outside the generated manifest tree.
 */
export async function discoverExecutablePluginUiArtifacts(
  projectRoot: string,
  manifestPath = resolve(projectRoot, '.happier-plugin/plugin.json'),
  exportConditions?: readonly string[],
): Promise<readonly DiscoveredExecutablePluginUiArtifact[]> {
  const [packageJsonRaw, manifestRaw] = await Promise.all([
    readFile(resolve(projectRoot, 'package.json'), 'utf8'),
    readFile(manifestPath, 'utf8'),
  ]);
  const manifest = JSON.parse(manifestRaw) as UnknownRecord;
  return resolveExecutableArtifacts(
    projectRoot,
    JSON.parse(packageJsonRaw) as UnknownRecord,
    manifest,
    readArtifactDeclarations(manifest),
    exportConditions,
  );
}

function hostedStaticArtifactIds({ artifacts }: ReturnType<typeof readArtifactDeclarations>): readonly string[] {
  return [...artifacts]
    .filter(([, declaration]) => declaration.tier === 'hostedWeb')
    .map(([id]) => id)
    .sort();
}

function resolveHostedStaticArtifactsFromParsed(
  projectRoot: string,
  artifactIds: readonly string[],
  packageJson: UnknownRecord,
): readonly DiscoveredHostedStaticPluginUiArtifact[] {
  const exportsMap = asRecord(packageJson.exports);
  return Object.freeze(artifactIds.map((artifactId) => {
    const exportKey = `./happier-plugin-ui/hosted-web/${artifactId}/index.html`;
    const target = exportsMap?.[exportKey];
    if (target === undefined) {
      return Object.freeze({ artifactId, sourceRoot: resolve(projectRoot, '.happier-plugin/ui/hosted-web', artifactId) });
    }
    if (typeof target !== 'string' || basename(target) !== 'index.html') {
      throw new PluginUiBuildError('hosted_static_index_missing', `Package export "${exportKey}" must name a source index.html`, artifactId);
    }
    const indexPath = resolve(projectRoot, target);
    if (!target.startsWith('./') || !isManifestArtifactPathWithinProjectRoot(projectRoot, indexPath)) {
      throw new PluginUiBuildError('artifact_export_escapes_root', `Package export "${exportKey}" escapes the plugin root`, artifactId);
    }
    return Object.freeze({ artifactId, sourceRoot: dirname(indexPath) });
  }));
}

export async function discoverHostedStaticPluginUiArtifacts(
  projectRoot: string,
  manifestPath = resolve(projectRoot, '.happier-plugin/plugin.json'),
): Promise<readonly DiscoveredHostedStaticPluginUiArtifact[]> {
  const manifest = JSON.parse(
    await readFile(manifestPath, 'utf8'),
  ) as UnknownRecord;
  const artifactIds = hostedStaticArtifactIds(readArtifactDeclarations(manifest));
  if (artifactIds.length === 0) return Object.freeze([]);
  const packageJson = JSON.parse(await readFile(resolve(projectRoot, 'package.json'), 'utf8')) as UnknownRecord;
  return resolveHostedStaticArtifactsFromParsed(projectRoot, artifactIds, packageJson);
}

/** Single-pass discovery shared by `buildUniversalPluginUiArtifacts` to avoid parsing package.json & plugin.json twice. */
export async function discoverAllPluginUiArtifacts(
  projectRoot: string,
  manifestPath = resolve(projectRoot, '.happier-plugin/plugin.json'),
  exportConditions?: readonly string[],
): Promise<Readonly<{
  executable: readonly DiscoveredExecutablePluginUiArtifact[];
  hostedStatic: readonly DiscoveredHostedStaticPluginUiArtifact[];
}>> {
  const [packageJsonRaw, manifestRaw] = await Promise.all([
    readFile(resolve(projectRoot, 'package.json'), 'utf8'),
    readFile(manifestPath, 'utf8'),
  ]);
  return discoverPluginUiArtifactsFromManifest(projectRoot, JSON.parse(packageJsonRaw) as UnknownRecord,
    JSON.parse(manifestRaw) as UnknownRecord, exportConditions);
}

export function discoverPluginUiArtifactsFromManifest(
  projectRoot: string,
  packageJson: UnknownRecord,
  manifest: UnknownRecord,
  exportConditions?: readonly string[],
) {
  const declarations = readArtifactDeclarations(manifest);
  const executable = resolveExecutableArtifacts(projectRoot, packageJson, manifest, declarations, exportConditions);
  const hostedIds = hostedStaticArtifactIds(declarations);
  const hostedStatic = hostedIds.length === 0
    ? Object.freeze([])
    : resolveHostedStaticArtifactsFromParsed(projectRoot, hostedIds, packageJson);
  return Object.freeze({ executable, hostedStatic });
}
