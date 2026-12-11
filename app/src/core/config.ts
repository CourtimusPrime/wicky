export const POPULAR_VIEWS = 1_000_000;
export const OBSCURE_VIEWS = 1_000;
export const OBSCURITY_WEIGHT = 0.5;
export const HUB_PENALTY = 1;
export const TARGET_LEVEL_MODIFIER = 0;
export const SHARD_COUNT = 4096;
export const BASE_POINTS = 10;
export const BONUS_POINTS = 40;
export const MAX_BRANCHES = 8;
export const MIN_BRANCHES = 5;
export const NO_POINTS_OVER_PAR = 2;

export const TIERS = [
  { name: "Common", color: "#9aa0a6", emoji: "⬜" },
  { name: "Uncommon", color: "#4caf50", emoji: "🟩" },
  { name: "Rare", color: "#3f8fe0", emoji: "🟦" },
  { name: "Epic", color: "#9b59d0", emoji: "🟪" },
  { name: "Legendary", color: "#f2c230", emoji: "🟨" },
] as const;
