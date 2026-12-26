import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { mkdtemp, mkdir, writeFile, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("createScpReadyPayloadArchive.ts lazily loads tar (0 eager resolves) and builds valid archive concurrently", async () => {
  vi.doMock("tar", () => { throw new Error("archive creation must load tar only when needed"); });
  let mod: typeof import("./createScpReadyPayloadArchive.js");
  try {
    mod = await import("./createScpReadyPayloadArchive.js");
  } finally {
    vi.doUnmock("tar");
  }

  const src = await readFile(new URL("./createScpReadyPayloadArchive.ts", import.meta.url), "utf8");
  const listIdx = src.indexOf("async function listPayloadEntries");
  const listEnd = src.indexOf("export async function createScpReadyPayloadArchive", listIdx);
  assert.ok(src.slice(listIdx, listEnd).includes("Promise.all"), "listPayloadEntries must traverse directory entries concurrently via Promise.all");

  // Real functional round-trip: builds valid tar.gz archive and hits cache cleanly on repeat
  const fixture = await mkdtemp(join(tmpdir(), "w76-scp-test-"));
  try {
    const payload = join(fixture, "payload");
    await mkdir(join(payload, "bin"), { recursive: true });
    await writeFile(join(payload, "bin", "run.txt"), "hello-w76\n");
    const identity = "a".repeat(64);
    const first = await mod.createScpReadyPayloadArchive(payload, identity);
    try {
      assert.match(first.sha256, /^[a-f0-9]{64}$/);
      assert.ok((await stat(join(first.archiveStageRoot, first.archiveFileName))).size > 0);
    } finally {
      await first.cleanup();
    }
    const second = await mod.createScpReadyPayloadArchive(payload, identity);
    try {
      assert.equal(second.sha256, first.sha256);
    } finally {
      await second.cleanup();
    }
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test("projectDuplicateRuntimePackages.ts, stageCliTargetRuntimeDependencies.ts, and runWorkspaceUnitProjects.ts parallelize FS loops", async () => {
  const dupSrc = await readFile(new URL("../../componentArtifacts/projectDuplicateRuntimePackages.ts", import.meta.url), "utf8");
  const rpIdx = dupSrc.indexOf("async function readPackages");
  const rpEnd = dupSrc.indexOf("async function equivalent", rpIdx);
  assert.ok(dupSrc.slice(rpIdx, rpEnd).includes("Promise.all"), "readPackages must scan node_modules concurrently via Promise.all");

  const stageSrc = await readFile(new URL("../../componentArtifacts/stageCliTargetRuntimeDependencies.ts", import.meta.url), "utf8");
  const vIdx = stageSrc.indexOf("async function visit");
  const vEnd = stageSrc.indexOf("await visit(", vIdx);
  assert.ok(stageSrc.slice(vIdx, vEnd).includes("Promise.all"), "stageCliTargetRuntimeDependencies visit() must scan subdirectories concurrently via Promise.all");

  const unitSrc = await readFile(new URL("../../../../../scripts/testing/runWorkspaceUnitProjects.ts", import.meta.url), "utf8");
  const mIdx = unitSrc.indexOf("async function mergeJsonReports");
  const mEnd = unitSrc.indexOf("export async function runWorkspaceUnitProjects", mIdx);
  assert.ok(unitSrc.slice(mIdx, mEnd).includes("Promise.all"), "mergeJsonReports must read and remove report parts concurrently via Promise.all");
});
