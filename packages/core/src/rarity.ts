import { CONFIG } from "./config.ts";

export const TIERS = [
  { id: "common", name: "Common", color: "#9aa0a6", emoji: "⬜" },
  { id: "uncommon", name: "Uncommon", color: "#34a853", emoji: "🟩" },
  { id: "rare", name: "Rare", color: "#4285f4", emoji: "🟦" },
  { id: "epic", name: "Epic", color: "#a142f4", emoji: "🟪" },
  { id: "legendary", name: "Legendary", color: "#f9c80e", emoji: "🟨" },
] as const;

export type Tier = (typeof TIERS)[number];
export type TierId = Tier["id"];

/** 0 for famous articles (≥ famousViews/month), 1 for obscure (≤ obscureViews), log scale between. */
export function obscurity(monthlyViews: number, cfg = CONFIG): number {
  const hi = Math.log10(cfg.famousViews);
  const lo = Math.log10(cfg.obscureViews);
  const v = Math.log10(Math.max(monthlyViews, 1));
  return Math.min(1, Math.max(0, (hi - v) / (hi - lo)));
}

export function tierOf(obs: number, cfg = CONFIG): Tier {
  let i = 0;
  while (i < cfg.tierCuts.length && obs >= cfg.tierCuts[i]!) i++;
  return TIERS[i]!;
}

export const tierOfViews = (views: number, cfg = CONFIG) =>
  tierOf(obscurity(views, cfg), cfg);
