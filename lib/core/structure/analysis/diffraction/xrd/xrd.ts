import { Structure } from "../../../structure";
import { scatterers, type DisorderedStructure } from "../../../disordered";
import { SymbolToAtomicNumber } from "../../../../data/periodictable/atomicData";
import { getXrayScatteringParams } from "../../../../data/periodictable/xrayScattering";
import { MillerFamily } from "../uniqueFamilies";
import { resolveWavelength } from "./wavelengths";
import { PowderSite, powderPattern } from "../powder";

/** Prefactor in the Waasmaier-Kirfel scattering factor formula. */
const SCATTERING_PREFACTOR = 41.78214;

/** Options for {@link calculateXrdPattern}. */
export interface XrdOptions {
  /** Anode/filter key (e.g. "CuKa") or wavelength in angstroms. Defaults to "CuKa". */
  wavelength?: string | number;
  /** Two-theta range in degrees. Defaults to [0, 90]. Null uses the full limiting sphere. */
  twoThetaRange?: readonly [number, number] | null;
  /** Scale the maximum peak to 100. Defaults to true. */
  scaled?: boolean;
  /** Debye-Waller factors keyed by element symbol. Defaults to {}. */
  debyeWallerFactors?: Readonly<Record<string, number>>;
}

/** A calculated X-ray powder diffraction pattern. */
export interface XrdPattern {
  /** Two-theta peak positions in degrees. */
  twoTheta: number[];
  /** Peak intensities (scaled to max 100 when requested). */
  intensities: number[];
  /** Unique Miller-index families contributing to each peak. */
  hkls: MillerFamily[][];
  /** Interplanar spacings in angstroms for each peak. */
  dSpacings: number[];
}

/** The scatterers of a structure as powder sites, one species per element symbol, with each
 * species' form-factor coefficients, atomic number and Debye-Waller factor. */
function expandSites(structure: Structure | DisorderedStructure, debyeWallerFactors: Readonly<Record<string, number>>) {
  const symbols: string[] = [];
  const species: { z: number; coeffs: ReadonlyArray<readonly [number, number]>; dw: number }[] = [];

  const sites: PowderSite[] = scatterers(structure).map((site) => {
    const symbol = site.symbol;
    let index = symbols.indexOf(symbol);

    if (index === -1) {
      const coeffs = getXrayScatteringParams(symbol);

      if (coeffs === undefined) {
        throw new Error(
          `Unable to calculate XRD pattern as there is no scattering coefficients for ${symbol}.`,
        );
      }

      const z = SymbolToAtomicNumber.get(symbol);

      if (z === undefined) {
        throw new Error(`Unable to calculate XRD pattern as there is no atomic number for ${symbol}.`);
      }

      index = symbols.push(symbol) - 1;
      species.push({ z, coeffs, dw: debyeWallerFactors[symbol] ?? 0 });
    }

    return { species: index, occupancy: site.occupancy, frac: site.frac };
  });

  return { sites, species };
}

/** Compute the X-ray powder diffraction pattern of a crystal structure.
 *
 * Ports pymatgen's XRDCalculator formalism (De Graef & McHenry, ch. 11-12):
 * reciprocal points within the limiting sphere 2/lambda, Bragg condition,
 * Waasmaier-Kirfel atomic scattering factors, structure-factor intensities
 * with Lorentz-polarization correction, and peak merging. Symmetry
 * refinement (pymatgen's symprec) is not applied; pass a refined structure
 * if needed.
 *
 * @param structure - Crystal structure with lattice basis rows in angstroms.
 * @param options - Wavelength, range, scaling, Debye-Waller factors.
 * @returns Two-theta positions, intensities, Miller families, d-spacings.
 * @api
 */
export function calculateXrdPattern(structure: Structure | DisorderedStructure, options?: XrdOptions): XrdPattern {
  const { sites, species } = expandSites(structure, options?.debyeWallerFactors ?? {});

  return powderPattern({
    lattice: structure.lattice,
    sites,
    speciesCount: species.length,
    // f(s) = Z - 41.78214 s^2 sum_i a_i e^(-b_i s^2), damped by e^(-B s^2); real
    amplitudes: (s2, re) => {
      for (let e = 0; e < species.length; e++) {
        const { z, coeffs, dw } = species[e];
        let gauss = 0;

        for (let c = 0; c < coeffs.length; c++) {
          gauss += coeffs[c][0] * Math.exp(-coeffs[c][1] * s2);
        }

        re[e] = (z - SCATTERING_PREFACTOR * s2 * gauss) * Math.exp(-dw * s2);
      }
    },
    real: true,
    polarized: true,
    wavelength: resolveWavelength(options?.wavelength ?? "CuKa"),
    twoThetaRange: options?.twoThetaRange === undefined ? [0, 90] : options.twoThetaRange,
    scaled: options?.scaled ?? true,
  });
}
