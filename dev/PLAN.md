# SixHops: implementation plan

Dec 10, 2026 · source spec: [PRD.md](PRD.md)

## Strategy

Ship a playable vertical slice first, then replace its hand-built data with the real build pipeline. The game loop (expand, sprout, win, share) is the risk; the data pipeline is large but predictable.

Milestones:

- **M1 – Playable slice.** One hardcoded pair, small precomputed subgraph, phone-first client, share card. No backend.
- **M2 – Real data.** Dump-based pipeline produces graph, tiers, hubs, shown branches, par, 30+ daily pairs.
- **M3 – Daily game live.** Daily rotation, streaks, sixhops.xyz deployed.
- **M4 – Reverse challenge.** Backend for challenge IDs and submitted paths, results screen.
- **Post-MVP.** Accounts, domain radar chart, explorer XP, LLM domain labelling.

## Decisions (locked Dec 10, 2026)

| Decision                 | Choice                                                 |
| ------------------------ | ------------------------------------------------------ |
| Hubs (PRD open question) | +1 hop cost, not blocked                               |
| Frontend                 | Vite + TypeScript, canvas pixel renderer, no framework |
| Backend/DB               | Cloudflare Workers + D1                                |
| Hosting                  | Cloudflare Pages at sixhops.xyz                        |

## Build notes (Dec 10, 2026)

- Hosting uses Workers Static Assets (Cloudflare's successor to Pages): one Worker serves `/api/*` and the static client plus data shards in one deploy. Limits checked: 20,000 files and 25 MiB per file on the free plan.
- Graph data is served as 4,096 JSON shards keyed by FNV-1a of the title, covering articles with ≥1,000 monthly views plus all Vital Articles. Everything else falls back to the live Wikipedia API.
- Vital Articles pages live at `Wikipedia:Vital articles/Level 2`, `Level 3` and `Level 4/<Section>`; the `/Level/N` paths are redirects.
- Countries for the hub list come from Wikidata (instance of sovereign state), plus in-degree and date-title rules and `pipeline/config/hubs_add.txt`.
- Pagelinks dump uses `pl_target_id` into `linktarget` (verified on the Dec 2026 dump). The parser reads column positions from each dump's `CREATE TABLE`.
- Phase 1's live-API slice became a fixture extracted from the real build (`pipeline/scripts/build_slice.ts`), used by the e2e tests.
- Hops count every expansion, including backtracking; the share card shows one emoji per article on the final route.
- Dec 2026 dumps write one tuple per line after `INSERT INTO … VALUES`; the parser handles both layouts.
- Citation and authority-control links (ISBN, DOI, PMID…) are never shown as branches: `pipeline/config/excluded.txt`.
- First full build (Dec 3 dump, Nov 2026 pageviews): 7.27M articles, 718M links, 647,763-article universe, 445 hubs, 164 MB of shards, 365 pairs. Graph 4 min 20 s, pageviews 47 s, build 20 s on the thinkpad.

## Phase 1 – Vertical slice (M1)

Deliverables:

1. `pipeline/slice/build_slice.ts`: reuses the live-API code in `sandbox/wiki_path.ts` to crawl outlinks around one pair to depth 3, pulls pageviews from the Wikimedia REST pageviews API, writes `public/data/slice.json`.
2. Client: mind-map canvas, start node with 5–8 branches, tap to expand, type-to-sprout with autocomplete over current node's outlinks, win state, hop counter vs par.
3. Rarity tier colouring (grey/green/blue/purple/gold) and tier per node on win.
4. Share card text exactly matching PRD format; copy-to-clipboard + Web Share API.
5. Pixel art pass: bitmap font, node sprites, expand/sprout animations, sound effects (start with a free chiptune SFX set, swap later).

Done check: on a 375×812 viewport a player can finish the pair in under 3 minutes and copy a share card; Playwright test covers expand → win → share.

Estimate: 3–4 days (1 day data + loop, 1 day mind-map layout, 1–2 days pixel art/sound polish).

## Phase 2 – Build pipeline (M2)

Runs offline, outputs static files. Heavy steps run on the thinkpad (any Docker usage must run there).

### 2a. Link graph

- Source: enwiki `page`, `redirect`, `pagelinks` SQL dumps (pagelinks is roughly 7–10 GB compressed; full parse is hours, not minutes).
- **Verify before writing the parser:** whether current pagelinks rows store target title directly or a `pl_target_id` into a separate `linktarget` table. Download one dump and inspect the schema first.
- Namespace 0 only, redirects resolved, self-links dropped.
- Output: compact binary adjacency (CSR arrays: offsets + targets) keyed by integer page ID, plus a title ↔ ID index.
- Script: `pipeline/graph/` (language chosen with stack; Python or Rust likely faster to write for dump parsing than TS).
- Estimate: 1–2 days including first full run.

### 2b. Pageviews → obscurity and tiers

- Source: Wikimedia monthly pageview dumps. **Verify** which file set gives per-article monthly totals most cheaply before downloading.
- Obscurity: log scale, 0 at ≥1M views/month, 1 at ≤1,000; linear in log10 between.
- Tiers: five bands of obscurity (thresholds tunable in a config file).
- Estimate: 0.5 day.

### 2c. Vital Articles lists

- Scrape `Wikipedia:Vital articles/Level/2`, `/Level/3`, and the `/Level/4/*` subpages via the API; resolve redirects to page IDs.
- Start set: levels 2+3 (~1,000). Target set: level 4 minus levels 2+3 (~9,000).
- Estimate: 0.5 day.

### 2d. Hub list

- Candidates: countries, years, dates, "United States"-type articles, plus any page above an in-degree threshold (top ~0.1%).
- Hand-curated override file for false positives/negatives.
- Applied as +1 hop cost.
- Estimate: 0.5 day.

### 2e. Shown branches: lead-section links (revised Dec 11, 2026)

Par is defined over the links the game shows, so they must be **deterministic and identical in the pipeline and the client**.

- Shown links are each article's lead-section links, in article order. Templates, refs, files and comments are excluded.
- `app/src/core/lead.ts` and `pipeline/graph/src/lead.rs` implement the same extractor. Golden lists in `tests/fixtures/lead/` keep them in step.
- The pipeline reads `enwiki-latest-pages-articles.xml.bz2` (26 GB) and resolves targets through redirects. Shards store up to 48 lead links per article.
- The client shows the first 10, then + reveals 8 at a time. After the lead, + adds the article's other links, most-read first, fetched live.
- Typed topics may use **any** real outlink: this is how skilled players beat par.
- Par: Dijkstra over the full lead-link graph of all 7.27M articles, not just the shard universe.
- First version (ranked 8 by pageviews) replaced after playtest feedback: it felt rigid.

### 2f. Par

- Node-weighted Dijkstra over the shown-branch graph: hop cost = 1 + 0.5 × obscurity(destination). Start node free; target node's obscurity counts on last hop.
- Hub nodes add +1 to hop cost.
- Par = round(total cost) + level modifier (L4 = +0).
- A→B and B→A computed separately.
- Acceptance test: hops landing on obscurity 0, 0.5, 1.0 → 3.75 → par 4 (the PRD example).
- Estimate: 0.5 day.

### 2g. Daily pairs

- Sample start (L2/L3) × target (L4 only) pairs, keep those with par 4–5 in both directions, reject pairs whose shown-graph path is unique (too fragile).
- Write a dated schedule file 90 days ahead; reverse par stored alongside.
- Estimate: 0.5 day.

### 2h. Domain labels (deferred to post-MVP)

Wikidata `instance of` / `subclass of` mapped to ~12 domains, LLM pass for gaps.

Phase 2 done check: pipeline reruns end-to-end from a clean dump download with one command; par unit tests pass; 90 scheduled pairs all have par 4–5.

Phase 2 estimate: 5–7 days, mostly 2a and 2e tuning.

## Phase 3 – Scoring and daily loop (M3, part 1)

- Score: Vital Articles nodes earn base points; off-list nodes earn bonus scaled by obscurity; sum within par +1 cap; zero rarity points at par +2 or more.
- Golf labels: eagle/birdie/par/bogey.
- Daily pair chosen by UTC date from the schedule file; day number from launch date.
- Guest streak in localStorage + anonymous device ID.
- Typed-topic fallback: if a typed title isn't in cached data, check the live API (links from current article) and reject if not linked.
- Estimate: 2 days.

## Phase 4 – Deploy (M3, part 2)

- Static client + sharded data on CDN at sixhops.xyz.
- Pipeline output uploaded as versioned data release; client pins a data version.
- Basic privacy-friendly analytics (completion rate, median time, hops vs par) to tune thresholds.
- Estimate: 1 day.

## Phase 5 – Reverse challenge (M4)

- Backend: create challenge (sender path, pair, direction) → returns challenge ID; submit friend's path; fetch both.
- Flow: share link carries challenge ID → friend plays daily first if not done → plays B→A → results screen with both paths side by side, shared nodes highlighted, one-line verdict.
- Each player scored against own par.
- Server validates submitted paths against the graph (no trust in client scores).
- Estimate: 3 days.

## Post-MVP

- Optional accounts, cross-device streak.
- Domain radar chart, explorer badges/XP (separate from daily score).
- Level 5 targets at +1 par modifier.

## Total estimate

M1 ≈ 4 days · M2 ≈ 6 days · M3 ≈ 3 days · M4 ≈ 3 days → roughly 16 working days to reverse challenge live.

## Risks

- Shown-branch graph too sparse → no par 4–5 pairs. Mitigation: tune branch count and hub rule in 2e before building 2g.
- Dump schema surprises → verify schema in 2a before writing the parser.
- Typed-topic live API latency/rate limits → cache results server-side, send a descriptive User-Agent.
- 3-minute target missed → playtest after M1, tune par weight and branch count.

## Redesign (Dec 11, 2026)

Playtest feedback: the map felt rigid, both visually and in how few options a player had. Changes, modelled on Wikipedia Map:

- Live force-directed layout (`app/src/game/physics.ts`): repulsion, parent springs, label-aware collision, drag to move nodes, pan and pinch.
- Pixel art kept: pixel-circle nodes in tier colours, bitmap-font labels under nodes, chiptune sounds.
- Any expanded node can be selected; typing sprouts from the selected node, and the path back to the start glows.
- Branches are lead-section links plus a + chip for more (see 2e).
- Search bar adds any article (Wikipedia opensearch). Every board article's full link list loads in the background (`generator=links`, redirects resolved, two at a time). Edges are real links between board articles. Cross-links are drawn when they touch a visited article, the selected or hovered article, or a shared reference.
- Shared references: articles that the new article and a board article both link to; up to 3, most-shared first. Citation hubs listed in `pipeline/config/excluded.txt` are never used; the client imports that same file.
- Win: target visited, plus a directed path from the start through visited articles (`Session.routeTo`).
- Open question for playtests: search makes two lucky guesses enough to beat par. Options: search costs 2 hops, or par is recomputed over full links for search-heavy play.

## Guide, practice and calmer layout (Dec 11, 2026)

- Guide component: start and target float centred over the map in the 5×7 pixel font (`app/src/ui/pixeltext.ts`), with screen-reader text. "Replace this" sits under each title, and "Brand New" to the right of the target.
- Practice pairs: `build` writes `practice.json`, 34,716 pre-scored pairs (par 4–5) with at least 4 alternatives per start and per target. Rerolled games are practice: no streak, stats or challenge, and the share card says "practice".
- Layout modelled on Obsidian's graph view (d3-force style): alpha cooling, link strength divided by the smaller endpoint degree, constant repulsion, and zoom toward the cursor.
- Visited articles act as cluster anchors: long-range repulsion between them, scaled by child count, and a 190-unit tether to their parent.
- Labels: deeper levels fade as you zoom out, and labels unrelated to the selected or hovered article dim to 35%.
- No rolling: label overlap is resolved by axis-aligned box collision (position correction, no added momentum) instead of a radial push, and friction rises as the layout cools.
- Clusters: branches have a firm 54-unit tether to their own parent and are never pulled by cross-links. Anchors sit 300 units apart, and nodes in different clusters repel 2.5× harder. Cross-links are drawn only on the glowing path or when they touch the selected or hovered article.
- Asterisk fan-out: each parent's branches get evenly spaced slot angles around it (full circle, with a gap toward the grandparent), and the ring radius grows so each branch gets about 72 units of arc. Collision cools with the layout and uses world-size boxes, so zooming no longer moves nodes. Anchors rest 380 units apart.
