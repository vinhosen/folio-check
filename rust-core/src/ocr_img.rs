//! OCR image preprocessing module (runs in-place on RGBA pixel buffers).
//!
//! Pipeline:
//! 1. Luminance grayscale conversion + 256-bin histogram
//! 2. Automatic dark-mode inversion (>75% dark pixels)
//! 3. O(N) separable sliding-window box blur for flat-field illumination normalization
//! 4. Percentile contrast stretch (2%..88%) preserving anti-aliasing for Thai tone marks
//! 5. Mild 3x3 unsharp mask on ink pixels to sharpen soft smartphone camera shots

pub fn preprocess_rgba_in_place(rgba: &mut [u8], width: usize, height: usize) -> Result<(), ()> {
    if width == 0 || height == 0 {
        return Err(());
    }
    let n = width.checked_mul(height).ok_or(())?;
    let expected = n.checked_mul(4).ok_or(())?;
    if rgba.len() < expected {
        return Err(());
    }

    // 1. Grayscale + histogram
    let mut gray = vec![0u8; n];
    let mut g_hist = [0u32; 256];
    for i in 0..n {
        let p = i * 4;
        let g = ((rgba[p] as u32 * 77 + rgba[p + 1] as u32 * 150 + rgba[p + 2] as u32 * 29) >> 8) as u8;
        gray[i] = g;
        g_hist[g as usize] += 1;
    }

    // 2. Dark-mode auto-invert if 75th percentile < 110
    let t75 = (n as u64 * 75) / 100;
    let mut acc = 0u64;
    let mut p75 = 255u8;
    for b in 0..256 {
        acc += g_hist[b] as u64;
        if acc >= t75 {
            p75 = b as u8;
            break;
        }
    }
    if p75 < 110 {
        for g in gray.iter_mut() {
            *g = 255 - *g;
        }
    }

    // 3. O(N) separable box blur to estimate smooth local illumination background
    let min_dim = width.min(height);
    let radius = (min_dim / 24).clamp(8, 64);
    let mut horiz = vec![0u8; n];
    box_blur_h(&gray, &mut horiz, width, height, radius);
    let mut bg = vec![0u8; n];
    box_blur_v(&horiz, &mut bg, width, height, radius);

    // Flat-field division + histogram
    let mut norm = vec![0u8; n];
    let mut n_hist = [0u32; 256];
    for i in 0..n {
        let b = (bg[i] as u32).max(40);
        let nv = ((gray[i] as u32 * 245 + (b >> 1)) / b).min(255) as u8;
        norm[i] = nv;
        n_hist[nv as usize] += 1;
    }

    // 4. Percentile contrast stretch (2%..88%)
    let t_lo = (n as u64 * 2) / 100;
    let t_hi = (n as u64 * 88) / 100;
    let mut lo = 0u32;
    let mut hi = 255u32;
    let mut c = 0u64;
    for b in 0..256 {
        c += n_hist[b] as u64;
        if c >= t_lo {
            lo = b as u32;
            break;
        }
    }
    c = 0;
    for b in 0..256 {
        c += n_hist[b] as u64;
        if c >= t_hi {
            hi = b as u32;
            break;
        }
    }
    if lo > 165 {
        lo = 165;
    }
    if hi < lo + 35 {
        hi = (lo + 35).min(255);
    }
    let span = (hi - lo).max(1);

    let mut stretched = vec![0u8; n];
    for i in 0..n {
        let v = norm[i] as i32;
        let mut sv = ((v - lo as i32) * 255) / span as i32;
        if sv < 0 {
            sv = 0;
        } else if sv > 228 {
            sv = 255;
        } else if sv < 180 {
            sv = (sv * 85) / 100;
        }
        stretched[i] = sv as u8;
    }

    // 5. Mild 3x3 unsharp mask on ink regions to sharpen camera blur while preserving Thai diacritics
    for y in 0..height {
        let y0 = y.saturating_sub(1);
        let y2 = (y + 1).min(height - 1);
        for x in 0..width {
            let idx = y * width + x;
            let center = stretched[idx] as i32;
            let final_v = if center < 235 && width >= 3 && height >= 3 {
                let x0 = x.saturating_sub(1);
                let x2 = (x + 1).min(width - 1);
                let sum = stretched[y0 * width + x0] as i32
                    + stretched[y0 * width + x] as i32
                    + stretched[y0 * width + x2] as i32
                    + stretched[y * width + x0] as i32
                    + center
                    + stretched[y * width + x2] as i32
                    + stretched[y2 * width + x0] as i32
                    + stretched[y2 * width + x] as i32
                    + stretched[y2 * width + x2] as i32;
                let avg = sum / 9;
                let sharp = center + ((center - avg) * 35) / 100;
                sharp.clamp(0, 255) as u8
            } else {
                center as u8
            };
            let p = idx * 4;
            rgba[p] = final_v;
            rgba[p + 1] = final_v;
            rgba[p + 2] = final_v;
            rgba[p + 3] = 255;
        }
    }

    Ok(())
}

fn box_blur_h(src: &[u8], dst: &mut [u8], w: usize, h: usize, r: usize) {
    let win = (2 * r + 1) as u32;
    for y in 0..h {
        let row = y * w;
        let mut sum = src[row] as u32 * (r as u32 + 1);
        for dx in 1..=r {
            sum += src[row + dx.min(w - 1)] as u32;
        }
        for x in 0..w {
            dst[row + x] = (sum / win) as u8;
            let rem_x = x.saturating_sub(r);
            let add_x = (x + r + 1).min(w - 1);
            sum = sum + src[row + add_x] as u32 - src[row + rem_x] as u32;
        }
    }
}

fn box_blur_v(src: &[u8], dst: &mut [u8], w: usize, h: usize, r: usize) {
    let win = (2 * r + 1) as u32;
    for x in 0..w {
        let mut sum = src[x] as u32 * (r as u32 + 1);
        for dy in 1..=r {
            sum += src[dy.min(h - 1) * w + x] as u32;
        }
        for y in 0..h {
            dst[y * w + x] = (sum / win) as u8;
            let rem_y = y.saturating_sub(r);
            let add_y = (y + r + 1).min(h - 1);
            sum = sum + src[add_y * w + x] as u32 - src[rem_y * w + x] as u32;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_shadowed_photo() {
        let w = 64;
        let h = 32;
        let mut rgba = vec![255u8; w * h * 4];
        for y in 0..h {
            for x in 0..w {
                let p = (y * w + x) * 4;
                // Left half shadowed paper (120), right half bright paper (235)
                let base = if x < w / 2 { 120u8 } else { 235u8 };
                // Dark ink stripe in shadowed half
                let v = if x >= 8 && x <= 16 && y >= 10 && y <= 18 { 20 } else { base };
                rgba[p] = v;
                rgba[p + 1] = v;
                rgba[p + 2] = v;
                rgba[p + 3] = 255;
            }
        }
        assert!(preprocess_rgba_in_place(&mut rgba, w, h).is_ok());
        // Shadowed paper background should become bright white
        let bg_left = rgba[(2 * w + 2) * 4];
        let bg_right = rgba[(2 * w + (w - 3)) * 4];
        let ink = rgba[(14 * w + 12) * 4];
        assert!(bg_left >= 220, "bg_left={bg_left}");
        assert!(bg_right >= 220, "bg_right={bg_right}");
        assert!(ink <= 60, "ink={ink}");
    }

    #[test]
    fn auto_inverts_dark_mode_screenshot() {
        let w = 32;
        let h = 32;
        let mut rgba = vec![255u8; w * h * 4];
        for i in 0..(w * h) {
            let p = i * 4;
            rgba[p] = 18;
            rgba[p + 1] = 18;
            rgba[p + 2] = 22;
            rgba[p + 3] = 255;
        }
        // Bright text pixel block
        for y in 12..16 {
            for x in 10..20 {
                let p = (y * w + x) * 4;
                rgba[p] = 240;
                rgba[p + 1] = 240;
                rgba[p + 2] = 240;
            }
        }
        assert!(preprocess_rgba_in_place(&mut rgba, w, h).is_ok());
        // Background becomes white, text becomes dark
        assert!(rgba[0] >= 220);
        assert!(rgba[(14 * w + 14) * 4] <= 60);
    }
}
