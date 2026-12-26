import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { renderBackdrop, ATMOSPHERE_LOOKS, orderedFade } from "./atmosphere.mjs";
import { createPlanetFrame, createPlanetDots } from "../../apps/website/src/r11/engines/planet.mjs";

const sha = (buf) => createHash("sha256").update(Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength)).digest("hex");

test("W76 RED->GREEN: atmosphere.mjs plateGrade hoists row-invariant Math.exp out of inner x-pixel loop with 0px/0byte parity", () => {
  const W = 64, H = 16;
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = (i * 13) & 255;
    rgba[i + 1] = (i * 29) & 255;
    rgba[i + 2] = (i * 53) & 255;
    rgba[i + 3] = 255;
  }
  const origExp = Math.exp;
  let expCalls = 0;
  Math.exp = (x) => {
    expCalls += 1;
    return origExp(x);
  };
  try {
    renderBackdrop({
      source: { rgba, w: W, h: H },
      dpr: 1,
      look: "original",
      params: { mute: 0.08, strength: 1 },
      page: [19, 17, 17],
      theme: "dark",
      grade: { from: 13, to: 22, hz: 0.55 },
      dissolve: { style: "ordered", from: 0.58, to: 1 },
    });
  } finally {
    Math.exp = origExp;
  }
  assert.ok(expCalls <= H * 4, `expected row-hoisted Math.exp calls <= ${H * 4}, observed ${expCalls}`);

  // Exact 0px / 0byte SHA-256 parity across representative looks against pure origin/v0.3 goldens
  const GW = 320, GH = 180;
  const grgba = new Uint8ClampedArray(GW * GH * 4);
  for (let i = 0; i < grgba.length; i += 4) {
    grgba[i] = (i * 13 + 7) & 255;
    grgba[i + 1] = (i * 29 + 11) & 255;
    grgba[i + 2] = (i * 53 + 17) & 255;
    grgba[i + 3] = 255;
  }
  const expectedDark = {
    original: "cb4b47ad61fecfb23f0ae34abf5e0021dbb785382f2c080c8f4a867babfe5610",
    "painted-fine": "dd544cbef672b6bfea1e3d8f06f6d99ff6de456c2408b5de7a8223525af1be54",
    haze: "a5b8b3c021df4eda3a0a3b80cdcd866ed8494d5c85b9696e4274658978ebad71",
    painted: "1ef930eaa41808cc680c77a03b84e157bd5419b88759bf24d96d21779e29f325",
  };
  for (const [lookId, expectedHash] of Object.entries(expectedDark)) {
    const out = renderBackdrop({
      source: { rgba: grgba, w: GW, h: GH },
      dpr: 1,
      look: lookId,
      params: { mute: 0.08, strength: 1 },
      page: [19, 17, 17],
      theme: "dark",
      grade: { from: 13, to: 22, hz: 0.55 },
      dissolve: { style: "ordered", from: 0.58, to: 1 },
    });
    assert.equal(sha(out.rgba), expectedHash, `bit-identical parity mismatch for look=${lookId}`);
  }
  const fadeCopy = new Uint8ClampedArray(grgba);
  orderedFade(fadeCopy, GW, GH, 100, 180, 1);
  assert.equal(sha(fadeCopy), "5c620e64cbb71eb7245953aab1d9929c99f007a02915cbe235820c234aa47b6d");
  assert.equal(ATMOSPHERE_LOOKS.length, 8);
});

test("W76 RED->GREEN: website engines/planet.mjs createPlanetFrame avoids per-cell Array.prototype.map allocations with 0byte parity", () => {
  const origMap = Array.prototype.map;
  let mapCalls = 0;
  Array.prototype.map = function (...args) {
    mapCalls += 1;
    return origMap.apply(this, args);
  };
  let frame;
  try {
    frame = createPlanetFrame({ columns: 48, seconds: 2.4, theme: "dark" });
  } finally {
    Array.prototype.map = origMap;
  }
  assert.equal(mapCalls, 0, `expected 0 Array.prototype.map calls in createPlanetFrame, observed ${mapCalls}`);
  assert.equal(
    createHash("sha256").update(JSON.stringify(frame)).digest("hex"),
    "099b2e93668d72f882fdea84c99ddb41b4afa1237e3d572f3f5a3a22662e69b4",
  );
  const frameLight = createPlanetFrame({ columns: 36, seconds: 0.9, theme: "light", dim: 0.3 });
  assert.equal(
    createHash("sha256").update(JSON.stringify(frameLight)).digest("hex"),
    "d024096639c0c6448c1419a8fe595a3619780ed760ca67bd9a96cafb473ffaab",
  );
  const dots = createPlanetDots({ size: 80, theme: "dark" });
  assert.equal(
    createHash("sha256").update(JSON.stringify(dots)).digest("hex"),
    "c5f2bdbbba83f86284bc0bdb1d24d3bc5969d8fdf7724bf5c37f54cddaa5b800",
  );
});

test("W76 RED->GREEN: website engines/diagram/diagram.js draw() performs 0 per-frame DOM classList.contains lookups", () => {
  const src = readFileSync(new URL("../../apps/website/src/r11/engines/diagram/diagram.js", import.meta.url), "utf8");
  const drawIdx = src.indexOf("function draw()");
  assert.ok(drawIdx > 0, "expected function draw() in diagram.js");
  const drawEnd = src.indexOf("/* ── Panel", drawIdx);
  const drawBody = src.slice(drawIdx, drawEnd > drawIdx ? drawEnd : drawIdx + 3000);
  assert.equal(
    drawBody.includes("classList.contains"),
    false,
    "draw() must read cached actor state (a.vis / a.dim) instead of querying DOM classList.contains every animation frame",
  );
  assert.equal(
    drawBody.includes("Object.values(actors)"),
    false,
    "draw() must iterate precomputed actorList instead of allocating Object.values(actors) every animation frame",
  );
});
