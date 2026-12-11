import type { DailyPair, Schedule } from "./types.ts";

const DAY_MS = 86_400_000;

export function utcDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function dayNumber(schedule: Schedule, date: Date): number {
  const launch = Date.parse(`${schedule.launch}T00:00:00Z`);
  const today = Date.parse(`${utcDateKey(date)}T00:00:00Z`);
  return Math.max(1, Math.floor((today - launch) / DAY_MS) + 1);
}

export function pairForDay(schedule: Schedule, day: number): DailyPair {
  return schedule.pairs[(day - 1) % schedule.pairs.length];
}

export function reversed(pair: DailyPair): DailyPair {
  return {
    start: pair.target,
    target: pair.start,
    par: pair.reversePar,
    reversePar: pair.par,
  };
}
