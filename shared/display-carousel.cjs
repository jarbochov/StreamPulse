'use strict';

const { resolveDisplayOwner } = require('./display-source.cjs');

const CAROUSEL_THEMES = ['modern', 'esports', 'sports', 'arcade', 'minimal', 'cozy'];
const CAROUSEL_LAYOUTS = ['horizontal', 'vertical', 'overlay', 'compact'];
const CAROUSEL_TRANSITIONS = ['fade', 'slide', 'zoom', 'none'];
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
        image: ''
    },
    {
        title: 'Weekly Stream Schedule',
        subtitle: 'Live Tuesdays, Thursdays & Saturdays at 7 PM EST',
        badge: 'SCHEDULE',
        image: ''
    },
    {
        title: 'Support the Broadcast',
        subtitle: 'Unlock custom subscriber badges and ad-free viewing',
        badge: 'PERKS',
        image: ''
    }
];

function cloneDefaultSlides() {
    return DEFAULT_CAROUSEL_SLIDES.map(slide => ({ ...slide }));
}

function normalizeSlide(slide = {}) {
    return {
        title: cleanText(slide?.title, 120),
        subtitle: cleanText(slide?.subtitle, 240),
        badge: cleanText(slide?.badge, 40),
        image: cleanUrl(slide?.image)
    };
}

function defaultDisplayCarousel() {
    return {
        sourceMode: 'custom',
        slides: cloneDefaultSlides(),
        rowScope: 'all',
        titleField: '$label',
        subtitleField: '',
        badgeField: '',
        imageField: 'image',
        layout: 'horizontal',
        transition: 'fade',
        autoPlay: true,
        intervalSeconds: 8,
        showDots: true,
        showProgress: true,
        showBadge: true,
        showImage: true,
        theme: 'modern',
        background: '#0f172ad9',
        accentColor: '#818cf8',
        titleColor: '#f8fafc',
        subtitleColor: '#cbd5e1',
        badgeBackground: '#6366f1',
        badgeTextColor: '#ffffff',
        borderColor: '#ffffff24',
        borderWidth: 1,
        radius: 12,
        padding: 16,
        fontSize: 18,
        fontFamily: 'sans-serif'
    };
}

function normalizeDisplayCarousel(input = {}) {
    const def = defaultDisplayCarousel();
    const rawTitleField = String(input.titleField || '$label').trim();
    const titleField = rawTitleField === '$label' ? '$label' : (cleanKey(rawTitleField) || '$label');
    const slides = Array.isArray(input.slides)
        ? input.slides.slice(0, MAX_SLIDES).map(normalizeSlide)
        : cloneDefaultSlides();

    return {
        sourceMode: input.sourceMode === 'set' ? 'set' : 'custom',
        slides,
        rowScope: ROW_SCOPES.includes(input.rowScope) ? input.rowScope : def.rowScope,
        titleField,
        subtitleField: cleanKey(input.subtitleField),
        badgeField: cleanKey(input.badgeField),
        imageField: input.imageField === '' ? '' : (cleanKey(input.imageField) || def.imageField),
        layout: CAROUSEL_LAYOUTS.includes(input.layout) ? input.layout : def.layout,
        transition: CAROUSEL_TRANSITIONS.includes(input.transition) ? input.transition : def.transition,
        autoPlay: input.autoPlay !== false,
        intervalSeconds: Math.round(bound(input.intervalSeconds, def.intervalSeconds, 2, 120)),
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

function resolveCarouselSlides(definition, binding = {}, status = {}) {
    const cfg = normalizeDisplayCarousel(definition?.carousel);

    if (cfg.sourceMode === 'custom') {
        const slides = cfg.slides
            .filter(slide => slide.title || slide.subtitle || slide.badge || slide.image)
            .map((slide, index) => ({
                index,
                title: slide.title,
                subtitle: slide.subtitle,
                badge: cfg.showBadge ? slide.badge : '',
                image: cfg.showImage ? slide.image : ''
            }));
        return { slides };
    }

    const sets = Array.isArray(status.variableSets)
        ? status.variableSets
        : (Array.isArray(status.sets) ? status.sets : []);
    const targetSetId = binding?.setId || definition?.catalogId || '';
    const setObj = sets.find(s => s.id === targetSetId);
    if (!setObj) return { slides: [] };

    const scope = binding?.rows || cfg.rowScope || 'all';
    let entries = [];
    if (scope === 'active') {
        const owner = resolveDisplayOwner(sets, { ...binding, setId: setObj.id }).entry;
        entries = owner ? [owner] : [];
    } else if (scope === 'slots' || scope === 'group-slots') {
        const ids = setObj.slotsCount > 0 ? (setObj.slots || []) : [setObj.activeEntry];
        entries = [...new Set(ids)]
            .map(id => (setObj.roster || []).find(entry => entry.id === id))
            .filter(entry => entry && (scope !== 'group-slots' || entry.inGroup !== false));
    } else {
        entries = (setObj.roster || []).filter(entry => entry.enabled !== false && (scope !== 'group' || entry.inGroup !== false));
    }

    const imgKey = cfg.imageField || (setObj.fields || []).find(f => f.type === 'image')?.key || '';
    const slides = entries.slice(0, MAX_SLIDES).map(entry => {
        const title = cfg.titleField === '$label'
            ? cleanText(entry.label || entry.id, 120)
            : cleanText(entry.values?.[cfg.titleField] ?? entry.label ?? entry.id, 120);
        const subtitle = cfg.subtitleField ? cleanText(entry.values?.[cfg.subtitleField] ?? '', 240) : '';
        const badge = (cfg.showBadge && cfg.badgeField) ? cleanText(entry.values?.[cfg.badgeField] ?? '', 40) : '';
        const image = (cfg.showImage && imgKey) ? cleanUrl(entry.values?.[imgKey] ?? '') : '';
        return { title, subtitle, badge, image };
    }).filter(slide => slide.title || slide.subtitle || slide.badge || slide.image)
        .map((slide, index) => ({ index, ...slide }));

    return { slides };
}

module.exports = {
    CAROUSEL_THEMES,
    CAROUSEL_LAYOUTS,
    CAROUSEL_TRANSITIONS,
    CAROUSEL_THEME_PRESETS,
    DEFAULT_CAROUSEL_SLIDES,
    defaultDisplayCarousel,
    normalizeDisplayCarousel,
    resolveCarouselSlides
};
