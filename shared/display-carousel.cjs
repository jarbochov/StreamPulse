'use strict';

const { resolveDisplayOwner } = require('./display-source.cjs');

const CAROUSEL_THEMES = ['modern', 'esports', 'sports', 'arcade', 'minimal', 'cozy'];
const CAROUSEL_LAYOUTS = [
    'auto',
    'horizontal',
    'horizontal-reverse',
    'vertical',
    'vertical-reverse',
    'overlay',
    'compact',
    'image-only',
    'multi'
];
const CAROUSEL_TRANSITIONS = [
    'fade',
    'slide',
    'slide-right',
    'slide-up',
    'slide-down',
    'zoom',
    'zoom-out',
    'flip',
    'blur',
    'none'
];
const CAROUSEL_ORDER_MODES = ['sequential', 'random', 'weighted'];
const CAROUSEL_IMAGE_FITS = ['cover', 'contain'];
const CAROUSEL_TEXT_ALIGNS = ['left', 'center', 'right'];
const CAROUSEL_VERTICAL_ALIGNS = ['top', 'center', 'bottom'];
const ROW_SCOPES = ['all', 'active', 'slots', 'group', 'group-slots'];
const MAX_SLIDES = 30;

const VAR_TOKEN_RE = /^(?:\{\{[a-z0-9_.:-]{1,80}\}\}|@[a-z0-9_-]{1,60})$/i;
const cleanKey = value => String(value || '').replace(/[^a-z0-9_-]/gi, '_').slice(0, 60);
const cleanText = (value, limit = 160) => String(value ?? '').trim().slice(0, limit);
const cleanUrl = value => {
    const str = String(value ?? '').trim().slice(0, 500);
    if (!str) return '';
    if (/^(?:javascript|vbscript|data:text\/html)/i.test(str)) return '';
    return str;
};
const bound = (value, fallback, min, max) => (
    Number.isFinite(Number(value)) && value !== '' && value != null
        ? Math.min(max, Math.max(min, Number(value)))
        : fallback
);
const cleanColor = (value, fallback) => {
    const str = String(value || '').trim();
    if (/^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/i.test(str) || VAR_TOKEN_RE.test(str)) return str;
    return fallback;
};

const CAROUSEL_THEME_PRESETS = {
    modern: {
        label: 'Modern Glass',
        background: '#0f172ad9',
        accentColor: '#818cf8',
        titleColor: '#f8fafc',
        subtitleColor: '#cbd5e1',
        badgeBackground: '#6366f1',
        badgeTextColor: '#ffffff',
        borderColor: '#ffffff24',
        borderWidth: 1,
        radius: 12
    },
    esports: {
        label: 'Esports Broadcast',
        background: '#090d16eb',
        accentColor: '#38bdf8',
        titleColor: '#f8fafc',
        subtitleColor: '#94a3b8',
        badgeBackground: '#38bdf8',
        badgeTextColor: '#090d16',
        borderColor: '#38bdf844',
        borderWidth: 1,
        radius: 6
    },
    sports: {
        label: 'Broadcast Sports',
        background: '#0d1a33f2',
        accentColor: '#f59e0b',
        titleColor: '#ffffff',
        subtitleColor: '#dbeafe',
        badgeBackground: '#f59e0b',
        badgeTextColor: '#091122',
        borderColor: '#f59e0b55',
        borderWidth: 1,
        radius: 6
    },
    arcade: {
        label: 'Retro Arcade',
        background: '#120824f2',
        accentColor: '#e879f9',
        titleColor: '#fef08a',
        subtitleColor: '#e9d5ff',
        badgeBackground: '#e879f9',
        badgeTextColor: '#120824',
        borderColor: '#22d3ee99',
        borderWidth: 2,
        radius: 4
    },
    minimal: {
        label: 'Minimal HUD',
        background: '#00000000',
        accentColor: '#38bdf8',
        titleColor: '#ffffff',
        subtitleColor: '#e2e8f0',
        badgeBackground: '#ffffff24',
        badgeTextColor: '#ffffff',
        borderColor: '#00000000',
        borderWidth: 0,
        radius: 0
    },
    cozy: {
        label: 'Cozy Lounge',
        background: '#1c1124e6',
        accentColor: '#fb7185',
        titleColor: '#fff1f2',
        subtitleColor: '#fecdd3',
        badgeBackground: '#f43f5e',
        badgeTextColor: '#ffffff',
        borderColor: '#fb718555',
        borderWidth: 1,
        radius: 16
    }
};

const DEFAULT_CAROUSEL_SLIDES = [
    {
        title: 'Join the Community',
        subtitle: 'Chat, squad up, and vote on upcoming stream games',
        badge: 'DISCORD',
        image: '',
        weight: 1
    },
    {
        title: 'Weekly Stream Schedule',
        subtitle: 'Live Tuesdays, Thursdays & Saturdays at 7 PM EST',
        badge: 'SCHEDULE',
        image: '',
        weight: 1
    },
    {
        title: 'Support the Broadcast',
        subtitle: 'Use code STREAM for 15% off partner gear',
        badge: 'PARTNER',
        image: '',
        weight: 1
    }
];

function defaultDisplayCarousel() {
    const preset = CAROUSEL_THEME_PRESETS.modern;
    return {
        sourceMode: 'custom',
        slides: DEFAULT_CAROUSEL_SLIDES.map(slide => ({ ...slide })),
        rowScope: 'all',
        titleField: '$label',
        subtitleField: '',
        badgeField: '',
        imageField: 'image',
        weightField: '',
        layout: 'auto',
        visibleCards: 3,
        transition: 'fade',
        orderMode: 'sequential',
        autoPlay: true,
        intervalSeconds: 8,
        imageFit: 'cover',
        imageSize: 38,
        imageRadius: 8,
        textAlign: 'left',
        verticalAlign: 'center',
        showTitle: true,
        showSubtitle: true,
        showDots: true,
        showProgress: true,
        showBadge: true,
        showImage: true,
        theme: 'modern',
        background: preset.background,
        accentColor: preset.accentColor,
        titleColor: preset.titleColor,
        subtitleColor: preset.subtitleColor,
        badgeBackground: preset.badgeBackground,
        badgeTextColor: preset.badgeTextColor,
        borderColor: preset.borderColor,
        borderWidth: preset.borderWidth,
        radius: preset.radius,
        padding: 16,
        fontSize: 18,
        fontFamily: 'sans-serif'
    };
}

function normalizeSlide(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const title = cleanText(raw.title, 120);
    const subtitle = cleanText(raw.subtitle, 220);
    const badge = cleanText(raw.badge, 40);
    const image = cleanUrl(raw.image);
    const weight = Math.round(bound(raw.weight, 1, 1, 100));
    if (!title && !subtitle && !badge && !image) return null;
    return { title, subtitle, badge, image, weight };
}

function normalizeDisplayCarousel(input = {}) {
    const def = defaultDisplayCarousel();
    const rawSlides = Array.isArray(input.slides) ? input.slides.slice(0, MAX_SLIDES).map(normalizeSlide).filter(Boolean) : null;
    const rawTitleField = String(input.titleField || '$label').trim();
    const titleField = rawTitleField === '$label' ? '$label' : (cleanKey(rawTitleField) || '$label');

    return {
        sourceMode: ['custom', 'set'].includes(input.sourceMode) ? input.sourceMode : def.sourceMode,
        slides: rawSlides ? rawSlides : def.slides,
        rowScope: ROW_SCOPES.includes(input.rowScope) ? input.rowScope : def.rowScope,
        titleField,
        subtitleField: cleanKey(input.subtitleField),
        badgeField: cleanKey(input.badgeField),
        imageField: cleanKey(input.imageField || def.imageField),
        weightField: cleanKey(input.weightField),
        layout: CAROUSEL_LAYOUTS.includes(input.layout) ? input.layout : def.layout,
        visibleCards: Math.round(bound(input.visibleCards, def.visibleCards, 2, 4)),
        transition: CAROUSEL_TRANSITIONS.includes(input.transition) ? input.transition : def.transition,
        orderMode: CAROUSEL_ORDER_MODES.includes(input.orderMode) ? input.orderMode : def.orderMode,
        autoPlay: input.autoPlay !== false,
        intervalSeconds: Math.round(bound(input.intervalSeconds, def.intervalSeconds, 2, 120)),
        imageFit: CAROUSEL_IMAGE_FITS.includes(input.imageFit) ? input.imageFit : def.imageFit,
        imageSize: Math.round(bound(input.imageSize, def.imageSize, 20, 70)),
        imageRadius: Math.round(bound(input.imageRadius, def.imageRadius, 0, 32)),
        textAlign: CAROUSEL_TEXT_ALIGNS.includes(input.textAlign) ? input.textAlign : def.textAlign,
        verticalAlign: CAROUSEL_VERTICAL_ALIGNS.includes(input.verticalAlign) ? input.verticalAlign : def.verticalAlign,
        showTitle: input.showTitle !== false,
        showSubtitle: input.showSubtitle !== false,
        showDots: input.showDots !== false,
        showProgress: input.showProgress !== false,
        showBadge: input.showBadge !== false,
        showImage: input.showImage !== false,
        theme: CAROUSEL_THEMES.includes(input.theme) ? input.theme : def.theme,
        background: cleanColor(input.background, def.background),
        accentColor: cleanColor(input.accentColor, def.accentColor),
        titleColor: cleanColor(input.titleColor, def.titleColor),
        subtitleColor: cleanColor(input.subtitleColor, def.subtitleColor),
        badgeBackground: cleanColor(input.badgeBackground, def.badgeBackground),
        badgeTextColor: cleanColor(input.badgeTextColor, def.badgeTextColor),
        borderColor: cleanColor(input.borderColor, def.borderColor),
        borderWidth: bound(input.borderWidth, def.borderWidth, 0, 6),
        radius: Math.round(bound(input.radius, def.radius, 0, 32)),
        padding: Math.round(bound(input.padding, def.padding, 0, 40)),
        fontSize: Math.round(bound(input.fontSize, def.fontSize, 10, 48)),
        fontFamily: cleanText(input.fontFamily, 120).replace(/[;<>]/g, '') || def.fontFamily
    };
}

function fieldValue(entry, fieldKey) {
    if (!entry || !fieldKey) return '';
    if (fieldKey === '$label') return String(entry.label || entry.id || '');
    const raw = entry.values?.[fieldKey];
    if (raw == null) return '';
    if (typeof raw === 'object') return '';
    return String(raw).trim();
}

function resolveSetEntries(set, scope, binding) {
    const roster = Array.isArray(set?.roster) ? set.roster : [];
    const byId = new Map(roster.map(entry => [entry.id, entry]));
    if (scope === 'active') {
        const owner = resolveDisplayOwner([set], binding).entry || byId.get(set.activeEntry) || roster[0];
        return owner ? [owner] : [];
    }
    if (scope === 'slots' || scope === 'group-slots') {
        const slotIds = (Array.isArray(set?.slots) ? set.slots : []).filter(Boolean);
        return slotIds
            .map(id => byId.get(id))
            .filter(entry => entry && (scope !== 'group-slots' || entry.inGroup !== false));
    }
    if (scope === 'group') {
        return roster.filter(entry => entry && entry.enabled !== false && entry.inGroup !== false);
    }
    return roster.filter(entry => entry && entry.enabled !== false);
}

function resolveCarouselSlides(definition, binding = {}, status = {}) {
    const cfg = normalizeDisplayCarousel(definition?.carousel || {});
    const slides = [];

    if (cfg.sourceMode === 'set') {
        const sets = Array.isArray(status.variableSets) ? status.variableSets : [];
        const targetSetId = binding.setId || definition?.catalogId || '';
        const set = sets.find(s => s.id === targetSetId) || sets[0];
        if (set) {
            const entries = resolveSetEntries(set, cfg.rowScope, binding);
            entries.slice(0, MAX_SLIDES).forEach((entry, index) => {
                const title = cleanText(fieldValue(entry, cfg.titleField) || entry.label || entry.id, 120);
                const subtitle = cleanText(fieldValue(entry, cfg.subtitleField), 220);
                const badge = cleanText(fieldValue(entry, cfg.badgeField), 40);
                const image = cleanUrl(fieldValue(entry, cfg.imageField));
                const rawWeight = cfg.weightField ? Number(fieldValue(entry, cfg.weightField)) : 1;
                const weight = Number.isFinite(rawWeight) && rawWeight > 0 ? Math.min(100, Math.max(1, rawWeight)) : 1;
                slides.push({ index, title, subtitle, badge, image, weight, entry });
            });
        }
    } else {
        cfg.slides.slice(0, MAX_SLIDES).forEach((slide, index) => {
            slides.push({
                index,
                title: slide.title,
                subtitle: slide.subtitle,
                badge: slide.badge,
                image: slide.image,
                weight: slide.weight || 1,
                entry: null
            });
        });
    }

    return { slides };
}

function pickNextCarouselIndex(slides, currentIndex = 0, orderMode = 'sequential', delta = 1, rng = Math.random) {
    const count = Array.isArray(slides) ? slides.length : Number(slides) || 0;
    if (count <= 1) return 0;
    const cur = ((Math.floor(Number(currentIndex) || 0) % count) + count) % count;
    if (orderMode === 'random' && delta > 0) {
        const pick = Math.floor(rng() * (count - 1));
        return pick >= cur ? pick + 1 : pick;
    }
    if (orderMode === 'weighted' && delta > 0 && Array.isArray(slides)) {
        const candidates = slides.map((s, idx) => ({
            idx,
            weight: idx === cur ? 0 : Math.max(0.1, Number(s?.weight) || 1)
        }));
        const total = candidates.reduce((acc, c) => acc + c.weight, 0);
        if (total > 0) {
            let r = rng() * total;
            for (const c of candidates) {
                r -= c.weight;
                if (r <= 0) return c.idx;
            }
            return candidates[candidates.length - 1].idx;
        }
    }
    const step = Number(delta) || 1;
    return ((cur + step) % count + count) % count;
}

module.exports = {
    CAROUSEL_THEMES,
    CAROUSEL_LAYOUTS,
    CAROUSEL_TRANSITIONS,
    CAROUSEL_ORDER_MODES,
    CAROUSEL_IMAGE_FITS,
    CAROUSEL_TEXT_ALIGNS,
    CAROUSEL_VERTICAL_ALIGNS,
    CAROUSEL_THEME_PRESETS,
    DEFAULT_CAROUSEL_SLIDES,
    defaultDisplayCarousel,
    normalizeDisplayCarousel,
    resolveCarouselSlides,
    pickNextCarouselIndex
};
