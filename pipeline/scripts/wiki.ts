const API_URL = "https://en.wikipedia.org/w/api.php";
const USER_AGENT = "SixHopsBuild/0.1 (https://sixhops.xyz)";
const MAX_RETRIES = 5;

type Params = Record<string, string | number>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function api(params: Params): Promise<any> {
  const query = new URLSearchParams(
    Object.entries({
      ...params,
      format: "json",
      formatversion: 2,
      maxlag: 5,
    }).map(([k, v]) => [k, String(v)]),
  );
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    await sleep(100);
    const res = await fetch(`${API_URL}?${query}`, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(30_000),
    }).catch(() => null);
    if (!res || res.status === 429 || res.status >= 500) {
      await sleep(1000 * 2 ** attempt);
      continue;
    }
    const data = await res.json();
    if (data.error?.code === "maxlag") {
      await sleep(1000 * 2 ** attempt);
      continue;
    }
    if (data.error) throw new Error(JSON.stringify(data.error));
    return data;
  }
  throw new Error("Wikipedia API unavailable after retries");
}

export async function* paged(params: Params): AsyncGenerator<any> {
  let cont: Params = {};
  do {
    const data = await api({ ...params, ...cont });
    yield data;
    cont = data.continue ?? {};
  } while (Object.keys(cont).length);
}

export async function linksOf(title: string, namespace = 0): Promise<string[]> {
  const out: string[] = [];
  for await (const data of paged({
    action: "query",
    titles: title,
    prop: "links",
    pllimit: "max",
    plnamespace: namespace,
    redirects: 1,
  })) {
    for (const page of data.query?.pages ?? [])
      out.push(...(page.links ?? []).map((l: any) => l.title));
  }
  return out;
}

export async function resolveTitles(
  titles: string[],
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < titles.length; i += 50) {
    const batch = titles.slice(i, i + 50);
    const q =
      (await api({ action: "query", titles: batch.join("|"), redirects: 1 }))
        .query ?? {};
    const hops = [...(q.normalized ?? []), ...(q.redirects ?? [])];
    const missing = new Set(
      (q.pages ?? []).filter((p: any) => p.missing).map((p: any) => p.title),
    );
    for (const t of batch) {
      const dst = hops.reduce(
        (cur: string, h: any) => (cur === h.from ? h.to : cur),
        t,
      );
      if (!missing.has(dst)) out.set(t, dst);
    }
  }
  return out;
}
