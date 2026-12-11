import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const CONFIG = join(import.meta.dirname, "..", "wrangler.jsonc");
const PLACEHOLDER = "00000000-0000-0000-0000-000000000000";
const DOMAIN = process.env.SIXHOPS_DOMAIN ?? "sixhops.xyz";

const wrangler = (...args: string[]) =>
  execFileSync("pnpm", ["exec", "wrangler", ...args], { encoding: "utf8" });

let config = readFileSync(CONFIG, "utf8");

if (config.includes(PLACEHOLDER)) {
  const out = wrangler("d1", "create", "sixhops");
  const id = out.match(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/,
  )?.[0];
  if (!id)
    throw new Error(
      `Could not find the database id in wrangler output:\n${out}`,
    );
  config = config.replace(PLACEHOLDER, id);
  console.log(`D1 database created: ${id}`);
} else {
  console.log("D1 database id already set");
}

if (!config.includes('"routes"')) {
  config = config.replace(
    '"observability"',
    `"routes": [{ "pattern": "${DOMAIN}", "custom_domain": true }],\n  "observability"`,
  );
  console.log(`Custom domain route added: ${DOMAIN}`);
} else {
  console.log("Routes already configured");
}

writeFileSync(CONFIG, config);
