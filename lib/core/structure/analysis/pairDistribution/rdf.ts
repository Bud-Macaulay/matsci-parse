import type { Structure } from "../../structure";
import { assertOrdered } from "../../disordered";
import { volume } from "../../properties/volume";
import { forEachPair } from "../latticeSums";

/** Options for {@link calculateRdf}. */
export interface RdfOptions {
  /** Largest distance, in angstroms. Defaults to 10. */
  rMax?: number;
  /** Number of bins over (0, rMax]. Defaults to 200. */
  nBins?: number;
}

/** A radial distribution function, total and per pair of elements, with the
 * running coordination numbers. "Element" is the species symbol as stored, so
 * differently charged labels ("Fe2+", "Fe3+") are kept apart. */
export interface Rdf {
  /** Bin centres, in angstroms. */
  r: number[];
  /** Total g(r). */
  g: number[];
  /** g_ab(r) per unordered pair of element symbols, keyed "A-B" (A <= B). */
  partials: Record<string, number[]>;
  /** Running coordination numbers: `coordination[A][B][k]` is the mean number of
   * B atoms around an A atom within the outer edge of bin k. Not symmetric:
   * in CaF2 a Ca has 8 F around it, an F has 4 Ca. */
  coordination: Record<string, Record<string, number[]>>;
  /** The same for any atom around any atom. */
  meanCoordination: number[];
}

/**
 * Radial distribution function g(r) of a periodic structure, total and
 * partial, in the solid-state convention of ASE's `get_rdf` (and LAMMPS
 * `compute rdf`):
 *
 *   g_ab(r_k) = n_ab(k) / (N_a rho_b V_k),
 *
 * where n_ab(k) counts the b atoms (all periodic images) at a distance in
 * bin k = ((k-1) dr, k dr] from each a atom, N_a is the number of a atoms,
 * rho_b = N_b / V and V_k = 4/3 pi (r_k^3 - r_(k-1)^3) is the exact shell
 * volume. Partials are symmetric, g_ab = g_ba, and the total is
 * g = sum_ab c_a c_b g_ab with c the atomic fractions.
 *
 * Unlike ASE, rMax is not limited by the cell size: every periodic image
 * within rMax is counted.
 *
 * @param structure - Ordered periodic structure (angstroms).
 * @param options - Range and number of bins.
 * @returns Bin centres, total and partial g(r), and coordination numbers.
 * @api
 */
export function calculateRdf(structure: Structure, options: RdfOptions = {}): Rdf {
  assertOrdered(structure, "calculateRdf");
  const rMax = options.rMax ?? 10;
  const nBins = options.nBins ?? 200;
  if (!(rMax > 0 && Number.isFinite(rMax))) {
    throw new Error("calculateRdf: rMax must be positive");
  }
  if (!(Number.isInteger(nBins) && nBins > 0)) {
    throw new Error("calculateRdf: nBins must be a positive integer");
  }

  const sites = structure.sites;
  const n = sites.length;
  const vol = volume(structure);
  const dr = rMax / nBins;

  const elements = [...new Set(sites.map((s) => s.species.symbol))].sort();
  const E = elements.length;
  const elementOf = sites.map((s) => elements.indexOf(s.species.symbol));
  const count = new Float64Array(E);
  for (const e of elementOf) count[e]++;

  // counts[(a * E + b) * nBins + k]: b atoms in bin k around a atoms, each
  // pair counted for both orders. A distance on a bin edge belongs to the bin
  // below, whichever way its last digits round (perfect crystals have many).
  const counts = new Float64Array(E * E * nBins);
  const EDGE = 1e-9;
  forEachPair(structure, rMax + EDGE * dr, "calculateRdf", (i, j, d2) => {
    if (d2 === 0) return;
    const a = elementOf[i];
    const b = elementOf[j];
    const k = Math.min(nBins, Math.max(1, Math.ceil(Math.sqrt(d2) / dr - EDGE))) - 1;
    counts[(a * E + b) * nBins + k]++;
    counts[(b * E + a) * nBins + k]++;
  });

  // exact shell volumes, 4/3 pi (r_hi^3 - r_lo^3)
  const shell = Float64Array.from({ length: nBins }, (_, k) => {
    const lo = k * dr;
    return 4 * Math.PI * dr * (lo * lo + lo * dr + (dr * dr) / 3);
  });

  const r = Array.from({ length: nBins }, (_, k) => (k + 0.5) * dr);
  const g = new Array<number>(nBins).fill(0);
  const partials: Record<string, number[]> = {};
  for (let a = 0; a < E; a++) {
    for (let b = a; b < E; b++) {
      const gab = new Array<number>(nBins);
      for (let k = 0; k < nBins; k++) {
        gab[k] = counts[(a * E + b) * nBins + k] / (count[a] * (count[b] / vol) * shell[k]);
      }
      partials[`${elements[a]}-${elements[b]}`] = gab;
    }
  }
  for (let k = 0; k < nBins; k++) {
    let total = 0;
    for (let ab = 0; ab < E * E; ab++) total += counts[ab * nBins + k];
    g[k] = total / (n * (n / vol) * shell[k]);
  }

  // the counts summed outwards, per central atom
  const running = (centres: number, inBin: (k: number) => number) => {
    let sum = 0;
    return Array.from({ length: nBins }, (_, k) => (sum += inBin(k)) / centres);
  };
  const coordination: Record<string, Record<string, number[]>> = {};
  for (let a = 0; a < E; a++) {
    coordination[elements[a]] = {};
    for (let b = 0; b < E; b++) {
      coordination[elements[a]][elements[b]] = running(count[a], (k) => counts[(a * E + b) * nBins + k]);
    }
  }
  const meanCoordination = running(n, (k) => {
    let all = 0;
    for (let ab = 0; ab < E * E; ab++) all += counts[ab * nBins + k];
    return all;
  });

  return { r, g, partials, coordination, meanCoordination };
}
