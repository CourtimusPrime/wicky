export const MAX_LABEL = 13;
export const LINE_H = 9;

export function shortLabel(title: string): string {
  const chars = [...title];
  return chars.length > MAX_LABEL
    ? `${chars.slice(0, MAX_LABEL - 1).join("")}..`
    : title;
}

export function wrapTitle(
  title: string,
  width = MAX_LABEL,
  maxLines = 3,
): string[] {
  const lines: string[] = [];
  let cur = "";
  for (const w of title.split(" ")) {
    if (!cur) cur = w;
    else if (`${cur} ${w}`.length <= width) cur += ` ${w}`;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  const clipped = lines
    .slice(0, maxLines)
    .map((l) => (l.length > width + 2 ? `${l.slice(0, width)}..` : l));
  if (lines.length > maxLines)
    clipped[maxLines - 1] = `${clipped[maxLines - 1].slice(0, width - 2)}..`;
  return clipped;
}
