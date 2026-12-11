import { SHARD_COUNT } from "./config.ts";

const encoder = new TextEncoder();

export function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (const byte of encoder.encode(text)) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function shardOf(title: string): number {
  return fnv1a(title) % SHARD_COUNT;
}

export function normalizeTitle(input: string): string {
  const t = input.trim().replace(/_/g, " ").replace(/\s+/g, " ");
  return t ? t[0].toUpperCase() + t.slice(1) : t;
}
