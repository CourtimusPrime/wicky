import { normalizeTitle, shardOf } from "../core/shard.ts";
import {
  type Article,
  type ArticleNode,
  FLAG_HUB,
  FLAG_VITAL,
  type Practice,
  type Schedule,
  type Shard,
} from "../core/types.ts";
import {
  describeTitles,
  liveLead,
  liveLinks,
  liveMore,
  liveViews,
  resolveTitle,
  searchTitles,
} from "./live.ts";

const DATA_BASE = import.meta.env.VITE_DATA_BASE ?? "/data";
const MORE_POOL = 32;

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
    liveLead(title),
  ]);
  return { title, views, vital: false, hub: false, branches, live: true };
}

async function withFlags(items: Article[]): Promise<Article[]> {
  return Promise.all(
    items.map(async (a) => {
      const rec = (await loadShard(shardOf(a.title)))[a.title];
      return rec ? article(a.title, rec[0], rec[1]) : a;
    }),
  );
}

export async function moreLinks(
  title: string,
  exclude: Set<string>,
): Promise<Article[]> {
  return withFlags(await liveMore(title, exclude, MORE_POOL));
}

export async function describeArticles(titles: string[]): Promise<Article[]> {
  return withFlags(await describeTitles(titles));
}

export function outlinks(title: string): Promise<string[]> {
  return liveLinks(title);
}

export async function resolveArticle(input: string): Promise<string | null> {
  const wanted = normalizeTitle(input);
  if (!wanted) return null;
  return resolveTitle(wanted).catch(() => null);
}

export async function searchArticles(prefix: string): Promise<string[]> {
  if (prefix.trim().length < 2) return [];
  return searchTitles(prefix.trim(), 6).catch(() => []);
}

export async function loadSchedule(): Promise<Schedule> {
  const res = await fetch(`${DATA_BASE}/schedule.json`);
  if (!res.ok) throw new Error("Could not load today's puzzle");
  return res.json();
}

let practice: Promise<Practice> | null = null;

export function loadPractice(): Promise<Practice> {
  practice ??= fetch(`${DATA_BASE}/practice.json`).then((r) => {
    if (!r.ok) throw new Error("Practice pairs aren't available");
    return r.json();
  });
  practice.catch(() => {
    practice = null;
  });
  return practice;
}
