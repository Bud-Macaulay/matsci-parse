import { describe, expect, it } from "vitest";

import { fromPW, fromPWHubbard, readPW, toPW, toPWHubbard } from "@/core/io/pw";
import { kpointsFromPW } from "@/core/io/kpoints";

const nickelOxide = `&CONTROL
  calculation = 'vc-relax', prefix = '42'
  tstress = .true., tprnfor = .F.
  title = 'T'
  forc_conv_thr = 1.0d-4
/
&SYSTEM
  ibrav = 0, A = 4.17, nat = 4, ntyp = 3
  ECUTWFC = 50.
  nspin = 2
  starting_magnetization(1) = 0.5
  starting_magnetization(3) = -5.0D-1
  Hubbard_occ(1,2) = 8
  occupations = 'smearing'
/
&ELECTRONS
/
&IONS
  ion_dynamics = 'bfgs'
/
&CELL
  press = 1.5
/
ATOMIC_SPECIES
  Ni1  58.6934d0  Ni.UPF
  ! oxygen
  O    15.999     O.UPF
  Ni2  58.6934    Ni.UPF
CELL_PARAMETERS alat
  0.5 0.5 1.0
  0.5 1.0 0.5
  1.0 0.5 0.5
ATOMIC_POSITIONS crystal
  Ni1 0.00 0.00 0.00  0 0 0
  Ni2 0.50 0.50 0.50
  O   0.25 0.25 0.25
  O   0.75 0.75 0.75
K_POINTS automatic
  4 4 4 1 1 1
HUBBARD (ortho-atomic)
  U  Ni1-3d 6.0
  J0 Ni1-3d 1.0d0
  U  Ni2-3D 6.5   ! eV
  V  Ni1-3d O-2p 1 3 0.8
`;

describe("readPW", () => {
  const input = readPW(nickelOxide);

  it("returns the structure and k-points as fromPW and kpointsFromPW do", () => {
    expect(input.structure).toEqual(fromPW(nickelOxide));
    expect(input.structure.sites[0].properties).toEqual({
      kind: "Ni1",
      selectiveDynamics: [false, false, false],
    });
    expect(input.kpoints).toEqual(kpointsFromPW(nickelOxide));
  });

  it("returns the settings with their types and nothing that is not there", () => {
    expect(input.control).toEqual({
      calculation: "vc-relax",
      prefix: "42", // a quoted number is a string
      tstress: true,
      tprnfor: false,
      title: "T", // and a quoted T no logical
      forc_conv_thr: 1e-4,
    });
    expect(input.system.ecutwfc).toBe(50);
    expect(input.system.A).toBe(4.17);
    expect(input.system.occupations).toBe("smearing");
    expect(input.electrons).toEqual({});
    expect(input.ions).toEqual({ ion_dynamics: "bfgs" });
    expect(input.cell).toEqual({ press: 1.5 });
  });

  it("fills arrays by their Fortran indices", () => {
    const { starting_magnetization: start, Hubbard_occ: occupations } = input.system;
    expect(start!.length).toBe(3);
    expect([start![0], start![1], start![2]]).toEqual([0.5, undefined, -0.5]);
    expect(occupations![0][1]).toBe(8);
    const list = nickelOxide.replace("starting_magnetization(1) = 0.5", "starting_magnetization = 0.1, 0.2");
    expect(readPW(list).system.starting_magnetization).toEqual([0.1, 0.2, -0.5]);
    const first = nickelOxide.replace(/starting_magnetization\(1\) = 0.5\n.*\n/, "starting_magnetization = 0.1\n");
    expect(readPW(first).system.starting_magnetization).toEqual([0.1]);
  });

  it("returns the species in the order of the file", () => {
    expect(input.species).toEqual([
      { symbol: "Ni1", mass: 58.6934, pseudo: "Ni.UPF" },
      { symbol: "O", mass: 15.999, pseudo: "O.UPF" },
      { symbol: "Ni2", mass: 58.6934, pseudo: "Ni.UPF" },
    ]);
  });

  it("returns k-points in units of 2π/alat as fractional ones", () => {
    const withKPoints = (...lines: string[]) =>
      readPW(nickelOxide.replace(/K_POINTS[\s\S]*1 1 1\n/, `${lines.join("\n")}\n`)).kpoints;
    // a1 = (0.5, 0.5, 1) alat and so on; pw.x takes no option as tpiba
    const list = withKPoints("K_POINTS", "2", "0 0 0 1", "1 0 0 3");
    if (list.kind !== "points") throw new Error("expected a list");
    expect(list).toMatchObject({ coordinateSystem: "reciprocal", weights: [1, 3] });
    [0.5, 0.5, 1].forEach((x, i) => expect(list.points[1].coordinate[i]).toBeCloseTo(x, 12));

    const path = withKPoints("K_POINTS tpiba_b", "3", "0 0 0 20", "1 0 0 10", "0 1 0 1");
    if (path.kind !== "path") throw new Error("expected a path");
    expect(path.segmentDensities).toEqual([20, 10]);
    [0.5, 1, 0.5].forEach((x, i) => expect(path.points.k3[i]).toBeCloseTo(x, 12));
  });

  it("returns the namelists that are rarely there", () => {
    expect(input.fcp).toBeUndefined();
    const text = nickelOxide.replace("ATOMIC_SPECIES", "&FCP\n fcp_mu = -4.5\n/\n&RISM\n nsolv = 2, solute_sigma(2) = 3.1\n/\nATOMIC_SPECIES");
    expect(readPW(text).fcp).toEqual({ fcp_mu: -4.5 });
    expect(readPW(text).rism!.solute_sigma![1]).toBe(3.1);
  });

  it("gives what toPW takes", () => {
    const { structure, species, ...options } = input;
    const text = toPW(structure, {
      ...options,
      system: { ecutwfc: 30, ...options.system },
      pseudo: { pseudos: Object.fromEntries(species.map((s) => [s.symbol, s.pseudo])) },
    });
    const again = readPW(text);
    // toPW has its own title
    expect({ ...again.control, title: "T" }).toMatchObject(input.control);
    expect(again.system.Hubbard_occ).toEqual(input.system.Hubbard_occ);
    // the cell is in CELL_PARAMETERS
    expect(input.system.A).toBe(4.17);
    expect(again.system.A).toBeUndefined();
    expect(again.structure.lattice.basis.data[2]).toBeCloseTo(4.17, 10);
    expect(again.ions).toEqual(input.ions);
    expect(again.cell).toEqual(input.cell);
    expect(again.hubbard).toEqual(input.hubbard);
    expect(again.kpoints).toEqual(input.kpoints);
    expect(again.structure.sites.map((s) => s.properties)).toEqual(input.structure.sites.map((s) => s.properties));
  });

  it("throws on a value it cannot read", () => {
    expect(() => readPW(nickelOxide.replace("ECUTWFC = 50.", "ecutwfc = abc"))).toThrow(
      "&SYSTEM: cannot read the value 'abc' of ecutwfc",
    );
  });
});

describe("HUBBARD card", () => {
  const card = {
    basis: "ortho-atomic",
    entries: [
      { label: "Ni1", manifold: "3d", u: 6, j0: 1 },
      { label: "Ni2", manifold: "3d", u: 6.5 },
    ],
    vEntries: [{ labelI: "Ni1", manifoldI: "3d", labelJ: "O", manifoldJ: "2p", i: 1, j: 3, v: 0.8 }],
  } as const;
  const withLines = (...lines: string[]) => `HUBBARD {atomic}\n${lines.join("\n")}\nK_POINTS gamma\n`;

  it("is part of readPW, and absent without a card", () => {
    expect(readPW(nickelOxide).hubbard).toEqual(card);
    expect(readPW(nickelOxide.slice(0, nickelOxide.indexOf("HUBBARD ("))).hubbard).toBeUndefined();
  });

  it("is written by toPW and read back", () => {
    const { structure, hubbard } = readPW(nickelOxide);
    const text = toPW(structure, { hubbard });
    expect(text).toContain("HUBBARD (ortho-atomic)\nU Ni1-3d 6\nJ0 Ni1-3d 1\nU Ni2-3d 6.5\nV Ni1-3d O-2p 1 3 0.8");
    expect(fromPWHubbard(text)).toEqual(card);
  });

  it("reads several manifolds of a species, labels with a dash and all parameters", () => {
    const read = fromPWHubbard(withLines("U Si-a-3p 1", "U Si-a-3s 2", "J Fe-3d 0.9", "B Fe-3d 0.1", "", "E2 Ce-4f 0.2", "E3 Ce-4f 0.3", "ALPHA Fe-3d 0.05"))!;
    expect(read.entries).toEqual([
      { label: "Si-a", manifold: "3p", u: 1 },
      { label: "Si-a", manifold: "3s", u: 2 },
      { label: "Fe", manifold: "3d", j: 0.9, b: 0.1, alpha: 0.05 },
      { label: "Ce", manifold: "4f", e2: 0.2, e3: 0.3 },
    ]);
    expect(fromPWHubbard(toPWHubbard(read))).toEqual(read);
  });

  it("keeps lines it has no fields for", () => {
    const lines = ["U Mn-3p-3s 2.0", "U Fe-3d 1 3 5 4.0"];
    const read = fromPWHubbard(withLines(...lines))!;
    expect(read).toEqual({ basis: "atomic", raw: lines });
    expect(fromPWHubbard(toPWHubbard(read))).toEqual(read);
  });

  it("throws on what is no HUBBARD line", () => {
    expect(() => fromPWHubbard(withLines("U Fe-3d four"))).toThrow("cannot read the number in 'U Fe-3d four'");
    expect(() => fromPWHubbard(withLines("W Fe-3d 4"))).toThrow("unknown parameter in 'W Fe-3d 4'");
    expect(() => fromPWHubbard("HUBBARD\nU Fe-3d 4")).toThrow("unsupported projectors ''");
  });
});
