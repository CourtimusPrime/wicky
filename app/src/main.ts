import "./style.css";
import { dayNumber, pairForDay, reversed } from "./core/daily.ts";
import { tierOf } from "./core/rarity.ts";
import { routeTiers, score, shareText } from "./core/scoring.ts";
import type { DailyPair, Schedule } from "./core/types.ts";
import { type Challenge, type PlaySubmission, server } from "./data/server.ts";
import {
  cachedNode,
  checkSprout,
  getNode,
  loadSchedule,
  suggestions,
} from "./data/source.ts";
import { Session } from "./game/session.ts";
import {
  currentStreak,
  load,
  type PlayRecord,
  recordPlay,
  save,
} from "./game/storage.ts";
import { Renderer } from "./render/renderer.ts";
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
  dom.input.placeholder = session.won
    ? "Solved!"
    : `Linked from ${session.focus}…`;
  dom.input.disabled = session.won;
}

function fitAround(title: string): void {
  const node = session?.nodes.get(title);
  if (!session || !node) return;
  const near = [node, ...node.children.map((c) => session!.nodes.get(c)!)];
  renderer.fit(near);
}

function frame(now: number): void {
  if (session) renderer.draw(session, now);
  requestAnimationFrame(frame);
}

async function startGame(pair: DailyPair): Promise<void> {
  busy = true;
  try {
    const start = await getNode(pair.start);
    session = new Session(pair, start, performance.now());
    renderer.jump(0, 0);
    fitAround(session.focus);
    updateHud();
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
    fitAround(title);
    const tier = tierOf(data.views);
    if (tier >= 3) {
      sfx.rare(tier);
      renderer.burst(node.x, node.y, tier === 4 ? "#f2c230" : "#9b59d0", 10);
    } else sfx.sprout();
    if (data.hub) toast(`${title} is a hub: +1 hop`);
    updateHud();
    if (s.won) await finish();
  } catch (err) {
    sfx.nope();
    toast(`Couldn't reach Wikipedia: ${(err as Error).message}`, true);
  } finally {
    renderer.loading.delete(title);
    busy = false;
  }
}

async function sproutTyped(text: string): Promise<void> {
  if (!session || busy || session.won) return;
  const from = session.focus;
  const existing = session.nodes.get(text);
  if (existing && !existing.expanded) return expand(text);
  let sprouted: string | null = null;
  busy = true;
  try {
    const result = await checkSprout(from, text);
    if (!result.ok) {
      sfx.nope();
      toast(result.reason, true);
      return;
    }
    const known = session.nodes.get(result.title);
    if (known?.expanded) {
      toast(`${result.title} is already on your map`);
      return;
    }
    if (!known) {
      const rec = await cachedNode(result.title);
      session.sprout(
        from,
        {
          title: result.title,
          views: rec?.views ?? 0,
          vital: rec?.vital ?? false,
          hub: rec?.hub ?? false,
        },
        performance.now(),
      );
    }
    dom.input.value = "";
    dom.suggest.replaceChildren();
    sprouted = result.title;
  } finally {
    busy = false;
  }
  if (sprouted) await expand(sprouted);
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
  let down: { x: number; y: number; id: number } | null = null;
  let moved = false;
  const pointers = new Map<number, { x: number; y: number }>();
  let pinch = 0;
  dom.map.addEventListener("pointerdown", (e) => {
    dom.map.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      down = { x: e.clientX, y: e.clientY, id: e.pointerId };
      moved = false;
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = Math.hypot(a.x - b.x, a.y - b.y);
      moved = true;
    }
  });
  dom.map.addEventListener("pointermove", (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) renderer.zoomBy(d / pinch);
      pinch = d;
      return;
    }
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6)
      moved = true;
    if (moved) renderer.pan(e.clientX - prev.x, e.clientY - prev.y);
  });
  const up = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    if (down?.id === e.pointerId && !moved) {
      const rect = dom.map.getBoundingClientRect();
      const title = renderer.hitTest(
        e.clientX - rect.left,
        e.clientY - rect.top,
      );
      if (title) void expand(title);
    }
    if (pointers.size === 0) down = null;
  };
  dom.map.addEventListener("pointerup", up);
  dom.map.addEventListener("pointercancel", up);
  dom.map.addEventListener("wheel", (e) => {
    e.preventDefault();
    renderer.zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1);
  });
  window.addEventListener("resize", () => renderer.resize());

  dom.form.addEventListener("submit", (e) => {
    e.preventDefault();
    void sproutTyped(dom.input.value);
  });
  let suggestTimer = 0;
  dom.input.addEventListener("input", () => {
    clearTimeout(suggestTimer);
    suggestTimer = window.setTimeout(async () => {
      if (!session) return;
      const items = await suggestions(session.focus, dom.input.value);
      dom.suggest.replaceChildren(
        ...items.map((t) =>
          el(
            "li",
            {},
            button(t, () => {
              dom.input.value = t;
              dom.suggest.replaceChildren();
              void sproutTyped(t);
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
    __sixhops: { rectOf: (title: string) => renderer.rectOf(title) },
  });
}

void boot();
