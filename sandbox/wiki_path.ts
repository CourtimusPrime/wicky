const API_URL = "https://en.wikipedia.org/w/api.php";
const BATCH_SIZE = 50;
const MAX_RETRIES = 5;

type Visited = Map<string, [parent: string | null, depth: number]>;
type Params = Record<string, string | number>;

const cache = new Map<string, string | null>();
const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
const unique = <T>(xs: T[]) => [...new Set(xs)];
const batches = <T>(xs: T[]) =>
  Array.from({ length: Math.ceil(xs.length / BATCH_SIZE) }, (_, i) =>
    xs.slice(i * BATCH_SIZE, (i + 1) * BATCH_SIZE),
  );

async function api(params: Params): Promise<any> {
  const query = new URLSearchParams(
    Object.entries({
      ...params,
      format: "json",
      formatversion: 2,
      maxlag: 5,
    }).map(([k, v]) => [k, String(v)]),
  );
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    await sleep(0.25);
    try {
      const res = await fetch(`${API_URL}?${query}`, {
        headers: { "User-Agent": "WikiShortestPath/1.0 (sandbox script)" },
        signal: AbortSignal.timeout(30_000),
      });
      if (res.status === 429 || res.status === 503) {
        const wait = res.headers.get("Retry-After") ?? "";
        await sleep(/^\d+$/.test(wait) ? Number(wait) + 1 : 2 ** attempt);
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.error?.code === "maxlag") {
        await sleep(2 ** attempt);
        continue;
      }
      if (data.error) throw new Error(JSON.stringify(data.error));
      return data;
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.startsWith("HTTP ") || err.message.startsWith("{"))
      )
        throw err;
      await sleep(2 ** attempt);
    }
  }
  throw new Error("Wikipedia API unavailable after retries");
}

async function resolve(titles: string[]): Promise<Map<string, string | null>> {
  for (const batch of batches(unique(titles).filter((t) => !cache.has(t)))) {
    const q =
      (await api({ action: "query", titles: batch.join("|"), redirects: 1 }))
        .query ?? {};
    const hops = [...(q.normalized ?? []), ...(q.redirects ?? [])];
    const missing = new Set<string>(
      (q.pages ?? []).filter((p: any) => p.missing).map((p: any) => p.title),
    );
    for (const t of batch) {
      const dst = hops.reduce((cur, h) => (cur === h.from ? h.to : cur), t);
      cache.set(t, missing.has(dst) ? null : dst);
    }
  }
  return new Map(titles.map((t) => [t, cache.get(t) ?? null]));
}

async function neighbors(
  titles: string[],
  forward: boolean,
): Promise<Map<string, string[]>> {
  const [prop, cont] = forward
    ? ["links", "plcontinue"]
    : ["linkshere", "lhcontinue"];
  const extra: Params = forward
    ? { prop, pllimit: "max", plnamespace: 0 }
    : { prop, lhlimit: "max", lhnamespace: 0, lhshow: "!redirect" };
  const result = new Map<string, string[]>(titles.map((t) => [t, []]));
  for (const batch of batches(titles)) {
    const params: Params = {
      action: "query",
      titles: batch.join("|"),
      ...extra,
    };
    do {
      const data = await api(params);
      for (const page of data.query?.pages ?? [])
        result
          .get(page.title)
          ?.push(...(page[prop] ?? []).map((l: any) => l.title));
      if (data.continue?.[cont]) params[cont] = data.continue[cont];
      else break;
    } while (true);
  }
  if (forward) {
    const resolved = await resolve([...result.values()].flat());
    for (const [parent, links] of result)
      result.set(
        parent,
        unique(
          links
            .map((n) => resolved.get(n))
            .filter((r): r is string => !!r && r !== parent),
        ),
      );
  }
  return result;
}

async function expand(
  queue: string[],
  seen: Visited,
  other: Visited,
  forward: boolean,
): Promise<string | null> {
  let best: [number, string] | null = null;
  for (const [parent, children] of await neighbors(queue.splice(0), forward)) {
    for (const child of children) {
      if (!seen.has(child)) {
        seen.set(child, [parent, seen.get(parent)![1] + 1]);
        queue.push(child);
      }
      const o = other.get(child);
      if (o && (!best || seen.get(child)![1] + o[1] < best[0]))
        best = [seen.get(child)![1] + o[1], child];
    }
  }
  return best?.[1] ?? null;
}

const chain = (node: string | null, seen: Visited) => {
  const out: string[] = [];
  for (; node !== null; node = seen.get(node)![0]) out.push(node);
  return out;
};

async function findShortestPath(
  from: string,
  to: string,
  log?: (msg: string) => void,
): Promise<string[] | null> {
  const resolved = await resolve([from, to]);
  for (const [title, target] of resolved)
    if (!target) throw new Error(`Page not found: ${title}`);
  const [start, end] = [resolved.get(from)!, resolved.get(to)!];
  if (start === end) return [start];

  const fwd: Visited = new Map([[start, [null, 0]]]);
  const bwd: Visited = new Map([[end, [null, 0]]]);
  const fq = [start];
  const bq = [end];
  while (fq.length && bq.length) {
    const forward = fq.length <= bq.length;
    const queue = forward ? fq : bq;
    log?.(
      `expanding ${forward ? "forward" : "backward"} frontier of ${queue.length} pages`,
    );
    const meeting = await expand(
      queue,
      forward ? fwd : bwd,
      forward ? bwd : fwd,
      forward,
    );
    if (meeting)
      return [
        ...chain(meeting, fwd).reverse(),
        ...chain(bwd.get(meeting)![0], bwd),
      ];
  }
  return null;
}

const args = process.argv.slice(2);
const quiet = args.some((a) => a === "-q" || a === "--quiet");
const [start, end, ...rest] = args.filter((a) => a !== "-q" && a !== "--quiet");
if (!start || !end || rest.length) {
  console.error("usage: wiki_path.ts [-q] <start> <end>");
  process.exit(1);
}
try {
  const path = await findShortestPath(
    start,
    end,
    quiet ? undefined : (m) => console.error(m),
  );
  if (!path) {
    console.log("No path found.");
    process.exit(2);
  }
  console.log(`Hops: ${path.length - 1}\n${path.join(" -> ")}`);
} catch (err) {
  console.error(`error: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}
