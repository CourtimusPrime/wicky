import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { shardOf } from "../../app/src/core/shard.ts";
import type {
  Practice,
  Schedule,
  Shard,
  ShardRecord,
} from "../../app/src/core/types.ts";

const { values } = parseArgs({
  options: {
    data: { type: "string" },
    debug: { type: "string" },
    out: { type: "string" },
    index: { type: "string", default: "0" },
    depth: { type: "string", default: "2" },
  },
});
if (!values.data || !values.debug || !values.out) {
  console.error(
    "usage: build_slice.ts --data DIR --debug pairs_debug.json --out DIR [--index N] [--depth N]",
  );
  process.exit(2);
}

const dataDir = values.data;
const schedule: Schedule = JSON.parse(
  readFileSync(join(dataDir, "schedule.json"), "utf8"),
);
const debug = JSON.parse(readFileSync(values.debug, "utf8"));
const index = Number(values.index);
const pair = schedule.pairs[index];
const routes = debug[index];
if (!pair || routes.start !== pair.start)
  throw new Error("pair index mismatch between schedule and debug file");

const shardCache = new Map<number, Shard>();
const record = (title: string): ShardRecord | undefined => {
  const n = shardOf(title);
  if (!shardCache.has(n))
    shardCache.set(
      n,
      JSON.parse(readFileSync(join(dataDir, "shards", `${n}.json`), "utf8")),
    );
  return shardCache.get(n)![title];
};

const keep = new Map<string, ShardRecord>();
const add = (title: string) => {
  const rec = record(title);
  if (rec) keep.set(title, rec);
  return rec;
};

let frontier = [pair.start, pair.target];
for (let d = 0; d <= Number(values.depth); d++) {
  const next: string[] = [];
  for (const t of frontier) {
    const rec = keep.get(t) ?? add(t);
    if (rec) next.push(...rec[2].map(([b]) => b));
  }
  frontier = next;
}
for (const t of [...routes.route, ...routes.reverseRoute]) add(t);

const shards = new Map<number, Shard>();
for (const [title, rec] of keep) {
  const n = shardOf(title);
  shards.set(n, { ...(shards.get(n) ?? {}), [title]: rec });
}
mkdirSync(join(values.out, "shards"), { recursive: true });
for (const [n, shard] of shards)
  writeFileSync(join(values.out, "shards", `${n}.json`), JSON.stringify(shard));
writeFileSync(
  join(values.out, "schedule.json"),
  JSON.stringify({ launch: schedule.launch, pairs: [pair] }),
);
writeFileSync(
  join(values.out, "routes.json"),
  JSON.stringify(
    { route: routes.route, reverseRoute: routes.reverseRoute },
    null,
    2,
  ),
);
const practice: Practice = JSON.parse(
  readFileSync(join(dataDir, "practice.json"), "utf8"),
);
const si = practice.titles.indexOf(pair.start);
const ti = practice.titles.indexOf(pair.target);
const picked = [
  ...practice.pairs.filter((p) => p[1] === ti).slice(0, 3),
  ...practice.pairs.filter((p) => p[0] === si).slice(0, 3),
  ...practice.pairs.filter((p) => p[0] !== si && p[1] !== ti).slice(0, 3),
];
const names: string[] = [];
const id = (i: number) => {
  const t = practice.titles[i];
  if (!names.includes(t)) names.push(t);
  return names.indexOf(t);
};
writeFileSync(
  join(values.out, "practice.json"),
  JSON.stringify({
    titles: names,
    pairs: picked.map(([s, t, par]) => [id(s), id(t), par]),
  }),
);
console.error(
  `slice: ${keep.size} articles in ${shards.size} shards for ${pair.start} → ${pair.target}, ${picked.length} practice pairs`,
);
