'use strict';

const borderCatalog = require('./border-catalog.cjs');
const { isColorVarExpression } = require('./color-contrast.cjs');

const THEME_OVERRIDE_KEYS = [
    'fontFamily',
    'fontWeight',
    'bgMode',
    'background',
    'bgGradientTo',
    'bgGradientType',
    'bgGradientAngle',
    'bgGradientAnimate',
    'surface',
    'color',
    'mutedColor',
    'accent',
    'accentSecondary',
    'borderColor',
    'borderWidth',
    'borderStyle',
    'borderGlow',
    'borderAnimation',
    'radius',
    'shadow',
    'blur'
];

const SHADOW_MODES = ['none', 'soft', 'crisp', 'glow'];
const BG_MODES = ['transparent', 'solid', 'gradient'];
const GRADIENT_TYPES = ['linear', 'radial', 'conic'];
const VALID_BORDER_STYLES = new Set(
    (Array.isArray(borderCatalog.BORDER_STYLES) ? borderCatalog.BORDER_STYLES : []).map(s => (typeof s === 'string' ? s : s?.id)).filter(Boolean)
);
const VALID_BORDER_ANIMS = new Set(
    (Array.isArray(borderCatalog.BORDER_ANIM_TYPES) ? borderCatalog.BORDER_ANIM_TYPES : []).map(a => (typeof a === 'string' ? a : a?.id)).filter(Boolean)
);

const DEFAULT_DISPLAY_THEME = {
    id: '',
    name: 'Broadcast Theme',
    description: '',
    fontFamily: "'Inter', sans-serif",
    fontWeight: '400',
    bgMode: 'solid',
    background: '#0f172ae6',
    bgGradientTo: '#1e1b4be6',
    bgGradientType: 'linear',
    bgGradientAngle: 135,
    bgGradientAnimate: false,
    surface: '#182338cc',
    color: '#f8fafc',
    mutedColor: '#94a3b8',
    accent: '#38bdf8',
    accentSecondary: '#818cf8',
    borderColor: '#ffffff24',
    borderWidth: 1,
    borderStyle: 'solid',
    borderGlow: false,
    borderAnimation: 'none',
    radius: 12,
    shadow: 'soft',
    blur: 10
};

const key = value => String(value || '').replace(/[^a-z0-9_-]/gi, '_').slice(0, 60);
const text = (value, limit = 80) => String(value ?? '').trim().slice(0, limit);
const num = (value, fallback, min, max) => (Number.isFinite(Number(value)) && value !== '' && value != null
    ? Math.max(min, Math.min(max, Number(value)))
    : fallback);
const isVarToken = value => isColorVarExpression(value);
const colorOrToken = (value, fallback) => {
    const clean = String(value || '').trim();
    if (clean.toLowerCase() === 'transparent' || clean.toLowerCase() === 'none') return 'transparent';
    if (/^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/i.test(clean) || isVarToken(clean)) return clean;
    return fallback;
};

function normalizeDisplayTheme(input = {}, id = input.id) {
    const src = input && typeof input === 'object' ? input : {};
    const weight = String(src.fontWeight ?? DEFAULT_DISPLAY_THEME.fontWeight).trim();
    const rawStyle = String(src.borderStyle || DEFAULT_DISPLAY_THEME.borderStyle).trim();
    const rawAnim = String(src.borderAnimation || DEFAULT_DISPLAY_THEME.borderAnimation).trim();
    return {
        id: key(id || src.id),
        name: text(src.name, 80) || DEFAULT_DISPLAY_THEME.name,
        description: text(src.description, 160),
        fontFamily: text(src.fontFamily, 140).replace(/[;<>]/g, '') || DEFAULT_DISPLAY_THEME.fontFamily,
        fontWeight: ['400', '500', '600', '700', '800', '900'].includes(weight) ? weight : DEFAULT_DISPLAY_THEME.fontWeight,
        bgMode: BG_MODES.includes(src.bgMode) ? src.bgMode : DEFAULT_DISPLAY_THEME.bgMode,
        background: colorOrToken(src.background, DEFAULT_DISPLAY_THEME.background),
        bgGradientTo: colorOrToken(src.bgGradientTo, DEFAULT_DISPLAY_THEME.bgGradientTo),
        bgGradientType: GRADIENT_TYPES.includes(src.bgGradientType) ? src.bgGradientType : DEFAULT_DISPLAY_THEME.bgGradientType,
        bgGradientAngle: Math.round(num(src.bgGradientAngle, DEFAULT_DISPLAY_THEME.bgGradientAngle, 0, 360)),
        bgGradientAnimate: src.bgGradientAnimate === true,
        surface: colorOrToken(src.surface, DEFAULT_DISPLAY_THEME.surface),
        color: colorOrToken(src.color, DEFAULT_DISPLAY_THEME.color),
        mutedColor: colorOrToken(src.mutedColor, DEFAULT_DISPLAY_THEME.mutedColor),
        accent: colorOrToken(src.accent, DEFAULT_DISPLAY_THEME.accent),
        accentSecondary: colorOrToken(src.accentSecondary, DEFAULT_DISPLAY_THEME.accentSecondary),
        borderColor: colorOrToken(src.borderColor, DEFAULT_DISPLAY_THEME.borderColor),
        borderWidth: Math.round(num(src.borderWidth, DEFAULT_DISPLAY_THEME.borderWidth, 0, 12)),
        borderStyle: (!VALID_BORDER_STYLES.size || VALID_BORDER_STYLES.has(rawStyle)) ? rawStyle : DEFAULT_DISPLAY_THEME.borderStyle,
        borderGlow: src.borderGlow === true,
        borderAnimation: (!VALID_BORDER_ANIMS.size || VALID_BORDER_ANIMS.has(rawAnim)) ? rawAnim : DEFAULT_DISPLAY_THEME.borderAnimation,
        radius: Math.round(num(src.radius, DEFAULT_DISPLAY_THEME.radius, 0, 48)),
        shadow: SHADOW_MODES.includes(src.shadow) ? src.shadow : DEFAULT_DISPLAY_THEME.shadow,
        blur: Math.round(num(src.blur, DEFAULT_DISPLAY_THEME.blur, 0, 32))
    };
}

function normalizeThemeOverrides(raw) {
    if (!Array.isArray(raw)) return [];
    const allowed = new Set(THEME_OVERRIDE_KEYS);
    return [...new Set(raw.map(k => String(k || '').trim()).filter(k => allowed.has(k)))];
}

function cloneJson(value) {
    return JSON.parse(JSON.stringify(value));
}

function shadowCssForMode(mode, accent) {
    if (mode === 'none') return 'none';
    if (mode === 'crisp') return '0 6px 0 rgba(0, 0, 0, 0.42)';
    if (mode === 'glow') return `0 0 22px color-mix(in srgb, ${accent || '#38bdf8'} 40%, transparent), 0 8px 22px rgba(0, 0, 0, 0.45)`;
    return '0 8px 24px rgba(0, 0, 0, 0.35)';
}

/**
 * Applies a live-linked Shared Display Theme to Display Library kinds,
 * preserving any keys listed in `display.themeOverrides`.
 */
function applyDisplayTheme(display, theme) {
    if (!display || !theme) return display;
    const out = cloneJson(display);
    const overrides = new Set(normalizeThemeOverrides(out.themeOverrides));
    const allow = k => !overrides.has(k);
    const t = normalizeDisplayTheme(theme, theme.id);
    const kind = out.kind || 'inventory';
    const isGrad = t.bgMode === 'gradient';
    const themeBackground = allow('bgMode') && t.bgMode === 'transparent' ? 'transparent' : t.background;
    const borderGlowObj = { enabled: t.borderGlow, color: t.accent, blur: 16, neon: t.borderStyle === 'neon-tube', inner: false };
    const borderAnimObj = { type: t.borderAnimation, speed: 4, size: 35, color2: t.accent, color3: t.accentSecondary, mode: 'spotlight', direction: 'cw' };
    const applyBorderFx = target => {
        if (allow('borderStyle')) target.borderStyle = t.borderStyle;
        if (allow('borderGlow')) target.borderGlow = { ...borderGlowObj };
        if (allow('borderAnimation')) target.borderAnimation = { ...borderAnimObj };
    };
    const applyLegacySurface = target => {
        for (const key of ['bgMode', 'bgGradientTo', 'bgGradientType', 'bgGradientAngle', 'bgGradientAnimate', 'fontWeight', 'blur', 'shadow', 'accent']) {
            if (allow(key)) target[key] = t[key];
        }
    };
    const applyGradient = target => {
        const gradient = { ...(target.gradient || {}) };
        if (allow('bgMode')) gradient.enabled = isGrad;
        if (allow('background')) gradient.from = t.background;
        if (allow('bgGradientTo')) gradient.to = t.bgGradientTo;
        if (allow('bgGradientType')) gradient.type = t.bgGradientType;
        if (allow('bgGradientAngle')) gradient.angle = t.bgGradientAngle;
        if (allow('bgGradientAnimate')) gradient.animate = t.bgGradientAnimate;
        if (Array.isArray(gradient.colors) && gradient.colors.length >= 2) {
            gradient.colors = [...gradient.colors];
            if (allow('background')) gradient.colors[0] = t.background;
            if (allow('bgGradientTo')) gradient.colors[gradient.colors.length - 1] = t.bgGradientTo;
        }
        target.gradient = gradient;
    };

    if (kind === 'inventory' || kind === 'table') {
        const s = out.style || (out.style = {});
        if (allow('bgMode')) s.bgMode = t.bgMode;
        if (allow('background')) s.background = t.background;
        if (allow('bgGradientTo')) s.bgGradientTo = t.bgGradientTo;
        if (allow('bgGradientType')) s.bgGradientType = t.bgGradientType;
        if (allow('bgGradientAngle')) s.bgGradientAngle = t.bgGradientAngle;
        if (allow('bgGradientAnimate')) s.bgGradientAnimate = t.bgGradientAnimate;
        if (allow('surface')) s.cellBackground = t.surface;
        if (allow('color')) s.color = t.color;
        if (allow('accent')) s.accent = t.accent;
        if (allow('borderColor')) s.borderColor = t.borderColor;
        if (allow('borderWidth')) s.borderWidth = t.borderWidth;
        applyBorderFx(s);
        if (allow('radius')) s.radius = t.radius;
        if (allow('fontFamily')) s.fontFamily = t.fontFamily;
        if (allow('fontWeight')) s.fontWeight = t.fontWeight;
        if (allow('blur')) s.blur = t.blur;
        if (allow('shadow')) s.shadow = t.shadow;
        if (kind === 'table' && out.table && allow('surface')) {
            out.table.alternateColor = t.surface;
        }
        return out;
    }

    if (kind === 'badge' && out.badge) {
        const st = out.badge.style || (out.badge.style = {});
        if (allow('background')) st.background = themeBackground;
        applyGradient(st);
        if (allow('color')) st.color = t.color;
        if (allow('fontFamily')) st.fontFamily = t.fontFamily;
        if (allow('fontWeight')) st.fontWeight = t.fontWeight;
        if (allow('borderColor')) st.borderColor = t.borderColor;
        if (allow('borderWidth')) st.borderWidth = t.borderWidth;
        applyBorderFx(st);
        if (allow('radius')) st.borderRadius = t.radius;
        if (allow('blur')) st.blur = t.blur;
        if (allow('textShadow') && t.textShadow) {
            st.textShadow = t.textShadow === 'none'
                ? { blur: 0, x: 0, y: 2, color: 'rgba(0,0,0,0.7)' }
                : t.textShadow === 'crisp'
                    ? { blur: 2, x: 2, y: 2, color: 'rgba(0,0,0,0.92)' }
                    : t.textShadow === 'strong'
                        ? { blur: 10, x: 0, y: 3, color: 'rgba(0,0,0,0.9)' }
                        : { blur: 6, x: 0, y: 2, color: 'rgba(0,0,0,0.72)' };
        }
        return out;
    }

    if (kind === 'counter' && out.counter) {
        const c = out.counter;
        applyLegacySurface(c);
        if (allow('fontFamily')) c.fontFamily = t.fontFamily;
        if (allow('background')) c.rowBackground = t.background;
        if (allow('surface')) c.emptyColor = t.surface;
        if (allow('color')) c.labelColor = t.color;
        if (allow('mutedColor')) c.readoutColor = t.mutedColor;
        if (allow('accent')) c.filledColor = t.accent;
        if (allow('accentSecondary')) c.capReachedColor = t.accentSecondary;
        if (allow('borderColor')) {
            c.rowBorderColor = t.borderColor;
            c.outlineColor = t.borderColor;
        }
        if (allow('borderWidth')) c.rowBorderWidth = t.borderWidth;
        applyBorderFx(c);
        if (allow('radius')) c.rowRadius = t.radius;
        return out;
    }

    if (kind === 'meter' && out.meter) {
        const m = out.meter;
        applyLegacySurface(m);
        if (allow('fontFamily')) m.fontFamily = t.fontFamily;
        if (allow('background')) m.rowBackground = t.background;
        if (allow('surface')) m.trackColor = t.surface;
        if (allow('color')) m.labelColor = t.color;
        if (allow('mutedColor')) m.readoutColor = t.mutedColor;
        if (allow('accent')) m.fillColor = t.accent;
        if (allow('accentSecondary')) m.trailColor = t.accentSecondary;
        if (allow('borderColor')) m.rowBorderColor = t.borderColor;
        if (allow('borderWidth')) m.rowBorderWidth = t.borderWidth;
        applyBorderFx(m);
        if (allow('radius')) m.rowRadius = t.radius;
        return out;
    }

    if (kind === 'ticker' && out.ticker) {
        const tk = out.ticker;
        applyLegacySurface(tk);
        if (allow('fontFamily')) tk.fontFamily = t.fontFamily;
        if (allow('background')) tk.background = t.background;
        if (allow('color')) tk.textColor = t.color;
        if (allow('accent')) {
            tk.accentColor = t.accent;
            tk.badgeBackground = t.accent;
        }
        if (allow('borderColor')) tk.borderColor = t.borderColor;
        if (allow('borderWidth')) tk.borderWidth = t.borderWidth;
        applyBorderFx(tk);
        if (allow('radius')) tk.radius = t.radius;
        return out;
    }

    if (kind === 'bingo' && out.bingo) {
        const bg = out.bingo;
        applyLegacySurface(bg);
        if (allow('fontFamily')) bg.fontFamily = t.fontFamily;
        if (allow('background')) {
            bg.boardBackground = t.background;
            bg.headerBackground = themeBackground;
        }
        if (allow('surface')) bg.cellBackground = t.surface;
        if (allow('color')) {
            bg.textColor = t.color;
            bg.headerTextColor = t.color;
        }
        if (allow('accent')) bg.stampColor = t.accent;
        if (allow('accentSecondary')) bg.bingoColor = t.accentSecondary;
        if (allow('borderColor')) bg.borderColor = t.borderColor;
        if (allow('borderWidth')) bg.borderWidth = Math.min(6, t.borderWidth);
        applyBorderFx(bg);
        if (allow('radius')) bg.radius = Math.min(32, t.radius);
        return out;
    }

    if (kind === 'checklist' && out.checklist) {
        const cl = out.checklist;
        applyLegacySurface(cl);
        if (allow('fontFamily')) cl.fontFamily = t.fontFamily;
        if (allow('background')) cl.background = t.background;
        if (allow('surface')) cl.itemBackground = t.surface;
        if (allow('color')) cl.textColor = t.color;
        if (allow('mutedColor')) cl.doneTextColor = t.mutedColor;
        if (allow('accent')) cl.accentColor = t.accent;
        if (allow('accentSecondary')) cl.doneColor = t.accentSecondary;
        if (allow('borderColor')) cl.borderColor = t.borderColor;
        if (allow('borderWidth')) cl.borderWidth = t.borderWidth;
        applyBorderFx(cl);
        if (allow('radius')) cl.radius = t.radius;
        return out;
    }

    if (kind === 'carousel' && out.carousel) {
        const cr = out.carousel;
        if (allow('fontFamily')) cr.fontFamily = t.fontFamily;
        if (allow('fontWeight')) cr.titleWeight = Number(t.fontWeight) || 400;
        if (allow('background')) cr.background = themeBackground;
        if (allow('bgMode')) {
            if (!isGrad) cr.backgroundEnd = '';
            else if (allow('bgGradientTo')) cr.backgroundEnd = t.bgGradientTo;
        }
        if (allow('bgGradientAngle')) cr.gradientAngle = t.bgGradientAngle;
        applyGradient(cr);
        if (allow('color')) cr.titleColor = t.color;
        if (allow('mutedColor')) cr.subtitleColor = t.mutedColor;
        if (allow('accent')) {
            cr.accentColor = t.accent;
            cr.badgeBackground = t.accent;
            cr.dotActiveColor = t.accent;
        }
        if (allow('borderColor')) cr.borderColor = t.borderColor;
        if (allow('borderWidth')) cr.borderWidth = t.borderWidth;
        applyBorderFx(cr);
        if (allow('radius')) cr.radius = t.radius;
        if (allow('shadow')) cr.cardShadow = t.shadow;
        if (allow('blur')) cr.backdropBlur = t.blur;
        return out;
    }

    if (kind === 'countdown' && out.countdown) {
        const st = out.countdown.style || (out.countdown.style = {});
        if (allow('fontFamily')) st.fontFamily = t.fontFamily;
        if (allow('fontWeight')) st.fontWeight = t.fontWeight;
        if (allow('bgMode')) st.bgMode = t.bgMode;
        if (allow('background')) st.bgColor = themeBackground;
        if (allow('bgGradientType')) st.bgGradientType = t.bgGradientType;
        if (allow('bgGradientAngle')) st.bgGradientAngle = t.bgGradientAngle;
        const gradientColors = Array.isArray(st.bgGradientColors) ? [...st.bgGradientColors] : [t.background, t.bgGradientTo];
        if (allow('background')) gradientColors[0] = t.background;
        if (allow('bgGradientTo')) gradientColors[gradientColors.length - 1] = t.bgGradientTo;
        st.bgGradientColors = gradientColors;
        if (allow('bgGradientAnimate')) st.bgGradientAnimate = t.bgGradientAnimate;
        if (allow('blur')) {
            st.backdropBlur = t.blur;
            st.blurOnSurface = true;
        }
        if (allow('color')) st.textColor = t.color;
        if (allow('borderColor')) st.borderColor = t.borderColor;
        if (allow('borderWidth')) st.borderWidth = t.borderWidth;
        applyBorderFx(st);
        if (allow('radius')) st.borderRadius = t.radius;
        if (allow('shadow')) st.shadow = { none: 'none', soft: 'subtle', crisp: 'crisp', glow: 'neon' }[t.shadow];
        return out;
    }

    if (kind === 'speaker-badge' && out.speakerBadge) {
        const sb = out.speakerBadge;
        const st = sb.style || (sb.style = {});
        const fx = sb.effects || (sb.effects = {});
        if (allow('fontFamily')) st.fontFamily = t.fontFamily;
        if (allow('fontWeight')) st.fontWeight = t.fontWeight;
        if (allow('background')) st.background = themeBackground;
        applyGradient(st);
        if (allow('color')) st.color = t.color;
        if (allow('borderColor')) st.borderColor = t.borderColor;
        if (allow('borderWidth')) st.borderWidth = t.borderWidth;
        applyBorderFx(st);
        if (allow('radius')) st.borderRadius = t.radius;
        if (allow('blur')) st.blur = t.blur;
        if (allow('shadow')) st.shadow = shadowCssForMode(t.shadow, t.accent);
        if (allow('accent')) {
            fx.activeColor = t.accent;
            fx.barColor = t.accent;
        }
        if (allow('accentSecondary')) {
            fx.statusColor = t.accentSecondary;
        }
        return out;
    }

    const COMMON_STYLE_MAP = {
        'lower-third': 'lowerThird',
        'quote-card': 'quoteCard',
        'status-bug': 'statusBug',
        leaderboard: 'leaderboard',
        'score-bug': 'scoreBug',
        'kpi-strip': 'kpiStrip',
        splits: 'splits',
        timeline: 'timeline',
        comparison: 'comparison',
        clock: 'clock'
    };
    const commonProp = COMMON_STYLE_MAP[kind];
    if (commonProp && out[commonProp]) {
        const st = out[commonProp].style || (out[commonProp].style = {});
        if (allow('fontFamily')) st.fontFamily = t.fontFamily;
        if (allow('fontWeight')) st.fontWeight = t.fontWeight;
        if (allow('bgMode')) st.bgMode = t.bgMode;
        if (allow('background')) st.background = t.background;
        if (allow('bgGradientTo')) st.bgGradientTo = t.bgGradientTo;
        if (allow('bgGradientType')) st.bgGradientType = t.bgGradientType;
        if (allow('bgGradientAngle')) st.bgGradientAngle = t.bgGradientAngle;
        if (allow('bgGradientAnimate')) st.bgGradientAnimate = t.bgGradientAnimate;
        if (allow('surface')) st.surface = t.surface;
        if (allow('color')) st.color = t.color;
        if (allow('mutedColor')) st.mutedColor = t.mutedColor;
        if (allow('accent')) st.accent = t.accent;
        if (allow('accentSecondary')) st.accentSecondary = t.accentSecondary;
        if (allow('borderColor')) st.borderColor = t.borderColor;
        if (allow('borderWidth')) st.borderWidth = t.borderWidth;
        applyBorderFx(st);
        if (allow('radius')) st.radius = t.radius;
        if (allow('blur')) st.blur = t.blur;
        if (allow('shadow')) st.shadow = t.shadow;
        return out;
    }

    return out;
}

module.exports = {
    THEME_OVERRIDE_KEYS,
    SHADOW_MODES,
    BG_MODES,
    GRADIENT_TYPES,
    DEFAULT_DISPLAY_THEME,
    normalizeDisplayTheme,
    normalizeThemeOverrides,
    applyDisplayTheme
};
