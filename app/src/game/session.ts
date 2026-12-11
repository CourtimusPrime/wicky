import { HUB_PENALTY } from "../core/config.ts";
import type { Article, ArticleNode, DailyPair } from "../core/types.ts";
import { labelBox } from "./label.ts";

export interface MapNode {
  article: Article;
  parent: string | null;
  children: string[];
  expanded: boolean;
  typed: boolean;
  x: number;
  y: number;
  bornAt: number;
}

const ROOT_RADIUS = 120;
const CHILD_RADIUS = 100;
const STRETCH_X = 0.55;
const STRETCH_Y = 1.3;
const ROOT_SPREAD = Math.PI * 2;
const CHILD_SPREAD = Math.PI * 0.95;

export class Session {
  readonly nodes = new Map<string, MapNode>();
  readonly expansions: string[] = [];
  hops = 0;
  won = false;
  focus: string;
  readonly startedAt = Date.now();
  finishedAt = 0;

  readonly pair: DailyPair;

  constructor(pair: DailyPair, start: ArticleNode, now = 0) {
    this.pair = pair;
    this.focus = start.title;
    this.nodes.set(start.title, {
      article: start,
      parent: null,
      children: [],
      expanded: false,
      typed: false,
      x: 0,
      y: 0,
      bornAt: now,
    });
    this.addChildren(start, now);
    this.nodes.get(start.title)!.expanded = true;
  }

  canExpand(title: string): boolean {
    const node = this.nodes.get(title);
    return !this.won && !!node && !node.expanded;
  }

  expand(data: ArticleNode, now = 0): void {
    const node = this.nodes.get(data.title);
    if (!node || node.expanded || this.won) return;
    node.article = {
      ...node.article,
      views: data.views,
      vital: data.vital,
      hub: data.hub,
    };
    node.expanded = true;
    this.hops += 1 + (data.hub ? HUB_PENALTY : 0);
    this.expansions.push(data.title);
    this.focus = data.title;
    if (data.title === this.pair.target) {
      this.won = true;
      this.finishedAt = Date.now();
      return;
    }
    this.addChildren(data, now);
  }

  sprout(from: string, article: Article, now = 0): boolean {
    const parent = this.nodes.get(from);
    if (!parent?.expanded || this.nodes.has(article.title) || this.won)
      return false;
    this.place(parent, [article], now, true);
    return true;
  }

  route(): Article[] {
    const end = this.won ? this.pair.target : this.focus;
    const out: Article[] = [];
    let cur: string | null = end;
    while (cur) {
      const n: MapNode = this.nodes.get(cur)!;
      out.unshift(n.article);
      cur = n.parent;
    }
    return out;
  }

  private addChildren(data: ArticleNode, now: number): void {
    const parent = this.nodes.get(data.title)!;
    const fresh = data.branches.filter((b) => !this.nodes.has(b.title));
    this.place(parent, fresh, now, false);
  }

  private place(
    parent: MapNode,
    items: Article[],
    now: number,
    typed: boolean,
  ): void {
    if (!items.length) return;
    const isRoot = parent.parent === null;
    const grand = parent.parent ? this.nodes.get(parent.parent) : null;
    const base = grand
      ? Math.atan2(parent.y - grand.y, parent.x - grand.x)
      : -Math.PI / 2;
    const spread = isRoot ? ROOT_SPREAD : CHILD_SPREAD;
    const radius = isRoot ? ROOT_RADIUS : CHILD_RADIUS;
    const existing = parent.children.length;
    const total = existing + items.length;
    items.forEach((a, i) => {
      const slot = existing + i;
      const angle = isRoot
        ? base + (spread * slot) / Math.max(total, 1)
        : base - spread / 2 + (spread * (slot + 0.5)) / Math.max(total, 1);
      const r = radius + (slot % 2) * 28;
      const node: MapNode = {
        article: a,
        parent: parent.article.title,
        children: [],
        expanded: false,
        typed,
        x: parent.x + Math.cos(angle) * r * STRETCH_X,
        y: parent.y + Math.sin(angle) * r * STRETCH_Y,
        bornAt: now,
      };
      this.nodes.set(a.title, node);
      parent.children.push(a.title);
    });
    this.relax();
  }

  private relax(): void {
    const list = [...this.nodes.values()];
    const boxes = list.map((n) => labelBox(n.article.title));
    for (let iter = 0; iter < 60; iter++) {
      let moved = false;
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i];
          const b = list[j];
          const aFixed = a.expanded || a.parent === null;
          const bFixed = b.expanded || b.parent === null;
          if (aFixed && bFixed) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const overlapX = (boxes[i].w + boxes[j].w) / 2 - Math.abs(dx);
          const overlapY = (boxes[i].h + boxes[j].h) / 2 - Math.abs(dy);
          if (overlapX <= 0 || overlapY <= 0) continue;
          const share = aFixed || bFixed ? 1 : 0.5;
          const vertical = overlapY < overlapX * 1.5;
          const sign = (vertical ? dy : dx) >= 0 ? 1 : -1;
          const push = (vertical ? overlapY : overlapX) * share + 0.5;
          const axis = vertical ? "y" : "x";
          if (!aFixed) a[axis] -= sign * push;
          if (!bFixed) b[axis] += sign * push;
          moved = true;
        }
      }
      if (!moved) break;
    }
  }
}
