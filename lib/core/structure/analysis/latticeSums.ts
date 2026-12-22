import { reciprocalLatticeCrystallographic } from "@/core/lattice/reciprocalLatticeCrystallographic";
import { norm } from "@/core/matrix/operations/vector/norm";
import { row } from "@/core/matrix/operations/row";
import type { Structure } from "@/core/structure/structure";

// The real-space pair search shared by the Ewald sums, the RDF and the PDF.

/** Bins per axis at most (more only cost memory). */
const MAX_BINS = 64;

/**
 * Calls `visit(i, j, r2)` for every pair of sites, periodic images included,
 * at a squared distance r2 <= rmax^2. Each pair is visited once, standing for
 * both orders (i, j, +T) and (j, i, -T); so an atom and its own image at T is
 * one visit with i = j, which also stands for the image at -T. The order of i
 * and j is arbitrary. Coincident sites are visited, with r2 = 0.
 *
 * Sites are binned by fractional coordinate, and a bin is only compared with
 * the bins (of any periodic image) that rmax can reach: O(N) at fixed rmax,
 * and for an rmax beyond the cell it reduces to a sum over translations.
 */
export function forEachPair(
  structure: Structure,
  rmax: number,
  ctx: string,
  visit: (i: number, j: number, r2: number) => void,
): void {
  const n = structure.sites.length;
  const B = structure.lattice.basis.data;
  const gb = reciprocalLatticeCrystallographic(structure.lattice).basis;
  const gn = [0, 1, 2].map((i) => norm(row(gb, i)));
  if (!gn.every(Number.isFinite)) {
    throw new Error(`${ctx}: degenerate lattice`);
  }
  // Bins about rmax / 3 wide, but not so many that most are empty.
  const most = Math.max(1, Math.min(MAX_BINS, Math.floor(Math.cbrt(n / 4))));
  const nc = gn.map((g) => Math.max(1, Math.min(most, Math.floor(3 / (rmax * g)))));
  const nBins = nc[0] * nc[1] * nc[2];

  // Counting sort of the sites by bin, with their wrapped Cartesian positions.
  const binOf = new Int32Array(n);
  const start = new Int32Array(nBins + 1);
  const wrapped = new Float64Array(3 * n);
  for (let i = 0; i < n; i++) {
    let key = 0;
    for (let k = 0; k < 3; k++) {
      const f = structure.sites[i].frac[k];
      let w = f - Math.floor(f);
      if (w >= 1) w = 0; // f = -1e-17 rounds up to 1
      wrapped[3 * i + k] = w;
      key = key * nc[k] + Math.min(nc[k] - 1, Math.floor(w * nc[k]));
    }
    binOf[i] = key;
    start[key + 1]++;
  }
  for (let b = 0; b < nBins; b++) start[b + 1] += start[b];
  const next = start.slice(0, nBins);
  const site = new Int32Array(n);
  const pos = new Float64Array(3 * n);
  for (let i = 0; i < n; i++) {
    const s = next[binOf[i]]++;
    const u = wrapped[3 * i];
    const v = wrapped[3 * i + 1];
    const w = wrapped[3 * i + 2];
    site[s] = i;
    pos[3 * s] = u * B[0] + v * B[3] + w * B[6];
    pos[3 * s + 1] = u * B[1] + v * B[4] + w * B[7];
    pos[3 * s + 2] = u * B[2] + v * B[5] + w * B[8];
  }

  // One of each +/- pair of bin offsets, dropping those whose bins are
  // further apart than rmax: two points in bins D apart are within one bin
  // body diagonal of the vector D.
  const edge = Array.from(B, (x, i) => x / nc[Math.floor(i / 3)]);
  const length = (a: number, b: number, c: number) =>
    Math.hypot(
      a * edge[0] + b * edge[3] + c * edge[6],
      a * edge[1] + b * edge[4] + c * edge[7],
      a * edge[2] + b * edge[5] + c * edge[8],
    );
  const diagonal = Math.max(
    length(1, 1, 1),
    length(1, 1, -1),
    length(1, -1, 1),
    length(-1, 1, 1),
  );
  const reach = gn.map((g, k) => Math.ceil(rmax * g * nc[k] + 1e-9));
  const offsets: number[] = [0, 0, 0];
  for (let a = 0; a <= reach[0]; a++) {
    for (let b = a === 0 ? 0 : -reach[1]; b <= reach[1]; b++) {
      for (let c = a === 0 && b === 0 ? 1 : -reach[2]; c <= reach[2]; c++) {
        if (length(a, b, c) <= rmax + diagonal + 1e-9) offsets.push(a, b, c);
      }
    }
  }

  const rmax2 = rmax * rmax;
  for (let a = 0; a < nc[0]; a++) {
    for (let b = 0; b < nc[1]; b++) {
      for (let c = 0; c < nc[2]; c++) {
        const home = (a * nc[1] + b) * nc[2] + c;
        const homeEnd = start[home + 1];
        if (start[home] === homeEnd) continue;
        for (let o = 0; o < offsets.length; o += 3) {
          const ua = a + offsets[o];
          const ub = b + offsets[o + 1];
          const uc = c + offsets[o + 2];
          const sa = Math.floor(ua / nc[0]);
          const sb = Math.floor(ub / nc[1]);
          const sc = Math.floor(uc / nc[2]);
          const other =
            ((ua - sa * nc[0]) * nc[1] + (ub - sb * nc[1])) * nc[2] + (uc - sc * nc[2]);
          const otherEnd = start[other + 1];
          const tx = sa * B[0] + sb * B[3] + sc * B[6];
          const ty = sa * B[1] + sb * B[4] + sc * B[7];
          const tz = sa * B[2] + sb * B[5] + sc * B[8];
          for (let s = start[home]; s < homeEnd; s++) {
            const px = pos[3 * s] - tx;
            const py = pos[3 * s + 1] - ty;
            const pz = pos[3 * s + 2] - tz;
            for (let t = o === 0 ? s + 1 : start[other]; t < otherEnd; t++) {
              const x = pos[3 * t] - px;
              const y = pos[3 * t + 1] - py;
              const z = pos[3 * t + 2] - pz;
              const r2 = x * x + y * y + z * z;
              if (r2 <= rmax2) visit(site[s], site[t], r2);
            }
          }
        }
      }
    }
  }
}
