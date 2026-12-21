import { describe, it, expect } from "vitest";

import { fromPOSCAR, toPOSCAR } from "@/core/io/poscar";

import * as fixtures from "./teststrings/poscar";
import * as unsupported from "./teststrings/malformed/poscarMalformed";

describe("XYZ invalid fixtures", () => {
  for (const [name, text] of Object.entries(unsupported)) {
    it(`rejects ${name}`, () => {
      expect(() => fromPOSCAR(text)).toThrow();
    });
  }
});

describe("POSCAR round-trip fixtures", () => {
  for (const [name, text] of Object.entries(fixtures)) {
    it(`round-trips ${name}`, () => {
      const a = fromPOSCAR(text);

      const text1 = toPOSCAR(a);

      const b = fromPOSCAR(text1);

      const text2 = toPOSCAR(b);

      const c = fromPOSCAR(text2);

      // serializer reaches fixed point
      expect(text2).toBe(text1);

      expect(c.sites.length).toBe(a.sites.length);

      for (let i = 0; i < a.sites.length; i++) {
        expect(c.sites[i].species.symbol).toBe(a.sites[i].species.symbol);

        expect(c.sites[i].frac[0]).toBeCloseTo(a.sites[i].frac[0]);

        expect(c.sites[i].frac[1]).toBeCloseTo(a.sites[i].frac[1]);

        expect(c.sites[i].frac[2]).toBeCloseTo(a.sites[i].frac[2]);
      }

      const m1 = a.lattice.basis.data;
      const m2 = c.lattice.basis.data;

      for (let i = 0; i < 9; i++) {
        expect(m2[i]).toBeCloseTo(m1[i]);
      }
    });
  }
});

describe("selective dynamics", () => {
  it("parses selective dynamics flags", () => {
    const structure = fromPOSCAR(fixtures.selectiveDynamicsPoscar);

    expect(structure.sites[0].properties?.selectiveDynamics).toEqual([
      true,
      true,
      false,
    ]);

    expect(structure.sites[1].properties?.selectiveDynamics).toEqual([
      false,
      false,
      false,
    ]);
  });

  it("preserves selective dynamics through round-trip", () => {
    const a = fromPOSCAR(fixtures.selectiveDynamicsPoscar);
    const text = toPOSCAR(a);
    const b = fromPOSCAR(text);

    for (let i = 0; i < a.sites.length; i++) {
      expect(b.sites[i].properties?.selectiveDynamics).toEqual(
        a.sites[i].properties?.selectiveDynamics,
      );
    }
  });

  it("does not add selective dynamics to non-SD POSCAR", () => {
    const structure = fromPOSCAR(fixtures.simplePoscar);

    for (const site of structure.sites) {
      expect(site.properties?.selectiveDynamics).toBeUndefined();
    }
  });
});

describe("the scale line", () => {
  const poscar = (scale: string, mode: string, position: string) =>
    `x\n${scale}\n2 0 0\n0 3 0\n0 0 4\nSi\n1\n${mode}\n${position}\n`;
  const read = (...a: Parameters<typeof poscar>) => {
    const s = fromPOSCAR(poscar(...a));
    const b = s.lattice.basis.data;
    return { cell: [b[0], b[4], b[8]], frac: [...s.sites[0].frac] };
  };
  const close = (a: number[], b: number[]) => a.forEach((x, i) => expect(x).toBeCloseTo(b[i], 10));

  it("scales the lattice and Cartesian positions, not direct ones", () => {
    for (const { cell, frac } of [read("2", "Cartesian", "1 1.5 1"), read("2.0 ! a", "Direct", "0.5 0.5 0.25")]) {
      close(cell, [4, 6, 8]);
      close(frac, [0.5, 0.5, 0.25]);
    }
  });

  it("negative: the cell volume in Å³", () => {
    const { cell, frac } = read("-192", "Cartesian", "1 1.5 1"); // 24 Å³ as written: factor 2
    close(cell, [4, 6, 8]);
    close(frac, [0.5, 0.5, 0.25]);
  });

  it("three factors scale x, y and z", () => {
    const { cell, frac } = read("1 2 3", "Cartesian", "1 1.5 1");
    close(cell, [2, 6, 12]);
    close(frac, [0.5, 0.5, 0.25]);
  });

  it("refuses a scale it cannot use", () => {
    for (const bad of ["0", "x", "1 -1 1"]) expect(() => read(bad, "Direct", "0 0 0")).toThrow(/scale/);
  });

  it("toPOSCAR writes the same structure for any scale", () => {
    expect(() => toPOSCAR(fromPOSCAR(poscar("1", "Direct", "0 0 0")), { scale: 0 })).toThrow(/scale/);
    const s = fromPOSCAR(poscar("1", "Direct", "0.5 0.5 0.25"));
    for (const scale of [1, 2.5])
      for (const direct of [true, false]) {
        const back = fromPOSCAR(toPOSCAR(s, { scale, direct }));
        close([...back.lattice.basis.data], [...s.lattice.basis.data]);
        close([...back.sites[0].frac], [0.5, 0.5, 0.25]);
      }
  });
});
