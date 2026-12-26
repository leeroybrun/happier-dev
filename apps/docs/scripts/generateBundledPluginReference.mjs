/**
 * Renders what Happier ships in the box, from the plugins' own projected
 * manifests.
 *
 * This page exists because "source control is a plugin now" is the single
 * hardest thing to believe about this line of the codebase, and the only
 * convincing answer is the list. Dozens of plugins ship bundled: every coding
 * agent, every model provider, every voice engine, both version-control
 * backends and all four hosting forges.
 *
 * The CLI's admitted source registry identifies bundled membership and the
 * normalized cold manifest projections. Read those so ordinary source publication
 * and documentation share one authority without requiring packed artifacts.
 * Metadata and locator ids are cross-checked before rendering.
 *
 * Regenerate with `pnpm --dir apps/docs run generate:reference`.
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..', '..');
const CLI_ROOT = join(REPO, 'apps', 'cli');
const REGISTRY = join(
  CLI_ROOT, 'src', 'plugins', 'projection', 'registry', 'sources', 'generatedBundledPluginManifests.ts',
);
const DECLARATION_READER = join(
  CLI_ROOT, 'src', 'plugins', 'projection', 'registry', 'builtIn', 'declarationAssetFormat.mjs',
);
const MANIFEST_INGRESS = join(REPO, 'packages', 'protocol', 'src', 'plugins', 'manifest', 'ingest.ts');
const SOURCE_RUNTIME = join(REPO, 'packages', 'cli-common', 'registerSourceRuntime.mjs');
export const OUTPUT_PATH = join(HERE, '..', 'content', 'docs', 'plugins', 'bundled.mdx');

/**
 * Categories use declared contribution families or bundled id prefixes. The
 * guard below catches a plugin that matches nothing rather than letting it
 * drop silently out of the page.
 */
const CATEGORIES = [
  {
    prefix: 'happier.agent.',
    title: 'Coding agents',
    blurb: 'One plugin per agent. This is why adding an agent no longer means changing Happier itself.',
  },
  {
    prefix: 'happier.review.',
    title: 'Review agents',
    blurb: 'Native review integrations with engine-specific scope, model and authentication options. Start another review round after making changes.',
  },
  {
    prefix: 'happier.provider.',
    title: 'Model providers',
    blurb: 'Model sources that compatible agents can draw from, configured under **Settings → Providers**.',
  },
  {
    prefix: 'happier.voice.',
    title: 'Voice engines',
    blurb: 'Speech-to-text and text-to-speech backends behind the voice modes.',
  },
  {
    prefix: 'happier.scm.backend.',
    title: 'Version-control backends',
    blurb: 'The systems Happier can read and write a working copy through.',
  },
  {
    prefix: 'happier.scm.forge.',
    title: 'Hosting providers',
    blurb: 'Pull requests, issues and repository events, per forge.',
  },
  {
    prefix: 'happier.channel.',
    title: 'Conversation channels',
    blurb: 'Places a session can talk to people outside Happier.',
  },
  {
    prefix: 'happier.machine.',
    family: 'machineProvisioners',
    title: 'Managed machines',
    blurb: 'Machine provisioning plugins in the 0.3 development source.',
  },
  {
    prefix: 'happier.language.',
    title: 'Language intelligence',
    blurb: 'On-demand language servers in the 0.3 development source.',
  },
  {
    prefix: 'happier.deploy',
    title: 'Deployments',
    blurb: 'Deploy targets, managed databases and deployment templates in the 0.3 development source.',
  },
  {
    prefix: 'happier.dns.',
    title: 'DNS',
    blurb: 'Add and check the records for your app’s domain where its DNS is hosted, in the 0.3 development source.',
  },
  {
    prefix: 'happier.backup.',
    title: 'Backups',
    blurb: 'Backup destinations in the 0.3 development source.',
  },
  {
    prefix: 'happier.database',
    title: 'Databases',
    blurb: 'Database workbenches and capture tools in the 0.3 development source.',
  },
  {
    prefix: 'happier.document-previews',
    title: 'Document previews',
    blurb: 'Office documents, EPUB books and ZIP archives in Files in the 0.3 development source.',
  },
  {
    prefix: 'happier.seo',
    title: 'SEO and growth',
    blurb: "Site crawling, technical SEO and Search Console reporting, plus optional keyword research.\n\nIn Keywords, choose **New list** to name a reusable list and enter one keyword per line. You can save the list without a Machine or Search Console account. **Build a list with agent** opens a Session for assisted research.\n\nOn a site’s Keywords tab, attached terms show clicks, impressions and position from retained Search Console and Bing Webmaster data. Search Console compares the current and prior finalized windows when both contain the term. The tab identifies missing observations and shows competing pages when retained Audit evidence links queries to pages.\n\nFor a Cloud-placed site, daily Search Console sync can run from Home while your Machines are offline. Select a Home-managed Saved Secret with hosted sync permission so Home can use it for the scheduled run.\n\nIn the 0.3 development source, Search Console sync sends a critical search notice when a site’s clicks fall by at least 30% between consecutive finalized 28-day windows and the earlier window had at least 50 clicks. The notice can fire again after clicks recover.\n\nLink the site to a deployment Environment, enable the post-deploy crawl and publish the site’s IndexNow key file. For a Cloud-placed site, Home checks that file on the serving site before submitting changed URLs, even while your Machines are offline. The public key travels with the Cloud crawl inputs when you move the site.\n\nEnable the optional **SEO deploy-impact learning** Workflow for a Cloud-placed site to review retained deploy evidence while your Machines are offline. After an eligible run completes, its result links to editable takeaways in Artifacts. The review shows which observations were comparable and flags evidence that is too sparse to draw a conclusion.",
  },
  {
    prefix: 'happier.social',
    title: 'Social',
    blurb: "Publish and schedule posts and manage replies across connected social accounts.\n\nEnable **Social weekly learning** to review previous posts from retained history. On an eligible Always-On Cloud plan, the Workflow can write its editable Artifact while your Machines are offline. When drafting for a campaign that uses weekly learning, the Social skill opens your latest editable takeaways. Scheduling and publishing a new draft follow the ordinary approval settings.\n\nTo schedule this review on an Always-On Home through Actions, use `workflow.trigger.add` with the Social weekly template and the `workflow_template` Cloud target. Supply your Project’s Machine ID and directory, then review the request normally. This example schedules Monday at 09:00 UTC.\n\n```bash\nhappier actions invoke workflow.trigger.add --input-json '{\n  \"workflow\": \"plugin:happier.social/social-weekly-learning\",\n  \"project\": { \"machineId\": \"<machine-id>\", \"directory\": \"<project-directory>\" },\n  \"cloudGrowth\": {\n    \"jobKind\": \"workflow_template\",\n    \"workflow\": \"plugin:happier.social/social-weekly-learning\",\n    \"siteId\": null\n  },\n  \"trigger\": {\n    \"kind\": \"schedule\",\n    \"enabled\": true,\n    \"schedule\": { \"kind\": \"cron\", \"scheduleExpr\": \"0 9 * * 1\", \"everyMs\": null, \"timezone\": \"UTC\" }\n  }\n}'\n```\n\nOpen the run in Workflows when it finishes. Its result links to the editable Artifact. Pause the saved schedule in Automations to stop future reviews.\n\nTo get next week's posts proposed, schedule **Propose next week's Social posts** with `workflow: plugin:happier.social/social-weekly-proposals` on one of your Machines. It reads how recent posts did, your last saved weekly takeaways with your edits (when one weekly learning schedule exists) and which drafts already wait, asks your default Agent for a few posts and leaves them under Drafts on the Social page, marked **Proposed**. You edit, schedule or delete them. The Workflow never schedules or publishes a post, and it stays off until you schedule it.",
  },
  {
    prefix: 'happier.design',
    title: 'Design',
    blurb: 'Create design work and generate React from design layers.\n\nIn 0.3 development builds, press **Insert** (or `I`) in Studio to open one panel beside the canvas, or a sheet on a phone. It holds **Templates** (your own designs, as whole designs or single frames), **Components**, **Photos**, **Icons and shapes**, **Illustrations**, **Stickers**, **Textures** and **Your uploads**. Photos, icons, illustrations and stickers come from the asset packs installed from the Store and the media sources your Home and plugins offer, so a category without a source says so. Each set shows its licence, and a credit stays with the image it belongs to. **Replace image** in the Style tab opens the same panel on that image and keeps its size and position.\n\nIn 0.3 development builds, use **Save to library…** from a layer’s menu to make that layer a reusable block. You can give the block a name and a category and save it to a Design System. If your Project has no attached Design System, the sheet defaults to your **Personal library**. Saving your first block there creates the library.\n\nIn 0.3 development builds, an Agent\'s Design save that includes an image and asks for approval needs a Session run by the daemon. In a Session that runs its own plugins, the save is refused with a note to review the approval setting, and the request stays in your Inbox until you decline it.',
  },
  {
    family: 'mediaSource',
    title: 'Online content sources',
    blurb: 'Find content from services allowed by your Home.',
  },
  {
    family: 'secretSources',
    title: 'Secret sources',
    blurb: 'External secret sources in the 0.3 development source.',
  },
];

/** Everything that is not part of a family. Named explicitly so a new one fails the build. */
const STANDALONE = {
  title: 'Everything else',
  blurb: 'Single-purpose plugins that do not belong to a family.',
  ids: ['happier.analytics-views', 'happier.app-context', 'happier.bot.templates', 'happier.channels', 'happier.triage', 'happier.inspector', 'happier.posthog', 'happier.sentry', 'happier.linear', 'happier.jira', 'happier.outbound-notify', 'happier.telemetry'],
};

export async function readBundledPluginRegistry() {
  return await import(pathToFileURL(REGISTRY).href);
}

export function categorize(plugins) {
  const sections = CATEGORIES.map((category) => ({
    ...category,
    plugins: plugins.filter((p) => (category.family && p.families.includes(category.family))
      || (category.prefix && p.id.startsWith(category.prefix))),
  }));
  const claimed = new Set(sections.flatMap((s) => s.plugins.map((p) => p.id)));
  const standalone = plugins.filter((p) => STANDALONE.ids.includes(p.id));
  for (const p of standalone) claimed.add(p.id);

  const unplaced = plugins.filter((p) => !claimed.has(p.id)).map((p) => p.id);
  if (unplaced.length > 0) {
    throw new Error(
      `bundled plugins in no category: ${unplaced.join(', ')} — add a contribution family or prefix to CATEGORIES or an id to STANDALONE`,
    );
  }
  const missing = STANDALONE.ids.filter((id) => !plugins.some((p) => p.id === id));
  if (missing.length > 0) {
    throw new Error(`STANDALONE names plugins that are no longer bundled: ${missing.join(', ')}`);
  }
  return [...sections, { ...STANDALONE, plugins: standalone }].filter((s) => s.plugins.length > 0);
}

/** Only the families a plugin actually contributes to — the projected object carries all of them. */
export function contributedFamilies(contributes) {
  return Object.entries(contributes ?? {})
    .filter(([, value]) => (Array.isArray(value) ? value.length > 0 : value && Object.keys(value).length > 0))
    .map(([family]) => family)
    .sort();
}

// Manifest strings may be localized `{ key, fallback }`; published docs use the authored fallback.
function localizedFallback(value) {
  return (typeof value === 'string' ? value : value?.fallback ?? '').trim();
}

function readPlugins(locators, { ingestPluginManifestV2, formatPluginManifestIngestionDiagnostics }, readIndexedBundledDeclarationManifest) {
  return locators.map((entry) => {
    const manifestPath = join(CLI_ROOT, entry.manifestRelativePath);
    let declaration;
    try {
      declaration = readIndexedBundledDeclarationManifest(manifestPath);
    } catch (error) {
      // An admitted projection missing inside this checkout is broken input,
      // not an unbuilt sibling that the generated-page checker may skip.
      throw new Error(`Cannot read bundled manifest projection for '${entry.pluginId}': ${manifestPath}`, { cause: error });
    }
    const ingestion = ingestPluginManifestV2(declaration);
    if (!ingestion.ok) {
      throw new Error(`Invalid bundled manifest projection for '${entry.pluginId}': ${formatPluginManifestIngestionDiagnostics(ingestion.diagnostics)}`);
    }
    const manifest = ingestion.manifest;
    if (manifest.id !== entry.pluginId) {
      throw new Error(`Bundled manifest id '${manifest.id}' does not match locator '${entry.pluginId}'`);
    }
    return {
      id: manifest.id,
      name: localizedFallback(manifest.displayName) || manifest.id,
      description: localizedFallback(manifest.description),
      families: contributedFamilies(manifest.contributes),
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

function table(headers, rows) {
  return [
    `| ${headers.join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${r.join(' | ')} |`),
  ].join('\n');
}

export function renderBundledPluginMarkdown({ plugins, bundledIds }) {
  if (plugins.length === 0) throw new Error('no projected plugin manifests found');

  const onDisk = new Set(plugins.map((p) => p.id));
  const notBundled = [...onDisk].filter((id) => !bundledIds.has(id));
  const notBuilt = [...bundledIds].filter((id) => !onDisk.has(id));
  if (notBundled.length > 0) {
    throw new Error(`plugins have a manifest but are not in the bundled registry: ${notBundled.join(', ')}`);
  }
  if (notBuilt.length > 0) {
    throw new Error(`bundled registry names plugins with no projected manifest: ${notBuilt.join(', ')}`);
  }

  const sections = categorize(plugins);
  const body = sections
    .map((section) => {
      const rows = section.plugins.map((p) => [`**${p.name}**`, `\`${p.id}\``, p.description || '—']);
      return `### ${section.title}\n\n${section.blurb}\n\n${table(['Plugin', 'Id', 'What it does'], rows)}`;
    })
    .join('\n\n');

  const familyCounts = new Map();
  for (const p of plugins) for (const f of p.families) familyCounts.set(f, (familyCounts.get(f) ?? 0) + 1);
  const familyRows = [...familyCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([family, count]) => [`\`${family}\``, String(count)]);

  return `---
title: What ships in the box
description: Every plugin Happier bundles — agents, model providers, voice engines, source control and channels — generated from their projected manifests.
---

The 0.3 development source bundles ${plugins.length} plugins. Each declares
its contributions in a manifest that Happier can read for catalogs before
loading plugin code.

On a development daemon, bundled plugins can run from admitted repository
source. In a packaged runtime, Happier resolves bundled code from the
running CLI version or the pinned runner snapshot. Managed third-party
installations have their own package generations.

## The plugins

${body}

## What they contribute

The contribution families in use across the bundled set, and how many plugins
declare each. A family with one consumer is a family that has been proven once —
useful to know before you build on it.

${table(['Family', 'Plugins'], familyRows)}

## Related

- [Plugin concepts](/plugins/concepts) — the ownership boundaries these follow.
- [Contributions](/plugins/manifest/contributions) — what each family above means.
- [What you can build today](/plugins/manifest/availability) — availability, rather than usage.
- [Coding agents](/agents) — the user-facing side of the agent plugins.
`;
}

export async function renderBundledPluginReferenceMarkdown() {
  // The ordinary docs command is plain Node. Reuse the canonical source-tool
  // loader so schema imports consume authored workspace source, not stale dist.
  await import(pathToFileURL(SOURCE_RUNTIME).href);
  const [{ BUNDLED_FIRST_PARTY_PLUGIN_METADATA: metadata, BUNDLED_FIRST_PARTY_PLUGIN_LOCATORS: locators }, ingress, { readIndexedBundledDeclarationManifest }] = await Promise.all([
    readBundledPluginRegistry(),
    import(pathToFileURL(MANIFEST_INGRESS).href),
    import(pathToFileURL(DECLARATION_READER).href),
  ]);
  return renderBundledPluginMarkdown({
    plugins: readPlugins(locators, ingress, readIndexedBundledDeclarationManifest),
    bundledIds: new Set(metadata.map((entry) => entry.pluginId)),
  });
}

const isEntrypoint = process.argv[1] ? resolve(process.argv[1]) === fileURLToPath(import.meta.url) : false;
if (isEntrypoint) {
  const { writeFileSync } = await import('node:fs');
  writeFileSync(OUTPUT_PATH, await renderBundledPluginReferenceMarkdown(), 'utf8');
  console.log(`wrote ${OUTPUT_PATH}`);
}
