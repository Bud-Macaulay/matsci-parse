import { createLattice } from "@/core/lattice/lattice";
import { volume } from "@/core/lattice/volume";
import { fractional } from "@/core/site/fractional";
import type { Structure } from "@/core/structure/structure";
import { getNeighborList } from "@/core/structure/operations/neighbors";

/** Lennard-Jones parameters: well depth ε (eV), σ (Å), cutoff rc (Å). */
export interface LJ {
  epsilon: number;
  sigma: number;
  rc: number;
}

export const ARGON_LIKE: LJ = { epsilon: 0.1, sigma: 2.5, rc: 2.5 * 2.5 };

/** fcc lattice constant at the LJ nearest-neighbour minimum 2^(1/6)·σ. */
export const FCC_A = 2 ** (1 / 6) * ARGON_LIKE.sigma * Math.SQRT2;

export interface Calc {
  energy: number;
  forces: Float64Array;
  /** (1/V)·∂E/∂ε, eV/Å³ (positive = tensile, the optimizers' convention). */
  stress: Float64Array;
}

/** φ(r) and φ'(r) of the plain 12-6 potential. */
function lennardJones(lj: LJ, r: number): [number, number] {
  const sr6 = (lj.sigma / r) ** 6;
  return [4 * lj.epsilon * (sr6 * sr6 - sr6), (-24 * lj.epsilon * (2 * sr6 * sr6 - sr6)) / r];
}

/**
 * Shifted-force Lennard-Jones: φ(r) − φ(rc) − (r − rc)·φ'(rc) for r < rc.
 * Energy and force both vanish at the cutoff, so the energy is exactly
 * consistent with the forces (line searches rely on that) without jumps.
 *
 * Runs over matsci-parse's neighbour list, which lists both directions of
 * each pair: each entry adds the full force on atom i, and half its
 * energy and stress.
 */
export function ljCalc(s: Structure, lj: LJ = ARGON_LIKE): Calc {
  const n = s.sites.length;
  const B = s.lattice.basis.data;
  const V = volume(s.lattice);
  const [phiC, dphiC] = lennardJones(lj, lj.rc);
  const forces = new Float64Array(3 * n);
  const stress = new Float64Array(9);
  let energy = 0;

  const neighbours = getNeighborList(s, { cutoff: lj.rc });
  const rij = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const fi = s.sites[i].frac;
    for (const nb of neighbours[i]) {
      const fj = s.sites[nb.index].frac;
      const df = [0, 1, 2].map((d) => fj[d] + nb.image[d] - fi[d]);
      for (let d = 0; d < 3; d++) rij[d] = df[0] * B[d] + df[1] * B[3 + d] + df[2] * B[6 + d];
      const r = Math.hypot(rij[0], rij[1], rij[2]);
      if (r >= lj.rc) continue;

      const [phi, dphi] = lennardJones(lj, r);
      energy += 0.5 * (phi - phiC - (r - lj.rc) * dphiC);
      const dEdrOverR = (dphi - dphiC) / r;
      for (let a = 0; a < 3; a++) {
        forces[3 * i + a] += dEdrOverR * rij[a];
        for (let b = 0; b < 3; b++) stress[3 * a + b] += (0.5 * dEdrOverR * rij[a] * rij[b]) / V;
      }
    }
  }
  return { energy, forces, stress };
}

/** Seeded uniform RNG on [0, 1) (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Random displacements, uniform in [−amp, amp] per component. */
export function rattle(seed: number, amp: number): () => number[] {
  const r = rng(seed);
  return () => [0, 1, 2].map(() => (2 * r() - 1) * amp);
}

/** Argon-like atoms at Cartesian positions in the cell with rows `basis`. */
function structureFromCartesian(basis: number[], positions: number[][]): Structure {
  const lattice = createLattice(basis);
  return {
    lattice,
    sites: positions.map((x) => ({
      species: { symbol: "Ar" },
      frac: fractional(lattice, new Float64Array(x)),
    })) as never,
  };
}

/** fcc supercell of nx·ny·nz conventional cells. Each atom is displaced by
 * `disp(x)` (x its ideal position); then cell and atoms are strained
 * together, x → (I + ε)·x, with ε the row-major `strain`. */
export function fcc(
  nx: number,
  ny: number,
  nz: number,
  opts: { strain?: number[]; disp?: (x: number[]) => number[] } = {},
): Structure {
  const a = FCC_A;
  const motif = [[0, 0, 0], [0.5, 0.5, 0], [0.5, 0, 0.5], [0, 0.5, 0.5]];
  const positions: number[][] = [];
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++)
      for (let k = 0; k < nz; k++)
        for (const m of motif) {
          const x = [(i + m[0]) * a, (j + m[1]) * a, (k + m[2]) * a];
          const dx = opts.disp ? opts.disp(x) : [0, 0, 0];
          positions.push([x[0] + dx[0], x[1] + dx[1], x[2] + dx[2]]);
        }

  const e = opts.strain ?? [0, 0, 0, 0, 0, 0, 0, 0, 0];
  const deform = (v: number[]) =>
    [0, 1, 2].map((r) => v[r] + e[3 * r] * v[0] + e[3 * r + 1] * v[1] + e[3 * r + 2] * v[2]);
  const rows = [[nx * a, 0, 0], [0, ny * a, 0], [0, 0, nz * a]];
  return structureFromCartesian(rows.flatMap(deform), positions.map(deform));
}

/** A random LJ cluster: n atoms in a sphere at about fcc density, no two
 * closer than 0.8σ, centred in a cubic box with more than rc of vacuum. */
export function cluster(n: number, seed: number, lj: LJ = ARGON_LIKE): Structure {
  const r = rng(seed);
  const R = lj.sigma * 0.6 * Math.cbrt(n);
  const points: number[][] = [];
  while (points.length < n) {
    const p = [0, 1, 2].map(() => (2 * r() - 1) * R);
    if (Math.hypot(p[0], p[1], p[2]) > R) continue;
    if (points.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 0.8 * lj.sigma)) continue;
    points.push(p);
  }
  const L = 2 * R + 2 * lj.rc + 2;
  return structureFromCartesian([L, 0, 0, 0, L, 0, 0, 0, L], points.map((p) => p.map((v) => v + L / 2)));
}
