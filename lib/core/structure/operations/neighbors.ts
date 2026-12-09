import { Structure } from "../structure";
import { reciprocalLatticeCrystallographic } from "../../lattice/reciprocalLatticeCrystallographic";
import { elementSymbolOf } from "../../data/periodictable/isotopes";
import { getCovalentRadius } from "../../data/periodictable/covalentRadii";


/** A neighboring site image within the cutoff. */
export interface Neighbor {
  /** Index of the neighboring site. */
  index: number;
  /** Species symbol of the neighboring site. */
  symbol: string;
  /** Distance in angstrom. */
  distance: number;
  /** Cell translation of the periodic image ([0, 0, 0] = in-cell). */
  image: readonly [number, number, number];
}

/** Options for {@link getNeighbors}. */
export interface NeighborOptions {
  /** Global cutoff in angstrom, overriding the per-pair radii sum. */
  cutoff?: number;
  /** Padding added to the covalent-radii sum per pair. Defaults to 0.3. */
  skin?: number;
}

/** Options for {@link getNeighborList}. */
export interface NeighborListOptions {
  /** Cutoff in angstrom: one for every pair, or per pair of site indices
   * (undefined, zero or negative skips the pair). Defaults to the
   * covalent-radii sum plus `skin`. */
  cutoff?: number | ((i: number, j: number) => number | undefined);
  /** Padding added to the covalent-radii sum per pair. Defaults to 0.3. */
  skin?: number;
}

/** Covalent radius of each site (undefined if unknown), looked up once. */
function siteRadii(structure: Structure): (number | undefined)[] {
  return structure.sites.map(
    (site) =>
      getCovalentRadius(elementSymbolOf(site.species.symbol)) ?? undefined,
  );
}

function pairCutoff(
  ra: number | undefined,
  rb: number | undefined,
  skin: number,
): number | undefined {
  return ra === undefined || rb === undefined ? undefined : ra + rb + skin;
}

/** Fractional extent of a sphere of radius 1 along each axis, via the
 * reciprocal row norms (lattice-vector lengths undercount for skewed cells). */
function reciprocalNorms(structure: Structure): number[] {
  const g = reciprocalLatticeCrystallographic(structure.lattice).basis.data;
  const gn = [0, 1, 2].map((i) =>
    Math.sqrt(g[i * 3] ** 2 + g[i * 3 + 1] ** 2 + g[i * 3 + 2] ** 2),
  );

  if (!gn.every(Number.isFinite)) {
    throw new Error("getNeighbors: degenerate lattice");
  }

  return gn;
}

/** The images of every site j closer than cutoff(j) to site idx (strictly,
 * as ASE's NeighborList), in the order j, then image. Images are labeled
 * relative to the wrapped offset (`trueImages` false) or to the stored
 * fractional coordinates (true).
 *
 * The offset is wrapped per component into [-0.5, 0.5] only to keep the
 * labels canonical; it need not be the nearest image (skewed cells). The
 * scan covers it: an image within the cutoff has |df_k + n_k| <= cutoff *
 * |g_k| (g_k the reciprocal row), so |n_k| <= cutoff * |g_k| + 0.5. */
function scanNeighbors(
  structure: Structure,
  idx: number,
  gn: number[],
  cutoffOf: (j: number) => number | undefined,
  trueImages: boolean,
): Neighbor[] {
  const m = structure.lattice.basis.data;
  const fi = structure.sites[idx].frac;
  const out: Neighbor[] = [];

  for (let j = 0; j < structure.sites.length; j++) {
    const cutoff = cutoffOf(j);

    if (cutoff === undefined || !(cutoff > 0)) continue;

    // O(images) brute-force scan per pair, no cell lists; add them if large cells get slow
    const nmax = gn.map((n) => Math.floor(cutoff * n + 0.5 + 1e-9));
    const fj = structure.sites[j].frac;
    const symbol = structure.sites[j].species.symbol;
    const r0 = Math.round(fj[0] - fi[0]);
    const r1 = Math.round(fj[1] - fi[1]);
    const r2 = Math.round(fj[2] - fi[2]);
    const df0 = fj[0] - fi[0] - r0;
    const df1 = fj[1] - fi[1] - r1;
    const df2 = fj[2] - fi[2] - r2;
    // df + image = (fj - fi) + (image - r): the label relative to the stored fracs
    const [s0, s1, s2] = trueImages ? [r0, r1, r2] : [0, 0, 0];
    const c2 = cutoff * cutoff;

    for (let ia = 0 - nmax[0]; ia <= nmax[0]; ia++) {
      for (let ib = 0 - nmax[1]; ib <= nmax[1]; ib++) {
        for (let ic = 0 - nmax[2]; ic <= nmax[2]; ic++) {
          if (j === idx && ia === 0 && ib === 0 && ic === 0) continue;

          const dx = df0 + ia;
          const dy = df1 + ib;
          const dz = df2 + ic;
          const x = dx * m[0] + dy * m[3] + dz * m[6];
          const y = dx * m[1] + dy * m[4] + dz * m[7];
          const z = dx * m[2] + dy * m[5] + dz * m[8];
          const d2 = x * x + y * y + z * z;

          if (d2 < c2) {
            out.push({
              index: j,
              symbol,
              distance: Math.sqrt(d2),
              // "+ 0" normalizes -0.
              image: [ia - s0 + 0, ib - s1 + 0, ic - s2 + 0],
            });
          }
        }
      }
    }
  }

  return out;
}

// ---- cell lists: neighbour search in ~O(N) -------------------------------------------------
//
// Sites are binned by their position wrapped into the cell, on a grid whose bins are at least the
// largest cutoff wide along every axis. A site's neighbours are then in the bins around its own
// (with periodic wrap-around), not anywhere in the structure. When the cutoff is larger than the
// cell, the search reaches over several bins in that direction, i.e. over several periodic
// images; each (site, image) pair is still visited exactly once.

interface Cells {
  /** Bins per axis. */
  nc: [number, number, number];
  /** Site indices per bin (key = flattened bin index). */
  bins: Map<number, number[]>;
  /** Each site's fractional coordinates wrapped into [0, 1), flat. */
  wrapped: Float64Array;
  /** Each site's bin index per axis, flat. */
  bin: Int32Array;
  /** The integer cell each stored coordinate was in (stored = wrapped + shift), flat. */
  shift: Float64Array;
}

/** Most bins per axis (more bins than this only cost memory). */
const MAX_BINS = 128;

function buildCells(structure: Structure, gn: number[], rmax: number): Cells {
  const n = structure.sites.length;
  const nc = gn.map((g) =>
    Math.max(1, Math.min(MAX_BINS, Math.floor(1 / (rmax * g)))),
  ) as [number, number, number];
  const wrapped = new Float64Array(3 * n);
  const shift = new Float64Array(3 * n);
  const bin = new Int32Array(3 * n);
  const bins = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const f = structure.sites[i].frac;
    for (let k = 0; k < 3; k++) {
      let t = Math.floor(f[k]);
      let w = f[k] - t;
      // A tiny negative coordinate (−1e-17) gives f − floor(f) = 1 by rounding: wrap it to 0 and
      // move the shift with it, so stored = wrapped + shift still holds (else every image label
      // of the site is one cell off).
      if (w >= 1) {
        w -= 1;
        t += 1;
      }
      wrapped[3 * i + k] = w;
      shift[3 * i + k] = t;
      bin[3 * i + k] = Math.min(nc[k] - 1, Math.floor(w * nc[k]));
    }
    const key = (bin[3 * i] * nc[1] + bin[3 * i + 1]) * nc[2] + bin[3 * i + 2];
    const list = bins.get(key);
    if (list) list.push(i);
    else bins.set(key, [i]);
  }
  return { nc, bins, wrapped, bin, shift };
}

/** Order of neighbour-list rows: by site index, then image. */
const byIndexThenImage = (a: Neighbor, b: Neighbor) =>
  a.index - b.index ||
  a.image[0] - b.image[0] ||
  a.image[1] - b.image[1] ||
  a.image[2] - b.image[2];

/** The neighbours of site `i` (images relative to the stored fractional coordinates), via the bins. */
function cellNeighbors(
  structure: Structure,
  cells: Cells,
  gn: number[],
  rmax: number,
  i: number,
  cutoffOf: (j: number) => number | undefined,
): Neighbor[] {
  const m = structure.lattice.basis.data;
  const { nc, bins, wrapped: w, bin, shift } = cells;
  // How many bins out the cutoff can reach along each axis.
  const reach = gn.map((g, k) => Math.ceil(rmax * g * nc[k] + 1e-9));
  const out: Neighbor[] = [];
  for (let da = -reach[0]; da <= reach[0]; da++) {
    const ua = bin[3 * i] + da;
    const ca = ((ua % nc[0]) + nc[0]) % nc[0];
    const sa = Math.floor(ua / nc[0]);
    for (let db = -reach[1]; db <= reach[1]; db++) {
      const ub = bin[3 * i + 1] + db;
      const cb = ((ub % nc[1]) + nc[1]) % nc[1];
      const sb = Math.floor(ub / nc[1]);
      for (let dc = -reach[2]; dc <= reach[2]; dc++) {
        const uc = bin[3 * i + 2] + dc;
        const cc = ((uc % nc[2]) + nc[2]) % nc[2];
        const sc = Math.floor(uc / nc[2]);
        const list = bins.get((ca * nc[1] + cb) * nc[2] + cc);
        if (!list) continue;
        for (const j of list) {
          if (j === i && sa === 0 && sb === 0 && sc === 0) continue;
          const cutoff = cutoffOf(j);
          if (cutoff === undefined || !(cutoff > 0)) continue;
          const dx = w[3 * j] + sa - w[3 * i];
          const dy = w[3 * j + 1] + sb - w[3 * i + 1];
          const dz = w[3 * j + 2] + sc - w[3 * i + 2];
          const x = dx * m[0] + dy * m[3] + dz * m[6];
          const y = dx * m[1] + dy * m[4] + dz * m[7];
          const z = dx * m[2] + dy * m[5] + dz * m[8];
          const d2 = x * x + y * y + z * z;
          if (d2 < cutoff * cutoff) {
            out.push({
              index: j,
              symbol: structure.sites[j].species.symbol,
              distance: Math.sqrt(d2),
              // stored_j + image = stored_i + d  ⇒  image = bin shift + shift_i − shift_j ("+ 0" normalizes −0)
              image: [
                sa + shift[3 * i] - shift[3 * j] + 0,
                sb + shift[3 * i + 1] - shift[3 * j + 1] + 0,
                sc + shift[3 * i + 2] - shift[3 * j + 2] + 0,
              ],
            });
          }
        }
      }
    }
  }
  return out.sort(byIndexThenImage);
}

/** The largest cutoff of any pair, for binning; undefined when no pair has one. */
function maxCutoff(
  cutoff: number | undefined,
  radii: (number | undefined)[],
  skin: number,
): number | undefined {
  if (typeof cutoff === "number") return cutoff;
  let r = -Infinity;
  for (const x of radii) if (x !== undefined && x > r) r = x;
  return r === -Infinity ? undefined : 2 * r + skin;
}

/** Neighboring site images of site `idx` closer than the cutoff, sorted by distance.
 *
 * Periodic images are enumerated: each entry names the site index plus the
 * cell translation of the image, so small cells correctly report neighbors
 * from adjacent cells (including self-images). Default cutoff per pair is
 * the covalent-radii sum plus `skin`. Pairs with unknown radii are skipped
 * unless `cutoff` is given.
 *
 * @param structure - Structure to search.
 * @param idx - Index of the central site.
 * @param options - Global cutoff override and skin padding.
 * @returns Neighbors sorted by distance (then index, then image).
 * @throws RangeError if `idx` is not the index of a site. */
export function getNeighbors(
  structure: Structure,
  idx: number,
  options?: NeighborOptions,
): Neighbor[] {
  if (!Number.isInteger(idx) || idx < 0 || idx >= structure.sites.length) {
    throw new RangeError(
      `getNeighbors: no site ${idx} (${structure.sites.length} sites)`,
    );
  }

  const skin = options?.skin ?? 0.3;

  if (!Number.isFinite(skin)) return [];

  if (
    options?.cutoff !== undefined &&
    !(options.cutoff > 0 && Number.isFinite(options.cutoff))
  ) {
    return [];
  }

  const gn = reciprocalNorms(structure);
  const radii = options?.cutoff === undefined ? siteRadii(structure) : [];
  const cutoffOf = (j: number) =>
    options?.cutoff ?? pairCutoff(radii[idx], radii[j], skin);

  return scanNeighbors(structure, idx, gn, cutoffOf, false).sort(
    (a, b) =>
      a.distance - b.distance ||
      a.index - b.index ||
      a.image[0] - b.image[0] ||
      a.image[1] - b.image[1] ||
      a.image[2] - b.image[2],
  );
}

/** The neighbors of every site (periodic images included), as a neighbor
 * list: entry i lists the images of the sites closer than the cutoff to site i,
 * in the order index, then image (not by distance). Unlike
 * {@link getNeighbors}, `image` is the lattice translation from the stored
 * fractional coordinates: the neighbor is at `sites[index].frac + image`,
 * also for coordinates outside [0, 1). Both directions of a pair are listed.
 *
 * @param structure - Structure to search.
 * @param options - Cutoff (global or per pair) and skin padding.
 * @returns The neighbors of each site, by site index. */
export function getNeighborList(
  structure: Structure,
  options?: NeighborListOptions,
): Neighbor[][] {
  const skin = options?.skin ?? 0.3;
  const cutoff = options?.cutoff;
  const none = () => structure.sites.map((): Neighbor[] => []);

  if (!Number.isFinite(skin)) return none();

  if (typeof cutoff === "number" && !(cutoff > 0 && Number.isFinite(cutoff))) {
    return none();
  }

  const gn = reciprocalNorms(structure);
  const radii = cutoff === undefined ? siteRadii(structure) : [];

  // Global or radii-based cutoff: binned search (~O(N)). A per-pair function has no known
  // maximum, so it keeps the exhaustive scan below.
  if (typeof cutoff !== "function") {
    const rmax = maxCutoff(cutoff, radii, skin);
    if (rmax === undefined || !(rmax > 0)) return none();
    const cells = buildCells(structure, gn, rmax);
    return structure.sites.map((_, i) =>
      cellNeighbors(structure, cells, gn, rmax, i, (j) =>
        typeof cutoff === "number" ? cutoff : pairCutoff(radii[i], radii[j], skin),
      ),
    );
  }

  return structure.sites.map((_, i) => {
    const cutoffOf = (j: number): number | undefined => {
      if (typeof cutoff === "number") return cutoff;
      if (cutoff !== undefined) {
        const c = cutoff(i, j);
        return c !== undefined && Number.isFinite(c) ? c : undefined;
      }
      return pairCutoff(radii[i], radii[j], skin);
    };

    return scanNeighbors(structure, i, gn, cutoffOf, true);
  });
}

/**
 * A neighbor list updated after some sites moved (same sites, same lattice): the moved sites get
 * fresh rows, and every other row only loses / gains its entries for the moved sites. Rows that
 * did not change are the same array objects as in `previous`. Far cheaper than
 * {@link getNeighborList} when few sites moved (e.g. dragging an atom); the result is the same.
 *
 * @param structure - The structure after the move.
 * @param previous - The neighbor list before the move (same options).
 * @param moved - Indices of the sites that moved.
 * @param options - The same cutoff options as for `previous`.
 * @returns The neighbor list of `structure`. */
export function updateNeighborList(
  structure: Structure,
  previous: Neighbor[][],
  moved: readonly number[],
  options?: NeighborListOptions,
): Neighbor[][] {
  const skin = options?.skin ?? 0.3;
  const cutoff = options?.cutoff;
  // Cases where a partial update is not safe or not simpler: recompute.
  if (
    typeof cutoff === "function" ||
    previous.length !== structure.sites.length ||
    moved.length === 0 ||
    moved.length > structure.sites.length / 4 ||
    !Number.isFinite(skin)
  )
    return moved.length === 0 && previous.length === structure.sites.length
      ? previous
      : getNeighborList(structure, options);

  const gn = reciprocalNorms(structure);
  const radii = cutoff === undefined ? siteRadii(structure) : [];
  const rmax = maxCutoff(cutoff, radii, skin);
  if (rmax === undefined || !(rmax > 0)) return getNeighborList(structure, options);
  const cells = buildCells(structure, gn, rmax);
  const isMoved = new Set(moved);

  const out = previous.slice();
  const dirty = new Set<number>();
  const own = (k: number) => {
    if (!dirty.has(k)) {
      out[k] = previous[k].filter((nb) => !isMoved.has(nb.index));
      dirty.add(k);
    }
    return out[k];
  };
  // Drop the old pairs with moved sites (the list is symmetric: they are the moved sites' neighbours).
  for (const m of isMoved)
    for (const nb of previous[m]) if (!isMoved.has(nb.index)) own(nb.index);
  // Fresh rows for the moved sites, and the mirrored entries in their neighbours' rows.
  for (const m of isMoved) {
    out[m] = cellNeighbors(structure, cells, gn, rmax, m, (j) =>
      typeof cutoff === "number" ? cutoff : pairCutoff(radii[m], radii[j], skin),
    );
    for (const nb of out[m]) {
      if (isMoved.has(nb.index)) continue;
      own(nb.index).push({
        index: m,
        symbol: structure.sites[m].species.symbol,
        distance: nb.distance,
        // j sees m at the opposite translation ("+ 0" normalizes −0).
        image: [-nb.image[0] + 0, -nb.image[1] + 0, -nb.image[2] + 0],
      });
    }
  }
  for (const k of dirty) out[k].sort(byIndexThenImage);
  return out;
}

/** Coordination numbers for every site (periodic images included).
 * @param structure - Structure to evaluate.
 * @param options - Same cutoff options as {@link getNeighbors}.
 * @returns Neighbor count per site index. */
export function getCoordinationNumbers(
  structure: Structure,
  options?: NeighborOptions,
): number[] {
  // the binned neighbour list (~O(N)) finds the same neighbours as getNeighbors per site (O(N^2))
  return getNeighborList(structure, options).map((row) => row.length);
}
