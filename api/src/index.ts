import { pairForDay, reversed } from "../../app/src/core/daily.ts";
import { shardOf } from "../../app/src/core/shard.ts";
import type { Schedule } from "../../app/src/core/types.ts";
import {
  checkRoute,
  type LinkCheck,
  parseStart,
  parseSubmission,
  type Submission,
  shownInShard,
} from "./validate.ts";

const WIKI_API = "https://en.wikipedia.org/w/api.php";
const USER_AGENT = "SixHops/0.1 (https://sixhops.xyz)";
const MAX_BODY = 16_384;
const ID_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
const fail = (error: string, status = 400) => json({ error }, status);

async function asset<T>(
  env: Env,
  origin: string,
  path: string,
): Promise<T | null> {
  const res = await env.ASSETS.fetch(new Request(`${origin}${path}`));
  return res.ok ? ((await res.json()) as T) : null;
}

function linkChecker(env: Env, origin: string): LinkCheck {
  return async (from, to) => {
    const res = await env.ASSETS.fetch(
      new Request(`${origin}/data/shards/${shardOf(from)}.json`),
    );
    if (res.ok && shownInShard(await res.text(), from, to)) return true;
    let cont: Record<string, string> = {};
    for (let page = 0; page < 6; page++) {
      const params = new URLSearchParams({
        action: "query",
        format: "json",
        formatversion: "2",
        generator: "links",
        titles: from,
        gplnamespace: "0",
        gpllimit: "max",
        redirects: "1",
        ...cont,
      });
      const res = await fetch(`${WIKI_API}?${params}`, {
        headers: { "User-Agent": USER_AGENT },
      });
      if (!res.ok) throw new Error(`Wikipedia HTTP ${res.status}`);
      const data = (await res.json()) as any;
      if ((data.query?.pages ?? []).some((p: any) => p.title === to))
        return true;
      if (!data.continue) return false;
      cont = data.continue;
    }
    return false;
  };
}

async function readSubmission(req: Request): Promise<Submission | string> {
  const text = await req.text();
  if (text.length > MAX_BODY) return "Body too large";
  try {
    return parseSubmission(JSON.parse(text));
  } catch {
    return "Body must be JSON";
  }
}

function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return [...bytes].map((b) => ID_ALPHABET[b % ID_ALPHABET.length]).join("");
}

interface ChallengeRow {
  id: string;
  day: number;
  sender_device: string;
  sender: string;
  reply_device: string | null;
  reply: string | null;
}

function side(s: Submission) {
  return JSON.stringify({
    route: s.route,
    tiers: s.tiers,
    hops: s.hops,
    par: s.par,
    score: s.score,
  });
}

function present(
  row: ChallengeRow,
  pairStart: string,
  pairTarget: string,
  device: string,
) {
  return {
    id: row.id,
    day: row.day,
    start: pairStart,
    target: pairTarget,
    sender: JSON.parse(row.sender),
    reply: row.reply ? JSON.parse(row.reply) : null,
    isSender: row.sender_device === device,
  };
}

async function handle(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const parts = url.pathname.split("/").filter(Boolean).slice(1);
  const schedule = await asset<Schedule>(
    env,
    url.origin,
    "/data/schedule.json",
  );
  if (!schedule) return fail("Schedule unavailable", 503);
  const linked = linkChecker(env, url.origin);

  if (req.method === "POST" && parts[0] === "plays" && parts.length === 1) {
    const s = await readSubmission(req);
    if (typeof s === "string") return fail(s);
    const problem = await checkRoute(s, pairForDay(schedule, s.day), linked);
    if (problem) return fail(problem, 422);
    await env.DB.prepare(
      "INSERT OR IGNORE INTO plays (day, device, route, tiers, hops, par, score, ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
      .bind(
        s.day,
        s.deviceId,
        JSON.stringify(s.route),
        JSON.stringify(s.tiers),
        s.hops,
        s.par,
        s.score,
        s.ms,
      )
      .run();
    return json({ ok: true });
  }

  if (req.method === "POST" && parts[0] === "starts" && parts.length === 1) {
    let body: unknown;
    try {
      body = JSON.parse(await req.text());
    } catch {
      return fail("Body must be JSON");
    }
    const start = parseStart(body);
    if (typeof start === "string") return fail(start);
    await env.DB.prepare(
      "INSERT OR IGNORE INTO starts (day, device) VALUES (?, ?)",
    )
      .bind(start.day, start.deviceId)
      .run();
    return json({ ok: true });
  }

  if (req.method === "GET" && parts[0] === "stats" && parts.length === 2) {
    const day = Number(parts[1]);
    if (!Number.isInteger(day) || day < 1) return fail("Invalid day");
    const [summary, starts, median] = await env.DB.batch<
      Record<string, number>
    >([
      env.DB.prepare(
        "SELECT COUNT(*) AS plays, COALESCE(SUM(hops <= par), 0) AS atOrUnderPar, COALESCE(AVG(hops), 0) AS averageHops FROM plays WHERE day = ?",
      ).bind(day),
      env.DB.prepare(
        "SELECT COUNT(*) AS starts FROM starts WHERE day = ?",
      ).bind(day),
      env.DB.prepare(
        "SELECT ms AS medianMs FROM plays WHERE day = ?1 AND ms > 0 ORDER BY ms LIMIT 1 OFFSET (SELECT COUNT(*) FROM plays WHERE day = ?1 AND ms > 0) / 2",
      ).bind(day),
    ]);
    const s = summary.results[0];
    const started = starts.results[0]?.starts ?? 0;
    return json({
      ...s,
      starts: started,
      completionRate: started ? Math.min(1, s.plays / started) : null,
      medianMs: median.results[0]?.medianMs ?? null,
    });
  }

  if (parts[0] === "challenges") {
    if (req.method === "POST" && parts.length === 1) {
      const s = await readSubmission(req);
      if (typeof s === "string") return fail(s);
      const pair = pairForDay(schedule, s.day);
      const problem = await checkRoute(s, pair, linked);
      if (problem) return fail(problem, 422);
      const id = newId();
      await env.DB.prepare(
        "INSERT INTO challenges (id, day, sender_device, sender) VALUES (?, ?, ?, ?)",
      )
        .bind(id, s.day, s.deviceId, side(s))
        .run();
      return json({ id }, 201);
    }

    const id = parts[1];
    if (!id || !/^[a-z0-9]{10}$/.test(id)) return fail("Invalid challenge id");
    const row = await env.DB.prepare("SELECT * FROM challenges WHERE id = ?")
      .bind(id)
      .first<ChallengeRow>();
    if (!row) return fail("Challenge not found", 404);
    const pair = pairForDay(schedule, row.day);

    if (req.method === "GET" && parts.length === 2) {
      return json(
        present(
          row,
          pair.start,
          pair.target,
          url.searchParams.get("device") ?? "",
        ),
      );
    }

    if (req.method === "POST" && parts.length === 3 && parts[2] === "reply") {
      const s = await readSubmission(req);
      if (typeof s === "string") return fail(s);
      if (s.deviceId === row.sender_device)
        return fail("You can't answer your own challenge", 403);
      if (s.day !== row.day) return fail("Wrong day for this challenge");
      if (row.reply && row.reply_device !== s.deviceId)
        return fail("Someone already answered this challenge", 409);
      const problem = await checkRoute(s, reversed(pair), linked);
      if (problem) return fail(problem, 422);
      await env.DB.prepare(
        "UPDATE challenges SET reply_device = ?, reply = ?, replied_at = datetime('now') WHERE id = ? AND (reply_device IS NULL OR reply_device = ?)",
      )
        .bind(s.deviceId, side(s), id, s.deviceId)
        .run();
      const updated = await env.DB.prepare(
        "SELECT * FROM challenges WHERE id = ?",
      )
        .bind(id)
        .first<ChallengeRow>();
      return json(present(updated!, pair.start, pair.target, s.deviceId));
    }
  }

  return fail("Not found", 404);
}

export default {
  async fetch(req, env): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    try {
      return await handle(req, env);
    } catch (err) {
      console.error(err);
      return fail("Something went wrong", 500);
    }
  },
} satisfies ExportedHandler<Env>;
