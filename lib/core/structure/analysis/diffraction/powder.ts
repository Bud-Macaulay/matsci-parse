import { Lattice } from "../../../lattice/lattice";
import { lengths } from "../../../lattice/lengths";
import { reciprocalLatticeCrystallographic } from "../../../lattice/reciprocalLatticeCrystallographic";
import { isHexagonal } from "../../../lattice/properties/isHexagonal";
import { MillerFamily, familyKey } from "./uniqueFamilies";
import { SPHERE_TOL, twoThetaRangeToRadii } from "./reciprocalPoints";
import { SCALED_INTENSITY_TOL, TWO_THETA_TOL } from "./constants";

/** A powder diffraction pattern (shared by X-ray and neutron). */
export interface PowderPattern {
  /** Two-theta peak positions in degrees. */
  twoTheta: number[];
  /** Peak intensities (scaled to max 100 when requested). */
  intensities: number[];
  /** Unique Miller-index families contributing to each peak. */
  hkls: MillerFamily[][];
  /** Interplanar spacings in angstroms for each peak. */
  dSpacings: number[];
}

/** One scattering site: its species index, occupancy and fractional coordinates. */
export interface PowderSite {
  species: number;
  occupancy: number;
  frac: ArrayLike<number>;
}

export interface PowderInput {
  lattice: Lattice;
  sites: readonly PowderSite[];
  /** Number of distinct species (site.species runs over 0..speciesCount-1). */
  speciesCount: number;
  /** Writes each species' complex scattering amplitude at s^2 = (g/2)^2 into re/im. */
  amplitudes: (s2: number, re: Float64Array, im: Float64Array) => void;
  /** True when every amplitude is real, so |F(-g)| = |F(g)| (Friedel's law). */
  real: boolean;
  /** Include the (1 + cos^2 2theta) polarization term (X-rays) in the Lorentz factor. */
  polarized: boolean;
  wavelength: number;
  twoThetaRange: readonly [number, number] | null;
  scaled: boolean;
}

interface Bin {
  intensity: number;
  /** h, k, l, g of each reflection, flat. */
  points: number[];
  lo: number;
  hi: number;
}

/** Kinematic powder pattern: I(g) = |sum_j a_species(s) occ_j e^(2 pi i g.r_j)|^2 L(theta) for every
 * reciprocal point in the limiting sphere, with reflections closer than TWO_THETA_TOL in two-theta
 * merged (single linkage) and peaks under SCALED_INTENSITY_TOL dropped.
 *
 * Exact rearrangements of the direct sum, not approximations:
 * - amplitudes are evaluated once per species per |g|, not per site;
 * - e^(2 pi i (hx + ky + lz)) = Ex[h] Ey[k] Ez[l] from per-site tables, so no trig per site;
 * - with real amplitudes only half the sphere is evaluated (Friedel pairs have equal intensity);
 * - the search box is the exact dual bound |h| <= |g||a1| (likewise k, l), and each (h, k) row only
 *   scans the l range where the row's quadratic |g|^2 is inside the sphere;
 * - reflections are binned by two-theta as they are generated, and Miller families are grouped by
 *   a key of the sorted |indices|, so no list of reflections is ever sorted. */
export function powderPattern(input: PowderInput): PowderPattern {
  const {
    lattice,
    sites,
    speciesCount: S,
    wavelength,
    real,
    polarized,
  } = input;
  const [minR, maxR] = twoThetaRangeToRadii(input.twoThetaRange, wavelength);
  const DEG = 180 / Math.PI;

  const m = reciprocalLatticeCrystallographic(lattice).basis.data;
  const [l0, l1, l2] = lengths(lattice);
  const hi = maxR + SPHERE_TOL;
  // h = g.a1 (reciprocal and direct bases are dual), so |h| <= |g| |a1| < hi |a1|; likewise k, l
  const n0 = Math.floor(hi * l0) + 1;
  const n1 = Math.floor(hi * l1) + 1;
  const n2 = Math.floor(hi * l2) + 1;
  const b3b3 = m[6] * m[6] + m[7] * m[7] + m[8] * m[8];

  const N = sites.length;
  // Sites grouped by species, so each species' phase sum runs over a
  // contiguous range (start[e] .. start[e + 1]) with no per-site lookup.
  const order = Array.from({ length: N }, (_, j) => j).sort((a, b) => sites[a].species - sites[b].species);
  const start = new Int32Array(S + 1);
  for (const site of sites) start[site.species + 1]++;
  for (let e = 0; e < S; e++) start[e + 1] += start[e];
  const occupancy = Float64Array.from(order, (j) => sites[j].occupancy);
  const fracOf = (j: number) => sites[order[j]].frac;

  // phase tables: e^(2 pi i n x) for n in [-nn, nn], per site
  const table = (axis: number, nn: number): [Float64Array, Float64Array] => {
    const width = 2 * nn + 1;
    const re = new Float64Array(N * width);
    const im = new Float64Array(N * width);

    for (let j = 0; j < N; j++) {
      for (let n = -nn; n <= nn; n++) {
        const phase = 2 * Math.PI * n * fracOf(j)[axis];
        re[j * width + n + nn] = Math.cos(phase);
        im[j * width + n + nn] = Math.sin(phase);
      }
    }

    return [re, im];
  };

  const [xr, xi] = table(0, n0);
  const [yr, yi] = table(1, n1);
  const [zr, zi] = table(2, n2);
  const w0 = 2 * n0 + 1;
  const w1 = 2 * n1 + 1;
  const w2 = 2 * n2 + 1;

  const rowRe = new Float64Array(N); // occ_j Ex[h] Ey[k] for the current (h, k)
  const rowIm = new Float64Array(N);
  const sumRe = new Float64Array(S); // sum over a species' sites of the phase factors
  const sumIm = new Float64Array(S);
  const ampRe = new Float64Array(S);
  const ampIm = new Float64Array(S);

  const bins = new Map<number, Bin>();

  for (let h = real ? 0 : -n0; h <= n0; h++) {
    for (let k = real && h === 0 ? 0 : -n1; k <= n1; k++) {
      // |p + l b3|^2 < hi^2 with p = h b1 + k b2 is a quadratic in l: only scan its roots (padded by
      // one so rounding never drops a point; the sphere test below still decides)
      const px = h * m[0] + k * m[3];
      const py = h * m[1] + k * m[4];
      const pz = h * m[2] + k * m[5];
      const pb = px * m[6] + py * m[7] + pz * m[8];
      const disc = pb * pb - b3b3 * (px * px + py * py + pz * pz - hi * hi);

      if (disc < 0) {
        continue;
      }

      const root = Math.sqrt(disc);
      const lFirst = Math.max(
        real && h === 0 && k === 0 ? 1 : -n2,
        Math.ceil((-pb - root) / b3b3) - 1,
      );
      const lLast = Math.min(n2, Math.floor((-pb + root) / b3b3) + 1);
      let rowReady = false;

      for (let l = lFirst; l <= lLast; l++) {
        if (h === 0 && k === 0 && l === 0) {
          continue;
        }

        const x = h * m[0] + k * m[3] + l * m[6];
        const y = h * m[1] + k * m[4] + l * m[7];
        const z = h * m[2] + k * m[5] + l * m[8];
        const g = Math.sqrt(x * x + y * y + z * z);

        if (!(g < hi && (minR === 0 || g >= minR))) {
          continue;
        }

        if (!rowReady) {
          for (let j = 0; j < N; j++) {
            const a = j * w0 + h + n0;
            const b = j * w1 + k + n1;
            rowRe[j] = occupancy[j] * (xr[a] * yr[b] - xi[a] * yi[b]);
            rowIm[j] = occupancy[j] * (xr[a] * yi[b] + xi[a] * yr[b]);
          }

          rowReady = true;
        }

        for (let e = 0; e < S; e++) {
          let sr = 0;
          let si = 0;
          for (let j = start[e]; j < start[e + 1]; j++) {
            const c = j * w2 + l + n2;
            sr += rowRe[j] * zr[c] - rowIm[j] * zi[c];
            si += rowRe[j] * zi[c] + rowIm[j] * zr[c];
          }
          sumRe[e] = sr;
          sumIm[e] = si;
        }

        input.amplitudes((g / 2) * (g / 2), ampRe, ampIm);

        let re = 0;
        let im = 0;

        for (let e = 0; e < S; e++) {
          re += ampRe[e] * sumRe[e] - ampIm[e] * sumIm[e];
          im += ampRe[e] * sumIm[e] + ampIm[e] * sumRe[e];
        }

        // sin(theta) = lambda g / 2 (Bragg); cos(theta) and cos(2 theta) follow
        // from it, so only 2 theta itself needs an asin
        const sinT = Math.min(1, (wavelength * g) / 2);
        const sin2 = sinT * sinT;
        const cos2t = 1 - 2 * sin2;
        const theta = Math.asin(sinT);
        const lorentz =
          (polarized ? 1 + cos2t * cos2t : 1) / (sin2 * Math.sqrt(1 - sin2));
        const intensity = (re * re + im * im) * lorentz;
        const twoTheta = 2 * theta * DEG;

        const key = Math.round(twoTheta / TWO_THETA_TOL);
        let bin = bins.get(key);

        if (bin === undefined) {
          bin = { intensity: 0, points: [], lo: twoTheta, hi: twoTheta };
          bins.set(key, bin);
        } else {
          bin.lo = Math.min(bin.lo, twoTheta);
          bin.hi = Math.max(bin.hi, twoTheta);
        }

        if (real) {
          bin.intensity += 2 * intensity;
          bin.points.push(h, k, l, g, -h, -k, -l, g);
        } else {
          bin.intensity += intensity;
          bin.points.push(h, k, l, g);
        }
      }
    }
  }

  // Single linkage over two-theta: a bin spans less than TWO_THETA_TOL, so its reflections are
  // linked; neighbouring bins join when the gap between them is under the tolerance.
  const peaks: Bin[] = [];

  for (const key of [...bins.keys()].sort((a, b) => a - b)) {
    const bin = bins.get(key) as Bin;
    const last = peaks[peaks.length - 1];

    if (last !== undefined && bin.lo - last.hi < TWO_THETA_TOL) {
      last.intensity += bin.intensity;
      last.hi = bin.hi;

      for (const v of bin.points) {
        last.points.push(v);
      }
    } else {
      peaks.push(bin);
    }
  }

  let maxIntensity = 0;

  for (const peak of peaks) {
    maxIntensity = Math.max(maxIntensity, peak.intensity);
  }

  const hex = isHexagonal(lattice);
  const twoTheta: number[] = [];
  const intensities: number[] = [];
  const hkls: MillerFamily[][] = [];
  const dSpacings: number[] = [];

  for (const peak of peaks) {
    if (!((peak.intensity / maxIntensity) * 100 > SCALED_INTENSITY_TOL)) {
      continue;
    }

    const p = peak.points;
    // Families in the order their first reflection appears when the peak's reflections are ranked by
    // |g|, then descending h, k, l; each represented by its lexicographically largest index.
    const before = (a: number, b: number) =>
      p[a + 3] - p[b + 3] ||
      p[b] - p[a] ||
      p[b + 1] - p[a + 1] ||
      p[b + 2] - p[a + 2];
    const groups = new Map<
      number | string,
      { first: number; best: number; count: number }
    >();
    let first = 0;

    for (let i = 0; i < p.length; i += 4) {
      const key = hex
        ? familyKey(p[i], p[i + 1], -p[i] - p[i + 1], p[i + 2])
        : familyKey(p[i], p[i + 1], p[i + 2]);
      const group = groups.get(key);

      if (before(i, first) < 0) {
        first = i;
      }

      if (group === undefined) {
        groups.set(key, { first: i, best: i, count: 1 });
      } else {
        group.count++;
        if (before(i, group.first) < 0) group.first = i;
        // Miller-Bravais i = -h-k is fixed by h, k, so (h, k, l) order decides the largest index
        if (
          (p[i] - p[group.best] ||
            p[i + 1] - p[group.best + 1] ||
            p[i + 2] - p[group.best + 2]) > 0
        ) {
          group.best = i;
        }
      }
    }

    const g = p[first + 3];
    twoTheta.push(
      2 * Math.asin(Math.max(-1, Math.min(1, (wavelength * g) / 2))) * DEG,
    );
    intensities.push(peak.intensity);
    dSpacings.push(1 / g);
    hkls.push(
      [...groups.values()]
        .sort((a, b) => before(a.first, b.first))
        .map(({ best: i, count }) => {
          // The Miller-Bravais i index is exactly zero (not -0) when h == k == 0.
          const bIndex = -p[i] - p[i + 1];
          return {
            hkl: hex
              ? [p[i], p[i + 1], bIndex === 0 ? 0 : bIndex, p[i + 2]]
              : [p[i], p[i + 1], p[i + 2]],
            multiplicity: count,
          };
        }),
    );
  }

  if (input.scaled && intensities.length > 0) {
    let max = 0;

    for (const v of intensities) {
      max = Math.max(max, v);
    }

    for (let i = 0; i < intensities.length; i++) {
      intensities[i] = (intensities[i] / max) * 100;
    }
  }

  return { twoTheta, intensities, hkls, dSpacings };
}
