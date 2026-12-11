// Shared helpers of the generate_result_*.mjs scripts (matsci-parse side).
//
// Every script times one operation per structure of the MC3D sample
// (results/sample.txt, from generate_result_sample.py): a warm-up pass over all
// structures (which also records the outputs, and lets V8 compile the code),
// then REPEATS timed passes; the time of a structure is its fastest run.

import { readFileSync, writeFileSync, mkdirSync, openSync, writeSync, closeSync } from "node:fs";
import { dirname, join } from "node:path";

// The published package pinned in package.json (npm ci), or another build:
// MATSCI_PARSE=/path/to/dist/index.js (e.g. features not released yet). The
// build's package.json (and BUILD.txt, if any) are recorded in each result.
const SOURCE = process.env.MATSCI_PARSE;
export const msp = SOURCE ? await import(SOURCE) : await import("matsci-parse");
const PACKAGE = SOURCE
  ? join(dirname(SOURCE), "..", "package.json")
  : new URL("node_modules/matsci-parse/package.json", import.meta.url);
function buildNote() {
  if (!SOURCE) return undefined;
  try {
    return readFileSync(join(dirname(SOURCE), "..", "BUILD.txt"), "utf8").trim();
  } catch {
    return `local build ${SOURCE}`;
  }
}
export const REPEATS = 2;
const RESULTS = new URL("results/", import.meta.url);

/** The sample: file names and CIF texts. The CIF directory is the first argument. */
export function loadSample() {
  const dir = process.argv[2];
  if (!dir) throw new Error("usage: node <script> <directory with the MC3D CIFs>");
  const files = readFileSync(new URL("sample.txt", RESULTS), "utf8").split("\n").filter(Boolean);
  return { files, texts: files.map((f) => readFileSync(`${dir}/${f}`, "utf8")) };
}

/** Per-item fastest time (ms) of `fn(item, i)`, and the outputs of the warm-up pass. */
export async function timeEach(items, fn) {
  const outputs = [];
  for (let i = 0; i < items.length; i++) {
    try {
      outputs.push(await fn(items[i], i));
    } catch (err) {
      outputs.push({ error: String(err?.message ?? err) });
    }
  }
  const ms = new Array(items.length).fill(Infinity);
  for (let r = 0; r < REPEATS; r++) {
    for (let i = 0; i < items.length; i++) {
      const t = performance.now();
      try {
        await fn(items[i], i);
      } catch {
        // failures are timed too, as in the warm-up pass
      }
      ms[i] = Math.min(ms[i], performance.now() - t);
    }
  }
  return { ms, outputs };
}

// typed arrays as plain arrays
const plainJSON = (x) => JSON.stringify(x, (_, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v));

/** Write `rows` as JSON Lines (one line each: no single huge string, which V8 limits to ~0.5 GB). */
export function writeJsonl(file, rows) {
  const fd = openSync(new URL(file, RESULTS), "w");
  try {
    for (const row of rows) writeSync(fd, plainJSON(row) + "\n");
  } finally {
    closeSync(fd);
  }
}

/** Write results/<name>-matsciparse.json (summary) and results/<name>-matsciparse.jsonl
 * (one line per structure). `perStructure` is one object per structure. */
export function writeResult(name, perStructure, extra = {}) {
  mkdirSync(RESULTS, { recursive: true });
  const pkg = JSON.parse(readFileSync(PACKAGE, "utf8"));
  const out = {
    library: "matsci-parse",
    version: pkg.version,
    build: buildNote(),
    runtime: `Node.js ${process.version}`,
    repeats: REPEATS,
    ...extra,
  };
  writeFileSync(new URL(`${name}-matsciparse.json`, RESULTS), plainJSON(out));
  writeJsonl(`${name}-matsciparse.jsonl`, perStructure);
  const ms = perStructure.map((p) => p.ms).filter((x) => x !== undefined);
  if (ms.length) {
    const total = ms.reduce((a, b) => a + b, 0);
    console.log(`${name}: ${ms.length} structures, ${total.toFixed(0)} ms total, ${(total / ms.length).toFixed(3)} ms mean`);
  }
}
