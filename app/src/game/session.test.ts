import { describe, expect, it } from "vitest";
import type { Article, ArticleNode } from "../core/types.ts";
import { settle } from "./physics.ts";
import { FIRST_BATCH, MORE_BATCH, Session } from "./session.ts";

const a = (title: string, views = 5e6, hub = false): Article => ({
  title,
  views,
  vital: false,
  hub,
});
const node = (
  title: string,
  branches: Article[],
  hub = false,
): ArticleNode => ({
  ...a(title, 5e6, hub),
  branches,
  live: false,
});
const many = (prefix: string, n: number) =>
  Array.from({ length: n }, (_, i) => a(`${prefix} ${i}`));

const pair = { start: "S", target: "T", par: 2, reversePar: 2 };

describe("Session", () => {
  it("shows the start's first lead links, counts hops, detects the win", () => {
    const s = new Session(pair, node("S", [a("A"), a("B")]));
    expect([...s.nodes.keys()]).toEqual(["S", "A", "B"]);
    expect(s.canExpand("S")).toBe(false);
    s.expand(node("A", [a("T"), a("C")]));
    expect(s.hops).toBe(1);
    s.expand(node("T", []));
    expect(s.won).toBe(true);
    expect(s.hops).toBe(2);
    expect(s.route().map((r) => r.title)).toEqual(["S", "A", "T"]);
  });

  it("reveals links in batches without costing hops", () => {
    const s = new Session(pair, node("S", many("L", 30)));
    expect(s.nodes.size).toBe(1 + FIRST_BATCH);
    expect(s.hasMore("S")).toBe(true);
    expect(s.revealMore("S")).toBe(MORE_BATCH);
    expect(s.nodes.size).toBe(1 + FIRST_BATCH + MORE_BATCH);
    expect(s.hops).toBe(0);
    expect([...s.nodes.keys()].slice(1, 4)).toEqual(["L 0", "L 1", "L 2"]);
  });

  it("asks for live links once the lead is exhausted", () => {
    const s = new Session(pair, node("S", many("L", 3)));
    expect(s.needsLiveMore("S")).toBe(true);
    s.addLiveMore("S", [a("L 1"), a("X"), a("Y")]);
    expect(s.revealMore("S")).toBe(2);
    expect(s.hasMore("S")).toBe(false);
  });

  it("charges +1 hop for hubs and counts backtracking", () => {
    const s = new Session(pair, node("S", [a("Hub", 5e6, true), a("B")]));
    s.expand(node("Hub", [a("X")], true));
    expect(s.hops).toBe(2);
    s.expand(node("B", [a("T")]));
    expect(s.hops).toBe(3);
    s.expand(node("T", []));
    expect(s.route().map((r) => r.title)).toEqual(["S", "B", "T"]);
  });

  it("selects only visited nodes", () => {
    const s = new Session(pair, node("S", [a("A"), a("B")]));
    s.expand(node("A", [a("C")]));
    expect(s.select("B")).toBe(false);
    expect(s.select("S")).toBe(true);
    expect(s.focus).toBe("S");
    expect(s.pathTo("C")).toEqual(["S", "A", "C"]);
  });

  describe("search", () => {
    it("adds a linked article with its edges for one hop", () => {
      const s = new Session(pair, node("S", [a("A"), a("B")]));
      s.setLinks("S", ["A", "B", "Q"]);
      const r = s.search(node("Q", []), ["A"]);
      expect(r.connected).toBe(true);
      expect(s.hops).toBe(1);
      expect(s.edges()).toEqual(
        expect.arrayContaining([
          ["S", "Q"],
          ["Q", "A"],
        ]),
      );
      expect(s.nodes.get("Q")?.children).toEqual([]);
    });

    it("adds shared references both articles link to", () => {
      const s = new Session(pair, node("S", [a("A")]));
      s.setLinks("S", ["A", "Shared", "Other"]);
      const r = s.search(node("N", []), ["Shared", "Lonely"]);
      expect(r.connected).toBe(false);
      expect(r.shared).toEqual([{ title: "Shared", count: 1 }]);
      s.attachShared("N", [a("Shared")]);
      expect(s.nodes.has("Shared")).toBe(true);
      expect(s.edges()).toEqual(expect.arrayContaining([["S", "Shared"]]));
    });

    it("adds an unrelated article with its intro links", () => {
      const s = new Session(pair, node("S", [a("A")]));
      s.setLinks("S", ["A"]);
      const r = s.search(node("Far", [a("F1"), a("F2")]), ["F1", "F2"]);
      expect(r).toEqual({ connected: false, shared: [] });
      s.revealChildren("Far");
      expect(s.nodes.get("Far")?.children).toEqual(["F1", "F2"]);
    });

    it("wins only once the target is visited and reachable through visited articles", () => {
      const s = new Session(pair, node("S", [a("A"), a("B")]));
      s.setLinks("S", ["A", "B"]);
      s.setLinks("B", ["T"]);
      s.search(node("T", []), []);
      expect(s.won).toBe(false);
      s.expand(node("B", [a("T")]));
      expect(s.won).toBe(true);
      expect(s.route().map((r) => r.title)).toEqual(["S", "B", "T"]);
      expect(s.hops).toBe(2);
    });

    it("ignores articles already on the board", () => {
      const s = new Session(pair, node("S", [a("A")]));
      expect(s.search(node("A", []), [])).toEqual({
        connected: false,
        shared: [],
      });
      expect(s.hops).toBe(0);
    });
  });

  it("spreads nodes apart under physics", () => {
    const s = new Session(pair, node("S", many("Long article title", 10)));
    s.expand(node("Long article title 3", many("Child", 10)));
    settle(s.nodes);
    const list = [...s.nodes.values()];
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++)
        expect(
          Math.hypot(list[i].x - list[j].x, list[i].y - list[j].y),
        ).toBeGreaterThan(14);
  });
});
