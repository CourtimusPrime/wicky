import { TIERS } from "../core/config.ts";
import { tierOf } from "../core/rarity.ts";
import { LINE_H, wrapTitle as wrap } from "../game/label.ts";
import type { MapNode, Session } from "../game/session.ts";
import { drawText, textWidth } from "./font.ts";

export const PX = 2;
const ACCENT_ROOM = 2;
const LABEL_PAD_X = 124;
const LABEL_PAD_Y = 50;
const BG = "#12132a";
const EDGE = "#3b3f6b";
const ROUTE = "#f2c230";
const FILL = "#1f2247";
const FILL_DONE = "#2c3170";
const POP_MS = 240;

interface Hit {
  title: string;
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

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private cam = { x: 0, y: 0, zoom: 1 };
  private camTarget: { x: number; y: number } | null = null;
  private labels = new Map<string, HTMLCanvasElement>();
  private hits: Hit[] = [];
  private particles: Particle[] = [];
  readonly loading = new Set<string>();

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
    this.camTarget = null;
  }

  pan(dxCss: number, dyCss: number): void {
    this.camTarget = null;
    this.cam.x -= dxCss / PX / this.cam.zoom;
    this.cam.y -= dyCss / PX / this.cam.zoom;
  }

  zoomBy(factor: number): void {
    this.cam.zoom = Math.min(1.6, Math.max(0.35, this.cam.zoom * factor));
  }

  rectOf(title: string): { x: number; y: number; w: number; h: number } | null {
    const h = this.hits.find((hit) => hit.title === title);
    return h ? { x: h.x * PX, y: h.y * PX, w: h.w * PX, h: h.h * PX } : null;
  }

  hitTest(cssX: number, cssY: number): string | null {
    const x = cssX / PX;
    const y = cssY / PX;
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const h = this.hits[i];
      if (
        x >= h.x - 3 &&
        x <= h.x + h.w + 3 &&
        y >= h.y - 3 &&
        y <= h.y + h.h + 3
      )
        return h.title;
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
      Math.round((y - this.cam.y) * this.cam.zoom + this.h / 2),
    ];
  }

  fit(points: { x: number; y: number }[]): void {
    if (!points.length) return;
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const [minX, maxX, minY, maxY] = [
      Math.min(...xs),
      Math.max(...xs),
      Math.min(...ys),
      Math.max(...ys),
    ];
    const spanX = Math.max(1, maxX - minX);
    const spanY = Math.max(1, maxY - minY);
    const zoom = Math.min(
      1,
      (this.w - LABEL_PAD_X) / spanX,
      (this.h - LABEL_PAD_Y) / spanY,
    );
    this.cam.zoom = Math.max(0.8, zoom);
    this.camTarget = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  }

  private label(text: string, color: string): HTMLCanvasElement {
    const key = `${color}|${text}`;
    const hit = this.labels.get(key);
    if (hit) return hit;
    const lines = wrap(text);
    const c = document.createElement("canvas");
    c.width = Math.max(1, ...lines.map(textWidth));
    c.height = lines.length * LINE_H - 2 + ACCENT_ROOM;
    const g = c.getContext("2d")!;
    for (const [i, l] of lines.entries())
      drawText(g, l, 0, ACCENT_ROOM + i * LINE_H, color);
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
      if (!dotted || i % 3 !== 2) ctx.fillRect(x0, y0, 1, 1);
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

  private box(
    x: number,
    y: number,
    w: number,
    h: number,
    fill: string,
    border: string,
    thick: number,
  ): void {
    const ctx = this.ctx;
    ctx.fillStyle = border;
    ctx.fillRect(x + 1, y, w - 2, h);
    ctx.fillRect(x, y + 1, w, h - 2);
    ctx.fillStyle = fill;
    ctx.fillRect(x + thick, y + thick, w - thick * 2, h - thick * 2);
  }

  private stars(now: number): void {
    const ctx = this.ctx;
    for (let i = 0; i < 70; i++) {
      const sx =
        (((i * 7919 + Math.floor(this.cam.x * 0.2)) % this.w) + this.w) %
        this.w;
      const sy =
        (((i * 104729 + Math.floor(this.cam.y * 0.2)) % this.h) + this.h) %
        this.h;
      const twinkle = Math.sin(now / 600 + i) > 0.6;
      ctx.fillStyle = twinkle ? "#6d73b8" : "#2a2d58";
      ctx.fillRect(sx, sy, 1, 1);
    }
  }

  draw(session: Session, now: number): void {
    const ctx = this.ctx;
    if (this.camTarget) {
      this.cam.x += (this.camTarget.x - this.cam.x) * 0.12;
      this.cam.y += (this.camTarget.y - this.cam.y) * 0.12;
    }
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, this.w, this.h);
    this.stars(now);

    const routeSet = new Set(
      session.won ? session.route().map((a) => a.title) : [],
    );
    const pop = (n: MapNode) =>
      Math.min(1, Math.floor(((now - n.bornAt) / POP_MS) * 4 + 1) / 4);

    for (const n of session.nodes.values()) {
      if (!n.parent) continue;
      const p = session.nodes.get(n.parent)!;
      const s = pop(n);
      const [x0, y0] = this.screen(p.x, p.y);
      const [x1, y1] = this.screen(
        p.x + (n.x - p.x) * s,
        p.y + (n.y - p.y) * s,
      );
      const onRoute =
        routeSet.has(n.article.title) && routeSet.has(p.article.title);
      this.line(
        x0,
        y0,
        x1,
        y1,
        onRoute ? ROUTE : EDGE,
        !n.expanded && !onRoute,
      );
    }

    this.hits = [];
    const ordered = [...session.nodes.values()].sort(
      (a, b) => Number(a.expanded) - Number(b.expanded),
    );
    for (const n of ordered)
      this.drawNode(session, n, pop(n), now, routeSet.has(n.article.title));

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

  private drawNode(
    session: Session,
    n: MapNode,
    scale: number,
    now: number,
    onRoute: boolean,
  ): void {
    const title = n.article.title;
    const isStart = n.parent === null;
    const isTarget = title === session.pair.target;
    const tierColor = TIERS[tierOf(n.article.views)].color;
    const [cx, cy] = this.screen(n.x, n.y);
    if (scale < 1) {
      const s = Math.max(2, Math.round(10 * scale));
      this.box(cx - s, cy - Math.round(s / 2), s * 2, s, FILL, tierColor, 1);
      return;
    }
    const textColor = isTarget ? "#f2c230" : n.expanded ? "#ffffff" : "#c9cbe8";
    const sprite = this.label(title, textColor);
    const w = sprite.width + 8;
    const h = sprite.height + 6;
    const x = cx - Math.floor(w / 2);
    const y = cy - Math.floor(h / 2);
    let border = isStart ? "#ffffff" : tierColor;
    if (isTarget) border = Math.floor(now / 300) % 2 ? "#f2c230" : "#fff3b0";
    if (this.loading.has(title) && Math.floor(now / 120) % 2)
      border = "#ffffff";
    if (onRoute && session.won) border = ROUTE;
    const thick = n.expanded || isTarget ? 2 : 1;
    if (session.focus === title && !session.won)
      this.box(x - 2, y - 2, w + 4, h + 4, BG, "#ffffff", 1);
    this.box(x, y, w, h, n.expanded ? FILL_DONE : FILL, border, thick);
    this.ctx.drawImage(sprite, x + 4, y + 3);
    if (isTarget) this.flag(x + w - 3, y - 6);
    if (isStart) this.home(x - 4, y - 6);
    this.hits.push({ title, x, y, w, h });
  }

  private flag(x: number, y: number): void {
    const ctx = this.ctx;
    ctx.fillStyle = "#c9cbe8";
    ctx.fillRect(x, y, 1, 8);
    ctx.fillStyle = "#f2c230";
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
