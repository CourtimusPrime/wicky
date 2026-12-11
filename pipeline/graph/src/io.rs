use std::fs::File;
use std::io::{self, BufRead, BufReader, BufWriter, Read, Write};
use std::path::Path;
use std::process::{Command, Stdio};

pub fn open_dump(path: &Path) -> io::Result<Box<dyn BufRead>> {
    let name = path.to_string_lossy();
    let tool = if name.ends_with(".gz") {
        Some(("pigz", "-dc"))
    } else if name.ends_with(".bz2") {
        let parallel = Command::new("lbzip2").arg("--version").output().is_ok();
        Some((if parallel { "lbzip2" } else { "bzip2" }, "-dc"))
    } else {
        None
    };
    Ok(match tool {
        Some((bin, flag)) => {
            let child = Command::new(bin)
                .arg(flag)
                .arg(path)
                .stdout(Stdio::piped())
                .spawn()?;
            Box::new(BufReader::with_capacity(
                1 << 22,
                child.stdout.expect("piped stdout"),
            ))
        }
        None => Box::new(BufReader::with_capacity(1 << 22, File::open(path)?)),
    })
}

pub fn write_u32s(path: &Path, data: &[u32]) -> io::Result<()> {
    let mut w = BufWriter::new(File::create(path)?);
    for v in data {
        w.write_all(&v.to_le_bytes())?;
    }
    w.flush()
}

pub fn write_u64s(path: &Path, data: &[u64]) -> io::Result<()> {
    let mut w = BufWriter::new(File::create(path)?);
    for v in data {
        w.write_all(&v.to_le_bytes())?;
    }
    w.flush()
}

pub fn read_u32s(path: &Path) -> io::Result<Vec<u32>> {
    let mut bytes = Vec::new();
    File::open(path)?.read_to_end(&mut bytes)?;
    Ok(bytes
        .chunks_exact(4)
        .map(|c| u32::from_le_bytes(c.try_into().unwrap()))
        .collect())
}

pub fn read_u64s(path: &Path) -> io::Result<Vec<u64>> {
    let mut bytes = Vec::new();
    File::open(path)?.read_to_end(&mut bytes)?;
    Ok(bytes
        .chunks_exact(8)
        .map(|c| u64::from_le_bytes(c.try_into().unwrap()))
        .collect())
}

pub fn read_lines(path: &Path) -> io::Result<Vec<String>> {
    BufReader::new(File::open(path)?).lines().collect()
}

pub fn write_lines<S: AsRef<str>>(path: &Path, lines: &[S]) -> io::Result<()> {
    let mut w = BufWriter::new(File::create(path)?);
    for l in lines {
        writeln!(w, "{}", l.as_ref())?;
    }
    w.flush()
}
