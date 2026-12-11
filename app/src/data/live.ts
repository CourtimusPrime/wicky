import type { Article } from "../core/types.ts";

const API = "https://en.wikipedia.org/w/api.php";
const REST =
  "https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user";

type Params = Record<string, string | number>;

async function api(params: Params): Promise<any> {
  const query = new URLSearchParams(
    Object.entries({
      ...params,
      format: "json",
      formatversion: 2,
      origin: "*",
    }).map(([k, v]) => [k, String(v)]),
  );
  const res = await fetch(`${API}?${query}`, {
    headers: { "Api-User-Agent": "SixHops/0.1 (https://sixhops.xyz)" },
  });
  if (!res.ok) throw new Error(`Wikipedia HTTP ${res.status}`);
  const data = await res.json();
  if (data.error) throw new Error(data.error.info ?? "Wikipedia error");
  return data;
}

const linkCache = new Map<string, Promise<string[]>>();

export function liveLinks(title: string): Promise<string[]> {
  let hit = linkCache.get(title);
  if (!hit) {
    hit = (async () => {
      const out: string[] = [];
      let cont: Params = {};
      for (let page = 0; page < 10; page++) {
        const data = await api({
          action: "query",
          titles: title,
          prop: "links",
          plnamespace: 0,
          pllimit: "max",
          redirects: 1,
          ...cont,
        });
        for (const p of data.query?.pages ?? [])
          out.push(...(p.links ?? []).map((l: any) => l.title as string));
        if (!data.continue) break;
        cont = data.continue;
      }
      return out;
    })();
    linkCache.set(title, hit);
    hit.catch(() => linkCache.delete(title));
  }
  return hit;
}

export async function resolveTitle(title: string): Promise<string | null> {
  const q =
    (await api({ action: "query", titles: title, redirects: 1 })).query ?? {};
  const page = q.pages?.[0];
  if (!page || page.missing || page.invalid || page.ns !== 0) return null;
  return page.title as string;
}

export async function isLinked(from: string, to: string): Promise<boolean> {
  const data = await api({
    action: "query",
    titles: from,
    prop: "links",
    pltitles: to,
    redirects: 1,
  });
  return (data.query?.pages ?? []).some((p: any) => (p.links ?? []).length > 0);
}

export async function linksTo(
  from: string,
  candidates: string[],
): Promise<boolean> {
  for (const c of candidates) if (await isLinked(from, c)) return true;
  return false;
}

function monthRange(now = new Date()): [string, string] {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
  const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1));
  const fmt = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
  return [fmt(start), fmt(end)];
}

export async function liveViews(title: string): Promise<number> {
  const [start, end] = monthRange();
  const res = await fetch(
    `${REST}/${encodeURIComponent(title.replace(/ /g, "_"))}/monthly/${start}/${end}`,
  );
  if (!res.ok) return 0;
  const data = await res.json();
  return (data.items ?? []).reduce(
    (sum: number, i: any) => sum + (i.views ?? 0),
    0,
  );
}

export async function batchViews(
  titles: string[],
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (let i = 0; i < titles.length; i += 50) {
    const data = await api({
      action: "query",
      titles: titles.slice(i, i + 50).join("|"),
      prop: "pageviews",
      redirects: 1,
    });
    for (const p of data.query?.pages ?? []) {
      const days = Object.values(p.pageviews ?? {}).filter(
        (v): v is number => typeof v === "number",
      );
      const avg = days.length
        ? days.reduce((a, b) => a + b, 0) / days.length
        : 0;
      out.set(p.title, Math.round(avg * 30));
    }
  }
  return out;
}

export async function liveBranches(
  title: string,
  count: number,
): Promise<Article[]> {
  const links = await liveLinks(title);
  if (!links.length) return [];
  const views = await batchViews(links.slice(0, 200));
  return [...views.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, count)
    .map(([t, v]) => ({ title: t, views: v, vital: false, hub: false }));
}
