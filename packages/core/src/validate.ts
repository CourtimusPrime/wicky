export interface LinkGraph<Id> {
  /** True if `from`'s body links to `to` (any link, shown or not). */
  hasLink(from: Id, to: Id): boolean;
  isHub(id: Id): boolean;
}

export interface Expansion<Id> {
  from: Id;
  to: Id;
}

export type PlayCheck<Id> =
  | { ok: true; hops: number; path: Id[]; won: boolean }
  | { ok: false; at: number; reason: "not-visited" | "revisit" | "not-linked" | "hub" | "after-win" };

/**
 * Replays a player's expansions. Each one lands on a new node from a node
 * already on the map. Every expansion is a hop, dead ends included.
 * `path` runs start → target (only meaningful when won).
 */
export function validatePlay<Id>(
  graph: LinkGraph<Id>,
  start: Id,
  target: Id,
  expansions: Expansion<Id>[],
): PlayCheck<Id> {
  const parent = new Map<Id, Id | null>([[start, null]]);
  let won = false;
  for (const [i, { from, to }] of expansions.entries()) {
    if (won) return { ok: false, at: i, reason: "after-win" };
    if (!parent.has(from)) return { ok: false, at: i, reason: "not-visited" };
    if (parent.has(to)) return { ok: false, at: i, reason: "revisit" };
    if (!graph.hasLink(from, to)) return { ok: false, at: i, reason: "not-linked" };
    if (to !== target && graph.isHub(to)) return { ok: false, at: i, reason: "hub" };
    parent.set(to, from);
    if (to === target) won = true;
  }
  const path: Id[] = [];
  if (won) for (let n: Id | null = target; n !== null; n = parent.get(n)!) path.push(n);
  return { ok: true, hops: expansions.length, path: path.reverse(), won };
}
