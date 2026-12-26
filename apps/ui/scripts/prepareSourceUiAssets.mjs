import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { access, copyFile, mkdir, readFile, realpath, rename, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, normalize, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readBuildInputIdentity } from '../../../scripts/workspaces/buildInputConvergence.mjs';
import { readWorkspacePackages } from '../../../packages/cli-common/sourceRuntimeEntries.mjs';
import { readJsonIfExists } from '../../stack/scripts/utils/fs/json.mjs';
import { dependencyInputsIdentity, resolveDependencyRefreshMarkerPath } from '../../stack/scripts/utils/proc/dependency_refresh.mjs';
import { SOURCE_UI_ASSET_OUTPUT_PATHS, SOURCE_UI_ASSET_RECORD_FILENAME } from './sourceUiAssetPaths.mjs';

export function resolveSourceUiAssetsRecordPath(inventoryPath) {
    return resolve(dirname(inventoryPath), SOURCE_UI_ASSET_RECORD_FILENAME);
}

export function readSourceUiAssetsRecord(path) {
    try { return JSON.parse(readFileSync(path, 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; return null; }
}

async function writeChanged(path, contents) {
    const current = await readFile(path, 'utf8').catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return null;
    });
    if (current === contents) return;
    await mkdir(dirname(path), { recursive: true });
    const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
    await writeFile(temporary, contents);
    await rename(temporary, path);
}

/** Every source asset record is written here, so the locale store it names
 * learns about it whatever storage root or HOME this process runs under. */
async function writeSourceUiAssetsRecord(path, record) {
    await writeChanged(path, `${JSON.stringify(record)}\n`);
    const { registerLocaleReferences } = await import('./prepareLocaleAssets.mjs');
    await registerLocaleReferences(path, record.assetPaths ?? []);
}

/** Publish references only after the containing owner admits their asset files. */
export async function publishSourceUiAssets({ recordPath, outputPath = recordPath }) {
    const prepared = readSourceUiAssetsRecord(recordPath);
    if (!prepared) throw new Error(`Missing prepared UI assets: ${recordPath}`);
    const localeMaps = [];
    for (const { candidatePath, outputPath: publicationPath } of prepared.publications) {
        const contents = await readFile(candidatePath, 'utf8');
        if ([SOURCE_UI_ASSET_OUTPUT_PATHS.locales, SOURCE_UI_ASSET_OUTPUT_PATHS.localesWeb]
            .some(path => publicationPath.endsWith(normalize(path)))) {
            localeMaps.push({ outputPath: publicationPath, contents });
        } else {
            await writeChanged(publicationPath, contents);
        }
    }
    if (localeMaps.length > 0) {
        const { publishLocaleMap } = await import('./prepareLocaleAssets.mjs');
        await publishLocaleMap({ uiPackageDir: resolve(dirname(localeMaps[0].outputPath), '../..'),
            ...localeMaps[0], maps: localeMaps });
    }
    // A published record has no pending candidates. Keep the record shape
    // readable after in-place publication without retaining compiler scratch.
    const published = { ...prepared, publications: [] };
    await writeSourceUiAssetsRecord(outputPath, published);
    return published;
}

function pairedAssetPath(directory, repoRoot, path) {
    const member = relative(repoRoot, path);
    if (!member || isAbsolute(member) || member === '..' || member.startsWith('..' + sep)) {
        throw new Error(`Prepared UI asset is outside its checkout: ${path}`);
    }
    return resolve(directory, member);
}

async function retainPairedUiAssets({ directory, installIdentity, tree }, repoRoot, groups) {
    const paths = new Set(groups.flatMap(group => [group.outputPath, ...group.assetPaths]));
    for (const path of paths) {
        const captured = pairedAssetPath(directory, repoRoot, path);
        await mkdir(dirname(captured), { recursive: true });
        await copyFile(path, captured);
    }
    await writeChanged(resolve(directory, SOURCE_UI_ASSET_RECORD_FILENAME),
        `${JSON.stringify({ repoRoot, installIdentity, tree, groups })}\n`);
}

function readPairedUiAssets(pair, repoRoot) {
    // A prepared checkout can arrive with a previous capture while the caller
    // provides a fresh destination for the next one. RED still starts cold.
    const directory = pair?.retain ? pair.previousDirectory : pair?.directory;
    if (!directory) return null;
    let recorded;
    try { recorded = readSourceUiAssetsRecord(resolve(directory, SOURCE_UI_ASSET_RECORD_FILENAME)); }
    catch (error) {
        if (error instanceof SyntaxError) return null;
        throw error;
    }
    if (recorded?.installIdentity !== pair.installIdentity || !Array.isArray(recorded?.groups)) return null;
    const rebase = path => pairedAssetPath(repoRoot, recorded.repoRoot, path);
    const groups = new Map(recorded.groups.map(group => [rebase(group.outputPath), {
        ...group,
        inputPaths: group.inputPaths.map(path => path.startsWith(recorded.repoRoot + sep) ? rebase(path) : path),
        assetPaths: group.assetPaths.map(rebase),
        capturedOutput: pairedAssetPath(directory, recorded.repoRoot, group.outputPath),
        capturedAssets: group.assetPaths.map(path => pairedAssetPath(directory, recorded.repoRoot, path)),
    }]));
    return { groups, tree: recorded.tree };
}

// A metafile names resolved inputs, not absent alternatives. Only regular source
// edits preserve the set of candidates. The group fingerprint checks their bytes.
async function browserResolutionUnchanged({ repository, tree }, previousTree) {
    if (!tree || !previousTree) return false;
    if (tree === previousTree) return true;
    if (!repository) return false;
    let changes;
    try {
        changes = execFileSync('git', ['diff-tree', '-r', '--no-renames', '--raw', '-z', previousTree, tree, '--'],
            { cwd: repository, encoding: 'utf8', maxBuffer: 2 ** 31 - 1, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
        // The previous tree may no longer be present in this worker's object store.
        return false;
    }
    const fields = changes.split('\0');
    for (let index = 0; index < fields.length - 1; index += 2) {
        const status = fields[index];
        if (!status.startsWith(':100') || !status.endsWith(' M') || !/\.[cm]?[jt]sx?$/u.test(fields[index + 1])) return false;
    }
    return true;
}

/** The existing UI compiler subprocess owns both source-driven asset families. */
export async function prepareSourceUiAssets(options) {
    const { openLocalePreparation } = await import('./prepareLocaleAssets.mjs');
    // Locale bundles stay retained by this preparation until its record names them.
    const preparation = await openLocalePreparation(resolve(options.uiPackageDir, '.expo/hstack/locales'));
    try { return await prepareSourceUiAssetsWith({ ...options, preparation }); }
    finally { await preparation.close(); }
}

/** The git-ignored worker bundles and worklet core, from their own source compilers,
 * selected by the same task policy as installation. */
async function readSourceWorkerSpecs(uiPackageDir, includePublicBrowserWorkers) {
    const { resolveUiPostinstallTasks } = await import('../tools/resolveUiPostinstallTasks.mjs');
    const tasks = resolveUiPostinstallTasks({ env: process.env });
    const web = includePublicBrowserWorkers && tasks.includes('vendor-password-kdf-worker');
    // The compiler module joins the bundler's own input list (its metafile).
    const tool = path => [fileURLToPath(new URL(path, import.meta.url)), fileURLToPath(new URL('../tools/sourceAsset.mjs', import.meta.url))];
    const worker = (build, modulePath) => async ({ uiPackageDir, outputPath }) => {
        const built = await build({ uiDirectory: uiPackageDir, outputFile: outputPath });
        return { outputPath, assetPaths: [], inputPaths: [...tool(modulePath), ...built.inputPaths] };
    };
    const specs = [];
    if (tasks.includes('prepare-atmosphere-renderers')) {
        const modulePath = '../tools/atmosphere/buildAtmosphereRenderers.mjs';
        const { buildAtmosphereRenderers, buildNativeGlyphTypeface, resolveAtmosphereRendererInputs } = await import(modulePath);
        const { core, workerEntry } = resolveAtmosphereRendererInputs({ uiDirectory: uiPackageDir, web });
        const generate = target => async ({ outputPath }) => {
            const built = await buildAtmosphereRenderers({ uiDirectory: uiPackageDir, outputDirectory: dirname(outputPath),
                native: target === 'worklet', web: target === 'worker' });
            return { outputPath, assetPaths: [], inputPaths: [...tool(modulePath), ...built.inputPaths] };
        };
        // A Node-only preparation and a browser preparation share the worklet's inputs.
        specs.push({ generate: generate('worklet'), entryPaths: [core], retainOnCompilerFailure: true,
            source: SOURCE_UI_ASSET_OUTPUT_PATHS.atmosphereWorklet, candidate: 'backdropWorkletCore.generated.js' });
        if (workerEntry) specs.push({ generate: generate('worker'), entryPaths: [core, workerEntry], retainOnCompilerFailure: true,
            source: SOURCE_UI_ASSET_OUTPUT_PATHS.atmosphereWorker, candidate: 'happier-atmosphere-worker.js' });
        specs.push({ source: SOURCE_UI_ASSET_OUTPUT_PATHS.nativeGlyphTypeface, candidate: 'glyphTypeface.generated.js',
            generate: async ({ uiPackageDir, outputPath }) => {
                const built = await buildNativeGlyphTypeface({ uiDirectory: uiPackageDir, outputPath });
                return { ...built, inputPaths: [...tool(modulePath), ...built.inputPaths] };
            } });
    }
    if (web) {
        const { buildPasswordKdfWorker } = await import('../tools/password/buildPasswordKdfWorker.mjs');
        specs.push({ generate: worker(buildPasswordKdfWorker, '../tools/password/buildPasswordKdfWorker.mjs'), retainOnCompilerFailure: true,
            source: SOURCE_UI_ASSET_OUTPUT_PATHS.passwordKdfWorker, candidate: 'happier-password-kdf-worker.js' });
    }
    if (includePublicBrowserWorkers && tasks.includes('vendor-crypto-worker')) {
        const { buildCryptoWorker } = await import('../tools/crypto/buildCryptoWorker.mjs');
        specs.push({ generate: worker(buildCryptoWorker, '../tools/crypto/buildCryptoWorker.mjs'), retainOnCompilerFailure: true,
            source: SOURCE_UI_ASSET_OUTPUT_PATHS.cryptoWorker, candidate: 'happier-crypto-worker.js' });
    }
    if (includePublicBrowserWorkers && tasks.includes('vendor-shiki-worker')) {
        const { buildShikiWorker } = await import('../tools/shiki/buildShikiWorker.mjs');
        specs.push({ generate: worker(buildShikiWorker, '../tools/shiki/buildShikiWorker.mjs'), source: SOURCE_UI_ASSET_OUTPUT_PATHS.shikiWorker, candidate: 'happier-shiki-worker.js' });
    }
    return specs;
}

async function prepareSourceUiAssetsWith({ uiPackageDir, outputDir, recordPath, retainedRecordPath = recordPath,
    deferPublication = false, retainLastGreenWorkers = false, includePublicBrowserWorkers = true,
    includeLocaleBundles = true, includeBrowserModules = false, pairedPreparation, preparation }) {
    const { prepareLocaleAssets } = await import('./prepareLocaleAssets.mjs');
    const { generateShikiGrammarAssets } = await import('./generateShikiGrammarAssets.mjs');
    const localeSpecs = [
        { generate: options => prepareLocaleAssets({ ...options, projection: 'native' }),
            source: SOURCE_UI_ASSET_OUTPUT_PATHS.locales, candidate: 'locales.js' },
        { generate: options => prepareLocaleAssets({ ...options, projection: 'web' }),
            source: SOURCE_UI_ASSET_OUTPUT_PATHS.localesWeb, candidate: 'locales.web.js' },
    ];
    const specs = [
        ...(includeLocaleBundles ? localeSpecs : []),
        { generate: generateShikiGrammarAssets, source: SOURCE_UI_ASSET_OUTPUT_PATHS.shiki, candidate: 'shiki.js' },
        ...await readSourceWorkerSpecs(uiPackageDir, includePublicBrowserWorkers),
    ];
    if (includeBrowserModules) {
        const { readSourceBrowserSpecs } = await import('./prepareUiBrowserBundles.mjs');
        specs.push(...await readSourceBrowserSpecs(uiPackageDir));
    }
    const assets = [];
    const publications = [];
    const groups = [];
    // A prior payload could have modified any local publication. Carry forward
    // only the producer's captured bytes, even when the checkout still has a record.
    const retained = pairedPreparation?.previousDirectory ? null : readSourceUiAssetsRecord(retainedRecordPath);
    const repoRoot = resolve(uiPackageDir, '../..');
    const paired = readPairedUiAssets(pairedPreparation, repoRoot);
    const resolutionCurrent = includeBrowserModules && paired && await browserResolutionUnchanged(pairedPreparation, paired.tree);
    // esbuild resolves symlinks in worker metafiles, including macOS scratch.
    const realRoot = await realpath(repoRoot);
    const checkoutPath = path => path.startsWith(realRoot + sep) ? pairedAssetPath(repoRoot, realRoot, path) : path;
    const packages = await readWorkspacePackages(repoRoot);
    const packageRoots = new Map([...packages.values()].map(owner => [owner.root, owner]));
    const dependencyMarker = await readJsonIfExists(resolveDependencyRefreshMarkerPath(repoRoot));
    const dependencyIdentity = dependencyMarker && Array.isArray(dependencyMarker.inputs)
        ? dependencyInputsIdentity(dependencyMarker.identity, dependencyMarker.inputs) : dependencyMarker;
    let compiled = 0;
    for (const { generate, source, candidate, entryPaths, inputOptions = [], pairedOnly, requiresResolution, retainOnCompilerFailure } of specs) {
        const identity = inputPaths => readBuildInputIdentity({ sourceDir: repoRoot,
            files: inputPaths.map(path => relative(repoRoot, path)), options: [process.version, dependencyIdentity, ...inputOptions] });
        const publicationPath = resolve(uiPackageDir, source);
        const candidatePath = resolve(outputDir, 'source-assets', candidate);
        // Direct browser builds can replace a published module without updating
        // this record. Only a paired capture still owns those exact bytes.
        const local = pairedOnly ? undefined : retained?.groups?.find(group => group.outputPath === publicationPath);
        const previous = local ?? (requiresResolution && !resolutionCurrent ? undefined : paired?.groups.get(publicationPath));
        // The first build (including native → web) has no retained record for
        // new entries. Observe them before compiling so a concurrent edit wins
        // on the next preparation instead of certifying older emitted bytes.
        const observedPaths = entryPaths ? [...entryPaths, ...(previous?.inputPaths ?? [])] : previous?.inputPaths;
        const previousIdentity = observedPaths ? await identity(observedPaths) : undefined;
        let result;
        let reused = false;
        const exists = path => access(path).then(() => true, () => false);
        const locale = source === SOURCE_UI_ASSET_OUTPUT_PATHS.locales || source === SOURCE_UI_ASSET_OUTPUT_PATHS.localesWeb;
        // A finite export recaptures its project each time; its retained candidate
        // is the same verified output when the publication is not there yet.
        const reusable = previous && previous.fingerprint === previousIdentity
            && (locale || await Promise.all((previous.capturedAssets ?? previous.assetPaths).map(exists))
                .then(present => present.every(Boolean)))
            ? previous.capturedOutput ?? (await exists(publicationPath) ? publicationPath : await exists(candidatePath) ? candidatePath : null)
            : null;
        const contents = reusable ? await readFile(reusable, 'utf8').catch(error => {
            if (error.code !== 'ENOENT') throw error;
        }) : undefined;
        // Another publisher can replace the shared map independently of this
        // record. Keep only the matching snapshot and hold its files until
        // the new record is visible to retirement.
        if (contents !== undefined && locale && previous.capturedAssets) {
            const captured = await Promise.all(previous.capturedAssets.map(path => readFile(path, 'utf8')));
            for (const [index, path] of previous.assetPaths.entries()) await preparation.retain(path, captured[index]);
        }
        if (contents !== undefined && (!locale
            || await preparation.retainReusedMap(publicationPath, contents, previous.assetPaths))) {
            if (!locale && previous.capturedAssets) {
                for (const [index, path] of previous.assetPaths.entries()) {
                    await writeChanged(path, await readFile(previous.capturedAssets[index], 'utf8'));
                }
            }
            if (reusable !== candidatePath) await writeChanged(candidatePath, contents);
            result = { ...previous, outputPath: candidatePath };
            reused = true;
        } else {
            const build = () => generate({ uiPackageDir, outputPath: candidatePath, publicationPath, preparation });
            if (retainLastGreenWorkers && retainOnCompilerFailure && local) {
                const { buildUiSourceAsset } = await import('../tools/sourceAsset.mjs');
                result = await buildUiSourceAsset({ outputs: [publicationPath], retainLastGreen: true, build });
                if (result.retained) {
                    await writeChanged(candidatePath, await readFile(publicationPath, 'utf8'));
                    // Keep the original fingerprint. The failed inputs must not
                    // become eligible for unchanged reuse, including in strict mode.
                    groups.push(local);
                    assets.push(local);
                    publications.push({ candidatePath, outputPath: publicationPath });
                    continue;
                }
            } else {
                result = await build();
            }
            compiled += 1;
        }
        const resolvedInputs = result.inputPaths.map(checkoutPath);
        const owners = new Set([uiPackageDir]);
        for (const input of resolvedInputs) {
            let parent = dirname(input);
            while (dirname(parent) !== parent && !packageRoots.has(parent)) parent = dirname(parent);
            if (packageRoots.has(parent)) owners.add(parent);
        }
        // Key each asset by its own compiler's input list, plus the manifests the
        // bundler resolves through in each owning package. Edits outside that
        // closure (other sources, temp tsconfigs, Metro config) keep the asset.
        const inputPaths = reused ? previous.inputPaths : [...new Set([fileURLToPath(import.meta.url), ...(entryPaths ?? []), ...resolvedInputs,
            ...[...owners].flatMap(root => ['package.json', 'tsconfig.json'].map(name => resolve(root, name)))])];
        const fingerprint = await identity(inputPaths);
        // The existing watcher requests a trailing refresh for edits during a build.
        // Do not certify unchanged reuse when its previously known inputs moved.
        const group = { outputPath: publicationPath, inputPaths, assetPaths: result.assetPaths,
            ...(observedPaths && previousIdentity !== await identity(observedPaths) ? {} : { fingerprint }) };
        groups.push(group);
        assets.push(result);
        publications.push({ candidatePath: result.outputPath, outputPath: publicationPath });
    }
    // Omitted outputs remain available to a later full preparation. Keep their
    // prior fingerprints without publishing them or including them in this run's inputs.
    const publicDirectory = resolve(uiPackageDir, 'public') + sep;
    const omitted = retained?.groups?.filter(group =>
        (!includePublicBrowserWorkers && group.outputPath.startsWith(publicDirectory))
        || (!includeLocaleBundles && localeSpecs.some(({ source }) => group.outputPath === resolve(uiPackageDir, source)))) ?? [];
    const prepared = {
        inputPaths: [...new Set(groups.flatMap(group => group.inputPaths))],
        assetPaths: assets.flatMap(asset => asset.assetPaths),
        outputPaths: publications.map(publication => publication.outputPath),
        publications,
        groups: [...groups, ...omitted],
    };
    await writeSourceUiAssetsRecord(recordPath, prepared);
    if (!deferPublication) {
        await publishSourceUiAssets({ recordPath });
        if (pairedPreparation?.retain) await retainPairedUiAssets(pairedPreparation, repoRoot, groups);
    }
    console.log(`[source-ui] phase=source-asset-input-reuse compiled=${compiled} reused=${specs.length - compiled}`);
    return prepared;
}
