import { shortLabel } from "./label.ts";
import type { MapNode } from "./session.ts";

const CHARGE = 1100;
const CHARGE_RANGE = 180;
const LINK_STRENGTH = 0.9;
const REST = 54;
const CROSS_REST = 100;
const ANCHOR_REST = 190;
const ANCHOR_CHARGE = 60;
const ANCHOR_KIDS = 6;
const CROSS_WEIGHT = 0.15;
const VELOCITY_DECAY = 0.45;
const CENTER = 0.01;
const MAX_SPEED = 10;
const LABEL_H = 22;
const CHAR_W = 6;

export const ALPHA_DECAY = 0.0228;
export const ALPHA_MIN = 0.002;

function footprint(n: MapNode): number {
  return Math.max(18, shortLabel(n.article.title).length * CHAR_W + 6);
}

export interface StepOptions {
  alpha?: number;
  labelScale?: number;
  cross?: [string, string][];
}

export function step(
  nodes: Map<string, MapNode>,
  opts: StepOptions = {},
): number {
  const alpha = opts.alpha ?? 1;
  const labelScale = opts.labelScale ?? 1;
  const cross = opts.cross ?? [];
  const list = [...nodes.values()];
  const n = list.length;
  const fx = new Float64Array(n);
  const fy = new Float64Array(n);
  const index = new Map(list.map((node, i) => [node.article.title, i]));
  const widths = list.map((node) => footprint(node) * labelScale);
  const labelH = LABEL_H * labelScale;

  const links: [number, number, number][] = [];
  const degree = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const p = list[i].parent;
    const j = p === null ? undefined : index.get(p);
    if (j === undefined) continue;
    const rest = list[i].visited
      ? ANCHOR_REST
      : REST + Math.min(40, list[j].children.length * 2);
    links.push([j, i, rest]);
    degree[i]++;
    degree[j]++;
  }
  const treeCount = links.length;
  for (const [from, to] of cross) {
    const i = index.get(from);
    const j = index.get(to);
    if (i === undefined || j === undefined) continue;
    const anchors = list[i].visited && list[j].visited;
    links.push([i, j, anchors ? ANCHOR_REST * 1.3 : CROSS_REST]);
    degree[i]++;
    degree[j]++;
  }

  const weight = list.map((node) =>
    node.visited ? 1 + node.children.length / ANCHOR_KIDS : 0,
  );
  const pairs: [number, number, number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      let dx = list[j].x - list[i].x;
      let dy = list[j].y - list[i].y;
      if (dx === 0 && dy === 0) {
        dx = (i - j) * 0.01;
        dy = 0.01;
      }
      const d2 = dx * dx + dy * dy;
      if (d2 > CHARGE_RANGE * CHARGE_RANGE && !(weight[i] && weight[j]))
        continue;
      pairs.push([i, j, dx, dy, d2]);
    }
  }

  for (const [i, j, dx, dy, d2] of pairs) {
    const d = Math.sqrt(d2);
    let f = d2 > CHARGE_RANGE * CHARGE_RANGE ? 0 : CHARGE / Math.max(d2, 64);
    if (weight[i] && weight[j])
      f += (ANCHOR_CHARGE * weight[i] * weight[j]) / Math.max(d, 40);
    const ox = (widths[i] + widths[j]) / 2 - Math.abs(dx);
    const oy = labelH - Math.abs(dy);
    if (ox > 0 && oy > 0) f += Math.min(ox, oy) * 0.6;
    f *= alpha;
    const ux = dx / d;
    const uy = dy / d;
    fx[i] -= ux * f;
    fy[i] -= uy * f;
    fx[j] += ux * f;
    fy[j] += uy * f;
  }

  links.forEach(([i, j, rest], k) => {
    const dx = list[j].x - list[i].x;
    const dy = list[j].y - list[i].y;
    const d = Math.hypot(dx, dy) || 0.01;
    const weight = k < treeCount ? 1 : CROSS_WEIGHT;
    const strength = (LINK_STRENGTH * weight) / Math.min(degree[i], degree[j]);
    const pull = ((d - rest) / d) * strength * alpha;
    const bias = degree[i] / (degree[i] + degree[j]);
    fx[j] -= dx * pull * bias;
    fy[j] -= dy * pull * bias;
    fx[i] += dx * pull * (1 - bias);
    fy[i] += dy * pull * (1 - bias);
  });

  let energy = 0;
  for (let i = 0; i < n; i++) {
    const node = list[i];
    if (node.pinned) {
      node.vx = 0;
      node.vy = 0;
      continue;
    }
    node.vx =
      (node.vx + fx[i] - node.x * CENTER * alpha) * (1 - VELOCITY_DECAY);
    node.vy =
      (node.vy + fy[i] - node.y * CENTER * alpha) * (1 - VELOCITY_DECAY);
    const speed = Math.hypot(node.vx, node.vy);
    if (speed > MAX_SPEED) {
      node.vx = (node.vx / speed) * MAX_SPEED;
      node.vy = (node.vy / speed) * MAX_SPEED;
    }
    node.x += node.vx;
    node.y += node.vy;
    energy += node.vx * node.vx + node.vy * node.vy;
  }
  return energy;
}

export function settle(
  nodes: Map<string, MapNode>,
  cross: [string, string][] = [],
): number {
  let alpha = 1;
  let steps = 0;
  while (alpha > ALPHA_MIN) {
    step(nodes, { alpha, cross });
    alpha *= 1 - ALPHA_DECAY;
    steps++;
  }
  return steps;
}
