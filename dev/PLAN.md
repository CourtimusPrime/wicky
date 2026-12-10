# SixHops: implementation plan

Source spec: [PRD.md](./PRD.md). This plan turns it into milestones, fills the gaps the PRD leaves open with labeled defaults, and lists what still needs a decision.

## 1. Decisions this plan makes (change any of them)

| Topic | Default | Why |
|---|---|---|
| Language | TypeScript for game logic, API and web; Python for the dump pipeline | One rules engine shared by client and server; Python + DuckDB is the fastest way through multi-GB dumps |
| Repo shape | pnpm workspace: `packages/core`, `apps/api`, `apps/web`, `pipeline/` | Core rules imported by both api and web, so par and score can't drift |
| Web | Vite + React + PixiJS (canvas mind map), pixel font (Silkscreen or Press Start 2P, both OFL) | React for menus and sheets, Pixi for smooth pixel animation on phones |
| API | Hono on Node 22 | Small, fast, runs anywhere on Railway |
| Graph store | Read-only SQLite file on a Railway volume (`graph.sqlite`) | Graph is static per build; no DB server; ~1.5 GB with packed adjacency |
| Game data | Railway Postgres via Drizzle (challenges, submitted paths, stats, accounts) | Small, relational, needs writes |
| Hubs (open question) | **Block outright** as middle nodes: never shown as branches, typing one gives a "Too broad!" toast | Simpler rule, simpler par, kills the "go to a country" exploit completely. +1 cost can be added later as a flag |
| Hop counting | Every expansion (tap or typed sprout) is one hop, including dead ends | PRD: "each click does". Exploring has a cost, so expand-everything isn't free |
| Which links count | Links in the article body (parsed from wikitext), not navbox or template links | Navboxes add hundreds of loosely related links per page and turn everything into a hub |
| Pageviews | Mean of the last 3 monthly dumps | Damps one-off news spikes that would flip a node's tier |
| Daily rollover | Player's local midnight; day number = days since launch | Same feel as other daily puzzles; server accepts ±1 day around UTC |
| Pipeline host | mini-pc | Needs ~150 GB disk and hours of CPU; can't run in a cloud dev session |

## 2. Rules as code (the spec for `packages/core`)

All constants live in one `config.ts` so playtest tuning is a one-line change.

- **Obscurity** `o(v) = clamp((log10(1e6) − log10(max(v,1))) / 3, 0, 1)` where `v` = monthly views. 1M+ views → 0, ≤1,000 → 1.
- **Tier** from `o`: Common < 0.2 ≤ Uncommon < 0.4 ≤ Rare < 0.6 ≤ Epic < 0.8 ≤ Legendary. Emoji: ⬜ 🟩 🟦 🟪 🟨.
- **Hop cost** `1 + 0.5 × o(landing node)`.
- **Par** = `round(cheapest route cost) + levelModifier` (level 4 targets: +0). Dijkstra over the *shown-branch graph* (see below), hubs removed. Computed per direction.
- **Node points** (nodes after the start, target included): Vital node (any level) = 10. Off-list node = 10 + round(40 × o).
- **Score** = sum of path node points if `hops ≤ par + 1`, else 0 (still a finish).
- **Label** by `hops − par`: ≤ −2 eagle, −1 birdie, 0 par, +1 bogey, ≥ +2 "finished" (no points).
- **Shown branches**: a deterministic function of the article, not the day, so par is stable. Take body links in article order, drop hubs, redirects and non-articles, then pick 6 (configurable 5 to 8): first 3 from the lead section, the rest spread across domains, tie-break by pageviews. Typed sprouts may use *any* body link, which is how skilled players beat par.
- **Path validation** (server side, authoritative): every hop is a body link of its parent, no hubs, ends at target, hop count = expansions submitted.

Golden test vectors (`core/test/vectors.json`) are checked by both the TS core and the Python pipeline so the two par implementations can never disagree.

## 3. Data pipeline (`pipeline/`, runs on mini-pc)

Inputs, all from dumps.wikimedia.org unless noted:

| Step | Input | Output |
|---|---|---|
| 1. Pages + redirects | `enwiki-*-page.sql.gz`, `redirect.sql.gz` | `pages.parquet` (id, title, is_redirect, target) |
| 2. Link graph | `enwiki-*-pages-articles-multistream.xml.bz2` | `links.parquet` (src, dst, ord, in_lead) after redirect resolution, namespace 0 only |
| 3. Pageviews | `other/pageview_complete/monthly/…-user.bz2` × 3 months | views, obscurity, tier per page |
| 4. Vital lists | `Wikipedia:Vital articles` L2/L3/L4 pages via the API | vital_level per page |
| 5. Domains | `page_props.sql.gz` (page → Wikidata QID), Wikidata truthy dump filtered to P31/P279, hand mapping of top ~500 classes to ~10 domains, Claude Haiku batch for leftovers | domain per page |
| 6. Hubs | Wikidata classes (country, sovereign state, year, decade, century, calendar date, language), `List of …` pages, top in-degree outliers | is_hub per page |
| 7. Shown branches | links + tiers + domains + hubs | `branches` table (≤ 8 per page) |
| 8. Daily pairs | Start pool: V2 ∪ V3 minus hubs. Target pool: V4 minus V2/V3, minus hubs. Sample, keep pairs with par A→B in [4,5] and B→A reachable with par ≤ 7, no repeats, domain variety across a week | `schedule.json` for the next 365 days |
| 9. Pack | all of the above | `graph.sqlite`: `page`, `branches`, `links_blob` (sorted uint32 ids per page), `title_fts` |

Run as `make all` with each step cached on disk, so a monthly rebuild only redoes what changed. Upload `graph.sqlite` to the Railway volume, then hot-swap by file rename.

**Dev graph:** a hand-sized fixture (~300 nodes, real titles, fake views) checked into `packages/core/fixtures/` so web and api work never waits on the pipeline.

## 4. API (`apps/api`)

| Endpoint | Returns |
|---|---|
| `GET /api/daily/:date` | day number, start, target (title, tier, domain), par, start branches |
| `GET /api/node/:id` | shown branches + full linked-title list (for typed-sprout autocomplete on device) |
| `POST /api/play` | submitted expansions → validated path, hops, label, score, share text; stores result |
| `POST /api/challenge` | creates reverse challenge from a play → challenge id |
| `GET /api/challenge/:id` | both players' paths, shared nodes, verdict (sender sees results on reopen) |
| `GET /api/stats/:date` | par distribution, most common path nodes (post-play only, spoiler free) |

Live Wikipedia API is only a fallback when a typed title isn't in `graph.sqlite` (new article since the build), cached in Postgres for 30 days.

## 5. Web client (`apps/web`)

- **Screens:** Home (today's pair, streak) → Play (mind map) → Result (label, score, tier strip, share) → Challenge result (side by side).
- **Mind map:** start node center, branches fan out radially, expanded nodes push siblings away (simple force layout settled per expansion, then frozen so nothing jitters). Pan and pinch-zoom, auto-follow newest node. Target pinned as a ghost node at the edge so the goal is always visible.
- **Typed sprout:** bottom input with local fuzzy match against the current node's full link list; invalid entries shake, hubs show "Too broad!".
- **Pixel style:** render at integer scale, `image-rendering: pixelated`, 9-slice pixel node frames tinted by tier, 2 to 4 frame sprout and pop animations, tween positions at 60 fps but snap to whole pixels.
- **Sound:** 6 to 8 short sfx generated with a jsfxr-style tool (tap, sprout, invalid, rare find, legendary find, win, fail), mute toggle remembered.
- **Share:** Web Share API on phones, clipboard fallback. Text exactly as the PRD card plus `sixhops.xyz/c/<id>`.
- **Guest state:** localStorage streak, played days, anonymous device id (UUID).

## 6. Reverse challenge

1. After finishing, the share link carries a challenge id tied to the sender's play.
2. Friend opens it: if they haven't played today's daily, they play it first; then B→A unlocks.
3. Friend's B→A play is scored against B→A par.
4. Result screen: both paths side by side, shared nodes highlighted, one-line verdict (e.g. "You beat their par by 1, they found more Legendaries").
5. Sender reopens the same link to see the result; their device id marks them as sender.

## 7. Accounts and profile (later milestone)

- Optional sign-in by email magic link; on first sign-in, merge the guest device's streak and history.
- Radar chart of domains travelled (all-time and last 30 days).
- Explorer XP and badges for passing through rarely used domains, stored and shown separately from daily score.

## 8. Milestones

| # | Milestone | Needs network to Wikipedia? | Done when |
|---|---|---|---|
| M1 | Repo scaffold + `packages/core` rules with tests and golden vectors | No | All rules in §2 implemented, `pnpm test` green |
| M2 | Dev fixture graph + API on fixture | No | Daily, node, play endpoints work end to end against fixture |
| M3 | Playable web client on fixture (no art yet) | No | Can win today's fixture pair on a phone in under 3 minutes |
| M4 | Pipeline steps 1 to 9 on mini-pc, real `graph.sqlite` | Yes (mini-pc) | Daily schedule for 365 days, par sanity report |
| M5 | Pixel art, animation, sfx, share card | No | Feels done on iPhone Safari and Android Chrome |
| M6 | Reverse challenge | No | Two devices complete a challenge round trip |
| M7 | Railway deploy, sixhops.xyz, Postgres, volume, monthly rebuild job | Yes | Public URL serves the daily |
| M8 | Playtest and tune (thresholds, 0.5 weight, branch count, hubs) | No | Median session < 3 min, par hit rate 30 to 50% |
| M9 | Accounts, radar chart, explorer XP | No | Guest to account merge works |

## 9. Risks and things to watch

- **Scoring pulls against par.** Score is a sum of node points, so a bogey through obscure nodes can outscore a par. If playtests show players padding to par +1, switch to average node points × a par bonus. Flagged once, implemented as the PRD says.
- **Par depends on branch selection.** Any change to how the 6 branches are chosen changes every par. Freeze the algorithm before generating the schedule; version it in `graph.sqlite`.
- **Wikitext link parsing** misses links produced by templates inside prose (e.g. `{{convert}}`, `{{main}}`). Acceptable; `{{main|X}}` and `{{see also|X}}` are worth special-casing.
- **Article drift.** Live Wikipedia changes; the game uses the build snapshot. Show "as of <build month>" in the footer.
- **Graph size on Railway.** ~1.5 GB SQLite needs a volume; confirm the plan's volume size limit before M7.

## 10. Open questions for Court/Declan

1. Hubs: block (plan default) or +1 hop?
2. Do dead-end expansions count as hops (plan default: yes)?
3. Share card with dead ends: path nodes only (default) or include ⬛ for dead ends?
4. Stack in §1: OK to proceed?
