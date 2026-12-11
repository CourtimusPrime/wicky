import { TIERS } from "../core/config.ts";
import type { Tier } from "../core/rarity.ts";
import { type Verdict, verdict } from "../core/scoring.ts";
import type { DailyPair } from "../core/types.ts";
import type { Challenge, ChallengeSide, DayStats } from "../data/server.ts";
import type { PlayRecord } from "../game/storage.ts";
import { button, closeModal, el, openModal } from "./dom.ts";

const VERDICT_TEXT: Record<Verdict, string> = {
  eagle: "Eagle!",
  birdie: "Birdie!",
  par: "Par",
  bogey: "Bogey",
  over: "Finished",
};

function chip(tier: Tier): HTMLSpanElement {
  const c = el("span", { class: "chip", "aria-label": TIERS[tier].name });
  c.style.background = TIERS[tier].color;
  return c;
}

function routeList(
  titles: string[],
  tiers: Tier[],
  shared: Set<string> = new Set(),
): HTMLOListElement {
  return el(
    "ol",
    { class: "route" },
    ...titles.map((t, i) =>
      el(
        "li",
        {
          class:
            shared.has(t) && i > 0 && i < titles.length - 1 ? "shared" : "",
        },
        i === 0 ? el("span", { class: "chip" }) : chip(tiers[i - 1]),
        t,
      ),
    ),
  );
}

export function introScreen(
  pair: DailyPair,
  day: number,
  onPlay: () => void,
): void {
  openModal(
    el("h2", {}, `Day ${day}`),
    el(
      "p",
      {},
      "Get from ",
      el("b", {}, pair.start),
      " to ",
      el("b", {}, pair.target),
      " through Wikipedia links.",
    ),
    el(
      "p",
      { class: "muted" },
      "Tap a branch to grow it, or type any topic the current article links to.",
    ),
    el(
      "p",
      { class: "muted" },
      `Par is ${pair.par}. Countries and other hubs cost +1 hop.`,
    ),
    el(
      "div",
      { class: "legend" },
      ...TIERS.flatMap((t, i) => [
        chip(i as Tier),
        el("span", {}, `${t.name}${i ? "" : " (famous)"}`),
      ]),
    ),
    el(
      "div",
      { class: "row" },
      button(
        "Play",
        () => {
          closeModal();
          onPlay();
        },
        true,
      ),
    ),
  );
}

export interface ResultsOptions {
  day: number;
  play: PlayRecord;
  streak: number;
  stats: DayStats | null;
  onShare: () => void;
  onChallenge: (() => void) | null;
  challengeLabel: string;
  practice?: boolean;
  onView: (() => void) | null;
}

function clock(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function resultsScreen(o: ResultsOptions): void {
  const v = verdict(o.play.hops, o.play.par);
  const median = o.stats?.medianMs
    ? ` · median ${clock(o.stats.medianMs)}`
    : "";
  const statsLine = o.stats?.plays
    ? `${o.stats.plays} players today · ${Math.round((o.stats.atOrUnderPar / o.stats.plays) * 100)}% at par or better${median}`
    : null;
  openModal(
    el("h2", {}, o.practice ? "Practice" : `Day ${o.day}`),
    el("div", { class: "big" }, VERDICT_TEXT[v]),
    el(
      "p",
      {},
      `${o.play.hops} hops · par ${o.play.par} · ${o.play.score} pts`,
    ),
    v === "over"
      ? el("p", { class: "muted" }, "Over par +1: no rarity points this time.")
      : null,
    routeList(o.play.route, o.play.tiers),
    o.practice
      ? el(
          "p",
          { class: "muted" },
          "Practice games don't count toward your streak.",
        )
      : el(
          "p",
          { class: "muted" },
          `Streak: ${o.streak} day${o.streak === 1 ? "" : "s"}`,
        ),
    statsLine ? el("p", { class: "muted" }, statsLine) : null,
    el(
      "div",
      { class: "row" },
      button("Share", o.onShare, true),
      o.onChallenge ? button(o.challengeLabel, o.onChallenge) : null,
      o.onView ? button("View map", o.onView) : null,
    ),
  );
}

export function challengeGateScreen(
  c: Challenge,
  onPlayDaily: () => void,
): void {
  openModal(
    el("h2", {}, "Challenge!"),
    el(
      "p",
      {},
      "A friend went from ",
      el("b", {}, c.start),
      " to ",
      el("b", {}, c.target),
      `. Your job: the reverse, ${c.target} → ${c.start}.`,
    ),
    el(
      "p",
      { class: "muted" },
      "Play today's daily first, then the challenge unlocks.",
    ),
    el(
      "div",
      { class: "row" },
      button(
        "Play today's daily",
        () => {
          closeModal();
          onPlayDaily();
        },
        true,
      ),
    ),
  );
}

export function challengeReadyScreen(c: Challenge, onPlay: () => void): void {
  openModal(
    el("h2", {}, "Challenge unlocked"),
    el(
      "p",
      {},
      "Go from ",
      el("b", {}, c.target),
      " back to ",
      el("b", {}, c.start),
      ".",
    ),
    el(
      "p",
      { class: "muted" },
      "Each of you is scored against your own direction's par.",
    ),
    el(
      "div",
      { class: "row" },
      button(
        "Start",
        () => {
          closeModal();
          onPlay();
        },
        true,
      ),
    ),
  );
}

function sideDiff(s: ChallengeSide): number {
  return s.hops - s.par;
}

export function challengeVerdict(c: Challenge): string {
  if (!c.reply) return "Waiting for your friend to play the reverse route.";
  const me = c.isSender ? c.sender : c.reply;
  const them = c.isSender ? c.reply : c.sender;
  const d = sideDiff(me) - sideDiff(them);
  if (d < 0) return "You win: fewer hops over par.";
  if (d > 0) return "Your friend wins: fewer hops over par.";
  if (me.score !== them.score)
    return me.score > them.score
      ? "Tie on par, you win on rarity!"
      : "Tie on par, they win on rarity!";
  return "Dead heat. Rematch tomorrow?";
}

export function challengeResultsScreen(
  c: Challenge,
  onClose: () => void,
): void {
  const shared = new Set(
    c.reply ? c.sender.route.filter((t) => c.reply?.route.includes(t)) : [],
  );
  const column = (label: string, s: ChallengeSide | null) =>
    el(
      "div",
      {},
      el("h3", {}, label),
      s
        ? el(
            "p",
            { class: "muted" },
            `${s.hops} hops · par ${s.par} · ${s.score} pts`,
          )
        : el("p", { class: "muted" }, "Not played yet"),
      s ? routeList(s.route, s.tiers as Tier[], shared) : null,
    );
  openModal(
    el("h2", {}, `Day ${c.day} challenge`),
    el("p", {}, challengeVerdict(c)),
    el(
      "div",
      { class: "versus" },
      column(c.isSender ? "You" : "Friend", c.sender),
      column(c.isSender ? "Friend" : "You", c.reply),
    ),
    shared.size
      ? el(
          "p",
          { class: "muted" },
          "Dashed boxes: articles you both passed through.",
        )
      : null,
    el("div", { class: "row" }, button("Close", onClose, true)),
  );
}
