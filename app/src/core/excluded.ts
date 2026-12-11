import raw from "../../../pipeline/config/excluded.txt?raw";

export const EXCLUDED = new Set(
  raw
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#")),
);
