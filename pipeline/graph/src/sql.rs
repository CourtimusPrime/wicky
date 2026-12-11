use std::io::{self, BufRead};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Val {
    Int(i64),
    Str(u32, u32),
    Null,
    Other,
}

pub struct Row<'a> {
    pub vals: &'a [Val],
    pub scratch: &'a [u8],
}

impl Row<'_> {
    pub fn int(&self, i: usize) -> Option<i64> {
        match self.vals.get(i) {
            Some(Val::Int(v)) => Some(*v),
            _ => None,
        }
    }

    pub fn bytes(&self, i: usize) -> Option<&[u8]> {
        match self.vals.get(i) {
            Some(Val::Str(s, e)) => Some(&self.scratch[*s as usize..*e as usize]),
            _ => None,
        }
    }
}

pub struct Table {
    pub columns: Vec<String>,
}

impl Table {
    pub fn col(&self, name: &str) -> usize {
        self.columns
            .iter()
            .position(|c| c == name)
            .unwrap_or_else(|| panic!("column {name} not in {:?}", self.columns))
    }
}

pub fn read_dump<R: BufRead>(
    mut reader: R,
    wanted: &[&str],
    mut on_row: impl FnMut(&Row, &[usize]),
) -> io::Result<u64> {
    let mut idx: Vec<usize> = Vec::new();
    let mut line = Vec::with_capacity(1 << 21);
    let mut columns: Vec<String> = Vec::new();
    let mut in_create = false;
    let mut vals: Vec<Val> = Vec::with_capacity(16);
    let mut scratch: Vec<u8> = Vec::with_capacity(1 << 12);
    let mut rows = 0u64;
    loop {
        line.clear();
        if reader.read_until(b'\n', &mut line)? == 0 {
            break;
        }
        if line.starts_with(b"CREATE TABLE") {
            in_create = true;
            columns.clear();
            continue;
        }
        if in_create {
            if line.starts_with(b")") {
                in_create = false;
                let table = Table {
                    columns: columns.clone(),
                };
                idx = wanted.iter().map(|w| table.col(w)).collect();
            } else if line.starts_with(b"  `") {
                let rest = &line[3..];
                if let Some(end) = rest.iter().position(|&b| b == b'`') {
                    columns.push(String::from_utf8_lossy(&rest[..end]).into_owned());
                }
            }
            continue;
        }
        let body = if line.starts_with(b"INSERT INTO ") {
            match find(&line, b" VALUES") {
                Some(pos) => &line[pos + 7..],
                None => continue,
            }
        } else if line.first() == Some(&b'(') && !idx.is_empty() {
            &line[..]
        } else {
            continue;
        };
        rows += parse_tuples(body, &mut vals, &mut scratch, &mut |r: &Row| {
            on_row(r, &idx)
        });
    }
    Ok(rows)
}

fn find(hay: &[u8], needle: &[u8]) -> Option<usize> {
    hay.windows(needle.len()).position(|w| w == needle)
}

fn parse_tuples(
    buf: &[u8],
    vals: &mut Vec<Val>,
    scratch: &mut Vec<u8>,
    on_row: &mut impl FnMut(&Row),
) -> u64 {
    let mut i = 0;
    let n = buf.len();
    let mut rows = 0;
    while i < n {
        if buf[i] != b'(' {
            i += 1;
            continue;
        }
        i += 1;
        vals.clear();
        scratch.clear();
        loop {
            if i >= n {
                return rows;
            }
            match buf[i] {
                b'\'' => {
                    i += 1;
                    let start = scratch.len() as u32;
                    while i < n && buf[i] != b'\'' {
                        if buf[i] == b'\\' && i + 1 < n {
                            i += 1;
                            scratch.push(match buf[i] {
                                b'n' => b'\n',
                                b'r' => b'\r',
                                b't' => b'\t',
                                b'0' => 0,
                                b'Z' => 26,
                                c => c,
                            });
                        } else {
                            scratch.push(buf[i]);
                        }
                        i += 1;
                    }
                    i += 1;
                    vals.push(Val::Str(start, scratch.len() as u32));
                }
                _ => {
                    let start = i;
                    while i < n && buf[i] != b',' && buf[i] != b')' {
                        i += 1;
                    }
                    let tok = &buf[start..i];
                    vals.push(if tok == b"NULL" {
                        Val::Null
                    } else {
                        std::str::from_utf8(tok)
                            .ok()
                            .and_then(|s| s.parse::<i64>().ok())
                            .map_or(Val::Other, Val::Int)
                    });
                }
            }
            if i >= n {
                return rows;
            }
            if buf[i] == b')' {
                i += 1;
                on_row(&Row { vals, scratch });
                rows += 1;
                break;
            }
            i += 1;
        }
    }
    rows
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_schema_and_rows() {
        let dump = b"CREATE TABLE `t` (\n  `a` int,\n  `b` varbinary(255),\n  `c` double\n) ENGINE=InnoDB;\nINSERT INTO `t` VALUES (1,'It\\'s, (fine)',0.5),(2,NULL,-3);\n";
        let mut cols = vec![];
        let mut got = vec![];
        let n = read_dump(&dump[..], &["c", "a", "b"], |r, c| {
            cols = c.to_vec();
            got.push((r.int(c[1]), r.bytes(c[2]).map(|b| b.to_vec()), r.vals[c[0]]));
        })
        .unwrap();
        assert_eq!(cols, vec![2, 0, 1]);
        assert_eq!(n, 2);
        assert_eq!(
            got[0],
            (Some(1), Some(b"It's, (fine)".to_vec()), Val::Other)
        );
        assert_eq!(got[1], (Some(2), None, Val::Int(-3)));
    }
}

#[cfg(test)]
mod multiline_tests {
    use super::*;

    #[test]
    fn parses_one_tuple_per_line_dumps() {
        let dump = b"CREATE TABLE `pl` (\n  `pl_from` int,\n  `pl_from_namespace` int,\n  `pl_target_id` bigint\n) ENGINE=InnoDB;\nINSERT INTO `pl` VALUES\n(1939,0,2),\n(3040,0,2);\nINSERT INTO `pl` VALUES\n(5,0,7);\n";
        let mut got = vec![];
        let n = read_dump(&dump[..], &["pl_from", "pl_target_id"], |r, c| {
            got.push((r.int(c[0]), r.int(c[1])))
        })
        .unwrap();
        assert_eq!(n, 3);
        assert_eq!(
            got,
            vec![
                (Some(1939), Some(2)),
                (Some(3040), Some(2)),
                (Some(5), Some(7))
            ]
        );
    }
}
