import "./style.css";
import { dayNumber, pairForDay, reversed } from "./core/daily.ts";
import { tierOf } from "./core/rarity.ts";
import { routeTiers, score, shareText } from "./core/scoring.ts";
import type { DailyPair, Schedule } from "./core/types.ts";
import { type Challenge, type PlaySubmission, server } from "./data/server.ts";
import {
  describeArticles,
  getNode,
  loadSchedule,
  moreLinks,
  outlinks,
  resolveArticle,
  searchArticles,
} from "./data/source.ts";
import { step } from "./game/physics.ts";
import { MAX_SHARED, Session } from "./game/session.ts";

const LINK_CONCURRENCY = 2;

import {
  currentStreak,
  load,
  type PlayRecord,
  recordPlay,
  save,
} from "./game/storage.ts";
import { MORE_PREFIX, Renderer } from "./render/renderer.ts";
import { setMuted, sfx } from "./render/sfx.ts";
import { button, closeModal, dom, el, openModal, toast } from "./ui/dom.ts";
import {
  challengeGateScreen,
  challengeReadyScreen,
  challengeResultsScreen,
  introScreen,
  resultsScreen,
} from "./ui/screens.ts";

type Mode = { kind: "daily" } | { kind: "challenge"; challenge: Challenge };

let state = load();
let schedule: Schedule;
let today = 0;
let session: Session | null = null;
let mode: Mode = { kind: "daily" };
let busy = false;
const renderer = new Renderer(dom.map);

setMuted(state.muted);
dom.mute.setAttribute("aria-pressed", String(state.muted));

function updateHud(): void {
  if (!session) return;
  const { pair, hops } = session;
  dom.pair.replaceChildren(
    el("b", {}, pair.start),
    " → ",
    el("b", {}, pair.target),
  );
  dom.counter.textContent = `${hops} / par ${pair.par}`;
  dom.input.placeholder = session.won ? "Solved!" : "Search any article…";
  dom.input.disabled = session.won;
}

let energy = Number.POSITIVE_INFINITY;
let dragging: string | null = null;

function wake(): void {
  energy = Number.POSITIVE_INFINITY;
}

function followNode(title: string): void {
  const node = session?.nodes.get(title);
  if (node) renderer.follow(node.x, node.y);
}

function frame(now: number): void {
  if (session) {
    if (energy > 0.02 || dragging)
      energy = step(session.nodes, 1 / renderer.zoom, session.edges());
    renderer.draw(session, now);
  }
  requestAnimationFrame(frame);
}

function select(title: string): void {
  if (!session?.select(title)) return;
  sfx.tap();
  followNode(title);
  updateHud();
}

async function more(title: string): Promise<void> {
  if (!session || busy || !session.hasMore(title)) return;
  const s = session;
  const key = MORE_PREFIX + title;
  busy = true;
  renderer.loading.add(key);
  try {
    if (s.needsLiveMore(title)) {
      const extra = await moreLinks(title, new Set(s.nodes.keys()));
      s.addLiveMore(title, extra);
    }
    const added = s.revealMore(title, performance.now());
    if (added) {
      sfx.sprout();
      wake();
    } else toast(`No more links from ${title}`);
  } catch (err) {
    sfx.nope();
    toast(`Couldn't reach Wikipedia: ${(err as Error).message}`, true);
  } finally {
    renderer.loading.delete(key);
    busy = false;
  }
}

async function startGame(pair: DailyPair): Promise<void> {
  busy = true;
  try {
    const start = await getNode(pair.start);
    session = new Session(pair, start, performance.now());
    renderer.jump(0, 0);
    wake();
    updateHud();
    void pumpLinks();
    sfx.sprout();
  } catch (err) {
    toast(`Could not load the puzzle: ${(err as Error).message}`, true);
  } finally {
    busy = false;
  }
}

async function expand(title: string): Promise<void> {
  if (!session || busy || !session.canExpand(title)) return;
  busy = true;
  renderer.loading.add(title);
  sfx.tap();
  try {
    const data = await getNode(title);
    const s = session;
    s.expand(data, performance.now());
    const node = s.nodes.get(title)!;
    followNode(title);
    wake();
    const tier = tierOf(data.views);
    if (tier >= 3) {
      sfx.rare(tier);
      renderer.burst(node.x, node.y, tier === 4 ? "#f2c230" : "#9b59d0", 10);
    } else sfx.sprout();
    if (data.hub) toast(`${title} is a hub: +1 hop`);
    updateHud();
    void pumpLinks();
    if (s.won) await finish();
  } catch (err) {
    sfx.nope();
    toast(`Couldn't reach Wikipedia: ${(err as Error).message}`, true);
  } finally {
    renderer.loading.delete(title);
    busy = false;
  }
}

const linkJobs = new Map<string, Promise<void>>();
let pumping = false;

function loadLinks(title: string): Promise<void> {
  let job = linkJobs.get(title);
  if (!job) {
    job = outlinks(title)
      .catch(() => [] as string[])
      .then((list) => {
        if (session?.nodes.has(title)) {
          session.setLinks(title, list);
          wake();
        }
      });
    linkJobs.set(title, job);
  }
  return job;
}

async function pumpLinks(): Promise<void> {
  if (pumping) return;
  pumping = true;
  try {
    while (session) {
      const next = session
        .missingLinks()
        .filter((t) => !linkJobs.has(t))
        .slice(0, LINK_CONCURRENCY);
      if (!next.length) break;
      await Promise.all(next.map(loadLinks));
    }
  } finally {
    pumping = false;
  }
}

function clearSearch(): void {
  dom.input.value = "";
  dom.suggest.replaceChildren();
}

async function searchAdd(text: string): Promise<void> {
  if (!session || busy || session.won || !text.trim()) return;
  const s = session;
  busy = true;
  try {
    const title = await resolveArticle(text);
    if (!title) {
      sfx.nope();
      toast(`No article called “${text.trim()}”`, true);
      return;
    }
    clearSearch();
    const existing = s.nodes.get(title);
    if (existing) {
      if (!existing.expanded) {
        busy = false;
        await expand(title);
        return;
      } else {
        select(title);
        toast(`${title} is already on your board`);
      }
      return;
    }
    renderer.loading.add(title);
    const [data, links] = await Promise.all([getNode(title), outlinks(title)]);
    await Promise.all(
      [...s.nodes.values()]
        .filter((n) => n.visited)
        .map((n) => loadLinks(n.article.title)),
    );
    const now = performance.now();
    const result = s.search(data, links, now);
    if (result.shared.length) {
      const top = result.shared.slice(0, MAX_SHARED).map((x) => x.title);
      s.attachShared(title, await describeArticles(top), now);
      toast(`${title} shares ${top.join(", ")} with your board`);
    } else if (!result.connected) {
      s.revealChildren(title, now);
      toast(`${title} isn't linked to your board yet`);
    } else toast(`${title} links into your board`);
    renderer.loading.delete(title);
    followNode(title);
    wake();
    sfx.sprout();
    if (data.hub) toast(`${title} is a hub: +1 hop`);
    updateHud();
    void pumpLinks();
    if (s.won) await finish();
  } catch (err) {
    sfx.nope();
    toast(`Couldn't reach Wikipedia: ${(err as Error).message}`, true);
  } finally {
    busy = false;
  }
}

function playRecord(day: number): PlayRecord {
  const s = session!;
  const route = s.route();
  return {
    day,
    route: route.map((a) => a.title),
    tiers: routeTiers(route),
    hops: s.hops,
    par: s.pair.par,
    score: score(route, s.hops, s.pair.par),
    ms: s.finishedAt - s.startedAt,
  };
}

function submission(play: PlayRecord): PlaySubmission {
  return {
    day: play.day,
    route: play.route,
    tiers: play.tiers,
    hops: play.hops,
    par: play.par,
    score: play.score,
    deviceId: state.deviceId,
    ms: Math.max(0, Math.round(play.ms)),
  };
}

async function finish(): Promise<void> {
  sfx.win();
  const target = session!.nodes.get(session!.pair.target)!;
  renderer.burst(target.x, target.y, "#f2c230", 30);
  renderer.burst(target.x, target.y, "#3f8fe0", 20);
  if (mode.kind === "challenge") {
    const c = mode.challenge;
    const play = playRecord(c.day);
    state = { ...state, challenges: { ...state.challenges, [c.id]: play } };
    save(state);
    try {
      const updated = await server.replyChallenge(c.id, submission(play));
      setTimeout(
        () => challengeResultsScreen(updated, () => closeModal()),
        900,
      );
    } catch (err) {
      toast(`Couldn't send your result: ${(err as Error).message}`, true);
    }
    return;
  }
  const play = playRecord(today);
  state = recordPlay(state, play);
  void server.submitPlay(submission(play)).catch(() => undefined);
  setTimeout(() => void showResults(play), 900);
}

async function showResults(play: PlayRecord): Promise<void> {
  const stats = await server.stats(play.day).catch(() => null);
  const pendingChallenge = new URLSearchParams(location.search).get("c");
  resultsScreen({
    day: play.day,
    play,
    streak: currentStreak(state, today),
    stats,
    onShare: () => void share(play),
    onChallenge: pendingChallenge
      ? () => void openChallenge(pendingChallenge)
      : () => void createChallenge(play),
    challengeLabel: pendingChallenge
      ? "Play the challenge"
      : "Challenge a friend",
    onView: session?.won ? () => closeModal() : null,
  });
}

async function shareOrCopy(text: string, url?: string): Promise<void> {
  if (navigator.share) {
    try {
      await navigator.share({ text, url });
      return;
    } catch {
      return;
    }
  }
  await navigator.clipboard.writeText(url ? `${text}\n${url}` : text);
  toast("Copied to clipboard");
}

async function share(play: PlayRecord): Promise<void> {
  await shareOrCopy(
    shareText(play.day, play.hops, play.par, play.tiers),
    location.origin,
  );
}

async function createChallenge(play: PlayRecord): Promise<void> {
  try {
    const { id } = await server.createChallenge(submission(play));
    const url = `${location.origin}/?c=${id}`;
    await shareOrCopy(
      `${shareText(play.day, play.hops, play.par, play.tiers)}\nCan you do it backwards?`,
      url,
    );
  } catch (err) {
    toast(`Couldn't create the challenge: ${(err as Error).message}`, true);
  }
}

async function openChallenge(id: string): Promise<void> {
  let c: Challenge;
  try {
    c = await server.getChallenge(id, state.deviceId);
  } catch (err) {
    toast(`Challenge not found: ${(err as Error).message}`, true);
    return startDaily();
  }
  if (c.isSender || c.reply || state.challenges[id]) {
    challengeResultsScreen(c, () => {
      closeModal();
      history.replaceState(null, "", "/");
      void startDaily();
    });
    return;
  }
  if (!state.plays[today]) {
    challengeGateScreen(c, () => void playDaily());
    return;
  }
  challengeReadyScreen(c, () => {
    mode = { kind: "challenge", challenge: c };
    void startGame(reversed(pairForDay(schedule, c.day)));
  });
}

async function playDaily(): Promise<void> {
  mode = { kind: "daily" };
  void server.start(today, state.deviceId).catch(() => undefined);
  await startGame(pairForDay(schedule, today));
}

async function startDaily(): Promise<void> {
  const done = state.plays[today];
  if (done) {
    await startGame(pairForDay(schedule, today));
    return showResults(done);
  }
  const pair = pairForDay(schedule, today);
  if (!state.seenIntro) {
    state = { ...state, seenIntro: true };
    save(state);
    introScreen(pair, today, () => void playDaily());
    return;
  }
  await playDaily();
}

function bindInput(): void {
  let down: { x: number; y: number; id: number; hit: string | null } | null =
    null;
  let moved = false;
  const pointers = new Map<number, { x: number; y: number }>();
  let pinch = 0;
  const local = (e: PointerEvent) => {
    const rect = dom.map.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  const release = () => {
    const node = dragging ? session?.nodes.get(dragging) : null;
    if (node && node.parent !== null) node.pinned = false;
    dragging = null;
  };
  dom.map.addEventListener("pointerdown", (e) => {
    dom.map.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      const p = local(e);
      down = {
        x: e.clientX,
        y: e.clientY,
        id: e.pointerId,
        hit: renderer.hitTest(p.x, p.y),
      };
      moved = false;
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = Math.hypot(a.x - b.x, a.y - b.y);
      moved = true;
      release();
    }
  });
  dom.map.addEventListener("pointermove", (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) {
      if (e.pointerType === "mouse") {
        const p = local(e);
        const hit = renderer.hitTest(p.x, p.y);
        renderer.hover = hit && !hit.startsWith(MORE_PREFIX) ? hit : null;
        dom.map.style.cursor = hit ? "pointer" : "grab";
      }
      return;
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) renderer.zoomBy(d / pinch);
      wake();
      pinch = d;
      return;
    }
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6)
      moved = true;
    if (!moved) return;
    const node =
      down?.hit && !down.hit.startsWith(MORE_PREFIX)
        ? session?.nodes.get(down.hit)
        : null;
    if (node && node.parent !== null) {
      dragging = node.article.title;
      node.pinned = true;
      const p = local(e);
      const w = renderer.toWorld(p.x, p.y);
      node.x = w.x;
      node.y = w.y;
      wake();
    } else renderer.pan(e.clientX - prev.x, e.clientY - prev.y);
  });
  const up = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    if (down?.id === e.pointerId && !moved && down.hit) {
      const hit = down.hit;
      if (hit.startsWith(MORE_PREFIX)) void more(hit.slice(MORE_PREFIX.length));
      else if (session?.canExpand(hit)) void expand(hit);
      else select(hit);
    }
    if (pointers.size === 0) {
      down = null;
      release();
      wake();
    }
  };
  dom.map.addEventListener("pointerup", up);
  dom.map.addEventListener("pointercancel", up);
  dom.map.addEventListener("wheel", (e) => {
    e.preventDefault();
    renderer.zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1);
    wake();
  });
  window.addEventListener("resize", () => renderer.resize());

  dom.form.addEventListener("submit", (e) => {
    e.preventDefault();
    void searchAdd(dom.input.value);
  });
  let suggestTimer = 0;
  dom.input.addEventListener("input", () => {
    clearTimeout(suggestTimer);
    suggestTimer = window.setTimeout(async () => {
      if (!session) return;
      const query = dom.input.value;
      const items = await searchArticles(query);
      if (dom.input.value !== query || !query.trim()) return;
      dom.suggest.replaceChildren(
        ...items.map((t) =>
          el(
            "li",
            {},
            button(t, () => {
              dom.input.value = t;
              dom.suggest.replaceChildren();
              void searchAdd(t);
            }),
          ),
        ),
      );
    }, 180);
  });
  dom.input.addEventListener("blur", () =>
    setTimeout(() => dom.suggest.replaceChildren(), 200),
  );

  dom.mute.addEventListener("click", () => {
    state = { ...state, muted: !state.muted };
    save(state);
    setMuted(state.muted);
    dom.mute.setAttribute("aria-pressed", String(state.muted));
  });
  dom.help.addEventListener("click", () => {
    const pair = session?.pair ?? pairForDay(schedule, today);
    introScreen(pair, today, () => undefined);
  });
}

async function boot(): Promise<void> {
  bindInput();
  requestAnimationFrame(frame);
  try {
    schedule = await loadSchedule();
  } catch (err) {
    openModal(el("h2", {}, "Oops"), el("p", {}, (err as Error).message));
    return;
  }
  today = dayNumber(schedule, new Date());
  const challengeId = new URLSearchParams(location.search).get("c");
  if (challengeId) await openChallenge(challengeId);
  else await startDaily();
}

if (new URLSearchParams(location.search).has("e2e")) {
  Object.assign(window, {
    __sixhops: {
      rectOf: (title: string) => renderer.rectOf(title),
      settled: () => energy <= 0.02,
      nodeCount: () => session?.nodes.size ?? 0,
    },
  });
}

void boot();
