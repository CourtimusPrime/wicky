import { HUB_PENALTY } from "../core/config.ts";
import { fnv1a } from "../core/shard.ts";
import type { Article, ArticleNode, DailyPair } from "../core/types.ts";
import { slotAngle } from "./physics.ts";

export const FIRST_BATCH = 10;
export const MORE_BATCH = 8;
export const MAX_SHARED = 3;
const SPAWN_RADIUS = 34;
const LOOSE_RADIUS = 150;

export interface MapNode {
  article: Article;
  parent: string | null;
  children: string[];
  visited: boolean;
  expanded: boolean;
  searched: boolean;
  sharedRef: boolean;
  depth: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  pinned: boolean;
  pool: Article[];
  revealed: number;
  liveMoreDone: boolean;
  bornAt: number;
}

export interface SearchResult {
  connected: boolean;
  shared: { title: string; count: number }[];
}

export class Session {
  readonly nodes = new Map<string, MapNode>();
  readonly links = new Map<string, Set<string>>();
  readonly visits: string[] = [];
  readonly pair: DailyPair;
  readonly start: string;
  readonly startedAt = Date.now();
  hops = 0;
  won = false;
  focus: string;
  finishedAt = 0;
  private linkVersion = 0;
  private edgeCache: { key: string; edges: [string, string][] } = {
    key: "",
    edges: [],
  };

  constructor(pair: DailyPair, start: ArticleNode, now = 0) {
    this.pair = pair;
    this.start = start.title;
    this.focus = start.title;
    const root = this.makeNode(start, null, 0, 0, 0, now);
    root.pinned = true;
    root.visited = true;
    this.nodes.set(start.title, root);
    this.open(root, start, now);
  }

  canExpand(title: string): boolean {
    const node = this.nodes.get(title);
    return !this.won && !!node && !node.expanded;
  }

  expand(data: ArticleNode, now = 0): void {
    const node = this.nodes.get(data.title);
    if (!node || node.expanded || this.won) return;
    node.article = {
      ...node.article,
      views: data.views,
      vital: data.vital,
      hub: data.hub,
    };
    if (!node.visited) this.visit(node);
    this.focus = data.title;
    if (data.title !== this.pair.target) this.open(node, data, now);
    this.checkWin();
  }

  search(data: ArticleNode, outlinks: Iterable<string>, now = 0): SearchResult {
    if (this.won || this.nodes.has(data.title))
      return { connected: false, shared: [] };
    const out = new Set(outlinks);
    this.links.set(data.title, out);
    this.linkVersion++;
    const neighbours = [...this.nodes.values()].filter(
      (m) =>
        out.has(m.article.title) ||
        this.links.get(m.article.title)?.has(data.title),
    );
    const anchor = neighbours.length
      ? {
          x: avg(neighbours.map((n) => n.x)),
          y: avg(neighbours.map((n) => n.y)),
        }
      : this.looseSpot(data.title);
    const jitter = this.jitter(data.title) * 40;
    const node = this.makeNode(
      data,
      null,
      anchor.x + jitter,
      anchor.y - jitter,
      neighbours.length ? Math.min(...neighbours.map((m) => m.depth)) + 1 : 1,
      now,
    );
    node.searched = true;
    node.pool = data.branches.filter((b) => b.title !== data.title);
    this.nodes.set(data.title, node);
    this.visit(node);
    this.focus = data.title;

    const counts = new Map<string, number>();
    for (const [title, set] of this.links) {
      if (title === data.title) continue;
      for (const x of set)
        if (out.has(x) && !this.nodes.has(x))
          counts.set(x, (counts.get(x) ?? 0) + 1);
    }
    const shared = [...counts.entries()]
      .map(([title, count]) => ({ title, count }))
      .sort((a, b) => b.count - a.count || a.title.localeCompare(b.title));
    this.checkWin();
    return { connected: neighbours.length > 0, shared };
  }

  attachShared(from: string, articles: Article[], now = 0): void {
    const node = this.nodes.get(from);
    if (!node) return;
    const picked = articles.slice(0, MAX_SHARED);
    this.addChildren(node, picked, now);
    for (const a of picked) {
      const n = this.nodes.get(a.title);
      if (n) n.sharedRef = true;
    }
    this.linkVersion++;
  }

  revealChildren(title: string, now = 0): void {
    const node = this.nodes.get(title);
    if (!node || node.expanded) return;
    node.expanded = true;
    const first = this.unrevealed(node).slice(0, FIRST_BATCH);
    node.revealed = node.pool.indexOf(first.at(-1) as Article) + 1;
    this.addChildren(node, first, now);
  }

  setLinks(title: string, outlinks: Iterable<string>): void {
    this.links.set(title, new Set(outlinks));
    this.linkVersion++;
  }

  missingLinks(): string[] {
    const list = [...this.nodes.values()].filter(
      (n) => !this.links.has(n.article.title),
    );
    list.sort(
      (a, b) => Number(b.visited) - Number(a.visited) || a.bornAt - b.bornAt,
    );
    return list.map((n) => n.article.title);
  }

  select(title: string): boolean {
    const node = this.nodes.get(title);
    if (!node?.visited || this.won) return false;
    this.focus = title;
    return true;
  }

  hasMore(title: string): boolean {
    const node = this.nodes.get(title);
    if (!node?.expanded || this.won) return false;
    return this.unrevealed(node).length > 0 || !node.liveMoreDone;
  }

  revealMore(title: string, now = 0): number {
    const node = this.nodes.get(title);
    if (!node?.expanded || this.won) return 0;
    const fresh = this.unrevealed(node).slice(0, MORE_BATCH);
    node.revealed += fresh.length;
    this.addChildren(node, fresh, now);
    return fresh.length;
  }

  addLiveMore(title: string, extra: Article[]): void {
    const node = this.nodes.get(title);
    if (!node) return;
    const known = new Set(node.pool.map((a) => a.title));
    node.pool.push(...extra.filter((a) => !known.has(a.title)));
    node.liveMoreDone = true;
  }

  needsLiveMore(title: string): boolean {
    const node = this.nodes.get(title);
    return (
      !!node &&
      node.expanded &&
      !node.liveMoreDone &&
      this.unrevealed(node).length === 0
    );
  }

  edges(): [string, string][] {
    const key = `${this.nodes.size}:${this.linkVersion}:${this.visits.length}`;
    if (this.edgeCache.key === key) return this.edgeCache.edges;
    const out: [string, string][] = [];
    for (const [from, set] of this.links) {
      const f = this.nodes.get(from);
      if (!f) continue;
      for (const to of set) {
        const t = this.nodes.get(to);
        if (!t || t.parent === from || f.parent === to) continue;
        if (f.visited || t.visited || t.sharedRef) out.push([from, to]);
      }
    }
    this.edgeCache = { key, edges: out };
    return out;
  }

  routeTo(target: string): string[] | null {
    if (!this.nodes.has(target)) return null;
    const prev = new Map<string, string | null>([[this.start, null]]);
    const queue = [this.start];
    while (queue.length) {
      const cur = queue.shift() as string;
      if (cur === target) {
        const path = [cur];
        let p = prev.get(cur);
        while (p) {
          path.unshift(p);
          p = prev.get(p);
        }
        return path;
      }
      if (!this.nodes.get(cur)?.visited) continue;
      for (const next of this.neighbours(cur)) {
        if (!prev.has(next)) {
          prev.set(next, cur);
          queue.push(next);
        }
      }
    }
    return null;
  }

  pathTo(title: string): string[] {
    const routed = this.routeTo(title);
    if (routed) return routed;
    const out: string[] = [];
    let cur: string | null = title;
    while (cur && this.nodes.has(cur)) {
      out.unshift(cur);
      cur = this.nodes.get(cur)!.parent;
    }
    return out;
  }

  route(): Article[] {
    const path =
      this.routeTo(this.won ? this.pair.target : this.focus) ??
      this.pathTo(this.focus);
    return path.map((t) => this.nodes.get(t)!.article);
  }

  private neighbours(title: string): string[] {
    const node = this.nodes.get(title)!;
    const out = new Set(node.children);
    for (const t of this.links.get(title) ?? [])
      if (this.nodes.has(t)) out.add(t);
    return [...out];
  }

  private visit(node: MapNode): void {
    node.visited = true;
    this.hops += 1 + (node.article.hub ? HUB_PENALTY : 0);
    this.visits.push(node.article.title);
  }

  private checkWin(): void {
    if (this.won) return;
    const target = this.nodes.get(this.pair.target);
    if (target?.visited && this.routeTo(this.pair.target)) {
      this.won = true;
      this.finishedAt = Date.now();
    }
  }

  private unrevealed(node: MapNode): Article[] {
    return node.pool
      .slice(node.revealed)
      .filter((a) => !this.nodes.has(a.title));
  }

  private open(node: MapNode, data: ArticleNode, now: number): void {
    node.pool = data.branches.filter((b) => b.title !== data.title);
    node.liveMoreDone = false;
    node.revealed = 0;
    this.revealChildren(node.article.title, now);
  }

  private jitter(title: string): number {
    return (fnv1a(title) % 1000) / 1000 - 0.5;
  }

  private looseSpot(title: string): { x: number; y: number } {
    const angle = this.jitter(title) * Math.PI * 4;
    return {
      x: Math.cos(angle) * LOOSE_RADIUS,
      y: Math.sin(angle) * LOOSE_RADIUS,
    };
  }

  private addChildren(parent: MapNode, items: Article[], now: number): void {
    const grand = parent.parent ? this.nodes.get(parent.parent) : null;
    const back = grand
      ? Math.atan2(grand.y - parent.y, grand.x - parent.x)
      : null;
    const fresh = items.filter((a) => !this.nodes.has(a.title));
    for (const a of fresh) parent.children.push(a.title);
    const leaves = parent.children.filter((t) => !this.nodes.get(t)?.visited);
    for (const a of fresh) {
      const angle = slotAngle(leaves.indexOf(a.title), leaves.length, back);
      const x = parent.x + Math.cos(angle) * SPAWN_RADIUS;
      const y = parent.y + Math.sin(angle) * SPAWN_RADIUS;
      this.nodes.set(
        a.title,
        this.makeNode(a, parent, x, y, parent.depth + 1, now),
      );
    }
  }

  private makeNode(
    article: Article,
    parent: MapNode | null,
    x: number,
    y: number,
    depth: number,
    now: number,
  ): MapNode {
    return {
      article,
      parent: parent?.article.title ?? null,
      children: [],
      visited: false,
      expanded: false,
      searched: false,
      sharedRef: false,
      depth,
      x,
      y,
      vx: 0,
      vy: 0,
      pinned: false,
      pool: [],
      revealed: 0,
      liveMoreDone: false,
      bornAt: now,
    };
  }
}

function avg(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}
