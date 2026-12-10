import { describe, expect, it } from "vitest";
import vectors from "./vectors.json" with { type: "json" };
import {
  computePar,
  hopCost,
  labelFor,
  nodePoints,
  obscurity,
  parFromCost,
  scorePlay,
  shareText,
  tierOf,
  type ParGraph,
} from "../src/index.ts";

describe("golden vectors", () => {
  it.each(vectors.obscurity)("obscurity($views) = $expected", ({ views, expected }) =>
    expect(obscurity(views)).toBeCloseTo(expected, 4));
  it.each(vectors.tier)("tier($obscurity) = $expected", ({ obscurity: o, expected }) =>
    expect(tierOf(o).id).toBe(expected));
  it.each(vectors.parFromCost)("par(cost $cost, L$level) = $expected", ({ cost, level, expected }) =>
    expect(parFromCost(cost, level)).toBe(expected));
  it.each(vectors.label)("label($hops vs $par) = $expected", ({ hops, par, expected }) =>
    expect(labelFor(hops, par)).toBe(expected));
  it.each(vectors.nodePoints)("points($views, L$vitalLevel) = $expected", ({ views, vitalLevel, expected }) =>
    expect(nodePoints({ title: "x", monthlyViews: views, vitalLevel })).toBe(expected));
});

/** Tiny graph helper: edges are shown branches, views per node. */
function graph(edges: Record<string, string[]>, views: Record<string, number>, hubs: string[] = []): ParGraph<string> {
  return {
    branches: (id) => edges[id] ?? [],
    obscurity: (id) => obscurity(views[id] ?? 1_000_000),
    isHub: (id) => hubs.includes(id),
  };
}

describe("computePar", () => {
  it("matches the PRD example (1.0 + 1.25 + 1.5 = 3.75 → par 4)", () => {
    const g = graph({ A: ["P"], P: ["M"], M: ["B"] }, { P: 2_000_000, M: 31623, B: 100 });
    const r = computePar(g, "A", "B")!;
    expect(r.route).toEqual(["A", "P", "M", "B"]);
    expect(r.cost).toBeCloseTo(3.75, 3);
    expect(r.par).toBe(4);
  });

  it("can prefer more famous hops over fewer obscure ones", () => {
    // Obscure route lands X, Y, Z, B: 1.5 × 3 + 1 = 5.5. Famous route lands F, G, H, I, B: 5 × 1 = 5.0.
    const g = graph(
      { A: ["X", "F"], X: ["Y"], Y: ["Z"], Z: ["B"], F: ["G"], G: ["H"], H: ["I"], I: ["B"] },
      { X: 100, Y: 100, Z: 100 },
    );
    const r = computePar(g, "A", "B")!;
    expect(r.route).toEqual(["A", "F", "G", "H", "I", "B"]);
    expect(r.par).toBe(5);
  });

  it("blocks hubs as middle nodes but allows a hub target", () => {
    const g = graph({ A: ["US", "Q"], US: ["B"], Q: ["R"], R: ["B"] }, {}, ["US", "B"]);
    expect(computePar(g, "A", "B")!.route).toEqual(["A", "Q", "R", "B"]);
  });

  it("is directional: A→B and B→A can differ", () => {
    const g = graph({ A: ["B"], B: ["C"], C: ["A"] }, {});
    expect(computePar(g, "A", "B")!.par).toBe(1);
    expect(computePar(g, "B", "A")!.par).toBe(2);
  });

  it("returns null when unreachable", () => {
    expect(computePar(graph({ A: ["C"] }, {}), "A", "B")).toBeNull();
  });

  it("hop cost uses the landing node", () => {
    expect(hopCost(0)).toBe(1);
    expect(hopCost(1)).toBe(1.5);
  });
});

describe("scorePlay + shareText", () => {
  const path = [
    { title: "Popular", monthlyViews: 2_000_000, vitalLevel: 3 },
    { title: "Mid", monthlyViews: 31623, vitalLevel: null },
    { title: "Rare one", monthlyViews: 10_000, vitalLevel: null },
    { title: "Target", monthlyViews: 500, vitalLevel: 4 },
  ];

  it("sums node points within par + 1", () => {
    const r = scorePlay(path, 5, 4);
    expect(r.label).toBe("bogey");
    expect(r.earnsPoints).toBe(true);
    expect(r.points).toEqual([10, 30, 10 + Math.round(40 * obscurity(10_000)), 10]);
  });

  it("past par + 1 still finishes, with zero points", () => {
    const r = scorePlay(path, 6, 4);
    expect(r.label).toBe("finished");
    expect(r.total).toBe(0);
    expect(r.tiers).toHaveLength(4);
  });

  it("renders the PRD share card", () => {
    const r = scorePlay(path, 4, 4);
    expect(shareText({ day: 42, hops: 4, par: 4, tiers: r.tiers })).toBe(
      "Day 42 · 4 hops (par 4)\n⬜🟦🟪🟨",
    );
    expect(shareText({ day: 1, hops: 1, par: 4, tiers: [], url: "sixhops.xyz/c/abc" })).toBe(
      "Day 1 · 1 hop (par 4)\n\nsixhops.xyz/c/abc",
    );
  });
});
