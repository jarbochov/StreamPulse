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

const COLOR_MODIFIER_NAMES = new Set([
    'lighten', 'tint', 'darken', 'shade',
    'alpha', 'opacity', 'mix',
    'hue', 'saturate', 'desaturate', 'mute',
    'invert', 'contrast', 'autocontrast'
]);

const COLOR_MODIFIER_PRESETS = [
    { id: 'exact', label: 'Exact', chain: '' },
    { id: 'lighten', label: 'Lighter (+25%)', chain: 'lighten:25' },
    { id: 'darken', label: 'Darker (-30%)', chain: 'darken:30' },
    { id: 'glass', label: 'Glass (35%)', chain: 'alpha:35' },
    { id: 'subtle', label: 'Subtle Tint (18%)', chain: 'alpha:18' },
    { id: 'border', label: 'Highlight Border', chain: 'lighten:20|alpha:60' },
    { id: 'analogous', label: 'Analogous (+30°)', chain: 'hue:30' },
    { id: 'complement', label: 'Complement', chain: 'hue:180' },
    { id: 'contrast', label: 'Auto Contrast', chain: 'contrast' }
];

function clamp255(n) {
    return Math.max(0, Math.min(255, Math.round(Number(n) || 0)));
}

function clamp01(n) {
    const v = Number(n);
    return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1;
}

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
            a = clamp01(a);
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
            a = clamp01(a);
        }
        const c = (1 - Math.abs(2 * lit - 1)) * sat;
        const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
        const m = lit - c / 2;
        const [r1, g1, b1] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
        return { r: (r1 + m) * 255, g: (g1 + m) * 255, b: (b1 + m) * 255, a };
    }
    return null;
}

function rgbaToHex(rgba) {
    if (!rgba) return '';
    const hex2 = n => clamp255(n).toString(16).padStart(2, '0');
    const r = hex2(rgba.r);
    const g = hex2(rgba.g);
    const b = hex2(rgba.b);
    const a = clamp01(rgba.a ?? 1);
    if (a >= 0.996) return `#${r}${g}${b}`;
    return `#${r}${g}${b}${hex2(a * 255)}`;
}

function rgbToHsl(r, g, b) {
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const l = (max + min) / 2;
    let h = 0;
    let s = 0;
    if (max !== min) {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
        else if (max === gn) h = ((bn - rn) / d + 2) * 60;
        else h = ((rn - gn) / d + 4) * 60;
    }
    return { h, s, l };
}

function hslToRgb(h, s, l) {
    const hn = ((h % 360) + 360) % 360;
    const sn = clamp01(s);
    const ln = clamp01(l);
    const c = (1 - Math.abs(2 * ln - 1)) * sn;
    const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
    const m = ln - c / 2;
    const [r1, g1, b1] = hn < 60 ? [c, x, 0] : hn < 120 ? [x, c, 0] : hn < 180 ? [0, c, x] : hn < 240 ? [0, x, c] : hn < 300 ? [x, 0, c] : [c, 0, x];
    return { r: (r1 + m) * 255, g: (g1 + m) * 255, b: (b1 + m) * 255 };
}

function isColorModifierSegment(segment) {
    const clean = String(segment || '').trim();
    if (!clean) return false;
    const colonIdx = clean.indexOf(':');
    const name = (colonIdx >= 0 ? clean.slice(0, colonIdx) : clean).trim().toLowerCase();
    return COLOR_MODIFIER_NAMES.has(name);
}

/**
 * Splits a color expression into its base expression and any trailing/inline color modifier segments.
 * Preserves non-modifier fallback segments such as `{{var.accent|#38bdf8|darken:30}}`.
 */
function splitColorModifierChain(expr) {
    const raw = String(expr ?? '').trim();
    if (!raw || !raw.includes('|')) return { base: raw, modifiers: [] };

    const splitSegments = (inner) => {
        const parts = inner.split('|');
        const head = parts[0];
        const fallbacks = [];
        const mods = [];
        for (let i = 1; i < parts.length; i++) {
            const seg = parts[i].trim();
            if (!seg) continue;
            if (isColorModifierSegment(seg)) mods.push(seg);
            else fallbacks.push(parts[i]);
        }
        return {
            rebuilt: [head, ...fallbacks].join('|'),
            modifiers: mods
        };
    };

    // Case 1: Double-braced `{{var.foo|...}}` (optionally with trailing `|mod` outside braces)
    const dblMatch = raw.match(/^\{\{([^{}]+)\}\}(.*)$/);
    if (dblMatch) {
        const inside = splitSegments(dblMatch[1]);
        const trailing = dblMatch[2].trim();
        const outerMods = [];
        if (trailing.startsWith('|')) {
            for (const seg of trailing.slice(1).split('|')) {
                const s = seg.trim();
                if (s && isColorModifierSegment(s)) outerMods.push(s);
            }
        }
        const modifiers = [...inside.modifiers, ...outerMods];
        return {
            base: modifiers.length ? `{{${inside.rebuilt}}}` : raw,
            modifiers
        };
    }

    // Case 2: Single-braced `{var.foo|...}`
    const sglMatch = raw.match(/^\{([^{}]+)\}(.*)$/);
    if (sglMatch) {
        const inside = splitSegments(sglMatch[1]);
        const trailing = sglMatch[2].trim();
        const outerMods = [];
        if (trailing.startsWith('|')) {
            for (const seg of trailing.slice(1).split('|')) {
                const s = seg.trim();
                if (s && isColorModifierSegment(s)) outerMods.push(s);
            }
        }
        const modifiers = [...inside.modifiers, ...outerMods];
        return {
            base: modifiers.length ? `{${inside.rebuilt}}` : raw,
            modifiers
        };
    }

    // Case 3: `@field|mod1|mod2`, `var:key|mod1|mod2`, or literal `#hex|mod1`
    const parsed = splitSegments(raw);
    return {
        base: parsed.modifiers.length ? parsed.rebuilt.trim() : raw,
        modifiers: parsed.modifiers
    };
}

function applyColorModifiers(baseColor, modifiersInput) {
    const mods = Array.isArray(modifiersInput)
        ? modifiersInput
        : String(modifiersInput || '').split('|').map(s => s.trim()).filter(Boolean);
    if (!mods.length) return String(baseColor || '').trim();
    let cur = parseCssColorRgba(baseColor);
    if (!cur) return String(baseColor || '').trim();

    for (const rawMod of mods) {
        const seg = String(rawMod || '').trim();
        if (!seg) continue;
        const parts = seg.split(':');
        const name = parts[0].trim().toLowerCase();
        const arg1 = parts[1] !== undefined ? parts[1].trim() : '';
        const arg2 = parts[2] !== undefined ? parts[2].trim() : '';

        if (name === 'lighten' || name === 'tint') {
            const pct = Math.max(0, Math.min(100, arg1 === '' ? 20 : (parseFloat(arg1) || 0))) / 100;
            cur = {
                r: cur.r + (255 - cur.r) * pct,
                g: cur.g + (255 - cur.g) * pct,
                b: cur.b + (255 - cur.b) * pct,
                a: cur.a
            };
        } else if (name === 'darken' || name === 'shade') {
            const pct = Math.max(0, Math.min(100, arg1 === '' ? 25 : (parseFloat(arg1) || 0))) / 100;
            cur = {
                r: cur.r * (1 - pct),
                g: cur.g * (1 - pct),
                b: cur.b * (1 - pct),
                a: cur.a
            };
        } else if (name === 'alpha' || name === 'opacity') {
            const rawNum = arg1 === '' ? 50 : parseFloat(arg1);
            if (Number.isFinite(rawNum)) {
                const a = (rawNum > 1 || arg1.endsWith('%')) ? clamp01(rawNum / 100) : clamp01(rawNum);
                cur = { ...cur, a };
            }
        } else if (name === 'mix') {
            const target = parseCssColorRgba(arg1);
            if (target) {
                let pct;
                if (arg2 !== '') {
                    pct = Math.max(0, Math.min(100, parseFloat(arg2) || 0)) / 100;
                } else if (target.a < 0.996) {
                    // `#ffffffdd` style: use target color's alpha directly as blend weight
                    pct = clamp01(target.a);
                } else {
                    pct = 0.3;
                }
                cur = {
                    r: cur.r + (target.r - cur.r) * pct,
                    g: cur.g + (target.g - cur.g) * pct,
                    b: cur.b + (target.b - cur.b) * pct,
                    a: cur.a
                };
            }
        } else if (name === 'hue') {
            const deg = arg1 === '' ? 180 : (parseFloat(arg1) || 0);
            const hsl = rgbToHsl(cur.r, cur.g, cur.b);
            const rgb = hslToRgb(hsl.h + deg, hsl.s, hsl.l);
            cur = { ...rgb, a: cur.a };
        } else if (name === 'saturate') {
            const pct = Math.max(0, Math.min(100, arg1 === '' ? 20 : (parseFloat(arg1) || 0))) / 100;
            const hsl = rgbToHsl(cur.r, cur.g, cur.b);
            const rgb = hslToRgb(hsl.h, Math.min(1, hsl.s + pct), hsl.l);
            cur = { ...rgb, a: cur.a };
        } else if (name === 'desaturate' || name === 'mute') {
            const pct = Math.max(0, Math.min(100, arg1 === '' ? 25 : (parseFloat(arg1) || 0))) / 100;
            const hsl = rgbToHsl(cur.r, cur.g, cur.b);
            const rgb = hslToRgb(hsl.h, Math.max(0, hsl.s - pct), hsl.l);
            cur = { ...rgb, a: cur.a };
        } else if (name === 'invert') {
            cur = { r: 255 - cur.r, g: 255 - cur.g, b: 255 - cur.b, a: cur.a };
        } else if (name === 'contrast' || name === 'autocontrast') {
            const lightFb = arg1 && parseCssColorRgba(arg1) ? arg1 : '#f8fafc';
            const darkFb = arg2 && parseCssColorRgba(arg2) ? arg2 : '#0f172a';
            const picked = pickAutoContrastTextColor(rgbaToHex({ ...cur, a: 1 }), '', lightFb, darkFb);
            const parsed = parseCssColorRgba(picked);
            if (parsed) cur = { ...parsed, a: cur.a };
        }
    }
    return rgbaToHex(cur);
}

/**
 * Canonical validator for variable-bound color expressions (with optional `|modifier` chains).
 * Rejects CSS injection characters (`;`, `<`, `>`, `url(`) while permitting `{{var.*|...}}`,
 * `{var.*|...}`, `var:*|...`, `@field|...`, and literal `#hex|...`.
 */
function isColorVarExpression(raw) {
    const clean = String(raw ?? '').trim();
    if (!clean || clean.length > 160) return false;
    if (/[;<>"'`\\]|url\s*\(/i.test(clean)) return false;
    const { base, modifiers } = splitColorModifierChain(clean);
    if (/^\{\{\s*[a-z0-9_.:-]+(?:\|[^{}<>;]*)?\s*\}\}$/i.test(base)) return true;
    if (/^\{\s*var\.[a-z0-9_.:-]+(?:\|[^{}<>;]*)?\s*\}$/i.test(base)) return true;
    if (/^var:[a-z0-9_.:-]+(?:\|[^\s<>;]*)?$/i.test(base)) return true;
    if (/^@[a-z0-9_.-]{1,60}$/i.test(base)) return true;
    if (modifiers.length > 0 && parseCssColorRgba(base)) return true;
    return false;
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
    COLOR_MODIFIER_PRESETS,
    parseCssColorRgba,
    rgbaToHex,
    splitColorModifierChain,
    applyColorModifiers,
    isColorVarExpression,
    resolveSurfaceRgba,
    pickAutoContrastTextColor
};
