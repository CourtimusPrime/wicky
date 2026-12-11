# Blockers: steps only you can do

Every phase of [dev/PLAN.md](dev/PLAN.md) is built and verified locally:

- the client
- the data pipeline: one command, `pipeline/run.sh`, on the thinkpad
- the Worker API with D1, run under `wrangler dev`
- the reverse challenge
- analytics: completion rate, median time, hops vs par

What is left needs your account, money or approval.

## 1. Pick the Cloudflare account

Wrangler on this Mac is logged in to the **NCZ Group** account (work), so I created nothing there.

- To use a personal account, run `pnpm exec wrangler logout`, then `pnpm exec wrangler login`, and sign in with that account in the browser.
- To use NCZ Group anyway, say so in chat.

I'll verify with `pnpm exec wrangler whoami` that the account name is the one you chose.

## 2. Register sixhops.xyz

This is a paid purchase. Buy it at <https://dash.cloudflare.com/?to=/:account/domains/register> in the account from step 1. If you use another registrar, point its nameservers at Cloudflare.

I'll verify with `dig +short NS sixhops.xyz` that it returns Cloudflare nameservers.

## 3. Approve the first deploy

After steps 1 and 2, say "deploy" in chat. I will then run:

1. `SIXHOPS_LAUNCH=<deploy day + 1> pipeline/run.sh` on the thinkpad. The schedule is currently built for a Dec 11, 2026 launch; a later launch would open on a Day number above 1. The build step alone takes about 20 seconds.
2. `scripts/sync-data.sh`, to pull shards, schedule and test fixture to this Mac.
3. `node scripts/setup-cloudflare.ts`, which creates the `sixhops` D1 database, writes its ID into `wrangler.jsonc` and adds the sixhops.xyz custom-domain route.
4. `scripts/deploy.sh`, which runs typecheck, lint and tests, builds, applies the D1 migrations remotely and runs `wrangler deploy`.

I'll verify:

- `curl -sI https://sixhops.xyz/` returns 200.
- `https://sixhops.xyz/data/schedule.json` loads.
- A malformed `POST https://sixhops.xyz/api/plays` returns 400.
- One full play on a phone-sized browser reaches the results screen.
