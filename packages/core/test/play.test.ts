import { describe, expect, it } from "vitest";
import { selectBranches, validatePlay, type LinkCandidate, type LinkGraph } from "../src/index.ts";

const links: Record<string, string[]> = {
  A: ["B", "C", "US"],
  B: ["D"],
  C: ["T"],
  US: ["T"],
};
const g: LinkGraph<string> = {
  hasLink: (f, t) => links[f]?.includes(t) ?? false,
  isHub: (id) => id === "US",
};

describe("validatePlay", () => {
  it("counts dead ends as hops and returns the winning path", () => {
    const r = validatePlay(g, "A", "T", [
      { from: "A", to: "B" },
      { from: "B", to: "D" },
      { from: "A", to: "C" },
      { from: "C", to: "T" },
    ]);
    expect(r).toEqual({ ok: true, hops: 4, path: ["A", "C", "T"], won: true });
  });

  it.each([
    [[{ from: "A", to: "X" }], "not-linked"],
    [[{ from: "B", to: "D" }], "not-visited"],
    [[{ from: "A", to: "US" }], "hub"],
    [[{ from: "A", to: "B" }, { from: "A", to: "B" }], "revisit"],
    [[{ from: "A", to: "C" }, { from: "C", to: "T" }, { from: "A", to: "B" }], "after-win"],
  ] as const)("rejects %j as %s", (exp, reason) => {
    const r = validatePlay(g, "A", "T", [...exp]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe(reason);
  });

  it("an unfinished play is ok but not won", () => {
    expect(validatePlay(g, "A", "T", [{ from: "A", to: "B" }])).toMatchObject({ ok: true, won: false, path: [] });
  });
});

describe("selectBranches", () => {
  const l = (id: string, order: number, inLead: boolean, views: number, domain: string, isHub = false): LinkCandidate<string> =>
    ({ id, order, inLead, monthlyViews: views, domain, isHub });

  it("takes lead links first, then spreads domains, never hubs, never self", () => {
    const picked = selectBranches(
      [
        l("lead1", 1, true, 10, "science"),
        l("lead2", 2, true, 10, "science"),
        l("Country", 3, true, 9e6, "geo", true),
        l("lead3", 4, true, 10, "science"),
        l("lead4", 5, true, 10, "science"),
        l("sci-big", 6, false, 1e6, "science"),
        l("art", 7, false, 100, "arts"),
        l("sport", 8, false, 50, "sport"),
        l("hist", 9, false, 5000, "history"),
        l("self", 10, false, 1e9, "x"),
        l("lead1", 11, false, 10, "science"),
      ],
      "self",
    );
    expect(picked).toEqual(["lead1", "lead2", "lead3", "hist", "art", "sport"]);
  });

  it("is deterministic regardless of input order", () => {
    const input = [l("a", 3, false, 5, "x"), l("b", 1, true, 1, "y"), l("c", 2, false, 9, "z")];
    expect(selectBranches(input, "s")).toEqual(selectBranches([...input].reverse(), "s"));
  });
});
