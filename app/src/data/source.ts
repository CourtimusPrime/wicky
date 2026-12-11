import { MAX_BRANCHES } from "../core/config.ts";
import { normalizeTitle, shardOf } from "../core/shard.ts";
import {
  type Article,
  type ArticleNode,
  FLAG_HUB,
  FLAG_VITAL,
  type Schedule,
  type Shard,
} from "../core/types.ts";
import {
  isLinked,
  liveBranches,
  liveLinks,
  liveViews,
  resolveTitle,
} from "./live.ts";

const DATA_BASE = import.meta.env.VITE_DATA_BASE ?? "/data";

const shardCache = new Map<number, Promise<Shard>>();

function loadShard(n: number): Promise<Shard> {
  let hit = shardCache.get(n);
  if (!hit) {
    hit = fetch(`${DATA_BASE}/shards/${n}.json`).then((r) =>
      r.ok ? r.json() : {},
    );
    shardCache.set(n, hit);
    hit.catch(() => shardCache.delete(n));
  }
  return hit;
}

const article = (title: string, views: number, flags: number): Article => ({
  title,
  views,
  vital: (flags & FLAG_VITAL) !== 0,
  hub: (flags & FLAG_HUB) !== 0,
});

export async function cachedNode(title: string): Promise<ArticleNode | null> {
  const rec = (await loadShard(shardOf(title)))[title];
  if (!rec) return null;
  const [views, flags, branches] = rec;
  return {
    ...article(title, views, flags),
    branches: branches.map(([t, v, f]) => article(t, v, f)),
    live: false,
  };
}

export async function getNode(title: string): Promise<ArticleNode> {
  const cached = await cachedNode(title);
  if (cached) return cached;
  const [views, branches] = await Promise.all([
    liveViews(title),
    liveBranches(title, MAX_BRANCHES),
  ]);
  return { title, views, vital: false, hub: false, branches, live: true };
}

export type SproutResult =
  | { ok: true; title: string }
  | { ok: false; reason: string };

export async function checkSprout(
  from: string,
  input: string,
): Promise<SproutResult> {
  const wanted = normalizeTitle(input);
  if (!wanted) return { ok: false, reason: "Type a topic first" };
  const resolved = await resolveTitle(wanted).catch(() => null);
  if (!resolved) return { ok: false, reason: `No article called “${wanted}”` };
  if (resolved === from) return { ok: false, reason: "You're already here" };
  const linked =
    (await isLinked(from, resolved).catch(() => false)) ||
    (await isLinked(from, wanted).catch(() => false));
  return linked
    ? { ok: true, title: resolved }
    : { ok: false, reason: `${from} doesn't link to ${resolved}` };
}

export async function suggestions(
  from: string,
  prefix: string,
  limit = 6,
): Promise<string[]> {
  const p = prefix.trim().toLowerCase();
  if (p.length < 2) return [];
  const links = await liveLinks(from).catch(() => []);
  const starts = links.filter((l) => l.toLowerCase().startsWith(p));
  const contains = links.filter(
    (l) => !l.toLowerCase().startsWith(p) && l.toLowerCase().includes(p),
  );
  return [...starts, ...contains].slice(0, limit);
}

export async function loadSchedule(): Promise<Schedule> {
  const res = await fetch(`${DATA_BASE}/schedule.json`);
  if (!res.ok) throw new Error("Could not load today's puzzle");
  return res.json();
}
