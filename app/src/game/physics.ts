import { shortLabel } from "./label.ts";
import type { MapNode } from "./session.ts";

const CHARGE = 1100;
const CHARGE_RANGE = 200;
const SPRING = 0.05;
const REST = 46;
const DAMPING = 0.78;
const MAX_SPEED = 14;
const GRAVITY = 0.0015;
const LABEL_H = 22;
const CHAR_W = 6;
const CROSS_REST = 110;
const CROSS_SPRING = 0.004;

function footprint(n: MapNode): number {
  return Math.max(18, shortLabel(n.article.title).length * CHAR_W + 6);
}

export function step(
  nodes: Map<string, MapNode>,
  labelScale = 1,
  cross: [string, string][] = [],
): number {
  const list = [...nodes.values()];
  const fx = new Float64Array(list.length);
  const fy = new Float64Array(list.length);
  const index = new Map(list.map((n, i) => [n.article.title, i]));
  const widths = list.map((n) => footprint(n) * labelScale);
  const labelH = LABEL_H * labelScale;

  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      if (dx === 0 && dy === 0) {
        dx = (i - j) * 0.01;
        dy = 0.01;
      }
      const d2 = dx * dx + dy * dy;
      if (d2 > CHARGE_RANGE * CHARGE_RANGE) continue;
      const d = Math.sqrt(d2);
      let f = CHARGE / Math.max(d2, 64);
      const ox = (widths[i] + widths[j]) / 2 - Math.abs(dx);
      const oy = labelH - Math.abs(dy);
      if (ox > 0 && oy > 0) f += Math.min(ox, oy) * 0.6;
      const ux = dx / d;
      const uy = dy / d;
      fx[i] -= ux * f;
      fy[i] -= uy * f;
      fx[j] += ux * f;
      fy[j] += uy * f;
    }
  }

  for (let i = 0; i < list.length; i++) {
    const n = list[i];
    if (n.parent === null) continue;
    const j = index.get(n.parent);
    if (j === undefined) continue;
    const p = list[j];
    const dx = n.x - p.x;
    const dy = n.y - p.y;
    const d = Math.hypot(dx, dy) || 0.01;
    const rest = REST + Math.min(40, p.children.length * 2);
    const f = (d - rest) * SPRING;
    fx[i] -= (dx / d) * f;
    fy[i] -= (dy / d) * f;
    fx[j] += (dx / d) * f * 0.5;
    fy[j] += (dy / d) * f * 0.5;
  }

  for (const [from, to] of cross) {
    const i = index.get(from);
    const j = index.get(to);
    if (i === undefined || j === undefined) continue;
    const dx = list[j].x - list[i].x;
    const dy = list[j].y - list[i].y;
    const d = Math.hypot(dx, dy) || 0.01;
    if (d < CROSS_REST) continue;
    const f = (d - CROSS_REST) * CROSS_SPRING;
    fx[i] += (dx / d) * f;
    fy[i] += (dy / d) * f;
    fx[j] -= (dx / d) * f;
    fy[j] -= (dy / d) * f;
  }

  let energy = 0;
  for (let i = 0; i < list.length; i++) {
    const n = list[i];
    if (n.pinned) {
      n.vx = 0;
      n.vy = 0;
      continue;
    }
    const mass = n.expanded ? 2 : 1;
    n.vx = (n.vx + (fx[i] - n.x * GRAVITY) / mass) * DAMPING;
    n.vy = (n.vy + (fy[i] - n.y * GRAVITY) / mass) * DAMPING;
    const speed = Math.hypot(n.vx, n.vy);
    if (speed > MAX_SPEED) {
      n.vx = (n.vx / speed) * MAX_SPEED;
      n.vy = (n.vy / speed) * MAX_SPEED;
    }
    n.x += n.vx;
    n.y += n.vy;
    energy += n.vx * n.vx + n.vy * n.vy;
  }
  return energy;
}

export function settle(nodes: Map<string, MapNode>, maxSteps = 400): number {
  let steps = 0;
  while (steps < maxSteps && step(nodes) > 0.05) steps++;
  return steps;
}
