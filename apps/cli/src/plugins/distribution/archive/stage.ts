import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { createPluginCompatibilityProjectionV1 } from '@happier-dev/protocol/plugins/availability/compatibilityProjectionV1';
import { createPackageAssetArchiveV1, readDeclaredPackageAssetsV1 } from '@happier-dev/protocol/plugins/availability/packageAssetV1';
import type { PluginCompatibilityProjectionV1 } from '@happier-dev/protocol';
import type { PackageAssetArchiveV1 } from '@happier-dev/protocol/plugins/availability';
import { discoverPluginUiArtifactDeclarations } from '@happier-dev/protocol/plugins/contributions/catalog';
import { PluginUiArtifactDigestV1Schema } from '@happier-dev/protocol/plugins/ui/artifactIntegrity';
import { PluginUiArtifactsManifestV2Schema } from '@happier-dev/protocol/plugins/ui/uiArtifactsManifest';
import type { PluginUiArtifactsManifestEntryV2, PluginUiArtifactsManifestV2 } from '@happier-dev/protocol/plugins/ui';

import { readPluginManifest } from '@/plugins/manifest/read';
import type { CanonicalPluginManifest } from '@/plugins/manifest/types';
import type { PluginCompatibilityDiagnostic } from '@/plugins/validation/diagnostics/types';
import { projectPluginAttributedCompatibilityFailure } from '@/plugins/manifest/diagnostics';

import {
  cleanupExtractedPortableArchive,
  extractPortableTarGzipArchive,
} from './extract';
import {
  PortableArchiveError,
  type PortableArchiveFile,
  type PortableArchiveLimits,
} from './types';
import { normalizeNpmPackageName } from '../npm/normalize';
import { readPortableNpmPackageFiles } from '../npm/packageFiles';
import { readBundledDaemonDependencies } from '../npm/bundledDaemonDependencies';

const PACKAGE_MANIFEST_PATH = '.happier-plugin/plugin.json';
const UI_ARTIFACTS_ROOT = 'dist/happier-plugin-ui';
const UI_ARTIFACTS_MANIFEST_PATH = `${UI_ARTIFACTS_ROOT}/ui-artifacts.json`;
type OwnedStagedCandidateState = {
  extracted: Awaited<ReturnType<typeof extractPortableTarGzipArchive>>;
  cleanupPromise: Promise<void> | null;
};
const ownedStagedCandidates = new WeakMap<StagedNpmCompatiblePluginArchive, OwnedStagedCandidateState>();

export type PluginArchiveStagingRejectionCode =
  | 'staging_aborted'
  | 'archive_rejected'
  | 'package_json_missing'
  | 'package_json_invalid'
  | 'package_identity_mismatch'
  | 'package_contract_invalid'
  | 'manifest_invalid'
  | 'manifest_identity_mismatch'
  | 'package_asset_invalid'
  | 'published_entrypoint_invalid'
  | 'declared_file_missing'
  | 'ui_artifact_manifest_missing'
  | 'ui_artifact_manifest_invalid'
  | 'ui_artifact_identity_mismatch'
  | 'ui_artifact_file_missing'
  | 'ui_artifact_digest_mismatch';

export type PluginArchiveStagingRejection = Readonly<{
  code: PluginArchiveStagingRejectionCode;
  message: string;
  archiveCode?: string;
  diagnostics?: readonly PluginCompatibilityDiagnostic[];
}>;

/** Project the existing staging refusal into a change-service failure. */
export function projectPluginArchiveStagingFailure(rejection: PluginArchiveStagingRejection): Readonly<{ code: string; message: string }> {
  const code = projectPluginAttributedCompatibilityFailure(rejection.diagnostics)?.code ?? rejection.code;
  return { code, message: `${rejection.code}: ${rejection.message}` };
}

export type StagedNpmCompatiblePluginArchive = Readonly<{
  rootPath: string;
  inventory: readonly PortableArchiveFile[];
  /** Exact verified archive bytes, supplied by the acquisition boundary. */
  archiveDigestSha256: `sha256:${string}`;
  package: Readonly<{ name: string; version: string }>;
  manifest: Readonly<{
    id: string;
    version: string;
    digest: string;
    value: CanonicalPluginManifest;
  }>;
  generatedUiArtifacts: Readonly<{
    artifactIds: readonly string[];
    /** The exact generated graph validated from this candidate archive. */
    manifest: PluginUiArtifactsManifestV2;
    manifestDigest?: `sha256:${string}`;
  }>;
  /** Exact logical browser-safe archive reconstructed only from admitted package asset Resources. */
  packageAssetArchive: PackageAssetArchiveV1;
  /** Derived only after the extracted manifest and UI inventory are verified. */
  compatibilityProjection: PluginCompatibilityProjectionV1;
}>;

export type StageNpmCompatiblePluginArchiveResult =
  | Readonly<{ ok: true; candidate: StagedNpmCompatiblePluginArchive }>
  | Readonly<{ ok: false; rejection: PluginArchiveStagingRejection }>;

export type StageNpmCompatiblePluginArchiveParams = Readonly<{
  archivePath: string;
  byteLength: number;
  integrity: string;
  archiveDigestSha256: `sha256:${string}`;
  expectedPackage?: Readonly<{ name: string; version: string }>;
  /** Host-owned first-party packing may validate the reserved `happier.*` namespace. */
  manifestAuthority?: 'external' | 'bundled_first_party';
  stagingParentPath: string;
  archiveLimits?: Partial<PortableArchiveLimits>;
  signal?: AbortSignal;
}>;

class CandidateRejected extends Error {
  readonly rejection: PluginArchiveStagingRejection;

  constructor(code: PluginArchiveStagingRejectionCode, message: string, diagnostics?: readonly PluginCompatibilityDiagnostic[]) {
    super(message);
    this.name = 'CandidateRejected';
    this.rejection = Object.freeze({ code, message, ...(diagnostics ? { diagnostics } : {}) });
  }
}

function reject(code: PluginArchiveStagingRejectionCode, message: string): never {
  throw new CandidateRejected(code, message);
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function describeUntrustedPath(path: string): string {
  const characters = Array.from(path);
  const prefix = characters.slice(0, 64).join('');
  return `${JSON.stringify(prefix)}${characters.length > 64 ? '…' : ''}`;
}

function findInventoryFile(
  inventoryByPath: ReadonlyMap<string, PortableArchiveFile>,
  path: string,
  missingCode: PluginArchiveStagingRejectionCode,
): PortableArchiveFile {
  const file = inventoryByPath.get(path);
  if (!file) reject(missingCode, `Candidate is missing required file: ${describeUntrustedPath(path)}`);
  return file;
}

async function readJson(input: Readonly<{
  rootPath: string;
  path: string;
  inventoryByPath: ReadonlyMap<string, PortableArchiveFile>;
  missingCode: PluginArchiveStagingRejectionCode;
  invalidCode: PluginArchiveStagingRejectionCode;
  signal?: AbortSignal;
}>): Promise<Readonly<{ value: unknown; file: PortableArchiveFile }>> {
  assertStagingNotAborted(input.signal);
  const file = findInventoryFile(input.inventoryByPath, input.path, input.missingCode);
  try {
    const raw = await readFile(join(input.rootPath, ...input.path.split('/')), {
      encoding: 'utf8',
      signal: input.signal,
    });
    assertStagingNotAborted(input.signal);
    return { value: JSON.parse(raw), file };
  } catch {
    assertStagingNotAborted(input.signal);
    return reject(input.invalidCode, `${input.path} is not valid JSON`);
  }
}

function assertStagingNotAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) reject('staging_aborted', 'Candidate staging was aborted');
}

function readPackageContract(
  value: unknown,
  expectedPackage: StageNpmCompatiblePluginArchiveParams['expectedPackage'],
  manifestAuthority: StageNpmCompatiblePluginArchiveParams['manifestAuthority'],
): Readonly<{ name: string; version: string; files: readonly string[]; bundledRoots: readonly string[] }> {
  if (!isRecord(value)) reject('package_json_invalid', 'package.json must contain an object');
  if (typeof value.name !== 'string' || typeof value.version !== 'string') {
    reject('package_json_invalid', 'package.json must declare string name and version values');
  }
  try {
    if (normalizeNpmPackageName(value.name) !== value.name) throw new Error('non-canonical package name');
  } catch {
    reject('package_json_invalid', 'package.json must declare a canonical npm package name');
  }
  if (!value.version || value.version !== value.version.trim()) {
    reject('package_json_invalid', 'package.json must declare a canonical package version');
  }
  if (expectedPackage && (value.name !== expectedPackage.name || value.version !== expectedPackage.version)) {
    reject('package_identity_mismatch', 'package.json name/version do not match the exact resolved npm artifact');
  }
  if (manifestAuthority === 'bundled_first_party') {
    // This authority is only granted by the canonical workspace pack owner.
    // First-party bundled sources deliberately remain private and omit the
    // external-plugin discovery metadata from their package contract.
    if (value.private !== true || value.keywords !== undefined || value.happier !== undefined) {
      reject('package_contract_invalid', 'Bundled first-party package.json must remain private and omit external plugin metadata');
    }
  } else {
    const keywords = value.keywords;
    if (!Array.isArray(keywords) || !keywords.every((item) => typeof item === 'string') || !keywords.includes('happier-plugin')) {
      reject('package_contract_invalid', 'package.json must declare the happier-plugin keyword');
    }
    const happier = value.happier;
    if (!isRecord(happier) || happier.manifest !== PACKAGE_MANIFEST_PATH) {
      reject('package_contract_invalid', `package.json happier.manifest must be exactly ${PACKAGE_MANIFEST_PATH}`);
    }
  }
  let files: readonly string[];
  let bundledRoots: readonly string[];
  try {
    files = readPortableNpmPackageFiles(value.files);
    bundledRoots = manifestAuthority === 'bundled_first_party'
      ? []
      : [...readBundledDaemonDependencies(value).keys()].map((name) => `node_modules/${name}`);
  } catch (cause) {
    reject(
      'package_contract_invalid',
      cause instanceof Error ? cause.message : 'package.json files is not a valid selected-file inventory',
    );
  }
  return { name: value.name, version: value.version, files, bundledRoots };
}

function validatePortablePackageInventory(
  inventory: readonly PortableArchiveFile[],
  selectedPaths: readonly string[],
  bundledRoots: readonly string[],
  manifestAuthority: StageNpmCompatiblePluginArchiveParams['manifestAuthority'],
): void {
  const paths = new Set(inventory.map((file) => file.path));
  const missingBundle = bundledRoots.find((root) => !paths.has(`${root}/package.json`));
  if (missingBundle !== undefined) {
    reject('package_contract_invalid', `Portable plugin artifact is missing bundled dependency ${missingBundle}`);
  }
  const unownedModule = inventory.find(({ path }) => (
    (path === 'node_modules' || path.startsWith('node_modules/'))
    && !bundledRoots.some((root) => path.startsWith(`${root}/`))
  ));
  if (unownedModule) {
    reject('package_contract_invalid', 'Portable plugin artifacts must not contain an undeclared node_modules dependency tree');
  }
  const isSelected = (path: string, selectedPath: string): boolean => (
    path === selectedPath || path.startsWith(`${selectedPath}/`)
  );
  const allSelectedPaths = [...selectedPaths, ...bundledRoots];
  const unselected = inventory.find((file) => (
    file.path !== 'package.json'
    && !(manifestAuthority === 'bundled_first_party' && file.path === PACKAGE_MANIFEST_PATH)
    && !allSelectedPaths.some((selectedPath) => isSelected(file.path, selectedPath))
  ));
  if (unselected) {
    reject(
      'package_contract_invalid',
      `Portable plugin artifact contains a file absent from package.json files: ${describeUntrustedPath(unselected.path)}`,
    );
  }
  const staleSelection = selectedPaths.find((selectedPath) => (
    !inventory.some((file) => isSelected(file.path, selectedPath))
  ));
  if (staleSelection) {
    reject(
      'package_contract_invalid',
      `package.json files selects a path absent from the portable artifact: ${describeUntrustedPath(staleSelection)}`,
    );
  }
}

function readDeclaredFilePath(value: string, label: string): string {
  if (!value.startsWith('./') || value.includes('\\') || value.includes('\u0000')) {
    return reject('published_entrypoint_invalid', `${label} must be a portable plugin-relative path`);
  }
  const path = value.slice(2);
  const segments = path.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    return reject('published_entrypoint_invalid', `${label} must not traverse or contain empty segments`);
  }
  return path;
}

function validatePublishedEntrypoints(
  manifest: CanonicalPluginManifest,
  inventoryByPath: ReadonlyMap<string, PortableArchiveFile>,
): void {
  if (manifest.entrypoints?.development && !manifest.entrypoints.daemon) {
    reject('published_entrypoint_invalid', 'Published npm plugins may not rely on a development-only entrypoint');
  }
  if (manifest.entrypoints?.daemon) {
    const daemonPath = readDeclaredFilePath(manifest.entrypoints.daemon, 'entrypoints.daemon');
    findInventoryFile(inventoryByPath, daemonPath, 'declared_file_missing');
  }
}

function readUiFilePath(value: string): string {
  const path = value.trim();
  if (!path || path.startsWith('/') || /^[A-Za-z]:/u.test(path) || path.includes('\\')) {
    reject('ui_artifact_manifest_invalid', `UI artifact path is not portable: ${describeUntrustedPath(value)}`);
  }
  const segments = path.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    reject('ui_artifact_manifest_invalid', `UI artifact path is not relative: ${describeUntrustedPath(value)}`);
  }
  return path;
}

async function computeUiFileSetDigest(input: Readonly<{
  rootPath: string;
  files: readonly Readonly<{ relativePath: string; inventory: PortableArchiveFile }>[];
  signal?: AbortSignal;
}>): Promise<`sha256:${string}`> {
  assertStagingNotAborted(input.signal);
  const hash = createHash('sha256').update('happier.pluginUi.fileSet.v1\n');
  for (const file of [...input.files].sort((left, right) => left.relativePath.localeCompare(right.relativePath))) {
    const pathBytes = Buffer.from(file.relativePath, 'utf8');
    hash.update(`path:${pathBytes.byteLength}\n`);
    hash.update(pathBytes);
    hash.update(`\nbytes:${file.inventory.byteLength}\n`);
    await new Promise<void>((resolve, rejectPromise) => {
      const stream = createReadStream(join(input.rootPath, UI_ARTIFACTS_ROOT, ...file.relativePath.split('/')), {
        signal: input.signal,
      });
      stream.on('data', (chunk) => hash.update(chunk));
      stream.once('end', resolve);
      stream.once('error', rejectPromise);
    });
    hash.update('\n');
    assertStagingNotAborted(input.signal);
  }
  return `sha256:${hash.digest('hex')}`;
}

async function validateUiArtifacts(input: Readonly<{
  rootPath: string;
  manifest: CanonicalPluginManifest;
  inventoryByPath: ReadonlyMap<string, PortableArchiveFile>;
  signal?: AbortSignal;
}>): Promise<StagedNpmCompatiblePluginArchive['generatedUiArtifacts']> {
  assertStagingNotAborted(input.signal);
  const declarations = discoverPluginUiArtifactDeclarations(input.manifest.contributes);
  if (!declarations.ok) reject('manifest_invalid', declarations.message);
  const expected = declarations.artifacts;
  const expectedIds = [...expected.keys()].sort((left, right) => left.localeCompare(right));
  const manifestFile = input.inventoryByPath.get(UI_ARTIFACTS_MANIFEST_PATH);
  const packagedFiles = [...input.inventoryByPath.keys()]
    .filter((path) => path.startsWith(`${UI_ARTIFACTS_ROOT}/`) && path !== UI_ARTIFACTS_MANIFEST_PATH)
    .map((path) => path.slice(UI_ARTIFACTS_ROOT.length + 1))
    .sort((left, right) => left.localeCompare(right));
  if (expectedIds.length === 0) {
    if (packagedFiles.length > 0) {
      reject('ui_artifact_identity_mismatch', 'Candidate contains generated UI artifacts that no contribution declares');
    }
    if (manifestFile) {
      const parsedJson = await readJson({
        rootPath: input.rootPath,
        path: UI_ARTIFACTS_MANIFEST_PATH,
        inventoryByPath: input.inventoryByPath,
        missingCode: 'ui_artifact_manifest_missing',
        invalidCode: 'ui_artifact_manifest_invalid',
        signal: input.signal,
      });
      const parsed = PluginUiArtifactsManifestV2Schema.safeParse(parsedJson.value);
      if (!parsed.success || parsed.data.entries.length > 0) {
        reject('ui_artifact_identity_mismatch', 'Candidate contains generated UI artifacts that no contribution declares');
      }
      return Object.freeze({
        artifactIds: Object.freeze([]),
        manifest: parsed.data,
      });
    }
    return Object.freeze({
      artifactIds: Object.freeze([]),
      manifest: PluginUiArtifactsManifestV2Schema.parse({ version: 2, entries: [] }),
    });
  }
  if (!manifestFile) reject('ui_artifact_manifest_missing', 'Candidate is missing generated UI artifact inventory');
  const parsedJson = await readJson({
    rootPath: input.rootPath,
    path: UI_ARTIFACTS_MANIFEST_PATH,
    inventoryByPath: input.inventoryByPath,
    missingCode: 'ui_artifact_manifest_missing',
    invalidCode: 'ui_artifact_manifest_invalid',
    signal: input.signal,
  });
  const parsed = PluginUiArtifactsManifestV2Schema.safeParse(parsedJson.value);
  if (!parsed.success) reject('ui_artifact_manifest_invalid', 'Generated UI artifact inventory does not match its schema');

  const actualIds = [...new Set(parsed.data.entries.map((entry) => entry.artifactId))]
    .sort((left, right) => left.localeCompare(right));
  if (actualIds.length !== expectedIds.length || actualIds.some((id, index) => id !== expectedIds[index])) {
    reject('ui_artifact_identity_mismatch', 'Generated UI artifacts do not exactly match manifest artifact references');
  }

  const claimedFiles = new Set<string>();
  const artifactSlots = new Set<string>();
  const digestChecks: Array<Readonly<{
    artifactId: string;
    expectedDigest: string;
    files: readonly Readonly<{ relativePath: string; inventory: PortableArchiveFile }>[];
  }>> = [];
  for (const entry of parsed.data.entries) {
    const expectation = expected.get(entry.artifactId);
    if (expectation?.tier !== entry.tier) {
      reject('ui_artifact_identity_mismatch', `Generated UI artifact tier does not match its declaration: ${entry.artifactId}`);
    }
    if (
      entry.tier === 'reactNative'
      && expectation.requestedExports.some((name) => !entry.executable.exports.includes(name))
    ) {
      reject(
        'ui_artifact_identity_mismatch',
        `Generated React Native UI artifact export does not match the declaration: ${entry.artifactId}`,
      );
    }
    const slot = `${entry.artifactId}\u0000${entry.tier}`;
    if (artifactSlots.has(slot)) {
      reject('ui_artifact_identity_mismatch', `Generated UI artifact slot is declared more than once: ${entry.artifactId}`);
    }
    artifactSlots.add(slot);
    digestChecks.push(prepareUiArtifactEntryCheck({
      entry,
      inventoryByPath: input.inventoryByPath,
      claimedFiles,
      signal: input.signal,
    }));
  }
  const actualDigests = await Promise.all(
    digestChecks.map((check) => computeUiFileSetDigest({
      rootPath: input.rootPath,
      files: check.files,
      signal: input.signal,
    })),
  );
  for (let i = 0; i < digestChecks.length; i += 1) {
    const check = digestChecks[i]!;
    if (actualDigests[i] !== check.expectedDigest) {
      reject('ui_artifact_digest_mismatch', `UI artifact digest mismatch for ${check.artifactId}`);
    }
  }
  const claimed = [...claimedFiles].sort((left, right) => left.localeCompare(right));
  if (packagedFiles.length !== claimed.length || packagedFiles.some((path, index) => path !== claimed[index])) {
    reject('ui_artifact_identity_mismatch', 'Generated UI artifact inventory does not claim exactly the packaged artifact files');
  }
  return Object.freeze({
    artifactIds: Object.freeze(actualIds),
    manifest: parsed.data,
    manifestDigest: parsedJson.file.digest,
  });
}

async function createStagedPackageAssetArchive(input: Readonly<{
  rootPath: string;
  manifest: CanonicalPluginManifest;
  inventoryByPath: ReadonlyMap<string, PortableArchiveFile>;
  signal?: AbortSignal;
}>): Promise<PackageAssetArchiveV1> {
  assertStagingNotAborted(input.signal);
  const declaredAssets = readDeclaredPackageAssetsV1(input.manifest);
  if (!declaredAssets) {
    return reject('package_asset_invalid', 'Manifest package asset declarations are not archive-safe');
  }
  const declaredEntries = declaredAssets.map((asset) => ({
    asset,
    inventory: findInventoryFile(input.inventoryByPath, asset.path, 'declared_file_missing'),
  }));
  const files = await Promise.all(declaredEntries.map(async ({ asset, inventory }) => {
    const bytes = await readFile(join(input.rootPath, ...asset.path.split('/')), { signal: input.signal });
    assertStagingNotAborted(input.signal);
    if (bytes.byteLength !== inventory.byteLength) {
      return reject('package_asset_invalid', `Package asset bytes changed during staging: ${describeUntrustedPath(asset.path)}`);
    }
    return { path: asset.path, bytes };
  }));
  const archive = createPackageAssetArchiveV1({ manifest: input.manifest, files });
  if (!archive) return reject('package_asset_invalid', 'Package asset bytes do not match the declared archive contract');
  return archive;
}

function prepareUiArtifactEntryCheck(input: Readonly<{
  entry: PluginUiArtifactsManifestEntryV2;
  inventoryByPath: ReadonlyMap<string, PortableArchiveFile>;
  claimedFiles: Set<string>;
  signal?: AbortSignal;
}>): Readonly<{
  artifactId: string;
  expectedDigest: string;
  files: readonly Readonly<{ relativePath: string; inventory: PortableArchiveFile }>[];
}> {
  assertStagingNotAborted(input.signal);
  const entryPath = readUiFilePath(input.entry.entry);
  const declaredPaths = input.entry.files.map((file) => readUiFilePath(file.relativePath));
  if (!declaredPaths.includes(entryPath) || new Set(declaredPaths).size !== declaredPaths.length) {
    reject('ui_artifact_manifest_invalid', `UI artifact ${input.entry.artifactId} has an invalid file set`);
  }
  const files = input.entry.files.map((declaredFile) => {
    const relativePath = readUiFilePath(declaredFile.relativePath);
    if (input.claimedFiles.has(relativePath)) {
      reject('ui_artifact_identity_mismatch', `UI artifact file is claimed more than once: ${relativePath}`);
    }
    input.claimedFiles.add(relativePath);
    const inventoryPath = `${UI_ARTIFACTS_ROOT}/${relativePath}`;
    const inventory = findInventoryFile(input.inventoryByPath, inventoryPath, 'ui_artifact_file_missing');
    if (inventory.byteLength !== declaredFile.byteSize || inventory.digest !== declaredFile.digest) {
      reject('ui_artifact_digest_mismatch', `UI artifact file integrity mismatch: ${relativePath}`);
    }
    return {
      relativePath,
      inventory,
    };
  });
  return {
    artifactId: input.entry.artifactId,
    expectedDigest: input.entry.digest,
    files,
  };
}

function rejectionFromCause(cause: unknown, signal: AbortSignal | undefined): PluginArchiveStagingRejection {
  if (signal?.aborted) return Object.freeze({ code: 'staging_aborted', message: 'Candidate staging was aborted' });
  if (cause instanceof CandidateRejected) return cause.rejection;
  if (cause instanceof PortableArchiveError) {
    if (cause.code === 'archive_aborted') return Object.freeze({ code: 'staging_aborted', message: cause.message, archiveCode: cause.code });
    return Object.freeze({ code: 'archive_rejected', message: cause.message, archiveCode: cause.code });
  }
  return Object.freeze({ code: 'archive_rejected', message: 'Candidate staging failed before validation completed' });
}

export type ValidatedStagedNpmCompatiblePluginTree = Readonly<{
  package: Readonly<{ name: string; version: string }>;
  manifest: Readonly<{
    id: string;
    version: string;
    digest: string;
    value: CanonicalPluginManifest;
  }>;
  generatedUiArtifacts: StagedNpmCompatiblePluginArchive['generatedUiArtifacts'];
  packageAssetArchive: PackageAssetArchiveV1;
  compatibilityProjection: PluginCompatibilityProjectionV1;
}>;

export type ValidateStagedNpmCompatiblePluginTreeParams = Readonly<{
  rootPath: string;
  inventory: readonly PortableArchiveFile[];
  expectedPackage?: Readonly<{ name: string; version: string }>;
  manifestAuthority?: 'external' | 'bundled_first_party';
  signal?: AbortSignal;
}>;

export type ValidateStagedNpmCompatiblePluginTreeResult =
  | Readonly<{ ok: true; validated: ValidatedStagedNpmCompatiblePluginTree }>
  | Readonly<{ ok: false; rejection: PluginArchiveStagingRejection }>;

export function rejectPortableArchiveCause(
  cause: unknown,
  signal?: AbortSignal,
): PluginArchiveStagingRejection {
  return rejectionFromCause(cause, signal);
}

/**
 * Canonical validator for an already-staged npm-compatible plugin tree.
 * Consumed by both archive extraction staging (stageNpmCompatiblePluginArchive)
 * and local packaging (packLocalPlugin) so both paths enforce the exact same
 * package contract, manifest ingestion, entrypoint, UI artifact, and asset checks.
 */
export async function validateStagedNpmCompatiblePluginTree(
  params: ValidateStagedNpmCompatiblePluginTreeParams,
): Promise<ValidateStagedNpmCompatiblePluginTreeResult> {
  try {
    assertStagingNotAborted(params.signal);
    const inventoryByPath = new Map(params.inventory.map((file) => [file.path, file] as const));
    const packageJson = await readJson({
      rootPath: params.rootPath,
      path: 'package.json',
      inventoryByPath,
      missingCode: 'package_json_missing',
      invalidCode: 'package_json_invalid',
      signal: params.signal,
    });
    const packageContract = readPackageContract(packageJson.value, params.expectedPackage, params.manifestAuthority);
    validatePortablePackageInventory(params.inventory, packageContract.files, packageContract.bundledRoots, params.manifestAuthority);
    const packageIdentity = Object.freeze({
      name: packageContract.name,
      version: packageContract.version,
    });
    // The manifest carries no byte ceiling of its own. Strict UTF-8 decoding,
    // JSON parsing, schema/semantic validation, and the depth-bounded traversal
    // guard belong to manifest ingestion below; per-file and aggregate
    // expansion bounds belong to the archive limits already applied above.
    // First-party manifests are legitimately large (Channels publishes ~1.5 MiB
    // of declarative contributes and localized strings), so a generic
    // metadata cap here only rejected valid products.
    const manifestFile = findInventoryFile(inventoryByPath, PACKAGE_MANIFEST_PATH, 'manifest_invalid');
    const manifestResult = await readPluginManifest({
      manifestPath: join(params.rootPath, PACKAGE_MANIFEST_PATH),
      ...(params.manifestAuthority ? { manifestAuthority: params.manifestAuthority } : {}),
      // Staging only ever expands a published package or archive, which is
      // exactly what the registry-lifecycle rules describe.
      sourceProvenance: 'registryCustodied',
      registryPackageName: params.expectedPackage?.name,
    });
    assertStagingNotAborted(params.signal);
    if (!manifestResult.ok) {
      // General ingestion messages can echo unverified manifest keys/values.
      // Settings attribution and the host-authored engine reason are value-free.
      const diagnostics = manifestResult.diagnostics.map(diagnostic => diagnostic.contribution || diagnostic.code === 'plugin_manifest_engine_incompatible'
        ? diagnostic
        : { code: diagnostic.code, message: 'Plugin manifest failed strict ingestion and semantic validation' });
      throw new CandidateRejected('manifest_invalid', diagnostics.map(diagnostic => diagnostic.message).join('\n'), diagnostics);
    }
    if (manifestResult.manifest.version !== packageIdentity.version) {
      reject('manifest_identity_mismatch', 'Plugin manifest version does not match package.json version');
    }
    validatePublishedEntrypoints(manifestResult.manifest, inventoryByPath);
    const generatedUiArtifacts = await validateUiArtifacts({
      rootPath: params.rootPath,
      manifest: manifestResult.manifest,
      inventoryByPath,
      signal: params.signal,
    });
    const packageAssetArchive = await createStagedPackageAssetArchive({
      rootPath: params.rootPath,
      manifest: manifestResult.manifest,
      inventoryByPath,
      signal: params.signal,
    });
    const compatibilityProjection = createPluginCompatibilityProjectionV1({
      manifest: manifestResult.manifest,
      uiArtifacts: generatedUiArtifacts.manifest,
    });
    return Object.freeze({
      ok: true,
      validated: Object.freeze({
        package: packageIdentity,
        manifest: Object.freeze({
          id: manifestResult.manifest.id,
          version: manifestResult.manifest.version,
          digest: manifestFile.digest,
          value: manifestResult.manifest,
        }),
        generatedUiArtifacts,
        packageAssetArchive,
        compatibilityProjection,
      }),
    });
  } catch (cause) {
    return Object.freeze({ ok: false, rejection: rejectionFromCause(cause, params.signal) });
  }
}

export async function stageNpmCompatiblePluginArchive(
  params: StageNpmCompatiblePluginArchiveParams,
): Promise<StageNpmCompatiblePluginArchiveResult> {
  let extracted: Awaited<ReturnType<typeof extractPortableTarGzipArchive>> | undefined;
  try {
    const archiveDigestSha256 = PluginUiArtifactDigestV1Schema.parse(params.archiveDigestSha256);
    extracted = await extractPortableTarGzipArchive({
      archivePath: params.archivePath,
      expectedArchiveBytes: params.byteLength,
      expectedIntegrity: params.integrity,
      stagingParentPath: params.stagingParentPath,
      stripRootDirectory: 'package',
      limits: params.archiveLimits,
      signal: params.signal,
    });
    const validatedResult = await validateStagedNpmCompatiblePluginTree({
      rootPath: extracted.rootPath,
      inventory: extracted.inventory,
      expectedPackage: params.expectedPackage,
      ...(params.manifestAuthority ? { manifestAuthority: params.manifestAuthority } : {}),
      signal: params.signal,
    });
    if (!validatedResult.ok) {
      await cleanupExtractedPortableArchive(extracted);
      return validatedResult;
    }
    const { validated } = validatedResult;
    const staged: StagedNpmCompatiblePluginArchive = Object.freeze({
      rootPath: extracted.rootPath,
      inventory: extracted.inventory,
      archiveDigestSha256,
      package: validated.package,
      manifest: validated.manifest,
      generatedUiArtifacts: validated.generatedUiArtifacts,
      packageAssetArchive: validated.packageAssetArchive,
      compatibilityProjection: validated.compatibilityProjection,
    });
    ownedStagedCandidates.set(staged, { extracted, cleanupPromise: null });
    return Object.freeze({ ok: true, candidate: staged });
  } catch (cause) {
    if (extracted) await cleanupExtractedPortableArchive(extracted);
    return Object.freeze({ ok: false, rejection: rejectionFromCause(cause, params.signal) });
  }
}

export function cleanupStagedNpmCompatiblePluginArchive(candidate: StagedNpmCompatiblePluginArchive): Promise<void> {
  const state = ownedStagedCandidates.get(candidate);
  if (!state) return Promise.reject(new Error('Refusing to clean a path without an operation-owned staged candidate handle'));
  if (state.cleanupPromise) return state.cleanupPromise;
  const cleanupPromise = cleanupExtractedPortableArchive(state.extracted)
    .then(() => { ownedStagedCandidates.delete(candidate); })
    .catch((cause: unknown) => {
      state.cleanupPromise = null;
      throw cause;
    });
  state.cleanupPromise = cleanupPromise;
  return cleanupPromise;
}
