# Wikipedia mind-map game: one-page spec

Dec 10, 2026 · @Declan Ash-Dale

## Concept

A daily browser puzzle: connect two well-known topics by growing a mind map of Wikipedia links. The map is a live, physics-driven web you can drag and pan, in the spirit of Wikipedia Map (wikipedia.luk.ke), drawn in pixel art with whimsical sound effects. Audience: Krillion and Farflung players. Name: SixHops, at sixhops.xyz.

## Core rules

- Same pair for everyone each day. Under 3 minutes. No login. Phone first.
- Expanding a node shows the links in its article's intro (the lead section), in article order: the first 10, with a + control that reveals more in batches of 8 at no hop cost. Once the intro runs out, + adds the article's other links, most-read first. Tap any node to expand it, or tap a visited node to select it.
- The search bar adds **any** article, linked or not. Each search costs one hop, like a tap. In the background the app loads every board article's full link list.
  1. The new article joins the board with an edge to every board article it links to, and from every board article that links to it.
  2. If it shares a referenced article with a board article, and that article isn't on the board yet, the shared article is added and both connect to it (at most 3, most-shared first).
  3. If it shares nothing with the board, it is still added, along with its intro links.
- Reach the target to win: the target must be visited (tapped open or searched), with a chain of real links from the start to it in which every article before the target was visited. Searching the target early puts it on the board; you win once a visited article links to it. Par is set per pair (see Par); daily pairs are picked with par 4 to 5.
- Paths longer than par +1 still finish but earn no rarity points, so players can't farm obscure detours.
- Hub articles (countries, years, "United States") are blocked or cost +1 hop, so the game isn't "get to a country, then go anywhere".
- Links are one-way, as on Wikipedia: a branch only appears if the current article links to it. So A to B and B to A can have different routes and different par.

## Topics

- **Start points:** Vital Articles levels 2 and 3 (about 1,000 articles, since level 3 already contains level 2's 100).

  **End points:** Vital Articles level 4 (about 10,000 articles), excluding anything already in levels 2 and 3, so targets aren't big hubs that are easy to reach.

- **Middle nodes:** any Wikipedia article. Served from a precomputed graph; the live API is a fallback for typed topics that aren't cached yet.

## Scoring

- Every node on the path gets a rarity tier from its monthly pageviews, on a log scale.
- Vital Articles nodes earn base points. Off-list nodes earn a bonus that scales with how obscure they are.
- Total score is the sum of node points, within the par +1 cap.
- Tiers: Common (grey), Uncommon (green), Rare (blue), Epic (purple), Legendary (gold-ish yellow).
- Pageviews come from Wikimedia's monthly dumps at build time, not live per click.

## Par

Par is the number of hops (clicks) a typical player needs. The start node doesn't count; each click does.

**How par is calculated**

1. **Obscurity per node:** monthly pageviews on a log scale, from 0 (1M+ views a month) to 1 (1,000 views or fewer).
2. **Cost per hop:** 1 + 0.5 × the obscurity of the node it lands on. A hop to a famous article costs about 1; a hop to an obscure one costs up to 1.5. The end node's own pageviews count in the final hop.
3. **Easiest route:** the cheapest route from start to end (weighted shortest-path search), over every article's intro links (the links the game shows before + reaches past the intro), with hubs handled as in Core rules.
4. **Par:** that route's total cost, rounded, plus an end-node level modifier: level 4 targets +0 (room for a harder level later, e.g. level 5 at +1).

Example: three hops landing on a popular, a mid and an obscure article cost 1.0 + 1.25 + 1.5 = 3.75, so par is 4.

The thresholds (1M and 1,000 views) and the 0.5 weight are starting values to tune in playtests. Reverse challenges calculate B to A par separately.

**Score vs par**

- −2: eagle
- −1: birdie
- 0: par
- +1: bogey
- +2 or more: you still finish, but earn no rarity points

## Share card

Spoiler free: day number, hops vs par, and one emoji per node coloured by tier, plus the challenge link.

```
Day 42 · 4 hops (par 4)
⬜🟩🟦🟨
```

## Reverse challenge

- The share link challenges a friend to play the same pair in reverse (A to B becomes B to A).
- If the friend hasn't played today's daily, they play it first, then the challenge unlocks.
- Each player is scored against their own par, since the two directions can differ.
- Results screen: both paths side by side, shared nodes highlighted, a one-line verdict.
- No login needed: the link carries a challenge ID; the sender reopens it to see results.

## Accounts and profile

- **Guest:** streak in local storage plus an anonymous device ID.
- **Account (optional):** streak across devices, plus a radar chart of the domains the player travels through.
- Explorer badges or XP for passing through rarely used domains, kept separate from the daily score so comparisons stay fair.
- Domain labels are assigned to every node at build time (Wikidata, plus an LLM pass for gaps).

## Build pipeline

1. Wikipedia dump → link graph.
2. Monthly pageviews → rarity tier per node.
3. Domain label per node.
4. Hub list.
5. Daily pairs with par precomputed.

At runtime: serve the graph, store submitted paths for challenges and stats. Stack not decided.

## Open questions

- **Hubs:** block them outright, or charge +1 hop?
