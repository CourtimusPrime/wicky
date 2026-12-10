import { CONFIG } from "./config.ts";
import { obscurity, tierOf, type Tier } from "./rarity.ts";

export interface ScoredNode {
  title: string;
  monthlyViews: number;
  /** Vital Articles level 1 to 5, or null if off-list. */
  vitalLevel: number | null;
}

export type Label = "eagle" | "birdie" | "par" | "bogey" | "finished";

export function nodePoints(node: ScoredNode, cfg = CONFIG): number {
  if (node.vitalLevel != null) return cfg.points.base;
  const o = obscurity(node.monthlyViews, cfg);
  return cfg.points.base + Math.round(cfg.points.obscurityBonus * o);
}

export function labelFor(hops: number, par: number): Label {
  const d = hops - par;
  if (d <= -2) return "eagle";
  if (d === -1) return "birdie";
  if (d === 0) return "par";
  if (d === 1) return "bogey";
  return "finished";
}

export interface ScoreResult {
  hops: number;
  par: number;
  label: Label;
  /** Points per path node (start excluded); all 0 past the cap. */
  points: number[];
  tiers: Tier[];
  total: number;
  /** False when hops > par + maxOverParForPoints. */
  earnsPoints: boolean;
}

/**
 * @param pathNodes nodes on the winning path after the start, target last.
 * @param hops every expansion the player made, dead ends included.
 */
export function scorePlay(
  pathNodes: ScoredNode[],
  hops: number,
  par: number,
  cfg = CONFIG,
): ScoreResult {
  const earnsPoints = hops <= par + cfg.maxOverParForPoints;
  const points = pathNodes.map((n) => (earnsPoints ? nodePoints(n, cfg) : 0));
  return {
    hops,
    par,
    label: labelFor(hops, par),
    points,
    tiers: pathNodes.map((n) => tierOf(obscurity(n.monthlyViews, cfg), cfg)),
    total: points.reduce((a, b) => a + b, 0),
    earnsPoints,
  };
}
