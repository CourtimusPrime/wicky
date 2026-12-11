export const MAX_CHARS = 14;
export const CHAR_W = 6;
export const LINE_H = 9;
const PAD_X = 8;
const PAD_Y = 8;
const MARGIN = 1.25;

export function wrapTitle(title: string): string[] {
  const lines: string[] = [];
  let cur = "";
  for (const w of title.split(" ")) {
    if (!cur) cur = w;
    else if (`${cur} ${w}`.length <= MAX_CHARS) cur += ` ${w}`;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  const clipped = lines
    .slice(0, 2)
    .map((l) => (l.length > MAX_CHARS + 2 ? `${l.slice(0, MAX_CHARS)}..` : l));
  if (lines.length > 2) clipped[1] = `${clipped[1].slice(0, MAX_CHARS - 2)}..`;
  return clipped;
}

export function labelBox(title: string): { w: number; h: number } {
  const lines = wrapTitle(title);
  const chars = Math.max(...lines.map((l) => [...l].length));
  return {
    w: (chars * CHAR_W + PAD_X) * MARGIN,
    h: (lines.length * LINE_H + PAD_Y) * MARGIN,
  };
}
