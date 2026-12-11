use crate::io::{open_dump, read_u32s, write_u32s};
use rustc_hash::FxHashMap;
use std::io::{self, BufRead};
use std::path::Path;

pub fn build(pageviews: &Path, graph_dir: &Path) -> io::Result<()> {
    let page_ids = read_u32s(&graph_dir.join("page_ids.bin"))?;
    let redirect_map = read_u32s(&graph_dir.join("redirect_map.bin"))?;
    let mut dense: FxHashMap<u32, u32> = page_ids
        .iter()
        .enumerate()
        .map(|(i, id)| (*id, i as u32))
        .collect();
    for pair in redirect_map.chunks_exact(2) {
        dense.entry(pair[0]).or_insert(pair[1]);
    }
    let mut views = vec![0u64; page_ids.len()];
    let mut reader = open_dump(pageviews)?;
    let mut line = Vec::with_capacity(4096);
    let mut matched = 0u64;
    loop {
        line.clear();
        if reader.read_until(b'\n', &mut line)? == 0 {
            break;
        }
        if !line.starts_with(b"en.wikipedia ") {
            continue;
        }
        let mut fields = line.split(|&b| b == b' ');
        let (_, _, id, _, total) = (
            fields.next(),
            fields.next(),
            fields.next(),
            fields.next(),
            fields.next(),
        );
        let parse =
            |f: Option<&[u8]>| f.and_then(|b| std::str::from_utf8(b).ok()?.parse::<u64>().ok());
        if let (Some(id), Some(total)) = (parse(id), parse(total)) {
            if let Some(d) = dense.get(&(id as u32)) {
                views[*d as usize] += total;
                matched += 1;
            }
        }
    }
    eprintln!("pageview rows matched: {matched}");
    let clamped: Vec<u32> = views
        .iter()
        .map(|v| (*v).min(u32::MAX as u64) as u32)
        .collect();
    write_u32s(&graph_dir.join("views.bin"), &clamped)
}
