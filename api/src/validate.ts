import { BASE_POINTS, BONUS_POINTS, TIERS } from "../../app/src/core/config.ts";
import type { DailyPair } from "../../app/src/core/types.ts";

export interface Submission {
  day: number;
  route: string[];
  tiers: number[];
  hops: number;
  par: number;
  score: number;
  deviceId: string;
  ms: number;
}

const MAX_ROUTE = 40;
const MAX_TITLE = 256;

const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

export function parseSubmission(body: unknown): Submission | string {
  if (!body || typeof body !== "object") return "Body must be a JSON object";
  const b = body as Record<string, unknown>;
  if (!isInt(b.day, 1, 100_000)) return "Invalid day";
  if (
    !Array.isArray(b.route) ||
    b.route.length < 2 ||
    b.route.length > MAX_ROUTE ||
    !b.route.every(
      (t) => typeof t === "string" && t.length > 0 && t.length <= MAX_TITLE,
    )
  )
    return "Invalid route";
  if (
    !Array.isArray(b.tiers) ||
    b.tiers.length !== b.route.length - 1 ||
    !b.tiers.every((t) => isInt(t, 0, TIERS.length - 1))
  )
    return "Invalid tiers";
  if (!isInt(b.hops, 1, 500)) return "Invalid hops";
  if (!isInt(b.par, 1, 20)) return "Invalid par";
  if (!isInt(b.score, 0, (BASE_POINTS + BONUS_POINTS) * MAX_ROUTE))
    return "Invalid score";
  if (typeof b.deviceId !== "string" || !/^[0-9a-f-]{36}$/i.test(b.deviceId))
    return "Invalid device";
  const ms = b.ms ?? 0;
  if (!isInt(ms, 0, 86_400_000)) return "Invalid time";
  return {
    day: b.day,
    route: b.route as string[],
    tiers: b.tiers as number[],
    hops: b.hops,
    par: b.par,
    score: b.score,
    deviceId: b.deviceId,
    ms,
  };
}

export function parseStart(
  body: unknown,
): { day: number; deviceId: string } | string {
  if (!body || typeof body !== "object") return "Body must be a JSON object";
  const b = body as Record<string, unknown>;
  if (!isInt(b.day, 1, 100_000)) return "Invalid day";
  if (typeof b.deviceId !== "string" || !/^[0-9a-f-]{36}$/i.test(b.deviceId))
    return "Invalid device";
  return { day: b.day, deviceId: b.deviceId };
}

export type LinkCheck = (from: string, to: string) => Promise<boolean>;

export async function checkRoute(
  s: Submission,
  pair: DailyPair,
  linked: LinkCheck,
): Promise<string | null> {
  if (s.route[0] !== pair.start || s.route.at(-1) !== pair.target)
    return "Route doesn't match the puzzle";
  if (s.par !== pair.par) return "Par doesn't match the puzzle";
  if (new Set(s.route).size !== s.route.length)
    return "Route repeats an article";
  if (s.hops < s.route.length - 1)
    return "Hop count is lower than the route length";
  for (let i = 0; i + 1 < s.route.length; i++) {
    if (!(await linked(s.route[i], s.route[i + 1])))
      return `${s.route[i]} doesn't link to ${s.route[i + 1]}`;
  }
  return null;
}

export function shownInShard(
  shardText: string,
  from: string,
  to: string,
): boolean {
  const start = shardText.indexOf(`${JSON.stringify(from)}:[`);
  if (start < 0) return false;
  const end = shardText.indexOf("]]", start);
  if (end < 0) return false;
  return shardText.slice(start, end + 2).includes(`[${JSON.stringify(to)},`);
}
