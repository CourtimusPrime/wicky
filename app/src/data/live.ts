import { EXCLUDED } from "../core/excluded.ts";
import { leadLinks } from "../core/lead.ts";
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
      const out = new Set<string>();
      let cont: Params = {};
      for (let page = 0; page < 10; page++) {
        const data = await api({
          action: "query",
          generator: "links",
          titles: title,
          gplnamespace: 0,
          gpllimit: "max",
          redirects: 1,
          ...cont,
        });
        for (const p of data.query?.pages ?? [])
          if (
            !p.missing &&
            p.ns === 0 &&
            p.title !== title &&
            !EXCLUDED.has(p.title)
          )
            out.add(p.title);
        if (!data.continue) break;
        cont = data.continue;
      }
      return [...out];
    })();
    linkCache.set(title, hit);
    hit.catch(() => linkCache.delete(title));
  }
  return hit;
}

export async function searchTitles(
  query: string,
  limit = 8,
): Promise<string[]> {
  const data = await api({
    action: "opensearch",
    search: query,
    namespace: 0,
    limit,
    redirects: "resolve",
  });
  return Array.isArray(data?.[1]) ? (data[1] as string[]) : [];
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

export async function describeTitles(titles: string[]): Promise<Article[]> {
  const out: Article[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < titles.length; i += 50) {
    const batch = titles.slice(i, i + 50);
    const q =
      (
        await api({
          action: "query",
          titles: batch.join("|"),
          prop: "pageviews",
          redirects: 1,
        })
      ).query ?? {};
    const hops = [...(q.normalized ?? []), ...(q.redirects ?? [])];
    const pages = new Map<string, any>(
      (q.pages ?? []).map((p: any) => [p.title as string, p]),
    );
    for (const t of batch) {
      const dst = hops.reduce(
        (cur: string, h: any) => (cur === h.from ? h.to : cur),
        t,
      );
      const page = pages.get(dst);
      if (!page || page.missing || page.ns !== 0 || seen.has(dst)) continue;
      seen.add(dst);
      const days = Object.values(page.pageviews ?? {}).filter(
        (v): v is number => typeof v === "number",
      );
      const avg = days.length
        ? days.reduce((a, b) => a + b, 0) / days.length
        : 0;
      out.push({
        title: dst,
        views: Math.round(avg * 30),
        vital: false,
        hub: false,
      });
    }
  }
  return out;
}

export async function liveLead(title: string): Promise<Article[]> {
  const data = await api({
    action: "parse",
    page: title,
    prop: "wikitext",
    section: 0,
    redirects: 1,
  });
  const links = leadLinks(data.parse?.wikitext ?? "").slice(0, 48);
  return (await describeTitles(links)).filter(
    (a) => a.title !== title && !EXCLUDED.has(a.title),
  );
}

export async function liveMore(
  title: string,
  exclude: Set<string>,
  count: number,
): Promise<Article[]> {
  const links = (await liveLinks(title)).filter(
    (l) => !exclude.has(l) && l !== title,
  );
  const described = await describeTitles(links.slice(0, 150));
  return described
    .filter((a) => !exclude.has(a.title))
    .sort((a, b) => b.views - a.views)
    .slice(0, count);
}
