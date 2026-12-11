use crate::io::{open_dump, read_lines, write_u32s, write_u64s};
use regex::Regex;
use rustc_hash::FxHashMap;
use std::io::{self, BufRead};
use std::path::Path;
use std::sync::LazyLock;
use std::time::Instant;

const NAMESPACES: &[&str] = &[
    "file", "image", "category", "wikipedia", "wp", "help", "template", "portal", "draft", "special",
    "talk", "user", "module", "mediawiki", "wikt", "wiktionary", "w", "s", "q", "b", "n", "v",
    "voy", "commons", "species", "meta", "mw", "d", "wikidata", "media", "timedtext", "book",
    "education program", "gadget", "topic",
];
const ENTITIES: &[(&str, &str)] = &[
    ("&nbsp;", " "),
    ("&amp;", "&"),
    ("&quot;", "\""),
    ("&#39;", "'"),
    ("&ndash;", "–"),
    ("&mdash;", "—"),
];

static HEADING: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?m)^==[^=]").unwrap());
static COMMENT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?s)<!--.*?-->").unwrap());
static REF_SELF: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)<ref[^>]*/>").unwrap());
static REF_PAIR: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?is)<ref[^>]*>.*?</ref>").unwrap());
static TAG: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"<[^>]+>").unwrap());
static FILE_START: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^\[\[\s*:?\s*(file|image|category|media)\s*:").unwrap());
static LINK: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\[\[([^\[\]]+)\]\]").unwrap());
static LANG: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[a-z]{2,3}(-[a-z]+)?$").unwrap());

fn strip_nested(text: &str, open: &str, close: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut depth = 0usize;
    let mut i = 0;
    while i < text.len() {
        let rest = &text[i..];
        if rest.starts_with(open) {
            depth += 1;
            i += open.len();
        } else if depth > 0 && rest.starts_with(close) {
            depth -= 1;
            i += close.len();
        } else {
            let ch = rest.chars().next().unwrap();
            if depth == 0 {
                out.push(ch);
            }
            i += ch.len_utf8();
        }
    }
    out
}

fn strip_file_links(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut i = 0;
    while i < text.len() {
        let rest = &text[i..];
        let window: String = rest.chars().take(20).collect();
        if FILE_START.is_match(&window) {
            let mut depth = 0i32;
            while i < text.len() {
                let r = &text[i..];
                if r.starts_with("[[") {
                    depth += 1;
                    i += 2;
                } else if r.starts_with("]]") {
                    depth -= 1;
                    i += 2;
                    if depth == 0 {
                        break;
                    }
                } else {
                    i += r.chars().next().unwrap().len_utf8();
                }
            }
            continue;
        }
        let ch = rest.chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

pub fn lead_text(wikitext: &str) -> String {
    let end = HEADING.find(wikitext).map_or(wikitext.len(), |m| m.start());
    let mut t = wikitext[..end].to_string();
    t = COMMENT.replace_all(&t, "").into_owned();
    t = REF_SELF.replace_all(&t, "").into_owned();
    t = REF_PAIR.replace_all(&t, "").into_owned();
    t = strip_nested(&t, "{{", "}}");
    t = strip_nested(&t, "{|", "|}");
    t = strip_file_links(&t);
    TAG.replace_all(&t, "").into_owned()
}

pub fn clean_target(raw: &str) -> Option<String> {
    let mut t = raw.split('|').next()?.split('#').next()?.to_string();
    for (k, v) in ENTITIES {
        t = t.replace(k, v);
    }
    let t = t.replace('_', " ").split_whitespace().collect::<Vec<_>>().join(" ");
    if t.is_empty() || t.starts_with(':') || t.contains('{') || t.contains('<') {
        return None;
    }
    if let Some(colon) = t.find(':') {
        if colon > 0 {
            let prefix = t[..colon].trim().to_lowercase();
            if NAMESPACES.contains(&prefix.as_str()) || LANG.is_match(&prefix) {
                return None;
            }
        }
    }
    let mut chars = t.chars();
    let first = chars.next()?;
    Some(first.to_uppercase().chain(chars).collect())
}

pub fn lead_links(wikitext: &str) -> Vec<String> {
    let text = lead_text(wikitext);
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    for cap in LINK.captures_iter(&text) {
        if let Some(t) = clean_target(&cap[1]) {
            if seen.insert(t.clone()) {
                out.push(t);
            }
        }
    }
    out
}

fn unescape_xml(s: &str) -> String {
    s.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#039;", "'")
        .replace("&amp;", "&")
}

fn between<'a>(line: &'a str, open: &str, close: &str) -> Option<&'a str> {
    let s = line.find(open)? + open.len();
    let e = line[s..].find(close)? + s;
    Some(&line[s..e])
}

pub fn build(articles: &Path, graph_dir: &Path) -> io::Result<()> {
    let t0 = Instant::now();
    let titles = read_lines(&graph_dir.join("titles.txt"))?;
    let mut index: FxHashMap<String, u32> =
        titles.iter().enumerate().map(|(i, t)| (t.clone(), i as u32)).collect();
    for line in read_lines(&graph_dir.join("redirect_titles.tsv"))? {
        if let Some((title, dense)) = line.split_once('\t') {
            if let Ok(d) = dense.parse() {
                index.entry(title.to_string()).or_insert(d);
            }
        }
    }
    eprintln!("[{:>6.1}s] title index: {}", t0.elapsed().as_secs_f64(), index.len());

    let n = titles.len();
    let mut lists: Vec<Vec<u32>> = vec![Vec::new(); n];
    let mut reader = open_dump(articles)?;
    let mut line = String::new();
    let (mut title, mut ns, mut redirect) = (String::new(), -1i64, false);
    let mut text = String::new();
    let mut in_text = false;
    let mut pages = 0u64;
    loop {
        line.clear();
        if reader.read_line(&mut line)? == 0 {
            break;
        }
        if in_text {
            if let Some(end) = line.find("</text>") {
                text.push_str(&line[..end]);
                in_text = false;
            } else {
                text.push_str(&line);
                continue;
            }
        } else if line.contains("<page>") {
            title.clear();
            text.clear();
            ns = -1;
            redirect = false;
            continue;
        } else if let Some(t) = between(&line, "<title>", "</title>") {
            title = unescape_xml(t);
            continue;
        } else if let Some(v) = between(&line, "<ns>", "</ns>") {
            ns = v.parse().unwrap_or(-1);
            continue;
        } else if line.contains("<redirect") {
            redirect = true;
            continue;
        } else if let Some(start) = line.find("<text") {
            let Some(gt) = line[start..].find('>') else { continue };
            let body = &line[start + gt + 1..];
            if line[start..start + gt].ends_with('/') {
                continue;
            }
            if let Some(end) = body.find("</text>") {
                text.push_str(&body[..end]);
            } else {
                text.push_str(body);
                in_text = true;
                continue;
            }
        } else {
            continue;
        }
        if ns != 0 || redirect {
            continue;
        }
        let Some(&from) = index.get(&title) else { continue };
        let lead = lead_links(&unescape_xml(&text));
        let mut seen = std::collections::HashSet::new();
        let targets: Vec<u32> = lead
            .iter()
            .filter_map(|t| index.get(t).copied())
            .filter(|d| *d != from && seen.insert(*d))
            .collect();
        lists[from as usize] = targets;
        pages += 1;
        if pages % 1_000_000 == 0 {
            eprintln!("[{:>6.1}s] pages: {pages}", t0.elapsed().as_secs_f64());
        }
    }
    let mut offsets = Vec::with_capacity(n + 1);
    let mut targets = Vec::new();
    offsets.push(0u64);
    for l in &lists {
        targets.extend_from_slice(l);
        offsets.push(targets.len() as u64);
    }
    write_u64s(&graph_dir.join("lead_offsets.bin"), &offsets)?;
    write_u32s(&graph_dir.join("lead_targets.bin"), &targets)?;
    eprintln!(
        "[{:>6.1}s] lead graph: {pages} pages, {} links",
        t0.elapsed().as_secs_f64(),
        targets.len()
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture(name: &str) -> String {
        std::fs::read_to_string(format!("{}/../../tests/fixtures/lead/{name}", env!("CARGO_MANIFEST_DIR"))).unwrap()
    }

    #[test]
    fn matches_typescript_golden_lists() {
        for name in ["Coffee", "Cat", "Periodic_table"] {
            let golden: Vec<String> =
                fixture(&format!("{name}.links.txt")).lines().map(String::from).collect();
            assert_eq!(lead_links(&fixture(&format!("{name}.wikitext"))), golden, "{name}");
        }
    }

    #[test]
    fn ignores_noise() {
        let text = "{{Infobox|x=[[Hidden]]}}'''A''' is a [[b_thing|B]] near [[C#Sec]].<ref>[[Ref link]]</ref>\n<!-- [[Commented]] --> [[File:X.jpg|thumb|[[Caption link]]]] [[Category:Things]] [[fr:Chose]] [[b thing]]\n== History ==\n[[Later]]";
        assert_eq!(lead_links(text), vec!["B thing", "C"]);
    }

    #[test]
    fn unescapes_dump_text() {
        assert_eq!(unescape_xml("&lt;ref&gt;a&amp;nbsp;b&lt;/ref&gt;"), "<ref>a&nbsp;b</ref>");
    }
}
