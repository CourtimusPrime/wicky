import { wrapTitle } from "../game/label.ts";
import { ADVANCE, drawText, GLYPH_H, textWidth } from "../render/font.ts";

const LINE_GAP = 3;
const ACCENT_ROOM = 2;

export function pixelText(
  host: HTMLElement,
  text: string,
  color: string,
  scale: number,
  maxWidthCss = Number.POSITIVE_INFINITY,
  maxLines = 2,
): void {
  const perLine = Math.max(4, Math.floor(maxWidthCss / (ADVANCE * scale)));
  const lines = maxLines > 1 ? wrapTitle(text, perLine, maxLines) : [text];
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, ...lines.map(textWidth));
  canvas.height = lines.length * (GLYPH_H + LINE_GAP) - LINE_GAP + ACCENT_ROOM;
  canvas.style.width = `${canvas.width * scale}px`;
  canvas.style.height = `${canvas.height * scale}px`;
  canvas.className = "pixel-text";
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d")!;
  for (const [i, line] of lines.entries())
    drawText(ctx, line, 0, ACCENT_ROOM + i * (GLYPH_H + LINE_GAP), color);
  const sr = document.createElement("span");
  sr.className = "sr-only";
  sr.textContent = text;
  host.replaceChildren(canvas, sr);
}
