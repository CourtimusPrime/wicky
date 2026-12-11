use crate::graph::Graph;
use crate::io::read_u32s;
use rayon::prelude::*;
use rustc_hash::FxHashSet;
use std::cmp::Ordering;
use std::collections::BinaryHeap;
use std::fs;
use std::io;
use std::path::Path;

pub const SHARD_COUNT: u32 = 4096;
pub const MAX_BRANCHES: usize = 8;
pub const MIN_PAR: u32 = 4;
pub const MAX_PAR: u32 = 5;
const FLAG_VITAL: u8 = 1;
const FLAG_HUB: u8 = 2;
const MONTHS: [&str; 12] = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
];

pub struct Params {
    pub min_views: u32,
    pub days: usize,
    pub launch: String,
    pub seed: u64,
    pub hub_indegree: u32,
    pub date_hub_indegree: u32,
    pub min_target_indegree: usize,
}

pub fn fnv1a(text: &str) -> u32 {
    let mut h: u32 = 0x811c9dc5;
    for b in text.bytes() {
        h ^= b as u32;
        h = h.wrapping_mul(0x01000193);
    }
    h
}

pub fn obscurity(views: u32) -> f64 {
    let v = views as f64;
    if v >= 1e6 {
        0.0
    } else if v <= 1e3 {
        1.0
    } else {
        (6.0 - v.log10()) / 3.0
    }
}

pub fn tier(views: u32) -> u8 {
    ((obscurity(views) * 5.0).floor() as u8).min(4)
}

pub fn hop_cost(views: u32, hub: bool) -> f64 {
    1.0 + 0.5 * obscurity(views) + if hub { 1.0 } else { 0.0 }
}

pub fn par_of(cost: f64) -> u32 {
    (cost + 1e-9).round() as u32
}

pub fn is_date_like(title: &str) -> bool {
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    if digits(title) && title.len() <= 4 {
        return true;
    }
    if let Some(rest) = title
        .strip_suffix(" BC")
        .or_else(|| title.strip_prefix("AD "))
    {
        return digits(rest);
    }
    if let Some(rest) = title.strip_suffix('s') {
        if digits(rest) {
            return true;
        }
    }
    if let Some((head, _)) = title.split_once(" in ") {
        if digits(head) {
            return true;
        }
    }
    MONTHS.iter().any(|m| {
        title
            .strip_prefix(m)
            .and_then(|r| r.strip_prefix(' '))
            .is_some_and(digits)
    })
}

pub fn select_branches(cands: &[u32], views: &[u32], hub: &[bool]) -> Vec<u32> {
    let mut plain: Vec<u32> = cands
        .iter()
        .copied()
        .filter(|c| !hub[*c as usize])
        .collect();
    plain.sort_unstable_by(|a, b| views[*b as usize].cmp(&views[*a as usize]).then(a.cmp(b)));
    let best_hub = cands
        .iter()
        .copied()
        .filter(|c| hub[*c as usize])
        .min_by(|a, b| views[*b as usize].cmp(&views[*a as usize]).then(a.cmp(b)));
    let slots = MAX_BRANCHES - usize::from(best_hub.is_some());
    let mut picked: Vec<u32> = plain.iter().take(slots.min(4)).copied().collect();
    let mut tier_pos = [0usize; 5];
    let by_tier: Vec<Vec<u32>> = (0..5u8)
        .map(|t| {
            plain
                .iter()
                .copied()
                .filter(|c| tier(views[*c as usize]) == t)
                .collect()
        })
        .collect();
    let mut progressed = true;
    while picked.len() < slots && progressed {
        progressed = false;
        for t in 1..5usize {
            while tier_pos[t] < by_tier[t].len() && picked.contains(&by_tier[t][tier_pos[t]]) {
                tier_pos[t] += 1;
            }
            if picked.len() < slots && tier_pos[t] < by_tier[t].len() {
                picked.push(by_tier[t][tier_pos[t]]);
                tier_pos[t] += 1;
                progressed = true;
            }
        }
    }
    for c in &plain {
        if picked.len() >= slots {
            break;
        }
        if !picked.contains(c) {
            picked.push(*c);
        }
    }
    picked.extend(best_hub);
    picked
}

#[derive(PartialEq)]
struct State(f64, u32);
impl Eq for State {}
impl Ord for State {
    fn cmp(&self, o: &Self) -> Ordering {
        o.0.partial_cmp(&self.0)
            .unwrap_or(Ordering::Equal)
            .then(o.1.cmp(&self.1))
    }
}
impl PartialOrd for State {
    fn partial_cmp(&self, o: &Self) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}

pub struct Shown {
    pub adj: Vec<Vec<u32>>,
    pub cost: Vec<f64>,
}

impl Shown {
    pub fn dijkstra(&self, from: u32, stop_at: Option<u32>) -> (Vec<f64>, Vec<u32>) {
        let n = self.adj.len();
        let mut dist = vec![f64::INFINITY; n];
        let mut prev = vec![u32::MAX; n];
        let mut heap = BinaryHeap::new();
        dist[from as usize] = 0.0;
        heap.push(State(0.0, from));
        while let Some(State(d, v)) = heap.pop() {
            if d > dist[v as usize] {
                continue;
            }
            if Some(v) == stop_at {
                break;
            }
            for &w in &self.adj[v as usize] {
                let nd = d + self.cost[w as usize];
                if nd < dist[w as usize] {
                    dist[w as usize] = nd;
                    prev[w as usize] = v;
                    heap.push(State(nd, w));
                }
            }
        }
        (dist, prev)
    }
}

fn route(prev: &[u32], from: u32, to: u32) -> Vec<u32> {
    let mut r = vec![to];
    while *r.last().unwrap() != from {
        r.push(prev[*r.last().unwrap() as usize]);
    }
    r.reverse();
    r
}

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        z ^ (z >> 31)
    }
}

fn read_titles(path: &Path) -> io::Result<Vec<String>> {
    Ok(fs::read_to_string(path)?
        .lines()
        .map(|l| l.trim().to_string())
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .collect())
}

pub fn run(graph_dir: &Path, config: &Path, out: &Path, p: &Params) -> io::Result<()> {
    let g = Graph::load(graph_dir)?;
    let views = read_u32s(&graph_dir.join("views.bin"))?;
    let n = g.len();
    let index = g.title_index();
    let lookup = |titles: Vec<String>| -> FxHashSet<u32> {
        let mut missing = 0;
        let set: FxHashSet<u32> = titles
            .iter()
            .filter_map(|t| {
                let hit = index.get(t.as_str()).copied();
                if hit.is_none() {
                    missing += 1;
                }
                hit
            })
            .collect();
        eprintln!(
            "titles matched: {} of {} ({missing} missing)",
            set.len(),
            titles.len()
        );
        set
    };
    let starts_set = lookup(read_titles(&config.join("vital_23.txt"))?);
    let targets_all = lookup(read_titles(&config.join("vital_4.txt"))?);
    let mut hub_titles = read_titles(&config.join("hubs_add.txt"))?;
    hub_titles.extend(read_titles(&config.join("hubs_countries.txt"))?);
    let hub_add = lookup(hub_titles);
    let hub_remove = lookup(read_titles(&config.join("hubs_remove.txt"))?);
    let excluded = lookup(read_titles(&config.join("excluded.txt"))?);

    let mut indeg = vec![0u32; n];
    for &t in &g.targets {
        indeg[t as usize] += 1;
    }
    let hub: Vec<bool> = (0..n)
        .map(|v| {
            let id = v as u32;
            if hub_remove.contains(&id) {
                return false;
            }
            hub_add.contains(&id)
                || indeg[v] >= p.hub_indegree
                || (indeg[v] >= p.date_hub_indegree && is_date_like(&g.titles[v]))
        })
        .collect();
    let vital: Vec<bool> = (0..n)
        .map(|v| starts_set.contains(&(v as u32)) || targets_all.contains(&(v as u32)))
        .collect();
    let in_u: Vec<bool> = (0..n)
        .map(|v| vital[v] || views[v] >= p.min_views)
        .collect();
    let u_nodes: Vec<u32> = (0..n as u32).filter(|v| in_u[*v as usize]).collect();
    let mut compact = vec![u32::MAX; n];
    for (i, v) in u_nodes.iter().enumerate() {
        compact[*v as usize] = i as u32;
    }
    eprintln!(
        "universe: {} articles, hubs: {}",
        u_nodes.len(),
        hub.iter().filter(|h| **h).count()
    );

    let branches: Vec<Vec<u32>> = u_nodes
        .par_iter()
        .map(|&v| {
            let cands: Vec<u32> = g
                .out(v)
                .iter()
                .copied()
                .filter(|w| in_u[*w as usize] && !excluded.contains(w))
                .collect();
            select_branches(&cands, &views, &hub)
        })
        .collect();

    let flags = |v: u32| {
        (if vital[v as usize] { FLAG_VITAL } else { 0 })
            | (if hub[v as usize] { FLAG_HUB } else { 0 })
    };
    let shard_dir = out.join("shards");
    fs::create_dir_all(&shard_dir)?;
    let mut shards: Vec<Vec<(u32, usize)>> = vec![Vec::new(); SHARD_COUNT as usize];
    for (i, v) in u_nodes.iter().enumerate() {
        shards[(fnv1a(&g.titles[*v as usize]) % SHARD_COUNT) as usize].push((*v, i));
    }
    let bytes: usize = shards
        .par_iter()
        .enumerate()
        .map(|(s, members)| {
            let mut body = String::from("{");
            for (k, (v, i)) in members.iter().enumerate() {
                if k > 0 {
                    body.push(',');
                }
                let bs: Vec<String> = branches[*i]
                    .iter()
                    .map(|b| {
                        format!(
                            "[{},{},{}]",
                            serde_json::to_string(&g.titles[*b as usize]).unwrap(),
                            views[*b as usize],
                            flags(*b)
                        )
                    })
                    .collect();
                body.push_str(&format!(
                    "{}:[{},{},[{}]]",
                    serde_json::to_string(&g.titles[*v as usize]).unwrap(),
                    views[*v as usize],
                    flags(*v),
                    bs.join(",")
                ));
            }
            body.push('}');
            fs::write(shard_dir.join(format!("{s}.json")), &body).unwrap();
            body.len()
        })
        .sum();
    eprintln!("shards written: {:.1} MB", bytes as f64 / 1e6);

    let shown = Shown {
        adj: branches
            .iter()
            .map(|bs| bs.iter().map(|b| compact[*b as usize]).collect())
            .collect(),
        cost: u_nodes
            .iter()
            .map(|v| hop_cost(views[*v as usize], hub[*v as usize]))
            .collect(),
    };
    let mut shown_indeg = vec![0usize; u_nodes.len()];
    for bs in &shown.adj {
        for b in bs {
            shown_indeg[*b as usize] += 1;
        }
    }

    let starts: Vec<u32> = {
        let mut s: Vec<u32> = starts_set.iter().map(|v| compact[*v as usize]).collect();
        s.sort_unstable();
        s
    };
    let targets: Vec<u32> = {
        let mut t: Vec<u32> = targets_all
            .iter()
            .filter(|v| !starts_set.contains(v) && !hub[**v as usize])
            .map(|v| compact[*v as usize])
            .filter(|c| shown_indeg[*c as usize] >= p.min_target_indegree)
            .collect();
        t.sort_unstable();
        t
    };
    eprintln!(
        "starts: {}, eligible targets: {}",
        starts.len(),
        targets.len()
    );

    let mut candidates: Vec<(u32, u32, f64)> = starts
        .par_iter()
        .flat_map_iter(|&s| {
            let (dist, _) = shown.dijkstra(s, None);
            targets
                .iter()
                .filter(|t| (MIN_PAR..=MAX_PAR).contains(&par_of(dist[**t as usize])))
                .map(|t| (s, *t, dist[*t as usize]))
                .collect::<Vec<_>>()
        })
        .collect();
    eprintln!(
        "forward candidates with par {MIN_PAR}-{MAX_PAR}: {}",
        candidates.len()
    );
    let reachable: usize = starts
        .par_iter()
        .map(|&s| {
            let (d, _) = shown.dijkstra(s, None);
            targets
                .iter()
                .filter(|t| d[**t as usize].is_finite())
                .count()
        })
        .sum();
    eprintln!(
        "start-target pairs reachable at all: {reachable} of {}",
        starts.len() * targets.len()
    );

    let mut rng = Rng(p.seed);
    for i in (1..candidates.len()).rev() {
        let j = (rng.next() % (i as u64 + 1)) as usize;
        candidates.swap(i, j);
    }

    let mut used_targets = FxHashSet::default();
    let mut recent_starts: Vec<u32> = Vec::new();
    let mut chosen: Vec<serde_json::Value> = Vec::new();
    let mut debug: Vec<serde_json::Value> = Vec::new();
    let title = |c: u32| g.titles[u_nodes[c as usize] as usize].clone();
    for batch in candidates.chunks(256) {
        if chosen.len() >= p.days {
            break;
        }
        let checked: Vec<Option<(Vec<u32>, Vec<u32>, f64)>> = batch
            .par_iter()
            .map(|&(s, t, _)| {
                let (rd, rprev) = shown.dijkstra(t, Some(s));
                let rp = par_of(rd[s as usize]);
                if !(MIN_PAR..=MAX_PAR).contains(&rp) {
                    return None;
                }
                let (_, fprev) = shown.dijkstra(s, Some(t));
                Some((route(&fprev, s, t), route(&rprev, t, s), rd[s as usize]))
            })
            .collect();
        for (&(s, t, cost), res) in batch.iter().zip(checked) {
            if chosen.len() >= p.days {
                break;
            }
            let Some((fwd, rev, rcost)) = res else {
                continue;
            };
            if used_targets.contains(&t) || recent_starts.iter().rev().take(30).any(|x| *x == s) {
                continue;
            }
            used_targets.insert(t);
            recent_starts.push(s);
            chosen.push(serde_json::json!({
                "start": title(s), "target": title(t), "par": par_of(cost), "reversePar": par_of(rcost)
            }));
            debug.push(serde_json::json!({
                "start": title(s), "target": title(t), "cost": cost, "reverseCost": rcost,
                "route": fwd.iter().map(|c| title(*c)).collect::<Vec<_>>(),
                "reverseRoute": rev.iter().map(|c| title(*c)).collect::<Vec<_>>(),
            }));
        }
    }
    eprintln!("daily pairs chosen: {}", chosen.len());
    let schedule = serde_json::json!({ "launch": p.launch, "pairs": chosen });
    fs::write(
        out.join("schedule.json"),
        serde_json::to_string(&schedule).unwrap(),
    )?;
    fs::write(
        graph_dir.join("pairs_debug.json"),
        serde_json::to_string_pretty(&debug).unwrap(),
    )?;
    let stats = serde_json::json!({
        "articles": n, "universe": u_nodes.len(), "hubs": hub.iter().filter(|h| **h).count(),
        "shardBytes": bytes, "starts": starts.len(), "targets": targets.len(), "pairs": chosen.len(),
        "minViews": p.min_views,
    });
    fs::write(
        graph_dir.join("build_stats.json"),
        serde_json::to_string_pretty(&stats).unwrap(),
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fnv_matches_typescript() {
        assert_eq!(fnv1a(""), 0x811c9dc5);
        assert_eq!(fnv1a("a"), 0xe40c292c);
    }

    #[test]
    fn prd_par_example() {
        let cost = hop_cost(5_000_000, false) + hop_cost(31_623, false) + hop_cost(100, false);
        assert!((cost - 3.75).abs() < 1e-3);
        assert_eq!(par_of(cost), 4);
    }

    #[test]
    fn date_titles() {
        for t in ["1999", "44 BC", "1990s", "2020 in film", "March 3", "AD 79"] {
            assert!(is_date_like(t), "{t}");
        }
        for t in ["Apollo 11", "Mars", "March of Dimes"] {
            assert!(!is_date_like(t), "{t}");
        }
    }

    #[test]
    fn dijkstra_prefers_cheap_route() {
        let shown = Shown {
            adj: vec![vec![1, 2], vec![3], vec![4], vec![], vec![3]],
            cost: vec![1.0, 1.5, 1.0, 1.0, 1.0],
        };
        let (d, prev) = shown.dijkstra(0, None);
        assert_eq!(d[3], 2.5);
        assert_eq!(route(&prev, 0, 3), vec![0, 1, 3]);
    }

    #[test]
    fn branches_cap_and_single_hub() {
        let views: Vec<u32> = (0..20).map(|i| 10u32.pow((i % 7) as u32)).collect();
        let hub: Vec<bool> = (0..20).map(|i| i < 3).collect();
        let cands: Vec<u32> = (0..20).collect();
        let b = select_branches(&cands, &views, &hub);
        assert_eq!(b.len(), MAX_BRANCHES);
        assert_eq!(b.iter().filter(|c| hub[**c as usize]).count(), 1);
    }
}
