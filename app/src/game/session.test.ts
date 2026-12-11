import { describe, expect, it } from "vitest";
import type { Article, ArticleNode } from "../core/types.ts";
import { labelBox } from "./label.ts";
import { Session } from "./session.ts";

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

const pair = { start: "S", target: "T", par: 2, reversePar: 2 };

describe("Session", () => {
  it("shows start branches, counts hops, detects the win", () => {
    const s = new Session(pair, node("S", [a("A"), a("B")]));
    expect([...s.nodes.keys()]).toEqual(["S", "A", "B"]);
    expect(s.canExpand("S")).toBe(false);
    s.expand(node("A", [a("T"), a("C")]));
    expect(s.hops).toBe(1);
    expect(s.won).toBe(false);
    s.expand(node("T", []));
    expect(s.won).toBe(true);
    expect(s.hops).toBe(2);
    expect(s.route().map((r) => r.title)).toEqual(["S", "A", "T"]);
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

  it("sprouts typed topics only from expanded nodes and only once", () => {
    const s = new Session(pair, node("S", [a("A")]));
    expect(s.sprout("A", a("Z"))).toBe(false);
    expect(s.sprout("S", a("Z"))).toBe(true);
    expect(s.sprout("S", a("Z"))).toBe(false);
    expect(s.nodes.get("Z")?.typed).toBe(true);
  });

  it("keeps label boxes from overlapping after two expansions", () => {
    const names = (p: string) =>
      Array.from({ length: 8 }, (_, i) => a(`${p} long article title ${i}`));
    const s = new Session(pair, node("S", names("Root")));
    s.expand(node("Root long article title 2", names("Child")));
    const list = [...s.nodes.values()];
    const boxes = list.map((n) => labelBox(n.article.title));
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const ox =
          (boxes[i].w + boxes[j].w) / 2 / 1.25 -
          Math.abs(list[i].x - list[j].x);
        const oy =
          (boxes[i].h + boxes[j].h) / 2 / 1.25 -
          Math.abs(list[i].y - list[j].y);
        expect(
          ox <= 0 || oy <= 0,
          `${list[i].article.title} vs ${list[j].article.title}`,
        ).toBe(true);
      }
  });
});
