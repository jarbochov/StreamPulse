'use strict';

const audioEditing = require('./credit-suite-audio.cjs');
const variableEditing = require('./credit-suite-variables.cjs');
const { normalizeNumberAnim } = require('./number-anim.cjs');
const composite = require('./credit-suite-composite.cjs');
const textEffects = require('./credit-suite-text-effects.cjs');
const presentationMode = require('./credit-suite-presentation.cjs');
const presentationMigration = require('./presentation-migration.cjs');

/**
 * StreamPulse Credit Suite — Shared Deterministic Timeline, Auto-Reflow & Normalization Engine
 * Used identically by Node backend (server/services/credit-suite.js),
 * Live OBS Overlay (public/overlays/credit-suite.html),
 * and Credit Suite Studio (public/tools/credit-suite.html).
 */

const CANVAS_PRESETS = Object.freeze([
    { id: '1080p', label: '1080p HD (16:9)', width: 1920, height: 1080 },
    { id: '4k', label: '4K UHD (16:9)', width: 3840, height: 2160 },
    { id: '720p', label: '720p HD (16:9)', width: 1280, height: 720 },
    { id: 'vertical', label: 'Vertical (9:16)', width: 1080, height: 1920 },
    { id: 'cinemascope', label: 'CinemaScope (2.39:1)', width: 1920, height: 804 },
    { id: 'square', label: 'Square (1:1)', width: 1080, height: 1080 },
    { id: 'custom', label: 'Custom', width: 1920, height: 1080 }
]);

const GOOGLE_FONT_LIST = Object.freeze([
    'Cinzel',
    'Playfair Display',
    'Cormorant Garamond',
    'EB Garamond',
    'Lora',
    'Merriweather',
    'Oswald',
    'Bebas Neue',
    'Montserrat',
    'Raleway',
    'Inter',
    'Space Grotesk',
    'DM Sans',
    'Outfit',
    'Syne',
    'JetBrains Mono',
    'Crimson Pro',
    'Georgia',
    'Times New Roman',
    'Arial'
]);

const SYSTEM_FONTS = Object.freeze(['Georgia', 'Times New Roman', 'Arial', 'Helvetica', 'Verdana', 'Courier New', 'sans-serif', 'serif', 'monospace']);

const STARTER_THEMES = Object.freeze({
    'hollywood-classic': {
        id: 'hollywood-classic',
        name: 'Hollywood Classic',
        headingFont: 'Cinzel',
        contentFont: 'Cormorant Garamond',
        headingSize: 40,
        contentSize: 28,
        headingWeight: '700',
        contentWeight: '400',
        headingStyle: 'normal',
        contentStyle: 'normal',
        headingTransform: 'uppercase',
        headingLetterSpacing: 0.14,
        lineHeight: 1.75,
        sectionSpacing: 72,
        textColor: '#F3F4F6FF',
        accentColor: '#E5C07BFF',
        subtitleColor: '#9CA3AFFF',
        dividerColor: '#E5C07B66',
        background: { type: 'solid', color1: '#07080CFF', color2: '#11141FFF', angle: 180 }
    },
    'a24-minimal': {
        id: 'a24-minimal',
        name: 'Modern Minimal',
        headingFont: 'Space Grotesk',
        contentFont: 'Inter',
        headingSize: 32,
        contentSize: 24,
        headingWeight: '600',
        contentWeight: '400',
        headingStyle: 'normal',
        contentStyle: 'normal',
        headingTransform: 'uppercase',
        headingLetterSpacing: 0.22,
        lineHeight: 1.7,
        sectionSpacing: 84,
        textColor: '#FAFAFAFF',
        accentColor: '#A1A1AAFF',
        subtitleColor: '#71717AFF',
        dividerColor: '#3F3F46FF',
        background: { type: 'solid', color1: '#09090BFF', color2: '#18181BFF', angle: 180 }
    },
    'scifi-neon': {
        id: 'scifi-neon',
        name: 'Sci-Fi Neon',
        headingFont: 'Oswald',
        contentFont: 'Montserrat',
        headingSize: 44,
        contentSize: 24,
        headingWeight: '700',
        contentWeight: '400',
        headingStyle: 'normal',
        contentStyle: 'normal',
        headingTransform: 'uppercase',
        headingLetterSpacing: 0.16,
        lineHeight: 1.65,
        sectionSpacing: 68,
        textColor: '#E2E8F0FF',
        accentColor: '#38BDF8FF',
        subtitleColor: '#94A3B8FF',
        dividerColor: '#38BDF877',
        background: { type: 'gradient', color1: '#050816FF', color2: '#111C3AFF', angle: 160 }
    },
    'broadcast-doc': {
        id: 'broadcast-doc',
        name: 'Broadcast Documentary',
        headingFont: 'Montserrat',
        contentFont: 'DM Sans',
        headingSize: 34,
        contentSize: 24,
        headingWeight: '700',
        contentWeight: '400',
        headingStyle: 'normal',
        contentStyle: 'normal',
        headingTransform: 'uppercase',
        headingLetterSpacing: 0.12,
        lineHeight: 1.6,
        sectionSpacing: 64,
        textColor: '#F8FAFCFF',
        accentColor: '#60A5FAFF',
        subtitleColor: '#CBD5E1FF',
        dividerColor: '#60A5FA66',
        background: { type: 'gradient', color1: '#0F172AFF', color2: '#1E293BFF', angle: 135 }
    },
    'gold-prestige': {
        id: 'gold-prestige',
        name: 'Gold Prestige',
        headingFont: 'Playfair Display',
        contentFont: 'EB Garamond',
        headingSize: 44,
        contentSize: 28,
        headingWeight: '700',
        contentWeight: '400',
        headingStyle: 'italic',
        contentStyle: 'normal',
        headingTransform: 'none',
        headingLetterSpacing: 0.06,
        lineHeight: 1.8,
        sectionSpacing: 78,
        textColor: '#F7F1E3FF',
        accentColor: '#D4A843FF',
        subtitleColor: '#C2B28FFF',
        dividerColor: '#D4A84388',
        background: { type: 'gradient', color1: '#120E0AFF', color2: '#1E1710FF', angle: 180 }
    },
    'clean-light': {
        id: 'clean-light',
        name: 'Clean Light Studio',
        headingFont: 'Outfit',
        contentFont: 'Inter',
        headingSize: 36,
        contentSize: 24,
        headingWeight: '700',
        contentWeight: '400',
        headingStyle: 'normal',
        contentStyle: 'normal',
        headingTransform: 'uppercase',
        headingLetterSpacing: 0.12,
        lineHeight: 1.7,
        sectionSpacing: 68,
        textColor: '#1E293BFF',
        accentColor: '#2563EBFF',
        subtitleColor: '#64748BFF',
        dividerColor: '#CBD5E1FF',
        background: { type: 'solid', color1: '#F8FAFCFF', color2: '#E2E8F0FF', angle: 180 }
    }
});

const BLOCK_TYPES = Object.freeze([
    { id: 'featured', label: 'Featured Card', defaultPresentation: 'card' },
    { id: 'composite', label: 'Composite Card', defaultPresentation: 'card' },
    { id: 'role-split', label: 'Role & Name Split', defaultPresentation: 'crawl' },
    { id: 'roster', label: 'Multi-Col Roster', defaultPresentation: 'crawl' },
    { id: 'section', label: 'Stacked Section', defaultPresentation: 'crawl' },
    { id: 'paragraph', label: 'Paragraph / Legal', defaultPresentation: 'crawl' },
    { id: 'media', label: 'Inline Media', defaultPresentation: 'crawl' },
    { id: 'logo-strip', label: 'Logo / Sponsor Strip', defaultPresentation: 'crawl' },
    { id: 'split-row', label: 'Inline Split Row', defaultPresentation: 'crawl' },
    { id: 'divider', label: 'Divider', defaultPresentation: 'crawl' },
    { id: 'spacer', label: 'Spacer', defaultPresentation: 'crawl' }
]);

const CLIP_ELEMENT_TYPES = Object.freeze([
    'image',
    'video',
    'slideshow',
    'text',
    'icon',
    'shape',
    'pattern',
    'badge',
    'counter',
    'meter',
    'cutout',
    'audio'
]);

const TRANSITION_TYPES = Object.freeze([
    'fade',
    'slide-up',
    'slide-down',
    'slide-left',
    'slide-right',
    'zoom',
    'blur',
    'wipe',
    'none'
]);

const KEN_BURNS_TYPES = Object.freeze([
    'none',
    'zoom-in',
    'zoom-out',
    'pan-left',
    'pan-right',
    'scroll-up',
    'scroll-down',
    'scroll-left',
    'scroll-right',
    'scroll-diag-ul',
    'scroll-diag-dr',
    'float',
    'sway',
    'breathe',
    'parallax-up'
]);

const CLIP_SCROLL_PATHS = Object.freeze([
    'none',
    'bottom-to-top',
    'top-to-bottom',
    'left-to-right',
    'right-to-left',
    'diag-up-left',
    'diag-down-right',
    'float-bob',
    'sway-pendulum',
    'orbit-drift'
]);

const EDGE_ANCHORS = Object.freeze([
    'hanging-top-right',
    'hanging-top-left',
    'peeking-left',
    'peeking-right',
    'perched-top',
    'bottom-left',
    'bottom-right'
]);

const EDGE_ANIMS = Object.freeze([
    'hang-swing',
    'peek-bob',
    'bounce',
    'float',
    'wiggle',
    'walk-across',
    'none'
]);

const DIVIDER_STYLES = Object.freeze([
    'line',
    'double',
    'dashed',
    'dotted',
    'stars',
    'fade',
    'ornament',
    'icon'
]);

function clamp(v, min, max, fallback) {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
}

function sanitizeId(raw, fallback = 'item') {
    const clean = String(raw || '')
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 64);
    return clean || fallback;
}

function sanitizeColor(raw, fallback = '#FFFFFFFF') {
    const s = String(raw || '').trim();
    if (!s) return fallback;
    if (/^var:[a-zA-Z0-9_.-]+(\|.*)?$/.test(s)) return s;
    if (variableEditing.isVariableValue(s)) return s.slice(0, 2048);
    if (/^#[0-9a-fA-F]{3,8}$/.test(s)) return s;
    if (/^(rgba?|hsla?)\([^)]+\)$/i.test(s)) return s;
    if (s === 'transparent') return s;
    return fallback;
}

function sanitizeMediaUrl(raw) {
    const s = String(raw || '').trim();
    if (variableEditing.isVariableValue(s)) return s.slice(0, 2048);
    if (!s || s.includes('..') || s.includes('\\')) return '';
    if (
        s.startsWith('/custom-overlay-assets/') ||
        s.startsWith('/uploads/') ||
        s.startsWith('/api/') ||
        s.startsWith('http://') ||
        s.startsWith('https://') ||
        s.startsWith('data:image/')
    ) {
        return s.slice(0, 1024);
    }
    return '';
}

function easeInOutCubic(t) {
    const x = Math.max(0, Math.min(1, t));
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function easeOutCubic(t) {
    const x = Math.max(0, Math.min(1, t));
    return 1 - Math.pow(1 - x, 3);
}

function normalizeTextEffects(raw) {
    return textEffects.normalizeTextEffects(raw, { clamp, sanitizeColor });
}

function normalizeBlockStyle(raw = {}) {
    const s = raw && typeof raw === 'object' ? raw : {};
    return {
        ...(s.numberAnim ? { numberAnim: normalizeNumberAnim(s.numberAnim) } : {}),
        ...(s.textEffects ? { textEffects: normalizeTextEffects(s.textEffects) } : {}),
        headingFont: String(s.headingFont || '').trim().slice(0, 120),
        contentFont: String(s.contentFont || '').trim().slice(0, 120),
        headingSize: s.headingSize === '' || s.headingSize === undefined || s.headingSize === null ? '' : clamp(s.headingSize, 10, 240, ''),
        contentSize: s.contentSize === '' || s.contentSize === undefined || s.contentSize === null ? '' : clamp(s.contentSize, 10, 180, ''),
        headingWeight: String(s.headingWeight || '').slice(0, 16),
        contentWeight: String(s.contentWeight || '').slice(0, 16),
        headingColor: s.headingColor ? sanitizeColor(s.headingColor, '') : '',
        contentColor: s.contentColor ? sanitizeColor(s.contentColor, '') : '',
        subtitleColor: s.subtitleColor ? sanitizeColor(s.subtitleColor, '') : '',
        align: ['left', 'center', 'right'].includes(s.align) ? s.align : 'center',
        italic: Boolean(s.italic),
        underline: Boolean(s.underline),
        uppercase: (() => {
            if (s.uppercase === undefined || s.uppercase === null || s.uppercase === '') return '';
            if (typeof s.uppercase === 'string') {
                const lower = s.uppercase.trim().toLowerCase();
                if (['false', '0', 'no', 'off'].includes(lower)) return false;
                if (['true', '1', 'yes', 'on'].includes(lower)) return true;
                return '';
            }
            return Boolean(s.uppercase);
        })(),
        letterSpacing: s.letterSpacing === '' || s.letterSpacing === undefined || s.letterSpacing === null ? '' : clamp(s.letterSpacing, -0.05, 0.8, ''),
        textShadow: Boolean(s.textShadow),
        maxWidth: s.maxWidth === '' || s.maxWidth === undefined || s.maxWidth === null ? '' : clamp(s.maxWidth, 200, 3840, ''),
        opacity: clamp(s.opacity, 0.05, 1, 1),
        bgColor: s.bgColor ? sanitizeColor(s.bgColor, '') : '',
        bgOpacity: clamp(s.bgOpacity, 0, 1, 0),
        bgRadius: clamp(s.bgRadius, 0, 120, 12),
        bgPadding: clamp(s.bgPadding, 0, 160, 28),
        borderStyle: String(s.borderStyle || 'none').slice(0, 32),
        borderWidth: clamp(s.borderWidth, 0, 24, 0),
        borderColor: s.borderColor ? sanitizeColor(s.borderColor, '#FFFFFF44') : '#FFFFFF44',
        borderColor2: s.borderColor2 ? sanitizeColor(s.borderColor2, '#38BDF8FF') : '#38BDF8FF',
        borderAnim: String(s.borderAnim || 'none').slice(0, 32),
        borderAnimSpeed: clamp(s.borderAnimSpeed, 0.25, 20, 3),
        iconClass: String(s.iconClass || '').replace(/[^a-z0-9\s-]/gi, '').trim().slice(0, 64),
        iconColor: s.iconColor ? sanitizeColor(s.iconColor, '') : ''
    };
}

function normalizeEdgeAttachment(raw = {}) {
    const a = raw && typeof raw === 'object' ? raw : {};
    return {
        enabled: Boolean(a.enabled),
        mediaKind: ['image', 'video', 'icon'].includes(a.mediaKind) ? a.mediaKind : 'icon',
        mediaUrl: sanitizeMediaUrl(a.mediaUrl),
        iconClass: String(a.iconClass || 'fa-solid fa-ghost').replace(/[^a-z0-9\s-]/gi, '').trim().slice(0, 64),
        iconColor: sanitizeColor(a.iconColor, '#E5C07BFF'),
        anchor: EDGE_ANCHORS.includes(a.anchor) ? a.anchor : 'hanging-top-right',
        anim: EDGE_ANIMS.includes(a.anim) ? a.anim : 'hang-swing',
        animSpeed: clamp(a.animSpeed, 0.1, 5, 1),
        size: clamp(a.size, 24, 420, 88),
        offsetX: clamp(a.offsetX, -400, 400, 0),
        offsetY: clamp(a.offsetY, -400, 400, 0),
        flipX: Boolean(a.flipX),
        zLayer: ['front', 'back'].includes(a.zLayer) ? a.zLayer : 'front'
    };
}

function normalizeBlock(raw = {}, idx = 0) {
    const b = raw && typeof raw === 'object' ? raw : {};
    const validTypeIds = BLOCK_TYPES.map(t => t.id);
    const type = validTypeIds.includes(b.type) ? b.type : 'section';
    const typeDef = BLOCK_TYPES.find(t => t.id === type);
    const presentation = ['crawl', 'card'].includes(b.presentation)
        ? b.presentation
        : (typeDef?.defaultPresentation || 'crawl');

    const base = {
        id: sanitizeId(b.id, `blk-${idx + 1}`),
        ...(b.cue ? { cue: presentationMode.normalizeCue(b.cue, b) } : {}),
        type,
        presentation,
        enabled: b.enabled !== undefined ? Boolean(b.enabled) : true,
        collapsed: Boolean(b.collapsed),
        title: String(b.title ?? '').slice(0, 240),
        subtitle: String(b.subtitle ?? '').slice(0, 240),
        content: String(b.content ?? '').slice(0, 20000),
        duration: clamp(b.duration, 0.5, 3600, presentation === 'card' ? 4.5 : 5),
        transitionIn: TRANSITION_TYPES.includes(b.transitionIn) ? b.transitionIn : 'fade',
        transitionOut: TRANSITION_TYPES.includes(b.transitionOut) ? b.transitionOut : 'fade',
        transitionSec: clamp(b.transitionSec, 0.05, 10, 0.75),
        transitionInSec: clamp(b.transitionInSec ?? b.transitionSec, 0, 10, 0.75),
        transitionOutSec: clamp(b.transitionOutSec ?? b.transitionSec, 0, 10, 0.75),
        zoneOverride: ['auto', 'center', 'left', 'right'].includes(b.zoneOverride) ? b.zoneOverride : 'auto',
        marker: String(b.marker || '').trim().slice(0, 64),
        paddingTop: b.paddingTop === '' || b.paddingTop === undefined || b.paddingTop === null ? '' : clamp(b.paddingTop, 0, 400, ''),
        paddingBottom: b.paddingBottom === '' || b.paddingBottom === undefined || b.paddingBottom === null ? '' : clamp(b.paddingBottom, 0, 400, ''),
        paddingH: b.paddingH === '' || b.paddingH === undefined || b.paddingH === null ? '' : clamp(b.paddingH, 0, 400, ''),
        columns: clamp(b.columns, 1, 4, type === 'roster' ? 2 : 1),
        autoFitNames: b.autoFitNames !== undefined ? Boolean(b.autoFitNames) : true,
        spacerHeight: clamp(b.spacerHeight, 16, 1200, 120),
        dividerStyle: DIVIDER_STYLES.includes(b.dividerStyle) ? b.dividerStyle : 'fade',
        dividerWidth: clamp(b.dividerWidth, 10, 100, 55),
        // Role-split rows: [{ id, role, name, checked }]
        rows: Array.isArray(b.rows)
            ? b.rows.slice(0, 500).map((r, ri) => ({
                id: sanitizeId(r?.id, `row-${ri + 1}`),
                role: String(r?.role ?? '').slice(0, 160),
                name: String(r?.name ?? '').slice(0, 200),
                checked: r?.checked !== undefined ? Boolean(r.checked) : true
            }))
            : [],
        // Roster entries: [{ id, name, editedName, checked, sourceKey }]
        names: Array.isArray(b.names)
            ? b.names.slice(0, 1000).map((n, ni) => ({
                id: sanitizeId(n?.id, `name-${ni + 1}`),
                name: String(n?.name ?? '').slice(0, 200),
                editedName: n?.editedName ? String(n.editedName).slice(0, 200) : '',
                checked: n?.checked !== undefined ? Boolean(n.checked) : true,
                sourceKey: String(n?.sourceKey || '').slice(0, 128)
            }))
            : [],
        // Data source binding for roster / role-split blocks
        dataSource: {
            type: ['manual', 'variable-set', 'list-variable', 'session-credits', 'placeholder'].includes(b.dataSource?.type)
                ? b.dataSource.type
                : 'manual',
            sourceId: String(b.dataSource?.sourceId || '').slice(0, 128),
            field: String(b.dataSource?.field || '').slice(0, 64),
            roleField: String(b.dataSource?.roleField || '').slice(0, 64),
            sessionCategory: String(b.dataSource?.sessionCategory || 'all').slice(0, 40),
            expression: String(b.dataSource?.expression || '').slice(0, 500)
        },
        // Inline media / split-row fields
        mediaKind: ['image', 'video', 'icon'].includes(b.mediaKind) ? b.mediaKind : 'image',
        mediaUrl: sanitizeMediaUrl(b.mediaUrl),
        mediaIcon: String(b.mediaIcon || 'fa-solid fa-film').replace(/[^a-z0-9\s-]/gi, '').trim().slice(0, 64),
        mediaWidth: clamp(b.mediaWidth, 40, 3840, type === 'split-row' ? 320 : 520),
        mediaHeight: clamp(b.mediaHeight, 0, 2160, 0),
        mediaRadius: clamp(b.mediaRadius, 0, 200, 12),
        mediaFit: ['cover', 'contain', 'contain-blur', 'fill'].includes(b.mediaFit) ? b.mediaFit : 'cover',
        mediaAutoplay: b.mediaAutoplay !== undefined ? Boolean(b.mediaAutoplay) : true,
        mediaLoop: b.mediaLoop !== undefined ? Boolean(b.mediaLoop) : true,
        mediaMuted: b.mediaMuted !== undefined ? Boolean(b.mediaMuted) : true,
        mediaVolume: clamp(b.mediaVolume, 0, 100, 80),
        mediaStartSec: clamp(b.mediaStartSec, 0, 36000, 0),
        mediaRate: clamp(b.mediaRate, 0.25, 4, 1),
        mediaPosition: ['left', 'right'].includes(b.mediaPosition) ? b.mediaPosition : 'left',
        caption: String(b.caption ?? '').slice(0, 300),
        // Logo strip items: [{ id, url, label, height }]
        logos: Array.isArray(b.logos)
            ? b.logos.slice(0, 24).map((lg, li) => ({
                id: sanitizeId(lg?.id, `logo-${li + 1}`),
                url: sanitizeMediaUrl(lg?.url),
                iconClass: String(lg?.iconClass || '').replace(/[^a-z0-9\s-]/gi, '').trim().slice(0, 64),
                label: String(lg?.label ?? '').slice(0, 120)
            }))
            : [],
        logoHeight: clamp(b.logoHeight, 24, 600, 64),
        logoGap: clamp(b.logoGap, 8, 160, 48),
        logoMono: Boolean(b.logoMono),
        logoTint: b.logoTint ? sanitizeColor(b.logoTint, '#FFFFFFFF') : '',
        edgeAttachment: normalizeEdgeAttachment(b.edgeAttachment),
        style: normalizeBlockStyle(b.style)
    };
    if (type === 'composite') base.composite = composite.normalizeComposite(b.composite || composite.defaultComposite(), { clamp, sanitizeId, sanitizeColor, sanitizeMediaUrl });
    return variableEditing.preserveBindings(b, base);
}

function normalizePatternFields(raw = {}, defaultSpeed = 0.6) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const validMotions = ['none', 'drift', 'fall', 'sway', 'pulse', 'orbit', 'sweep', 'aurora', 'pan'];
    const validFillModes = ['tinted', 'solid', 'outline'];
    const validColorModes = ['mosaic', 'radial', 'rows', 'columns', 'diagonal', 'spiral', 'checker'];
    const validColorAnims = ['none', 'cycle', 'breathe'];
    const validInPlace = ['auto', 'pulse', 'gentle', 'sparkle', 'none'];
    const validSpin = ['none', 'cw', 'ccw', 'sway'];
    const validPanDir = ['continuous', 'oscillate'];
    const validSnow = ['all', 'dendrite', 'plate', 'fern', 'rosette', 'cross', 'needle'];
    return {
        patternPreset: String(r.patternPreset && r.patternPreset !== 'constellation' ? r.patternPreset : 'starfield').slice(0, 48),
        patternSnowflakeStyle: validSnow.includes(r.patternSnowflakeStyle) ? r.patternSnowflakeStyle : 'all',
        patternScale: clamp(r.patternScale, 15, 400, 100),
        patternLineWidth: clamp(r.patternLineWidth, 0.5, 24, 2),
        patternFillMode: validFillModes.includes(r.patternFillMode) ? r.patternFillMode : 'tinted',
        patternFillOpacity: clamp(r.patternFillOpacity, 0, 100, 75),
        patternDensity: clamp(r.patternDensity, 0.25, 4, 1),
        patternSpacing: clamp(r.patternSpacing, 50, 300, 100),
        patternScatter: clamp(r.patternScatter, 0, 100, 0),
        patternSizeVariance: clamp(r.patternSizeVariance, 0, 100, 0),
        patternRotationVariance: clamp(r.patternRotationVariance, 0, 100, 0),
        patternMotion: validMotions.includes(r.patternMotion) ? r.patternMotion : 'drift',
        patternSpeed: clamp(r.patternSpeed, 0, 10, defaultSpeed),
        patternPanDirection: validPanDir.includes(r.patternPanDirection) ? r.patternPanDirection : 'continuous',
        patternPanAngle: clamp(r.patternPanAngle, -360, 360, 0),
        patternInPlace: validInPlace.includes(r.patternInPlace) ? r.patternInPlace : 'auto',
        patternInPlaceSpeed: clamp(r.patternInPlaceSpeed, 0.2, 5, 1),
        patternSpin: validSpin.includes(r.patternSpin) ? r.patternSpin : 'none',
        patternSpinSpeed: clamp(r.patternSpinSpeed, 0.1, 5, 1),
        patternPalette: String(r.patternPalette && r.patternPalette !== 'midnight' ? r.patternPalette : 'galaxy').slice(0, 48),
        patternAccent: sanitizeColor(r.patternAccent, '#58A6FFFF'),
        patternSecondary: sanitizeColor(r.patternSecondary, '#A855F7FF'),
        patternColorMode: validColorModes.includes(r.patternColorMode) ? r.patternColorMode : 'mosaic',
        patternColorAnim: validColorAnims.includes(r.patternColorAnim) ? r.patternColorAnim : 'none',
        patternColorSpeed: clamp(r.patternColorSpeed, 0, 5, 0.5),
        patternOpacity: clamp(r.patternOpacity, 0, 1, 0.85),
        patternVignette: clamp(r.patternVignette, 0, 100, 0),
        patternVignetteColor: sanitizeColor(r.patternVignetteColor, '#000000FF')
    };
}

function normalizeClip(raw = {}, idx = 0) {
    const c = raw && typeof raw === 'object' ? raw : {};
    const elementType = CLIP_ELEMENT_TYPES.includes(c.elementType) ? c.elementType : 'image';
    return variableEditing.preserveBindings(c, {
        ...(c.numberAnim ? { numberAnim: normalizeNumberAnim(c.numberAnim) } : {}),
        id: sanitizeId(c.id, `clip-${idx + 1}`),
        ...(c.motion ? { motion: presentationMode.normalizeItemMotion(c.motion) } : {}),
        ...(c.cueMedia ? { cueMedia: {
            scope: c.cueMedia.scope === 'bed' ? 'bed' : 'cue',
            continueOnHold: c.cueMedia.continueOnHold === true,
            buildIndex: Math.round(clamp(c.cueMedia.buildIndex, 0, 64, 0))
        } } : {}),
        name: String(c.name || `${elementType[0].toUpperCase()}${elementType.slice(1)} ${idx + 1}`).trim().slice(0, 100),
        elementType,
        enabled: c.enabled !== undefined ? Boolean(c.enabled) : true,
        timingMode: ['timecode', 'block'].includes(c.timingMode) ? c.timingMode : 'timecode',
        startSec: clamp(c.startSec, 0, 36000, 0),
        durationSec: clamp(c.durationSec, c.elementType === 'audio' ? audioEditing.MIN_AUDIO_SEC : 0.25, 36000, 10),
        anchorBlockId: String(c.anchorBlockId || '').slice(0, 64),
        anchorOffsetSec: clamp(c.anchorOffsetSec, -60, 60, 0),
        anchorSpanBlocks: clamp(c.anchorSpanBlocks, 1, 20, 1),
        // Geometry in canvas percentages (0..100) for resolution independence
        x: clamp(c.x, -50, 100, 6),
        y: clamp(c.y, -50, 100, 14),
        width: clamp(c.width, 2, 150, 40),
        height: clamp(c.height, 2, 150, 72),
        rotation: clamp(c.rotation, -360, 360, 0),
        opacity: clamp(c.opacity, 0, 1, 1),
        pushCredits: ['auto', 'none', 'left', 'right'].includes(c.pushCredits) ? c.pushCredits : 'auto',
        enterAnim: TRANSITION_TYPES.includes(c.enterAnim) ? c.enterAnim : 'fade',
        exitAnim: TRANSITION_TYPES.includes(c.exitAnim) ? c.exitAnim : 'fade',
        enterSec: clamp(c.enterSec, 0, 10, 0.75),
        exitSec: clamp(c.exitSec, 0, 10, 0.75),
        kenBurns: KEN_BURNS_TYPES.includes(c.kenBurns) ? c.kenBurns : 'none',
        motionSpeed: clamp(c.motionSpeed, 0.1, 5, 1),
        motionTile: Boolean(c.motionTile),
        clipScrollPath: CLIP_SCROLL_PATHS.includes(c.clipScrollPath) ? c.clipScrollPath : 'none',
        clipScrollSpeed: clamp(c.clipScrollSpeed, 0.1, 5, 1),
        // Media & content props
        mediaUrl: sanitizeMediaUrl(c.mediaUrl),
        mediaFit: ['cover', 'contain', 'contain-blur', 'fill'].includes(c.mediaFit) ? c.mediaFit : 'cover',
        videoAutoplay: c.videoAutoplay !== undefined ? Boolean(c.videoAutoplay) : true,
        videoMuted: c.videoMuted !== undefined ? Boolean(c.videoMuted) : true,
        videoVolume: clamp(c.videoVolume, 0, 100, 80),
        videoLoop: c.videoLoop !== undefined ? Boolean(c.videoLoop) : true,
        videoStartSec: clamp(c.videoStartSec, 0, 36000, 0),
        videoRate: clamp(c.videoRate, 0.25, 4, 1),
        // Audio / Music / Timed SFX props
        audioRole: ['music', 'sfx'].includes(c.audioRole) ? c.audioRole : 'music',
        audioVolume: clamp(c.audioVolume, 0, 100, 80),
        audioMuted: Boolean(c.audioMuted),
        audioLoop: Boolean(c.audioLoop),
        audioStartSec: clamp(c.audioStartSec, 0, 1e9, 0),
        audioFadeInSec: clamp(c.audioFadeInSec, 0, 30, c.audioRole === 'sfx' ? 0 : 0.5),
        audioFadeOutSec: clamp(c.audioFadeOutSec, 0, 30, c.audioRole === 'sfx' ? 0 : 1.5),
        audioFadeOffsetSec: clamp(c.audioFadeOffsetSec, -36000, 36000, 0),
        audioFadeDurationSec: clamp(c.audioFadeDurationSec, 0, 36000, 0),
        audioGainPoints: audioEditing.normalizeAudioPoints(c.audioGainPoints),
        audioRate: clamp(c.audioRate, 0.25, 4, 1),
        slideshowImages: Array.isArray(c.slideshowImages)
            ? c.slideshowImages.slice(0, 40).map(sanitizeMediaUrl).filter(Boolean)
            : [],
        slideshowIntervalSec: clamp(c.slideshowIntervalSec, 1, 60, 4),
        text: String(c.text ?? '').slice(0, 4000),
        subtext: String(c.subtext ?? '').slice(0, 1000),
        fontFamily: String(c.fontFamily || '').slice(0, 120),
        fontSize: clamp(c.fontSize, 10, 240, 36),
        fontWeight: String(c.fontWeight || '400').slice(0, 16),
        textAlign: ['left', 'center', 'right'].includes(c.textAlign) ? c.textAlign : 'center',
        textColor: sanitizeColor(c.textColor, '#FFFFFFFF'),
        italic: Boolean(c.italic),
        underline: Boolean(c.underline),
        uppercase: Boolean(c.uppercase),
        letterSpacing: c.letterSpacing === '' || c.letterSpacing === undefined || c.letterSpacing === null ? '' : clamp(c.letterSpacing, -0.05, 0.8, ''),
        textShadow: Boolean(c.textShadow),
        ...(c.textEffects ? { textEffects: normalizeTextEffects(c.textEffects) } : {}),
        iconClass: String(c.iconClass || 'fa-solid fa-star').replace(/[^a-z0-9\s-]/gi, '').trim().slice(0, 64),
        iconColor: sanitizeColor(c.iconColor, '#E5C07BFF'),
        // Shape / pattern / counter / meter / badge props
        fillColor: sanitizeColor(c.fillColor, '#111827CC'),
        fillColor2: sanitizeColor(c.fillColor2, '#1E293BCC'),
        fillGradient: Boolean(c.fillGradient),
        fillAngle: clamp(c.fillAngle, 0, 360, 135),
        ...normalizePatternFields(c, 0.6),
        counterValue: String(c.counterValue ?? '100').slice(0, 64),
        counterMax: clamp(c.counterMax, 1, 1000000, 100),
        counterLabel: String(c.counterLabel || 'Progress').slice(0, 80),
        badgeLabel: String(c.badgeLabel || 'FEATURED').slice(0, 80),
        badgeIcon: String(c.badgeIcon || 'fa-solid fa-award').replace(/[^a-z0-9\s-]/gi, '').trim().slice(0, 64),
        // Borders (shared 31 styles + 17 animations) & FX
        borderRadius: clamp(c.borderRadius, 0, 500, 14),
        borderStyle: String(c.borderStyle || 'none').slice(0, 32),
        borderWidth: clamp(c.borderWidth, 0, 40, 0),
        borderColor: sanitizeColor(c.borderColor, '#FFFFFFFF'),
        borderColor2: sanitizeColor(c.borderColor2, '#38BDF8FF'),
        borderAnim: String(c.borderAnim || 'none').slice(0, 32),
        borderAnimSpeed: clamp(c.borderAnimSpeed, 0.25, 20, 3),
        shadow: Boolean(c.shadow),
        filterBrightness: clamp(c.filterBrightness, 0, 200, 100),
        filterContrast: clamp(c.filterContrast, 0, 200, 100),
        filterSaturate: clamp(c.filterSaturate, 0, 200, 100),
        filterBlur: clamp(c.filterBlur, 0, 40, 0),
        filterGrayscale: clamp(c.filterGrayscale, 0, 100, 0),
        caption: String(c.caption || '').slice(0, 240)
    });
}

function normalizeTrack(raw = {}, idx = 0) {
    const t = raw && typeof raw === 'object' ? raw : {};
    const layer = ['behind', 'side', 'above', 'audio'].includes(t.layer) ? t.layer : 'side';
    const defaultName = layer === 'behind'
        ? 'Background Media'
        : (layer === 'above' ? 'Foreground Overlay' : (layer === 'audio' ? 'Music & SFX' : 'Side Showcase'));
    return {
        id: sanitizeId(t.id, `trk-${idx + 1}`),
        name: String(t.name || defaultName).trim().slice(0, 80),
        layer,
        visible: t.visible !== undefined ? Boolean(t.visible) : true,
        locked: Boolean(t.locked),
        clips: Array.isArray(t.clips) ? t.clips.slice(0, 100).map((c, ci) =>
            normalizeClip(layer === 'audio' ? { ...c, elementType: 'audio' } : c, ci)) : []
    };
}

function normalizeThemePreset(raw = {}, fallbackIndex = 0) {
    const t = raw && typeof raw === 'object' ? raw : {};
    const fallback = STARTER_THEMES['hollywood-classic'];
    const id = sanitizeId(t.id || t.name, `theme-${fallbackIndex + 1}`);
    const bg = t.background && typeof t.background === 'object' ? t.background : {};
    return variableEditing.preserveBindings(t, {
        numberAnim: normalizeNumberAnim(t.numberAnim),
        textEffects: normalizeTextEffects(t.textEffects),
        id,
        name: String(t.name || 'Custom Theme').trim().slice(0, 64) || 'Custom Theme',
        builtin: Boolean(t.builtin),
        headingFont: String(t.headingFont || fallback.headingFont).trim().slice(0, 120),
        contentFont: String(t.contentFont || fallback.contentFont).trim().slice(0, 120),
        headingSize: clamp(t.headingSize, 12, 160, fallback.headingSize),
        contentSize: clamp(t.contentSize, 10, 120, fallback.contentSize),
        headingWeight: String(t.headingWeight || fallback.headingWeight).slice(0, 16),
        contentWeight: String(t.contentWeight || fallback.contentWeight).slice(0, 16),
        headingStyle: ['normal', 'italic'].includes(t.headingStyle) ? t.headingStyle : fallback.headingStyle,
        contentStyle: ['normal', 'italic'].includes(t.contentStyle) ? t.contentStyle : fallback.contentStyle,
        headingTransform: ['uppercase', 'capitalize', 'none'].includes(t.headingTransform) ? t.headingTransform : fallback.headingTransform,
        headingLetterSpacing: clamp(t.headingLetterSpacing, 0, 0.6, fallback.headingLetterSpacing),
        lineHeight: clamp(t.lineHeight, 1.0, 3.2, fallback.lineHeight),
        sectionSpacing: clamp(t.sectionSpacing, 0, 300, fallback.sectionSpacing),
        textColor: sanitizeColor(t.textColor, fallback.textColor),
        accentColor: sanitizeColor(t.accentColor, fallback.accentColor),
        subtitleColor: sanitizeColor(t.subtitleColor, fallback.subtitleColor),
        dividerColor: sanitizeColor(t.dividerColor, fallback.dividerColor),
        background: {
            type: ['solid', 'gradient', 'transparent', 'pattern', 'chroma'].includes(bg.type) ? bg.type : (fallback.background?.type || 'solid'),
            color1: sanitizeColor(bg.color1, fallback.background?.color1 || '#07080CFF'),
            color2: sanitizeColor(bg.color2, fallback.background?.color2 || '#11141FFF'),
            chromaColor: sanitizeColor(bg.chromaColor, '#00FF00FF'),
            angle: clamp(bg.angle, 0, 360, fallback.background?.angle ?? 180),
            ...normalizePatternFields(bg, 0.5)
        }
    });
}

function buildDefaultThemes() {
    return Object.values(STARTER_THEMES).map((t, i) => normalizeThemePreset({ ...t, builtin: true }, i));
}

function normalizeSharedLayer(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const copy = JSON.parse(JSON.stringify(raw));
    const rawShared = copy.shared && typeof copy.shared === 'object' ? copy.shared : {};
    const scope = rawShared.scope === 'slides' ? 'slides' : 'all';
    const slideIds = Array.isArray(rawShared.slideIds)
        ? [...new Set(rawShared.slideIds.map(id => String(id || '').trim()).filter(Boolean))].slice(0, 200)
        : [];
    const placement = rawShared.placement === 'over' ? 'over' : 'under';
    delete copy._sharedDeck;
    copy.shared = { scope, slideIds, placement };
    copy.motion = presentationMode.normalizeLayerMotion(copy.motion);
    return copy;
}

function activeSharedLayers(project, cueId) {
    if (!project || !cueId || !Array.isArray(project.sharedLayers) || !project.sharedLayers.length) return [];
    return project.sharedLayers.filter(layer => {
        if (!layer || layer.visible === false) return false;
        const scope = layer.shared?.scope || 'all';
        if (scope === 'all') return true;
        return Array.isArray(layer.shared?.slideIds) && layer.shared.slideIds.includes(cueId);
    });
}

function normalizeProject(raw = {}, fallbackIndex = 0) {
    const p = raw && typeof raw === 'object' ? raw : {};
    const rawPreset = String(p.theme?.preset || '').trim();
    const themePresetId = rawPreset ? sanitizeId(rawPreset, 'hollywood-classic') : 'hollywood-classic';
    const preset = STARTER_THEMES[themePresetId] || STARTER_THEMES['hollywood-classic'];
    const presetCanvas = CANVAS_PRESETS.find(c => c.id === p.canvas?.preset) || CANVAS_PRESETS[0];

    const canvasW = clamp(p.canvas?.width, 320, 7680, presetCanvas.width);
    const canvasH = clamp(p.canvas?.height, 240, 4320, presetCanvas.height);

    const tracks = Array.isArray(p.tracks) && p.tracks.length
        ? p.tracks.slice(0, 12).map((t, ti) => normalizeTrack(t, ti))
        : [
            normalizeTrack({ id: 'trk-side', name: 'Side Media & Visuals', layer: 'side', clips: [] }, 0),
            normalizeTrack({ id: 'trk-behind', name: 'Backdrop Layer', layer: 'behind', clips: [] }, 1)
        ];

    return variableEditing.preserveBindings(p, {
        id: sanitizeId(p.id || p.name, `credits-${fallbackIndex + 1}`),
        mode: p.mode === 'presentation' ? 'presentation' : 'credits',
        ...(p.mode === 'presentation' ? { presentation: presentationMode.normalizePresentation(p.presentation) } : {}),
        name: String(p.name || 'Untitled Credit Sequence').trim().slice(0, 100) || 'Untitled Credit Sequence',
        description: String(p.description || '').trim().slice(0, 300),
        createdAt: p.createdAt || new Date().toISOString(),
        updatedAt: p.updatedAt || new Date().toISOString(),
        canvas: {
            preset: CANVAS_PRESETS.some(c => c.id === p.canvas?.preset) ? p.canvas.preset : '1080p',
            width: Math.round(canvasW),
            height: Math.round(canvasH),
            fps: [24, 30, 60].includes(Number(p.canvas?.fps)) ? Number(p.canvas.fps) : 60,
            edgeFadeTop: clamp(p.canvas?.edgeFadeTop, 0, 35, 10),
            edgeFadeBottom: clamp(p.canvas?.edgeFadeBottom, 0, 35, 10)
        },
        background: {
            type: ['solid', 'gradient', 'transparent', 'pattern', 'image', 'video', 'chroma'].includes(p.background?.type)
                ? p.background.type
                : (preset.background?.type || 'solid'),
            color1: sanitizeColor(p.background?.color1, preset.background?.color1 || '#07080CFF'),
            color2: sanitizeColor(p.background?.color2, preset.background?.color2 || '#11141FFF'),
            angle: clamp(p.background?.angle, 0, 360, preset.background?.angle ?? 180),
            paletteColors: Array.isArray(p.background?.paletteColors)
                ? p.background.paletteColors.map(c => sanitizeColor(c, '')).filter(Boolean).slice(0, 8)
                : [],
            chromaColor: sanitizeColor(p.background?.chromaColor, '#00FF00FF'),
            ...normalizePatternFields(p.background, 0.5),
            mediaUrl: sanitizeMediaUrl(p.background?.mediaUrl),
            mediaFit: ['cover', 'contain', 'contain-blur'].includes(p.background?.mediaFit) ? p.background.mediaFit : 'cover',
            mediaOpacity: clamp(p.background?.mediaOpacity, 0, 1, 0.45),
            mediaBlur: clamp(p.background?.mediaBlur, 0, 40, 0),
            mediaMotion: KEN_BURNS_TYPES.includes(p.background?.mediaMotion) ? p.background.mediaMotion : 'none',
            mediaMotionSpeed: clamp(p.background?.mediaMotionSpeed, 0.1, 5, 1),
            mediaTile: Boolean(p.background?.mediaTile),
            mediaAutoplay: p.background?.mediaAutoplay !== undefined ? Boolean(p.background.mediaAutoplay) : true,
            mediaLoop: p.background?.mediaLoop !== undefined ? Boolean(p.background.mediaLoop) : true,
            mediaMuted: p.background?.mediaMuted !== undefined ? Boolean(p.background.mediaMuted) : true,
            mediaVolume: clamp(p.background?.mediaVolume, 0, 100, 80),
            mediaStartSec: clamp(p.background?.mediaStartSec, 0, 36000, 0),
            mediaRate: clamp(p.background?.mediaRate, 0.25, 4, 1)
        },
        timing: {
            mode: ['speed', 'duration'].includes(p.timing?.mode) ? p.timing.mode : 'speed',
            speedPxPerSec: clamp(p.timing?.speedPxPerSec, 15, 600, 95),
            targetDurationSec: clamp(p.timing?.targetDurationSec, 5, 3600, 45),
            leadInSec: clamp(p.timing?.leadInSec, 0, 30, 0.5),
            leadOutSec: clamp(p.timing?.leadOutSec, 0, 30, 1.0),
            endBehavior: ['clear', 'hold', 'loop'].includes(p.timing?.endBehavior) ? p.timing.endBehavior : 'hold',
            autoplay: p.timing?.autoplay !== undefined ? Boolean(p.timing.autoplay) : true,
            loop: Boolean(p.timing?.loop),
            resetOnVisible: p.timing?.resetOnVisible !== undefined ? Boolean(p.timing.resetOnVisible) : true
        },
        theme: {
            numberAnim: normalizeNumberAnim(p.theme?.numberAnim),
            textEffects: normalizeTextEffects(p.theme?.textEffects),
            preset: themePresetId,
            headingFont: String(p.theme?.headingFont || preset.headingFont).trim().slice(0, 120),
            contentFont: String(p.theme?.contentFont || preset.contentFont).trim().slice(0, 120),
            headingSize: clamp(p.theme?.headingSize, 12, 160, preset.headingSize),
            contentSize: clamp(p.theme?.contentSize, 10, 120, preset.contentSize),
            headingWeight: String(p.theme?.headingWeight || preset.headingWeight).slice(0, 16),
            contentWeight: String(p.theme?.contentWeight || preset.contentWeight).slice(0, 16),
            headingStyle: ['normal', 'italic'].includes(p.theme?.headingStyle) ? p.theme.headingStyle : preset.headingStyle,
            contentStyle: ['normal', 'italic'].includes(p.theme?.contentStyle) ? p.theme.contentStyle : preset.contentStyle,
            headingTransform: ['uppercase', 'capitalize', 'none'].includes(p.theme?.headingTransform) ? p.theme.headingTransform : preset.headingTransform,
            headingLetterSpacing: clamp(p.theme?.headingLetterSpacing, 0, 0.6, preset.headingLetterSpacing),
            lineHeight: clamp(p.theme?.lineHeight, 1.0, 3.2, preset.lineHeight),
            sectionSpacing: clamp(p.theme?.sectionSpacing, 0, 300, preset.sectionSpacing),
            textColor: sanitizeColor(p.theme?.textColor, preset.textColor),
            accentColor: sanitizeColor(p.theme?.accentColor, preset.accentColor),
            subtitleColor: sanitizeColor(p.theme?.subtitleColor, preset.subtitleColor),
            dividerColor: sanitizeColor(p.theme?.dividerColor, preset.dividerColor),
            paddingV: clamp(p.theme?.paddingV, 0, 300, 40),
            paddingH: clamp(p.theme?.paddingH, 0, 400, 64),
            maxColumnWidth: clamp(p.theme?.maxColumnWidth, 400, 3840, 1440),
            autoReflow: {
                enabled: p.theme?.autoReflow?.enabled !== undefined ? Boolean(p.theme.autoReflow.enabled) : true,
                mode: ['per-section', 'glide'].includes(p.theme?.autoReflow?.mode) ? p.theme.autoReflow.mode : 'per-section',
                transitionSec: clamp(p.theme?.autoReflow?.transitionSec, 0.15, 3.0, 0.85),
                splitRatio: clamp(p.theme?.autoReflow?.splitRatio, 35, 65, 50),
                gapPx: clamp(p.theme?.autoReflow?.gapPx, 16, 200, 48)
            }
        },
        blocks: Array.isArray(p.blocks) ? p.blocks.slice(0, 200).map((b, bi) => {
            const block = normalizeBlock(b, bi);
            if (p.mode === 'presentation') {
                block.cue = presentationMode.normalizeCue(b.cue, b);
                if (b.nativeCanvas && typeof b.nativeCanvas === 'object' && !Array.isArray(b.nativeCanvas)) {
                    const elements = Array.isArray(b.nativeCanvas.elements) ? b.nativeCanvas.elements.slice(0, 100) : [];
                    block.nativeCanvas = {
                        ...(b.nativeCanvas.replacesLegacy === true ? { replacesLegacy: true } : {}),
                        elements: elements.filter(element => element && typeof element === 'object' && !Array.isArray(element))
                            .map(element => ({ ...JSON.parse(JSON.stringify(element)), motion: presentationMode.normalizeLayerMotion(element.motion) }))
                    };
                }
            }
            return block;
        }) : [],
        ...(p.mode === 'presentation' ? {
            sharedLayers: (Array.isArray(p.sharedLayers) ? p.sharedLayers.slice(0, 100) : [])
                .map(normalizeSharedLayer)
                .filter(Boolean)
        } : {}),
        tracks
    });
}

/**
 * Estimate a block's rendered pixel height when DOM measurement is unavailable (e.g. server-side).
 */
function estimateBlockHeight(block, project) {
    if (!block || !block.enabled) return 0;
    const theme = project.theme || {};
    const hSize = Number(block.style?.headingSize) || theme.headingSize || 40;
    const cSize = Number(block.style?.contentSize) || theme.contentSize || 28;
    const lh = theme.lineHeight || 1.75;
    const spacing = theme.sectionSpacing ?? 72;
    const padTop = block.paddingTop !== '' ? Number(block.paddingTop) : spacing * 0.5;
    const padBot = block.paddingBottom !== '' ? Number(block.paddingBottom) : spacing * 0.5;

    if (block.type === 'spacer') return Math.max(8, Number(block.spacerHeight) || 120);
    if (block.type === 'divider') return padTop + padBot + 44;
    if (block.type === 'composite') {
        const padH = block.paddingH !== '' ? Number(block.paddingH) : (theme.paddingH ?? 64);
        const column = Math.min(project.canvas.width, theme.maxColumnWidth || 1440);
        const requested = Number(block.style?.maxWidth) || 0;
        const outer = Math.min(project.canvas.width, Math.max(column, requested + 2 * padH));
        const effectivePadH = Math.min(padH, Math.max(0, (outer - requested) / 2));
        const width = Math.min(requested || Infinity, (outer - 2 * effectivePadH) * block.composite.cardWidth / 100);
        const framed = (block.style.bgColor && block.style.bgOpacity > 0) || block.style.borderWidth > 0;
        const padding = framed ? block.style.bgPadding : 0;
        return Math.round(padTop + padBot + 2 * padding + Math.max(1, width - 2 * Math.round(padding * 1.25)) * block.composite.canvasHeight / block.composite.canvasWidth);
    }

    let bodyH = 0;
    if (block.title) bodyH += hSize * 1.4;
    if (block.subtitle) bodyH += cSize * 1.1;

    if (block.type === 'featured') {
        bodyH += (block.content ? block.content.split('\n').length : 1) * (cSize * 1.5);
    } else if (block.type === 'role-split') {
        const rows = (block.rows || []).filter(r => r.checked !== false);
        bodyH += Math.max(1, rows.length) * (cSize * lh);
    } else if (block.type === 'roster') {
        const cols = Math.max(1, Math.min(4, block.columns || 2));
        const names = (block.names || []).filter(n => n.checked !== false);
        bodyH += Math.ceil(Math.max(1, names.length) / cols) * (cSize * lh);
    } else if (block.type === 'section' || block.type === 'paragraph') {
        const lines = (block.content || '').split('\n').filter(Boolean);
        const cols = block.type === 'section' ? Math.max(1, Math.min(4, block.columns || 1)) : 1;
        bodyH += Math.ceil(Math.max(1, lines.length) / cols) * (cSize * lh);
    } else if (block.type === 'media') {
        bodyH += (block.mediaHeight || Math.round((block.mediaWidth || 520) * 0.58)) + (block.caption ? cSize * 1.3 : 0);
    } else if (block.type === 'logo-strip') {
        const count = Math.max(1, (block.logos || []).length);
        const rows = Math.ceil(count / 4);
        bodyH += rows * ((block.logoHeight || 64) + 32);
    } else if (block.type === 'split-row') {
        const lines = (block.content || '').split('\n').filter(Boolean).length;
        bodyH += Math.max(block.mediaHeight || 220, lines * cSize * lh + hSize * 1.3);
    }
    return Math.round(padTop + padBot + bodyH);
}

function clipPushZone(clip, track) {
    if (!clip || clip.enabled === false || !track || !track.visible) return 'none';
    if (clip.pushCredits === 'none' || track.layer === 'behind' || track.layer === 'audio' || clip.elementType === 'audio') return 'none';
    if (clip.pushCredits === 'left' || clip.pushCredits === 'right') return clip.pushCredits;
    const clipCenterX = (Number(clip.x) || 0) + (Number(clip.width) || 40) * 0.5;
    const clipWidth = Number(clip.width) || 40;
    if (clipWidth < 72) {
        return clipCenterX <= 50 ? 'right' : 'left';
    }
    return 'none';
}

function resolveClipTiming(clip, blockTimings, enabledBlocks) {
    let startSec = clip.startSec || 0;
    const minDuration = clip.elementType === 'audio' ? audioEditing.MIN_AUDIO_SEC : 0.25;
    let durationSec = Math.max(minDuration, clip.durationSec || 10);
    if (clip.timingMode === 'block' && clip.anchorBlockId && blockTimings[clip.anchorBlockId]) {
        const bt = blockTimings[clip.anchorBlockId];
        const anchorStart = bt.kind === 'crawl' ? bt.focusStartSec : bt.startSec;
        let spanEnd = bt.kind === 'crawl' ? bt.focusEndSec : bt.endSec;
        const spanN = Math.max(1, Number(clip.anchorSpanBlocks) || 1);
        if (spanN > 1) {
            const idx = enabledBlocks.findIndex(b => b.id === clip.anchorBlockId);
            if (idx >= 0) {
                const lastBlock = enabledBlocks[Math.min(enabledBlocks.length - 1, idx + spanN - 1)];
                const lastBt = blockTimings[lastBlock.id];
                if (lastBt) spanEnd = lastBt.kind === 'crawl' ? lastBt.focusEndSec : lastBt.endSec;
            }
        }
        startSec = Math.max(0, anchorStart + (Number(clip.anchorOffsetSec) || 0));
        durationSec = clip.elementType === 'audio' && clip.audioRole === 'sfx'
            ? Math.max(minDuration, Number(clip.durationSec) || 2.5)
            : Math.max(0.5, spanEnd - anchorStart);
    }
    return { startSec, durationSec, endSec: startSec + durationSec };
}

function editAudioTrack(project, solved, options) {
    const track = project.tracks.find(t => t.id === options.trackId);
    if (!track) throw new Error('Audio track not found.');
    if (track.clips.some(variableEditing.hasTimingBindings)) throw new Error('Unlink variable-bound timing or source trim settings on this audio track before cutting or splicing.');
    const blocks = project.blocks.filter(b => b.enabled !== false);
    const timings = track.clips.map(clip => ({ clip, ...resolveClipTiming(clip, solved.blockTimings, blocks) }));
    const ids = new Set(project.tracks.flatMap(t => t.clips.map(c => c.id)));
    let counter = 0;
    return audioEditing.editAudioClips(track, timings, options, originalId => {
        let id;
        do { id = `${originalId.slice(0, 40)}-cut-${++counter}`; } while (ids.has(id));
        ids.add(id);
        return id;
    });
}

/**
 * Deterministic Timeline Solver.
 * Groups contiguous 'crawl' blocks into Crawl Runs and 'card' blocks into Card Segments.
 * Resolves exact [startSec, endSec] for every block, every run, per-section auto-column
 * placement (with automatic vertical clearance so centered sections never collide with
 * disappearing side media), every block-anchored clip, and every jump marker.
 */
function solveTimeline(project, measuredHeights = {}) {
    if (project.mode === 'presentation') return presentationMode.solvePresentation(project);
    const canvasH = project.canvas?.height || 1080;
    const timing = project.timing || {};
    const leadIn = timing.leadInSec ?? 0.5;
    const leadOut = timing.leadOutSec ?? 1.0;
    const reflowCfg = project.theme?.autoReflow || {};
    const reflowEnabled = reflowCfg.enabled !== false;
    const reflowMode = reflowCfg.mode === 'glide' ? 'glide' : 'per-section';

    const enabledBlocks = (project.blocks || []).filter(b => b.enabled !== false);

    // Pre-pass: identify blocks directly anchored by visible side-pushing clips
    const blockAnchoredZones = {};
    if (reflowEnabled) {
        for (const track of (project.tracks || [])) {
            if (!track.visible) continue;
            for (const clip of (track.clips || [])) {
                const pz = clipPushZone(clip, track);
                if (pz === 'none' || clip.timingMode !== 'block' || !clip.anchorBlockId) continue;
                const startIdx = enabledBlocks.findIndex(b => b.id === clip.anchorBlockId);
                if (startIdx < 0) continue;
                const spanN = Math.max(1, Number(clip.anchorSpanBlocks) || 1);
                for (let k = 0; k < spanN && startIdx + k < enabledBlocks.length; k++) {
                    blockAnchoredZones[enabledBlocks[startIdx + k].id] = pz;
                }
            }
        }
    }

    function computePass(blockZones, extraClearanceByBlock = {}, blockBoundsByBlock = {}) {
        const segments = [];
        let currentCrawl = null;

        for (const block of enabledBlocks) {
            const zone = block.zoneOverride && block.zoneOverride !== 'auto'
                ? block.zoneOverride
                : (blockZones[block.id] || 'center');
            const zoneBounds = blockBoundsByBlock[block.id] || null;
            if (block.presentation === 'card') {
                currentCrawl = null;
                segments.push({
                    kind: 'card',
                    id: `seg-${block.id}`,
                    blockId: block.id,
                    block,
                    zone,
                    zoneBounds,
                    durationSec: Math.max(0.5, Number(block.duration) || 4.5)
                });
            } else {
                if (!currentCrawl) {
                    currentCrawl = {
                        kind: 'crawl',
                        id: `run-${segments.length + 1}`,
                        blocks: [],
                        blockMetrics: [],
                        contentHeight: 0,
                        travelDistance: 0,
                        durationSec: 0
                    };
                    segments.push(currentCrawl);
                }
                const clearanceTopPx = Math.max(0, Math.round(Number(extraClearanceByBlock[block.id]) || 0));
                currentCrawl.contentHeight += clearanceTopPx;
                const h = Number(measuredHeights[block.id]) > 0
                    ? Number(measuredHeights[block.id])
                    : estimateBlockHeight(block, project);
                currentCrawl.blockMetrics.push({
                    blockId: block.id,
                    block,
                    zone,
                    zoneBounds,
                    clearanceTopPx,
                    offsetY: currentCrawl.contentHeight,
                    height: h
                });
                currentCrawl.blocks.push(block);
                currentCrawl.contentHeight += h;
            }
        }

        const totalCardSec = segments.filter(s => s.kind === 'card').reduce((acc, s) => acc + s.durationSec, 0);
        const crawlRuns = segments.filter(s => s.kind === 'crawl');
        let totalCrawlTravel = 0;
        for (const run of crawlRuns) {
            run.travelDistance = canvasH + Math.max(120, run.contentHeight);
            totalCrawlTravel += run.travelDistance;
        }

        let effectiveSpeed = Math.max(15, Number(timing.speedPxPerSec) || 95);
        if (timing.mode === 'duration' && crawlRuns.length > 0) {
            const targetTotal = Math.max(5, Number(timing.targetDurationSec) || 45);
            const availableForCrawl = Math.max(2, targetTotal - leadIn - leadOut - totalCardSec);
            effectiveSpeed = Math.max(10, totalCrawlTravel / availableForCrawl);
        }

        for (const run of crawlRuns) {
            run.speedPxPerSec = effectiveSpeed;
            run.durationSec = run.travelDistance / effectiveSpeed;
        }

        let cursor = leadIn;
        const blockTimings = {};
        const markers = [];

        for (const seg of segments) {
            seg.startSec = cursor;
            seg.endSec = cursor + seg.durationSec;
            if (seg.kind === 'card') {
                blockTimings[seg.blockId] = {
                    kind: 'card',
                    segmentId: seg.id,
                    zone: seg.zone,
                    zoneBounds: seg.zoneBounds,
                    startSec: seg.startSec,
                    endSec: seg.endSec,
                    centerSec: (seg.startSec + seg.endSec) * 0.5,
                    durationSec: seg.durationSec
                };
                if (seg.block.marker) {
                    markers.push({ name: seg.block.marker, timeSec: seg.startSec, blockId: seg.blockId });
                }
            } else {
                for (const bm of seg.blockMetrics) {
                    const enterSec = seg.startSec + bm.offsetY / seg.speedPxPerSec;
                    const centerSec = seg.startSec + (bm.offsetY + bm.height * 0.5 + canvasH * 0.5) / seg.speedPxPerSec;
                    const exitSec = seg.startSec + (bm.offsetY + bm.height + canvasH) / seg.speedPxPerSec;
                    const focusStart = seg.startSec + Math.max(0, bm.offsetY + canvasH * 0.12) / seg.speedPxPerSec;
                    const focusEnd = seg.startSec + (bm.offsetY + bm.height + canvasH * 0.52) / seg.speedPxPerSec;
                    blockTimings[bm.blockId] = {
                        kind: 'crawl',
                        segmentId: seg.id,
                        zone: bm.zone,
                        zoneBounds: bm.zoneBounds,
                        clearanceTopPx: bm.clearanceTopPx,
                        startSec: enterSec,
                        endSec: exitSec,
                        focusStartSec: focusStart,
                        focusEndSec: focusEnd,
                        centerSec,
                        durationSec: Math.max(0.5, exitSec - enterSec),
                        offsetY: bm.offsetY,
                        height: bm.height,
                        runStartSec: seg.startSec,
                        runSpeed: seg.speedPxPerSec
                    };
                    if (bm.block.marker) {
                        markers.push({ name: bm.block.marker, timeSec: focusStart, blockId: bm.blockId });
                    }
                }
            }
            cursor = seg.endSec;
        }

        const sequenceEndSec = cursor + leadOut;

        const resolvedClips = [];
        let maxClipEnd = 0;
        for (const track of (project.tracks || [])) {
            if (!track.visible) continue;
            for (const clip of (track.clips || [])) {
                if (clip.enabled === false) continue;
                const { startSec, durationSec, endSec } = resolveClipTiming(clip, blockTimings, enabledBlocks);
                if (endSec > maxClipEnd) maxClipEnd = endSec;

                resolvedClips.push({
                    trackId: track.id,
                    trackName: track.name,
                    layer: track.layer,
                    clip,
                    startSec,
                    endSec,
                    durationSec,
                    pushTargetZone: clipPushZone(clip, track)
                });
            }
        }

        const totalDurationSec = Math.max(
            timing.mode === 'duration' ? (Number(timing.targetDurationSec) || 10) : 0,
            sequenceEndSec,
            maxClipEnd + 0.25,
            2
        );

        return {
            segments,
            crawlRuns,
            blockTimings,
            resolvedClips,
            markers,
            effectiveSpeed,
            sequenceEndSec,
            totalDurationSec
        };
    }

    // Pass 1: initial layout with block-anchored zones
    const initialZones = { ...blockAnchoredZones };
    let solved = computePass(initialZones);

    // Pass 2 (Per-Section Auto-Center): mathematically guarantee ZERO overlap between any
    // side-pushing clip and any credit block by checking exact vertical band intersection
    // [tEnterBand, tExitBand] and computing exact remaining horizontal clear width beside the clip.
    if (reflowEnabled && reflowMode === 'per-section') {
        const finalZones = { ...initialZones };
        const blockBounds = {};
        const sideClips = solved.resolvedClips.filter(rc => rc.pushTargetZone !== 'none');

        const recordBound = (blockId, rc) => {
            const x = Number(rc.clip.x) || 0;
            const w = Number(rc.clip.width) || 40;
            const prev = blockBounds[blockId] || { leftEdgePct: 0, rightEdgePct: 100 };
            if (rc.pushTargetZone === 'right') {
                prev.leftEdgePct = Math.max(prev.leftEdgePct, Math.min(70, x + w));
            } else if (rc.pushTargetZone === 'left') {
                prev.rightEdgePct = Math.min(prev.rightEdgePct, Math.max(30, x));
            }
            blockBounds[blockId] = prev;
        };

        if (sideClips.length) {
            // Record horizontal bounds for block-anchored clips first
            for (const rc of sideClips) {
                if (rc.clip.timingMode !== 'block' || !rc.clip.anchorBlockId) continue;
                const startIdx = enabledBlocks.findIndex(b => b.id === rc.clip.anchorBlockId);
                if (startIdx < 0) continue;
                const spanN = Math.max(1, Number(rc.clip.anchorSpanBlocks) || 1);
                for (let k = 0; k < spanN && startIdx + k < enabledBlocks.length; k++) {
                    recordBound(enabledBlocks[startIdx + k].id, rc);
                }
            }

            // Check exact screen-band intersection for timecode side clips (and shifted/unanchored block clips)
            const anchoredClipIds = new Set();
            for (const rc of sideClips) {
                if (rc.clip.timingMode === 'block' && rc.clip.anchorBlockId && enabledBlocks.some(b => b.id === rc.clip.anchorBlockId)) {
                    if (Math.abs(Number(rc.clip.anchorOffsetSec) || 0) < 0.05) {
                        anchoredClipIds.add(rc.clip.id);
                    }
                }
            }
            for (const block of enabledBlocks) {
                if (block.zoneOverride && block.zoneOverride !== 'auto') {
                    finalZones[block.id] = block.zoneOverride;
                    continue;
                }
                const bt = solved.blockTimings[block.id];
                if (!bt) continue;
                for (const rc of sideClips) {
                    if (anchoredClipIds.has(rc.clip.id)) continue;
                    if (bt.kind === 'card') {
                        if (bt.endSec > rc.startSec + 0.1 && bt.startSec < rc.endSec - 0.1) {
                            finalZones[block.id] = rc.pushTargetZone;
                            recordBound(block.id, rc);
                        }
                    } else {
                        const clipTopY = ((Number(rc.clip.y) || 0) / 100) * canvasH;
                        const clipBotY = Math.min(canvasH, (((Number(rc.clip.y) || 0) + (Number(rc.clip.height) || 70)) / 100) * canvasH);
                        const tEnterBand = bt.runStartSec + (bt.offsetY + Math.max(0, canvasH - clipBotY)) / bt.runSpeed;
                        const tExitBand = bt.runStartSec + (bt.offsetY + bt.height + Math.max(0, canvasH - clipTopY)) / bt.runSpeed;
                        // Only blocks that actually enter the clip's vertical band BEFORE the clip ends move aside;
                        // the next block entering AFTER the clip ends stays cleanly centered!
                        if (tExitBand > rc.startSec + 0.1 && tEnterBand < rc.endSec - 0.1) {
                            finalZones[block.id] = rc.pushTargetZone;
                            recordBound(block.id, rc);
                        }
                    }
                }
            }

            // Re-run with finalized per-block zones & bounds, then compute cumulative vertical clearance
            // where a side-column block transitions back to a centered section!
            const zonedSolved = computePass(finalZones, {}, blockBounds);
            const clearanceMap = {};
            const resolvedSideClips = zonedSolved.resolvedClips.filter(rc => rc.pushTargetZone !== 'none');

            for (const run of zonedSolved.crawlRuns) {
                let cumulativeClearancePx = 0;
                for (let i = 1; i < run.blockMetrics.length; i++) {
                    const prevBm = run.blockMetrics[i - 1];
                    const curBm = run.blockMetrics[i];
                    if (prevBm.zone !== 'center' && curBm.zone === 'center') {
                        const prevBt = zonedSolved.blockTimings[prevBm.blockId];
                        let latestClipEnd = 0;
                        let lowestClipBottomY = canvasH * 0.85;
                        for (const rc of resolvedSideClips) {
                            if (rc.pushTargetZone !== prevBm.zone) continue;
                            const coversPrev = rc.clip.timingMode === 'block'
                                ? (rc.endSec >= prevBt.focusStartSec && rc.startSec <= prevBt.focusEndSec + 0.5)
                                : (rc.endSec > prevBt.startSec && rc.startSec < prevBt.endSec);
                            if (coversPrev && rc.endSec > latestClipEnd) {
                                latestClipEnd = rc.endSec;
                                lowestClipBottomY = Math.min(canvasH, ((Number(rc.clip.y) || 0) + (Number(rc.clip.height) || 70)) / 100 * canvasH);
                            }
                        }
                        if (latestClipEnd > 0) {
                            const reachClipBandSec = run.startSec + (curBm.offsetY + cumulativeClearancePx + Math.max(0, canvasH - lowestClipBottomY)) / run.speedPxPerSec;
                            const neededDelaySec = Math.max(0, latestClipEnd - reachClipBandSec + 0.15);
                            if (neededDelaySec > 0.05) {
                                const addPx = Math.min(Math.round(canvasH * 1.1), Math.round(neededDelaySec * run.speedPxPerSec));
                                clearanceMap[curBm.blockId] = addPx;
                                cumulativeClearancePx += addPx;
                            }
                        }
                    }
                }
            }

            solved = computePass(finalZones, clearanceMap, blockBounds);
        }
    }

    return solved;
}

/**
 * Computes horizontal reflow state at time `t`.
 * - In 'per-section' mode (default): each block is permanently positioned in its solved column
 *   (Center / Left / Right) with zero jarring sideways glide mid-scroll; the credits column
 *   wrapper stays locked at 100% width centered while we report the active section's zone.
 * - In 'glide' mode: smoothly eases the entire credits column horizontally as side clips enter/exit.
 */
function evaluateReflowState(t, solved, project) {
    const reflowCfg = project.theme?.autoReflow || {};
    const enabled = reflowCfg.enabled !== false;
    const mode = reflowCfg.mode === 'glide' ? 'glide' : 'per-section';
    const transSec = Math.max(0.15, Number(reflowCfg.transitionSec) || 0.85);
    const splitRatio = clamp(reflowCfg.splitRatio, 35, 65, 50) / 100;

    if (!enabled) {
        return { mode, zone: 'center', shiftNorm: 0, widthRatio: 1, centerXPercent: 50, activePusherIds: [] };
    }

    if (mode === 'per-section') {
        // Report which column the currently focused credit section is using (for Stage status pill)
        let activeZone = 'center';
        const activePusherIds = [];
        for (const rc of solved.resolvedClips) {
            if (rc.pushTargetZone !== 'none' && t >= rc.startSec && t <= rc.endSec) {
                activePusherIds.push(rc.clip.id);
                activeZone = rc.pushTargetZone;
            }
        }
        return {
            mode: 'per-section',
            zone: activeZone,
            shiftNorm: 0,
            widthRatio: 1,
            centerXPercent: 50,
            activePusherIds
        };
    }

    // Smooth Glide mode
    for (const seg of solved.segments) {
        if (seg.kind === 'card' && t >= seg.startSec && t <= seg.endSec) {
            const ov = seg.block.zoneOverride;
            if (ov === 'left' || ov === 'right' || ov === 'center') {
                const shiftNorm = ov === 'left' ? -1 : ov === 'right' ? 1 : 0;
                const widthRatio = ov === 'center' ? 1 : splitRatio;
                const centerXPercent = ov === 'center' ? 50 : (ov === 'left' ? (splitRatio * 50) : (100 - splitRatio * 50));
                return { mode: 'glide', zone: ov, shiftNorm, widthRatio, centerXPercent, activePusherIds: [] };
            }
        }
    }

    let leftInfluence = 0;
    let rightInfluence = 0;
    const activePusherIds = [];

    for (const rc of solved.resolvedClips) {
        if (rc.pushTargetZone === 'none') continue;
        const enterLead = Math.min(transSec * 0.5, 0.5);
        const windowStart = Math.max(0, rc.startSec - enterLead);
        const windowEnd = rc.endSec + transSec * 0.35;
        if (t < windowStart || t > windowEnd) continue;

        let weight = 1;
        const inEnd = windowStart + transSec;
        const outStart = Math.max(inEnd, windowEnd - transSec);
        if (t < inEnd) {
            weight = easeInOutCubic((t - windowStart) / Math.max(0.05, inEnd - windowStart));
        } else if (t > outStart) {
            weight = 1 - easeInOutCubic((t - outStart) / Math.max(0.05, windowEnd - outStart));
        }

        if (weight > 0.001) {
            activePusherIds.push(rc.clip.id);
            if (rc.pushTargetZone === 'right') rightInfluence = Math.max(rightInfluence, weight);
            if (rc.pushTargetZone === 'left') leftInfluence = Math.max(leftInfluence, weight);
        }
    }

    const shiftNorm = Math.max(-1, Math.min(1, rightInfluence - leftInfluence));
    const absShift = Math.abs(shiftNorm);
    const widthRatio = 1 - absShift * (1 - splitRatio);
    const targetHalfCenter = 50 * splitRatio;
    const centerXPercent = 50 + shiftNorm * (50 - targetHalfCenter);
    const zone = absShift < 0.05 ? 'center' : (shiftNorm > 0 ? 'right' : 'left');

    return {
        mode: 'glide',
        zone,
        shiftNorm,
        widthRatio,
        centerXPercent,
        activePusherIds
    };
}

function evaluateTransition(type, progress, isExit) {
    // progress: 0 -> fully hidden, 1 -> fully visible
    const p = Math.max(0, Math.min(1, progress));
    const inv = 1 - p;
    const dirSign = isExit ? -1 : 1;
    const res = { opacity: 1, translateX: 0, translateY: 0, scale: 1, blur: 0, clipPath: '' };
    switch (type) {
        case 'none':
            res.opacity = 1;
            break;
        case 'fade':
            res.opacity = p;
            break;
        case 'slide-up':
            res.opacity = p;
            res.translateY = inv * 56 * dirSign;
            break;
        case 'slide-down':
            res.opacity = p;
            res.translateY = -inv * 56 * dirSign;
            break;
        case 'slide-left':
            res.opacity = p;
            res.translateX = inv * 90 * dirSign;
            break;
        case 'slide-right':
            res.opacity = p;
            res.translateX = -inv * 90 * dirSign;
            break;
        case 'zoom':
            res.opacity = p;
            res.scale = 1 - inv * (isExit ? -0.08 : 0.12);
            break;
        case 'blur':
            res.opacity = p;
            res.blur = inv * 14;
            res.scale = 1 + inv * 0.04;
            break;
        case 'wipe': {
            const pct = Math.round(inv * 100);
            res.clipPath = isExit ? `inset(0 0 0 ${pct}%)` : `inset(0 ${pct}% 0 0)`;
            break;
        }
        default:
            res.opacity = p;
            break;
    }
    return res;
}

function evaluateMediaMotion(mode, localT, dur, speed = 1, tile = false) {
    const m = mode || 'none';
    const spd = Math.max(0.1, Number(speed) || 1);
    const frac = dur > 0 ? Math.max(0, Math.min(1, localT / dur)) : 0;
    let scale = 1;
    let xPct = 0;
    let yPct = 0;
    let rotDeg = 0;
    let tileX = 0;
    let tileY = 0;
    const scrollPxPerSec = 90 * spd;

    if (tile && (m.startsWith('scroll-') || m === 'parallax-up')) {
        if (m === 'scroll-up' || m === 'parallax-up') tileY = -(localT * scrollPxPerSec);
        else if (m === 'scroll-down') tileY = localT * scrollPxPerSec;
        else if (m === 'scroll-left') tileX = -(localT * scrollPxPerSec);
        else if (m === 'scroll-right') tileX = localT * scrollPxPerSec;
        else if (m === 'scroll-diag-ul') { tileX = -(localT * scrollPxPerSec * 0.72); tileY = -(localT * scrollPxPerSec * 0.72); }
        else if (m === 'scroll-diag-dr') { tileX = localT * scrollPxPerSec * 0.72; tileY = localT * scrollPxPerSec * 0.72; }
        return { scale, xPct, yPct, rotDeg, tileX, tileY };
    }

    const span = Math.min(18, 8 * spd);
    switch (m) {
        case 'zoom-in':
            scale = 1 + frac * Math.min(0.45, 0.14 * spd);
            break;
        case 'zoom-out': {
            const extra = Math.min(0.45, 0.14 * spd);
            scale = (1 + extra) - frac * extra;
            break;
        }
        case 'pan-left':
            scale = 1.14;
            xPct = (0.5 - frac) * span;
            break;
        case 'pan-right':
            scale = 1.14;
            xPct = (frac - 0.5) * span;
            break;
        case 'scroll-up':
        case 'parallax-up':
            scale = 1.24;
            yPct = (0.5 - frac) * Math.min(20, 12 * spd);
            break;
        case 'scroll-down':
            scale = 1.24;
            yPct = (frac - 0.5) * Math.min(20, 12 * spd);
            break;
        case 'scroll-left':
            scale = 1.24;
            xPct = (0.5 - frac) * Math.min(20, 12 * spd);
            break;
        case 'scroll-right':
            scale = 1.24;
            xPct = (frac - 0.5) * Math.min(20, 12 * spd);
            break;
        case 'scroll-diag-ul':
            scale = 1.28;
            xPct = (0.5 - frac) * Math.min(18, 10 * spd);
            yPct = (0.5 - frac) * Math.min(18, 10 * spd);
            break;
        case 'scroll-diag-dr':
            scale = 1.28;
            xPct = (frac - 0.5) * Math.min(18, 10 * spd);
            yPct = (frac - 0.5) * Math.min(18, 10 * spd);
            break;
        case 'float':
            scale = 1.06;
            yPct = Math.sin(localT * 1.15 * spd) * 2.4;
            xPct = Math.cos(localT * 0.72 * spd) * 1.2;
            break;
        case 'sway':
            scale = 1.08;
            rotDeg = Math.sin(localT * 1.1 * spd) * 2.6;
            break;
        case 'breathe':
            scale = 1.04 + Math.sin(localT * 1.3 * spd) * 0.04;
            break;
        default:
            break;
    }
    return { scale, xPct, yPct, rotDeg, tileX, tileY };
}

function evaluateClipScrollPath(path, localT, dur, speed, canvasW, canvasH, clip) {
    const mode = path || 'none';
    if (mode === 'none') return { dx: 0, dy: 0, rotDeg: 0 };
    const spd = Math.max(0.1, Number(speed) || 1);
    const frac = dur > 0 ? Math.max(0, Math.min(1, localT / dur)) : 0;
    const clipW = ((Number(clip.width) || 30) / 100) * canvasW;
    const clipH = ((Number(clip.height) || 30) / 100) * canvasH;
    const baseX = ((Number(clip.x) || 0) / 100) * canvasW;
    const baseY = ((Number(clip.y) || 0) / 100) * canvasH;

    switch (mode) {
        case 'bottom-to-top': {
            const startY = canvasH + 24;
            const endY = -clipH - 24;
            const curY = startY + (endY - startY) * Math.min(1, frac * spd);
            return { dx: 0, dy: curY - baseY, rotDeg: 0 };
        }
        case 'top-to-bottom': {
            const startY = -clipH - 24;
            const endY = canvasH + 24;
            const curY = startY + (endY - startY) * Math.min(1, frac * spd);
            return { dx: 0, dy: curY - baseY, rotDeg: 0 };
        }
        case 'left-to-right': {
            const startX = -clipW - 24;
            const endX = canvasW + 24;
            const curX = startX + (endX - startX) * Math.min(1, frac * spd);
            return { dx: curX - baseX, dy: 0, rotDeg: 0 };
        }
        case 'right-to-left': {
            const startX = canvasW + 24;
            const endX = -clipW - 24;
            const curX = startX + (endX - startX) * Math.min(1, frac * spd);
            return { dx: curX - baseX, dy: 0, rotDeg: 0 };
        }
        case 'diag-up-left': {
            const p = Math.min(1, frac * spd);
            const curX = (canvasW + 24) + ((-clipW - 24) - (canvasW + 24)) * p;
            const curY = (canvasH + 24) + ((-clipH - 24) - (canvasH + 24)) * p;
            return { dx: curX - baseX, dy: curY - baseY, rotDeg: 0 };
        }
        case 'diag-down-right': {
            const p = Math.min(1, frac * spd);
            const curX = (-clipW - 24) + ((canvasW + 24) - (-clipW - 24)) * p;
            const curY = (-clipH - 24) + ((canvasH + 24) - (-clipH - 24)) * p;
            return { dx: curX - baseX, dy: curY - baseY, rotDeg: 0 };
        }
        case 'float-bob':
            return {
                dx: Math.cos(localT * 0.9 * spd) * 14,
                dy: Math.sin(localT * 1.6 * spd) * 18,
                rotDeg: Math.sin(localT * 0.8 * spd) * 2.2
            };
        case 'sway-pendulum':
            return {
                dx: Math.sin(localT * 1.4 * spd) * 12,
                dy: Math.abs(Math.cos(localT * 1.4 * spd)) * 5,
                rotDeg: Math.sin(localT * 1.4 * spd) * 8
            };
        case 'orbit-drift':
            return {
                dx: Math.cos(localT * 1.1 * spd) * 34,
                dy: Math.sin(localT * 1.1 * spd) * 22,
                rotDeg: 0
            };
        default:
            return { dx: 0, dy: 0, rotDeg: 0 };
    }
}

function evaluateEdgeAttachmentTransform(att, tSec) {
    if (!att || !att.enabled) return '';
    const t = Number(tSec) || 0;
    const spd = Math.max(0.1, Number(att.animSpeed) || 1);
    const ox = Number(att.offsetX) || 0;
    const oy = Number(att.offsetY) || 0;
    const flip = att.flipX ? -1 : 1;
    let dx = 0;
    let dy = 0;
    let rot = 0;
    let sx = flip;
    let sy = 1;

    switch (att.anim || 'hang-swing') {
        case 'hang-swing':
            rot = Math.sin(t * 2.2 * spd) * 14;
            dy = Math.abs(Math.sin(t * 2.2 * spd)) * 3;
            break;
        case 'peek-bob':
            dx = Math.sin(t * 1.8 * spd) * 10;
            rot = Math.sin(t * 1.8 * spd) * 6;
            break;
        case 'bounce': {
            const s = Math.abs(Math.sin(t * 3.2 * spd));
            dy = -s * 18;
            sy = 1 + (s - 0.5) * 0.08;
            sx = flip * (1 - (s - 0.5) * 0.05);
            break;
        }
        case 'float':
            dy = Math.sin(t * 1.8 * spd) * 12;
            dx = Math.cos(t * 1.1 * spd) * 5;
            rot = Math.sin(t * 1.1 * spd) * 4;
            break;
        case 'wiggle':
            rot = Math.sin(t * 6.0 * spd) * 9;
            break;
        case 'walk-across': {
            const cycle = (t * 0.45 * spd) % 2;
            const pingPong = cycle <= 1 ? cycle : (2 - cycle);
            dx = (pingPong - 0.5) * 260;
            dy = -Math.abs(Math.sin(t * 7.5 * spd)) * 7;
            rot = Math.sin(t * 7.5 * spd) * 5;
            sx = (cycle <= 1 ? 1 : -1) * flip;
            break;
        }
        default:
            break;
    }
    return `translate3d(${(ox + dx).toFixed(2)}px, ${(oy + dy).toFixed(2)}px, 0) rotate(${rot.toFixed(2)}deg) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
}

function computeAudioEnvelope(localTimeSec, durationSec, fadeInSec = 0, fadeOutSec = 0) {
    const dur = Math.max(audioEditing.MIN_AUDIO_SEC, Number(durationSec) || audioEditing.MIN_AUDIO_SEC);
    const localT = Math.max(0, Math.min(dur, Number(localTimeSec) || 0));
    const fadeIn = Math.max(0, Math.min(Number(fadeInSec) || 0, dur * 0.5));
    const fadeOut = Math.max(0, Math.min(Number(fadeOutSec) || 0, dur * 0.5));
    let gain = 1;
    if (fadeIn > 0.001 && localT < fadeIn) {
        gain = Math.min(gain, localT / fadeIn);
    }
    if (fadeOut > 0.001 && localT > dur - fadeOut) {
        gain = Math.min(gain, (dur - localT) / fadeOut);
    }
    return Math.max(0, Math.min(1, gain));
}

/**
 * Evaluates the complete visual state of the Credit Suite at timestamp `tSec`.
 */
function evaluateFrame(tSec, solved, project) {
    const durationSec = solved.totalDurationSec || 1;
    const endBehavior = project.timing?.endBehavior || 'hold';
    let t = Number(tSec) || 0;
    let ended = false;

    if (t < 0) t = 0;
    if (t >= durationSec) {
        if (project.timing?.loop || endBehavior === 'loop') {
            t = t % durationSec;
        } else {
            ended = true;
            t = durationSec;
        }
    }

    const canvasW = project.canvas?.width || 1920;
    const canvasH = project.canvas?.height || 1080;
    const reflow = evaluateReflowState(t, solved, project);
    const activeRuns = [];
    const activeCards = [];

    const isLooping = Boolean(project.timing?.loop || endBehavior === 'loop');
    const clearOnEnd = ended && endBehavior === 'clear';

    if (!clearOnEnd) {
        const lastSeg = solved.segments[solved.segments.length - 1];
        for (const seg of solved.segments) {
            const isLast = seg === lastSeg;
            if (seg.kind === 'crawl') {
                const inRange = t >= seg.startSec && (isLast ? t <= seg.endSec : t < seg.endSec);
                if (inRange) {
                    const localT = Math.max(0, Math.min(seg.durationSec, t - seg.startSec));
                    const scrollY = canvasH - localT * seg.speedPxPerSec;
                    activeRuns.push({
                        runId: seg.id,
                        scrollY,
                        progress: seg.durationSec > 0 ? localT / seg.durationSec : 1
                    });
                }
            } else if (seg.kind === 'card') {
                const isHoldLastCard = !isLooping && endBehavior === 'hold' && isLast;
                const inRange = isHoldLastCard
                    ? (t >= seg.startSec)
                    : (t >= seg.startSec && (isLast ? t <= seg.endSec : t < seg.endSec));
                if (inRange) {
                    const localT = Math.max(0, Math.min(seg.durationSec, t - seg.startSec));
                    const inSec = Math.min(seg.block.transitionInSec ?? seg.block.transitionSec ?? 0.75, seg.durationSec * 0.48);
                    const outSec = Math.min(seg.block.transitionOutSec ?? seg.block.transitionSec ?? 0.75, seg.durationSec * 0.48);
                    let fx = { opacity: 1, translateX: 0, translateY: 0, scale: 1, blur: 0, clipPath: '' };
                    if (localT < inSec && inSec > 0) {
                        fx = evaluateTransition(seg.block.transitionIn || 'fade', easeOutCubic(localT / inSec), false);
                    } else if (!isHoldLastCard && localT > seg.durationSec - outSec && outSec > 0) {
                        fx = evaluateTransition(seg.block.transitionOut || 'fade', easeOutCubic((seg.durationSec - localT) / outSec), true);
                    }
                    activeCards.push({
                        blockId: seg.blockId,
                        segmentId: seg.id,
                        localTime: localT,
                        ...fx
                    });
                }
            }
        }
    }

    const activeClips = [];
    const activeAudio = [];
    if (!clearOnEnd) {
        for (const rc of solved.resolvedClips) {
            const c = rc.clip;
            const isAudio = rc.layer === 'audio' || c.elementType === 'audio';
            const clipEndMatch = rc.endSec >= durationSec - 0.001 ? t <= rc.endSec : t < rc.endSec;
            if (t < rc.startSec || !clipEndMatch) continue;
            const localT = t - rc.startSec;
            const dur = rc.durationSec;

            if (isAudio) {
                const env = computeAudioEnvelope(localT + (c.audioFadeOffsetSec || 0),
                    c.audioFadeDurationSec || dur, c.audioFadeInSec, c.audioFadeOutSec);
                const automation = audioEditing.evaluateAudioAutomation(c.audioGainPoints, localT);
                const baseVol = Math.max(0, Math.min(1, (c.audioVolume ?? 80) / 100));
                const isEndedSilent = ended && !isLooping;
                const mediaTime = (Number(c.audioStartSec) || 0) + localT * (Number(c.audioRate) || 1);
                activeAudio.push({
                    trackId: rc.trackId,
                    clip: c,
                    startSec: rc.startSec,
                    endSec: rc.endSec,
                    localTime: localT,
                    duration: dur,
                    mediaTime,
                    gain: (c.audioMuted || isEndedSilent) ? 0 : (baseVol * env * automation),
                    muted: Boolean(c.audioMuted || isEndedSilent)
                });
                continue;
            }

            const inSec = Math.min(c.enterSec || 0, dur * 0.45);
            const outSec = Math.min(c.exitSec || 0, dur * 0.45);

            let fx = { opacity: 1, translateX: 0, translateY: 0, scale: 1, blur: 0, clipPath: '' };
            if (inSec > 0 && localT < inSec) {
                fx = evaluateTransition(c.enterAnim || 'fade', easeOutCubic(localT / inSec), false);
            } else if (outSec > 0 && localT > dur - outSec) {
                fx = evaluateTransition(c.exitAnim || 'fade', easeOutCubic((dur - localT) / outSec), true);
            }

            // Inner media motion (Ken Burns, directional scrolls, ambient float/sway/breathe, seamless tile)
            const innerMotion = evaluateMediaMotion(c.kenBurns, localT, dur, c.motionSpeed || 1, Boolean(c.motionTile));
            // Whole-clip scrolling path (bottom-to-top, top-to-bottom, left-to-right, right-to-left, orbit, float)
            const pathDelta = evaluateClipScrollPath(c.clipScrollPath, localT, dur, c.clipScrollSpeed || 1, canvasW, canvasH, c);

            const mediaTime = (Number(c.videoStartSec) || 0) + localT * (Number(c.videoRate) || 1);

            activeClips.push({
                trackId: rc.trackId,
                layer: rc.layer,
                clip: c,
                localTime: localT,
                duration: dur,
                mediaTime,
                opacity: (c.opacity ?? 1) * fx.opacity,
                translateX: fx.translateX + pathDelta.dx,
                translateY: fx.translateY + pathDelta.dy,
                pathRotDeg: pathDelta.rotDeg,
                scale: fx.scale,
                blur: fx.blur,
                clipPath: fx.clipPath,
                kbScale: innerMotion.scale,
                kbX: innerMotion.xPct,
                kbY: innerMotion.yPct,
                kbRotDeg: innerMotion.rotDeg,
                tileX: innerMotion.tileX,
                tileY: innerMotion.tileY
            });
        }
    }

    // Background media motion (for Background Image/Video scrolling & ambient FX)
    const bgMotion = evaluateMediaMotion(
        project.background?.mediaMotion || 'none',
        t,
        durationSec,
        project.background?.mediaMotionSpeed || 1,
        Boolean(project.background?.mediaTile)
    );

    return {
        timeSec: t,
        durationSec,
        progress: durationSec > 0 ? t / durationSec : 0,
        ended,
        reflow,
        bgMotion,
        activeRuns,
        activeCards,
        activeClips,
        activeAudio
    };
}

function formatSrtTimestamp(sec) {
    const msTotal = Math.max(0, Math.round(sec * 1000));
    const h = Math.floor(msTotal / 3600000);
    const m = Math.floor((msTotal % 3600000) / 60000);
    const s = Math.floor((msTotal % 60000) / 1000);
    const ms = msTotal % 1000;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

function getBlockPlainText(block) {
    if (!block || !block.enabled) return '';
    if (block.type === 'spacer' || block.type === 'divider') {
        if (!block.nativeCanvas?.elements?.length) return '';
    }
    const nativeLines = (block.nativeCanvas?.elements || [])
        .filter(e => e && e.visible !== false && ['text', 'markdown', 'random-text'].includes(e.type) && e.content)
        .map(e => String(e.content).trim())
        .filter(Boolean);
    if (block.nativeCanvas?.replacesLegacy === true) return nativeLines.join('\n');
    const lines = [];
    if (block.type === 'composite') {
        const compText = block.composite.elements.filter(e => e.enabled && ['text', 'number', 'shape'].includes(e.type)).map(e => e.text).filter(Boolean).join('\n');
        return [compText, ...nativeLines].filter(Boolean).join('\n');
    }
    if (block.title) lines.push(block.title.toUpperCase());
    if (block.subtitle) lines.push(block.subtitle);
    if (block.type === 'role-split') {
        const active = (block.rows || []).filter(r => r.checked !== false);
        active.forEach(r => lines.push([r.role, r.name].filter(Boolean).join(' — ')));
    } else if (block.type === 'roster') {
        const active = (block.names || []).filter(n => n.checked !== false);
        active.forEach(n => lines.push(n.editedName || n.name));
    } else if (block.type === 'logo-strip') {
        const labels = (block.logos || []).map(l => l.label).filter(Boolean);
        if (labels.length) lines.push(labels.join('  •  '));
    } else if (block.type === 'media') {
        if (block.caption) lines.push(block.caption);
    } else if (block.content) {
        lines.push(block.content.trim());
    }
    return [...lines, ...nativeLines].filter(Boolean).join('\n');
}

function generateSrt(project, solvedInput) {
    const solved = solvedInput || (project.mode === 'presentation' ? presentationMode.exportPresentationFrames(project) : solveTimeline(project));
    const entries = [];
    let index = 1;
    if (project.mode === 'presentation') {
        return solved.segments.filter(segment => getBlockPlainText(segment.block)).map(segment =>
            `${index++}\n${formatSrtTimestamp(segment.startSec)} --> ${formatSrtTimestamp(segment.endSec)}\n${getBlockPlainText(segment.block)}`
        ).join('\n\n');
    }
    for (const block of (project.blocks || [])) {
        if (!block.enabled) continue;
        const text = getBlockPlainText(block);
        if (!text) continue;
        const bt = solved.blockTimings[block.id];
        if (!bt) continue;
        const start = bt.kind === 'crawl' ? bt.focusStartSec : bt.startSec;
        const end = bt.kind === 'crawl' ? bt.focusEndSec : bt.endSec;
        entries.push(`${index}\n${formatSrtTimestamp(start)} --> ${formatSrtTimestamp(Math.max(start + 0.5, end))}\n${text}`);
        index++;
    }
    return entries.join('\n\n');
}

function generatePlainText(project) {
    return (project.blocks || [])
        .map(getBlockPlainText)
        .filter(Boolean)
        .join('\n\n');
}

function buildDefaultProjects() {
    const now = new Date().toISOString();
    return [
        normalizeProject({
            id: 'cinematic-feature',
            name: 'Cinematic Feature Credits',
            description: 'Modern film-grade credits combining Featured Cards, a Hollywood Role/Name crawl with automatic Side-Showcase reflow, 2-column auto-fit roster, sponsor strip, and closing card.',
            createdAt: now,
            updatedAt: now,
            canvas: { preset: '1080p', width: 1920, height: 1080, fps: 60, edgeFadeTop: 12, edgeFadeBottom: 12 },
            background: { type: 'gradient', color1: '#070910FF', color2: '#131826FF', angle: 180 },
            timing: { mode: 'speed', speedPxPerSec: 95, targetDurationSec: 45, leadInSec: 0.4, leadOutSec: 1.0, endBehavior: 'hold', autoplay: true, loop: false, resetOnVisible: true },
            theme: {
                preset: 'hollywood-classic',
                autoReflow: { enabled: true, transitionSec: 0.9, splitRatio: 52, gapPx: 48 }
            },
            blocks: [
                {
                    id: 'blk-opening',
                    type: 'featured',
                    presentation: 'card',
                    title: 'A STREAMPULSE ORIGINAL',
                    subtitle: 'Created Live With The Community',
                    content: 'DIRECTED & PRODUCED BY\nALEX RIVERA',
                    duration: 4.5,
                    transitionIn: 'fade',
                    transitionOut: 'fade',
                    transitionSec: 0.9,
                    marker: 'Opening'
                },
                {
                    id: 'blk-cast',
                    type: 'role-split',
                    presentation: 'crawl',
                    title: 'Cast & Crew',
                    subtitle: 'Principal Production Team',
                    marker: 'Cast & Crew',
                    rows: [
                        { id: 'r1', role: 'Executive Producer', name: 'Jordan Blake', checked: true },
                        { id: 'r2', role: 'Lead Director', name: 'Alex Rivera', checked: true },
                        { id: 'r3', role: 'Cinematography', name: 'Maya Chen', checked: true },
                        { id: 'r4', role: 'Motion Graphics', name: 'Devon Brooks', checked: true },
                        { id: 'r5', role: 'Audio Engineering', name: 'Samira Patel', checked: true },
                        { id: 'r6', role: 'Broadcast Technical Lead', name: 'Liam O\'Connor', checked: true }
                    ]
                },
                {
                    id: 'blk-div-1',
                    type: 'divider',
                    presentation: 'crawl',
                    dividerStyle: 'ornament'
                },
                {
                    id: 'blk-community',
                    type: 'roster',
                    presentation: 'crawl',
                    title: 'Special Thanks & Contributors',
                    subtitle: 'Featured Community Members',
                    columns: 2,
                    autoFitNames: true,
                    marker: 'Special Thanks',
                    names: [
                        { id: 'n1', name: 'Casey Morgan', checked: true },
                        { id: 'n2', name: 'Taylor Quinn', checked: true },
                        { id: 'n3', name: 'Riley Vance', checked: true },
                        { id: 'n4', name: 'Avery Sterling', checked: true },
                        { id: 'n5', name: 'Parker Hayes', checked: true },
                        { id: 'n6', name: 'Skylar Mercer', checked: true },
                        { id: 'n7', name: 'Rowan Ellis', checked: true },
                        { id: 'n8', name: 'Emerson Cross', checked: true }
                    ]
                },
                {
                    id: 'blk-split-bts',
                    type: 'split-row',
                    presentation: 'crawl',
                    title: 'Behind The Broadcast',
                    content: 'Filmed and streamed live at 60fps.\nEvery visual cue, transition, and frame dynamically orchestrated.',
                    mediaKind: 'icon',
                    mediaIcon: 'fa-solid fa-clapperboard',
                    mediaPosition: 'left',
                    mediaWidth: 160
                },
                {
                    id: 'blk-sponsors',
                    type: 'logo-strip',
                    presentation: 'crawl',
                    title: 'Built With',
                    logoHeight: 56,
                    logoGap: 56,
                    logos: [
                        { id: 'l1', iconClass: 'fa-solid fa-bolt', label: 'StreamPulse' },
                        { id: 'l2', iconClass: 'fa-solid fa-video', label: 'OBS Studio' },
                        { id: 'l3', iconClass: 'fa-solid fa-wand-magic-sparkles', label: 'Graphics & Credits Studio' }
                    ]
                },
                {
                    id: 'blk-legal',
                    type: 'paragraph',
                    presentation: 'crawl',
                    title: '',
                    content: 'All fictional names shown are demonstration placeholders.\nCustomize typography, borders, side media, and live variables in Graphics & Credits Studio.'
                },
                {
                    id: 'blk-outro',
                    type: 'featured',
                    presentation: 'card',
                    title: 'THANK YOU FOR WATCHING',
                    subtitle: 'See you on the next broadcast',
                    content: '',
                    duration: 4.5,
                    transitionIn: 'zoom',
                    transitionOut: 'fade',
                    transitionSec: 0.9,
                    marker: 'Ending'
                }
            ],
            tracks: [
                {
                    id: 'trk-side',
                    name: 'Side Showcase',
                    layer: 'side',
                    visible: true,
                    locked: false,
                    clips: [
                        {
                            id: 'clip-bts-card',
                            name: 'Production Reel Card (Auto-Reflow)',
                            elementType: 'shape',
                            timingMode: 'block',
                            anchorBlockId: 'blk-cast',
                            anchorOffsetSec: 0,
                            anchorSpanBlocks: 1,
                            startSec: 5.5,
                            durationSec: 11,
                            x: 5,
                            y: 16,
                            width: 40,
                            height: 68,
                            pushCredits: 'auto',
                            enterAnim: 'slide-left',
                            exitAnim: 'fade',
                            enterSec: 0.85,
                            exitSec: 0.85,
                            text: 'BEHIND THE SCENES',
                            subtext: 'Replace this card with any Video, Image, Slideshow, or Custom Element — credits automatically glide right while it plays, then return to center.',
                            iconClass: 'fa-solid fa-film',
                            iconColor: '#E5C07BFF',
                            fillColor: '#0F1524E6',
                            fillColor2: '#1C243AE6',
                            fillGradient: true,
                            borderRadius: 18,
                            borderStyle: 'corner-brackets',
                            borderWidth: 3,
                            borderColor: '#E5C07BFF',
                            borderColor2: '#38BDF8FF',
                            shadow: true
                        }
                    ]
                },
                {
                    id: 'trk-behind',
                    name: 'Backdrop FX',
                    layer: 'behind',
                    visible: true,
                    locked: false,
                    clips: []
                }
            ]
        }, 0),
        normalizeProject({
            id: 'broadcast-roll',
            name: 'Stream & Event Production Roll',
            description: 'Clean broadcast credits template pre-wired for transparent OBS overlay or quick MP4/WebM export.',
            createdAt: now,
            updatedAt: now,
            canvas: { preset: '1080p', width: 1920, height: 1080, fps: 60, edgeFadeTop: 10, edgeFadeBottom: 10 },
            background: { type: 'transparent', color1: '#0F172AFF', color2: '#1E293BFF', angle: 135 },
            timing: { mode: 'duration', speedPxPerSec: 100, targetDurationSec: 30, leadInSec: 0.25, leadOutSec: 0.75, endBehavior: 'clear', autoplay: true, loop: false, resetOnVisible: true },
            theme: { preset: 'broadcast-doc' },
            blocks: [
                {
                    id: 'blk-br-title',
                    type: 'featured',
                    presentation: 'card',
                    title: 'END OF BROADCAST',
                    subtitle: 'Thanks for tuning in',
                    duration: 3.5,
                    marker: 'Intro'
                },
                {
                    id: 'blk-br-crew',
                    type: 'role-split',
                    presentation: 'crawl',
                    title: 'Broadcast Team',
                    rows: [
                        { id: 'br1', role: 'Host', name: 'Channel Host', checked: true },
                        { id: 'br2', role: 'Moderation', name: 'Mod Team', checked: true },
                        { id: 'br3', role: 'Graphics & Overlays', name: 'StreamPulse', checked: true }
                    ]
                },
                {
                    id: 'blk-br-thanks',
                    type: 'section',
                    presentation: 'crawl',
                    title: 'Special Thanks',
                    columns: 1,
                    content: 'Everyone in chat tonight\nAll subscribers & supporters'
                }
            ],
            tracks: [
                { id: 'trk-side', name: 'Side Media & Visuals', layer: 'side', visible: true, locked: false, clips: [] },
                { id: 'trk-behind', name: 'Backdrop Layer', layer: 'behind', visible: true, locked: false, clips: [] }
            ]
        }, 1)
    ];
}

/**
 * Pure video synchronization decision helper shared by inline video blocks,
 * background videos, and timeline video track clips.
 * Prevents end-of-video ping-pong on non-looping videos and loop-seam drift jumps.
 */
function computeVideoSyncAction({
    mediaTime = 0,
    duration = NaN,
    currentTime = 0,
    paused = true,
    ended = false,
    seeking = false,
    readyState = 0,
    loop = true,
    autoplay = true,
    playing = false,
    deterministic = false,
    activeWindow = true,
    playDriftTolerance = 0.65,
    pauseDriftTolerance = 0.05
} = {}) {
    const safeMediaTime = Math.max(0, Number(mediaTime) || 0);
    const hasDur = Number.isFinite(duration) && duration > 0;
    const cur = Number.isFinite(currentTime) ? currentTime : 0;
    const canSeek = readyState >= 1 && !seeking;

    if (!activeWindow) {
        return { action: 'pause', seekTo: null, endedHold: false };
    }

    const atNonLoopEnd = !loop && hasDur && safeMediaTime >= duration - 0.03;
    let targetT = safeMediaTime;
    if (hasDur) {
        if (loop) {
            targetT = ((safeMediaTime % duration) + duration) % duration;
        } else {
            targetT = atNonLoopEnd ? Math.max(0, duration - 0.02) : Math.min(duration, safeMediaTime);
        }
    }

    const rawDiff = Math.abs(cur - targetT);
    const drift = (loop && hasDur) ? Math.min(rawDiff, Math.max(0, duration - rawDiff)) : rawDiff;

    if (atNonLoopEnd) {
        const alreadyAtEnd = ended || (hasDur && cur >= duration - 0.15);
        return {
            action: 'pause',
            seekTo: (canSeek && !alreadyAtEnd && rawDiff > 0.15) ? targetT : null,
            endedHold: true
        };
    }

    const shouldPlay = Boolean(playing) && !deterministic && Boolean(autoplay);
    if (!shouldPlay) {
        return {
            action: 'pause',
            seekTo: (canSeek && drift > pauseDriftTolerance) ? targetT : null,
            endedHold: false
        };
    }

    let seekTo = null;
    if (canSeek && (drift > playDriftTolerance || (ended && targetT < (hasDur ? duration - 0.1 : Infinity)))) {
        seekTo = targetT;
    }
    return {
        action: seeking ? 'noop' : 'play',
        seekTo,
        endedHold: false
    };
}

module.exports = {
    ...presentationMode,
    migrateSlideToNative: presentationMigration.migrateSlideToNative,
    evaluateCueFrame: (...args) => require('./credit-suite-cue-frame.cjs').evaluateCueFrame(module.exports, ...args),
    COMPOSITE_TYPES: composite.COMPOSITE_TYPES,
    defaultComposite: composite.defaultComposite,
    ...audioEditing,
    ...variableEditing,
    resolveProjectVariables: (project, resolve) => variableEditing.resolveProjectVariables(project, resolve, normalizeProject),
    editAudioTrack,
    CANVAS_PRESETS,
    GOOGLE_FONT_LIST,
    SYSTEM_FONTS,
    STARTER_THEMES,
    BLOCK_TYPES,
    CLIP_ELEMENT_TYPES,
    TRANSITION_TYPES,
    KEN_BURNS_TYPES,
    CLIP_SCROLL_PATHS,
    EDGE_ANCHORS,
    EDGE_ANIMS,
    DIVIDER_STYLES,
    clamp,
    sanitizeId,
    sanitizeColor,
    sanitizeMediaUrl,
    easeInOutCubic,
    easeOutCubic,
    normalizeBlockStyle,
    normalizeTextEffects,
    normalizeEdgeAttachment,
    normalizeBlock,
    normalizeClip,
    normalizeTrack,
    normalizeThemePreset,
    buildDefaultThemes,
    normalizeSharedLayer,
    activeSharedLayers,
    normalizeProject,
    estimateBlockHeight,
    solveTimeline,
    evaluateReflowState,
    evaluateTransition,
    evaluateMediaMotion,
    evaluateClipScrollPath,
    evaluateEdgeAttachmentTransform,
    evaluateFrame,
    computeAudioEnvelope,
    computeVideoSyncAction,
    formatSrtTimestamp,
    getBlockPlainText,
    generateSrt,
    generatePlainText,
    buildDefaultProjects
};
