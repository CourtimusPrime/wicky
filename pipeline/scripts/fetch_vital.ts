import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { linksOf, resolveTitles } from "./wiki.ts";

const CONFIG_DIR = join(import.meta.dirname, "..", "config");
const BASE = "Wikipedia:Vital articles/";
const LEVEL_4_SECTIONS = [
  "Arts",
  "Biology and health sciences",
  "Everyday life",
  "Geography",
  "History",
  "Mathematics",
  "People",
  "Philosophy and religion",
  "Physical sciences",
  "Society and social sciences",
  "Technology",
];
const SPARQL_URL = "https://query.wikidata.org/sparql";
const COUNTRIES_QUERY = `SELECT ?article WHERE {
  ?state wdt:P31 wd:Q3624078 .
  ?article schema:about ?state ; schema:isPartOf <https://en.wikipedia.org/> .
}`;

async function collect(pages: string[]): Promise<Set<string>> {
  const raw = new Set<string>();
  for (const page of pages) {
    const links = await linksOf(page);
    if (!links.length) throw new Error(`no links on ${page}`);
    console.error(`${page}: ${links.length} links`);
    for (const l of links) raw.add(l);
  }
  return new Set((await resolveTitles([...raw])).values());
}

async function countries(): Promise<Set<string>> {
  const res = await fetch(
    `${SPARQL_URL}?query=${encodeURIComponent(COUNTRIES_QUERY)}`,
    {
      headers: {
        Accept: "application/sparql-results+json",
        "User-Agent": "SixHopsBuild/0.1 (https://sixhops.xyz)",
      },
    },
  );
  if (!res.ok) throw new Error(`Wikidata HTTP ${res.status}`);
  const data = await res.json();
  const titles = data.results.bindings.map((b: any) =>
    decodeURIComponent(b.article.value.split("/wiki/")[1]).replace(/_/g, " "),
  );
  return new Set((await resolveTitles(titles)).values());
}

function write(name: string, titles: Iterable<string>) {
  const sorted = [...titles].sort();
  writeFileSync(join(CONFIG_DIR, name), `${sorted.join("\n")}\n`);
  console.error(`${name}: ${sorted.length}`);
}

const l23 = await collect([`${BASE}Level 2`, `${BASE}Level 3`]);
const l4 = await collect(LEVEL_4_SECTIONS.map((s) => `${BASE}Level 4/${s}`));
write("vital_23.txt", l23);
write(
  "vital_4.txt",
  [...l4].filter((t) => !l23.has(t)),
);
write("hubs_countries.txt", await countries());
