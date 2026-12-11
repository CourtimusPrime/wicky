use crate::io::{open_dump, read_lines, read_u32s, read_u64s, write_lines, write_u32s, write_u64s};
use crate::sql::read_dump;
use rayon::prelude::*;
use rustc_hash::FxHashMap;
use std::io;
use std::path::Path;
use std::time::Instant;

pub struct Graph {
    pub titles: Vec<String>,
    pub offsets: Vec<u64>,
    pub targets: Vec<u32>,
}

impl Graph {
    pub fn len(&self) -> usize {
        self.titles.len()
    }

    pub fn out(&self, v: u32) -> &[u32] {
        &self.targets[self.offsets[v as usize] as usize..self.offsets[v as usize + 1] as usize]
    }

    pub fn load(dir: &Path) -> io::Result<Self> {
        Ok(Graph {
            titles: read_lines(&dir.join("titles.txt"))?,
            offsets: read_u64s(&dir.join("offsets.bin"))?,
            targets: read_u32s(&dir.join("targets.bin"))?,
        })
    }

    pub fn title_index(&self) -> FxHashMap<&str, u32> {
        self.titles
            .iter()
            .enumerate()
            .map(|(i, t)| (t.as_str(), i as u32))
            .collect()
    }
}

enum Page {
    Article(u32),
    Redirect(Box<[u8]>),
    Unresolved,
}

fn log(start: Instant, msg: &str) {
    eprintln!("[{:>6.1}s] {msg}", start.elapsed().as_secs_f64());
}

pub fn build(dumps: &Path, out: &Path) -> io::Result<()> {
    let t0 = Instant::now();
    std::fs::create_dir_all(out)?;

    let mut pages: Vec<(u32, Box<[u8]>, bool)> = Vec::new();
    read_dump(
        open_dump(&dumps.join("enwiki-latest-page.sql.gz"))?,
        &[
            "page_id",
            "page_namespace",
            "page_title",
            "page_is_redirect",
        ],
        |r, c| {
            if r.int(c[1]) == Some(0) {
                if let (Some(id), Some(title)) = (r.int(c[0]), r.bytes(c[2])) {
                    pages.push((id as u32, title.into(), r.int(c[3]) == Some(1)));
                }
            }
        },
    )?;
    pages.sort_unstable_by_key(|p| p.0);
    log(t0, &format!("pages ns0: {}", pages.len()));

    let mut by_title: FxHashMap<Box<[u8]>, u32> = FxHashMap::default();
    let mut dense: FxHashMap<u32, u32> = FxHashMap::default();
    let mut titles = Vec::new();
    let mut page_ids = Vec::new();
    for (id, title, redirect) in &pages {
        by_title.insert(title.clone(), *id);
        if !redirect {
            dense.insert(*id, titles.len() as u32);
            titles.push(String::from_utf8_lossy(title).replace('_', " "));
            page_ids.push(*id);
        }
    }
    let redirect_pages: Vec<(u32, Box<[u8]>)> = pages
        .iter()
        .filter(|p| p.2)
        .map(|p| (p.0, p.1.clone()))
        .collect();
    drop(pages);
    log(t0, &format!("articles: {}", titles.len()));

    let mut redirect_to: FxHashMap<u32, Box<[u8]>> = FxHashMap::default();
    read_dump(
        open_dump(&dumps.join("enwiki-latest-redirect.sql.gz"))?,
        &["rd_from", "rd_namespace", "rd_title", "rd_interwiki"],
        |r, c| {
            let local = r.bytes(c[3]).is_none_or(|b| b.is_empty());
            if r.int(c[1]) == Some(0) && local {
                if let (Some(from), Some(title)) = (r.int(c[0]), r.bytes(c[2])) {
                    redirect_to.insert(from as u32, title.into());
                }
            }
        },
    )?;
    log(t0, &format!("redirects: {}", redirect_to.len()));

    let page_of = |id: u32| -> Page {
        if let Some(d) = dense.get(&id) {
            Page::Article(*d)
        } else if let Some(t) = redirect_to.get(&id) {
            Page::Redirect(t.clone())
        } else {
            Page::Unresolved
        }
    };
    let resolve_title = |title: &[u8]| -> Option<u32> {
        let mut id = *by_title.get(title)?;
        for _ in 0..5 {
            match page_of(id) {
                Page::Article(d) => return Some(d),
                Page::Redirect(t) => id = *by_title.get(&t)?,
                Page::Unresolved => return None,
            }
        }
        None
    };

    let mut redirect_map: Vec<u32> = Vec::new();
    let mut redirect_titles: Vec<String> = Vec::new();
    for (id, own_title) in &redirect_pages {
        if let Some(d) = redirect_to.get(id).and_then(|t| resolve_title(t)) {
            redirect_map.push(*id);
            redirect_map.push(d);
            redirect_titles.push(format!(
                "{}\t{d}",
                String::from_utf8_lossy(own_title).replace('_', " ")
            ));
        }
    }
    write_u32s(&out.join("redirect_map.bin"), &redirect_map)?;
    write_lines(&out.join("redirect_titles.tsv"), &redirect_titles)?;

    let mut lt: FxHashMap<u64, u32> = FxHashMap::default();
    read_dump(
        open_dump(&dumps.join("enwiki-latest-linktarget.sql.gz"))?,
        &["lt_id", "lt_namespace", "lt_title"],
        |r, c| {
            if r.int(c[1]) == Some(0) {
                if let (Some(id), Some(title)) = (r.int(c[0]), r.bytes(c[2])) {
                    if let Some(d) = resolve_title(title) {
                        lt.insert(id as u64, d);
                    }
                }
            }
        },
    )?;
    drop(by_title);
    drop(redirect_to);
    log(t0, &format!("linktargets ns0 resolved: {}", lt.len()));

    let mut edges: Vec<u64> = Vec::with_capacity(700_000_000);
    read_dump(
        open_dump(&dumps.join("enwiki-latest-pagelinks.sql.gz"))?,
        &["pl_from", "pl_from_namespace", "pl_target_id"],
        |r, c| {
            if r.int(c[1]) != Some(0) {
                return;
            }
            if let (Some(from), Some(target)) = (r.int(c[0]), r.int(c[2])) {
                if let (Some(f), Some(t)) = (dense.get(&(from as u32)), lt.get(&(target as u64))) {
                    if f != t {
                        edges.push(((*f as u64) << 32) | *t as u64);
                    }
                }
            }
        },
    )?;
    drop(lt);
    log(t0, &format!("raw edges: {}", edges.len()));
    edges.par_sort_unstable();
    edges.dedup();
    log(t0, &format!("unique edges: {}", edges.len()));

    let n = titles.len();
    let mut offsets = vec![0u64; n + 1];
    for e in &edges {
        offsets[(e >> 32) as usize + 1] += 1;
    }
    for i in 0..n {
        offsets[i + 1] += offsets[i];
    }
    let targets: Vec<u32> = edges.iter().map(|e| *e as u32).collect();
    drop(edges);

    write_lines(&out.join("titles.txt"), &titles)?;
    write_u32s(&out.join("page_ids.bin"), &page_ids)?;
    write_u64s(&out.join("offsets.bin"), &offsets)?;
    write_u32s(&out.join("targets.bin"), &targets)?;
    log(t0, "graph written");
    Ok(())
}
