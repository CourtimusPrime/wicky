import { TARGET_LEVEL_MODIFIER } from "./config.ts";
import { hopCost } from "./rarity.ts";
import type { Article } from "./types.ts";

export function routeCost(route: Article[]): number {
  return route.slice(1).reduce((sum, a) => sum + hopCost(a.views, a.hub), 0);
}

export function parFromCost(cost: number): number {
  return Math.round(cost + 1e-9) + TARGET_LEVEL_MODIFIER;
}

export function cheapestRoute(
  start: string,
  target: string,
  neighbors: (title: string) => Article[] | undefined,
): { cost: number; route: string[] } | null {
  const dist = new Map<string, number>([[start, 0]]);
  const prev = new Map<string, string>();
  const done = new Set<string>();
  const queue: [number, string][] = [[0, start]];
  while (queue.length) {
    queue.sort((a, b) => a[0] - b[0]);
    const [d, title] = queue.shift() as [number, string];
    if (done.has(title)) continue;
    done.add(title);
    if (title === target) {
      const route = [title];
      while (route[0] !== start) route.unshift(prev.get(route[0]) as string);
      return { cost: d, route };
    }
    for (const n of neighbors(title) ?? []) {
      const nd = d + hopCost(n.views, n.hub);
      if (nd < (dist.get(n.title) ?? Number.POSITIVE_INFINITY)) {
        dist.set(n.title, nd);
        prev.set(n.title, title);
        queue.push([nd, n.title]);
      }
    }
  }
  return null;
}
