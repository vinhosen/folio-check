//! Insights analytics + Formula-safe RFC 4180 CSV builder.

/// Computes workflow insights from a flat matrix of timestamps (`rows * steps`).
///
/// Cell encoding:
/// - `0.0` (or `NaN`): unchecked
/// - `-1.0`: checked without timestamp
/// - `> 0.0`: checked timestamp in milliseconds since Unix epoch
///
/// `tz_offset_min` matches JS `new Date().getTimezoneOffset()` (minutes west of UTC, e.g. -420 for UTC+7).
pub fn compute_insights_json(
    ts_matrix: &[f64],
    step_count: usize,
    tz_offset_min: i32,
) -> String {
    if step_count == 0 || ts_matrix.is_empty() {
        return "{\"tc\":0,\"avg\":null,\"ph\":-1,\"pc\":0,\"bi\":-1,\"bc\":0,\"st\":[]}".to_string();
    }
    let row_count = ts_matrix.len() / step_count;
    let multi = step_count > 1;
    let tz_shift_ms = -(tz_offset_min as i64) * 60_000;

    let mut ts_count: usize = 0;
    let mut hour_counts = [0u32; 24];
    let mut dur_sum: f64 = 0.0;
    let mut dur_cnt: usize = 0;
    let mut stuck: Vec<(usize, usize, f64)> = Vec::new(); // (row_idx, done_count, first_ts or -1.0)
    let mut pending_by_step = vec![0u32; step_count];

    for r in 0..row_count {
        let base = r * step_count;
        let mut done_cnt = 0usize;
        let mut row_first_ts = -1.0f64;

        for s in 0..step_count {
            let v = ts_matrix[base + s];
            let checked = !v.is_nan() && v != 0.0;
            if checked {
                done_cnt += 1;
                if v > 0.0 {
                    ts_count += 1;
                    let local_ms = (v as i64) + tz_shift_ms;
                    let hour = local_ms.div_euclid(3_600_000).rem_euclid(24) as usize;
                    hour_counts[hour] += 1;
                    if row_first_ts < 0.0 || v < row_first_ts {
                        row_first_ts = v;
                    }
                }
            }
            if multi && s > 0 {
                let prev_v = ts_matrix[base + s - 1];
                let prev_checked = !prev_v.is_nan() && prev_v != 0.0;
                if prev_checked && !checked {
                    pending_by_step[s] += 1;
                }
            }
        }

        if multi {
            let v0 = ts_matrix[base];
            let vn = ts_matrix[base + step_count - 1];
            if !v0.is_nan() && !vn.is_nan() && v0 > 0.0 && vn > 0.0 && vn >= v0 {
                dur_sum += vn - v0;
                dur_cnt += 1;
            }
            if done_cnt > 0 && done_cnt < step_count {
                stuck.push((r, done_cnt, row_first_ts));
            }
        }
    }

    // Sort stuck rows: oldest timestamp first, missing timestamp last, tie-break by row index
    stuck.sort_unstable_by(|a, b| {
        let a_has = a.2 > 0.0;
        let b_has = b.2 > 0.0;
        match (a_has, b_has) {
            (false, false) => a.0.cmp(&b.0),
            (false, true) => std::cmp::Ordering::Greater,
            (true, false) => std::cmp::Ordering::Less,
            (true, true) => a
                .2
                .partial_cmp(&b.2)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| a.0.cmp(&b.0)),
        }
    });

    let mut peak_h: i32 = -1;
    let mut peak_cnt: u32 = 0;
    for (h, &cnt) in hour_counts.iter().enumerate() {
        if cnt > peak_cnt {
            peak_cnt = cnt;
            peak_h = h as i32;
        }
    }

    let mut bottleneck_idx: i32 = -1;
    let mut bottleneck_cnt: u32 = 0;
    if multi && row_count > 0 {
        for (s, &cnt) in pending_by_step.iter().enumerate().skip(1) {
            if cnt > bottleneck_cnt {
                bottleneck_cnt = cnt;
                bottleneck_idx = s as i32;
            }
        }
    }

    let mut out = String::with_capacity(64 + stuck.len() * 24);
    out.push_str("{\"tc\":");
    out.push_str(&ts_count.to_string());
    out.push_str(",\"avg\":");
    if dur_cnt > 0 {
        let avg = (dur_sum / dur_cnt as f64).round() as i64;
        out.push_str(&avg.to_string());
    } else {
        out.push_str("null");
    }
    out.push_str(",\"ph\":");
    out.push_str(&peak_h.to_string());
    out.push_str(",\"pc\":");
    out.push_str(&peak_cnt.to_string());
    out.push_str(",\"bi\":");
    out.push_str(&bottleneck_idx.to_string());
    out.push_str(",\"bc\":");
    out.push_str(&bottleneck_cnt.to_string());
    out.push_str(",\"st\":[");
    for (i, &(r, dc, fts)) in stuck.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        out.push('[');
        out.push_str(&r.to_string());
        out.push(',');
        out.push_str(&dc.to_string());
        out.push(',');
        if fts > 0.0 {
            out.push_str(&(fts as i64).to_string());
        } else {
            out.push_str("null");
        }
        out.push(']');
    }
    out.push_str("]}");
    out
}

/// Builds a UTF-8 BOM RFC 4180 CSV string from `\x1E`-delimited rows and `\x1F`-delimited cells.
/// Automatically prefixes formula-starting cells (`= + - @ \t \r` after optional leading whitespace) with `'`.
pub fn build_safe_csv(packed: &str) -> String {
    let mut out = String::with_capacity(packed.len() + 64);
    out.push('\u{FEFF}');
    if packed.is_empty() {
        return out;
    }

    for (r_idx, row) in packed.split('\x1E').enumerate() {
        if r_idx > 0 {
            out.push_str("\r\n");
        }
        for (c_idx, cell) in row.split('\x1F').enumerate() {
            if c_idx > 0 {
                out.push(',');
            }
            let needs_formula_guard = is_formula_start(cell);
            let needs_quote = cell.bytes().any(|b| b == b'"' || b == b',' || b == b'\r' || b == b'\n');
            if needs_quote {
                out.push('"');
                if needs_formula_guard {
                    out.push('\'');
                }
                for ch in cell.chars() {
                    if ch == '"' {
                        out.push('"');
                        out.push('"');
                    } else {
                        out.push(ch);
                    }
                }
                out.push('"');
            } else {
                if needs_formula_guard {
                    out.push('\'');
                }
                out.push_str(cell);
            }
        }
    }
    out
}

#[inline]
fn is_formula_start(s: &str) -> bool {
    let bytes = s.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        let b = bytes[i];
        if b == b'\t' || b == b'\r' {
            return true;
        }
        if b == b' ' || b == b'\n' || b == 0x0B || b == 0x0C {
            i += 1;
            continue;
        }
        return matches!(b, b'=' | b'+' | b'-' | b'@');
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn csv_guards_formulas_and_quotes_idempotently() {
        let packed = "=HDR\x1Fชื่อ\x1E=1+1\x1F  =HYPERLINK(\"http://evil\")\x1E'=1+1\x1Fปกติ, มีคอมม่า";
        let csv = build_safe_csv(packed);
        assert!(csv.starts_with('\u{FEFF}'));
        let lines: Vec<&str> = csv.trim_start_matches('\u{FEFF}').split("\r\n").collect();
        assert_eq!(lines[0], "'=HDR,ชื่อ");
        assert_eq!(lines[1], "'=1+1,\"'  =HYPERLINK(\"\"http://evil\"\")\"");
        assert_eq!(lines[2], "'=1+1,\"ปกติ, มีคอมม่า\"");
    }

    #[test]
    fn insights_computes_cycle_bottleneck_and_stuck() {
        // UTC+7 => tz_offset_min = -420
        // Row 0: step 0 checked at 10:00 local, step 1 unchecked (stuck)
        // Row 1: step 0 checked at 09:00 local, step 1 checked at 09:30 local (30 min cycle)
        let h9 = 1_700_013_600_000.0; // some UTC ms
        let mat = vec![
            h9 + 3_600_000.0, 0.0,
            h9, h9 + 1_800_000.0,
        ];
        let json = compute_insights_json(&mat, 2, -420);
        assert!(json.contains("\"tc\":3"), "json={json}");
        assert!(json.contains("\"avg\":1800000"), "json={json}");
        assert!(json.contains("\"bi\":1,\"bc\":1"), "json={json}");
        assert!(json.contains("\"st\":[[0,1,"), "json={json}");
    }
}
