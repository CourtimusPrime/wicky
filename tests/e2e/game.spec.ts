import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";

const FIXTURE = join(import.meta.dirname, "..", "fixtures", "data");
const schedule = JSON.parse(
  readFileSync(join(FIXTURE, "schedule.json"), "utf8"),
);
const routes = JSON.parse(readFileSync(join(FIXTURE, "routes.json"), "utf8"));
const pair = schedule.pairs[0];

type Shard = Record<string, [number, number, [string, number, number][]]>;
const shardCache = new Map<string, Shard>();
function allRecords(): Shard {
  if (!shardCache.has("all")) {
    const merged: Shard = {};
    for (const n of Array.from({ length: 4096 }, (_, i) => i)) {
      const p = join(FIXTURE, "shards", `${n}.json`);
      if (existsSync(p))
        Object.assign(merged, JSON.parse(readFileSync(p, "utf8")));
    }
    shardCache.set("all", merged);
  }
  return shardCache.get("all")!;
}

const routeLinks = new Map<string, string>();
for (const r of [routes.route, routes.reverseRoute])
  for (let i = 0; i + 1 < r.length; i++)
    routeLinks.set(`${r[i]}→${r[i + 1]}`, r[i + 1]);

function links(from: string): string[] {
  const rec = allRecords()[from];
  const fromRoute = [...routeLinks.keys()]
    .filter((k) => k.startsWith(`${from}→`))
    .map((k) => routeLinks.get(k)!);
  return [...new Set([...(rec?.[2].map(([t]) => t) ?? []), ...fromRoute])];
}

async function mockWorld(page: Page, plays: unknown[] = []) {
  await page.route("**/data/**", (route) => {
    const path = new URL(route.request().url()).pathname.replace(
      /^\/data\//,
      "",
    );
    const file = join(FIXTURE, path);
    return existsSync(file)
      ? route.fulfill({ path: file, contentType: "application/json" })
      : route.fulfill({ status: 404, body: "{}" });
  });
  await page.route("https://en.wikipedia.org/w/api.php**", (route) => {
    const q = new URL(route.request().url()).searchParams;
    const title = q.get("titles") ?? "";
    if (q.get("prop") === "links" && q.get("pltitles")) {
      const to = q.get("pltitles")!;
      const ok = links(title).includes(to);
      return route.fulfill({
        json: {
          query: {
            pages: [{ title, ns: 0, links: ok ? [{ ns: 0, title: to }] : [] }],
          },
        },
      });
    }
    if (q.get("prop") === "links") {
      return route.fulfill({
        json: {
          query: {
            pages: [
              {
                title,
                ns: 0,
                links: links(title).map((t) => ({ ns: 0, title: t })),
              },
            ],
          },
        },
      });
    }
    if (q.get("prop") === "pageviews") {
      return route.fulfill({
        json: {
          query: {
            pages: title
              .split("|")
              .map((t) => ({ title: t, pageviews: { a: 1000 } })),
          },
        },
      });
    }
    const known =
      title in allRecords() ||
      links(pair.start).includes(title) ||
      [...routeLinks.values()].includes(title);
    return route.fulfill({
      json: {
        query: {
          pages: [known ? { title, ns: 0 } : { title, ns: 0, missing: true }],
        },
      },
    });
  });
  await page.route("https://wikimedia.org/**", (route) =>
    route.fulfill({ json: { items: [{ views: 500 }] } }),
  );
  await page.route("**/api/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/plays") {
      plays.push(route.request().postDataJSON());
      return route.fulfill({ json: { ok: true } });
    }
    if (url.pathname.startsWith("/api/stats/"))
      return route.fulfill({
        json: { plays: 10, atOrUnderPar: 4, averageHops: 4.6 },
      });
    if (
      url.pathname === "/api/challenges" &&
      route.request().method() === "POST"
    )
      return route.fulfill({ status: 201, json: { id: "abcdefghjk" } });
    return route.fulfill({ status: 404, json: { error: "Not found" } });
  });
}

test("plays today's pair end to end and shares a spoiler-free card", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const plays: any[] = [];
  await mockWorld(page, plays);
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "share", { value: undefined }),
  );
  await page.goto("/?e2e=1");

  await expect(page.getByRole("heading", { name: /Day \d+/ })).toBeVisible();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.locator("#pair")).toContainText(pair.start);
  await expect(page.locator("#counter")).toHaveText(`0 / par ${pair.par}`);

  const first = routes.route[1];
  const rect = await page.evaluate(
    (t) => (window as any).__sixhops.rectOf(t),
    first,
  );
  expect(rect, `branch ${first} should be on the map`).not.toBeNull();
  const box = (await page.locator("#map").boundingBox())!;
  await page.mouse.click(
    box.x + rect.x + rect.w / 2,
    box.y + rect.y + rect.h / 2,
  );
  await expect(page.locator("#counter")).toHaveText(
    new RegExp(`^[12] / par ${pair.par}$`),
  );

  for (const title of routes.route.slice(2)) {
    await page.locator("#sprout-input").fill(title);
    await page.getByRole("button", { name: "SPROUT" }).click();
    await expect(page.locator("#pair")).toBeVisible();
  }

  await expect(page.locator("dialog .big")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("dialog ol.route li")).toHaveCount(
    routes.route.length,
  );
  await expect.poll(() => plays.length).toBe(1);
  expect(plays[0].route).toEqual(routes.route);

  await page.getByRole("button", { name: "Share" }).click();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toMatch(
    new RegExp(
      `^Day \\d+ · \\d+ hops \\(par ${pair.par}\\)\\n[⬜🟩🟦🟪🟨]+\\n`,
    ),
  );
  for (const t of routes.route.slice(1)) expect(text).not.toContain(t);
});

test("rejects a typed topic the current article doesn't link to", async ({
  page,
}) => {
  await mockWorld(page);
  await page.goto("/?e2e=1");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.locator("#sprout-input").fill(pair.target);
  await page.getByRole("button", { name: "SPROUT" }).click();
  if (!links(pair.start).includes(pair.target)) {
    await expect(page.locator("#toast")).toContainText("doesn't link to");
    await expect(page.locator("#counter")).toHaveText(`0 / par ${pair.par}`);
  }
});

test("friend opens a challenge, plays the daily first, then the reverse", async ({
  page,
}) => {
  await mockWorld(page);
  const sender = {
    route: routes.route,
    tiers: routes.route.slice(1).map(() => 0),
    hops: routes.route.length - 1,
    par: pair.par,
    score: 40,
  };
  let reply: any = null;
  await page.route("**/api/challenges/abcdefghjk**", (route) => {
    const req = route.request();
    if (req.method() === "POST") {
      const body = req.postDataJSON();
      reply = {
        route: body.route,
        tiers: body.tiers,
        hops: body.hops,
        par: body.par,
        score: body.score,
      };
    }
    return route.fulfill({
      json: {
        id: "abcdefghjk",
        day: 1,
        start: pair.start,
        target: pair.target,
        sender,
        reply,
        isSender: false,
      },
    });
  });
  await page.addInitScript((s) => {
    localStorage.setItem(
      "sixhops:v1",
      JSON.stringify({ seenIntro: true, schedule: s }),
    );
  }, schedule);
  await page.goto("/?c=abcdefghjk&e2e=1");

  await expect(page.getByRole("heading", { name: "Challenge!" })).toBeVisible();
  await page.getByRole("button", { name: "Play today's daily" }).click();
  for (const title of routes.route.slice(1)) {
    await page.locator("#sprout-input").fill(title);
    await page.getByRole("button", { name: "SPROUT" }).click();
  }
  await expect(page.locator("dialog .big")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Play the challenge" }).click();

  await expect(
    page.getByRole("heading", { name: "Challenge unlocked" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.locator("#counter")).toHaveText(
    `0 / par ${pair.reversePar}`,
  );
  for (const title of routes.reverseRoute.slice(1)) {
    await page.locator("#sprout-input").fill(title);
    await page.getByRole("button", { name: "SPROUT" }).click();
  }
  await expect(page.getByRole("heading", { name: /challenge/i })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.locator("dialog .versus")).toContainText("You");
  expect(reply?.route).toEqual(routes.reverseRoute);
});
