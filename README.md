# SixHops

Daily browser puzzle: connect two Wikipedia topics by growing a mind map of links. Spec: [dev/PRD.md](dev/PRD.md). Plan: [dev/PLAN.md](dev/PLAN.md).

## Layout

| Path                | What                                                                                                      |
| ------------------- | --------------------------------------------------------------------------------------------------------- |
| `app/`              | Vite + TypeScript client. Canvas pixel renderer, no framework.                                            |
| `app/src/core/`     | Shared rules: rarity, par, scoring, share card, daily schedule, shard hashing. Used by client and Worker. |
| `api/`              | Cloudflare Worker: `/api/*` endpoints on D1, static assets for everything else.                           |
| `pipeline/graph/`   | Rust build pipeline: dump parsing, link graph, pageviews, hubs, shown branches, par, daily pairs.         |
| `pipeline/scripts/` | Node scripts: Vital Articles and country lists, test fixture slice.                                       |
| `pipeline/config/`  | Vital Articles lists and hub overrides.                                                                   |
| `scripts/`          | Data sync and deploy.                                                                                     |
| `tests/e2e/`        | Playwright tests against a fixture slice of real data.                                                    |

## Commands

| Task                            | Command                                                                                                    |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Install                         | `pnpm install`                                                                                             |
| Dev server                      | `pnpm dev` (needs data in `app/public/data`)                                                               |
| Worker locally                  | `pnpm exec wrangler d1 migrations apply sixhops --local`, then `pnpm exec wrangler dev` after `pnpm build` |
| Unit tests                      | `pnpm test`                                                                                                |
| E2E tests                       | `pnpm test:e2e`                                                                                            |
| Typecheck / lint                | `pnpm typecheck` / `pnpm lint`                                                                             |
| Full data build (thinkpad)      | `pipeline/run.sh`                                                                                          |
| Pull built data to this machine | `scripts/sync-data.sh`                                                                                     |
| Deploy                          | `scripts/deploy.sh`                                                                                        |

## Data flow

1. `pipeline/run.sh` downloads the enwiki `page`, `redirect`, `linktarget`, `pagelinks` and `pages-articles` dumps plus one month of pageviews. It builds the full link graph and the lead-link graph: each article's intro links, extracted by the same algorithm as `app/src/core/lead.ts`.
2. Articles with at least `SIXHOPS_MIN_VIEWS` monthly views (default 1,000), plus all Vital Articles, form the universe. Each record stores up to 48 intro links in article order.
3. Records are written to 4,096 JSON shards keyed by FNV-1a of the title. The client fetches one shard per expansion and shows the first 10 links, with + for more.
4. Articles outside the universe, searched articles and full link lists come from the live Wikipedia API.
5. Par is a node-weighted Dijkstra over the lead-link graph: hop cost = 1 + 0.5 × obscurity + 1 for hubs.
6. Daily pairs: level 2/3 start, level 4 target, par 4 to 5 in both directions, each target used once. `practice.json` holds about 35k more scored pairs for the reroll buttons.

## Pipeline environment

| Variable                  | Default                               |
| ------------------------- | ------------------------------------- |
| `SIXHOPS_WORK`            | `~/dev/me/sixhops-data`               |
| `SIXHOPS_PAGEVIEWS_MONTH` | previous month, `YYYY-MM`             |
| `SIXHOPS_LAUNCH`          | tomorrow (UTC), day 1 of the schedule |
| `SIXHOPS_MIN_VIEWS`       | `1000`                                |
| `SIXHOPS_DAYS`            | `365`                                 |
