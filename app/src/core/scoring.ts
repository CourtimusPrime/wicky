import {
  BASE_POINTS,
  BONUS_POINTS,
  NO_POINTS_OVER_PAR,
  TIERS,
} from "./config.ts";
import { obscurity, type Tier, tierOf } from "./rarity.ts";
import type { Article } from "./types.ts";

export type Verdict = "eagle" | "birdie" | "par" | "bogey" | "over";

export function nodePoints(a: Article): number {
  return a.vital
    ? BASE_POINTS
    : BASE_POINTS + Math.round(BONUS_POINTS * obscurity(a.views));
}

export function verdict(hops: number, par: number): Verdict {
  const diff = hops - par;
  if (diff <= -2) return "eagle";
  if (diff === -1) return "birdie";
  if (diff === 0) return "par";
  if (diff === 1) return "bogey";
  return "over";
}

export function score(route: Article[], hops: number, par: number): number {
  if (hops - par >= NO_POINTS_OVER_PAR) return 0;
  return route.slice(1).reduce((sum, a) => sum + nodePoints(a), 0);
}

export function routeTiers(route: Article[]): Tier[] {
  return route.slice(1).map((a) => tierOf(a.views));
}

export function shareText(
  day: number,
  hops: number,
  par: number,
  tiers: Tier[],
  link?: string,
): string {
  const lines = [
    `Day ${day} · ${hops} hops (par ${par})`,
    tiers.map((t) => TIERS[t].emoji).join(""),
  ];
  if (link) lines.push(link);
  return lines.join("\n");
}

export function practiceShareText(
  hops: number,
  par: number,
  tiers: Tier[],
): string {
  return [
    `SixHops practice · ${hops} hops (par ${par})`,
    tiers.map((t) => TIERS[t].emoji).join(""),
  ].join("\n");
}
