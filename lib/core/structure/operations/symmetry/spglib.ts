/**
 * First-class symmetry engine backed by `@spglib/moyo-wasm`.
 *
 * This is the primary way to run structure-symmetry analysis in the library.
 * All `analyze_cell`/space-group work goes through the moyo WASM module here.
 * (The lattice Niggli reduction that seekpath used to obtain from the legacy
 * `spglib-wasm/` hand-rolled build is now a pure-TS implementation in
 * `matrix/operations/reduction/niggli.ts`.)
 *
 * `analyze_cell` is synchronous once the WASM is loaded; the async wrappers
 * below exist to await the one-time `init()` and keep the public API uniform.
 */

import init, { analyze_cell } from "@spglib/moyo-wasm";
import type { MoyoDataset } from "@spglib/moyo-wasm";

import { createLattice } from "@/core/lattice";
import { Structure } from "../../structure";
import { assertOrdered } from "../../disordered";

let ready: Promise<unknown> | null = null;

/** Ensure the Moyo WASM module is loaded (idempotent). */
export function initMoyo() {
  if (!ready) {
    ready = (async () => {
      try {
        // In Node.js (tests) read the wasm bytes from disk; the browser fetches
        // the URL that the package resolves for itself. The specifiers are
        // hidden from bundlers: a library build would otherwise replace them
        // with empty browser stubs, and Node would then get no readFileSync.
        if (typeof process !== "undefined" && process.versions?.node) {
          // (built at run time: a minifier would fold constant strings back in)
          const nodeFs = ["node", "fs"].join(":");
          const nodeModule = ["node", "module"].join(":");
          const { readFileSync } = await import(/* @vite-ignore */ nodeFs);
          const { createRequire } = await import(/* @vite-ignore */ nodeModule);
          const require = createRequire(import.meta.url);
          const wasmPath = require.resolve(
            "@spglib/moyo-wasm/moyo_wasm_bg.wasm",
          );
          return await init({ module_or_path: readFileSync(wasmPath) });
        }
        return await init();
      } catch (e) {
        // Don't cache rejections: allow a later call to retry the load.
        ready = null;
        throw e;
      }
    })();
  }
  return ready;
}

/** Serialize a structure into the Moyo/SPGLIB input representation. */
function toMoyoInput(structure: Structure): {
  lattice: { basis: number[] };
  positions: number[][];
  numbers: number[];
} {
  const symbolToId = new Map<string, number>();
  const numbers: number[] = [];
  const positions: number[][] = [];

  let counter = 0;

  for (const site of structure.sites) {
    const symbol = site.species.symbol;

    if (!symbolToId.has(symbol)) {
      symbolToId.set(symbol, counter);
      counter++;
    }

    positions.push(Array.from(site.frac));
    numbers.push(symbolToId.get(symbol)!);
  }

  return {
    lattice: { basis: Array.from(structure.lattice.basis.data) },
    positions,
    numbers,
  };
}

/**
 * Run the symmetry engine on a structure and return the raw Moyo dataset.
 *
 * Every 3×3 matrix in it (`operations[].rotation`, `std_linear`, `std_rotation_matrix`,
 * `prim_std_linear`) is a flat array in moyo's **column-major** order: element (i, j) is at
 * `[3 * j + i]`. For the space-group operations use {@link symmetryOperations}, which gives
 * them row-major.
 */
export async function analyzeStructure(
  structure: Structure,
  tolerance = 1e-4,
  setting = "Spglib",
): Promise<MoyoDataset> {
  assertOrdered(structure, "analyzeStructure");
  await initMoyo();
  return analyze_cell(
    JSON.stringify(toMoyoInput(structure)),
    tolerance,
    setting,
  );
}

/**
 * A space-group operation in the analysed cell's fractional coordinates: x' = R·x + t.
 * `rotation` is the integer matrix R, flat and **row-major** (R[i][j] at `[3 * i + j]`).
 */
export interface SpaceGroupOperation {
  rotation: number[];
  translation: [number, number, number];
}

/**
 * The space-group operations of a Moyo dataset, row-major (see {@link SpaceGroupOperation}).
 * moyo stores rotations column-major: reading them row-major gives the transposed matrices,
 * which are not symmetries of the crystal whenever R is not symmetric (e.g. 36 of diamond's 48).
 */
export function symmetryOperations(
  dataset: Pick<MoyoDataset, "operations">,
): SpaceGroupOperation[] {
  return dataset.operations.map(({ rotation: c, translation: t }) => ({
    rotation: [c[0], c[3], c[6], c[1], c[4], c[7], c[2], c[5], c[8]],
    translation: [t[0], t[1], t[2]],
  }));
}

/**
 * The space-group operations of a structure, in its own cell's fractional coordinates
 * (row-major rotations: x' = R·x + t maps the crystal onto itself).
 * @api
 */
export async function spaceGroupOperations(
  structure: Structure,
  tolerance = 1e-4,
): Promise<SpaceGroupOperation[]> {
  return symmetryOperations(await analyzeStructure(structure, tolerance));
}

/**
 * Compute primitive and conventional structures plus calculation results via Moyo/SPGLIB.
 * `calculationResults` is the raw dataset (matrices column-major, see {@link analyzeStructure});
 * use {@link symmetryOperations} for its operations.
 * @api
 */
export async function getSymmetry(
  structure: Structure,
  tolerance = 1e-4,
  setting = "Spglib",
): Promise<{
  primitive: Structure;
  conventional: Structure;
  calculationResults: MoyoDataset;
}> {
  await initMoyo();

  // -----------------------------
  // 1. Run symmetry engine
  // -----------------------------
  const results = await analyzeStructure(structure, tolerance, setting);

  // -----------------------------
  // 2. Build reversible mapping
  // -----------------------------
  const symbolToId = new Map<string, number>();
  const idToSymbol = new Map<number, string>();

  {
    let counter = 0;
    for (const site of structure.sites) {
      const symbol = site.species.symbol;
      if (!symbolToId.has(symbol)) {
        symbolToId.set(symbol, counter);
        idToSymbol.set(counter, symbol);
        counter++;
      }
    }
  }

  function build(cell: {
    lattice: { basis: number[] };
    positions: number[][];
    numbers: number[];
  }): Structure {
    const { lattice, positions, numbers } = cell;

    const species = [...new Set(numbers)].map((n: number) => ({
      symbol: idToSymbol.get(n)!,
    }));

    const sites = positions.map((pos: number[], i: number) => ({
      species: {
        symbol: idToSymbol.get(numbers[i])!,
      },
      frac: new Float64Array(pos),
    }));

    return {
      lattice: createLattice(lattice.basis),
      species,
      sites,
    };
  }

  // -----------------------------
  // 3. Return both structures
  // -----------------------------
  return {
    primitive: build(results.prim_std_cell),
    conventional: build(results.std_cell),
    calculationResults: results,
  };
}
