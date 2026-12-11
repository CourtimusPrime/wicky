import {
  HUB_PENALTY,
  OBSCURE_VIEWS,
  OBSCURITY_WEIGHT,
  POPULAR_VIEWS,
  TIERS,
} from "./config.ts";

export type Tier = 0 | 1 | 2 | 3 | 4;

const HIGH = Math.log10(POPULAR_VIEWS);
const LOW = Math.log10(OBSCURE_VIEWS);

export function obscurity(views: number): number {
  if (views >= POPULAR_VIEWS) return 0;
  if (views <= OBSCURE_VIEWS) return 1;
  return (HIGH - Math.log10(views)) / (HIGH - LOW);
}

export function tierOf(views: number): Tier {
  return Math.min(
    TIERS.length - 1,
    Math.floor(obscurity(views) * TIERS.length),
  ) as Tier;
}

export function hopCost(views: number, hub: boolean): number {
  return 1 + OBSCURITY_WEIGHT * obscurity(views) + (hub ? HUB_PENALTY : 0);
}
