import { describe, it, expect } from "vitest";
import {
  pointGroup,
  structurePointGroup,
} from "@/core/structure/operations/symmetry/pointGroup";
import { createLattice } from "@/core/lattice/lattice";
import { createSite } from "@/core/site/site";

type Atom = [string, number, number, number];
type V = [number, number, number];

const PHI = (1 + Math.sqrt(5)) / 2;

/** All even (cyclic) permutations of (a, b, c), with every sign combination. */
function evenPermutations(a: number, b: number, c: number): V[] {
  const out: V[] = [];
  for (const [x, y, z] of [
    [a, b, c],
    [b, c, a],
    [c, a, b],
  ])
    for (const sx of x ? [1, -1] : [1])
      for (const sy of y ? [1, -1] : [1])
        for (const sz of z ? [1, -1] : [1]) out.push([sx * x, sy * y, sz * z]);
  return out;
}
const ring = (label: string, n: number, r: number, z = 0, phase = 0): Atom[] =>
  Array.from({ length: n }, (_, k) => {
    const t = phase + (2 * Math.PI * k) / n;
    return [label, r * Math.cos(t), r * Math.sin(t), z];
  });

/** The 24 rotations of the cube: signed permutation matrices with det +1,
 * as functions on points. T is the 12 that permute the axes cyclically. */
const ROTATIONS_O: ((p: V) => V)[] = [];
const ROTATIONS_T: ((p: V) => V)[] = [];
for (const [perm, parity] of [
  [[0, 1, 2], 1],
  [[1, 2, 0], 1],
  [[2, 0, 1], 1],
  [[1, 0, 2], -1],
  [[0, 2, 1], -1],
  [[2, 1, 0], -1],
] as const)
  for (const sx of [1, -1])
    for (const sy of [1, -1])
      for (const sz of [1, -1]) {
        if (parity * sx * sy * sz < 0) continue;
        const R = (p: V): V => [
          sx * p[perm[0]],
          sy * p[perm[1]],
          sz * p[perm[2]],
        ];
        ROTATIONS_O.push(R);
        if (parity > 0) ROTATIONS_T.push(R);
      }
const orbit = (group: ((p: V) => V)[], p: V): V[] => group.map((R) => R(p));

const MOLECULES: Record<
  string,
  { atoms: Atom[]; group: string; order: number }
> = {
  water: {
    atoms: [
      ["O", 0, 0, 0.12],
      ["H", 0, 0.76, -0.47],
      ["H", 0, -0.76, -0.47],
    ],
    group: "C2v",
    order: 4,
  },
  ammonia: {
    atoms: [["N", 0, 0, 0.1], ...ring("H", 3, 0.94, -0.27)],
    group: "C3v",
    order: 6,
  },
  methane: {
    atoms: [
      ["C", 0, 0, 0],
      ["H", 0.63, 0.63, 0.63],
      ["H", -0.63, -0.63, 0.63],
      ["H", -0.63, 0.63, -0.63],
      ["H", 0.63, -0.63, -0.63],
    ],
    group: "Td",
    order: 24,
  },
  benzene: {
    atoms: [...ring("C", 6, 1.39), ...ring("H", 6, 2.48)],
    group: "D6h",
    order: 24,
  },
  "ethane (staggered)": {
    atoms: [
      ["C", 0, 0, 0.77],
      ["C", 0, 0, -0.77],
      ...ring("H", 3, 1.02, 1.16),
      ...ring("H", 3, 1.02, -1.16, Math.PI / 3),
    ],
    group: "D3d",
    order: 12,
  },
  "ethane (eclipsed)": {
    atoms: [
      ["C", 0, 0, 0.77],
      ["C", 0, 0, -0.77],
      ...ring("H", 3, 1.02, 1.16),
      ...ring("H", 3, 1.02, -1.16),
    ],
    group: "D3h",
    order: 12,
  },
  ethylene: {
    atoms: [
      ["C", 0.67, 0, 0],
      ["C", -0.67, 0, 0],
      ["H", 1.23, 0.92, 0],
      ["H", 1.23, -0.92, 0],
      ["H", -1.23, 0.92, 0],
      ["H", -1.23, -0.92, 0],
    ],
    group: "D2h",
    order: 8,
  },
  allene: {
    atoms: [
      ["C", 0, 0, 0],
      ["C", 0, 0, 1.31],
      ["C", 0, 0, -1.31],
      ["H", 0.93, 0, 1.87],
      ["H", -0.93, 0, 1.87],
      ["H", 0, 0.93, -1.87],
      ["H", 0, -0.93, -1.87],
    ],
    group: "D2d",
    order: 8,
  },
  "trans-dichloroethene": {
    atoms: [
      ["C", 0.67, 0, 0],
      ["C", -0.67, 0, 0],
      ["Cl", 1.5, 1.4, 0],
      ["Cl", -1.5, -1.4, 0],
      ["H", 1.2, -0.9, 0],
      ["H", -1.2, 0.9, 0],
    ],
    group: "C2h",
    order: 4,
  },
  "hydrogen peroxide": {
    // O–O 1.45 Å, O–H 0.97 Å, ∠OOH 100°, dihedral 111.5°; C2 along y.
    atoms: [
      ["O", 0.725, 0, 0],
      ["O", -0.725, 0, 0],
      ["H", 0.893, 0.537, 0.789],
      ["H", -0.893, 0.537, -0.789],
    ],
    group: "C2",
    order: 2,
  },
  CHFClBr: {
    atoms: [
      ["C", 0, 0, 0],
      ["H", 0.6, 0.6, 0.6],
      ["F", -0.8, -0.8, 0.8],
      ["Cl", -1, 1, -1],
      ["Br", 1.1, -1.1, -1.1],
    ],
    group: "C1",
    order: 1,
  },
  HOCl: {
    atoms: [
      ["O", 0, 0, 0],
      ["H", 0.96, 0, 0],
      ["Cl", -0.4, 1.6, 0],
    ],
    group: "Cs",
    order: 2,
  },
  "meso-ClFHC–CHFCl (anti)": {
    atoms: [
      ["C", 0.77, 0, 0],
      ["C", -0.77, 0, 0],
      ["Cl", 1.3, 1.5, 0.2],
      ["Cl", -1.3, -1.5, -0.2],
      ["F", 1.2, -0.6, 1.1],
      ["F", -1.2, 0.6, -1.1],
      ["H", 1.1, -0.5, -0.9],
      ["H", -1.1, 0.5, 0.9],
    ],
    group: "Ci",
    order: 2,
  },
  BF3: {
    atoms: [["B", 0, 0, 0], ...ring("F", 3, 1.31)],
    group: "D3h",
    order: 12,
  },
  XeF4: {
    atoms: [["Xe", 0, 0, 0], ...ring("F", 4, 1.95)],
    group: "D4h",
    order: 16,
  },
  SF6: {
    atoms: [
      ["S", 0, 0, 0],
      ["F", 1.56, 0, 0],
      ["F", -1.56, 0, 0],
      ["F", 0, 1.56, 0],
      ["F", 0, -1.56, 0],
      ["F", 0, 0, 1.56],
      ["F", 0, 0, -1.56],
    ],
    group: "Oh",
    order: 48,
  },
  "S8 crown": {
    atoms: Array.from({ length: 8 }, (_, k): Atom => {
      const t = (2 * Math.PI * k) / 8;
      return ["S", 2.3 * Math.cos(t), 2.3 * Math.sin(t), k % 2 ? 0.5 : -0.5];
    }),
    group: "D4d",
    order: 16,
  },
  "ferrocene (staggered)": {
    atoms: [
      ["Fe", 0, 0, 0],
      ...ring("C", 5, 1.2, 1.66),
      ...ring("C", 5, 1.2, -1.66, Math.PI / 5),
    ],
    group: "D5d",
    order: 20,
  },
  "S4 twisted": {
    // Atoms alternately up and down, every one twisted the same way: S4
    // maps each to the next, and no mirror or perpendicular C2 survives.
    atoms: [
      ["C", 0, 0, 0],
      ...[0, 1, 2, 3].flatMap((k): Atom[] => {
        const t = (Math.PI / 2) * k;
        const z = k % 2 ? -0.6 : 0.6;
        return [
          ["X", Math.cos(t), Math.sin(t), z],
          ["Y", 1.8 * Math.cos(t + 0.3), 1.8 * Math.sin(t + 0.3), 1.4 * z],
        ];
      }),
    ],
    group: "S4",
    order: 4,
  },
  "C3 propeller": {
    atoms: [
      ["B", 0, 0, 0.3],
      ...ring("C", 3, 1.5, 0),
      ...ring("O", 3, 2.2, 0.4, 0.4),
    ],
    group: "C3",
    order: 3,
  },
  "D3 propeller": {
    atoms: [
      ["Fe", 0, 0, 0],
      ...ring("O", 3, 2, 0.8, 0.3),
      ...ring("O", 3, 2, -0.8, -0.3),
    ],
    group: "D3",
    order: 6,
  },
  icosahedron: {
    atoms: evenPermutations(0, 1, PHI).map(([x, y, z]): Atom => ["B", x, y, z]),
    group: "Ih",
    order: 120,
  },
  C60: {
    atoms: [
      ...evenPermutations(0, 1, 3 * PHI),
      ...evenPermutations(1, 2 + PHI, 2 * PHI),
      ...evenPermutations(PHI, 2, PHI ** 3),
    ].map(([x, y, z]): Atom => ["C", 0.7 * x, 0.7 * y, 0.7 * z]),
    group: "Ih",
    order: 120,
  },
  cubane: {
    atoms: [-1, 1].flatMap((x) =>
      [-1, 1].flatMap((y) =>
        [-1, 1].flatMap((z): Atom[] => [
          ["C", 0.78 * x, 0.78 * y, 0.78 * z],
          ["H", 1.4 * x, 1.4 * y, 1.4 * z],
        ]),
      ),
    ),
    group: "Oh",
    order: 48,
  },
  "chiral T (orbit of a generic point)": {
    atoms: [
      ["C", 0, 0, 0],
      ...orbit(ROTATIONS_T, [1.3, 0.4, 0.2]).map(([x, y, z]): Atom => [
        "H",
        x,
        y,
        z,
      ]),
    ],
    group: "T",
    order: 12,
  },
  "chiral O (orbit of a generic point)": {
    atoms: orbit(ROTATIONS_O, [1.3, 0.4, 0.2]).map(([x, y, z]): Atom => [
      "H",
      x,
      y,
      z,
    ]),
    group: "O",
    order: 24,
  },
  "C3h propeller (planar)": {
    atoms: [["B", 0, 0, 0], ...ring("O", 3, 1.4), ...ring("H", 3, 1.9, 0, 0.5)],
    group: "C3h",
    order: 6,
  },
  "pentagonal bipyramid": {
    atoms: [
      ["I", 0, 0, 0],
      ["F", 0, 0, 1.8],
      ["F", 0, 0, -1.8],
      ...ring("F", 5, 1.86),
    ],
    group: "D5h",
    order: 20,
  },
  "Th (orbit of a generic point with inversion)": {
    atoms: orbit(ROTATIONS_T, [1.3, 0.4, 0.2]).flatMap(([x, y, z]): Atom[] => [
      ["H", x, y, z],
      ["H", -x, -y, -z],
    ]),
    group: "Th",
    order: 24,
  },
  CO2: {
    atoms: [
      ["C", 0, 0, 0],
      ["O", 0, 0, 1.16],
      ["O", 0, 0, -1.16],
    ],
    group: "D∞h",
    order: 4,
  },
  HCN: {
    atoms: [
      ["H", 0, 0, -1.06],
      ["C", 0, 0, 0],
      ["N", 0, 0, 1.15],
    ],
    group: "C∞v",
    order: 1,
  },
};

/** A random rotation (from a random unit quaternion) and shift. */
function randomPlacement(seed: number): (p: V) => V {
  let s = seed;
  const r = () => (s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  let [w, x, y, z] = [r() - 0.5, r() - 0.5, r() - 0.5, r() - 0.5];
  const n = Math.hypot(w, x, y, z);
  [w, x, y, z] = [w / n, x / n, y / n, z / n];
  const R = [
    [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
    [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
    [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
  ];
  const t = [10 * r(), -5 * r(), 3 * r()];
  return (p) =>
    [0, 1, 2].map(
      (i) => R[i][0] * p[0] + R[i][1] * p[1] + R[i][2] * p[2] + t[i],
    ) as V;
}

describe("pointGroup", () => {
  for (const [name, { atoms, group, order }] of Object.entries(MOLECULES)) {
    it(`${name} is ${group}`, () => {
      for (const seed of [1, 7, 42]) {
        const place = randomPlacement(seed);
        const r = pointGroup(
          atoms.map((a) => place([a[1], a[2], a[3]])),
          atoms.map((a) => a[0]),
          { tolerance: 0.05 },
        );
        expect(r.schoenflies, `seed ${seed}`).toBe(group);
        expect(r.operations.length).toBe(order);
      }
    });
  }

  it("tolerates noise below the tolerance", () => {
    const { atoms } = MOLECULES.benzene;
    let s = 3;
    const noise = () =>
      ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 0.04;
    const r = pointGroup(
      atoms.map((a) => [a[1] + noise(), a[2] + noise(), a[3] + noise()]),
      atoms.map((a) => a[0]),
    );
    expect(r.schoenflies).toBe("D6h");
  });

  it("names operations and finds equivalent atoms", () => {
    const { atoms } = MOLECULES.ammonia;
    const r = pointGroup(
      atoms.map((a) => [a[1], a[2], a[3]]),
      atoms.map((a) => a[0]),
    );
    expect(r.operations.map((o) => o.symbol).sort()).toEqual([
      "C3",
      "C3^2",
      "E",
      "σ",
      "σ",
      "σ",
    ]);
    expect(Array.from(r.equivalentAtoms)).toEqual([0, 1, 1, 1]);
    expect(r.elements.axes).toEqual([{ axis: expect.anything(), order: 3 }]);
    expect(r.elements.planes).toHaveLength(3);
  });

  it.runIf(process.env.PG_SWEEP)("noise sweep", () => {
    const bad: string[] = [];
    for (const [name, { atoms, group }] of Object.entries(MOLECULES)) {
      for (let seed = 1; seed <= 10; seed++) {
        let s = seed * 7919;
        const noise = () =>
          ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 0.04;
        const place = randomPlacement(seed);
        const r = pointGroup(
          atoms.map((a) =>
            place([a[1] + noise(), a[2] + noise(), a[3] + noise()]),
          ),
          atoms.map((a) => a[0]),
        );
        if (r.schoenflies !== group)
          bad.push(`${name} seed ${seed}: ${r.schoenflies}`);
      }
    }
    process.stdout.write(`SWEEP ${bad.length} wrong\n${bad.join("\n")}\n`);
  });

  it("reports timings", () => {
    const lines: string[] = [];
    for (const name of ["water", "benzene", "SF6", "C60"]) {
      const { atoms } = MOLECULES[name];
      const pos = atoms.map((a): V => [a[1], a[2], a[3]]);
      const labels = atoms.map((a) => a[0]);
      for (let i = 0; i < 20; i++) pointGroup(pos, labels);
      // Best of 5 repeats: robust to other load on the machine.
      let best = Infinity;
      for (let rep = 0; rep < 5; rep++) {
        const t = performance.now();
        for (let i = 0; i < 20; i++) pointGroup(pos, labels);
        best = Math.min(best, (performance.now() - t) / 20);
      }
      lines.push(`${name} (${atoms.length} atoms): ${best.toFixed(3)} ms`);
    }
    process.stdout.write(lines.join("\n") + "\n");
  });
});

describe("pointGroup edge cases", () => {
  it("handles high orders: the regular 150-gon is D150h", () => {
    const n = 150;
    const pts = Array.from({ length: n }, (_, k) => [
      10 * Math.cos((2 * Math.PI * k) / n),
      10 * Math.sin((2 * Math.PI * k) / n),
      0,
    ]);
    const r = pointGroup(
      pts,
      pts.map(() => "C"),
      { tolerance: 0.01 },
    );
    expect(r.schoenflies).toBe("D150h");
    expect(r.operations).toHaveLength(4 * n);
    expect(r.operations.some((o) => o.symbol === "C150")).toBe(true);
    expect(r.elements.axes).toHaveLength(1 + n); // the C150 and 150 C2s
  });

  it("assigns atoms one-to-one when the nearest-atom choice clashes", () => {
    // Under inversion 1.0 → −1.0 lands nearest −1.2 (0.2 away), but must
    // take −0.75 (0.25) so that 1.4 → −1.4 can have −1.2.
    const pts = [
      [1.0, 0, 0],
      [1.4, 0, 0],
      [-1.2, 0, 0],
      [-0.75, 0, 0],
    ];
    const r = pointGroup(pts, ["H", "H", "H", "H"], { centre: [0, 0, 0] });
    expect(r.schoenflies).toBe("D∞h");
  });

  it("rejects bad input", () => {
    expect(() => pointGroup([[0, 0, 0]], ["C"], { tolerance: 0 })).toThrow(
      /tolerance/,
    );
    expect(() => pointGroup([[0, 0, NaN]], ["C"])).toThrow(/finite/);
    expect(() => pointGroup([[0, 0, 0]], ["C", "H"])).toThrow(/labels/);
  });
});

describe("structurePointGroup", () => {
  it("unwraps a molecule split across a periodic boundary", () => {
    // Methane centred on a corner of a 6 Å cubic cell, so its hydrogens
    // wrap to the far faces.
    const a = 6;
    const methane = MOLECULES.methane.atoms;
    const lattice = createLattice([a, 0, 0, 0, a, 0, 0, 0, a]);
    const sites = methane.map(([symbol, x, y, z]) =>
      createSite(
        { symbol },
        [x, y, z].map((c) => (((c / a) % 1) + 1) % 1),
      ),
    );
    const r = structurePointGroup({ lattice, sites }, { tolerance: 0.05 });
    expect(r.schoenflies).toBe("Td");
  });

  it("takes a subset of sites", () => {
    const lattice = createLattice([20, 0, 0, 0, 20, 0, 0, 0, 20]);
    const water = MOLECULES.water.atoms.map(([symbol, x, y, z]) =>
      createSite({ symbol }, [x / 20 + 0.5, y / 20 + 0.5, z / 20 + 0.5]),
    );
    const stray = createSite({ symbol: "Ar" }, [0.1, 0.2, 0.7]);
    const structure = { lattice, sites: [...water, stray] };
    expect(structurePointGroup(structure).schoenflies).toBe("C1");
    expect(
      structurePointGroup(structure, { indices: [0, 1, 2] }).schoenflies,
    ).toBe("C2v");
  });
});
