default:
    @just --list

dev:
    pnpm dev

api:
    pnpm build
    pnpm exec wrangler d1 migrations apply sixhops --local
    pnpm exec wrangler dev --port 8787

build:
    pnpm build

test:
    pnpm typecheck
    pnpm lint
    pnpm test

e2e:
    pnpm test:e2e

data:
    scripts/sync-data.sh

kill:
    -lsof -ti :5173,:8787 | xargs kill
