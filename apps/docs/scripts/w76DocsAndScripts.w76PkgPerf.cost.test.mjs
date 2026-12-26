import assert from "node:assert/strict";
import test from "node:test";
import Module from "node:module";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { checkGeneratedPages, writeGeneratedPages } from "./generateReference.mjs";
import { renderPluginActionReferenceMarkdown } from "./generatePluginActionReference.mjs";

test("W76 RED->GREEN: generateReference.mjs runs generators concurrently while preserving deterministic order", async () => {
  const dir = await mkdtemp(join(tmpdir(), "w76-docs-gen-"));
  try {
    let inFlight = 0;
    let maxInFlight = 0;
    const makeGen = (name, idx) => {
      const outPath = join(dir, `${name}.mdx`);
      return {
        name,
        outputPath: outPath,
        async render() {
          inFlight += 1;
          if (inFlight > maxInFlight) maxInFlight = inFlight;
          await new Promise((r) => setTimeout(r, 25));
          inFlight -= 1;
          return `# ${name} ${idx}\n`;
        },
      };
    };
    const gens = [0, 1, 2, 3].map((i) => makeGen(`gen-${i}`, i));
    const problems = await checkGeneratedPages({ generators: gens });
    assert.equal(problems.length, 4);
    assert.deepEqual(
      problems.map((p) => p.reason.split(":")[0]),
      ["gen-0", "gen-1", "gen-2", "gen-3"],
      "problem order must match declaration order",
    );
    assert.ok(maxInFlight > 1, `expected checkGeneratedPages maxInFlight > 1, observed ${maxInFlight}`);

    maxInFlight = 0;
    const failed = await writeGeneratedPages({ generators: gens, repoRoot: dir });
    assert.equal(failed, 0);
    assert.ok(maxInFlight > 1, `expected writeGeneratedPages maxInFlight > 1, observed ${maxInFlight}`);
    for (let i = 0; i < 4; i += 1) {
      assert.equal(await readFile(gens[i].outputPath, "utf8"), `# gen-${i} ${i}\n`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("W76 RED->GREEN: generatePluginActionReference.mjs uses non-blocking async subprocess", async () => {
  const dir = await mkdtemp(join(tmpdir(), "w76-docs-action-"));
  try {
    const rendererPath = join(dir, "slowRenderer.ts");
    await writeFile(
      rendererPath,
      "const end = Date.now() + 180; while (Date.now() < end) {} export function renderPluginActionReferenceMarkdown(): string { return \"# OK\\n\"; }\n",
    );
    let ticks = 0;
    const timer = setInterval(() => { ticks += 1; }, 15);
    let out;
    try {
      out = await renderPluginActionReferenceMarkdown({ rendererPath });
    } finally {
      clearInterval(timer);
    }
    assert.equal(out, "# OK\n");
    assert.ok(ticks >= 3, `expected event loop to tick during subprocess (>= 3 ticks), observed ${ticks}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("W76 RED->GREEN: generateServerConfigReference.mjs renders asynchronously with shared in-flight child", async () => {
  const src = await readFile(new URL("./generateServerConfigReference.mjs", import.meta.url), "utf8");
  assert.equal(
    /renderEnvReferenceMarkdown[\s\S]*?loadServerConfigRegistry\(\)/.test(src),
    false,
    "renderEnvReferenceMarkdown must await async non-blocking loader instead of sync spawnSync loader",
  );
  assert.equal(
    /renderFeatureEnvReferenceMarkdown[\s\S]*?loadServerConfigRegistry\(\)/.test(src),
    false,
    "renderFeatureEnvReferenceMarkdown must await async non-blocking loader instead of sync spawnSync loader",
  );
});

test("W76 RED->GREEN: exportMdxSources.mjs relocates files concurrently", async () => {
  const dir = await mkdtemp(join(tmpdir(), "w76-docs-export-"));
  try {
    const staging = join(dir, "llms.mdx", "docs");
    for (const sub of ["a", "b", "c", "d"]) {
      await mkdir(join(staging, sub), { recursive: true });
      for (let i = 0; i < 4; i += 1) {
        await writeFile(join(staging, sub, `p${i}.mdx`), `# ${sub}/${i}\n`);
      }
    }
    const src = await readFile(new URL("./exportMdxSources.mjs", import.meta.url), "utf8");
    assert.ok(src.includes("Promise.all"), "exportMdxSources.mjs must parallelize walk/mkdir/rename via Promise.all");
    const { relocateMdxSources } = await import("./exportMdxSources.mjs");
    const count = await relocateMdxSources({ outDir: dir });
    assert.equal(count, 16);
    assert.equal(await readFile(join(dir, "d", "p3.mdx"), "utf8"), "# d/3\n");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("W76 RED->GREEN: publicationProvenance.mjs eliminates eager semver module graph (46 -> 0) with exact semver parity", async () => {
  const hits = [];
  const hook = Module.registerHooks({
    resolve(specifier, context, nextResolve) {
      const resolved = nextResolve(specifier, context);
      if (resolved.url.includes("/semver/")) hits.push(resolved.url);
      return resolved;
    },
  });
  let mod;
  try {
    mod = await import("../../../scripts/api-governance/publicationProvenance.mjs");
  } finally {
    hook.deregister();
  }
  assert.equal(hits.length, 0, `expected 0 /semver/ module resolves, observed ${hits.length}`);

  // Differential parity against real semver package across canonical/non-canonical/prerelease/order edge cases
  const { default: semver } = await import("semver");
  const samples = [
    "0.0.0", "0.1.0", "1.2.3", "10.20.30", "1.2.3-0", "1.2.3-alpha", "1.2.3-alpha.1",
    "1.2.3-alpha.2", "1.2.3-alpha.10", "1.2.3-alpha.beta", "1.2.3-beta", "1.2.3-beta.2",
    "1.2.3-beta.11", "1.2.3-rc.1", "1.2.3-0a", "1.2.3-1.a", "1.2.3-a.1",
    "v1.2.3", " 1.2.3", "1.2.3 ", "01.2.3", "1.02.3", "1.2.03", "1.2", "1.2.3.4",
    "1.2.3+build.1", "1.2.3-alpha+001", "1.2.3-01", "1.2.3-", "1.2.3-alpha..1", "", "not-a-ver",
  ];
  for (const s of samples) {
    assert.equal(mod.isExactCanonicalPublishedVersion(s), semver.valid(s) === s, `valid parity mismatch for ${JSON.stringify(s)}`);
  }
  const ordered = [
    "0.0.0", "0.1.0", "1.0.0-alpha", "1.0.0-alpha.1", "1.0.0-alpha.beta",
    "1.0.0-beta", "1.0.0-beta.2", "1.0.0-beta.11", "1.0.0-rc.1", "1.0.0", "1.2.3",
  ];
  for (let i = 0; i < ordered.length; i += 1) {
    for (let j = 0; j < ordered.length; j += 1) {
      const a = ordered[i], b = ordered[j];
      const expectedOk = semver.lte(a, b);
      let ok = true;
      try {
        mod.projectPublishedInventoryProvenance({
          inventory: { symbols: [{ id: "sym" }] },
          publishedVersion: b,
          previousPublishedInventory: { symbols: [{ id: "sym", since: a }] },
          validateInventory: (inv) => inv,
          symbols: (inv) => inv.symbols,
          symbolKey: (sym) => sym.id,
          createError: (msg) => new Error(msg),
        });
      } catch {
        ok = false;
      }
      assert.equal(ok, expectedOk, `lte parity mismatch for ${a} <= ${b}`);
    }
  }
});

test("W76 RED->GREEN: node-archive.mjs does not eagerly import tar at module load", async () => {
  const src = await readFile(new URL("../../../scripts/pipeline/release/node-archive.mjs", import.meta.url), "utf8");
  assert.equal(
    /^\s*import\s+[^;]*from\s+[\x27"]tar[\x27"]/m.test(src),
    false,
    "node-archive.mjs must lazily import tar inside createNodeArchive instead of eager top-level import",
  );
});

test("W76 RED->GREEN: ui-web-bundle.mjs and deriveTypecheckProjects.mjs parallelize FS loops", async () => {
  const uiWeb = await readFile(new URL("../../../scripts/pipeline/release/lib/ui-web-bundle.mjs", import.meta.url), "utf8");
  const copyIdx = uiWeb.indexOf("async function copyDirContents");
  const copyEnd = uiWeb.indexOf("async function assertUiWebDistValid", copyIdx);
  const copyBody = uiWeb.slice(copyIdx, copyEnd);
  assert.ok(copyBody.includes("Promise.all"), "ui-web-bundle.mjs copyDirContents must parallelize copies via Promise.all");
  assert.equal(
    (copyBody.match(/\bmkdir\(/g) || []).length,
    1,
    "ui-web-bundle.mjs copyDirContents must call mkdir once per directory, not per file",
  );

  const derive = await readFile(new URL("../../../scripts/workspaces/deriveTypecheckProjects.mjs", import.meta.url), "utf8");
  const writeIdx = derive.indexOf("if (writeAuthored && !check)");
  const writeEnd = derive.indexOf("if (check && changed.length)", writeIdx);
  const writeBody = derive.slice(writeIdx, writeEnd);
  assert.ok(writeBody.includes("Promise.all"), "deriveTypecheckProjects.mjs must parallelize writeJsonAtomic calls via Promise.all");
});
