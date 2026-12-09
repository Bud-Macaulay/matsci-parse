import { Structure } from "../../../structure";
import { scatterers, type DisorderedStructure } from "../../../disordered";
import {
  getNeutronScatteringLength,
  getNeutronScatteringLengthImaginary,
} from "../../../../data/periodictable/neutronScattering";
import { MillerFamily } from "../uniqueFamilies";
import { PowderSite, powderPattern } from "../powder";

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

/** The scatterers of a structure as powder sites, one species per symbol, with each species'
 * complex scattering length (fm) and Debye-Waller factor. */
function expandSites(
  structure: Structure | DisorderedStructure,
  debyeWallerFactors: Readonly<Record<string, number>>,
  complex: boolean,
) {
  const symbols: string[] = [];
  const species: { length: number; lengthImaginary: number; dw: number }[] = [];

  const sites: PowderSite[] = scatterers(structure).map((site) => {
    const symbol = site.symbol;
    let index = symbols.indexOf(symbol);

    if (index === -1) {
      const length = getNeutronScatteringLength(symbol);

      if (length === undefined) {
        throw new Error(
          `Unable to calculate ND pattern as there is no scattering coefficients for ${symbol}.`,
        );
      }

      index = symbols.push(symbol) - 1;
      species.push({
        length,
        lengthImaginary: complex ? getNeutronScatteringLengthImaginary(symbol) : 0,
        dw: debyeWallerFactors[symbol] ?? 0,
      });
    }

    return { species: index, occupancy: site.occupancy, frac: site.frac };
  });

  return { sites, species };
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
  const { sites, species } = expandSites(
    structure,
    options?.debyeWallerFactors ?? {},
    options?.complexScatteringLengths ?? true,
  );

  return powderPattern({
    lattice: structure.lattice,
    sites,
    speciesCount: species.length,
    // (b' + i b'') e^(-B s^2)
    amplitudes: (s2, re, im) => {
      for (let e = 0; e < species.length; e++) {
        const { length, lengthImaginary, dw } = species[e];
        const damping = Math.exp(-dw * s2);
        re[e] = length * damping;
        im[e] = lengthImaginary * damping;
      }
    },
    // absorbers break Friedel's law in non-centrosymmetric cells, so then the whole sphere is needed
    real: species.every((s) => s.lengthImaginary === 0),
    polarized: false,
    wavelength: options?.wavelength ?? 1.54184,
    twoThetaRange: options?.twoThetaRange === undefined ? [0, 90] : options.twoThetaRange,
    scaled: options?.scaled ?? true,
  });
}
