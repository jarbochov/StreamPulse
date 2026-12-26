'use strict';
const { preserveThemeBorder } = require('./display-theme-style.cjs');

const { filterSetEntriesByScope, normalizeRowScope, formatDisplaySetText } = require('./display-source.cjs');
const { isColorVarExpression } = require('./color-contrast.cjs');
const { scheduleRows, scheduleFieldValue } = require('./display-schedule.cjs');

const CAROUSEL_THEMES = ['modern', 'esports', 'sports', 'arcade', 'minimal', 'cozy'];
const CAROUSEL_LAYOUTS = [
    'auto',
    'image-only',
    'horizontal',
    'horizontal-reverse',
    'vertical',
    'vertical-reverse',
    'overlay',
    'compact',
    'multi',
    'grid'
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
const CAROUSEL_IMAGE_FITS = ['cover', 'contain', 'scale-down'];
const CAROUSEL_IMAGE_POSITIONS = [
    'center',
    'top',
    'bottom',
    'left',
    'right',
    'top left',
    'top right',
    'bottom left',
    'bottom right'
];
const CAROUSEL_TEXT_ALIGNS = ['left', 'center', 'right'];
const CAROUSEL_VERTICAL_ALIGNS = ['top', 'center', 'bottom'];
const CAROUSEL_CONTENT_ORDERS = ['badge-title-sub', 'title-sub-badge', 'title-badge-sub'];
const CAROUSEL_BADGE_POSITIONS = ['inline', 'top-left', 'top-right', 'bottom-left', 'bottom-right'];
const CAROUSEL_DOTS_POSITIONS = ['bottom-center', 'bottom-left', 'bottom-right', 'top-center', 'top-right'];
const CAROUSEL_PROGRESS_POSITIONS = ['bottom', 'top'];
const CAROUSEL_ACCENT_BARS = ['none', 'left', 'top', 'bottom', 'right'];
const CAROUSEL_SHADOWS = ['none', 'soft', 'crisp', 'elevated', 'glow'];
const CAROUSEL_TEXT_SHADOWS = ['none', 'soft', 'crisp', 'glow'];
const CAROUSEL_TEXT_TRANSFORMS = ['none', 'uppercase', 'capitalize'];
const CAROUSEL_TEXT_FITS = ['shrink', 'fit', 'none'];
const CAROUSEL_GRADIENT_TYPES = ['linear', 'radial', 'conic'];
const CAROUSEL_GRADIENT_POSITIONS = ['center', 'top', 'bottom', 'left', 'right'];
const CAROUSEL_GRADIENT_BLENDS = ['smooth', 'stepped'];
const CAROUSEL_CARD_MODES = ['standard', 'blueprint', 'badge'];
const CAROUSEL_ZONES = [
    'top-left',
    'top-center',
    'top-right',
    'media',
    'media-tl',
    'media-tr',
    'media-bl',
    'media-br',
    'body-top',
    'body-main',
    'body-bottom',
    'bottom-left',
    'bottom-center',
    'bottom-right'
];
const CAROUSEL_FIELD_STYLES = ['title', 'subtitle', 'badge', 'stat', 'image', 'color'];
const MAX_SLIDES = 30;
const MAX_BLUEPRINT_FIELDS = 24;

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
    if (/^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/i.test(str) || str === 'transparent' || isColorVarExpression(str)) return str;
    return fallback;
};
const cleanOptionalColor = value => {
    const str = String(value || '').trim();
    if (!str) return '';
    if (/^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/i.test(str) || str === 'transparent' || isColorVarExpression(str)) return str;
    return '';
};
const cleanFont = (value, fallback = 'sans-serif') => {
    const str = cleanText(value, 120).replace(/[;<>]/g, '');
    return str || fallback;
};

const CAROUSEL_THEME_PRESETS = {
    modern: {
        label: 'Modern Glass',
        background: '#0f172ad9',
        backgroundEnd: '',
        accentColor: '#818cf8',
        titleColor: '#f8fafc',
        subtitleColor: '#cbd5e1',
        badgeBackground: '#6366f1',
        badgeTextColor: '#ffffff',
        borderColor: '#ffffff24',
        borderWidth: 1,
        radius: 12,
        backdropBlur: 8,
        cardShadow: 'soft',
        accentBar: 'none'
    },
    esports: {
        label: 'Esports Broadcast',
        background: '#090d16eb',
        backgroundEnd: '#111c33eb',
        accentColor: '#38bdf8',
        titleColor: '#f8fafc',
        subtitleColor: '#94a3b8',
        badgeBackground: '#38bdf8',
        badgeTextColor: '#090d16',
        borderColor: '#38bdf844',
        borderWidth: 1,
        radius: 6,
        backdropBlur: 6,
        cardShadow: 'elevated',
        accentBar: 'left'
    },
    sports: {
        label: 'Broadcast Sports',
        background: '#0d1a33f2',
        backgroundEnd: '#172554f2',
        accentColor: '#f59e0b',
        titleColor: '#ffffff',
        subtitleColor: '#dbeafe',
        badgeBackground: '#f59e0b',
        badgeTextColor: '#091122',
        borderColor: '#f59e0b55',
        borderWidth: 1,
        radius: 6,
        backdropBlur: 0,
        cardShadow: 'elevated',
        accentBar: 'top'
    },
    arcade: {
        label: 'Retro Arcade',
        background: '#120824f2',
        backgroundEnd: '#240b3bf2',
        accentColor: '#e879f9',
        titleColor: '#fef08a',
        subtitleColor: '#e9d5ff',
        badgeBackground: '#e879f9',
        badgeTextColor: '#120824',
        borderColor: '#22d3ee99',
        borderWidth: 2,
        radius: 4,
        backdropBlur: 0,
        cardShadow: 'glow',
        accentBar: 'none'
    },
    minimal: {
        label: 'Minimal HUD',
        background: '#00000000',
        backgroundEnd: '',
        accentColor: '#38bdf8',
        titleColor: '#ffffff',
        subtitleColor: '#e2e8f0',
        badgeBackground: '#ffffff24',
        badgeTextColor: '#ffffff',
        borderColor: '#00000000',
        borderWidth: 0,
        radius: 0,
        backdropBlur: 0,
        cardShadow: 'none',
        accentBar: 'none'
    },
    cozy: {
        label: 'Cozy Lounge',
        background: '#1c1124e6',
        backgroundEnd: '#2b1633e6',
        accentColor: '#fb7185',
        titleColor: '#fff1f2',
        subtitleColor: '#fecdd3',
        badgeBackground: '#f43f5e',
        badgeTextColor: '#ffffff',
        borderColor: '#fb718555',
        borderWidth: 1,
        radius: 16,
        backdropBlur: 10,
        cardShadow: 'soft',
        accentBar: 'none'
    }
};

const DEFAULT_CAROUSEL_SLIDES = [
    {
        title: 'Join the Community',
        subtitle: 'Chat, squad up, and vote on upcoming stream games',
        badge: 'DISCORD',
        image: '',
        weight: 1,
        duration: 0,
        accentColor: '',
        background: ''
    },
    {
        title: 'Weekly Stream Schedule',
        subtitle: 'Live Tuesdays, Thursdays & Saturdays at 7 PM EST',
        badge: 'SCHEDULE',
        image: '',
        weight: 1,
        duration: 0,
        accentColor: '',
        background: ''
    },
    {
        title: 'Support the Broadcast',
        subtitle: 'Use code STREAM for 15% off partner gear',
        badge: 'PARTNER',
        image: '',
        weight: 1,
        duration: 0,
        accentColor: '',
        background: ''
    }
];

function defaultCarouselGradient(from = '#0f172ad9', to = '#1e1b4bd9') {
    return {
        enabled: false,
        type: 'linear',
        angle: 135,
        position: 'center',
        blendMode: 'smooth',
        spread: 100,
        repeat: false,
        animate: false,
        speed: 8,
        brightness: 100,
        contrast: 100,
        saturate: 100,
        from,
        mid: '',
        to,
        colors: [],
        paletteId: ''
    };
}

function normalizeCarouselGradient(raw, fallbackFrom, legacyEnd = '', legacyAngle = 135) {
    const def = defaultCarouselGradient(fallbackFrom || '#0f172ad9', legacyEnd || '#1e1b4bd9');
    if (!raw || typeof raw !== 'object') {
        if (legacyEnd) {
            return { ...def, enabled: true, angle: Math.round(bound(legacyAngle, 135, 0, 360)), from: fallbackFrom || def.from, to: legacyEnd };
        }
        return def;
    }
    const colors = Array.isArray(raw.colors)
        ? raw.colors.map(c => cleanOptionalColor(c)).filter(Boolean).slice(0, 8)
        : [];
    return {
        enabled: Boolean(raw.enabled),
        type: CAROUSEL_GRADIENT_TYPES.includes(raw.type) ? raw.type : def.type,
        angle: Math.round(bound(raw.angle, def.angle, 0, 360)),
        position: CAROUSEL_GRADIENT_POSITIONS.includes(raw.position) ? raw.position : def.position,
        blendMode: CAROUSEL_GRADIENT_BLENDS.includes(raw.blendMode) ? raw.blendMode : def.blendMode,
        spread: Math.round(bound(raw.spread, def.spread, 10, 400)),
        repeat: Boolean(raw.repeat),
        animate: Boolean(raw.animate),
        speed: Math.round(bound(raw.speed, def.speed, 1, 120)),
        brightness: Math.round(bound(raw.brightness, def.brightness, 10, 200)),
        contrast: Math.round(bound(raw.contrast, def.contrast, 10, 200)),
        saturate: Math.round(bound(raw.saturate, def.saturate, 0, 200)),
        from: cleanColor(raw.from, fallbackFrom || def.from),
        mid: cleanOptionalColor(raw.mid),
        to: cleanColor(raw.to, def.to),
        colors: colors.length >= 2 ? colors : [],
        paletteId: cleanKey(raw.paletteId)
    };
}

function defaultDisplayCarousel() {
    const preset = CAROUSEL_THEME_PRESETS.modern;
    return {
        sourceMode: 'custom',
        slides: DEFAULT_CAROUSEL_SLIDES.map(slide => ({ ...slide })),
        rowScope: 'all',
        cardMode: 'standard',
        badgeDisplayId: '',
        fieldLayout: [],
        titleField: '$label',
        subtitleField: '',
        badgeField: '',
        imageField: 'image',
        weightField: '',
        durationField: '',
        // Arrangement & layout
        layout: 'auto',
        visibleCards: 3,
        queueOpacity: 42,
        queueBlur: 0,
        contentOrder: 'badge-title-sub',
        badgePosition: 'inline',
        dotsPosition: 'bottom-center',
        progressPosition: 'bottom',
        progressHeight: 3,
        accentBar: preset.accentBar,
        // Playback & transitions
        transition: 'fade',
        orderMode: 'sequential',
        autoPlay: true,
        intervalSeconds: 8,
        // Media framing & alignment
        imageFit: 'cover',
        imagePosition: 'center',
        imageSize: 38,
        imagePadding: 0,
        imageRadius: 8,
        imageBackground: '#00000000',
        textAlign: 'left',
        verticalAlign: 'center',
        contentGap: 14,
        textGap: 6,
        // Visibility toggles
        showTitle: true,
        showSubtitle: true,
        showDots: true,
        showProgress: true,
        showBadge: true,
        showImage: true,
        // Theme & colors
        theme: 'modern',
        background: preset.background,
        backgroundEnd: preset.backgroundEnd,
        gradientAngle: 135,
        gradient: defaultCarouselGradient(preset.background, '#1e1b4bd9'),
        scrimColor: '#000000',
        scrimOpacity: 75,
        accentColor: preset.accentColor,
        titleColor: preset.titleColor,
        subtitleColor: preset.subtitleColor,
        badgeBackground: preset.badgeBackground,
        badgeTextColor: preset.badgeTextColor,
        dotActiveColor: '',
        dotColor: '#ffffff55',
        progressTrackColor: '#ffffff1f',
        borderColor: preset.borderColor,
        borderWidth: preset.borderWidth,
        radius: preset.radius,
        padding: 16,
        backdropBlur: preset.backdropBlur,
        cardShadow: preset.cardShadow,
        // Typography
        fontFamily: 'sans-serif',
        subtitleFontFamily: '',
        textFit: 'fit',
        autoScale: true,
        fontSize: 20,
        subtitleSize: 14,
        badgeSize: 11,
        badgeRadius: 999,
        titleWeight: 400,
        subtitleWeight: 400,
        titleTransform: 'none',
        titleLetterSpacing: 0,
        titleLines: 0,
        subtitleLines: 0,
        textShadow: 'none'
    };
}

function normalizeSlide(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const title = cleanText(raw.title, 120);
    const subtitle = cleanText(raw.subtitle, 220);
    const badge = cleanText(raw.badge, 40);
    const image = cleanUrl(raw.image);
    const weight = Math.round(bound(raw.weight, 1, 1, 100));
    const rawDur = Number(raw.duration);
    const duration = Number.isFinite(rawDur) && rawDur > 0 ? Math.round(bound(rawDur, 0, 2, 120)) : 0;
    const accentColor = cleanOptionalColor(raw.accentColor);
    const background = cleanOptionalColor(raw.background);
    const gradientColors = Array.isArray(raw.gradientColors)
        ? raw.gradientColors.map(c => cleanOptionalColor(c)).filter(Boolean).slice(0, 8)
        : [];
    const gradientPalette = cleanKey(raw.gradientPalette);
    if (!title && !subtitle && !badge && !image) return null;
    return {
        title,
        subtitle,
        badge,
        image,
        weight,
        duration,
        accentColor,
        background,
        gradientColors: gradientColors.length >= 2 ? gradientColors : [],
        gradientPalette
    };
}

function normalizeBlueprintField(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const rawKey = String(raw.key || '').trim();
    const key = rawKey === '$label' ? '$label' : cleanKey(rawKey);
    if (!key) return null;
    return {
        key,
        zone: CAROUSEL_ZONES.includes(raw.zone) ? raw.zone : 'body-main',
        style: CAROUSEL_FIELD_STYLES.includes(raw.style) ? raw.style : 'subtitle',
        label: cleanText(raw.label, 40),
        prefix: cleanText(raw.prefix, 24),
        suffix: cleanText(raw.suffix, 24),
        color: cleanOptionalColor(raw.color),
        background: cleanOptionalColor(raw.background),
        fontSize: raw.fontSize === '' || raw.fontSize == null ? 0 : Math.round(bound(raw.fontSize, 0, 8, 72)),
        fontWeight: raw.fontWeight === '' || raw.fontWeight == null ? 0 : Math.round(bound(raw.fontWeight, 0, 300, 900))
    };
}

function normalizeDisplayCarousel(input = {}) {
    const def = defaultDisplayCarousel();
    const rawSlides = Array.isArray(input.slides) ? input.slides.slice(0, MAX_SLIDES).map(normalizeSlide).filter(Boolean) : null;
    const rawFieldLayout = Array.isArray(input.fieldLayout)
        ? input.fieldLayout.slice(0, MAX_BLUEPRINT_FIELDS).map(normalizeBlueprintField).filter(Boolean)
        : [];
    const rawTitleField = String(input.titleField || '$label').trim();
    const titleField = rawTitleField === '$label' ? '$label' : (cleanKey(rawTitleField) || '$label');
    const fontSize = Math.round(bound(input.fontSize, def.fontSize, 10, 72));
    const defaultSubSize = Math.max(10, Math.round(fontSize * 0.72));
    const defaultBadgeSize = Math.max(9, Math.round(fontSize * 0.56));

    return {
        ...preserveThemeBorder(input),
        sourceMode: ['custom', 'set', 'schedule'].includes(input.sourceMode) ? input.sourceMode : def.sourceMode,
        scheduleRange: ['current', 'current-upcoming', 'all'].includes(input.scheduleRange) ? input.scheduleRange : 'current-upcoming',
        scheduleIncludeBreaks: input.scheduleIncludeBreaks === true,
        scheduleTitleField: cleanText(input.scheduleTitleField || 'schedule:standard:title', 1000),
        scheduleSubtitleField: cleanText(input.scheduleSubtitleField, 1000),
        scheduleBadgeField: cleanText(input.scheduleBadgeField, 1000),
        scheduleImageField: cleanText(input.scheduleImageField, 1000),
        scheduleMaxItems: Math.round(bound(input.scheduleMaxItems, MAX_SLIDES, 1, MAX_SLIDES)),
        slides: rawSlides ? rawSlides : def.slides,
        rowScope: normalizeRowScope(input.rowScope, def.rowScope),
        cardMode: CAROUSEL_CARD_MODES.includes(input.cardMode) ? input.cardMode : def.cardMode,
        badgeDisplayId: cleanKey(input.badgeDisplayId),
        fieldLayout: rawFieldLayout,
        titleField,
        subtitleField: cleanKey(input.subtitleField),
        badgeField: cleanKey(input.badgeField),
        imageField: cleanKey(input.imageField || def.imageField),
        weightField: cleanKey(input.weightField),
        durationField: cleanKey(input.durationField),
        // Arrangement & layout
        layout: CAROUSEL_LAYOUTS.includes(input.layout) ? input.layout : def.layout,
        visibleCards: Math.round(bound(input.visibleCards, def.visibleCards, 2, 6)),
        queueOpacity: Math.round(bound(input.queueOpacity, def.queueOpacity, 10, 100)),
        queueBlur: bound(input.queueBlur, def.queueBlur, 0, 12),
        contentOrder: CAROUSEL_CONTENT_ORDERS.includes(input.contentOrder) ? input.contentOrder : def.contentOrder,
        badgePosition: CAROUSEL_BADGE_POSITIONS.includes(input.badgePosition) ? input.badgePosition : def.badgePosition,
        dotsPosition: CAROUSEL_DOTS_POSITIONS.includes(input.dotsPosition) ? input.dotsPosition : def.dotsPosition,
        progressPosition: CAROUSEL_PROGRESS_POSITIONS.includes(input.progressPosition) ? input.progressPosition : def.progressPosition,
        progressHeight: Math.round(bound(input.progressHeight, def.progressHeight, 2, 12)),
        accentBar: CAROUSEL_ACCENT_BARS.includes(input.accentBar) ? input.accentBar : def.accentBar,
        // Playback & transitions
        transition: CAROUSEL_TRANSITIONS.includes(input.transition) ? input.transition : def.transition,
        orderMode: CAROUSEL_ORDER_MODES.includes(input.orderMode) ? input.orderMode : def.orderMode,
        autoPlay: input.autoPlay !== false,
        intervalSeconds: Math.round(bound(input.intervalSeconds, def.intervalSeconds, 2, 120)),
        // Media framing & alignment
        imageFit: CAROUSEL_IMAGE_FITS.includes(input.imageFit) ? input.imageFit : def.imageFit,
        imagePosition: CAROUSEL_IMAGE_POSITIONS.includes(input.imagePosition) ? input.imagePosition : def.imagePosition,
        imageSize: Math.round(bound(input.imageSize, def.imageSize, 15, 80)),
        imagePadding: Math.round(bound(input.imagePadding, def.imagePadding, 0, 32)),
        imageRadius: Math.round(bound(input.imageRadius, def.imageRadius, 0, 48)),
        imageBackground: cleanColor(input.imageBackground, def.imageBackground),
        textAlign: CAROUSEL_TEXT_ALIGNS.includes(input.textAlign) ? input.textAlign : def.textAlign,
        verticalAlign: CAROUSEL_VERTICAL_ALIGNS.includes(input.verticalAlign) ? input.verticalAlign : def.verticalAlign,
        contentGap: Math.round(bound(input.contentGap, def.contentGap, 0, 40)),
        textGap: Math.round(bound(input.textGap, def.textGap, 0, 24)),
        // Visibility toggles
        showTitle: input.showTitle !== false,
        showSubtitle: input.showSubtitle !== false,
        showDots: input.showDots !== false,
        showProgress: input.showProgress !== false,
        showBadge: input.showBadge !== false,
        showImage: input.showImage !== false,
        // Theme & colors
        theme: CAROUSEL_THEMES.includes(input.theme) ? input.theme : def.theme,
        background: cleanColor(input.background, def.background),
        backgroundEnd: cleanOptionalColor(input.backgroundEnd),
        gradientAngle: Math.round(bound(input.gradientAngle, def.gradientAngle, 0, 360)),
        gradient: normalizeCarouselGradient(
            input.gradient,
            cleanColor(input.background, def.background),
            cleanOptionalColor(input.backgroundEnd),
            bound(input.gradientAngle, def.gradientAngle, 0, 360)
        ),
        scrimColor: cleanColor(input.scrimColor, def.scrimColor),
        scrimOpacity: Math.round(bound(input.scrimOpacity, def.scrimOpacity, 0, 100)),
        accentColor: cleanColor(input.accentColor, def.accentColor),
        titleColor: cleanColor(input.titleColor, def.titleColor),
        subtitleColor: cleanColor(input.subtitleColor, def.subtitleColor),
        badgeBackground: cleanColor(input.badgeBackground, def.badgeBackground),
        badgeTextColor: cleanColor(input.badgeTextColor, def.badgeTextColor),
        dotActiveColor: cleanOptionalColor(input.dotActiveColor),
        dotColor: cleanColor(input.dotColor, def.dotColor),
        progressTrackColor: cleanColor(input.progressTrackColor, def.progressTrackColor),
        borderColor: cleanColor(input.borderColor, def.borderColor),
        borderWidth: bound(input.borderWidth, def.borderWidth, 0, 8),
        radius: Math.round(bound(input.radius, def.radius, 0, 48)),
        padding: Math.round(bound(input.padding, def.padding, 0, 48)),
        backdropBlur: Math.round(bound(input.backdropBlur, def.backdropBlur, 0, 24)),
        cardShadow: CAROUSEL_SHADOWS.includes(input.cardShadow) ? input.cardShadow : def.cardShadow,
        // Typography
        fontFamily: cleanFont(input.fontFamily, def.fontFamily),
        subtitleFontFamily: cleanFont(input.subtitleFontFamily, ''),
        textFit: CAROUSEL_TEXT_FITS.includes(input.textFit)
            ? input.textFit
            : (input.autoScale === false ? 'none' : def.textFit),
        autoScale: input.textFit ? input.textFit !== 'none' : input.autoScale !== false,
        fontSize,
        subtitleSize: Math.round(bound(input.subtitleSize, defaultSubSize, 9, 48)),
        badgeSize: Math.round(bound(input.badgeSize, defaultBadgeSize, 8, 28)),
        badgeRadius: Math.round(bound(input.badgeRadius, def.badgeRadius, 0, 999)),
        titleWeight: Math.round(bound(input.titleWeight, def.titleWeight, 300, 900)),
        subtitleWeight: Math.round(bound(input.subtitleWeight, def.subtitleWeight, 300, 900)),
        titleTransform: CAROUSEL_TEXT_TRANSFORMS.includes(input.titleTransform) ? input.titleTransform : def.titleTransform,
        titleLetterSpacing: bound(input.titleLetterSpacing, def.titleLetterSpacing, -2, 10),
        titleLines: Math.round(bound(input.titleLines, def.titleLines, 0, 6)),
        subtitleLines: Math.round(bound(input.subtitleLines, def.subtitleLines, 0, 8)),
        textShadow: CAROUSEL_TEXT_SHADOWS.includes(input.textShadow) ? input.textShadow : def.textShadow
    };
}

function fieldValue(entry, fieldKey, sets = [], set = null) {
    if (!entry || !fieldKey) return '';
    if (fieldKey === '$label') return String(entry.label || entry.id || '');
    const raw = entry.values?.[fieldKey];
    if (raw == null) return '';
    if (typeof raw === 'boolean') return raw ? 'Yes' : 'No';
    if (Array.isArray(raw)) return raw.filter(Boolean).join(', ');
    if (typeof raw === 'object') return '';
    const str = String(raw).trim();
    const def = set?.fields?.find(f => f.key === fieldKey);
    if (def && (def.type === 'entry' || def.type === 'linked') && def.targetSet && Array.isArray(sets)) {
        const target = sets.find(s => s.id === def.targetSet);
        const linked = target?.roster?.find(r => r.id === str);
        if (linked) return String(linked.label || linked.id || str);
    }
    return str;
}

function resolveSetEntries(set, scope, binding, sets = null) {
    return filterSetEntriesByScope(set, binding?.rows || scope || 'all', binding, sets);
}

function resolveCarouselSlides(definition, binding = {}, status = {}) {
    const cfg = normalizeDisplayCarousel(definition?.carousel || {});
    const slides = [];

    if (cfg.sourceMode === 'schedule') {
        const sets = Array.isArray(status.variableSets) ? status.variableSets : [];
        const value = (event, field) => scheduleFieldValue(event, field, status.scheduleRundown, sets);
        scheduleRows(status.scheduleRundown, status.scheduleFeed, cfg.scheduleRange, cfg.scheduleIncludeBreaks)
            .slice(0, cfg.scheduleMaxItems).forEach((event, index) => {
                slides.push({
                    index,
                    title: cleanText(value(event, cfg.scheduleTitleField), 120),
                    subtitle: cleanText(value(event, cfg.scheduleSubtitleField), 220),
                    badge: cleanText(value(event, cfg.scheduleBadgeField), 40),
                    image: cleanUrl(value(event, cfg.scheduleImageField)),
                    weight: 1, duration: 0, accentColor: '', background: '', entry: null
                });
            });
    } else if (cfg.sourceMode === 'set') {
        const sets = Array.isArray(status.variableSets) ? status.variableSets : [];
        const targetSetId = binding.setId || definition?.catalogId || '';
        const set = sets.find(s => s.id === targetSetId) || sets[0];
        if (set) {
            const entries = resolveSetEntries(set, cfg.rowScope, binding, sets);
            entries.slice(0, MAX_SLIDES).forEach((entry, index) => {
                const title = cleanText(formatDisplaySetText(definition, 'title', sets, set, entry, cfg.titleField, fieldValue(entry, cfg.titleField, sets, set) || entry.label || entry.id), 120);
                const subtitle = cleanText(formatDisplaySetText(definition, 'subtitle', sets, set, entry, cfg.subtitleField, fieldValue(entry, cfg.subtitleField, sets, set)), 220);
                const badge = cleanText(formatDisplaySetText(definition, 'badge', sets, set, entry, cfg.badgeField, fieldValue(entry, cfg.badgeField, sets, set)), 40);
                const image = cleanUrl(fieldValue(entry, cfg.imageField, sets, set));
                const rawWeight = cfg.weightField ? Number(fieldValue(entry, cfg.weightField, sets, set)) : 1;
                const weight = Number.isFinite(rawWeight) && rawWeight > 0 ? Math.min(100, Math.max(1, rawWeight)) : 1;
                const rawDur = cfg.durationField ? Number(fieldValue(entry, cfg.durationField, sets, set)) : 0;
                const duration = Number.isFinite(rawDur) && rawDur > 0 ? Math.round(Math.min(120, Math.max(2, rawDur))) : 0;
                const resolvedFields = cfg.cardMode === 'blueprint' && cfg.fieldLayout.length
                    ? cfg.fieldLayout.map(f => ({
                        ...f,
                        value: f.style === 'image'
                            ? cleanUrl(fieldValue(entry, f.key, sets, set))
                            : cleanText(formatDisplaySetText(definition, `field_${f.key}`, sets, set, entry, f.key, fieldValue(entry, f.key, sets, set)), 220)
                    }))
                    : [];
                slides.push({ index, title, subtitle, badge, image, weight, duration, accentColor: '', background: '', entry, set, resolvedFields });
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
                duration: slide.duration || 0,
                accentColor: slide.accentColor || '',
                background: slide.background || '',
                gradientColors: Array.isArray(slide.gradientColors) ? slide.gradientColors : [],
                gradientPalette: slide.gradientPalette || '',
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
    CAROUSEL_IMAGE_POSITIONS,
    CAROUSEL_TEXT_ALIGNS,
    CAROUSEL_VERTICAL_ALIGNS,
    CAROUSEL_CONTENT_ORDERS,
    CAROUSEL_BADGE_POSITIONS,
    CAROUSEL_DOTS_POSITIONS,
    CAROUSEL_PROGRESS_POSITIONS,
    CAROUSEL_ACCENT_BARS,
    CAROUSEL_SHADOWS,
    CAROUSEL_TEXT_SHADOWS,
    CAROUSEL_TEXT_TRANSFORMS,
    CAROUSEL_TEXT_FITS,
    CAROUSEL_CARD_MODES,
    CAROUSEL_ZONES,
    CAROUSEL_FIELD_STYLES,
    CAROUSEL_THEME_PRESETS,
    DEFAULT_CAROUSEL_SLIDES,
    defaultDisplayCarousel,
    normalizeDisplayCarousel,
    resolveCarouselSlides,
    pickNextCarouselIndex
};
