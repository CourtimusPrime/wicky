import { describe, expect, it } from "vitest";
import {
  checkRoute,
  parseStart,
  parseSubmission,
  type Submission,
  shownInShard,
} from "./validate.ts";

const base = {
  day: 3,
  route: ["A", "B", "C"],
  tiers: [0, 2],
  hops: 2,
  par: 2,
  score: 40,
  deviceId: "123e4567-e89b-12d3-a456-426614174000",
};
const pair = { start: "A", target: "C", par: 2, reversePar: 3 };
const graph: Record<string, string[]> = { A: ["B"], B: ["C"] };
const linked = async (f: string, t: string) => graph[f]?.includes(t) ?? false;

describe("parseSubmission", () => {
  it("accepts a well-formed body", () => {
    expect(typeof parseSubmission(base)).toBe("object");
  });

  it.each([
    [{ day: 0 }, "Invalid day"],
    [{ route: ["A"] }, "Invalid route"],
    [{ tiers: [0] }, "Invalid tiers"],
    [{ tiers: [0, 9] }, "Invalid tiers"],
    [{ hops: 0 }, "Invalid hops"],
    [{ score: 1e9 }, "Invalid score"],
    [{ deviceId: "x" }, "Invalid device"],
  ])("rejects %o", (patch, message) => {
    expect(parseSubmission({ ...base, ...patch })).toBe(message);
  });
});

describe("checkRoute", () => {
  const s = parseSubmission(base) as Submission;

  it("passes a linked route", async () => {
    expect(await checkRoute(s, pair, linked)).toBeNull();
  });

  it("rejects wrong endpoints, par, repeats, short hops and missing links", async () => {
    expect(
      await checkRoute({ ...s, route: ["X", "B", "C"] }, pair, linked),
    ).toMatch(/match the puzzle/);
    expect(await checkRoute({ ...s, par: 4 }, pair, linked)).toMatch(/Par/);
    expect(
      await checkRoute({ ...s, route: ["A", "B", "B", "C"] }, pair, linked),
    ).toMatch(/repeats/);
    expect(await checkRoute({ ...s, hops: 1 }, pair, linked)).toMatch(/lower/);
    expect(await checkRoute({ ...s, route: ["A", "C"] }, pair, linked)).toMatch(
      /doesn't link/,
    );
  });
});

describe("shownInShard", () => {
  const text = JSON.stringify({
    Alpha: [
      10,
      0,
      [
        ["Beta", 5, 0],
        ["Gamma", 5, 2],
      ],
    ],
    Beta: [5, 0, [["Alpha", 10, 0]]],
    Lonely: [1, 0, []],
  });

  it("finds a shown branch for the right article only", () => {
    expect(shownInShard(text, "Alpha", "Gamma")).toBe(true);
    expect(shownInShard(text, "Beta", "Gamma")).toBe(false);
    expect(shownInShard(text, "Lonely", "Alpha")).toBe(false);
    expect(shownInShard(text, "Missing", "Alpha")).toBe(false);
  });
});

describe("analytics fields", () => {
  it("accepts an optional solve time and rejects bad ones", () => {
    expect((parseSubmission({ ...base, ms: 95_000 }) as Submission).ms).toBe(
      95_000,
    );
    expect((parseSubmission(base) as Submission).ms).toBe(0);
    expect(parseSubmission({ ...base, ms: -1 })).toBe("Invalid time");
  });

  it("validates start events", () => {
    expect(parseStart({ day: 2, deviceId: base.deviceId })).toEqual({
      day: 2,
      deviceId: base.deviceId,
    });
    expect(parseStart({ day: 0, deviceId: base.deviceId })).toBe("Invalid day");
  });
});
