import { TIERS } from "../core/config.ts";
import { tierOf } from "../core/rarity.ts";
import { LINE_H, shortLabel, wrapTitle } from "../game/label.ts";
import type { MapNode, Session } from "../game/session.ts";
import { drawText, textWidth } from "./font.ts";

export const PX = 2;
export const MORE_PREFIX = "+more:";
const ACCENT_ROOM = 2;
const BG = "#12132a";
const EDGE = "#3b3f6b";
const EDGE_OPEN = "#5a6096";
const CROSS = "#3a3f8a";
const CROSS_ALPHA = 0.25;
const GLOW = "#f2c230";
const PLATE = "rgba(18,19,42,0.82)";
const POP_MS = 260;
const FULL_LABEL_ZOOM = 0.95;
const MIN_LABEL_ZOOM = 0.35;
const MAX_LABEL_DEPTH = 5;
const UNRELATED_FADE = 0.35;

interface Hit {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

const masks = new Map<number, boolean[][]>();
function circleMask(r: number): boolean[][] {
  const hit = masks.get(r);
  if (hit) return hit;
  const size = r * 2 + 1;
  const m = Array.from({ length: size }, (_, y) =>
    Array.from(
      { length: size },
      (_, x) => (x - r) ** 2 + (y - r) ** 2 <= r * r + r * 0.8,
    ),
  );
  masks.set(r, m);
  return m;
}

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  readonly loading = new Set<string>();
  hover: string | null = null;
  topInset = 0;
  private related = new Set<string>();
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private cam = { x: 0, y: 0, zoom: 1 };
  private camTarget: { x: number; y: number } | null = null;
  private labels = new Map<string, HTMLCanvasElement>();
  private hits: Hit[] = [];
  private particles: Particle[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false })!;
    this.resize();
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.w = Math.max(1, Math.ceil(rect.width / PX));
    this.h = Math.max(1, Math.ceil(rect.height / PX));
    this.canvas.width = this.w;
    this.canvas.height = this.h;
    this.ctx.imageSmoothingEnabled = false;
  }

  follow(x: number, y: number): void {
    this.camTarget = { x, y };
  }

  jump(x: number, y: number): void {
    this.cam.x = x;
    this.cam.y = y;
    this.cam.zoom = Math.min(1, Math.max(0.85, this.w / 260));
    this.camTarget = null;
  }

  pan(dxCss: number, dyCss: number): void {
    this.camTarget = null;
    this.cam.x -= dxCss / PX / this.cam.zoom;
    this.cam.y -= dyCss / PX / this.cam.zoom;
  }

  zoomBy(factor: number, cssX?: number, cssY?: number): void {
    const before =
      cssX === undefined || cssY === undefined
        ? null
        : this.toWorld(cssX, cssY);
    this.cam.zoom = Math.min(2.2, Math.max(0.3, this.cam.zoom * factor));
    if (!before || cssX === undefined || cssY === undefined) return;
    const after = this.toWorld(cssX, cssY);
    this.camTarget = null;
    this.cam.x += before.x - after.x;
    this.cam.y += before.y - after.y;
  }

  private get centerY(): number {
    return (this.h + this.topInset / PX) / 2;
  }

  get zoom(): number {
    return this.cam.zoom;
  }

  toWorld(cssX: number, cssY: number): { x: number; y: number } {
    return {
      x: (cssX / PX - this.w / 2) / this.cam.zoom + this.cam.x,
      y: (cssY / PX - this.centerY) / this.cam.zoom + this.cam.y,
    };
  }

  rectOf(id: string): { x: number; y: number; w: number; h: number } | null {
    const h = this.hits.find((hit) => hit.id === id);
    return h ? { x: h.x * PX, y: h.y * PX, w: h.w * PX, h: h.h * PX } : null;
  }

  hitTest(cssX: number, cssY: number): string | null {
    const x = cssX / PX;
    const y = cssY / PX;
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const h = this.hits[i];
      if (
        x >= h.x - 2 &&
        x <= h.x + h.w + 2 &&
        y >= h.y - 2 &&
        y <= h.y + h.h + 2
      )
        return h.id;
    }
    return null;
  }

  burst(x: number, y: number, color: string, count = 18): void {
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const s = 0.6 + Math.random() * 1.4;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s - 0.6,
        life: 40 + Math.random() * 25,
        color,
      });
    }
  }

  private screen(x: number, y: number): [number, number] {
    return [
      Math.round((x - this.cam.x) * this.cam.zoom + this.w / 2),
      Math.round((y - this.cam.y) * this.cam.zoom + this.centerY),
    ];
  }

  private label(lines: string[], color: string): HTMLCanvasElement {
    const key = `${color}|${lines.join("\n")}`;
    const hit = this.labels.get(key);
    if (hit) return hit;
    const c = document.createElement("canvas");
    c.width = Math.max(1, ...lines.map(textWidth));
    c.height = lines.length * LINE_H - 2 + ACCENT_ROOM;
    const g = c.getContext("2d")!;
    for (const [i, l] of lines.entries()) {
      const offset = Math.floor((c.width - textWidth(l)) / 2);
      drawText(g, l, offset, ACCENT_ROOM + i * LINE_H, color);
    }
    this.labels.set(key, c);
    return c;
  }

  private line(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    color: string,
    dotted: boolean,
    thick: boolean,
  ): void {
    const ctx = this.ctx;
    ctx.fillStyle = color;
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    let i = 0;
    for (let guard = 0; guard < 4000; guard++) {
      if (!dotted || i % 3 !== 2)
        ctx.fillRect(x0, y0, thick ? 2 : 1, thick ? 2 : 1);
      i++;
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x0 += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y0 += sy;
      }
    }
  }

  private disc(cx: number, cy: number, r: number, color: string): void {
    const m = circleMask(r);
    this.ctx.fillStyle = color;
    for (let y = 0; y < m.length; y++) {
      let start = -1;
      for (let x = 0; x <= m.length; x++) {
        const on = x < m.length && m[y][x];
        if (on && start < 0) start = x;
        if (!on && start >= 0) {
          this.ctx.fillRect(cx - r + start, cy - r + y, x - start, 1);
          start = -1;
        }
      }
    }
  }

  private stars(now: number): void {
    const ctx = this.ctx;
    for (let i = 0; i < 80; i++) {
      const sx =
        (((i * 7919 - Math.floor(this.cam.x * 0.15)) % this.w) + this.w) %
        this.w;
      const sy =
        (((i * 104729 - Math.floor(this.cam.y * 0.15)) % this.h) + this.h) %
        this.h;
      ctx.fillStyle = Math.sin(now / 700 + i) > 0.6 ? "#6d73b8" : "#25285a";
      ctx.fillRect(sx, sy, 1, 1);
    }
  }

  draw(session: Session, now: number): void {
    const ctx = this.ctx;
    if (this.camTarget) {
      this.cam.x += (this.camTarget.x - this.cam.x) * 0.1;
      this.cam.y += (this.camTarget.y - this.cam.y) * 0.1;
      if (
        Math.hypot(
          this.camTarget.x - this.cam.x,
          this.camTarget.y - this.cam.y,
        ) < 0.5
      )
        this.camTarget = null;
    }
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, this.w, this.h);
    this.stars(now);

    const glowTarget = session.won
      ? session.pair.target
      : (this.hover ?? session.focus);
    const glowPath = session.pathTo(glowTarget);
    const glow = new Set(glowPath);
    const glowSteps = new Set(
      glowPath.slice(1).map((t, i) => `${glowPath[i]}\n${t}`),
    );
    const onPath = (a: string, b: string) =>
      glowSteps.has(`${a}\n${b}`) || glowSteps.has(`${b}\n${a}`);

    for (const [from, to] of session.edges()) {
      const a = session.nodes.get(from)!;
      const b = session.nodes.get(to)!;
      const [x0, y0] = this.screen(a.x, a.y);
      const [x1, y1] = this.screen(b.x, b.y);
      const lit = onPath(from, to);
      const near = from === glowTarget || to === glowTarget;
      if (!lit && !near && !b.sharedRef && !(a.visited && b.visited)) continue;
      this.ctx.globalAlpha = lit ? 1 : near ? 0.75 : CROSS_ALPHA;
      this.line(
        x0,
        y0,
        x1,
        y1,
        lit ? GLOW : near ? EDGE_OPEN : CROSS,
        !lit,
        lit,
      );
      this.ctx.globalAlpha = 1;
    }

    for (const n of session.nodes.values()) {
      if (!n.parent) continue;
      const p = session.nodes.get(n.parent)!;
      const t = Math.min(1, (now - n.bornAt) / POP_MS);
      const [x0, y0] = this.screen(p.x, p.y);
      const [x1, y1] = this.screen(
        p.x + (n.x - p.x) * t,
        p.y + (n.y - p.y) * t,
      );
      const lit = onPath(n.article.title, p.article.title);
      this.line(
        x0,
        y0,
        x1,
        y1,
        lit ? GLOW : n.expanded ? EDGE_OPEN : EDGE,
        !n.expanded && !lit,
        lit,
      );
    }

    this.hits = [];
    const anchor = session.nodes.get(glowTarget);
    this.related = new Set(anchor?.children ?? []);
    for (const [from, to] of session.edges()) {
      if (from === glowTarget) this.related.add(to);
      if (to === glowTarget) this.related.add(from);
    }
    const rank = (n: MapNode) =>
      (glow.has(n.article.title) ? 2 : 0) +
      (this.related.has(n.article.title) ? 1 : 0);
    const ordered = [...session.nodes.values()].sort(
      (a, b) => rank(a) - rank(b) || a.depth - b.depth,
    );
    for (const n of ordered)
      this.drawNode(session, n, now, glow.has(n.article.title));
    if (!session.won) {
      for (const n of session.nodes.values())
        if (session.hasMore(n.article.title)) this.drawMore(session, n);
    }

    this.particles = this.particles.filter((p) => p.life > 0);
    for (const p of this.particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.05;
      p.life -= 1;
      const [sx, sy] = this.screen(p.x, p.y);
      ctx.fillStyle = p.color;
      ctx.fillRect(sx, sy, p.life > 20 ? 2 : 1, p.life > 20 ? 2 : 1);
    }
  }

  private radius(session: Session, n: MapNode): number {
    if (n.parent === null) return 8;
    if (n.article.title === session.pair.target) return 7;
    return n.visited ? 6 : 4;
  }

  private drawNode(
    session: Session,
    n: MapNode,
    now: number,
    lit: boolean,
  ): void {
    const title = n.article.title;
    const isStart = n.parent === null;
    const isTarget = title === session.pair.target;
    const isFocus = session.focus === title && !session.won;
    const tierColor = TIERS[tierOf(n.article.views)].color;
    const grow = Math.min(1, (now - n.bornAt) / POP_MS);
    const r = Math.max(
      1,
      Math.round(this.radius(session, n) * (grow < 1 ? 0.5 + grow / 2 : 1)),
    );
    const [cx, cy] = this.screen(n.x, n.y);
    if (cx < -80 || cx > this.w + 80 || cy < -40 || cy > this.h + 40) return;

    if (isFocus)
      this.disc(
        cx,
        cy,
        r + 3,
        Math.floor(now / 500) % 2 ? "#ffffff" : "#9aa0ff",
      );
    if (lit) this.disc(cx, cy, r + 2, GLOW);
    if (isTarget)
      this.disc(cx, cy, r + 2, Math.floor(now / 300) % 2 ? GLOW : "#fff3b0");
    const ring = isStart ? "#ffffff" : isTarget ? GLOW : tierColor;
    this.disc(
      cx,
      cy,
      r + 1,
      this.loading.has(title) && Math.floor(now / 120) % 2 ? "#ffffff" : BG,
    );
    this.disc(cx, cy, r, ring);
    if (!n.visited && !isStart && !isTarget)
      this.disc(cx, cy, Math.max(1, r - 2), "#1f2247");
    else {
      this.ctx.fillStyle = "rgba(255,255,255,0.75)";
      this.ctx.fillRect(cx - Math.ceil(r / 2), cy - Math.ceil(r / 2), 1, 1);
    }
    if (isTarget) this.flag(cx + r - 1, cy - r - 8);
    if (isStart) this.home(cx - 2, cy - r - 8);
    this.hits.push({
      id: title,
      x: cx - r - 1,
      y: cy - r - 1,
      w: r * 2 + 3,
      h: r * 2 + 3,
    });

    if (grow < 0.6) return;
    const full = isFocus || this.hover === title || isTarget || isStart;
    const keep = full || lit || n.visited;
    const dimmed = !keep && this.related.size > 0 && !this.related.has(title);
    const fade = keep
      ? 1
      : this.labelFade(n.depth) * (dimmed ? UNRELATED_FADE : 1);
    if (fade <= 0) return;
    const lines = full ? wrapTitle(title) : [shortLabel(title)];
    const color = isTarget
      ? GLOW
      : lit
        ? "#fff3b0"
        : n.visited || full
          ? "#ffffff"
          : "#b9bce0";
    const sprite = this.label(lines, color);
    const lx = cx - Math.floor(sprite.width / 2);
    const ly = cy + r + 3;
    this.ctx.globalAlpha = fade;
    this.ctx.fillStyle = PLATE;
    this.ctx.fillRect(lx - 2, ly - 1, sprite.width + 4, sprite.height + 2);
    this.ctx.drawImage(sprite, lx, ly);
    this.ctx.globalAlpha = 1;
    if (fade < 0.5) return;
    this.hits.push({
      id: title,
      x: lx - 2,
      y: ly - 1,
      w: sprite.width + 4,
      h: sprite.height + 2,
    });
  }

  private labelFade(depth: number): number {
    const zoom = this.cam.zoom;
    if (zoom >= FULL_LABEL_ZOOM) return 1;
    const t = (zoom - MIN_LABEL_ZOOM) / (FULL_LABEL_ZOOM - MIN_LABEL_ZOOM);
    const reach = Math.max(0, t) * MAX_LABEL_DEPTH;
    const raw = Math.min(1, Math.max(0, reach - depth + 1));
    return Math.round(raw * 4) / 4;
  }

  private drawMore(session: Session, n: MapNode): void {
    const [cx, cy] = this.screen(n.x, n.y);
    const r = this.radius(session, n);
    const bx = cx + r + 2;
    const by = cy - r - 10;
    const ctx = this.ctx;
    const busy = this.loading.has(MORE_PREFIX + n.article.title);
    ctx.fillStyle = busy ? "#ffffff" : "#5a6096";
    ctx.fillRect(bx + 1, by, 7, 9);
    ctx.fillRect(bx, by + 1, 9, 7);
    ctx.fillStyle = "#1f2247";
    ctx.fillRect(bx + 1, by + 1, 7, 7);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(bx + 4, by + 2, 1, 5);
    ctx.fillRect(bx + 2, by + 4, 5, 1);
    this.hits.push({
      id: MORE_PREFIX + n.article.title,
      x: bx - 2,
      y: by - 2,
      w: 13,
      h: 13,
    });
  }

  private flag(x: number, y: number): void {
    const ctx = this.ctx;
    ctx.fillStyle = "#c9cbe8";
    ctx.fillRect(x, y, 1, 8);
    ctx.fillStyle = GLOW;
    ctx.fillRect(x + 1, y, 4, 3);
    ctx.fillRect(x + 1, y + 1, 5, 1);
  }

  private home(x: number, y: number): void {
    const ctx = this.ctx;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x + 2, y, 1, 1);
    ctx.fillRect(x + 1, y + 1, 3, 1);
    ctx.fillRect(x, y + 2, 5, 1);
    ctx.fillRect(x + 1, y + 3, 3, 3);
  }
}
