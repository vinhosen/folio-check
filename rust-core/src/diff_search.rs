//! Diff / Reconcile engine + Unicode/Thai-aware Fuzzy Search module.

use std::collections::{HashMap, HashSet};

/// Computes set reconciliation between newline-delimited normalized key lists.
/// Returns compact JSON: `{"m":[[curIdx,othIdx],...],"r":[curIdx,...],"a":[othIdx,...]}`
pub fn compute_diff_json(cur_lines: &str, oth_lines: &str) -> String {
    let cur_vec: Vec<&str> = if cur_lines.is_empty() {
        Vec::new()
    } else {
        cur_lines.split('\n').collect()
    };
    let oth_vec: Vec<&str> = if oth_lines.is_empty() {
        Vec::new()
    } else {
        oth_lines.split('\n').collect()
    };

    let mut cur_seen: HashSet<&str> = HashSet::with_capacity(cur_vec.len());
    for &k in &cur_vec {
        if !k.is_empty() {
            cur_seen.insert(k);
        }
    }

    let mut oth_first: HashMap<&str, usize> = HashMap::with_capacity(oth_vec.len());
    for (idx, &k) in oth_vec.iter().enumerate() {
        if !k.is_empty() {
            oth_first.entry(k).or_insert(idx);
        }
    }

    let mut matched: Vec<(usize, usize)> = Vec::new();
    let mut removed: Vec<usize> = Vec::new();
    for (k_idx, &k) in cur_vec.iter().enumerate() {
        if k.is_empty() {
            continue;
        }
        if let Some(&o_idx) = oth_first.get(k) {
            matched.push((k_idx, o_idx));
        } else {
            removed.push(k_idx);
        }
    }

    let mut added: Vec<usize> = Vec::new();
    let mut seen_added: HashSet<&str> = HashSet::new();
    for (o_idx, &k) in oth_vec.iter().enumerate() {
        if k.is_empty() || cur_seen.contains(k) || !seen_added.insert(k) {
            continue;
        }
        added.push(o_idx);
    }

    let mut out = String::with_capacity(32 + (matched.len() + removed.len() + added.len()) * 8);
    out.push_str("{\"m\":[");
    for (i, (c, o)) in matched.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        out.push('[');
        push_usize(&mut out, *c);
        out.push(',');
        push_usize(&mut out, *o);
        out.push(']');
    }
    out.push_str("],\"r\":[");
    for (i, c) in removed.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        push_usize(&mut out, *c);
    }
    out.push_str("],\"a\":[");
    for (i, o) in added.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        push_usize(&mut out, *o);
    }
    out.push_str("]}");
    out
}

/// Fuzzy + exact search over rows.
///
/// `items` is `\n`-delimited rows; each row is `\t`-delimited lowercase cells
/// where cell 0 is the 1-based row index string (e.g. "1") and remaining cells are display columns.
/// Returns compact JSON: `{"e":[exactRowIndices...],"l":[rankedRowIndices...]}`
pub fn fuzzy_search_json(query_raw: &str, items: &str, max_results: usize) -> String {
    let q = query_raw.trim().to_lowercase();
    let rows: Vec<&str> = if items.is_empty() {
        Vec::new()
    } else {
        items.split('\n').collect()
    };

    if q.is_empty() {
        let lim = if max_results == 0 { rows.len() } else { rows.len().min(max_results) };
        let mut out = String::with_capacity(20 + lim * 5);
        out.push_str("{\"e\":[],\"l\":[");
        for i in 0..lim {
            if i > 0 {
                out.push(',');
            }
            push_usize(&mut out, i);
        }
        out.push_str("]}");
        return out;
    }

    let q_chars: Vec<char> = q.chars().collect();
    let q_len = q_chars.len();
    let q_tokens: Vec<&str> = q.split_whitespace().collect();
    let max_dist = if q_len >= 7 {
        2
    } else if q_len >= 3 {
        1
    } else {
        0
    };

    let mut exact: Vec<usize> = Vec::new();
    let mut scored: Vec<(i32, usize)> = Vec::new();

    for (row_idx, &row) in rows.iter().enumerate() {
        let mut is_exact = false;
        let mut best_score = 0i32;

        // Check individual cells for exact / prefix / substring
        for cell in row.split('\t') {
            if cell.is_empty() {
                continue;
            }
            if cell == q {
                is_exact = true;
                best_score = 1000;
                break;
            }
            if cell.starts_with(&q) {
                best_score = best_score.max(820);
            } else if cell.contains(&q) {
                best_score = best_score.max(640);
            }
        }

        if is_exact {
            exact.push(row_idx);
            continue;
        }

        // Multi-token substring check across full row
        if best_score == 0 && q_tokens.len() > 1 && q_tokens.iter().all(|tok| row.contains(tok)) {
            best_score = 540;
        }

        // Typo-tolerant fuzzy match (Damerau-Levenshtein) against cells & word tokens
        if best_score == 0 && max_dist > 0 {
            let mut best_d = max_dist + 1;
            for cell in row.split('\t').skip(1) {
                if cell.is_empty() {
                    continue;
                }
                let d_cell = bounded_damerau(&q_chars, cell, best_d - 1);
                if d_cell < best_d {
                    best_d = d_cell;
                    if best_d == 1 {
                        break;
                    }
                }
                for word in cell.split_whitespace() {
                    if word.is_empty() {
                        continue;
                    }
                    let d_word = bounded_damerau(&q_chars, word, best_d - 1);
                    if d_word < best_d {
                        best_d = d_word;
                        if best_d == 1 {
                            break;
                        }
                    }
                }
            }
            if best_d <= max_dist {
                best_score = 400 - (best_d as i32 * 100);
            }
        }

        if best_score > 0 {
            scored.push((best_score, row_idx));
        }
    }

    // Sort partial/fuzzy matches by score desc, then original row index asc
    scored.sort_unstable_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));

    let mut list: Vec<usize> = Vec::with_capacity(exact.len() + scored.len());
    list.extend_from_slice(&exact);
    for &(_, idx) in &scored {
        list.push(idx);
    }
    if max_results > 0 && list.len() > max_results {
        list.truncate(max_results);
    }

    let mut out = String::with_capacity(24 + (exact.len() + list.len()) * 6);
    out.push_str("{\"e\":[");
    for (i, idx) in exact.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        push_usize(&mut out, *idx);
    }
    out.push_str("],\"l\":[");
    for (i, idx) in list.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        push_usize(&mut out, *idx);
    }
    out.push_str("]}");
    out
}

/// Bounded Optimal String Alignment (Damerau-Levenshtein) distance on Unicode chars.
fn bounded_damerau(a: &[char], b_str: &str, max_d: usize) -> usize {
    let b: Vec<char> = b_str.chars().collect();
    let m = a.len();
    let n = b.len();
    if m.abs_diff(n) > max_d {
        return max_d + 1;
    }
    if m == 0 {
        return n;
    }
    if n == 0 {
        return m;
    }

    let mut prev2 = vec![0usize; n + 1];
    let mut prev1: Vec<usize> = (0..=n).collect();
    let mut curr = vec![0usize; n + 1];

    for i in 1..=m {
        curr[0] = i;
        let mut row_min = i;
        for j in 1..=n {
            let cost = if a[i - 1] == b[j - 1] { 0 } else { 1 };
            let mut val = (prev1[j] + 1).min(curr[j - 1] + 1).min(prev1[j - 1] + cost);
            if i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1] {
                val = val.min(prev2[j - 2] + 1);
            }
            curr[j] = val;
            if val < row_min {
                row_min = val;
            }
        }
        if row_min > max_d {
            return max_d + 1;
        }
        std::mem::swap(&mut prev2, &mut prev1);
        std::mem::swap(&mut prev1, &mut curr);
    }
    prev1[n]
}

#[inline]
fn push_usize(out: &mut String, mut v: usize) {
    if v == 0 {
        out.push('0');
        return;
    }
    let mut buf = [0u8; 20];
    let mut i = 0;
    while v > 0 {
        buf[i] = b'0' + (v % 10) as u8;
        v /= 10;
        i += 1;
    }
    while i > 0 {
        i -= 1;
        out.push(buf[i] as char);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn diff_reconciles_matched_added_removed() {
        let cur = "สมชาย ใจดี\nสมหญิง รักงาน\nมานะ อดทน";
        let oth = "สมชาย ใจดี\nสมหญิง รักงาน\nวิชัย กล้าหาญ";
        let res = compute_diff_json(cur, oth);
        assert_eq!(res, "{\"m\":[[0,0],[1,1]],\"r\":[2],\"a\":[2]}");
    }

    #[test]
    fn fuzzy_search_finds_exact_and_thai_typo() {
        let rows = "1\tสมชาย ใจดี\tit\n2\tสมหญิง รักงาน\thr\n3\tมานะ อดทน\tops";
        // Exact match
        assert_eq!(fuzzy_search_json("มานะ อดทน", rows, 50), "{\"e\":[2],\"l\":[2]}");
        // Typo in Thai name (สมชาบ instead of สมชาย)
        assert_eq!(fuzzy_search_json("สมชาบ", rows, 50), "{\"e\":[],\"l\":[0]}");
        // Transposition typo (มานะ อดทม)
        assert_eq!(fuzzy_search_json("มานะ อดทม", rows, 50), "{\"e\":[],\"l\":[2]}");
    }
}
