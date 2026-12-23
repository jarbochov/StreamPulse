'use strict';

const NAMED_CSS_RGB = {
    white: [255, 255, 255], black: [0, 0, 0], red: [255, 0, 0], green: [0, 128, 0], blue: [0, 0, 255],
    yellow: [255, 255, 0], cyan: [0, 255, 255], aqua: [0, 255, 255], magenta: [255, 0, 255], fuchsia: [255, 0, 255],
    lime: [0, 255, 0], orange: [255, 165, 0], gold: [255, 215, 0], pink: [255, 192, 203], hotpink: [255, 105, 180],
    coral: [255, 127, 80], salmon: [250, 128, 114], silver: [192, 192, 192], gray: [128, 128, 128], grey: [128, 128, 128],
    lightgray: [211, 211, 211], lightgrey: [211, 211, 211], darkgray: [169, 169, 169], darkgrey: [169, 169, 169],
    ivory: [255, 255, 240], beige: [245, 245, 220], wheat: [245, 222, 179], khaki: [240, 230, 140],
    lavender: [230, 230, 250], snow: [255, 250, 250], mintcream: [245, 255, 250], skyblue: [135, 206, 235],
    navy: [0, 0, 128], purple: [128, 0, 128], teal: [0, 128, 128], maroon: [128, 0, 0], olive: [128, 128, 0],
    indigo: [75, 0, 130], violet: [238, 130, 238], plum: [221, 160, 221], turquoise: [64, 224, 208]
};

function parseCssColorRgba(raw) {
    const s = String(raw || '').trim().toLowerCase();
    if (!s || s === 'transparent' || s === 'none' || s === 'inherit' || s === 'auto') return null;
    if (NAMED_CSS_RGB[s]) {
        const [r, g, b] = NAMED_CSS_RGB[s];
        return { r, g, b, a: 1 };
    }
    if (s.startsWith('#')) {
        const hex = s.slice(1);
        if (hex.length === 3 || hex.length === 4) {
            const r = parseInt(hex[0] + hex[0], 16);
            const g = parseInt(hex[1] + hex[1], 16);
            const b = parseInt(hex[2] + hex[2], 16);
            const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1;
            return Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b) ? { r, g, b, a } : null;
        }
        if (hex.length === 6 || hex.length === 8) {
            const r = parseInt(hex.slice(0, 2), 16);
            const g = parseInt(hex.slice(2, 4), 16);
            const b = parseInt(hex.slice(4, 6), 16);
            const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
            return Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b) ? { r, g, b, a } : null;
        }
        return null;
    }
    const rgbMatch = s.match(/^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
    if (rgbMatch) {
        const r = Math.max(0, Math.min(255, Number(rgbMatch[1])));
        const g = Math.max(0, Math.min(255, Number(rgbMatch[2])));
        const b = Math.max(0, Math.min(255, Number(rgbMatch[3])));
        let a = 1;
        if (rgbMatch[4] !== undefined) {
            a = rgbMatch[4].endsWith('%') ? parseFloat(rgbMatch[4]) / 100 : parseFloat(rgbMatch[4]);
            a = Math.max(0, Math.min(1, Number.isFinite(a) ? a : 1));
        }
        return { r, g, b, a };
    }
    const hslMatch = s.match(/^hsla?\(\s*([\d.]+)(?:deg)?\s*[,\s]\s*([\d.]+)%\s*[,\s]\s*([\d.]+)%(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
    if (hslMatch) {
        const h = ((Number(hslMatch[1]) % 360) + 360) % 360;
        const sat = Math.max(0, Math.min(100, Number(hslMatch[2]))) / 100;
        const lit = Math.max(0, Math.min(100, Number(hslMatch[3]))) / 100;
        let a = 1;
        if (hslMatch[4] !== undefined) {
            a = hslMatch[4].endsWith('%') ? parseFloat(hslMatch[4]) / 100 : parseFloat(hslMatch[4]);
            a = Math.max(0, Math.min(1, Number.isFinite(a) ? a : 1));
        }
        const c = (1 - Math.abs(2 * lit - 1)) * sat;
        const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
        const m = lit - c / 2;
        const [r1, g1, b1] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
        return { r: (r1 + m) * 255, g: (g1 + m) * 255, b: (b1 + m) * 255, a };
    }
    return null;
}

function resolveSurfaceRgba(surface) {
    if (!surface) return null;
    if (typeof surface === 'object' && surface.enabled) {
        const stops = Array.isArray(surface.colors) && surface.colors.length
            ? surface.colors
            : [surface.from, surface.mid, surface.to].filter(Boolean);
        const parsed = stops.map(parseCssColorRgba).filter(Boolean);
        if (!parsed.length) return null;
        const n = parsed.length;
        return {
            r: parsed.reduce((sum, c) => sum + c.r, 0) / n,
            g: parsed.reduce((sum, c) => sum + c.g, 0) / n,
            b: parsed.reduce((sum, c) => sum + c.b, 0) / n,
            a: parsed.reduce((sum, c) => sum + c.a, 0) / n
        };
    }
    return typeof surface === 'string' ? parseCssColorRgba(surface) : null;
}

function pickAutoContrastTextColor(surface, preferredColor = '', fallbackLight = '#f8fafc', fallbackDark = '#0f172a') {
    const bg = resolveSurfaceRgba(surface);
    if (!bg || bg.a < 0.35) return null;
    const effR = bg.r * bg.a + 15 * (1 - bg.a);
    const effG = bg.g * bg.a + 23 * (1 - bg.a);
    const effB = bg.b * bg.a + 42 * (1 - bg.a);
    const bgYiq = (effR * 299 + effG * 587 + effB * 114) / 1000;
    const bgIsLight = bgYiq >= 145;
    const prefStr = String(preferredColor || '').trim();
    if (!prefStr || prefStr === 'transparent' || prefStr === 'auto') {
        return bgIsLight ? fallbackDark : fallbackLight;
    }
    const pref = parseCssColorRgba(prefStr);
    if (!pref) return bgIsLight ? fallbackDark : fallbackLight;
    const prefYiq = (pref.r * 299 + pref.g * 587 + pref.b * 114) / 1000;
    if (bgIsLight && prefYiq >= 145) return fallbackDark;
    if (!bgIsLight && prefYiq < 115) return fallbackLight;
    return prefStr;
}

module.exports = {
    parseCssColorRgba,
    resolveSurfaceRgba,
    pickAutoContrastTextColor
};
