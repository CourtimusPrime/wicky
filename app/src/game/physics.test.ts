import { describe, expect, it } from "vitest";
import type { Article, ArticleNode } from "../core/types.ts";
import { ALPHA_MIN, settle, step } from "./physics.ts";
import { Session } from "./session.ts";

const a = (title: string): Article => ({
  title,
  views: 5e6,
  vital: false,
  hub: false,
});
const node = (title: string, branches: Article[]): ArticleNode => ({
  ...a(title),
  branches,
  live: false,
});
const many = (prefix: string, n: number) =>
  Array.from({ length: n }, (_, i) => a(`${prefix} article ${i}`));
const pair = { start: "Root", target: "T", par: 4, reversePar: 4 };
const dist = (p: { x: number; y: number }, q: { x: number; y: number }) =>
  Math.hypot(p.x - q.x, p.y - q.y);

function board() {
  const s = new Session(pair, node("Root", many("Root", 10)));
  s.expand(node("Root article 2", many("Second", 10)));
  s.expand(node("Root article 7", many("Third", 10)));
  settle(s.nodes);
  return s;
}

describe("physics layout", () => {
  it("keeps branches near their own parent and clusters apart", () => {
    const s = board();
    const anchors = ["Root", "Root article 2", "Root article 7"].map(
      (t) => s.nodes.get(t)!,
    );
    const leafSpread = [...s.nodes.values()]
      .filter((n) => !n.visited && n.parent)
      .map((n) => dist(n, s.nodes.get(n.parent!)!));
    const maxLeaf = Math.max(...leafSpread);
    for (let i = 0; i < anchors.length; i++)
      for (let j = i + 1; j < anchors.length; j++)
        expect(dist(anchors[i], anchors[j])).toBeGreaterThan(maxLeaf * 1.5);
  });

  it("comes to rest instead of rolling", () => {
    const s = board();
    const before = [...s.nodes.values()].map((n) => ({ x: n.x, y: n.y }));
    for (let k = 0; k < 120; k++) step(s.nodes, { alpha: ALPHA_MIN });
    const moved = [...s.nodes.values()].map((n, i) => dist(n, before[i]));
    expect(Math.max(...moved)).toBeLessThan(2);
  });
});

describe("asterisk fan-out", () => {
  it("spreads a parent's branches all the way round it", () => {
    const s = board();
    const parent = s.nodes.get("Root article 2")!;
    const angles = parent.children
      .map((t) => s.nodes.get(t)!)
      .filter((n) => !n.visited)
      .map((n) => Math.atan2(n.y - parent.y, n.x - parent.x))
      .sort((p, q) => p - q);
    const gaps = angles.map((a, i) =>
      i === 0 ? a + 2 * Math.PI - angles[angles.length - 1] : a - angles[i - 1],
    );
    expect(Math.max(...gaps)).toBeLessThan((100 * Math.PI) / 180);
  });
});
