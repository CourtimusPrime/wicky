import { shortLabel } from "./label.ts";
import type { MapNode } from "./session.ts";

const CHARGE = 1100;
const CHARGE_RANGE = 180;
const LINK_STRENGTH = 0.9;
const REST = 54;
const LEAF_ARC = 72;
const ANCHOR_REST = 380;
const ANCHOR_CHARGE = 180;
const LEAF_STRENGTH = 0.35;
const LEAF_PARENT_SHARE = 0.1;
const CLUSTER_SEPARATION = 2.5;
const ANCHOR_KIDS = 6;
const CROSS_WEIGHT = 0.15;
const VELOCITY_DECAY = 0.45;
const COOLING_FRICTION = 0.35;
const MAX_DECAY = 0.85;
const COLLIDE_PASSES = 2;
const COLLIDE_STRENGTH = 0.6;
const BOX_PAD = 4;
const CENTER = 0.01;
const MAX_SPEED = 10;
const LABEL_H = 22;
const CHAR_W = 6;

export const ALPHA_DECAY = 0.0228;
export const ALPHA_MIN = 0.002;

function footprint(n: MapNode): number {
  return Math.max(18, shortLabel(n.article.title).length * CHAR_W + 6);
}

export function slotAngle(
  k: number,
  count: number,
  back: number | null,
): number {
  if (back === null) return -Math.PI / 2 + (2 * Math.PI * k) / count;
  return back + (2 * Math.PI * (k + 1)) / (count + 1);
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

  const parentOf = list.map((node) =>
    node.parent === null ? -1 : (index.get(node.parent) ?? -1),
  );
  const cluster = list.map((node, i) =>
    node.visited || parentOf[i] < 0 ? i : parentOf[i],
  );

  for (let j = 0; j < n; j++) {
    const parent = list[j];
    const leaves = parent.children
      .map((t) => index.get(t))
      .filter((i): i is number => i !== undefined && !list[i].visited);
    if (!leaves.length) continue;
    const g = parentOf[j];
    const back =
      g >= 0 ? Math.atan2(list[g].y - parent.y, list[g].x - parent.x) : null;
    const radius = Math.max(REST, (leaves.length * LEAF_ARC) / (2 * Math.PI));
    leaves.forEach((i, k) => {
      const angle = slotAngle(k, leaves.length, back);
      const tx = parent.x + Math.cos(angle) * radius;
      const ty = parent.y + Math.sin(angle) * radius;
      const ex = (tx - list[i].x) * LEAF_STRENGTH * alpha;
      const ey = (ty - list[i].y) * LEAF_STRENGTH * alpha;
      fx[i] += ex * (1 - LEAF_PARENT_SHARE);
      fy[i] += ey * (1 - LEAF_PARENT_SHARE);
      fx[j] -= ex * LEAF_PARENT_SHARE;
      fy[j] -= ey * LEAF_PARENT_SHARE;
    });
  }

  const links: [number, number, number][] = [];
  const degree = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const j = parentOf[i];
    if (j < 0 || !list[i].visited) continue;
    links.push([j, i, ANCHOR_REST]);
    degree[i]++;
    degree[j]++;
  }
  const treeCount = links.length;
  for (const [from, to] of cross) {
    const i = index.get(from);
    const j = index.get(to);
    if (i === undefined || j === undefined) continue;
    if (!list[i].visited || !list[j].visited) continue;
    links.push([i, j, ANCHOR_REST * 1.3]);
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
    const apart = cluster[i] === cluster[j] ? 1 : CLUSTER_SEPARATION;
    let f =
      d2 > CHARGE_RANGE * CHARGE_RANGE
        ? 0
        : (CHARGE * apart) / Math.max(d2, 64);
    if (weight[i] && weight[j])
      f += (ANCHOR_CHARGE * weight[i] * weight[j]) / Math.max(d, 40);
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

  const decay = Math.min(
    MAX_DECAY,
    VELOCITY_DECAY + (1 - alpha) * COOLING_FRICTION,
  );
  let energy = 0;
  for (let i = 0; i < n; i++) {
    const node = list[i];
    if (node.pinned) {
      node.vx = 0;
      node.vy = 0;
      continue;
    }
    node.vx = (node.vx + fx[i] - node.x * CENTER * alpha) * (1 - decay);
    node.vy = (node.vy + fy[i] - node.y * CENTER * alpha) * (1 - decay);
    const speed = Math.hypot(node.vx, node.vy);
    if (speed > MAX_SPEED) {
      node.vx = (node.vx / speed) * MAX_SPEED;
      node.vy = (node.vy / speed) * MAX_SPEED;
    }
    node.x += node.vx;
    node.y += node.vy;
    energy += node.vx * node.vx + node.vy * node.vy;
  }

  for (let pass = 0; pass < COLLIDE_PASSES; pass++)
    collide(list, widths, labelH, Math.min(1, 0.2 + alpha * 2));
  return energy;
}

export function collide(
  list: MapNode[],
  widths: number[],
  labelH: number,
  strength = 1,
): number {
  let overlaps = 0;
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const ox = (widths[i] + widths[j]) / 2 + BOX_PAD - Math.abs(dx);
      if (ox <= 0) continue;
      const oy = labelH + BOX_PAD - Math.abs(dy);
      if (oy <= 0) continue;
      overlaps++;
      const shareA = a.pinned ? 0 : b.pinned ? 1 : 0.5;
      const shareB = b.pinned ? 0 : a.pinned ? 1 : 0.5;
      if (ox < oy) {
        const sign = dx > 0 || (dx === 0 && i < j) ? 1 : -1;
        const push = ox * COLLIDE_STRENGTH * strength * sign;
        a.x -= push * shareA;
        b.x += push * shareB;
        a.vx *= 0.5;
        b.vx *= 0.5;
      } else {
        const sign = dy > 0 || (dy === 0 && i < j) ? 1 : -1;
        const push = oy * COLLIDE_STRENGTH * strength * sign;
        a.y -= push * shareA;
        b.y += push * shareB;
        a.vy *= 0.5;
        b.vy *= 0.5;
      }
    }
  }
  return overlaps;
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
