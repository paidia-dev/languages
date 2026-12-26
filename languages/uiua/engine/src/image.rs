//! An array as a picture, by the rule Uiua's own pad shows one: a numeric array of rank 2, or of
//! rank 3 with 1 to 4 channels last, at least 30 by 30. The page shows SVG, so the PNG is
//! inside one; a text that is an SVG is shown as it is.

use base64::{Engine, engine::general_purpose::STANDARD};
use uiua::Value;

const MIN_SIDE: usize = 30;

/// The SVG for a value on the stack that is a picture.
pub fn svg(value: &Value) -> Option<String> {
    if let Some(text) = value.as_string_opt() {
        let text = text.trim();
        if !(text.starts_with("<svg") && text.ends_with("</svg>")) {
            return None;
        }
        return Some(if text.contains("xmlns") {
            text.to_string()
        } else {
            text.replacen("<svg", "<svg xmlns=\"http://www.w3.org/2000/svg\"", 1)
        });
    }
    if value.shape.iter().take(2).any(|&side| side < MIN_SIDE) {
        return None;
    }
    picture(value)
}

/// The SVG for an array as a picture, of whatever size; nothing if it is none.
pub fn picture(value: &Value) -> Option<String> {
    let (height, width, channels) = match *value.shape {
        [h, w] => (h, w, 1),
        [h, w, c @ 1..=4] => (h, w, c),
        _ => return None,
    };
    if height == 0 || width == 0 {
        return None;
    }
    let bytes: Vec<u8> = match value {
        Value::Num(a) => a.elements().map(|&x| (x * 255.0) as u8).collect(),
        Value::Byte(a) => a.elements().map(|&x| u8::from(x > 0) * 255).collect(),
        _ => return None,
    };
    let png = encode(&bytes, width, height, channels)?;
    // A small picture is shown larger, its pixels sharp.
    let scale = (300 / width.max(height)).max(1);
    Some(format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{}\" height=\"{}\" viewBox=\"0 0 {width} {height}\"><image width=\"{width}\" height=\"{height}\" image-rendering=\"pixelated\" href=\"data:image/png;base64,{}\"/></svg>",
        width * scale,
        height * scale,
        STANDARD.encode(png),
    ))
}

fn encode(bytes: &[u8], width: usize, height: usize, channels: usize) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let mut encoder = png::Encoder::new(&mut out, width as u32, height as u32);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.set_color(match channels {
        1 => png::ColorType::Grayscale,
        2 => png::ColorType::GrayscaleAlpha,
        3 => png::ColorType::Rgb,
        _ => png::ColorType::Rgba,
    });
    encoder.write_header().ok()?.write_image_data(bytes).ok()?;
    Some(out)
}
