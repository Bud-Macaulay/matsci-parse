/**
 * Physical constants: CODATA 2022 (https://physics.nist.gov/cuu/Constants/), the library's one
 * source for them. Unit tables (energy, length, frequency, pressure) and every file format that
 * converts units derive their factors from here, so they agree with each other to the last digit.
 *
 * Since the 2019 SI redefinition e, h, c, k_B and N_A are exact; the rest are measured. Derived
 * factors are computed from these, not typed in.
 */

/** CODATA 2022 constants in SI units. */
export const CODATA_2022 = {
  /** Elementary charge (C), exact. */
  elementaryCharge: 1.602176634e-19,
  /** Planck constant (J s), exact. */
  planck: 6.62607015e-34,
  /** Speed of light in vacuum (m/s), exact. */
  speedOfLight: 299792458,
  /** Boltzmann constant (J/K), exact. */
  boltzmann: 1.380649e-23,
  /** Avogadro constant (1/mol), exact. */
  avogadro: 6.02214076e23,
  /** Bohr radius (m). */
  bohrRadius: 5.29177210544e-11,
  /** Hartree energy (eV). */
  hartreeInEV: 27.211386245981,
  /** Vacuum electric permittivity (F/m). */
  vacuumPermittivity: 8.8541878188e-12,
  /** Electron mass (kg). */
  electronMass: 9.1093837139e-31,
  /** Atomic mass constant (kg). */
  atomicMassConstant: 1.66053906892e-27,
} as const;

const C = CODATA_2022;

/** Å per bohr. */
export const BOHR_TO_ANGSTROM = C.bohrRadius * 1e10;
/** eV per hartree. */
export const HARTREE_TO_EV = C.hartreeInEV;
/** eV per rydberg (exactly half a hartree, so Ha ↔ Ry stays exactly 2). */
export const RYDBERG_TO_EV = C.hartreeInEV / 2;
/** cm⁻¹ per eV (E = h c ν̃). */
export const EV_TO_CM1 = C.elementaryCharge / (C.planck * C.speedOfLight * 100);
/** cm⁻¹ per THz. */
export const THZ_TO_CM1 = 1e12 / (C.speedOfLight * 100);
/** eV per kJ/mol. */
export const KJ_PER_MOL_TO_EV = 1000 / (C.avogadro * C.elementaryCharge);
/** eV per kcal/mol (thermochemical calorie, 4.184 J). */
export const KCAL_PER_MOL_TO_EV = 4184 / (C.avogadro * C.elementaryCharge);
/** GPa per eV/Å³. */
export const EV_PER_A3_TO_GPA = C.elementaryCharge * 1e21;
/** e²/(4π ε₀) in eV·Å: the Coulomb energy of two unit charges 1 Å apart. */
export const COULOMB_EV_ANGSTROM =
  (1e10 * C.elementaryCharge) / (4 * Math.PI * C.vacuumPermittivity);
/** Boltzmann constant in eV/K. */
export const BOLTZMANN_EV = C.boltzmann / C.elementaryCharge;
