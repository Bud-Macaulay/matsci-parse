import { describe, expect, it } from "vitest";
import { createMatrix } from "@/core/matrix/matrix";
import { eigh } from "@/core/matrix/operations/eigen/eigh";
import { hermitianEigenvalues } from "@/core/matrix/operations/eigen/hermitian";
import { hermitianEigen } from "@/core/matrix/operations/eigen/hermitianEigen";
import { hermitianWindow } from "@/core/matrix/operations/eigen/hermitianWindow";
import { hermitianBandEigenvalues, lowerBandwidth } from "@/core/matrix/operations/eigen/hermitianBand";

function rng(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 2 ** 32;
    return (2 * state) / 2 ** 32 - 1;
  };
}

/** Seeded Hermitian n×n matrix, interleaved (re, im); entries with |i - j| > band are zero. */
function randomHermitian(n: number, seed: number, band = n, spread = 0): Float64Array {
  const next = rng(seed);
  const h = new Float64Array(2 * n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      if (i - j > band) continue;
      const re = next() + (i === j ? spread * i : 0);
      const im = i === j ? 0 : next();
      h[2 * (i * n + j)] = re;
      h[2 * (i * n + j) + 1] = im;
      h[2 * (j * n + i)] = re;
      h[2 * (j * n + i) + 1] = -im;
    }
  }
  return h;
}

/** Eigenvalues of H = A + iB from the real symmetric [[A, -B], [B, A]], each twice. */
function viaRealEmbedding(h: Float64Array, n: number): number[] {
  const m = createMatrix(2 * n, 2 * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const re = h[2 * (i * n + j)];
      const im = h[2 * (i * n + j) + 1];
      m.data[i * 2 * n + j] = re;
      m.data[(i + n) * 2 * n + j + n] = re;
      m.data[i * 2 * n + j + n] = -im;
      m.data[(i + n) * 2 * n + j] = im;
    }
  }
  return Array.from(eigh(m).values).filter((_, k) => k % 2 === 0);
}

describe("hermitianEigenvalues", () => {
  it.each([1, 2, 3, 7, 24])("matches the real embedding for n = %i", (n) => {
    const h = randomHermitian(n, 17 + n);
    const expected = viaRealEmbedding(h, n);
    const values = hermitianEigenvalues(h.slice(), n);
    values.forEach((v, k) => expect(v).toBeCloseTo(expected[k], 10));
  });

  it("reads only the lower triangle", () => {
    const n = 6;
    const h = randomHermitian(n, 3);
    const lower = h.slice();
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) lower[2 * (i * n + j)] = lower[2 * (i * n + j) + 1] = NaN;
    }
    expect(Array.from(hermitianEigenvalues(lower, n))).toEqual(Array.from(hermitianEigenvalues(h.slice(), n)));
  });
});

describe("hermitianEigen", () => {
  /** Largest |component| of H·v_k − λ_k·v_k, and of V†V − 1, over the vectors formed. */
  function errors(h: Float64Array, n: number, nvec: number, { values, vectors }: ReturnType<typeof hermitianEigen>) {
    let residual = 0;
    let overlap = 0;
    for (let k = 0; k < nvec; k++) {
      for (let i = 0; i < n; i++) {
        let re = -values[k] * vectors[2 * (i * nvec + k)];
        let im = -values[k] * vectors[2 * (i * nvec + k) + 1];
        for (let j = 0; j < n; j++) {
          const [hr, hi] = [h[2 * (i * n + j)], h[2 * (i * n + j) + 1]];
          const [vr, vi] = [vectors[2 * (j * nvec + k)], vectors[2 * (j * nvec + k) + 1]];
          re += hr * vr - hi * vi;
          im += hr * vi + hi * vr;
        }
        residual = Math.max(residual, Math.abs(re), Math.abs(im));
      }
      for (let l = 0; l < nvec; l++) {
        let re = k === l ? -1 : 0;
        let im = 0;
        for (let i = 0; i < n; i++) {
          const [ar, ai] = [vectors[2 * (i * nvec + k)], vectors[2 * (i * nvec + k) + 1]];
          const [br, bi] = [vectors[2 * (i * nvec + l)], vectors[2 * (i * nvec + l) + 1]];
          re += ar * br + ai * bi;
          im += ar * bi - ai * br;
        }
        overlap = Math.max(overlap, Math.abs(re), Math.abs(im));
      }
    }
    return { residual, overlap };
  }

  it("solves a known 2×2", () => {
    // [[2, 1+i], [1−i, 5]]: trace 7, det 8, so λ = (7 ± √17)/2
    const { values } = hermitianEigen(new Float64Array([2, 0, 1, 1, 1, -1, 5, 0]), 2);
    expect(values[0]).toBeCloseTo((7 - Math.sqrt(17)) / 2, 12);
    expect(values[1]).toBeCloseTo((7 + Math.sqrt(17)) / 2, 12);
  });

  it.each([1, 2, 3, 7, 24, 60])("eigenpairs for n = %i; the input is kept", (n) => {
    const h = randomHermitian(n, 31 + n);
    const before = h.slice();
    const eig = hermitianEigen(h, n);
    expect(h).toEqual(before);
    const { residual, overlap } = errors(h, n, n, eig);
    expect(residual).toBeLessThan(1e-12 * n);
    expect(overlap).toBeLessThan(1e-13 * n);
    hermitianEigenvalues(h, n).forEach((v, k) => expect(eig.values[k]).toBeCloseTo(v, 11));
  });

  it("handles degenerate eigenvalues", () => {
    // 3·1 − 4·x·x† with |x| = 1: 3 (n − 1 times) and −1
    const n = 5;
    const x = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 0]];
    const h = new Float64Array(2 * n * n);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        h[2 * (i * n + j)] = (i === j ? 3 : 0) - (4 / n) * (x[i][0] * x[j][0] + x[i][1] * x[j][1]);
        h[2 * (i * n + j) + 1] = (-4 / n) * (x[i][1] * x[j][0] - x[i][0] * x[j][1]);
      }
    }
    const eig = hermitianEigen(h, n);
    [-1, 3, 3, 3, 3].forEach((v, k) => expect(eig.values[k]).toBeCloseTo(v, 12));
    const { residual, overlap } = errors(h, n, n, eig);
    expect(residual).toBeLessThan(1e-12);
    expect(overlap).toBeLessThan(1e-12);
  });

  it("forms only the lowest nvec eigenvectors when asked", () => {
    const n = 12;
    const h = randomHermitian(n, 8);
    const eig = hermitianEigen(h, n, 4);
    expect(eig.values).toHaveLength(n);
    expect(eig.vectors).toHaveLength(2 * n * 4);
    expect(errors(h, n, 4, eig).residual).toBeLessThan(1e-12);
    expect(hermitianEigen(h, n, 0).vectors).toHaveLength(0);
  });

  it("refuses an array of the wrong length", () => {
    expect(() => hermitianEigen(new Float64Array(9), 3)).toThrow(/expected 18 entries/);
  });
});

describe("hermitianWindow", () => {
  // Random matrices with a dense spectrum often can't be proved (null); a
  // spread diagonal, as in a Hamiltonian, can.
  it("gives the dense solver's window of a banded matrix", () => {
    const n = 160;
    const h = randomHermitian(n, 5, 5, 0.05);
    const dense = hermitianEigenvalues(h.slice(), n);
    const first = 74;
    const count = 12;
    const window = hermitianWindow(h, n, first, count);
    expect(window).not.toBeNull();
    window!.forEach((v, k) => expect(Math.abs(v - dense[first + k])).toBeLessThan(1e-9));
  });

  it("returns null for an odd size", () => {
    expect(hermitianWindow(randomHermitian(5, 1), 5, 1, 2)).toBeNull();
  });
});

describe("hermitianBandEigenvalues", () => {
  it.each([
    [1, 0], [2, 1], [3, 1], [3, 2], [8, 1], [8, 3], [8, 7], [40, 2], [40, 5], [40, 39], [97, 11],
  ])("matches the dense solver for n = %i, bandwidth %i", (n, band) => {
    const h = randomHermitian(n, 100 + n + band, band);
    const dense = hermitianEigenvalues(h.slice(), n);
    const before = h.slice();
    const banded = hermitianBandEigenvalues(h, n);
    expect(h).toEqual(before);
    const scale = Math.max(1, ...Array.from(dense, Math.abs));
    banded.forEach((v, k) => expect(Math.abs(v - dense[k])).toBeLessThan(1e-12 * scale * n));
  });

  it("finds the bandwidth", () => {
    expect(lowerBandwidth(randomHermitian(30, 1, 4), 30)).toBe(4);
    expect(lowerBandwidth(new Float64Array(2 * 9), 3)).toBe(0);
  });

  it.each([1e200, 1e-200])("handles entries of magnitude %s", (scale) => {
    const n = 30;
    const h = randomHermitian(n, 9, 4);
    const expected = hermitianBandEigenvalues(h, n);
    const scaled = hermitianBandEigenvalues(h.map((x) => x * scale), n);
    scaled.forEach((v, k) => expect(v / scale).toBeCloseTo(expected[k], 12));
  });

  it("is exact on a diagonal matrix", () => {
    const n = 5;
    const h = new Float64Array(2 * n * n);
    [3, -1, 2, 0, 5].forEach((x, i) => (h[2 * (i * n + i)] = x));
    expect(Array.from(hermitianBandEigenvalues(h, n))).toEqual([-1, 0, 2, 3, 5]);
  });
});
