//! FolioCheck Rust/WebAssembly Core
//!
//! Zero-dependency `cdylib` exposing linear-memory FFI functions for:
//! - OCR camera photo preprocessing (`fc_preprocess_rgba`)
//! - Diff / Reconcile engine (`fc_compute_diff`)
//! - Unicode/Thai-aware Fuzzy Search (`fc_fuzzy_search`)
//! - Workflow Insights analytics (`fc_compute_insights`)
//! - Formula-safe RFC 4180 CSV builder (`fc_build_csv`)

pub mod diff_search;
pub mod insights_csv;
pub mod ocr_img;

use std::ptr::{addr_of, addr_of_mut};
use std::slice;

static mut LAST_OUT: Vec<u8> = Vec::new();

fn set_out(s: String) -> usize {
    let bytes = s.into_bytes();
    let len = bytes.len();
    unsafe {
        *addr_of_mut!(LAST_OUT) = bytes;
    }
    len
}

#[no_mangle]
pub extern "C" fn fc_version() -> u32 {
    1
}

#[no_mangle]
pub extern "C" fn fc_alloc(len: usize) -> *mut u8 {
    let mut buf = Vec::<u8>::with_capacity(len);
    let ptr = buf.as_mut_ptr();
    std::mem::forget(buf);
    ptr
}

#[no_mangle]
pub extern "C" fn fc_dealloc(ptr: *mut u8, len: usize) {
    if ptr.is_null() {
        return;
    }
    unsafe {
        drop(Vec::from_raw_parts(ptr, 0, len));
    }
}

#[no_mangle]
pub extern "C" fn fc_out_ptr() -> *const u8 {
    unsafe { (*addr_of!(LAST_OUT)).as_ptr() }
}

#[no_mangle]
pub extern "C" fn fc_out_len() -> usize {
    unsafe { (*addr_of!(LAST_OUT)).len() }
}

#[no_mangle]
pub extern "C" fn fc_out_clear() {
    unsafe {
        *addr_of_mut!(LAST_OUT) = Vec::new();
    }
}

#[no_mangle]
pub extern "C" fn fc_preprocess_rgba(ptr: *mut u8, width: u32, height: u32) -> i32 {
    if ptr.is_null() || width == 0 || height == 0 {
        return -1;
    }
    let Some(byte_len) = (width as usize)
        .checked_mul(height as usize)
        .and_then(|n| n.checked_mul(4))
    else {
        return -1;
    };
    let buf = unsafe { slice::from_raw_parts_mut(ptr, byte_len) };
    match ocr_img::preprocess_rgba_in_place(buf, width as usize, height as usize) {
        Ok(()) => 0,
        Err(()) => -1,
    }
}

#[no_mangle]
pub extern "C" fn fc_compute_diff(
    cur_ptr: *const u8,
    cur_len: usize,
    oth_ptr: *const u8,
    oth_len: usize,
) -> usize {
    let cur = read_utf8(cur_ptr, cur_len);
    let oth = read_utf8(oth_ptr, oth_len);
    set_out(diff_search::compute_diff_json(cur, oth))
}

#[no_mangle]
pub extern "C" fn fc_fuzzy_search(
    q_ptr: *const u8,
    q_len: usize,
    items_ptr: *const u8,
    items_len: usize,
    max_results: u32,
) -> usize {
    let q = read_utf8(q_ptr, q_len);
    let items = read_utf8(items_ptr, items_len);
    set_out(diff_search::fuzzy_search_json(q, items, max_results as usize))
}

#[no_mangle]
pub extern "C" fn fc_compute_insights(
    buf_ptr: *const f64,
    elem_count: usize,
    step_count: u32,
    tz_offset_min: i32,
) -> usize {
    let data = if buf_ptr.is_null() || elem_count == 0 {
        &[]
    } else {
        unsafe { slice::from_raw_parts(buf_ptr, elem_count) }
    };
    set_out(insights_csv::compute_insights_json(
        data,
        step_count as usize,
        tz_offset_min,
    ))
}

#[no_mangle]
pub extern "C" fn fc_build_csv(ptr: *const u8, len: usize) -> usize {
    let packed = read_utf8(ptr, len);
    set_out(insights_csv::build_safe_csv(packed))
}

fn read_utf8<'a>(ptr: *const u8, len: usize) -> &'a str {
    if ptr.is_null() || len == 0 {
        return "";
    }
    let bytes = unsafe { slice::from_raw_parts(ptr, len) };
    std::str::from_utf8(bytes).unwrap_or("")
}
