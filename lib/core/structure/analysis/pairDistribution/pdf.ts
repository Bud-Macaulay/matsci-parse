import type { Structure } from "../../structure";
import { assertOrdered } from "../../disordered";
import { volume } from "../../properties/volume";
import { realTranslations, wrappedOffset } from "../latticeSums";
import { SymbolToAtomicNumber } from "../../../data/periodictable/atomicData";
import { getNeutronScatteringLength } from "../../../data/periodictable/neutronScattering";

/** Options for {@link calculatePdf}. */
export interface PdfOptions {
  /** First grid point, in angstroms. Defaults to 0. */
  rMin?: number;
  /** End of the grid (exclusive), in angstroms. Defaults to 10. */
  rMax?: number;
  /** Grid step, in angstroms. Defaults to 0.01. */
  rStep?: number;
  /** Isotropic displacement U_iso in A^2: one value, or one per element
   * symbol. Sets the Gaussian width of each pair, sigma^2 = U_i + U_j.
   * Defaults to 0.005. */
  uiso?: number | Readonly<Record<string, number>>;
  /** Pair weights: "xray" (electron counts Z) or "neutron" (coherent
   * scattering lengths). Defaults to "xray". */
  radiation?: "xray" | "neutron";
  /** Instrumental damping: G(r) is multiplied by exp(-(qDamp r)^2 / 2).
   * Defaults to 0. */
  qDamp?: number;
}

/** A reduced pair distribution function. */
export interface Pdf {
  /** Grid, in angstroms. */
  r: number[];
  /** G(r), in A^-2. */
  g: number[];
}

/** Gaussians are summed out to this many widths (e^-18 ~ 1.5e-8 of the peak). */
const TAIL = 6;

/**
 * Reduced pair distribution function G(r) of a periodic structure, in the
 * convention of diffpy-cmi's `PDFCalculator` (bulk, no Q-termination):
 *
 *   G(r) = 1/(N <f>^2) sum_i sum_(j != i) f_i f_j / r_ij  N(r; r_ij, s_ij)  -  4 pi rho0 r,
 *
 * summed over all periodic images j of the N atoms, with N(r; r_ij, s_ij) a
 * unit-area Gaussian of width s_ij^2 = U_i + U_j, weights f the electron
 * counts (X-rays, f(Q=0)) or coherent neutron scattering lengths, <f> their
 * mean and rho0 = N/V the number density. `qDamp` multiplies G by the
 * instrumental envelope exp(-(qDamp r)^2 / 2). Pair distances that agree
 * within 1e-9 A share one Gaussian.
 *
 * @param structure - Ordered periodic structure (angstroms).
 * @param options - Grid, displacements, radiation and damping.
 * @returns The grid and G(r).
 * @api
 */
export function calculatePdf(structure: Structure, options: PdfOptions = {}): Pdf {
  assertOrdered(structure, "calculatePdf");
  const rMin = options.rMin ?? 0;
  const rMax = options.rMax ?? 10;
  const rStep = options.rStep ?? 0.01;
  const qDamp = options.qDamp ?? 0;
  const radiation = options.radiation ?? "xray";
  if (!(rMin >= 0 && rMax > rMin && rStep > 0 && Number.isFinite(rMax))) {
    throw new Error("calculatePdf: need 0 <= rMin < rMax and rStep > 0");
  }
  if (!(qDamp >= 0)) throw new Error("calculatePdf: qDamp must be >= 0");

  const sites = structure.sites;
  const n = sites.length;
  const symbols = sites.map((s) => s.species.symbol);

  const weightOf = (symbol: string): number => {
    const w =
      radiation === "neutron"
        ? getNeutronScatteringLength(symbol)
        : SymbolToAtomicNumber.get(symbol);
    if (w === undefined) {
      throw new Error(`calculatePdf: no ${radiation} scattering weight for ${symbol}`);
    }
    return w;
  };
  const uisoOf = (symbol: string): number => {
    const u = typeof options.uiso === "number" ? options.uiso : (options.uiso?.[symbol] ?? 0.005);
    if (!(u > 0)) throw new Error(`calculatePdf: uiso of ${symbol} must be positive`);
    return u;
  };
  const f = symbols.map(weightOf);
  const U = symbols.map(uisoOf);
  let fMean = 0;
  for (const w of f) fMean += w / n;
  if (fMean === 0) throw new Error("calculatePdf: the mean scattering weight is zero");

  // grid rMin, rMin + rStep, ... below rMax
  const nr = Math.ceil((rMax - rMin) / rStep - 1e-9);
  const r = Array.from({ length: nr }, (_, k) => rMin + k * rStep);
  const R = new Float64Array(nr);

  // Every pair whose Gaussian reaches the grid, merged by (width, distance):
  // symmetry-equivalent pairs share one Gaussian. Distances closer than
  // 1e-9 A are merged.
  let uMax = 0;
  for (const u of U) uMax = Math.max(uMax, u);
  const reach = TAIL * Math.sqrt(2 * uMax);
  const cutoff = rMax + reach;
  const cutoff2 = cutoff * cutoff;
  const tr = realTranslations(structure, cutoff, "calculatePdf");
  const B = structure.lattice.basis.data;
  const off = new Float64Array(3);
  const widths = new Map<number, Map<number, number>>(); // s -> round(d * 1e9) -> sum f_i f_j
  // Each unordered pair once (i < j stands for both orders, hence the 2), its
  // images nearest first, stopping once no image can be within the cutoff.
  for (let i = 0; i < n; i++) {
    for (let j = i; j < n; j++) {
      const s = Math.sqrt(U[i] + U[j]);
      const w = (i === j ? 1 : 2) * f[i] * f[j];
      let pairs = widths.get(s);
      if (pairs === undefined) widths.set(s, (pairs = new Map()));
      wrappedOffset(sites[i].frac, sites[j].frac, B, off);
      const tStop = cutoff + Math.hypot(off[0], off[1], off[2]) + 1e-9;
      for (let t = 0; t < tr.nT && tr.tLen[t] <= tStop; t++) {
        const x = off[0] + tr.T[3 * t];
        const y = off[1] + tr.T[3 * t + 1];
        const z = off[2] + tr.T[3 * t + 2];
        const d2 = x * x + y * y + z * z;
        if (!(d2 > 0) || d2 > cutoff2) continue; // squared test first: most images are beyond
        const d = Math.sqrt(d2);
        const key = Math.round(d * 1e9);
        pairs.set(key, (pairs.get(key) ?? 0) + w);
      }
    }
  }

  // Each Gaussian on the uniform grid by recurrence, without exp per point:
  // with x_k = (r_k - d)/s and D = rStep/s, e^(-x_(k+1)^2/2) = e^(-x_k^2/2) q_k,
  // q_k = e^(-x_k D - D^2/2), and q_(k+1) = q_k e^(-D^2).
  const norm = 1 / (n * fMean * fMean);
  for (const [s, pairs] of widths) {
    const D = rStep / s;
    const ratio = Math.exp(-D * D);
    for (const [key, weight] of pairs) {
      const d = key / 1e9;
      const amp = (norm * weight) / (d * s * Math.sqrt(2 * Math.PI));
      const kLo = Math.max(0, Math.ceil((d - TAIL * s - rMin) / rStep));
      const kHi = Math.min(nr - 1, Math.floor((d + TAIL * s - rMin) / rStep));
      if (kLo > kHi) continue;
      const x0 = (r[kLo] - d) / s;
      let value = amp * Math.exp(-0.5 * x0 * x0);
      let q = Math.exp(-x0 * D - 0.5 * D * D);
      for (let k = kLo; k <= kHi; k++) {
        R[k] += value;
        value *= q;
        q *= ratio;
      }
    }
  }

  const rho0 = n / volume(structure);
  const g = r.map((rk, k) => {
    const G = R[k] - 4 * Math.PI * rho0 * rk;
    return qDamp > 0 ? G * Math.exp(-0.5 * (qDamp * rk) ** 2) : G;
  });
  return { r, g };
}
