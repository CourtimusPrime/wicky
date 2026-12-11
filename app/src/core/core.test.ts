import { describe, expect, it } from "vitest";
import { dayNumber, pairForDay, reversed } from "./daily.ts";
import { cheapestRoute, parFromCost, routeCost } from "./par.ts";
import { hopCost, obscurity, tierOf } from "./rarity.ts";
import { score, shareText, verdict } from "./scoring.ts";
import { fnv1a, normalizeTitle, shardOf } from "./shard.ts";
import type { Article, Schedule } from "./types.ts";

const art = (
  title: string,
  views: number,
  extra: Partial<Article> = {},
): Article => ({
  title,
  views,
  vital: false,
  hub: false,
  ...extra,
});

describe("rarity", () => {
  it("maps views to obscurity on a log scale", () => {
    expect(obscurity(2_000_000)).toBe(0);
    expect(obscurity(1_000_000)).toBe(0);
    expect(obscurity(31_623)).toBeCloseTo(0.5, 3);
    expect(obscurity(1_000)).toBe(1);
    expect(obscurity(5)).toBe(1);
  });

  it("assigns five tiers", () => {
    expect(tierOf(5_000_000)).toBe(0);
    expect(tierOf(100_000)).toBe(1);
    expect(tierOf(31_623)).toBe(2);
    expect(tierOf(5_000)).toBe(3);
    expect(tierOf(10)).toBe(4);
  });

  it("charges hubs one extra hop", () => {
    expect(hopCost(1_000_000, true)).toBe(2);
  });
});

describe("par", () => {
  it("matches the PRD example: popular, mid, obscure = 3.75 -> par 4", () => {
    const route = [
      art("A", 5e6),
      art("B", 5e6),
      art("C", 31_622.7766),
      art("D", 100),
    ];
    expect(routeCost(route)).toBeCloseTo(3.75, 6);
    expect(parFromCost(routeCost(route))).toBe(4);
  });

  it("finds the cheapest route, not the shortest", () => {
    const g: Record<string, Article[]> = {
      S: [art("Obscure", 10), art("Famous", 5e6)],
      Obscure: [art("T", 5e6)],
      Famous: [art("Famous2", 5e6)],
      Famous2: [art("T", 5e6)],
    };
    const r = cheapestRoute("S", "T", (t) => g[t]);
    expect(r?.route).toEqual(["S", "Obscure", "T"]);
    expect(r?.cost).toBeCloseTo(2.5, 6);
  });

  it("is directional", () => {
    const g: Record<string, Article[]> = { A: [art("B", 5e6)] };
    expect(cheapestRoute("A", "B", (t) => g[t])).not.toBeNull();
    expect(cheapestRoute("B", "A", (t) => g[t])).toBeNull();
  });
});

describe("scoring", () => {
  it("labels hops versus par", () => {
    expect(verdict(2, 4)).toBe("eagle");
    expect(verdict(3, 4)).toBe("birdie");
    expect(verdict(4, 4)).toBe("par");
    expect(verdict(5, 4)).toBe("bogey");
    expect(verdict(6, 4)).toBe("over");
  });

  it("gives vital base points, off-list bonus, zero beyond par + 1", () => {
    const route = [
      art("S", 5e6, { vital: true }),
      art("V", 5e6, { vital: true }),
      art("X", 10),
    ];
    expect(score(route, 2, 2)).toBe(10 + 50);
    expect(score(route, 3, 2)).toBe(60);
    expect(score(route, 4, 2)).toBe(0);
  });

  it("builds a spoiler-free share card", () => {
    expect(shareText(42, 4, 4, [0, 1, 2, 4])).toBe(
      "Day 42 · 4 hops (par 4)\n⬜🟩🟦🟨",
    );
  });
});

describe("daily", () => {
  const schedule: Schedule = {
    launch: "2026-12-11",
    pairs: [
      { start: "A", target: "B", par: 4, reversePar: 5 },
      { start: "C", target: "D", par: 5, reversePar: 4 },
    ],
  };

  it("counts days from launch in UTC", () => {
    expect(dayNumber(schedule, new Date("2026-12-11T23:59:00Z"))).toBe(1);
    expect(dayNumber(schedule, new Date("2026-12-12T00:00:00Z"))).toBe(2);
  });

  it("wraps and reverses pairs", () => {
    expect(pairForDay(schedule, 3).start).toBe("A");
    expect(reversed(pairForDay(schedule, 1))).toEqual({
      start: "B",
      target: "A",
      par: 5,
      reversePar: 4,
    });
  });
});

describe("shards", () => {
  it("uses FNV-1a over UTF-8 (shared with the Rust pipeline)", () => {
    expect(fnv1a("")).toBe(0x811c9dc5);
    expect(fnv1a("a")).toBe(0xe40c292c);
    expect(fnv1a("Pokémon")).toBe(fnv1a("Pokémon"));
    expect(shardOf("Albert Einstein")).toBeLessThan(4096);
  });

  it("normalizes titles like Wikipedia", () => {
    expect(normalizeTitle("  albert_einstein ")).toBe("Albert einstein");
  });
});
