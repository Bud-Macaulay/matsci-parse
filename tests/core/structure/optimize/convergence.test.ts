import { describe, it, expect } from "vitest";
import { applyStrain } from "@/core/structure/operations/applyStrain";
import { createMatrix } from "@/core/matrix/matrix";
import { volume } from "@/core/lattice/volume";
import { cartesian } from "@/core/site/cartesian";
import { fractional } from "@/core/site/fractional";
import type { Structure } from "@/core/structure/structure";
import type { Optimizer, OptimizerOptions } from "@/core/structure/optimize/common";
import { createFIRE } from "@/core/structure/optimize/fire";
import { createLBFGS } from "@/core/structure/optimize/lbfgs";
import { createCG } from "@/core/structure/optimize/cg";
import { expPreconditioner, nearestNeighbourDistance } from "@/core/structure/optimize/precon";
import { cluster, fcc, FCC_A, ljCalc, rattle, rng } from "../../../helpers/lj";

/**
 * Relaxation on Lennard-Jones systems: regression tests, plus a benchmark
 * of force calls to converge and of the optimizer's own time per step.
 * `RELAX_TABLE=1 npx vitest run convergence` prints the benchmark tables
 * (skipped otherwise: it takes about two minutes).
 */

interface Case {
  name: string;
  make: () => Structure;
  /** Relax the cell too (pass the stress). */
  cell: boolean;
}

const SHEAR = [0.04, 0.03, 0, 0.03, -0.02, 0, 0, 0, 0.05];

const SEEDS = [7, 8, 9];
const CASES: Case[] = [
  ...SEEDS.map((k) => ({ name: `cluster 38 #${k}`, make: () => cluster(38, k), cell: false })),
  ...SEEDS.map((k) => ({ name: `fcc 108 rattled #${k}`, make: () => fcc(3, 3, 3, { disp: rattle(k, 0.25) }), cell: false })),
  ...SEEDS.map((k) => ({
    name: `fcc 32 cell+pos #${k}`,
    make: () => fcc(2, 2, 2, { disp: rattle(k, 0.15), strain: SHEAR }),
    cell: true,
  })),
  // Long-wavelength displacements: soft modes, ill-conditioned (where the
  // preconditioner pays off).
  {
    name: "fcc 2x2x12 long wave",
    make: () => fcc(2, 2, 12, { disp: (x) => [0.6 * Math.sin((2 * Math.PI * x[2]) / (12 * FCC_A)), 0, 0] }),
    cell: false,
  },
  {
    name: "fcc 2x2x32 long wave",
    make: () => {
      const jitter = rattle(5, 0.05);
      return fcc(2, 2, 32, {
        disp: (x) => {
          const r = jitter();
          return [Math.sin((2 * Math.PI * x[2]) / (32 * FCC_A)) + r[0], r[1], r[2]];
        },
      });
    },
    cell: false,
  },
];

const FMAX = 1e-3;
const SMAX = 1e-5;
const BUDGET = 3000;

type Factory = (o: OptimizerOptions) => Optimizer;

/** Relax until converged or BUDGET force calls; time step() alone. */
function relax(c: Case, create: Factory, useEnergy: boolean) {
  const opt = create({ fmax: FMAX, smax: SMAX });
  let s = c.make();
  let calls = 0;
  let converged = false;
  let energy = NaN;
  let stepMs = 0;
  while (!converged && calls < BUDGET) {
    const r = ljCalc(s);
    calls++;
    energy = r.energy;
    const t0 = performance.now();
    const out = opt.step(s, r.forces, c.cell ? r.stress : undefined, useEnergy ? r.energy : undefined);
    stepMs += performance.now() - t0;
    converged = out.converged;
    s = out.structure;
  }
  return { calls, converged, energy, msPerStep: stepMs / calls };
}

const METHODS: Record<string, Factory> = {
  FIRE: createFIRE,
  LBFGS: createLBFGS,
  "P-LBFGS": (o) => createLBFGS({ ...o, precon: "exp" }),
  CG: createCG,
};

describe("LJ calculator", () => {
  it("forces and stress match finite differences of the energy", () => {
    const s = fcc(2, 2, 2, { disp: rattle(3, 0.2), strain: [0.02, 0.01, 0, 0.01, -0.01, 0, 0, 0, 0.03] });
    const { forces, stress } = ljCalc(s);
    const h = 1e-5;

    // Force on atom 3 along y: −dE/dy.
    const moved = (dy: number): Structure => {
      const sites = s.sites.map((site, i) => {
        if (i !== 3) return site;
        const x = cartesian(s.lattice, site);
        x[1] += dy;
        return { ...site, frac: fractional(s.lattice, x) };
      });
      return { ...s, sites };
    };
    const fd = -(ljCalc(moved(h)).energy - ljCalc(moved(-h)).energy) / (2 * h);
    expect(forces[3 * 3 + 1]).toBeCloseTo(fd, 6);

    // Stress: (1/V)·dE/dε for a few symmetric strains.
    const V = volume(s.lattice);
    for (const [a, b] of [[0, 0], [0, 1], [2, 2]]) {
      const strained = (e: number) => {
        const eps = new Float64Array(9);
        eps[3 * a + b] += e / 2;
        eps[3 * b + a] += e / 2;
        return applyStrain(s, createMatrix(3, 3, eps));
      };
      const dE = (ljCalc(strained(h)).energy - ljCalc(strained(-h)).energy) / (2 * h);
      expect(stress[3 * a + b]).toBeCloseTo(dE / V, 8);
    }
  });
});

describe("Exp preconditioner", () => {
  it("solve inverts apply; cell coordinates pass through", () => {
    const s = fcc(2, 2, 3, { disp: rattle(4, 0.1) });
    const rNN = nearestNeighbourDistance(s)!;
    expect(rNN).toBeGreaterThan(2.5);
    expect(rNN).toBeLessThan(FCC_A / Math.SQRT2);
    const P = expPreconditioner(s, rNN);
    const r = rng(11);
    const x = Float64Array.from({ length: 3 * s.sites.length + 9 }, () => r() - 0.5);
    const back = P.solve(P.apply(x));
    for (let i = 0; i < x.length; i++) expect(back[i]).toBeCloseTo(x[i], 5);
    const y = P.apply(x);
    for (let i = 3 * s.sites.length; i < x.length; i++) expect(y[i]).toBe(x[i]);
  });
});

describe("energy-aware optimizers converge within budget", () => {
  const cellCase = CASES.find((c) => c.name === "fcc 32 cell+pos #7")!;
  const budgets: [string, Factory, number][] = [
    ["FIRE", createFIRE, 150],
    ["LBFGS", createLBFGS, 60],
    ["P-LBFGS", (o) => createLBFGS({ ...o, precon: "exp" }), 60],
    ["CG", createCG, 120],
  ];
  for (const [name, create, budget] of budgets) {
    it(`${name}+E, cell + positions`, () => {
      const r = relax(cellCase, create, true);
      expect(r.converged).toBe(true);
      expect(r.calls).toBeLessThanOrEqual(budget);
    });
  }
  it("LBFGS+E on a random cluster (force-only L-BFGS needs >1000 calls)", () => {
    const r = relax(CASES[0], createLBFGS, true);
    expect(r.calls).toBeLessThanOrEqual(200);
  });
});

describe.runIf(process.env.RELAX_TABLE)("relaxation benchmark", () => {
  // Per case and method: force calls to converge (✗: not within BUDGET),
  // and the optimizer's own ms per step() (calculator excluded).
  const rows: Record<string, Record<string, number | string>> = {};
  const times: Record<string, Record<string, number | string>> = {};
  for (const c of CASES) {
    for (const [name, create] of Object.entries(METHODS)) {
      for (const useEnergy of [false, true]) {
        const label = `${name}${useEnergy ? "+E" : ""}`;
        it(`${c.name}: ${label}`, () => {
          const r = relax(c, create, useEnergy);
          (rows[c.name] ??= {})[label] = r.converged ? r.calls : `✗`;
          (times[c.name] ??= {})[label] = r.msPerStep.toFixed(3);
          expect(Number.isFinite(r.energy)).toBe(true);
        }, 120_000);
      }
    }
  }
  it("table", () => {
    const columns = Object.keys(Object.values(rows)[0] ?? {});
    const width = Math.max(...Object.keys(rows).map((k) => k.length));
    const line = (label: string, cells: string[]) =>
      label.padEnd(width) + cells.map((c) => c.padStart(10)).join("") + "\n";
    const table = (title: string, data: typeof rows) =>
      `\n${title}\n` +
      line("", columns) +
      Object.entries(data)
        .map(([name, row]) => line(name, columns.map((c) => String(row[c]))))
        .join("");
    process.stdout.write(
      table("force calls to converge", rows) + table("optimizer ms per step (calculator excluded)", times),
    );
  });
});
