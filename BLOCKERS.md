# Blockers: steps only you can do

Every phase of [dev/PLAN.md](dev/PLAN.md) is built and verified locally, including the Dec 11 redesign:

- the physics pixel-art map
- intro-link branches with "+ more"
- search for any article, with cross-links and shared references
- the data pipeline: one command, `pipeline/run.sh`, on the thinkpad
- the Worker API with D1
- the reverse challenge
- analytics

What is left needs your money or approval.

## 1. Cloudflare account: done

`pnpm exec wrangler whoami` shows the personal account **Court** (verified Dec 11, 2026).

## 2. Register sixhops.xyz

This is a paid purchase. Buy it at <https://dash.cloudflare.com/?to=/:account/domains/register> in the Court account. If you use another registrar, point its nameservers at Cloudflare.

I'll verify with `dig +short NS sixhops.xyz` that it returns Cloudflare nameservers.

## 3. Approve the first deploy

After step 2, say "deploy" in chat. I will then run:

1. `SIXHOPS_LAUNCH=<deploy day + 1> pipeline/run.sh` on the thinkpad, if launch is later than Dec 12, 2026; the current schedule starts then. The build step alone takes about 20 seconds.
2. `scripts/sync-data.sh`, to pull shards (215 MB), schedule and test fixture to this Mac.
3. `node scripts/setup-cloudflare.ts`, which creates the `sixhops` D1 database, writes its ID into `wrangler.jsonc` and adds the sixhops.xyz custom-domain route.
4. `scripts/deploy.sh`, which runs typecheck, lint and tests, builds, applies the D1 migrations remotely and runs `wrangler deploy`.

I'll verify:

- `curl -sI https://sixhops.xyz/` returns 200.
- `https://sixhops.xyz/data/schedule.json` loads.
- A malformed `POST https://sixhops.xyz/api/plays` returns 400.
- One full play on a phone-sized browser reaches the results screen.
