import type { Tier } from "../core/rarity.ts";

const KEY = "sixhops:v1";

export interface PlayRecord {
  day: number;
  route: string[];
  tiers: Tier[];
  hops: number;
  par: number;
  score: number;
  ms: number;
}

export interface SavedState {
  deviceId: string;
  muted: boolean;
  seenIntro: boolean;
  streak: { count: number; lastDay: number };
  plays: Record<string, PlayRecord>;
  challenges: Record<string, PlayRecord>;
}

function fresh(): SavedState {
  return {
    deviceId: crypto.randomUUID(),
    muted: false,
    seenIntro: false,
    streak: { count: 0, lastDay: 0 },
    plays: {},
    challenges: {},
  };
}

export function load(): SavedState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...fresh(), ...JSON.parse(raw) };
  } catch {
    localStorage.removeItem(KEY);
  }
  const state = fresh();
  save(state);
  return state;
}

export function save(state: SavedState): void {
  localStorage.setItem(KEY, JSON.stringify(state));
}

export function recordPlay(state: SavedState, play: PlayRecord): SavedState {
  const { lastDay, count } = state.streak;
  const streak =
    lastDay === play.day
      ? state.streak
      : { count: lastDay === play.day - 1 ? count + 1 : 1, lastDay: play.day };
  const next = {
    ...state,
    streak,
    plays: { ...state.plays, [play.day]: play },
  };
  save(next);
  return next;
}

export function currentStreak(state: SavedState, today: number): number {
  return state.streak.lastDay >= today - 1 ? state.streak.count : 0;
}
