'use strict';

const THEME_OVERRIDE_KEYS = [
    'fontFamily',
    'fontWeight',
    'background',
    'surface',
    'color',
    'mutedColor',
    'accent',
    'accentSecondary',
    'borderColor',
    'borderWidth',
    'radius',
    'shadow',
    'blur'
];

const SHADOW_MODES = ['none', 'soft', 'crisp', 'glow'];

const DEFAULT_DISPLAY_THEME = {
    id: '',
    name: 'Broadcast Theme',
    description: '',
    fontFamily: "'Inter', sans-serif",
    fontWeight: '700',
    background: '#0f172ae6',
    surface: '#182338cc',
    color: '#f8fafc',
    mutedColor: '#94a3b8',
    accent: '#38bdf8',
    accentSecondary: '#818cf8',
    borderColor: '#ffffff24',
    borderWidth: 1,
    radius: 12,
    shadow: 'soft',
    blur: 10
};

const key = value => String(value || '').replace(/[^a-z0-9_-]/gi, '_').slice(0, 60);
const text = (value, limit = 80) => String(value ?? '').trim().slice(0, limit);
const num = (value, fallback, min, max) => (Number.isFinite(Number(value)) && value !== '' && value != null
    ? Math.max(min, Math.min(max, Number(value)))
    : fallback);
const hexColor = (value, fallback) => (/^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/i.test(String(value || '').trim())
    ? String(value).trim()
    : fallback);

function normalizeDisplayTheme(input = {}, id = input.id) {
    const src = input && typeof input === 'object' ? input : {};
    const weight = String(src.fontWeight ?? DEFAULT_DISPLAY_THEME.fontWeight).trim();
    return {
        id: key(id || src.id),
        name: text(src.name, 80) || DEFAULT_DISPLAY_THEME.name,
        description: text(src.description, 160),
        fontFamily: text(src.fontFamily, 120).replace(/[;{}<>]/g, '') || DEFAULT_DISPLAY_THEME.fontFamily,
        fontWeight: ['400', '500', '600', '700', '800', '900'].includes(weight) ? weight : DEFAULT_DISPLAY_THEME.fontWeight,
        background: hexColor(src.background, DEFAULT_DISPLAY_THEME.background),
        surface: hexColor(src.surface, DEFAULT_DISPLAY_THEME.surface),
        color: hexColor(src.color, DEFAULT_DISPLAY_THEME.color),
        mutedColor: hexColor(src.mutedColor, DEFAULT_DISPLAY_THEME.mutedColor),
        accent: hexColor(src.accent, DEFAULT_DISPLAY_THEME.accent),
        accentSecondary: hexColor(src.accentSecondary, DEFAULT_DISPLAY_THEME.accentSecondary),
        borderColor: hexColor(src.borderColor, DEFAULT_DISPLAY_THEME.borderColor),
        borderWidth: Math.round(num(src.borderWidth, DEFAULT_DISPLAY_THEME.borderWidth, 0, 12)),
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
    if (mode === 'glow') return `0 0 22px ${accent.slice(0, 7)}66, 0 8px 22px rgba(0, 0, 0, 0.45)`;
    return '0 8px 24px rgba(0, 0, 0, 0.35)';
}

/**
 * Applies a live-linked Shared Display Theme onto a Display Library definition,
 * preserving any keys listed in `display.themeOverrides`.
 * Returns a fresh cloned display object (never mutates the input).
 */
function applyDisplayTheme(display, theme) {
    if (!display || !theme) return display;
    const out = cloneJson(display);
    const overrides = new Set(normalizeThemeOverrides(out.themeOverrides));
    const allow = k => !overrides.has(k);
    const t = normalizeDisplayTheme(theme, theme.id);
    const kind = out.kind || 'inventory';

    if (kind === 'inventory') {
        const s = out.style || (out.style = {});
        if (allow('background')) s.background = t.background;
        if (allow('surface')) s.cellBackground = t.surface;
        if (allow('color')) s.color = t.color;
        if (allow('borderColor')) s.borderColor = t.borderColor;
        if (allow('borderWidth')) s.borderWidth = t.borderWidth;
        if (allow('radius')) s.radius = t.radius;
        if (allow('fontFamily')) s.fontFamily = t.fontFamily;
        return out;
    }

    if (kind === 'table' && out.table) {
        const tb = out.table;
        if (allow('fontFamily')) tb.fontFamily = t.fontFamily;
        if (allow('background')) tb.background = t.background;
        if (allow('surface')) tb.rowBackground = t.surface;
        if (allow('color')) tb.color = t.color;
        if (allow('mutedColor')) tb.headerColor = t.mutedColor;
        if (allow('accent')) tb.accentColor = t.accent;
        if (allow('borderColor')) tb.borderColor = t.borderColor;
        if (allow('borderWidth')) tb.borderWidth = t.borderWidth;
        if (allow('radius')) tb.radius = t.radius;
        return out;
    }

    if (kind === 'badge' && out.badge) {
        const b = out.badge;
        const card = b.card || (b.card = {});
        if (allow('background')) card.background = t.background;
        if (allow('borderColor')) card.borderColor = t.borderColor;
        if (allow('borderWidth')) card.borderWidth = t.borderWidth;
        if (allow('radius')) card.radius = t.radius;
        if (allow('blur')) card.blur = t.blur;
        if (allow('color')) b.color = t.color;
        if (allow('accent')) b.accentColor = t.accent;
        if (allow('fontFamily')) b.fontFamily = t.fontFamily;
        return out;
    }

    if (kind === 'counter' && out.counter) {
        const c = out.counter;
        if (allow('fontFamily')) c.fontFamily = t.fontFamily;
        if (allow('fontWeight')) c.fontWeight = t.fontWeight;
        if (allow('background')) c.background = t.background;
        if (allow('surface')) c.inactiveColor = t.surface;
        if (allow('color')) c.textColor = t.color;
        if (allow('accent')) c.accentColor = t.accent;
        if (allow('borderColor')) c.borderColor = t.borderColor;
        if (allow('borderWidth')) c.borderWidth = t.borderWidth;
        if (allow('radius')) c.radius = t.radius;
        return out;
    }

    if (kind === 'meter' && out.meter) {
        const m = out.meter;
        if (allow('fontFamily')) m.fontFamily = t.fontFamily;
        if (allow('fontWeight')) m.fontWeight = t.fontWeight;
        if (allow('background')) m.background = t.background;
        if (allow('surface')) m.trackColor = t.surface;
        if (allow('color')) m.textColor = t.color;
        if (allow('accent')) m.fillColor = t.accent;
        if (allow('accentSecondary')) m.fillColorEnd = t.accentSecondary;
        if (allow('borderColor')) m.borderColor = t.borderColor;
        if (allow('borderWidth')) m.borderWidth = t.borderWidth;
        if (allow('radius')) m.radius = t.radius;
        return out;
    }

    if (kind === 'ticker' && out.ticker) {
        const tk = out.ticker;
        if (allow('fontFamily')) tk.fontFamily = t.fontFamily;
        if (allow('fontWeight')) tk.fontWeight = t.fontWeight;
        if (allow('background')) tk.background = t.background;
        if (allow('color')) tk.textColor = t.color;
        if (allow('accent')) tk.accentColor = t.accent;
        if (allow('borderColor')) tk.borderColor = t.borderColor;
        if (allow('borderWidth')) tk.borderWidth = t.borderWidth;
        if (allow('radius')) tk.radius = t.radius;
        return out;
    }

    if (kind === 'bingo' && out.bingo) {
        const bg = out.bingo;
        if (allow('fontFamily')) bg.fontFamily = t.fontFamily;
        if (allow('background')) bg.background = t.background;
        if (allow('surface')) bg.cellBackground = t.surface;
        if (allow('color')) bg.textColor = t.color;
        if (allow('accent')) bg.stampColor = t.accent;
        if (allow('accentSecondary')) bg.bingoColor = t.accentSecondary;
        if (allow('borderColor')) bg.borderColor = t.borderColor;
        if (allow('borderWidth')) bg.borderWidth = t.borderWidth;
        if (allow('radius')) bg.radius = t.radius;
        return out;
    }

    if (kind === 'checklist' && out.checklist) {
        const cl = out.checklist;
        if (allow('fontFamily')) cl.fontFamily = t.fontFamily;
        if (allow('background')) cl.background = t.background;
        if (allow('surface')) cl.itemBackground = t.surface;
        if (allow('color')) cl.textColor = t.color;
        if (allow('mutedColor')) cl.doneTextColor = t.mutedColor;
        if (allow('accent')) cl.accentColor = t.accent;
        if (allow('borderColor')) cl.borderColor = t.borderColor;
        if (allow('borderWidth')) cl.borderWidth = t.borderWidth;
        if (allow('radius')) cl.radius = t.radius;
        return out;
    }

    if (kind === 'carousel' && out.carousel) {
        const cr = out.carousel;
        if (allow('fontFamily')) cr.fontFamily = t.fontFamily;
        if (allow('background')) cr.background = t.background;
        if (allow('surface')) cr.cardBackground = t.surface;
        if (allow('color')) cr.textColor = t.color;
        if (allow('mutedColor')) cr.subtitleColor = t.mutedColor;
        if (allow('accent')) cr.accentColor = t.accent;
        if (allow('borderColor')) cr.borderColor = t.borderColor;
        if (allow('borderWidth')) cr.borderWidth = t.borderWidth;
        if (allow('radius')) cr.radius = t.radius;
        if (allow('shadow')) cr.cardShadow = t.shadow;
        if (allow('blur')) cr.backdropBlur = t.blur;
        return out;
    }

    if (kind === 'countdown' && out.countdown) {
        const cd = out.countdown;
        if (allow('fontFamily')) cd.fontFamily = t.fontFamily;
        if (allow('fontWeight')) cd.fontWeight = t.fontWeight;
        if (allow('background')) cd.bgColor = t.background;
        if (allow('color')) cd.textColor = t.color;
        if (allow('accent')) cd.accentColor = t.accent;
        if (allow('borderColor')) cd.borderColor = t.borderColor;
        if (allow('borderWidth')) cd.borderWidth = t.borderWidth;
        if (allow('radius')) cd.borderRadius = t.radius;
        if (allow('shadow')) cd.textShadow = t.shadow;
        return out;
    }

    if (kind === 'speaker-badge' && out.speakerBadge) {
        const sb = out.speakerBadge;
        const st = sb.style || (sb.style = {});
        const fx = sb.effects || (sb.effects = {});
        if (allow('fontFamily')) st.fontFamily = t.fontFamily;
        if (allow('fontWeight')) st.fontWeight = t.fontWeight;
        if (allow('background')) st.background = t.background;
        if (allow('color')) st.color = t.color;
        if (allow('borderColor')) st.borderColor = t.borderColor;
        if (allow('borderWidth')) st.borderWidth = t.borderWidth;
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

    return out;
}

module.exports = {
    THEME_OVERRIDE_KEYS,
    SHADOW_MODES,
    DEFAULT_DISPLAY_THEME,
    normalizeDisplayTheme,
    normalizeThemeOverrides,
    applyDisplayTheme
};
