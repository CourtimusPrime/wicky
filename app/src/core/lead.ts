const NAMESPACES = new Set([
  "file",
  "image",
  "category",
  "wikipedia",
  "wp",
  "help",
  "template",
  "portal",
  "draft",
  "special",
  "talk",
  "user",
  "module",
  "mediawiki",
  "wikt",
  "wiktionary",
  "w",
  "s",
  "q",
  "b",
  "n",
  "v",
  "voy",
  "commons",
  "species",
  "meta",
  "mw",
  "d",
  "wikidata",
  "media",
  "timedtext",
  "book",
  "education program",
  "gadget",
  "topic",
]);

const ENTITIES: Record<string, string> = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&quot;": '"',
  "&#39;": "'",
  "&ndash;": "–",
  "&mdash;": "—",
};

function stripNested(text: string, open: string, close: string): string {
  let out = "";
  let depth = 0;
  for (let i = 0; i < text.length; ) {
    if (text.startsWith(open, i)) {
      depth++;
      i += open.length;
    } else if (depth > 0 && text.startsWith(close, i)) {
      depth--;
      i += close.length;
    } else {
      if (depth === 0) out += text[i];
      i++;
    }
  }
  return out;
}

function stripFileLinks(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const m = /^\[\[\s*:?\s*(file|image|category|media)\s*:/i.exec(
      text.slice(i, i + 20),
    );
    if (m) {
      let depth = 0;
      while (i < text.length) {
        if (text.startsWith("[[", i)) {
          depth++;
          i += 2;
        } else if (text.startsWith("]]", i)) {
          depth--;
          i += 2;
          if (depth === 0) break;
        } else i++;
      }
      continue;
    }
    out += text[i];
    i++;
  }
  return out;
}

export function leadText(wikitext: string): string {
  const heading = wikitext.search(/^==[^=]/m);
  let t = heading >= 0 ? wikitext.slice(0, heading) : wikitext;
  t = t.replace(/<!--[\s\S]*?-->/g, "");
  t = t.replace(/<ref[^>]*\/>/gi, "");
  t = t.replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, "");
  t = stripNested(t, "{{", "}}");
  t = stripNested(t, "{|", "|}");
  t = stripFileLinks(t);
  t = t.replace(/<[^>]+>/g, "");
  return t;
}

export function cleanTarget(raw: string): string | null {
  let t = raw.split("|")[0].split("#")[0];
  for (const [k, v] of Object.entries(ENTITIES)) t = t.split(k).join(v);
  t = t.replace(/_/g, " ").replace(/\s+/g, " ").trim();
  if (!t || t.startsWith(":") || t.includes("{") || t.includes("<"))
    return null;
  const colon = t.indexOf(":");
  if (colon > 0) {
    const prefix = t.slice(0, colon).trim().toLowerCase();
    if (NAMESPACES.has(prefix) || /^[a-z]{2,3}(-[a-z]+)?$/.test(prefix))
      return null;
  }
  return t[0].toUpperCase() + t.slice(1);
}

export function leadLinks(wikitext: string): string[] {
  const text = leadText(wikitext);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of text.matchAll(/\[\[([^[\]]+)\]\]/g)) {
    const t = cleanTarget(m[1]);
    if (t && !seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}
