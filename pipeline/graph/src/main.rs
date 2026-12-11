mod build;
mod graph;
mod io;
mod lead;
mod sql;
mod views;

use std::path::PathBuf;

fn arg(args: &[String], name: &str, default: &str) -> String {
    args.iter()
        .position(|a| a == name)
        .and_then(|i| args.get(i + 1).cloned())
        .unwrap_or_else(|| default.to_string())
}

fn main() -> std::io::Result<()> {
    let args: Vec<String> = std::env::args().collect();
    let cmd = args.get(1).map(String::as_str).unwrap_or("");
    let path = |name: &str, default: &str| PathBuf::from(arg(&args, name, default));
    match cmd {
        "graph" => graph::build(&path("--dumps", "dumps"), &path("--out", "graph")),
        "lead" => lead::build(
            &path("--articles", "dumps/enwiki-latest-pages-articles.xml.bz2"),
            &path("--graph", "graph"),
        ),
        "views" => views::build(
            &path("--pageviews", "dumps/pageviews.bz2"),
            &path("--graph", "graph"),
        ),
        "build" => build::run(
            &path("--graph", "graph"),
            &path("--config", "config"),
            &path("--out", "out"),
            &build::Params {
                min_views: arg(&args, "--min-views", "1000")
                    .parse()
                    .expect("--min-views"),
                days: arg(&args, "--days", "365").parse().expect("--days"),
                launch: arg(&args, "--launch", "2026-12-11"),
                seed: arg(&args, "--seed", "42").parse().expect("--seed"),
                hub_indegree: arg(&args, "--hub-indegree", "40000")
                    .parse()
                    .expect("--hub-indegree"),
                date_hub_indegree: arg(&args, "--date-hub-indegree", "2000")
                    .parse()
                    .expect("--date-hub-indegree"),
                min_target_indegree: arg(&args, "--min-target-indegree", "3")
                    .parse()
                    .expect("--min-target-indegree"),
            },
        ),
        _ => {
            eprintln!("usage: sixhops-pipeline <graph|lead|views|build> [--flags]");
            std::process::exit(2);
        }
    }
}
