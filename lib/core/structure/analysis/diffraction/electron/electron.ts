import type { Structure } from "../../../structure";
import { scatterers, type DisorderedStructure } from "../../../disordered";
import { getXrayScatteringParams } from "../../../../data/periodictable/xrayScattering";
import { reciprocalLatticeCrystallographic } from "../../../../lattice/reciprocalLatticeCrystallographic";
import { lengths } from "../../../../lattice/lengths";
import { CODATA_2022 } from "@/core/units/codata";

/** Options for {@link calculateElectronPattern}. */
export interface ElectronOptions {
  /** Accelerating voltage in kV. Defaults to 200. */
  voltage?: number;
  /** Zone axis [u, v, w] (a direct-lattice direction, integers): the beam
   * direction. Defaults to [0, 0, 1]. */
  zoneAxis?: readonly [number, number, number];
  /** Largest |g| = 1/d in A^-1 (an objective aperture). Defaults to 2. */
  gMax?: number;
  /** Camera length in cm: positions are lambda L g. Defaults to 160. */
  cameraLength?: number;
  /** Scale the strongest spot to 100. Defaults to true. */
  scaled?: boolean;
  /** Isotropic Debye-Waller factors B (A^2) keyed by element symbol. Defaults to {}. */
  debyeWallerFactors?: Readonly<Record<string, number>>;
}

/** A kinematic electron diffraction spot pattern. */
export interface ElectronPattern {
  /** Relativistic electron wavelength, in angstroms. */
  wavelength: number;
  /** Miller indices of each spot. */
  hkls: [number, number, number][];
  /** Position of each spot on the detector, in cm (x along the first spot). */
  positions: [number, number][];
  /** Intensity of each spot (scaled to max 100 when requested). */
  intensities: number[];
  /** Interplanar spacing of each spot, in angstroms. */
  dSpacings: number[];
}

// SI constants (CODATA 2022; h, e, c exact)
const H = CODATA_2022.planck;
const E = CODATA_2022.elementaryCharge;
const ME = CODATA_2022.electronMass;
const C = CODATA_2022.speedOfLight;

/** Relativistic electron wavelength in angstroms at `kV` kilovolts. */
export function electronWavelength(kV: number): number {
  const eV = E * 1000 * kV;
  return (H / Math.sqrt(2 * ME * eV * (1 + eV / (2 * ME * C * C)))) * 1e10;
}

/** Mott-Bethe prefactor m e^2 / (2 h^2) (in A, for s in A^-1) times the
 * 41.78214 of the X-ray form factor, f_x(s) = Z - 41.78214 s^2 sum a e^(-b s^2):
 * f_e(s) = 0.023934 (Z - f_x(s)) / s^2 = 0.023934 * 41.78214 sum a e^(-b s^2),
 * which has no 1/s^2 singularity and no cancellation. */
const MOTT_BETHE = 0.023934 * 41.78214;

/**
 * Kinematic electron diffraction pattern of the zeroth-order Laue zone,
 * as pymatgen's TEMCalculator: the reflections g = h b1 + k b2 + l b3 with
 * h u + k v + l w = 0 for the zone axis [u v w], intensities |F(g)|^2 with
 * Mott-Bethe electron scattering factors (first Born approximation) from the
 * X-ray form factors, and spots at lambda L g on the detector.
 *
 * Unlike pymatgen, reflections are selected by |g| <= gMax (an aperture)
 * rather than by a fixed range of Miller indices, positions are the exact
 * projections of g on the detector plane (x along the shortest g, y = beam
 * x x), and site occupancies and isotropic Debye-Waller factors are used.
 *
 * @param structure - Crystal structure (angstroms).
 * @param options - Voltage, zone axis, aperture, camera length, scaling.
 * @returns Wavelength and, per spot, hkl, position, intensity, d-spacing.
 * @api
 */
export function calculateElectronPattern(
  structure: Structure | DisorderedStructure,
  options: ElectronOptions = {},
): ElectronPattern {
  const voltage = options.voltage ?? 200;
  const [u, v, w] = options.zoneAxis ?? [0, 0, 1];
  const gMax = options.gMax ?? 2;
  const cameraLength = options.cameraLength ?? 160;
  const dw = options.debyeWallerFactors ?? {};
  if (![u, v, w].every(Number.isInteger) || (u === 0 && v === 0 && w === 0)) {
    throw new Error("calculateElectronPattern: zoneAxis must be integers, not all zero");
  }
  if (!(voltage > 0 && gMax > 0 && cameraLength > 0)) {
    throw new Error("calculateElectronPattern: voltage, gMax and cameraLength must be positive");
  }
  const wavelength = electronWavelength(voltage);

  // per element: form-factor coefficients and Debye-Waller B; per atom: its element
  const elements: { coeffs: ReadonlyArray<readonly [number, number]>; b: number }[] = [];
  const elementIndex = new Map<string, number>();
  const atoms = scatterers(structure).map((site) => {
    let e = elementIndex.get(site.symbol);
    if (e === undefined) {
      const coeffs = getXrayScatteringParams(site.symbol);
      if (coeffs === undefined) {
        throw new Error(`calculateElectronPattern: no scattering factors for ${site.symbol}`);
      }
      e = elements.push({ coeffs, b: dw[site.symbol] ?? 0 }) - 1;
      elementIndex.set(site.symbol, e);
    }
    return { element: e, occupancy: site.occupancy, frac: site.frac };
  });
  const fe = new Float64Array(elements.length);

  // reflections of the zone inside the aperture (|h| <= g |a1|, likewise k, l)
  const m = reciprocalLatticeCrystallographic(structure.lattice).basis.data;
  const [l0, l1, l2] = lengths(structure.lattice);
  const n0 = Math.floor(gMax * l0 + 1e-9);
  const n1 = Math.floor(gMax * l1 + 1e-9);
  const n2 = Math.floor(gMax * l2 + 1e-9);
  // e^(2 pi i m f) per atom and axis for |m| <= n: the phase of a spot is then
  // the product of three table entries, with no trig per atom per spot
  const N = atoms.length;
  const table = (axis: number, nAx: number): Float64Array => {
    const out = new Float64Array(2 * N * (2 * nAx + 1));
    for (let mm = -nAx; mm <= nAx; mm++) {
      for (let j = 0; j < N; j++) {
        const ph = 2 * Math.PI * mm * atoms[j].frac[axis];
        out[2 * (N * (mm + nAx) + j)] = Math.cos(ph);
        out[2 * (N * (mm + nAx) + j) + 1] = Math.sin(ph);
      }
    }
    return out;
  };
  const px = table(0, n0);
  const py = table(1, n1);
  const pz = table(2, n2);
  const spots: { hkl: [number, number, number]; g: [number, number, number]; gl: number }[] = [];
  for (let h = -n0; h <= n0; h++) {
    for (let k = -n1; k <= n1; k++) {
      for (let l = -n2; l <= n2; l++) {
        if (h * u + k * v + l * w !== 0 || (h === 0 && k === 0 && l === 0)) continue;
        const g: [number, number, number] = [
          h * m[0] + k * m[3] + l * m[6],
          h * m[1] + k * m[4] + l * m[7],
          h * m[2] + k * m[5] + l * m[8],
        ];
        const gl = Math.hypot(g[0], g[1], g[2]);
        if (gl <= gMax * (1 + 1e-12)) spots.push({ hkl: [h, k, l], g, gl });
      }
    }
  }
  // by |g|, then descending hkl: the first is the shortest g, the x axis
  spots.sort(
    (a, b) =>
      a.gl - b.gl || b.hkl[0] - a.hkl[0] || b.hkl[1] - a.hkl[1] || b.hkl[2] - a.hkl[2],
  );

  // detector frame: x along the first spot, y = beam x x (beam along the zone axis)
  const A = structure.lattice.basis.data;
  const beam = [0, 1, 2].map((c) => u * A[c] + v * A[3 + c] + w * A[6 + c]);
  const x = spots.length > 0 ? spots[0].g.map((c) => c / spots[0].gl) : [1, 0, 0];
  const y = [
    beam[1] * x[2] - beam[2] * x[1],
    beam[2] * x[0] - beam[0] * x[2],
    beam[0] * x[1] - beam[1] * x[0],
  ];
  const yl = Math.hypot(y[0], y[1], y[2]);
  const scale = wavelength * cameraLength;

  // |F(-g)| = |F(g)| (real scattering factors): each Friedel pair computed once
  const friedel = new Map<string, number>();
  const hkls: [number, number, number][] = [];
  const positions: [number, number][] = [];
  const intensities: number[] = [];
  const dSpacings: number[] = [];
  for (const { hkl, g, gl } of spots) {
    let intensity = friedel.get(`${-hkl[0]},${-hkl[1]},${-hkl[2]}`);
    if (intensity === undefined) {
      const s2 = (gl / 2) ** 2; // s = sin(theta) / lambda = 1 / (2 d)
      // f_e(s) and the Debye-Waller factor once per element
      for (let e = 0; e < elements.length; e++) {
        let gauss = 0;
        for (const [a, b] of elements[e].coeffs) gauss += a * Math.exp(-b * s2);
        fe[e] = MOTT_BETHE * gauss * Math.exp(-elements[e].b * s2);
      }
      let re = 0;
      let im = 0;
      const bx = 2 * N * (hkl[0] + n0);
      const by = 2 * N * (hkl[1] + n1);
      const bz = 2 * N * (hkl[2] + n2);
      for (let j = 0; j < N; j++) {
        const amp = fe[atoms[j].element] * atoms[j].occupancy;
        const xr = px[bx + 2 * j];
        const xi = px[bx + 2 * j + 1];
        const yr = py[by + 2 * j];
        const yi = py[by + 2 * j + 1];
        const zr = pz[bz + 2 * j];
        const zi = pz[bz + 2 * j + 1];
        const pr = xr * yr - xi * yi; // e^(2 pi i (h x + k y))
        const pi = xr * yi + xi * yr;
        re += amp * (pr * zr - pi * zi); // times e^(2 pi i l z)
        im += amp * (pr * zi + pi * zr);
      }
      intensity = re * re + im * im;
      friedel.set(`${hkl[0]},${hkl[1]},${hkl[2]}`, intensity);
    }
    hkls.push(hkl);
    positions.push([
      scale * (g[0] * x[0] + g[1] * x[1] + g[2] * x[2]),
      (scale * (g[0] * y[0] + g[1] * y[1] + g[2] * y[2])) / yl,
    ]);
    intensities.push(intensity);
    dSpacings.push(1 / gl);
  }

  if ((options.scaled ?? true) && intensities.length > 0) {
    let max = 0;
    for (const v of intensities) max = Math.max(max, v);
    if (max > 0) for (let i = 0; i < intensities.length; i++) intensities[i] = (intensities[i] / max) * 100;
  }
  return { wavelength, hkls, positions, intensities, dSpacings };
}
