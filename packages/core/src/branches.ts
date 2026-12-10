import { CONFIG } from "./config.ts";

export interface LinkCandidate<Id> {
  id: Id;
  /** Position of the first link to this article in the body. */
  order: number;
  inLead: boolean;
  monthlyViews: number;
  domain: string | null;
  isHub: boolean;
}

/**
 * Deterministic branch pick for one article (same every day, so par is
 * stable): lead links first, then spread across domains, tie-break by
 * pageviews, then article order. Hubs never show.
 */
export function selectBranches<Id>(
  links: LinkCandidate<Id>[],
  self: Id,
  cfg = CONFIG,
): Id[] {
  const seen = new Set<Id>([self]);
  const pool = [...links]
    .sort((a, b) => a.order - b.order)
    .filter((l) => !l.isHub && !seen.has(l.id) && (seen.add(l.id), true));
  const want = cfg.branches.count;
  const picked: LinkCandidate<Id>[] = [];
  const take = (l: LinkCandidate<Id>) => {
    picked.push(l);
    pool.splice(pool.indexOf(l), 1);
  };

  for (const l of pool.filter((l) => l.inLead).slice(0, cfg.branches.fromLead))
    take(l);

  const byViews = (a: LinkCandidate<Id>, b: LinkCandidate<Id>) =>
    b.monthlyViews - a.monthlyViews || a.order - b.order;
  while (picked.length < want && pool.length) {
    const used = new Set(picked.map((p) => p.domain));
    const fresh = pool.filter((l) => !used.has(l.domain)).sort(byViews);
    take(fresh[0] ?? [...pool].sort(byViews)[0]!);
  }
  return picked.map((p) => p.id);
}
