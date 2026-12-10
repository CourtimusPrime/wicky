import { CONFIG } from "./config.ts";

export type NodeId = string | number;

/** The graph par is computed over: the branches the game shows. */
export interface ParGraph<Id extends NodeId = NodeId> {
  branches(id: Id): Iterable<Id>;
  obscurity(id: Id): number;
  isHub(id: Id): boolean;
}

export interface ParResult<Id extends NodeId = NodeId> {
  par: number;
  /** Weighted cost of the cheapest route. */
  cost: number;
  /** Cheapest route, start first, target last. */
  route: Id[];
}

export const hopCost = (landingObscurity: number, cfg = CONFIG) =>
  1 + cfg.hopObscurityWeight * landingObscurity;

/** Round half up. Pinned so TS and Python (banker's rounding) agree: 4.5 → 5. */
export const roundHalfUp = (x: number) => Math.floor(x + 0.5 + 1e-9);

export function parFromCost(cost: number, targetLevel = 4, cfg = CONFIG) {
  return roundHalfUp(cost) + (cfg.levelModifier[targetLevel] ?? 0);
}

/**
 * Dijkstra from start to target over shown branches. Hubs are blocked as
 * landing nodes, except the target itself. Returns null if unreachable.
 */
export function computePar<Id extends NodeId>(
  graph: ParGraph<Id>,
  start: Id,
  target: Id,
  targetLevel = 4,
  cfg = CONFIG,
): ParResult<Id> | null {
  const dist = new Map<Id, number>([[start, 0]]);
  const prev = new Map<Id, Id>();
  const heap = new MinHeap<Id>();
  heap.push(0, start);
  const done = new Set<Id>();

  while (heap.size) {
    const [d, id] = heap.pop()!;
    if (done.has(id)) continue;
    done.add(id);
    if (id === target) {
      const route: Id[] = [target];
      for (let n = target; n !== start; ) route.push((n = prev.get(n)!));
      route.reverse();
      return { par: parFromCost(d, targetLevel, cfg), cost: d, route };
    }
    for (const next of graph.branches(id)) {
      if (done.has(next) || next === start) continue;
      if (next !== target && graph.isHub(next)) continue;
      const nd = d + hopCost(graph.obscurity(next), cfg);
      if (nd < (dist.get(next) ?? Infinity)) {
        dist.set(next, nd);
        prev.set(next, id);
        heap.push(nd, next);
      }
    }
  }
  return null;
}

class MinHeap<T> {
  private keys: number[] = [];
  private vals: T[] = [];
  get size() {
    return this.keys.length;
  }
  push(k: number, v: T) {
    let i = this.keys.length;
    this.keys.push(k);
    this.vals.push(v);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p]! <= k) break;
      this.keys[i] = this.keys[p]!;
      this.vals[i] = this.vals[p]!;
      i = p;
    }
    this.keys[i] = k;
    this.vals[i] = v;
  }
  pop(): [number, T] | undefined {
    if (!this.keys.length) return undefined;
    const top: [number, T] = [this.keys[0]!, this.vals[0]!];
    const k = this.keys.pop()!;
    const v = this.vals.pop()!;
    const n = this.keys.length;
    if (n) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const c = l + 1 < n && this.keys[l + 1]! < this.keys[l]! ? l + 1 : l;
        if (this.keys[c]! >= k) break;
        this.keys[i] = this.keys[c]!;
        this.vals[i] = this.vals[c]!;
        i = c;
      }
      this.keys[i] = k;
      this.vals[i] = v;
    }
    return top;
  }
}
