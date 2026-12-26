'use strict';

const { BORDER_STYLES, BORDER_ANIM_TYPES } = require('./border-catalog.cjs');
const { normalizeRowScope } = require('./display-source.cjs');
const { isColorVarExpression } = require('./color-contrast.cjs');

const VALID_BORDER_STYLES = new Set(Array.isArray(BORDER_STYLES) ? BORDER_STYLES : ['solid']);
const VALID_BORDER_ANIMS = new Set(Array.isArray(BORDER_ANIM_TYPES) ? BORDER_ANIM_TYPES : ['none']);

const clamp = (v, fb, min, max) => {
    const n = Number(v);
    return Number.isFinite(n) && v !== '' && v != null ? Math.max(min, Math.min(max, n)) : fb;
};
const txt = (v, fb = '', max = 240) => {
    const s = String(v ?? '').trim();
    return s ? s.slice(0, max) : fb;
};
const col = (v, fb) => {
    const s = String(v || '').trim();
    if (!s) return fb;
    if (s.toLowerCase() === 'transparent' || s.toLowerCase() === 'none') return 'transparent';
    if (/^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/i.test(s)) return s;
    if (isColorVarExpression(s)) return s;
    if (/^rgba?\(/i.test(s)) return s;
    return fb;
};
const pick = (v, list, fb) => (list.includes(v) ? v : fb);

function normalizeCommonStyle(src = {}, defaults = {}) {
    const d = {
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
        borderColor: '#38bdf855',
        borderWidth: 2,
        borderStyle: 'solid',
        borderGlow: { enabled: false, color: '#38bdf8', blur: 16, neon: false, inner: false },
        borderAnimation: { type: 'none', speed: 4, size: 35, color2: '#38bdf8', color3: '#818cf8', mode: 'spotlight', direction: 'cw' },
        radius: 12,
        blur: 10,
        shadow: 'soft',
        textShadow: 'none',
        padding: 16,
        ...defaults
    };
    const rawStyle = String(src.borderStyle || d.borderStyle).trim();
    const rawAnimType = String(typeof src.borderAnimation === 'string' ? src.borderAnimation : (src.borderAnimation?.type || d.borderAnimation.type)).trim();
    const glowIn = typeof src.borderGlow === 'boolean' ? { enabled: src.borderGlow } : (src.borderGlow || {});
    const animIn = typeof src.borderAnimation === 'object' && src.borderAnimation ? src.borderAnimation : {};
    return {
        fontFamily: txt(src.fontFamily, d.fontFamily, 120),
        fontWeight: pick(String(src.fontWeight ?? d.fontWeight), ['400', '500', '600', '700', '800', '900'], d.fontWeight),
        bgMode: pick(src.bgMode, ['transparent', 'solid', 'gradient'], d.bgMode),
        background: col(src.background, d.background),
        bgGradientTo: col(src.bgGradientTo, d.bgGradientTo),
        bgGradientType: pick(src.bgGradientType, ['linear', 'radial', 'conic'], d.bgGradientType),
        bgGradientAngle: Math.round(clamp(src.bgGradientAngle, d.bgGradientAngle, 0, 360)),
        bgGradientAnimate: src.bgGradientAnimate === true,
        surface: col(src.surface, d.surface),
        color: col(src.color, d.color),
        mutedColor: col(src.mutedColor, d.mutedColor),
        accent: col(src.accent, d.accent),
        accentSecondary: col(src.accentSecondary, d.accentSecondary),
        borderColor: col(src.borderColor, d.borderColor),
        borderWidth: Math.round(clamp(src.borderWidth, d.borderWidth, 0, 12)),
        borderStyle: VALID_BORDER_STYLES.has(rawStyle) ? rawStyle : d.borderStyle,
        borderGlow: {
            enabled: glowIn.enabled === true,
            color: col(glowIn.color, col(src.accent, d.accent)),
            blur: Math.round(clamp(glowIn.blur, 16, 0, 64)),
            neon: glowIn.neon === true,
            inner: glowIn.inner === true
        },
        borderAnimation: {
            type: VALID_BORDER_ANIMS.has(rawAnimType) ? rawAnimType : 'none',
            speed: clamp(animIn.speed, 4, 0.5, 20),
            size: Math.round(clamp(animIn.size, 35, 5, 100)),
            color2: col(animIn.color2, col(src.accent, d.accent)),
            color3: col(animIn.color3, col(src.accentSecondary, d.accentSecondary)),
            mode: pick(animIn.mode, ['spotlight', 'fill'], 'spotlight'),
            direction: pick(animIn.direction, ['cw', 'ccw'], 'cw')
        },
        radius: Math.round(clamp(src.radius, d.radius, 0, 48)),
        blur: Math.round(clamp(src.blur, d.blur, 0, 32)),
        shadow: pick(src.shadow, ['none', 'soft', 'crisp', 'glow'], d.shadow),
        textShadow: pick(src.textShadow, ['none', 'soft', 'crisp', 'strong'], d.textShadow),
        padding: Math.round(clamp(src.padding, d.padding, 0, 48))
    };
}

// ============================================================
// 1. BROADCAST LOWER-THIRD / CHYRON
// ============================================================
const LOWER_THIRD_PRESETS = {
    'sports-desk': {
        label: 'Sports Desk',
        layout: 'classic',
        accentBar: 'left',
        transition: 'slide-left',
        style: { background: '#0b1222f0', bgMode: 'gradient', bgGradientTo: '#162447f0', bgGradientAngle: 105, accent: '#ef4444', accentSecondary: '#f97316', color: '#f8fafc', mutedColor: '#cbd5e1', borderColor: '#ef444488', borderWidth: 2, radius: 6, fontFamily: "'Oswald', sans-serif", fontWeight: '400' }
    },
    'esports-hud': {
        label: 'Esports HUD',
        layout: 'split',
        accentBar: 'left',
        transition: 'wipe',
        style: { background: '#090d1af2', bgMode: 'solid', accent: '#22d3ee', accentSecondary: '#a855f7', color: '#f8fafc', mutedColor: '#94a3b8', borderColor: '#22d3ee99', borderWidth: 2, borderStyle: 'chamfer', radius: 4, fontFamily: "'Rajdhani', sans-serif", fontWeight: '400' }
    },
    'minimal-glass': {
        label: 'Minimal Glass',
        layout: 'stacked',
        accentBar: 'bottom',
        transition: 'slide-up',
        style: { background: '#0f172acc', bgMode: 'solid', accent: '#38bdf8', accentSecondary: '#818cf8', color: '#f8fafc', mutedColor: '#cbd5e1', borderColor: '#ffffff2e', borderWidth: 1, radius: 14, blur: 16, fontFamily: "'Inter', sans-serif", fontWeight: '400' }
    },
    'neon-cyber': {
        label: 'Neon Cyber',
        layout: 'ribbon',
        accentBar: 'left',
        transition: 'wipe',
        style: { background: '#0c0820ee', bgMode: 'gradient', bgGradientTo: '#240b36ee', bgGradientAngle: 120, accent: '#f43f5e', accentSecondary: '#22d3ee', color: '#ffffff', mutedColor: '#e2e8f0', borderColor: '#f43f5eaa', borderWidth: 2, borderStyle: 'neon-tube', borderGlow: { enabled: true, color: '#f43f5e', blur: 18, neon: true }, radius: 10, fontFamily: "'Orbitron', sans-serif", fontWeight: '400' }
    },
    newsroom: {
        label: 'Newsroom',
        layout: 'classic',
        accentBar: 'top',
        transition: 'slide-up',
        style: { background: '#111827f5', bgMode: 'solid', accent: '#f59e0b', accentSecondary: '#fbbf24', color: '#f9fafb', mutedColor: '#d1d5db', borderColor: '#f59e0b66', borderWidth: 1, radius: 4, fontFamily: "'Montserrat', sans-serif", fontWeight: '400' }
    },
    'text-only': {
        label: 'Pure White Text (Transparent)',
        layout: 'minimal-bar',
        accentBar: 'none',
        transition: 'fade',
        style: { bgMode: 'transparent', background: 'transparent', surface: 'transparent', color: '#ffffff', mutedColor: '#e2e8f0', accent: '#ffffff', accentSecondary: '#cbd5e1', borderColor: 'transparent', borderWidth: 0, borderStyle: 'solid', borderGlow: { enabled: false }, borderAnimation: { type: 'none' }, radius: 0, blur: 0, shadow: 'none', textShadow: 'crisp', padding: 8, fontFamily: "'Inter', sans-serif", fontWeight: '400' }
    }
};

function normalizeLowerThird(input = {}) {
    const src = input && typeof input === 'object' ? input : {};
    const cuesRaw = Array.isArray(src.cues) && src.cues.length
        ? src.cues
        : [
            { id: 'cue_1', headline: 'Breaking Topic Headline', kicker: 'LIVE DISCUSSION', tag: 'NOW', avatar: '', accent: '' },
            { id: 'cue_2', headline: 'Special Guest Spotlight', kicker: 'INTERVIEW · STUDIO A', tag: 'GUEST', avatar: '', accent: '' }
        ];
    const cues = cuesRaw.slice(0, 40).map((c, idx) => ({
        id: txt(c?.id, `cue_${idx + 1}`, 40),
        headline: txt(c?.headline, `Headline ${idx + 1}`, 160),
        kicker: txt(c?.kicker, '', 140),
        tag: txt(c?.tag, '', 32),
        avatar: txt(c?.avatar, '', 400),
        accent: c?.accent ? col(c.accent, '') : ''
    }));
    return {
        layout: pick(src.layout, ['classic', 'split', 'stacked', 'minimal-bar', 'ribbon'], 'classic'),
        align: pick(src.align, ['left', 'center', 'right'], 'left'),
        transition: pick(src.transition, ['slide-left', 'slide-up', 'wipe', 'fade', 'scale'], 'slide-left'),
        accentBar: pick(src.accentBar, ['left', 'bottom', 'top', 'none'], 'left'),
        autoHideSec: Math.round(clamp(src.autoHideSec, 0, 0, 300)),
        showAvatar: src.showAvatar !== false,
        showKicker: src.showKicker !== false,
        showTag: src.showTag !== false,
        uppercaseKicker: src.uppercaseKicker !== false,
        headlineSize: Math.round(clamp(src.headlineSize, 28, 14, 72)),
        kickerSize: Math.round(clamp(src.kickerSize, 14, 10, 36)),
        sourceMode: pick(src.sourceMode, ['cues', 'set', 'schedule'], 'cues'),
        scheduleRange: pick(src.scheduleRange, ['current', 'current-upcoming', 'all'], 'current-upcoming'),
        scheduleIncludeBreaks: src.scheduleIncludeBreaks === true,
        scheduleHeadlineField: txt(src.scheduleHeadlineField, 'schedule:standard:title', 1000),
        scheduleKickerField: src.scheduleKickerField === undefined ? 'schedule:standard:players' : txt(src.scheduleKickerField, '', 1000),
        scheduleTagField: txt(src.scheduleTagField, '', 1000),
        scheduleAvatarField: txt(src.scheduleAvatarField, '', 1000),
        setId: txt(src.setId, '', 80),
        rowScope: normalizeRowScope(src.rowScope, 'all'),
        headlineField: txt(src.headlineField, 'label', 60),
        kickerField: txt(src.kickerField, '', 60),
        tagField: txt(src.tagField, '', 60),
        avatarField: txt(src.avatarField, '', 60),
        cues,
        style: normalizeCommonStyle(src.style, { padding: 18, radius: 10 })
    };
}

// ============================================================
// 2. FEATURED QUOTE / CALLOUT CARD
// ============================================================
const QUOTE_CARD_PRESETS = {
    'editorial-dark': {
        label: 'Editorial Dark',
        layout: 'editorial',
        transition: 'fade',
        style: { background: '#0f172af2', bgMode: 'gradient', bgGradientTo: '#1e293bf2', bgGradientAngle: 145, accent: '#38bdf8', accentSecondary: '#818cf8', color: '#f8fafc', mutedColor: '#94a3b8', borderColor: '#38bdf844', borderWidth: 1, radius: 16, fontFamily: "'Georgia', serif", fontWeight: '400' }
    },
    'broadcast-callout': {
        label: 'Broadcast Callout',
        layout: 'callout',
        transition: 'slide-up',
        style: { background: '#111827f2', bgMode: 'solid', accent: '#f59e0b', accentSecondary: '#ef4444', color: '#ffffff', mutedColor: '#d1d5db', borderColor: '#f59e0b88', borderWidth: 2, radius: 8, fontFamily: "'Montserrat', sans-serif", fontWeight: '400' }
    },
    'minimal-glass': {
        label: 'Minimal Glass',
        layout: 'minimal',
        transition: 'fade',
        style: { background: '#0f172acc', bgMode: 'solid', accent: '#a855f7', accentSecondary: '#ec4899', color: '#f8fafc', mutedColor: '#cbd5e1', borderColor: '#ffffff2e', borderWidth: 1, radius: 20, blur: 18, fontFamily: "'Inter', sans-serif", fontWeight: '400' }
    },
    'neon-spotlight': {
        label: 'Neon Spotlight',
        layout: 'spotlight',
        transition: 'scale',
        style: { background: '#09091bf0', bgMode: 'gradient', bgGradientTo: '#1e1038f0', bgGradientAngle: 135, accent: '#22d3ee', accentSecondary: '#f43f5e', color: '#ffffff', mutedColor: '#cbd5e1', borderColor: '#22d3eeaa', borderWidth: 2, borderStyle: 'neon-tube', borderGlow: { enabled: true, color: '#22d3ee', blur: 18, neon: true }, radius: 14, fontFamily: "'Poppins', sans-serif", fontWeight: '400' }
    },
    'text-only': {
        label: 'Pure White Text (Transparent)',
        layout: 'minimal',
        transition: 'fade',
        showQuoteMark: false,
        style: { bgMode: 'transparent', background: 'transparent', surface: 'transparent', color: '#ffffff', mutedColor: '#e2e8f0', accent: '#ffffff', accentSecondary: '#cbd5e1', borderColor: 'transparent', borderWidth: 0, borderStyle: 'solid', borderGlow: { enabled: false }, borderAnimation: { type: 'none' }, radius: 0, blur: 0, shadow: 'none', textShadow: 'crisp', padding: 8, fontFamily: "'Inter', sans-serif", fontWeight: '400' }
    }
};

function normalizeQuoteCard(input = {}) {
    const src = input && typeof input === 'object' ? input : {};
    const cuesRaw = Array.isArray(src.cues)
        ? src.cues
        : [
            { id: 'q_1', quote: 'Great broadcasts feel effortless because every cue is ready before the moment happens.', author: 'Studio Desk', role: 'Producer Note', category: 'FEATURED TAKE', avatar: '' },
            { id: 'q_2', quote: 'What is the one boss fight that completely changed how you play action games?', author: '@viewer_question', role: 'Community Q&A', category: 'MAILBAG', avatar: '' }
        ];
    const cues = cuesRaw.slice(0, 40).map((c, idx) => ({
        id: txt(c?.id, `q_${idx + 1}`, 40),
        quote: txt(c?.quote, '', 500),
        author: txt(c?.author, '', 120),
        role: txt(c?.role, '', 120),
        category: txt(c?.category, '', 48),
        avatar: txt(c?.avatar, '', 400)
    }));
    return {
        layout: pick(src.layout, ['editorial', 'callout', 'spotlight', 'minimal'], 'editorial'),
        transition: pick(src.transition, ['fade', 'slide-up', 'wipe', 'scale'], 'fade'),
        showQuoteMark: src.showQuoteMark !== false,
        showAvatar: src.showAvatar !== false,
        showCategory: src.showCategory !== false,
        showRole: src.showRole !== false,
        quoteSize: Math.round(clamp(src.quoteSize, 24, 14, 56)),
        authorSize: Math.round(clamp(src.authorSize, 15, 10, 32)),
        sourceMode: pick(src.sourceMode, ['cues', 'set', 'schedule'], 'cues'),
        scheduleRange: pick(src.scheduleRange, ['current', 'current-upcoming', 'all'], 'current-upcoming'),
        scheduleIncludeBreaks: src.scheduleIncludeBreaks === true,
        scheduleQuoteField: txt(src.scheduleQuoteField, 'schedule:standard:title', 1000),
        scheduleAuthorField: src.scheduleAuthorField === undefined ? 'schedule:standard:players' : txt(src.scheduleAuthorField, '', 1000),
        scheduleRoleField: txt(src.scheduleRoleField, '', 1000),
        scheduleCategoryField: txt(src.scheduleCategoryField, '', 1000),
        scheduleAvatarField: txt(src.scheduleAvatarField, '', 1000),
        setId: txt(src.setId, '', 80),
        rowScope: normalizeRowScope(src.rowScope, 'all'),
        quoteField: txt(src.quoteField, 'label', 60),
        authorField: txt(src.authorField, '', 60),
        roleField: txt(src.roleField, '', 60),
        categoryField: txt(src.categoryField, '', 60),
        avatarField: txt(src.avatarField, '', 60),
        cues,
        style: normalizeCommonStyle(src.style, { padding: 22, radius: 16 })
    };
}

// ============================================================
// 3. MULTI-STATE BROADCAST BUG / STATUS PILL
// ============================================================
const STATUS_BUG_PRESETS = {
    'network-live': {
        label: 'Network Live',
        layout: 'pill',
        showDot: true,
        showClock: true,
        style: { background: '#0b1120eb', bgMode: 'solid', accent: '#ef4444', accentSecondary: '#f97316', color: '#f8fafc', mutedColor: '#94a3b8', borderColor: '#ffffff24', borderWidth: 1, radius: 999, fontFamily: "'Inter', sans-serif", fontWeight: '400' }
    },
    'esports-bug': {
        label: 'Esports Bug',
        layout: 'tag',
        showDot: true,
        showClock: false,
        style: { background: '#090d1af2', bgMode: 'solid', accent: '#22d3ee', accentSecondary: '#a855f7', color: '#ffffff', mutedColor: '#94a3b8', borderColor: '#22d3ee99', borderWidth: 2, borderStyle: 'chamfer', radius: 6, fontFamily: "'Rajdhani', sans-serif", fontWeight: '400' }
    },
    'minimal-glass': {
        label: 'Minimal Glass',
        layout: 'split-clock',
        showDot: true,
        showClock: true,
        style: { background: '#0f172acc', bgMode: 'solid', accent: '#22c55e', accentSecondary: '#38bdf8', color: '#f8fafc', mutedColor: '#cbd5e1', borderColor: '#ffffff2e', borderWidth: 1, radius: 12, blur: 16, fontFamily: "'Inter', sans-serif", fontWeight: '400' }
    },
    'neon-status': {
        label: 'Neon Status',
        layout: 'pill',
        showDot: true,
        showClock: false,
        style: { background: '#0e0a24f0', bgMode: 'gradient', bgGradientTo: '#240b36f0', accent: '#f43f5e', accentSecondary: '#38bdf8', color: '#ffffff', mutedColor: '#e2e8f0', borderColor: '#f43f5eaa', borderWidth: 2, borderStyle: 'neon-tube', borderGlow: { enabled: true, color: '#f43f5e', blur: 14, neon: true }, radius: 999, fontFamily: "'Orbitron', sans-serif", fontWeight: '400' }
    },
    'text-only': {
        label: 'Pure White Text (Transparent)',
        layout: 'compact',
        showDot: false,
        showClock: false,
        style: { bgMode: 'transparent', background: 'transparent', surface: 'transparent', color: '#ffffff', mutedColor: '#e2e8f0', accent: '#ffffff', accentSecondary: '#cbd5e1', borderColor: 'transparent', borderWidth: 0, borderStyle: 'solid', borderGlow: { enabled: false }, borderAnimation: { type: 'none' }, radius: 0, blur: 0, shadow: 'none', textShadow: 'crisp', padding: 4, fontFamily: "'Inter', sans-serif", fontWeight: '400' }
    }
};

function normalizeStatusBug(input = {}) {
    const src = input && typeof input === 'object' ? input : {};
    const statesRaw = Array.isArray(src.states) && src.states.length
        ? src.states
        : [
            { id: 'live', label: 'LIVE', sublabel: 'BROADCAST', color: '#ef4444', pulse: true },
            { id: 'no-spoilers', label: 'NO SPOILERS', sublabel: 'BLIND RUN', color: '#f59e0b', pulse: false },
            { id: 'recording', label: 'REC', sublabel: 'LOCAL TAPE', color: '#22c55e', pulse: true },
            { id: 'brb', label: 'INTERMISSION', sublabel: 'BACK SOON', color: '#818cf8', pulse: false }
        ];
    const states = statesRaw.slice(0, 24).map((st, idx) => ({
        id: txt(st?.id, `state_${idx + 1}`, 40),
        label: txt(st?.label, `STATE ${idx + 1}`, 48),
        sublabel: txt(st?.sublabel, '', 64),
        color: col(st?.color, '#ef4444'),
        pulse: st?.pulse !== false
    }));
    return {
        layout: pick(src.layout, ['pill', 'tag', 'split-clock', 'compact'], 'pill'),
        showDot: src.showDot !== false,
        showSublabel: src.showSublabel !== false,
        showClock: src.showClock === true,
        clockFormat: pick(src.clockFormat, ['12h', '24h', 'seconds'], '12h'),
        fontSize: Math.round(clamp(src.fontSize, 15, 10, 36)),
        sourceMode: pick(src.sourceMode, ['states', 'variable'], 'states'),
        variableName: txt(src.variableName, '', 80),
        states,
        style: normalizeCommonStyle(src.style, { padding: 10, radius: 999 })
    };
}

module.exports = {
    normalizeCommonStyle,
    LOWER_THIRD_PRESETS,
    normalizeLowerThird,
    QUOTE_CARD_PRESETS,
    normalizeQuoteCard,
    STATUS_BUG_PRESETS,
    normalizeStatusBug
};
