import type { Tier } from "./rarity.ts";

export interface ShareInput {
  day: number;
  hops: number;
  par: number;
  tiers: Tier[];
  url?: string;
}

/** Spoiler free: day, hops vs par, one emoji per path node, challenge link. */
export function shareText({ day, hops, par, tiers, url }: ShareInput): string {
  const lines = [
    `Day ${day} · ${hops} ${hops === 1 ? "hop" : "hops"} (par ${par})`,
    tiers.map((t) => t.emoji).join(""),
  ];
  if (url) lines.push(url);
  return lines.join("\n");
}
