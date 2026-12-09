import { reciprocalLatticeCrystallographic } from "../../../../lattice/reciprocalLatticeCrystallographic";
import { isHexagonal } from "../../../../lattice/properties/isHexagonal";
import { Structure } from "../../../structure";
import { scatterers, type DisorderedStructure } from "../../../disordered";
import {
  getNeutronScatteringLength,
  getNeutronScatteringLengthImaginary,
} from "../../../../data/periodictable/neutronScattering";
import { MillerFamily, getUniqueFamilies } from "../uniqueFamilies";
import { pointsInSphere, twoThetaRangeToRadii } from "../reciprocalPoints";
import { SCALED_INTENSITY_TOL, TWO_THETA_TOL } from "../constants";

/** Options for {@link calculateNdPattern}. */
export interface NdOptions {
  /** Neutron wavelength in angstroms. Defaults to 1.54184. */
  wavelength?: number;
  /** Two-theta range in degrees. Defaults to [0, 90]. Null uses the full limiting sphere. */
  twoThetaRange?: readonly [number, number] | null;
  /** Scale the maximum peak to 100. Defaults to true. */
  scaled?: boolean;
  /** Debye-Waller factors keyed by element symbol. Defaults to {}. */
  debyeWallerFactors?: Readonly<Record<string, number>>;
  /**
   * Use the complex scattering lengths of strong absorbers (B, Cd, Sm, Eu,
   * Gd, ...; Sears 1992). Defaults to true; false uses the real parts only,
   * as pymatgen does.
   */
  complexScatteringLengths?: boolean;
}

/** A calculated powder neutron diffraction pattern. */
export interface NdPattern {
  /** Two-theta peak positions in degrees. */
  twoTheta: number[];
  /** Peak intensities (scaled to max 100 when requested). */
  intensities: number[];
  /** Unique Miller-index families contributing to each peak. */
  hkls: MillerFamily[][];
  /** Interplanar spacings in angstroms for each peak. */
  dSpacings: number[];
}

interface ExpandedSite {
  length: number;
  lengthImaginary: number;
  occu: number;
  dw: number;
  fx: number;
  fy: number;
  fz: number;
}

function expandSites(
  structure: Structure | DisorderedStructure,
  debyeWallerFactors: Readonly<Record<string, number>>,
  complex: boolean,
): ExpandedSite[] {
  return scatterers(structure).map((site) => {
    const symbol = site.symbol;
    const length = getNeutronScatteringLength(symbol);

    if (length === undefined) {
      throw new Error(
        `Unable to calculate ND pattern as there is no scattering coefficients for ${symbol}.`,
      );
    }

    return {
      length,
      lengthImaginary: complex
        ? getNeutronScatteringLengthImaginary(symbol)
        : 0,
      occu: site.occupancy,
      dw: debyeWallerFactors[symbol] ?? 0,
      fx: site.frac[0],
      fy: site.frac[1],
      fz: site.frac[2],
    };
  });
}

/** Compute the powder neutron diffraction pattern of a crystal structure.
 *
 * Ports pymatgen's NDCalculator (De Graef & McHenry, ch. 13): the same
 * limiting-sphere Bragg formalism as XRD, but with constant coherent
 * scattering lengths instead of s-dependent X-ray factors and without the
 * polarization term of the Lorentz correction. The scattering lengths of
 * strong absorbers are complex (see `complexScatteringLengths`). Reflections
 * closer than TWO_THETA_TOL in two-theta are merged into one peak, as in
 * {@link calculateXrdPattern}. Symmetry refinement (pymatgen's
 * symprec) is not applied; pass a refined structure if needed.
 *
 * @param structure - Crystal structure with lattice basis rows in angstroms.
 * @param options - Wavelength, range, scaling, Debye-Waller factors.
 * @returns Two-theta positions, intensities, Miller families, d-spacings.
 * @api
 */
export function calculateNdPattern(
  structure: Structure | DisorderedStructure,
  options?: NdOptions,
): NdPattern {
  const wavelength = options?.wavelength ?? 1.54184;
  const range =
    options?.twoThetaRange === undefined
      ? ([0, 90] as const)
      : options.twoThetaRange;
  const scaled = options?.scaled ?? true;
  const debyeWallerFactors = options?.debyeWallerFactors ?? {};
  const complex = options?.complexScatteringLengths ?? true;

  const DEG = 180 / Math.PI;

  const [minR, maxR] = twoThetaRangeToRadii(range, wavelength);

  const sites = expandSites(structure, debyeWallerFactors, complex);
  const hex = isHexagonal(structure.lattice);
  const recip = reciprocalLatticeCrystallographic(structure.lattice);
  const points = pointsInSphere(structure.lattice, recip, maxR, minR);

  interface Peak {
    intensity: number;
    hkls: number[][];
    twoTheta: number;
    d: number;
  }

  // Reflections come sorted by |g|, so by two-theta: one within TWO_THETA_TOL of
  // the previous reflection joins its peak (a close pair is never split).
  const peaks: Peak[] = [];
  let previousTwoTheta = -Infinity;

  for (const pt of points) {
    const h = Math.round(pt.h);
    const k = Math.round(pt.k);
    const l = Math.round(pt.l);

    const theta = Math.asin(Math.max(-1, Math.min(1, (wavelength * pt.g) / 2)));
    const s = pt.g / 2;

    let re = 0;
    let im = 0;

    for (const site of sites) {
      const weight = site.occu * Math.exp(-site.dw * s * s);
      const phase = 2 * Math.PI * (h * site.fx + k * site.fy + l * site.fz);
      const cos = Math.cos(phase);
      const sin = Math.sin(phase);

      // (b' + i b'') e^(i phase)
      re += weight * (site.length * cos - site.lengthImaginary * sin);
      im += weight * (site.length * sin + site.lengthImaginary * cos);
    }

    const sinT = Math.sin(theta);
    const lorentz = 1 / (sinT * sinT * Math.cos(theta));
    const intensity = (re * re + im * im) * lorentz;
    const twoTheta = 2 * theta * DEG;

    // The Miller-Bravais i index is exactly zero (not -0) when h == k == 0.
    const bIndex = -h - k;
    const hkl = hex ? [h, k, bIndex === 0 ? 0 : bIndex, l] : [h, k, l];

    if (twoTheta - previousTwoTheta < TWO_THETA_TOL) {
      const peak = peaks[peaks.length - 1];
      peak.intensity += intensity;
      peak.hkls.push(hkl);
    } else {
      peaks.push({ intensity, hkls: [hkl], twoTheta, d: 1 / pt.g });
    }

    previousTwoTheta = twoTheta;
  }

  let maxIntensity = 0;

  for (const peak of peaks) {
    if (peak.intensity > maxIntensity) {
      maxIntensity = peak.intensity;
    }
  }

  const twoTheta: number[] = [];
  const intensities: number[] = [];
  const hkls: MillerFamily[][] = [];
  const dSpacings: number[] = [];

  for (const peak of peaks) {
    if ((peak.intensity / maxIntensity) * 100 > SCALED_INTENSITY_TOL) {
      twoTheta.push(peak.twoTheta);
      intensities.push(peak.intensity);
      hkls.push(getUniqueFamilies(peak.hkls));
      dSpacings.push(peak.d);
    }
  }

  if (scaled && intensities.length > 0) {
    let max = 0;

    for (const v of intensities) {
      if (v > max) {
        max = v;
      }
    }

    for (let i = 0; i < intensities.length; i++) {
      intensities[i] = (intensities[i] / max) * 100;
    }
  }

  return { twoTheta, intensities, hkls, dSpacings };
}
