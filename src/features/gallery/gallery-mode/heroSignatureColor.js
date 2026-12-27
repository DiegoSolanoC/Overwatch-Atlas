/**
 * Hex / HSB helpers for the hero signature color controls.
 * Brightness is HSV value (0–100). Saturation is 0–100. Hue is 0–360.
 */

/**
 * @param {string} hex
 * @returns {{ r: number, g: number, b: number } | null}
 */
export function hexToRgb(hex) {
    const raw = String(hex || '').trim().replace('#', '');
    const full = raw.length === 3
        ? raw.split('').map((ch) => ch + ch).join('')
        : raw;
    if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
    return {
        r: parseInt(full.slice(0, 2), 16),
        g: parseInt(full.slice(2, 4), 16),
        b: parseInt(full.slice(4, 6), 16),
    };
}

/**
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {string}
 */
export function rgbToHex(r, g, b) {
    const to = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
    return `#${to(r)}${to(g)}${to(b)}`;
}

/**
 * @param {string} hex
 * @returns {{ h: number, s: number, b: number }}
 */
export function hexToHsb(hex) {
    const rgb = hexToRgb(hex) || { r: 245, g: 245, b: 245 };
    const r = rgb.r / 255;
    const g = rgb.g / 255;
    const b = rgb.b / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const delta = max - min;
    let h = 0;
    if (delta !== 0) {
        if (max === r) h = ((g - b) / delta) % 6;
        else if (max === g) h = (b - r) / delta + 2;
        else h = (r - g) / delta + 4;
        h *= 60;
        if (h < 0) h += 360;
    }
    const s = max === 0 ? 0 : (delta / max) * 100;
    return {
        h: Math.round(h),
        s: Math.round(s),
        b: Math.round(max * 100),
    };
}

/**
 * @param {number} h
 * @param {number} s
 * @param {number} b
 * @returns {string}
 */
export function hsbToHex(h, s, b) {
    const hue = ((Number(h) % 360) + 360) % 360;
    const sat = Math.max(0, Math.min(100, Number(s))) / 100;
    const bri = Math.max(0, Math.min(100, Number(b))) / 100;
    const c = bri * sat;
    const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
    const m = bri - c;
    let r = 0;
    let g = 0;
    let bl = 0;
    if (hue < 60) {
        r = c; g = x;
    } else if (hue < 120) {
        r = x; g = c;
    } else if (hue < 180) {
        g = c; bl = x;
    } else if (hue < 240) {
        g = x; bl = c;
    } else if (hue < 300) {
        r = x; bl = c;
    } else {
        r = c; bl = x;
    }
    return rgbToHex((r + m) * 255, (g + m) * 255, (bl + m) * 255);
}

/**
 * @param {unknown} value
 * @param {string} [fallback='#f5f5f5']
 * @returns {string}
 */
export function normalizeHexColor(value, fallback = '#f5f5f5') {
    const rgb = hexToRgb(String(value || ''));
    return rgb ? rgbToHex(rgb.r, rgb.g, rgb.b) : fallback;
}
