import { supercell } from "../supercell";
import { totalOccupancy } from "@/core/site/disorder";
import { analyzeStructure } from "../symmetry/spglib";
import { latticePointsInSupercell } from "@/core/matrix/operations/latticePointsInSupercell";
import { inverse3x3 } from "@/core/matrix/operations/inverse/inverse3x3";
import { transpose } from "@/core/matrix/operations/transpose";
import { mul } from "@/core/matrix/operations/mul";
import { determinant } from "@/core/matrix/operations/determinant";
import { createMatrix, type Matrix } from "@/core/matrix/matrix";
import {
  hermiteNormalForm,
  hermiteNormalForms,
} from "@/core/matrix/operations/hermiteNormalForm";
import type { Structure } from "../../structure";
import type { DisorderedStructure } from "../../disordered";

/**
 * Default cap on the number of distinct structures returned, counted exactly
 * (Burnside's lemma) before any is built. Output costs about 90 bytes per site:
 * 250,000 structures of 40 sites is about 900 MB.
 */
export const DEFAULT_MAX_STRUCTURES = 250_000;

/**
 * Default cap on the assignment search space, i.e. the run time: the walk
 * takes about half a microsecond and one bit of memory per candidate, so the
 * cap is about 5 s and 1.25 MB. High-symmetry cells can have a search space far
 * larger than their output.
 */
export const DEFAULT_MAX_COMBINATIONS = 10_000_000;

export interface EnumOptions {
  /** Fractional tolerance when matching supercell sites to parent sites. Default 1e-6. */
  tol?: number;
  /** Symmetry precision for the parent analysis. Default 1e-4. */
  symprec?: number;
  /** Cap on the assignment search space (run time). Default {@link DEFAULT_MAX_COMBINATIONS}. */
  maxCombinations?: number;
  /** Cap on the number of distinct structures returned. Default {@link DEFAULT_MAX_STRUCTURES}. */
  maxStructures?: number;
}

function multinomial(n: number, counts: number[]): number {
  let total = 1;
  let rest = n;
  for (const k of counts) {
    let c = 1;
    for (let i = 0; i < k; i++) {
      c = (c * (rest - i)) / (i + 1);
    }
    total *= c;
    rest -= k;
  }
  return Math.round(total);
}

/** Compact string key for small non-negative integer arrays (< 65536). */
function keyOf(a: ArrayLike<number>): string {
  let k = "";
  for (let i = 0; i < a.length; i++) k += String.fromCharCode(a[i]!);
  return k;
}

/** Wrapped fractional coordinate key (rounded after arithmetic, never before). */
function snapKey(f: ArrayLike<number>): string {
  return [0, 1, 2]
    .map((d) => {
      let v = f[d] % 1;
      if (v < 0) v += 1;
      if (v > 1 - 1e-9 || v < 1e-12) v = 0;
      return v.toFixed(9);
    })
    .join(",");
}

/** Disordered parent, validated and symmetry-analyzed once. */
interface ParentAnalysis {
  parent: DisorderedStructure;
  colored: Structure;
  orbits: number[];
  operations: { rotation: Matrix; translation: Matrix }[];
  tol: number;
}

// analyzeStructure (wasm spglib) costs ~3ms per call and dominates small
// enumerations, but the same parent is re-analyzed for every H. Cache by the
// full parent description plus precisions; bounded FIFO so long sessions
// can't grow it without bound.
const analysisCache = new Map<string, ParentAnalysis>();
const ANALYSIS_CACHE_CAP = 32;

function parentKey(parent: DisorderedStructure, opts: EnumOptions): string {
  const parts = [
    `symprec=${opts.symprec ?? 1e-4}`,
    `tol=${opts.tol ?? 1e-6}`,
    `basis=${Array.from(parent.lattice.basis.data).join(",")}`,
  ];
  for (const site of parent.sites) {
    parts.push(
      `site=${Array.from(site.frac).join(",")}|${site.occupancy.map((o) => `${o.symbol}:${o.fraction}`).join(";")}`,
    );
  }
  return parts.join("\n");
}

async function analyzeParent(
  parent: DisorderedStructure,
  opts: EnumOptions,
): Promise<ParentAnalysis> {
  // Disorder per parent position; color by occupancy signature so the
  // symmetry analysis preserves the disorder pattern.
  const positions = parent.sites;
  for (const pos of positions) {
    const total = totalOccupancy(pos);
    if (total < 1 - 1e-9) {
      throw new Error(
        `orderDisorderedStructure: vacancies not supported (sums to ${total})`,
      );
    }
    // Sites may be hand-built literals that skipped createDisorderedSite.
    const symbols = pos.occupancy.map((o) => o.symbol);
    if (new Set(symbols).size !== symbols.length) {
      throw new Error(
        `orderDisorderedStructure: duplicate species at one site (${symbols.join(", ")})`,
      );
    }
  }
  const key = parentKey(parent, opts);
  const hit = analysisCache.get(key);
  if (hit) return hit;
  const signatures = positions.map((pos) =>
    pos.occupancy
      .map((o) => `${o.symbol}:${o.fraction.toFixed(6)}`)
      .sort()
      .join("|"),
  );
  const sigId = new Map<string, number>();
  for (const sig of signatures) {
    if (!sigId.has(sig)) sigId.set(sig, sigId.size);
  }
  const colored: Structure = {
    lattice: parent.lattice,
    sites: positions.map((pos, pi) => ({
      species: { symbol: `__enum_${sigId.get(signatures[pi])}` },
      frac: pos.frac,
    })),
  };
  const ds = await analyzeStructure(colored, opts.symprec ?? 1e-4);
  const out: ParentAnalysis = {
    parent,
    colored,
    orbits: Array.from(ds.orbits),
    operations: ds.operations.map((op) => ({
      // moyo serializes its (nalgebra) matrices column-major; transpose to
      // the row-major rotation acting on column fractional vectors.
      rotation: transpose(createMatrix(3, 3, Array.from(op.rotation))),
      translation: createMatrix(3, 1, Array.from(op.translation)),
    })),
    tol: opts.tol ?? 1e-6,
  };
  if (analysisCache.size >= ANALYSIS_CACHE_CAP) {
    const oldest = analysisCache.keys().next().value;
    if (oldest !== undefined) analysisCache.delete(oldest);
  }
  analysisCache.set(parentKey(parent, opts), out);
  return out;
}

/** Search-space size of one cell, or null when its composition is impossible. */
/**
 * Burnside's lemma: the number of decorations distinct under a group of site
 * permutations is the mean over the group of the decorations each element
 * fixes. A decoration is fixed by g iff it is constant on every cycle of g, so
 * fix(g) is the number of ways to give each cycle one species meeting every
 * orbit's species counts (cycles never leave their orbit).
 */
function burnside(
  group: readonly Int32Array[],
  orbits: { sites: readonly number[]; counts: readonly number[] }[],
  n: number,
): number {
  const orbitOf = new Int32Array(n);
  orbits.forEach(({ sites }, o) => sites.forEach((i) => (orbitOf[i] = o)));
  const seen = new Uint8Array(n);
  let total = 0;
  for (const g of group) {
    seen.fill(0);
    const cycles: number[][] = orbits.map(() => []);
    for (let i = 0; i < n; i++) {
      if (seen[i]) continue;
      let length = 0;
      for (let j = i; !seen[j]; j = g[j]!) {
        seen[j] = 1;
        length++;
      }
      cycles[orbitOf[i]!]!.push(length);
    }
    let fixed = 1;
    orbits.forEach(({ counts }, o) => (fixed *= coverings(cycles[o]!, counts)));
    total += fixed;
  }
  return Math.round(total / group.length);
}

/** Ways to give each cycle (by length) one species so species s covers counts[s] sites. */
function coverings(
  lengths: readonly number[],
  counts: readonly number[],
): number {
  // states: remaining counts -> ways
  let states = new Map<string, { rest: number[]; ways: number }>([
    [counts.join(","), { rest: [...counts], ways: 1 }],
  ]);
  for (const length of lengths) {
    const next = new Map<string, { rest: number[]; ways: number }>();
    for (const { rest, ways } of states.values()) {
      rest.forEach((r, s) => {
        if (r < length) return;
        const after = [...rest];
        after[s] = r - length;
        const key = after.join(",");
        const state = next.get(key);
        if (state) state.ways += ways;
        else next.set(key, { rest: after, ways });
      });
    }
    states = next;
  }
  // the cycle lengths sum to the counts' total, so only the all-zero state remains
  let ways = 0;
  for (const state of states.values()) ways += state.ways;
  return ways;
}

/** Throw before enumerating when either cap would be exceeded, saying what to pass to run it anyway. */
function checkCaps(
  fn: string,
  plans: readonly CellPlan[],
  opts: EnumOptions,
  upTo: boolean,
): void {
  const maxCombinations = opts.maxCombinations ?? DEFAULT_MAX_COMBINATIONS;
  const maxStructures = opts.maxStructures ?? DEFAULT_MAX_STRUCTURES;
  let space = 0;
  let count = 0;
  let sites = 0;
  for (const plan of plans) {
    space += plan.space;
    count += plan.count;
    sites += plan.count * plan.sites;
  }
  const fmt = (x: number) => x.toLocaleString("en-US");
  const mb = (bytes: number) =>
    bytes < 2 ** 20
      ? "under 1 MB"
      : `about ${fmt(Math.round(bytes / 2 ** 20))} MB`;
  const problems: string[] = [];
  const raise: string[] = [];
  if (count > maxStructures) {
    problems.push(
      `${upTo ? "up to " : ""}${fmt(count)} distinct structures (${mb(sites * 90)} of output) exceeds cap maxStructures = ${fmt(maxStructures)}`,
    );
    raise.push(`maxStructures: ${count}`);
  }
  if (space > maxCombinations) {
    const seconds = space * 5e-7;
    problems.push(
      `a search space of ${fmt(space)} candidate decorations (about ${seconds < 1 ? "1" : fmt(Math.round(seconds))} s and ${mb(space / 8)} to walk) exceeds cap maxCombinations = ${fmt(maxCombinations)}`,
    );
    raise.push(`maxCombinations: ${space}`);
  }
  if (problems.length > 0) {
    throw new Error(
      `${fn}: ${problems.join("; and ")}. To run it anyway, pass { ${raise.join(", ")} }, or use ${upTo ? "a smaller maxSize" : "a smaller supercell"}.`,
    );
  }
}

interface CellPlan {
  space: number;
  /** Distinct decorations (Burnside), superperiodic ones included. */
  count: number;
  /** Sites per output structure. */
  sites: number;
  run: () => Structure[];
}

/**
 * Plan the enumeration of distinct decorations in one supercell H.
 * `derivative` mode (used by {@link enumerateDerivativeStructures}) drops
 * superperiodic decorations and returns null for cells that cannot hold the
 * parent's composition; otherwise those cases throw.
 */
function planCell(
  a: ParentAnalysis,
  Hm: Matrix,
  derivative: boolean,
): CellPlan | null {
  const { parent, colored, orbits, operations, tol } = a;
  const positions = parent.sites;

  // Expand the colored average cell and label each supercell site with
  // its orbit.
  // Parent frac of the pre-image is p = H^T F (rows of H are new vectors),
  // i.e. row-wise P = F H, matched minimum-image since p need not lie in
  // [0, 1).
  const sc = supercell(colored, Hm);
  const n = sc.sites.length;
  const scFrac = createMatrix(
    n,
    3,
    sc.sites.flatMap((site) => [...site.frac]),
  );
  const parentFrac = mul(scFrac, Hm).data;
  const scOrbit = sc.sites.map((_, si) => {
    const p = parentFrac.subarray(3 * si, 3 * si + 3);
    for (let i = 0; i < positions.length; i++) {
      const q = positions[i]?.frac;
      if (
        q &&
        [0, 1, 2].every((d) => {
          const dd = (q[d] as number) - (p[d] as number);
          return Math.abs(dd - Math.round(dd)) <= tol;
        })
      ) {
        const o = orbits[i];
        if (o === undefined)
          throw new Error("orderDisorderedStructure: missing orbit");
        return o;
      }
    }
    throw new Error(
      "orderDisorderedStructure: supercell site matches no parent site",
    );
  });

  // Per-orbit species counts from fractions x multiplicity (must be integral).
  const orbitIds = [...new Set(scOrbit)].sort((x, y) => x - y);
  const orbitSites = new Map(orbitIds.map((o) => [o, [] as number[]]));
  scOrbit.forEach((o, i) => orbitSites.get(o)!.push(i));
  // Representative parent position per orbit for the allowed species.
  const orbitOcc = new Map<number, { symbol: string; fraction: number }[]>();
  positions.forEach((pos, i) => {
    const o = orbits[i];
    if (o !== undefined && !orbitOcc.has(o)) {
      orbitOcc.set(o, pos.occupancy);
    }
  });
  const orbitCounts = new Map<number, Map<string, number>>();
  for (const o of orbitIds) {
    const sites = orbitSites.get(o)!;
    const occ = orbitOcc.get(o);
    if (!occ)
      throw new Error("orderDisorderedStructure: orbit has no occupancy");
    const counts = new Map<string, number>();
    for (const { symbol, fraction } of occ) {
      const c = fraction * sites.length;
      if (Math.abs(c - Math.round(c)) > 1e-6) {
        if (derivative) return null;
        throw new Error(
          `orderDisorderedStructure: incommensurate fraction ${fraction} for ${symbol} (${sites.length} sites)`,
        );
      }
      counts.set(symbol, Math.round(c));
    }
    orbitCounts.set(o, counts);
  }

  let space = 1;
  for (const o of orbitIds) {
    const counts = [...orbitCounts.get(o)!.values()];
    space *= multinomial(orbitSites.get(o)!.length, counts);
  }

  // Group: supercell translations x compatible parent rotations, closed.
  const indexOf = new Map(sc.sites.map((s, i) => [snapKey(s.frac), i]));
  const at = (f: number[]) => {
    const i = indexOf.get(snapKey(f));
    if (i === undefined)
      throw new Error("orderDisorderedStructure: group action leaves cell");
    return i;
  };
  const translations: number[][] = latticePointsInSupercell(Hm).map((t) =>
    sc.sites.map((s) =>
      at([s.frac[0] + t[0], s.frac[1] + t[1], s.frac[2] + t[2]]),
    ),
  );
  const generators: number[][] = [...translations];
  const invT = transpose(inverse3x3(Hm));
  const Ht = transpose(Hm);
  for (const op of operations) {
    // A parent rotation preserves the supercell iff H^-T R H^T is integral.
    const M = Array.from(mul(mul(invT, op.rotation), Ht).data);
    if (!M.every((v) => Math.abs(v - Math.round(v)) < 1e-6)) continue;
    const Ri = createMatrix(3, 3, M.map(Math.round));
    const tsc = mul(invT, op.translation).data;
    // Row-wise F' = F Ri^T + tsc.
    const moved = mul(scFrac, transpose(Ri)).data;
    generators.push(
      sc.sites.map((_, si) =>
        at([0, 1, 2].map((d) => moved[3 * si + d] + tsc[d])),
      ),
    );
  }
  // Close the generators into the full group, as site permutations. Each
  // composition reuses one scratch buffer (no per-pair closure or
  // allocation); only unseen products are stored and queued, so the work
  // is |group| x |gens| compositions plus one hash each instead of
  // re-composing every duplicate the queue used to carry.
  const group: Int32Array[] = [];
  const seenG = new Set<string>();
  const gens = generators.map((g) => Int32Array.from(g));
  const comp = new Int32Array(n);
  const queue: Int32Array[] = [];
  const offer = (p: Int32Array): void => {
    const key = keyOf(p);
    if (seenG.has(key)) return;
    seenG.add(key);
    const cp = Int32Array.from(p);
    group.push(cp);
    queue.push(cp);
  };
  for (const g of gens) offer(g);
  while (queue.length > 0) {
    const p = queue.pop()!;
    for (const gen of gens) {
      for (let i = 0; i < n; i++) comp[i] = p[gen[i]!]!;
      offer(comp);
    }
  }
  // Non-identity translations, as members of `group`: a decoration they leave
  // unchanged has a smaller true period (superperiodic) and belongs to a
  // smaller cell. The search reaches each decoration with its stabilizer in
  // hand, so the test is whether that stabilizer holds one of these.
  const shiftKeys = new Set(
    translations
      .filter((t) => t.some((j, i) => j !== i))
      .map((t) => keyOf(t)),
  );
  const shifts = new Set(group.filter((g) => shiftKeys.has(keyOf(g))));

  const count = burnside(
    group,
    orbitIds.map((o) => ({
      sites: orbitSites.get(o)!,
      counts: [...orbitCounts.get(o)!.values()],
    })),
    n,
  );

  const run = (): Structure[] => {
    // Species as small integer ids; labelings are Uint8Arrays of ids.
    const symbols = [
      ...new Set(orbitIds.flatMap((o) => [...orbitCounts.get(o)!.keys()])),
    ].sort();
    if (symbols.length > 255) {
      throw new Error("orderDisorderedStructure: too many species");
    }
    const sid = new Map(symbols.map((sym, i) => [sym, i]));

    // Per orbit: its sites and its species as levels in sorted order. A labeling places level 0's
    // count on a lexicographic combination of the orbit's sites, level 1's on a combination of the
    // sites left, and so on; the last level takes the rest.
    const perOrbit = orbitIds.map((o) => {
      const sites = orbitSites.get(o)!;
      const entries = [...orbitCounts.get(o)!.entries()].sort(([x], [y]) =>
        x < y ? -1 : 1,
      );
      if (entries.length === 0)
        throw new Error("orderDisorderedStructure: orbit has no species");
      const ids = entries.map(([sym]) => sid.get(sym)!);
      const counts = entries.map(([, c]) => c);
      // pool size at each level: the sites not taken by earlier levels
      const pools = counts.map((_, l) =>
        counts.slice(l).reduce((x, y) => x + y, 0),
      );
      return { sites, ids, counts, pools };
    });

    // Binomials up to the largest orbit. Every one the ranking reads is at
    // most its stage's number of combinations, so at most the search space.
    const mMax = Math.max(...perOrbit.map((e) => e.sites.length));
    const binom: number[][] = [];
    for (let a = 0; a <= mMax; a++) {
      binom.push([1]);
      for (let k = 1; k <= a; k++)
        binom[a]!.push(binom[a - 1]![k - 1]! + (binom[a - 1]![k] ?? 0));
    }
    const C = (a: number, k: number) => (k < 0 || k > a ? 0 : binom[a]![k]!);

    // Stages: each orbit's species but the last, in order (orbit-major). A
    // stage puts its species on a combination of the orbit's sites that
    // earlier stages left free (its pool); the orbit's last species takes the
    // rest. Ranking each stage's combination lexicographically and the stages
    // as mixed-radix digits (stage 0 most significant) numbers the labelings
    // 0..space-1.
    const stages = perOrbit.flatMap(({ sites, ids, counts, pools }) =>
      counts.slice(0, -1).map((count, l) => ({
        sites,
        id: ids[l]!,
        count,
        pool: pools[l]!,
      })),
    );

    // The representative of a class is its lowest-ranked labeling: the
    // lowest stage-0 combination over the whole group, then the lowest
    // stage-1 combination over the subgroup that keeps that stage-0 choice,
    // and so on (Morgan, Hart & Forcade, Comput. Mater. Sci. 136, 144 (2017)).
    // At each stage, scan the combinations in rank order with a bitset: an
    // unmarked one is the lowest of its orbit under the current subgroup, so
    // it is chosen; marking its images covers that orbit, and the elements
    // that map it to itself form the subgroup for the next stage. Every class
    // is reached exactly once, in rank order, and the group shrinks with
    // depth, so only the first stage pays for the whole group.
    const lab = new Uint8Array(n);
    const assigned = new Uint8Array(n);
    const inSet = new Uint8Array(n);
    const reps: Uint8Array[] = [];
    let covered = 0;

    const search = (s: number, sub: readonly Int32Array[]): void => {
      const stage = stages[s];
      if (!stage) {
        // the remaining sites of each orbit take its last species
        for (const { sites, ids } of perOrbit) {
          const last = ids[ids.length - 1]!;
          for (const i of sites) if (!assigned[i]) lab[i] = last;
        }
        // orbit-stabilizer: the class has |group| / |stabilizer| labelings
        covered += group.length / sub.length;
        // `sub` is exactly the stabilizer of this decoration: each stage kept
        // the elements mapping its chosen sites onto themselves.
        if (derivative && sub.some((g) => shifts.has(g))) {
          return;
        }
        reps.push(lab.slice());
        return;
      }
      const { sites, id, count, pool: size } = stage;
      const pool = sites.filter((i) => !assigned[i]);
      const radix = C(size, count);
      if (radix > 2 ** 32) {
        throw new Error(
          `orderDisorderedStructure: ${radix} combinations at one stage is beyond the bitset's range`,
        );
      }
      // rank of the combination marked in inSet, over this pool
      const rankSet = (): number => {
        let need = count;
        let r = 0;
        for (let p = 0; p < size && need > 0; p++) {
          if (inSet[pool[p]!]) need--;
          else r += C(size - 1 - p, need - 1);
        }
        return r;
      };
      const seen = new Uint32Array(Math.ceil(radix / 32));
      const chosen: number[] = [];
      for (let w = 0; w < seen.length; w++) {
        for (;;) {
          const free = ~seen[w]!;
          if (free === 0) break;
          const q = w * 32 + (31 - Math.clz32(free & -free));
          if (q >= radix) break;
          // unrank q into the chosen sites
          chosen.length = 0;
          let need = count;
          let rest = q;
          for (let p = 0; p < size && need > 0; p++) {
            const skip = C(size - 1 - p, need - 1);
            if (rest < skip) {
              chosen.push(pool[p]!);
              need--;
            } else rest -= skip;
          }
          // mark the images of this combination; keep the elements fixing it
          const next: Int32Array[] = [];
          for (const g of sub) {
            for (const i of chosen) inSet[g[i]!] = 1;
            const r = rankSet();
            for (const i of chosen) inSet[g[i]!] = 0;
            seen[r >>> 5] = seen[r >>> 5]! | (1 << (r & 31));
            if (r === q) next.push(g);
          }
          seen[q >>> 5] = seen[q >>> 5]! | (1 << (q & 31));
          for (const i of chosen) {
            lab[i] = id;
            assigned[i] = 1;
          }
          search(s + 1, next);
          for (const i of chosen) assigned[i] = 0;
        }
      }
    };
    search(0, group);

    // the classes found must cover every labeling exactly once
    if (covered !== space) {
      throw new Error(
        `orderDisorderedStructure: classes cover ${covered} labelings, expected ${space}`,
      );
    }
    // Burnside counts every class; derivative mode drops the superperiodic ones.
    if (derivative ? reps.length > count : reps.length !== count) {
      throw new Error(
        `orderDisorderedStructure: found ${reps.length} structures, Burnside's lemma counts ${count}`,
      );
    }

    // One species object per symbol, shared by every output site (as supercell
    // shares its input's); frozen, so no structure can change another's.
    const species = symbols.map((symbol) => Object.freeze({ symbol }));
    return reps.map((r) => ({
      lattice: sc.lattice,
      sites: sc.sites.map((site, i) => ({
        species: species[r[i]!]!,
        frac: site.frac,
      })),
    }));
  };

  return { space, count, sites: n, run };
}

function checkSupercellMatrix(H: Matrix): Matrix {
  if (H.rows !== 3 || H.cols !== 3) {
    throw new Error("orderDisorderedStructure: H must be 3x3");
  }
  const h = Array.from(H.data);
  if (!h.every((v) => Math.abs(v - Math.round(v)) < 1e-8)) {
    throw new Error("orderDisorderedStructure: H must be integer");
  }
  const Hm = createMatrix(3, 3, h.map(Math.round));
  if (Math.abs(determinant(Hm)) < 0.5) {
    throw new Error("orderDisorderedStructure: H is singular");
  }
  return Hm;
}

/**
 * Enumerate symmetrically distinct ordered decorations of a disordered
 * parent in one fixed supercell H (enumlib's coloring step for a single
 * superlattice; see {@link enumerateDerivativeStructures} for the search
 * over all supercells of a given size).
 *
 * Each parent orbit's species counts are fixed by its occupancy fractions times
 * its site multiplicity in the supercell (vacancies and incommensurate
 * fractions throw). Decorations are deduped under supercell translations
 * plus parent rotations preserving the supercell, using the closed group
 * (canonical minimum labeling — generators alone miss composed operations).
 * Decorations whose true period is smaller than H are kept.
 *
 * @param parent - Disordered parent structure.
 * @param H - Integer supercell matrix (rows = new lattice vectors).
 * @param opts - Tolerances, and caps on the search space and output.
 * @returns Unique ordered supercell structures.
 * @api
 */
export async function orderDisorderedStructure(
  parent: DisorderedStructure,
  H: Matrix,
  opts: EnumOptions = {},
): Promise<Structure[]> {
  const Hm = checkSupercellMatrix(H);
  const plan = planCell(await analyzeParent(parent, opts), Hm, false)!;
  checkCaps("orderDisorderedStructure", [plan], opts, false);
  return plan.run();
}

export interface DerivativeOptions extends EnumOptions {
  /** Smallest supercell size, in parent cells. Default 1. */
  minSize?: number;
  /** Largest supercell size, in parent cells. */
  maxSize: number;
}

/**
 * The distinct supercells of index n up to the parent's symmetry: one
 * representative HNF per class of superlattices related by a parent
 * rotation (lattice rows transform as H -> H R^T).
 */
function inequivalentSupercells(a: ParentAnalysis, n: number): Matrix[] {
  const key = (M: Matrix) => Array.from(hermiteNormalForm(M).data).join(",");
  const rotations = a.operations.map((op) => transpose(op.rotation));
  const seen = new Set<string>();
  const reps: Matrix[] = [];
  for (const H of hermiteNormalForms(n)) {
    if (seen.has(key(H))) continue;
    reps.push(H);
    for (const Rt of rotations) seen.add(key(mul(H, Rt)));
  }
  return reps;
}

/**
 * Enumerate all symmetrically distinct ordered structures derived from a
 * disordered parent with supercells of `minSize`..`maxSize` parent cells
 * (the Hart-Forcade derivative-structure search, as in enumlib).
 *
 * For each size every superlattice is generated as a Hermite normal form,
 * superlattices related by a parent rotation are reduced to one, and each
 * representative is decorated as in {@link orderDisorderedStructure}.
 * Decorations whose true period is smaller than their cell (superperiodic)
 * are dropped, since they appear at their own, smaller size; cells that
 * cannot hold the parent's composition are skipped. Sizes are counted in
 * cells of the given parent, so pass a primitive cell to match enumlib.
 *
 * @param parent - Disordered parent structure.
 * @param opts - Size range, tolerances, and caps on the total search space and output.
 * @returns Unique ordered structures, smallest cells first.
 * @api
 */
export async function enumerateDerivativeStructures(
  parent: DisorderedStructure,
  opts: DerivativeOptions,
): Promise<Structure[]> {
  const { minSize = 1, maxSize } = opts;
  if (
    !Number.isInteger(minSize) ||
    !Number.isInteger(maxSize) ||
    minSize < 1 ||
    maxSize < minSize
  ) {
    throw new Error(
      "enumerateDerivativeStructures: need integers 1 <= minSize <= maxSize",
    );
  }
  const analysis = await analyzeParent(parent, opts);

  // Plan every cell first so the caps apply to the whole search.
  const plans: CellPlan[] = [];
  for (let size = minSize; size <= maxSize; size++) {
    for (const H of inequivalentSupercells(analysis, size)) {
      const plan = planCell(analysis, H, true);
      if (plan) plans.push(plan);
    }
  }
  // Burnside also counts superperiodic decorations, so the count is an upper bound here.
  checkCaps("enumerateDerivativeStructures", plans, opts, true);
  return plans.flatMap((plan) => plan.run());
}
