import { ROW_SCOPE_OPTIONS } from './display-form.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

const BROADCAST_FONTS = [
    ['sans-serif', 'System Sans-Serif'],
    ["'Inter', sans-serif", 'Inter'],
    ["'Montserrat', sans-serif", 'Montserrat'],
    ["'Oswald', sans-serif", 'Oswald'],
    ["'Roboto', sans-serif", 'Roboto'],
    ["'Poppins', sans-serif", 'Poppins'],
    ["'Bebas Neue', sans-serif", 'Bebas Neue'],
    ["'Rajdhani', sans-serif", 'Rajdhani'],
    ["'Orbitron', sans-serif", 'Orbitron'],
    ["'JetBrains Mono', monospace", 'JetBrains Mono'],
    ['Arial, sans-serif', 'Arial'],
    ['Georgia, serif', 'Georgia'],
    ['Impact, sans-serif', 'Impact'],
    ['monospace', 'Monospace']
];

const THEME_PRESETS = {
    modern: { background: '#0f172ad9', backgroundEnd: '', accentColor: '#818cf8', titleColor: '#f8fafc', subtitleColor: '#cbd5e1', badgeBackground: '#6366f1', badgeTextColor: '#ffffff', borderColor: '#ffffff24', borderWidth: 1, radius: 12, backdropBlur: 8, cardShadow: 'soft', accentBar: 'none' },
    esports: { background: '#090d16eb', backgroundEnd: '#111c33eb', accentColor: '#38bdf8', titleColor: '#f8fafc', subtitleColor: '#94a3b8', badgeBackground: '#38bdf8', badgeTextColor: '#090d16', borderColor: '#38bdf844', borderWidth: 1, radius: 6, backdropBlur: 6, cardShadow: 'elevated', accentBar: 'left' },
    sports: { background: '#0d1a33f2', backgroundEnd: '#172554f2', accentColor: '#f59e0b', titleColor: '#ffffff', subtitleColor: '#dbeafe', badgeBackground: '#f59e0b', badgeTextColor: '#091122', borderColor: '#f59e0b55', borderWidth: 1, radius: 6, backdropBlur: 0, cardShadow: 'elevated', accentBar: 'top' },
    arcade: { background: '#120824f2', backgroundEnd: '#240b3bf2', accentColor: '#e879f9', titleColor: '#fef08a', subtitleColor: '#e9d5ff', badgeBackground: '#e879f9', badgeTextColor: '#120824', borderColor: '#22d3ee99', borderWidth: 2, radius: 4, backdropBlur: 0, cardShadow: 'glow', accentBar: 'none' },
    minimal: { background: '#00000000', backgroundEnd: '', accentColor: '#38bdf8', titleColor: '#ffffff', subtitleColor: '#e2e8f0', badgeBackground: '#ffffff24', badgeTextColor: '#ffffff', borderColor: '#00000000', borderWidth: 0, radius: 0, backdropBlur: 0, cardShadow: 'none', accentBar: 'none' },
    cozy: { background: '#1c1124e6', backgroundEnd: '#2b1633e6', accentColor: '#fb7185', titleColor: '#fff1f2', subtitleColor: '#fecdd3', badgeBackground: '#f43f5e', badgeTextColor: '#ffffff', borderColor: '#fb718555', borderWidth: 1, radius: 16, backdropBlur: 10, cardShadow: 'soft', accentBar: 'none' }
};

const THEME_SWATCHES = [
    ['modern', 'Modern Glass', '#0f172a', '#818cf8', '#334155'],
    ['esports', 'Esports', '#090d16', '#38bdf8', '#1e3a5f'],
    ['sports', 'Sports', '#0d1a33', '#f59e0b', '#78350f'],
    ['arcade', 'Retro Arcade', '#120824', '#e879f9', '#22d3ee'],
    ['minimal', 'Minimal HUD', 'transparent', '#38bdf8', '#ffffff44'],
    ['cozy', 'Cozy Lounge', '#1c1124', '#fb7185', '#fb718566']
];

const LAYOUT_GROUPS = [
    {
        title: 'Smart & Full-Bleed',
        items: [
            ['auto', 'Auto-Responsive', 'Adapts to OBS box', '<svg viewBox="0 0 44 26" width="40" height="24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="2" y="2" width="40" height="22" rx="3.5"/><rect x="5.5" y="5.5" width="13" height="15" rx="2" fill="currentColor" opacity=".32"/><path d="M22.5 9.5h15M22.5 14h11M22.5 18h8" stroke-linecap="round"/></svg>'],
            ['image-only', 'Image Only', 'Art, logos & sponsors', '<svg viewBox="0 0 44 26" width="40" height="24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="2" y="2" width="40" height="22" rx="3.5" fill="currentColor" opacity=".16"/><circle cx="14" cy="10" r="2.4" fill="currentColor"/><path d="M5.5 21l9-7.5 6.5 5 5.5-4 12 6.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'],
            ['overlay', 'Overlay + Scrim', 'Text over full image', '<svg viewBox="0 0 44 26" width="40" height="24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="2" y="2" width="40" height="22" rx="3.5" fill="currentColor" opacity=".18"/><path d="M7 16.5h20M7 20.5h13" stroke-linecap="round" stroke-width="2"/></svg>']
        ]
    },
    {
        title: 'Single Card Splits',
        items: [
            ['horizontal', 'Media Left', 'Classic side-by-side', '<svg viewBox="0 0 44 26" width="40" height="24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="2" y="2" width="40" height="22" rx="3.5"/><rect x="5.5" y="5.5" width="14" height="15" rx="2" fill="currentColor" opacity=".42"/><path d="M23.5 10h13.5M23.5 15.5h9.5" stroke-linecap="round"/></svg>'],
            ['horizontal-reverse', 'Media Right', 'Text left, art right', '<svg viewBox="0 0 44 26" width="40" height="24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="2" y="2" width="40" height="22" rx="3.5"/><rect x="24.5" y="5.5" width="14" height="15" rx="2" fill="currentColor" opacity=".42"/><path d="M7 10h13.5M7 15.5h9.5" stroke-linecap="round"/></svg>'],
            ['vertical', 'Media Top', 'Poster / sidebar card', '<svg viewBox="0 0 44 26" width="40" height="24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="8" y="1.5" width="28" height="23" rx="3.5"/><rect x="11" y="4.5" width="22" height="10" rx="1.8" fill="currentColor" opacity=".42"/><path d="M12.5 18h19M15 21.2h14" stroke-linecap="round"/></svg>'],
            ['vertical-reverse', 'Media Bottom', 'Headline above art', '<svg viewBox="0 0 44 26" width="40" height="24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="8" y="1.5" width="28" height="23" rx="3.5"/><path d="M12.5 5.5h19M15 8.8h14" stroke-linecap="round"/><rect x="11" y="12" width="22" height="9.5" rx="1.8" fill="currentColor" opacity=".42"/></svg>'],
            ['compact', 'Lower-Third', 'Slim horizontal strip', '<svg viewBox="0 0 44 26" width="40" height="24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="2" y="7" width="40" height="12" rx="3.5"/><rect x="5.5" y="10" width="6" height="6" rx="1.2" fill="currentColor" opacity=".48"/><path d="M15 13h22" stroke-linecap="round"/></svg>']
        ]
    },
    {
        title: 'Multi-Card Showcase',
        items: [
            ['multi', 'Multi-Card Strip', '2–6 cards side-by-side', '<svg viewBox="0 0 44 26" width="40" height="24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="2" y="3" width="11.5" height="20" rx="2.2" fill="currentColor" opacity=".28"/><rect x="16.2" y="3" width="11.5" height="20" rx="2.2" opacity=".75"/><rect x="30.5" y="3" width="11.5" height="20" rx="2.2" opacity=".5"/></svg>'],
            ['grid', 'Multi-Card Grid', '2–6 card mosaic grid', '<svg viewBox="0 0 44 26" width="40" height="24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="3" y="2.5" width="17.5" height="9.5" rx="2" fill="currentColor" opacity=".28"/><rect x="23.5" y="2.5" width="17.5" height="9.5" rx="2" opacity=".72"/><rect x="3" y="14" width="17.5" height="9.5" rx="2" opacity=".6"/><rect x="23.5" y="14" width="17.5" height="9.5" rx="2" opacity=".48"/></svg>']
        ]
    }
];

const TRANSITION_OPTIONS = [
    ['fade', 'Fade'],
    ['slide', 'Slide Left'],
    ['slide-right', 'Slide Right'],
    ['slide-up', 'Slide Up'],
    ['slide-down', 'Slide Down'],
    ['zoom', 'Zoom In'],
    ['zoom-out', 'Zoom Out'],
    ['flip', '3D Flip'],
    ['blur', 'Blur Dissolve'],
    ['none', 'Instant (No animation)']
];

const ORDER_OPTIONS = [
    ['sequential', 'Sequential (1 → 2 → 3)'],
    ['random', 'Random (No back-to-back repeats)'],
    ['weighted', 'Weighted Random (By slide weight)']
];

const SCOPE_OPTIONS = ROW_SCOPE_OPTIONS;

const COLOR_FIELDS = [
    ['accentColor', 'Accent / progress fill', '#818cf8', false],
    ['titleColor', 'Title color', '#f8fafc', false],
    ['subtitleColor', 'Subtitle color', '#cbd5e1', false],
    ['badgeBackground', 'Badge background', '#6366f1', false],
    ['badgeTextColor', 'Badge text', '#ffffff', false],
    ['borderColor', 'Border color', '#ffffff24', false],
    ['imageBackground', 'Image backdrop', '#00000000', false],
    ['scrimColor', 'Overlay scrim color', '#000000', false],
    ['dotActiveColor', 'Active dot (auto = accent)', '', true],
    ['dotColor', 'Inactive dot color', '#ffffff55', false],
    ['progressTrackColor', 'Progress track', '#ffffff1f', false]
];

const GRIP_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="5" r="1.6"/><circle cx="15" cy="5" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="19" r="1.6"/><circle cx="15" cy="19" r="1.6"/></svg>';
const PLUS_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';
const TRASH_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>';
const COPY_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
const EYE_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
const CHEV_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>';
const IMAGE_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>';
const ALIGN_LEFT_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="14" y2="12"/><line x1="4" y1="18" x2="18" y2="18"/></svg>';
const ALIGN_CENTER_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="4" y1="6" x2="20" y2="6"/><line x1="7" y1="12" x2="17" y2="12"/><line x1="5" y1="18" x2="19" y2="18"/></svg>';
const ALIGN_RIGHT_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="4" y1="6" x2="20" y2="6"/><line x1="10" y1="12" x2="20" y2="12"/><line x1="6" y1="18" x2="20" y2="18"/></svg>';
const VALIGN_TOP_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="4" y1="4" x2="20" y2="4"/><rect x="7" y="8" width="10" height="6" rx="1.5"/></svg>';
const VALIGN_MID_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="4" y1="12" x2="20" y2="12"/><rect x="7" y="7" width="10" height="10" rx="1.5"/></svg>';
const VALIGN_BOT_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="4" y1="20" x2="20" y2="20"/><rect x="7" y="10" width="10" height="6" rx="1.5"/></svg>';

const isVarToken = value => {
    const raw = String(value || '').trim();
    if (!raw) return false;
    if (window.OverlayShared?.isColorVarExpression) return window.OverlayShared.isColorVarExpression(raw);
    return /^(?:\{\{[a-z0-9_.:|-]{1,140}\}\}|@[a-z0-9_.:|-]{1,120})$/i.test(raw);
};
const colorHex = (value, fallback = '#6366f1') => (/^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/i.test(value || '') ? value.slice(0, 7) : fallback.slice(0, 7));

function fontOptionsHtml(current, allowEmpty = false) {
    const value = String(current ?? '');
    const seen = new Set(BROADCAST_FONTS.map(([v]) => v));
    const google = (window.OverlayShared?.GOOGLE_FONTS || [])
        .map(name => [`'${name}', sans-serif`, name])
        .filter(([v]) => !seen.has(v));
    const all = [...BROADCAST_FONTS, ...google];
    const matched = (allowEmpty && value === '') || all.some(([v]) => v === value);
    return [
        allowEmpty ? `<option value=""${value === '' ? ' selected' : ''}>Same as title font</option>` : '',
        ...all.map(([v, label]) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(label)}</option>`),
        `<option value="__custom__"${matched ? '' : ' selected'}>Custom / Variable…</option>`
    ].join('');
}

function colorField(id, label, field, value, fallback, optional = false) {
    const raw = value ?? (optional ? '' : fallback);
    const bound = isVarToken(raw);
    const pickerVal = colorHex(raw, fallback || '#6366f1');
    return `
        <div class="control-field">
            <label for="${id}">${esc(label)}</label>
            <span class="display-color-pair">
                <input type="color" data-carousel-color="${field}" value="${esc(pickerVal)}"${bound ? ' disabled style="opacity:.35;"' : ''} aria-label="${esc(label)} color picker">
                <input id="${id}" class="input" type="text" maxlength="90" value="${esc(raw)}" placeholder="${optional ? 'None (solid)' : esc(fallback)}" data-carousel-field="${field}">
                ${bound || (optional && raw) ? `<button type="button" class="btn btn-sm counter-var-btn" data-carousel-unbind="${field}" title="${bound ? 'Clear binding' : 'Clear color'}">&times;</button>` : ''}
                <button type="button" class="btn btn-sm counter-var-btn${bound ? ' active' : ''}" data-carousel-pick-color="${field}" title="Bind to a color variable">{}</button>
            </span>
        </div>
    `;
}

export function defaultCarousel() {
    if (window.OverlayShared?.defaultDisplayCarousel) {
        return window.OverlayShared.defaultDisplayCarousel();
    }
    return {
        sourceMode: 'custom',
        slides: [
            { title: 'Join the Community', subtitle: 'Chat, squad up, and vote on upcoming stream games', badge: 'DISCORD', image: '', weight: 1, accentColor: '', background: '' },
            { title: 'Weekly Stream Schedule', subtitle: 'Live Tuesdays, Thursdays & Saturdays at 7 PM EST', badge: 'SCHEDULE', image: '', weight: 1, accentColor: '', background: '' },
            { title: 'Support the Broadcast', subtitle: 'Use code STREAM for 15% off partner gear', badge: 'PARTNER', image: '', weight: 1, accentColor: '', background: '' }
        ],
        rowScope: 'all',
        titleField: '$label',
        subtitleField: '',
        badgeField: '',
        imageField: 'image',
        weightField: '',
        layout: 'auto',
        visibleCards: 3,
        queueOpacity: 42,
        queueBlur: 0,
        contentOrder: 'badge-title-sub',
        badgePosition: 'inline',
        dotsPosition: 'bottom-center',
        progressPosition: 'bottom',
        progressHeight: 3,
        accentBar: 'none',
        transition: 'fade',
        orderMode: 'sequential',
        autoPlay: true,
        intervalSeconds: 8,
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
        showTitle: true,
        showSubtitle: true,
        showDots: true,
        showProgress: true,
        showBadge: true,
        showImage: true,
        theme: 'modern',
        ...THEME_PRESETS.modern,
        gradientAngle: 135,
        scrimColor: '#000000',
        scrimOpacity: 75,
        dotActiveColor: '',
        dotColor: '#ffffff55',
        progressTrackColor: '#ffffff1f',
        padding: 16,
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

const BP_ZONES = [
    ['top-left', 'Top Left'],
    ['top-center', 'Top Center'],
    ['top-right', 'Top Right'],
    ['media', 'Hero Media'],
    ['media-tl', 'Media Top-Left'],
    ['media-tr', 'Media Top-Right'],
    ['media-bl', 'Media Bottom-Left'],
    ['media-br', 'Media Bottom-Right'],
    ['body-top', 'Body Top'],
    ['body-main', 'Body Main'],
    ['body-bottom', 'Body Bottom'],
    ['bottom-left', 'Footer Left'],
    ['bottom-center', 'Footer Center'],
    ['bottom-right', 'Footer Right']
];

const BP_STYLES = [
    ['title', 'Title (Headline)'],
    ['subtitle', 'Subtitle / Text'],
    ['badge', 'Badge / Pill'],
    ['stat', 'Stat / Metric'],
    ['image', 'Image'],
    ['color', 'Color Swatch']
];

export function createCarouselDesigner(designRoot, appearanceRoot, { getDraft, getSets, getDisplays, getRundown, getOntimeEnabled = () => true, onScheduleSource, onChange, onPreviewSlide, pickColor, pickFont, pickAsset }) {
    let dragSlideIndex = null;
    let selectedBpIdx = 0;
    const TAB_KEY = 'streampulse:carousel-designer:tab';
    const APP_TAB_KEY = 'streampulse:carousel-designer:appearance-tab';
    let activeSection = 'slides';
    let activeAppearanceTab = 'surface';
    try {
        const saved = localStorage.getItem(TAB_KEY);
        if (['slides', 'arrangement', 'playback'].includes(saved)) activeSection = saved;
        const savedApp = localStorage.getItem(APP_TAB_KEY);
        if (['surface', 'colors', 'typography'].includes(savedApp)) activeAppearanceTab = savedApp;
    } catch { /* ignore */ }
    const expandedSlides = new Set([0]);

    function ensureGradient(cfg) {
        if (!cfg.gradient || typeof cfg.gradient !== 'object') {
            cfg.gradient = {
                enabled: Boolean(cfg.backgroundEnd),
                type: 'linear',
                angle: cfg.gradientAngle || 135,
                position: 'center',
                blendMode: 'smooth',
                spread: 100,
                repeat: false,
                animate: false,
                speed: 8,
                brightness: 100,
                contrast: 100,
                saturate: 100,
                from: cfg.background || '#0f172ad9',
                mid: '',
                to: cfg.backgroundEnd || '#1e1b4bd9',
                colors: [],
                paletteId: ''
            };
        }
        return cfg.gradient;
    }

    function gradStopsOf(g) {
        if (Array.isArray(g.colors) && g.colors.length >= 2) return g.colors.slice(0, 8);
        return [g.from || '#0f172ad9', g.mid || '', g.to || '#1e1b4bd9'].filter(Boolean);
    }

    function renderFillPanel(cfg) {
        const g = ensureGradient(cfg);
        const stops = gradStopsOf(g);
        const isMulti = Array.isArray(g.colors) && g.colors.length >= 3;
        const hasMid = !isMulti && Boolean(g.mid && g.mid !== 'transparent' && g.mid !== 'none');
        const lib = window.StreamPulsePalettes;
        const custom = lib?.getCustom?.() || [];
        const builtin = lib?.getBuiltin?.() || [];
        const selId = g.paletteId || '';
        const previewCss = lib?.buildGradientCss
            ? lib.buildGradientCss(stops, { type: 'linear', angle: 90, blendMode: g.blendMode, spread: g.spread, repeat: g.repeat })
            : `linear-gradient(90deg, ${stops.join(', ')})`;

        const previewFilter = [
            (g.brightness ?? 100) !== 100 ? `brightness(${g.brightness}%)` : '',
            (g.contrast ?? 100) !== 100 ? `contrast(${g.contrast}%)` : '',
            (g.saturate ?? 100) !== 100 ? `saturate(${g.saturate}%)` : ''
        ].filter(Boolean).join(' ');
        const bodyHtml = g.enabled
            ? `
                <div class="sp-pal-inline" style="margin-top:10px;">
                    <div class="sp-pal-inline-head">
                        <span class="sp-pal-inline-title">Palette (${stops.length})</span>
                        <div class="sp-pal-inline-acts">
                            <button type="button" class="sp-pal-btn icon-only" data-cgrad-stop-add="1" title="Add color stop (up to 8)" aria-label="Add color stop" ${stops.length >= 8 ? 'disabled' : ''}>${PLUS_SVG}</button>
                            <button type="button" class="sp-pal-btn icon-only" data-cgrad-stop-rev="1" title="Reverse stop order" aria-label="Reverse stops"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="17 2 21 6 17 10"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 22 3 18 7 14"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg></button>
                            <button type="button" class="sp-pal-btn icon-only" data-cgrad-palette-save="1" title="Save current stops to Shared Palettes Library" aria-label="Save to Library"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/></svg></button>
                            <button type="button" class="sp-pal-btn primary" data-cgrad-palette-lib="1" title="Open Shared Color Palettes Library">Library</button>
                        </div>
                    </div>
                    <select data-cgrad-palette="1" aria-label="Choose color palette">
                        <option value=""${!selId ? ' selected' : ''}>Custom Stops</option>
                        ${custom.length ? `<optgroup label="My Custom Palettes">${custom.map(p => `<option value="${esc(p.id)}"${selId === p.id ? ' selected' : ''}>${esc(p.name)} (${p.colors.length})</option>`).join('')}</optgroup>` : ''}
                        ${builtin.length ? `<optgroup label="Curated Presets">${builtin.map(p => `<option value="${esc(p.id)}"${selId === p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</optgroup>` : ''}
                    </select>
                    <div class="sp-pal-preview-bar" data-cgrad-preview="1" style="background:${esc(previewCss)};${previewFilter ? `filter:${esc(previewFilter)};` : ''}"></div>
                    ${isMulti ? `<div class="sp-pal-stops-grid">${stops.map((col, idx) => `
                        <span class="sp-pal-stop-chip">
                            <input type="color" data-cgrad-stop-color="${idx}" value="${esc(colorHex(col, '#6366f1'))}" title="Stop ${idx + 1}: ${esc(col)}">
                            ${stops.length > 2 ? `<button type="button" class="sp-pal-stop-remove" data-cgrad-stop-del="${idx}" title="Remove stop">&times;</button>` : ''}
                        </span>`).join('')}</div>` : ''}
                </div>
                <div class="control-grid" style="margin-top:10px;">
                    <div class="control-field">
                        <label for="cgrad-type">Gradient type</label>
                        <select id="cgrad-type" class="select input" data-cgrad-field="type">
                            <option value="linear"${g.type === 'linear' ? ' selected' : ''}>Linear</option>
                            <option value="radial"${g.type === 'radial' ? ' selected' : ''}>Radial</option>
                            <option value="conic"${g.type === 'conic' ? ' selected' : ''}>Conic</option>
                        </select>
                    </div>
                    ${g.type === 'radial'
                        ? `<div class="control-field">
                            <label for="cgrad-pos">Radial center</label>
                            <select id="cgrad-pos" class="select input" data-cgrad-field="position">
                                ${[['center', 'Center'], ['top', 'Top'], ['bottom', 'Bottom'], ['left', 'Left'], ['right', 'Right']].map(([v, lbl]) => `<option value="${v}"${g.position === v ? ' selected' : ''}>${lbl}</option>`).join('')}
                            </select>
                        </div>`
                        : `<div class="control-field"><label for="cgrad-angle">Angle (°)</label><input id="cgrad-angle" class="input" type="number" min="0" max="360" value="${g.angle}" data-cgrad-num="angle"></div>`}
                    <div class="control-field">
                        <label for="cgrad-blend">Blend mode</label>
                        <select id="cgrad-blend" class="select input" data-cgrad-field="blendMode">
                            <option value="smooth"${g.blendMode !== 'stepped' ? ' selected' : ''}>Smooth</option>
                            <option value="stepped"${g.blendMode === 'stepped' ? ' selected' : ''}>Hard Steps</option>
                        </select>
                    </div>
                    <div class="control-field"><label for="cgrad-spread">Width / Spread (%)</label><input id="cgrad-spread" class="input" type="number" min="10" max="400" step="5" value="${g.spread ?? 100}" data-cgrad-num="spread"></div>
                    <div class="control-field"><label for="cgrad-bright">Brightness (%)</label><input id="cgrad-bright" class="input" type="number" min="10" max="200" step="5" value="${g.brightness ?? 100}" data-cgrad-num="brightness"></div>
                    <div class="control-field"><label for="cgrad-contrast">Contrast (%)</label><input id="cgrad-contrast" class="input" type="number" min="10" max="200" step="5" value="${g.contrast ?? 100}" data-cgrad-num="contrast"></div>
                    <div class="control-field"><label for="cgrad-sat">Saturation (%)</label><input id="cgrad-sat" class="input" type="number" min="0" max="200" step="5" value="${g.saturate ?? 100}" data-cgrad-num="saturate"></div>
                    ${isMulti ? '' : `
                        <div class="control-field">
                            <label for="cgrad-from">From color</label>
                            <span class="display-color-pair">
                                <input type="color" value="${esc(colorHex(g.from, '#0f172a'))}" data-cgrad-color="from">
                                <input id="cgrad-from" class="input" type="text" maxlength="90" value="${esc(g.from || '#0f172ad9')}" data-cgrad-field="from">
                            </span>
                        </div>
                        <div class="control-field">
                            <label for="cgrad-to">To color</label>
                            <span class="display-color-pair">
                                <input type="color" value="${esc(colorHex(g.to, '#1e1b4b'))}" data-cgrad-color="to">
                                <input id="cgrad-to" class="input" type="text" maxlength="90" value="${esc(g.to || '#1e1b4bd9')}" data-cgrad-field="to">
                            </span>
                        </div>
                        <div class="control-field toggle-field" style="align-self:end;">
                            <input id="cgrad-mid-on" type="checkbox" data-cgrad-mid-toggle="1"${hasMid ? ' checked' : ''}>
                            <label for="cgrad-mid-on">Middle stop</label>
                        </div>
                        ${hasMid ? `<div class="control-field">
                            <label for="cgrad-mid">Middle color</label>
                            <span class="display-color-pair">
                                <input type="color" value="${esc(colorHex(g.mid, '#6366f1'))}" data-cgrad-color="mid">
                                <input id="cgrad-mid" class="input" type="text" maxlength="90" value="${esc(g.mid)}" data-cgrad-field="mid">
                            </span>
                        </div>` : ''}
                    `}
                    <div class="control-field toggle-field" style="align-self:end;"><input id="cgrad-repeat" type="checkbox" data-cgrad-check="repeat"${g.repeat ? ' checked' : ''}><label for="cgrad-repeat">Repeat bands</label></div>
                    <div class="control-field toggle-field" style="align-self:end;"><input id="cgrad-animate" type="checkbox" data-cgrad-check="animate"${g.animate ? ' checked' : ''}><label for="cgrad-animate">Animate sweep</label></div>
                    ${g.animate ? `<div class="control-field"><label for="cgrad-speed">Sweep speed (sec)</label><input id="cgrad-speed" class="input" type="number" min="1" max="120" value="${g.speed || 8}" data-cgrad-num="speed"></div>` : ''}
                </div>
            `
            : `<div class="control-grid" style="margin-top:10px;">${colorField('carousel-col-background', 'Card background', 'background', cfg.background, '#0f172ad9', false)}</div>`;

        return `
            <div style="padding:12px;border:1px solid var(--border);border-radius:9px;background:var(--bg-inset);margin-bottom:16px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                    <span class="control-label">Card fill</span>
                    <div class="tabs-nav" role="tablist" aria-label="Card fill type">
                        <button type="button" class="tab-btn${!g.enabled ? ' active' : ''}" data-carousel-fill-mode="solid">Solid</button>
                        <button type="button" class="tab-btn${g.enabled ? ' active' : ''}" data-carousel-fill-mode="gradient">Gradient</button>
                    </div>
                </div>
                ${bodyHtml}
            </div>
        `;
    }

    function ensureCarousel() {
        const draft = getDraft();
        if (!draft || draft.kind !== 'carousel') return null;
        draft.carousel = { ...defaultCarousel(), ...(draft.carousel || {}) };
        if (!Array.isArray(draft.carousel.slides)) draft.carousel.slides = defaultCarousel().slides;
        if (!Array.isArray(draft.carousel.fieldLayout)) draft.carousel.fieldLayout = [];
        return draft.carousel;
    }

    function seedBlueprint(cfg, selectedSet) {
        const fields = selectedSet?.fields || [];
        const img = fields.find(f => f.type === 'image');
        const txt = fields.find(f => !['image', 'checklist'].includes(f.type));
        const num = fields.find(f => ['number', 'counter'].includes(f.type));
        const starter = [];
        if (img) starter.push({ key: img.key, zone: 'media', style: 'image', label: img.label || img.key, prefix: '', suffix: '', color: '', background: '', fontSize: 0, fontWeight: 0 });
        starter.push({ key: '$label', zone: 'body-main', style: 'title', label: '', prefix: '', suffix: '', color: '', background: '', fontSize: 0, fontWeight: 0 });
        if (txt && txt.key !== num?.key) {
            starter.push({ key: txt.key, zone: 'body-bottom', style: 'subtitle', label: txt.label || txt.key, prefix: '', suffix: '', color: '', background: '', fontSize: 0, fontWeight: 0 });
        }
        if (num) {
            starter.push({ key: num.key, zone: 'top-right', style: 'stat', label: num.label || num.key, prefix: '', suffix: '', color: '', background: '', fontSize: 0, fontWeight: 0 });
        }
        cfg.fieldLayout = starter;
        selectedBpIdx = 0;
    }

    function fieldLabelFor(key, fields) {
        if (key === '$label') return 'Entry label';
        const f = fields.find(item => item.key === key);
        return f ? (f.label || f.key) : key;
    }

    function renderBlueprintEditor(cfg, selectedSet) {
        const fields = selectedSet?.fields || [];
        const allFieldChoices = [
            { key: '$label', label: 'Entry label', type: 'text' },
            ...fields.filter(f => f.type !== 'checklist')
        ];
        const layout = cfg.fieldLayout || [];
        if (selectedBpIdx >= layout.length) selectedBpIdx = Math.max(0, layout.length - 1);
        const sel = layout[selectedBpIdx] || null;
        const isVert = cfg.layout === 'vertical' || cfg.layout === 'vertical-reverse';

        const pillsFor = zoneKey => {
            const items = layout.map((item, idx) => ({ item, idx })).filter(x => x.item.zone === zoneKey);
            if (!items.length) return `<span class="carousel-bp-zone-lbl">${esc(BP_ZONES.find(z => z[0] === zoneKey)?.[1] || zoneKey)}</span>`;
            return items.map(({ item, idx }) => `<button type="button" class="carousel-bp-pill${idx === selectedBpIdx ? ' is-selected' : ''}" data-bp-select="${idx}" title="Select field, then click any zone to move it">${esc(fieldLabelFor(item.key, fields))}</button>`).join('');
        };

        const inspectorHtml = sel ? `
            <div class="carousel-bp-inspector">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
                    <strong style="font-size:12px;">Editing: ${esc(fieldLabelFor(sel.key, fields))}</strong>
                    <button type="button" class="btn btn-sm" data-bp-remove="${selectedBpIdx}" style="color:var(--danger,#f85149);">${TRASH_SVG} Remove</button>
                </div>
                <div class="control-grid">
                    <div class="control-field">
                        <label for="bp-zone">Zone</label>
                        <select id="bp-zone" class="select input" data-bp-field="zone">
                            ${BP_ZONES.map(([z, lbl]) => `<option value="${esc(z)}"${sel.zone === z ? ' selected' : ''}>${esc(lbl)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="control-field">
                        <label for="bp-style">Display as</label>
                        <select id="bp-style" class="select input" data-bp-field="style">
                            ${BP_STYLES.map(([st, lbl]) => `<option value="${esc(st)}"${sel.style === st ? ' selected' : ''}>${esc(lbl)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="control-field"><label for="bp-label">Stat / Swatch label</label><input id="bp-label" class="input" type="text" maxlength="40" value="${esc(sel.label || '')}" placeholder="Optional" data-bp-field="label"></div>
                    <div class="control-field"><label for="bp-prefix">Prefix</label><input id="bp-prefix" class="input" type="text" maxlength="24" value="${esc(sel.prefix || '')}" placeholder="e.g. #" data-bp-field="prefix"></div>
                    <div class="control-field"><label for="bp-suffix">Suffix</label><input id="bp-suffix" class="input" type="text" maxlength="24" value="${esc(sel.suffix || '')}" placeholder="e.g. pts" data-bp-field="suffix"></div>
                    <div class="control-field"><label for="bp-size">Size override (px, 0=auto)</label><input id="bp-size" class="input" type="number" min="0" max="72" value="${sel.fontSize || 0}" data-bp-num="fontSize"></div>
                    <div class="control-field">
                        <label for="bp-weight">Weight (0=auto)</label>
                        <select id="bp-weight" class="select input" data-bp-num="fontWeight">
                            <option value="0"${!sel.fontWeight ? ' selected' : ''}>Auto</option>
                            ${[400, 500, 600, 700, 800, 900].map(w => `<option value="${w}"${Number(sel.fontWeight) === w ? ' selected' : ''}>${w}</option>`).join('')}
                        </select>
                    </div>
                    <div class="control-field">
                        <label for="bp-color">Text color</label>
                        <span class="display-color-pair">
                            <input type="color" value="${esc(colorHex(sel.color, cfg.titleColor || '#ffffff'))}" data-bp-color="color">
                            <input id="bp-color" class="input" type="text" maxlength="90" value="${esc(sel.color || '')}" placeholder="Theme default" data-bp-field="color">
                            <button type="button" class="btn btn-sm counter-var-btn${isVarToken(sel.color) ? ' active' : ''}" data-bp-pick-color="color" title="Bind color variable">{}</button>
                        </span>
                    </div>
                    <div class="control-field">
                        <label for="bp-bg">Pill / Stat background</label>
                        <span class="display-color-pair">
                            <input type="color" value="${esc(colorHex(sel.background, cfg.badgeBackground || '#6366f1'))}" data-bp-color="background">
                            <input id="bp-bg" class="input" type="text" maxlength="90" value="${esc(sel.background || '')}" placeholder="Default" data-bp-field="background">
                            <button type="button" class="btn btn-sm counter-var-btn${isVarToken(sel.background) ? ' active' : ''}" data-bp-pick-color="background" title="Bind color variable">{}</button>
                        </span>
                    </div>
                </div>
            </div>
        ` : '<div class="display-muted" style="font-size:12px;">Add a field above, then click any zone on the blueprint to place it.</div>';

        return `
            <div class="carousel-bp-wrap">
                <div class="counter-var-picker" style="margin-bottom:0;">
                    <select id="carousel-bp-add-select" class="select input" aria-label="Choose a Variable Set field to add">
                        ${allFieldChoices.map(f => `<option value="${esc(f.key)}">${esc(f.label || f.key)} (${esc(f.type || 'text')})</option>`).join('')}
                    </select>
                    <button type="button" class="btn btn-sm btn-primary" data-bp-add ${layout.length >= 24 ? 'disabled' : ''}>${PLUS_SVG} Add field</button>
                </div>
                <p class="display-muted" style="margin:0;font-size:11px;">Click a field pill to select it, then click any dashed zone on the card diagram to move it there.</p>
                <div class="carousel-bp-card" aria-label="Carousel slide field zone blueprint">
                    <div class="carousel-bp-edge">
                        <div class="carousel-bp-zone" data-bp-zone="top-left">${pillsFor('top-left')}</div>
                        <div class="carousel-bp-zone" data-bp-zone="top-center">${pillsFor('top-center')}</div>
                        <div class="carousel-bp-zone" data-bp-zone="top-right">${pillsFor('top-right')}</div>
                    </div>
                    <div class="carousel-bp-core${isVert ? ' is-vertical' : ''}">
                        <div class="carousel-bp-media-zone" data-bp-zone="media">
                            <div class="carousel-bp-corners">
                                <div class="carousel-bp-zone" data-bp-zone="media-tl">${pillsFor('media-tl')}</div>
                                <div class="carousel-bp-zone" data-bp-zone="media-tr">${pillsFor('media-tr')}</div>
                            </div>
                            ${pillsFor('media')}
                            <div class="carousel-bp-corners is-bottom">
                                <div class="carousel-bp-zone" data-bp-zone="media-bl">${pillsFor('media-bl')}</div>
                                <div class="carousel-bp-zone" data-bp-zone="media-br">${pillsFor('media-br')}</div>
                            </div>
                        </div>
                        <div class="carousel-bp-body-stack">
                            <div class="carousel-bp-zone" data-bp-zone="body-top">${pillsFor('body-top')}</div>
                            <div class="carousel-bp-zone" data-bp-zone="body-main">${pillsFor('body-main')}</div>
                            <div class="carousel-bp-zone" data-bp-zone="body-bottom">${pillsFor('body-bottom')}</div>
                        </div>
                    </div>
                    <div class="carousel-bp-edge">
                        <div class="carousel-bp-zone" data-bp-zone="bottom-left">${pillsFor('bottom-left')}</div>
                        <div class="carousel-bp-zone" data-bp-zone="bottom-center">${pillsFor('bottom-center')}</div>
                        <div class="carousel-bp-zone" data-bp-zone="bottom-right">${pillsFor('bottom-right')}</div>
                    </div>
                </div>
                ${inspectorHtml}
            </div>
        `;
    }

    function renderDesign() {
        const draft = getDraft();
        const cfg = ensureCarousel();
        if (!cfg || !designRoot) return;
        const sets = getSets() || [];
        const selectedSet = sets.find(s => s.id === draft.catalogId) || sets[0];
        const fields = selectedSet?.fields || [];
        const textFields = fields.filter(f => !['image', 'checklist'].includes(f.type));
        const imageFields = fields.filter(f => f.type === 'image');
        const numFields = fields.filter(f => ['number', 'counter'].includes(f.type));
        const showWeights = cfg.orderMode === 'weighted';
        const isMulti = cfg.layout === 'multi' || cfg.layout === 'grid';
        const totalWeight = cfg.slides.reduce((acc, s) => acc + Math.max(1, Number(s.weight) || 1), 0) || 1;
        const sharePct = w => Math.round((Math.max(1, Number(w) || 1) / totalWeight) * 100);
        const weightBannerHtml = showWeights && cfg.slides.length
            ? `<div class="carousel-weight-banner" data-carousel-weight-banner>
                <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                    <span><strong>Weighted Random:</strong> Higher weight appears more often (slides never repeat back-to-back).</span>
                    <span data-weight-total>Total weight: ${totalWeight}</span>
                </div>
                <div class="carousel-weight-bar" data-weight-bar>
                    ${cfg.slides.map((s, i) => `<span style="flex:${Math.max(1, Number(s.weight) || 1)} 0 0;opacity:${(0.45 + ((i % 4) * 0.17)).toFixed(2)};" title="${esc(s.title || `Slide ${i + 1}`)}: ~${sharePct(s.weight)}%"></span>`).join('')}
                </div>
            </div>`
            : '';

        const slidesHtml = cfg.slides.length
            ? cfg.slides.map((slide, idx) => {
                const isOpen = expandedSlides.has(idx);
                const thumbStyle = !slide.image && slide.gradientColors?.length >= 2
                    ? `background:linear-gradient(135deg, ${slide.gradientColors.join(', ')});color:#fff;`
                    : (!slide.image && slide.background ? `background:${slide.background};color:#fff;` : '');
                const titlePreview = slide.title || slide.badge || `Slide ${idx + 1}`;
                return `
                <div class="carousel-slide-card carousel-slide-row${isOpen ? ' is-open' : ''}" draggable="true" data-slide-index="${idx}">
                    <div class="carousel-slide-head" data-slide-toggle="${idx}">
                        <span class="carousel-slide-grip" title="Drag to reorder" style="cursor:grab;display:inline-flex;align-items:center;justify-content:center;color:var(--text-muted);">${GRIP_SVG}</span>
                        <span class="carousel-slide-thumb" style="${esc(thumbStyle)}">${slide.image ? `<img src="${esc(slide.image)}" alt="" referrerpolicy="no-referrer">` : `${idx + 1}`}</span>
                        <div class="carousel-slide-summary">
                            <strong data-slide-head-title="${idx}">${esc(titlePreview)}</strong>
                            ${slide.badge ? `<span class="carousel-slide-pill">${esc(slide.badge)}</span>` : ''}
                            ${Number(slide.duration) >= 2 ? `<span class="carousel-slide-pill">${Number(slide.duration)}s</span>` : ''}
                            ${showWeights ? `<span class="carousel-slide-pill is-accent" data-slide-weight-pct="${idx}">~${sharePct(slide.weight)}%</span>` : ''}
                            ${slide.gradientColors?.length >= 2 ? '<span class="carousel-slide-pill">Gradient</span>' : (slide.background ? '<span class="carousel-slide-pill">Custom BG</span>' : '')}
                        </div>
                        <div class="carousel-slide-head-acts">
                            ${onPreviewSlide ? `<button type="button" class="btn btn-sm" data-slide-preview="${idx}" title="Preview this slide" aria-label="Preview slide ${idx + 1}">${EYE_SVG}</button>` : ''}
                            <button type="button" class="btn btn-sm" data-slide-dup="${idx}" title="Duplicate slide" aria-label="Duplicate slide" ${cfg.slides.length >= 30 ? 'disabled' : ''}>${COPY_SVG}</button>
                            <button type="button" class="btn btn-sm" data-slide-remove="${idx}" title="Remove slide" aria-label="Remove slide" style="color:var(--danger,#f85149);">${TRASH_SVG}</button>
                            <span class="carousel-slide-chev" aria-hidden="true">${CHEV_SVG}</span>
                        </div>
                    </div>
                    ${isOpen ? `<div class="carousel-slide-body">
                        <div>
                            <div class="carousel-slide-subhead">Content &amp; Media</div>
                            <div class="control-grid">
                                <div class="control-field"><label>Title</label><input class="input" type="text" maxlength="120" value="${esc(slide.title || '')}" placeholder="Slide headline" data-slide-field="title" data-slide-idx="${idx}"></div>
                                <div class="control-field"><label>Badge</label><input class="input" type="text" maxlength="40" value="${esc(slide.badge || '')}" placeholder="SPONSOR" data-slide-field="badge" data-slide-idx="${idx}"></div>
                                <div class="control-field">
                                    <label>Image URL</label>
                                    <div style="display:flex;gap:6px;align-items:center;">
                                        <input class="input" style="flex:1;min-width:0;" type="text" maxlength="500" value="${esc(slide.image || '')}" placeholder="/assets/logo.png or https://..." data-slide-field="image" data-slide-idx="${idx}">
                                        ${pickAsset ? `<button type="button" class="btn btn-sm" data-slide-pick-image="${idx}" title="Pick from Asset Library">${IMAGE_SVG}</button>` : ''}
                                    </div>
                                </div>
                                <div class="control-field" style="grid-column:1 / -1;"><label>Subtitle</label><input class="input" type="text" maxlength="220" value="${esc(slide.subtitle || '')}" placeholder="Supporting details or callout" data-slide-field="subtitle" data-slide-idx="${idx}"></div>
                            </div>
                        </div>
                        <div>
                            <div class="carousel-slide-subhead">Timing &amp; Per-Slide Overrides</div>
                            <div class="control-grid">
                                <div class="control-field"><label>Duration (sec, 0=default)</label><input class="input" type="number" min="0" max="120" value="${Number(slide.duration) || 0}" placeholder="Default" data-slide-field="duration" data-slide-idx="${idx}"></div>
                                ${showWeights ? `<div class="control-field"><label>Weight <span class="carousel-weight-pill" data-slide-weight-pct-in="${idx}">~${sharePct(slide.weight)}%</span></label><input class="input" type="number" min="1" max="100" value="${Number(slide.weight) || 1}" data-slide-field="weight" data-slide-idx="${idx}"></div>` : ''}
                                <div class="control-field">
                                    <label>Slide accent override</label>
                                    <span class="display-color-pair">
                                        <input type="color" value="${esc(colorHex(slide.accentColor, cfg.accentColor || '#818cf8'))}" data-slide-color="accentColor" data-slide-idx="${idx}">
                                        <input class="input" type="text" maxlength="40" value="${esc(slide.accentColor || '')}" placeholder="Theme default" data-slide-field="accentColor" data-slide-idx="${idx}">
                                    </span>
                                </div>
                                <div class="control-field">
                                    <label>Slide solid background</label>
                                    <span class="display-color-pair">
                                        <input type="color" value="${esc(colorHex(slide.background, cfg.background || '#0f172a'))}" data-slide-color="background" data-slide-idx="${idx}">
                                        <input class="input" type="text" maxlength="40" value="${esc(slide.background || '')}" placeholder="Solid hex (optional)" data-slide-field="background" data-slide-idx="${idx}">
                                    </span>
                                </div>
                                <div class="control-field" style="grid-column:1 / -1;">
                                    <label>Slide gradient palette override</label>
                                    <div style="display:flex;gap:6px;align-items:center;">
                                        <select class="select input" style="flex:1;min-width:0;" data-slide-palette="${idx}" aria-label="Slide gradient palette">
                                            <option value=""${!(slide.gradientColors?.length >= 2) ? ' selected' : ''}>Use card fill / solid override</option>
                                            ${slide.gradientColors?.length >= 2 && !slide.gradientPalette ? `<option value="__custom__" selected>Custom gradient (${slide.gradientColors.length} stops)</option>` : ''}
                                            ${(window.StreamPulsePalettes?.getCustom?.() || []).length ? `<optgroup label="My Custom Palettes">${(window.StreamPulsePalettes.getCustom() || []).map(p => `<option value="${esc(p.id)}"${slide.gradientPalette === p.id ? ' selected' : ''}>${esc(p.name)} (${p.colors.length})</option>`).join('')}</optgroup>` : ''}
                                            ${(window.StreamPulsePalettes?.getBuiltin?.() || []).length ? `<optgroup label="Curated Presets">${(window.StreamPulsePalettes.getBuiltin() || []).map(p => `<option value="${esc(p.id)}"${slide.gradientPalette === p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</optgroup>` : ''}
                                        </select>
                                        <button type="button" class="btn btn-sm" data-slide-palette-lib="${idx}" title="Pick gradient palette from Shared Library">Library</button>
                                        ${slide.gradientColors?.length >= 2 ? `<button type="button" class="btn btn-sm counter-var-btn" data-slide-palette-clear="${idx}" title="Clear slide gradient">&times;</button>` : ''}
                                    </div>
                                    ${slide.gradientColors?.length >= 2 ? `<div class="sp-pal-preview-bar" style="margin-top:4px;background:${esc(window.StreamPulsePalettes?.buildGradientCss ? window.StreamPulsePalettes.buildGradientCss(slide.gradientColors, { type: 'linear', angle: 90 }) : `linear-gradient(90deg, ${slide.gradientColors.join(', ')})`)};"></div>` : ''}
                                </div>
                            </div>
                        </div>
                    </div>` : ''}
                </div>`;
            }).join('')
            : '<div class="display-muted" style="padding:10px 0;">No slides yet. Click “Add slide” to create your first card.</div>';

        const savedBadges = (typeof getDisplays === 'function' ? getDisplays() : []).filter(d => d && d.kind === 'badge');
        const setModeBody = cfg.cardMode === 'blueprint'
            ? renderBlueprintEditor(cfg, selectedSet)
            : cfg.cardMode === 'badge'
                ? `
                    <div class="control-grid" style="margin-top:12px;">
                        <div class="control-field" style="grid-column:1 / -1;">
                            <label for="carousel-badge-display">Saved Badge design</label>
                            <select id="carousel-badge-display" class="select input" data-carousel-field="badgeDisplayId">
                                <option value="">Choose a saved Badge design...</option>
                                ${savedBadges.map(b => `<option value="${esc(b.id)}"${cfg.badgeDisplayId === b.id ? ' selected' : ''}>${esc(b.name)}${b.catalogId === draft.catalogId ? ' (Matches Set)' : ''}</option>`).join('')}
                            </select>
                            <small>${savedBadges.length ? 'Each Variable Set entry renders using this Badge design inside the Carousel transitions and rotation.' : 'No saved Badge designs yet — create a Badge display in the Display Library first.'}</small>
                        </div>
                    </div>
                `
                : `
                    <div class="control-grid" style="margin-top:12px;">
                        <div class="control-field">
                            <label for="carousel-title-field">Title field</label>
                            <select id="carousel-title-field" class="select input" data-carousel-field="titleField">
                                <option value="$label"${cfg.titleField === '$label' ? ' selected' : ''}>Entry label</option>
                                ${textFields.map(f => `<option value="${esc(f.key)}"${cfg.titleField === f.key ? ' selected' : ''}>${esc(f.label || f.key)}</option>`).join('')}
                            </select>
                        </div>
                        <div class="control-field">
                            <label for="carousel-sub-field">Subtitle field (optional)</label>
                            <select id="carousel-sub-field" class="select input" data-carousel-field="subtitleField">
                                <option value="">None</option>
                                ${textFields.map(f => `<option value="${esc(f.key)}"${cfg.subtitleField === f.key ? ' selected' : ''}>${esc(f.label || f.key)}</option>`).join('')}
                            </select>
                        </div>
                        <div class="control-field">
                            <label for="carousel-badge-field">Badge field (optional)</label>
                            <select id="carousel-badge-field" class="select input" data-carousel-field="badgeField">
                                <option value="">None</option>
                                ${textFields.map(f => `<option value="${esc(f.key)}"${cfg.badgeField === f.key ? ' selected' : ''}>${esc(f.label || f.key)}</option>`).join('')}
                            </select>
                        </div>
                        <div class="control-field">
                            <label for="carousel-image-field">Image field (optional)</label>
                            <select id="carousel-image-field" class="select input" data-carousel-field="imageField">
                                <option value="">None</option>
                                ${imageFields.map(f => `<option value="${esc(f.key)}"${cfg.imageField === f.key ? ' selected' : ''}>${esc(f.label || f.key)}</option>`).join('')}
                            </select>
                        </div>
                    </div>
                `;

        const scheduleChoices = window.OverlayShared?.scheduleFieldOptions?.(getRundown?.(), sets) || [];
        const scheduleSelect = (field, label, fallback, optional = false) => `<div class="control-field"><label>${esc(label)}</label><select class="select input" data-carousel-field="${field}">${optional ? '<option value="">None</option>' : ''}${scheduleChoices.map(([key, name]) => `<option value="${esc(key)}"${(cfg[field] || fallback) === key ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select></div>`;
        const sourceHtml = cfg.sourceMode === 'schedule'
            ? `<div class="control-grid">
                ${scheduleSelect('scheduleTitleField', 'Title field', 'schedule:standard:title')}
                ${scheduleSelect('scheduleSubtitleField', 'Subtitle field', '', true)}
                ${scheduleSelect('scheduleBadgeField', 'Badge field', '', true)}
                ${scheduleSelect('scheduleImageField', 'Image field', '', true)}
                <div class="control-field"><label>Schedule range</label><select class="select input" data-carousel-field="scheduleRange">
                    ${[['current', 'Current only'], ['current-upcoming', 'Current and upcoming'], ['all', 'Entire rundown']].map(([key, label]) => `<option value="${key}"${(cfg.scheduleRange || 'current-upcoming') === key ? ' selected' : ''}>${label}</option>`).join('')}
                </select></div>
                <div class="control-field"><label>Maximum slides (1–30)</label><input class="input" type="number" min="1" max="30" value="${esc(cfg.scheduleMaxItems || 30)}" data-carousel-field="scheduleMaxItems"></div>
                <div class="control-field toggle-field"><input id="carousel-schedule-breaks" type="checkbox" data-carousel-check="scheduleIncludeBreaks"${cfg.scheduleIncludeBreaks ? ' checked' : ''}><label for="carousel-schedule-breaks">Include breaks</label></div>
            </div>`
            : cfg.sourceMode === 'set'
            ? `
                <div class="control-grid">
                    <div class="control-field">
                        <label for="carousel-set">Variable Set</label>
                        <select id="carousel-set" class="select input" data-carousel-set>
                            <option value="">Choose a Variable Set...</option>
                            ${sets.map(s => `<option value="${esc(s.id)}"${s.id === draft.catalogId ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="control-field">
                        <label for="carousel-scope">Entries to cycle</label>
                        <select id="carousel-scope" class="select input" data-carousel-field="rowScope">
                            ${SCOPE_OPTIONS.map(([id, label]) => `<option value="${esc(id)}"${cfg.rowScope === id ? ' selected' : ''}>${esc(label)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="control-field">
                        <label for="carousel-duration-field">Duration field (optional sec)</label>
                        <select id="carousel-duration-field" class="select input" data-carousel-field="durationField">
                            <option value="">Default interval</option>
                            ${numFields.map(f => `<option value="${esc(f.key)}"${cfg.durationField === f.key ? ' selected' : ''}>${esc(f.label || f.key)}</option>`).join('')}
                        </select>
                    </div>
                    ${showWeights ? `
                    <div class="control-field">
                        <label for="carousel-weight-field">Weight field (optional numeric)</label>
                        <select id="carousel-weight-field" class="select input" data-carousel-field="weightField">
                            <option value="">Equal weight (1)</option>
                            ${numFields.map(f => `<option value="${esc(f.key)}"${cfg.weightField === f.key ? ' selected' : ''}>${esc(f.label || f.key)}</option>`).join('')}
                        </select>
                        <small>Higher values appear proportionally more often (blank or 0 = weight 1).</small>
                    </div>` : ''}
                </div>
                <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-top:14px;">
                    <span class="control-label">Slide field layout</span>
                    <div class="tabs-nav" role="tablist" aria-label="Slide field layout mode">
                        <button type="button" class="tab-btn${cfg.cardMode === 'standard' ? ' active' : ''}" data-carousel-card-mode="standard">Standard Card</button>
                        <button type="button" class="tab-btn${cfg.cardMode === 'blueprint' ? ' active' : ''}" data-carousel-card-mode="blueprint">Visual Field Zones</button>
                        <button type="button" class="tab-btn${cfg.cardMode === 'badge' ? ' active' : ''}" data-carousel-card-mode="badge">Saved Badge Design</button>
                    </div>
                </div>
                ${setModeBody}
            `
            : `
                <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
                    <span class="display-muted" style="font-size:12px;">Click a card to expand · Drag handle to reorder (${cfg.slides.length}/30).</span>
                    <div style="display:flex;align-items:center;gap:6px;">
                        ${cfg.slides.length > 1 ? `<button type="button" class="btn btn-sm" data-slides-expand-all="1">Expand all</button><button type="button" class="btn btn-sm" data-slides-collapse-all="1">Collapse all</button>` : ''}
                        <button type="button" class="btn btn-sm btn-primary" data-slide-add ${cfg.slides.length >= 30 ? 'disabled' : ''}>${PLUS_SVG} Add slide</button>
                    </div>
                </div>
                ${weightBannerHtml}
                <div class="carousel-slides-list" data-carousel-slides>${slidesHtml}</div>
            `;

        const isStandardCard = cfg.sourceMode !== 'set' || cfg.cardMode === 'standard';
        const showElementOrder = isStandardCard && cfg.layout !== 'image-only';
        const showBadgePos = isStandardCard && cfg.showBadge;
        const showDotsPos = cfg.showDots;
        const showProgControls = cfg.showProgress && cfg.autoPlay;
        const hasArrangementControls = isMulti || showElementOrder || showBadgePos || showDotsPos || showProgControls;
        const slideCountLabel = cfg.sourceMode === 'set' ? 'Set' : cfg.sourceMode === 'schedule' ? 'Schedule' : String(cfg.slides.length);

        const slidesSectionHtml = `
            <div class="builder-card-heading">
                <div><h3>Carousel slides</h3><p class="display-muted">Create slides or auto-cycle through a Variable Set${getOntimeEnabled() ? ' or Ontime schedule' : ''}.</p></div>
                <div class="tabs-nav" role="tablist" aria-label="Carousel source mode">
                    <button type="button" class="tab-btn${cfg.sourceMode === 'custom' ? ' active' : ''}" data-carousel-source="custom" role="tab" aria-selected="${cfg.sourceMode === 'custom'}">Custom Slides</button>
                    <button type="button" class="tab-btn${cfg.sourceMode === 'set' ? ' active' : ''}" data-carousel-source="set" role="tab" aria-selected="${cfg.sourceMode === 'set'}">Variable Set</button>
                    ${getOntimeEnabled() ? `<button type="button" class="tab-btn${cfg.sourceMode === 'schedule' ? ' active' : ''}" data-carousel-source="schedule" role="tab" aria-selected="${cfg.sourceMode === 'schedule'}">Ontime schedule</button>` : cfg.sourceMode === 'schedule' ? '<button type="button" class="tab-btn active" role="tab" aria-selected="true" disabled>Ontime schedule (disabled)</button>' : ''}
                </div>
                ${!getOntimeEnabled() && cfg.sourceMode === 'schedule' ? '<p class="display-muted">This saved source is preserved until Ontime is enabled again.</p>' : ''}
            </div>
            ${sourceHtml}
        `;

        const arrangementSectionHtml = `
            <div class="builder-card-heading"><div><h3>Card arrangement</h3><p class="display-muted">Pick a card layout — only relevant positioning controls are shown below.</p></div></div>
            <div role="radiogroup" aria-label="Card arrangement" style="margin-bottom:10px;">
                ${LAYOUT_GROUPS.map(group => `
                    <div class="carousel-layout-group">
                        <div class="carousel-layout-group-title">${esc(group.title)}</div>
                        <div class="carousel-layout-grid">
                            ${group.items.map(([id, label, sub, svg]) => `<button type="button" class="carousel-layout-card${cfg.layout === id ? ' active' : ''}" data-carousel-layout="${esc(id)}" aria-pressed="${cfg.layout === id}"><span class="carousel-layout-svg">${svg}</span><strong>${esc(label)}</strong><small>${esc(sub)}</small></button>`).join('')}
                        </div>
                    </div>
                `).join('')}
            </div>
            ${cfg.layout === 'auto' ? '<p class="carousel-layout-note"><strong>Auto-Responsive:</strong> Automatically switches between side-by-side (wide frames), stacked vertical (square or tall sidebars), and compact lower-third (short banners).</p>' : ''}
            ${hasArrangementControls ? `<div class="control-grid">
                ${isMulti ? `
                <div class="control-field">
                    <label for="carousel-visible-cards">Visible cards (2–6)</label>
                    <input id="carousel-visible-cards" class="input" type="number" min="2" max="6" value="${cfg.visibleCards}">
                </div>
                <div class="control-field">
                    <label for="carousel-queue-opacity">Queue opacity (%)</label>
                    <input id="carousel-queue-opacity" class="input" type="number" min="10" max="100" step="5" value="${cfg.queueOpacity ?? 42}" data-carousel-num="queueOpacity">
                </div>
                <div class="control-field">
                    <label for="carousel-queue-blur">Queue blur (px)</label>
                    <input id="carousel-queue-blur" class="input" type="number" min="0" max="12" step="0.5" value="${cfg.queueBlur ?? 0}" data-carousel-num="queueBlur">
                </div>` : ''}
                ${showElementOrder ? `
                <div class="control-field">
                    <label for="carousel-content-order">Element order</label>
                    <select id="carousel-content-order" class="select input" data-carousel-field="contentOrder">
                        <option value="badge-title-sub"${cfg.contentOrder === 'badge-title-sub' ? ' selected' : ''}>Badge → Title → Subtitle</option>
                        <option value="title-sub-badge"${cfg.contentOrder === 'title-sub-badge' ? ' selected' : ''}>Title → Subtitle → Badge</option>
                        <option value="title-badge-sub"${cfg.contentOrder === 'title-badge-sub' ? ' selected' : ''}>Title → Badge → Subtitle</option>
                    </select>
                </div>` : ''}
                ${showBadgePos ? `
                <div class="control-field">
                    <label for="carousel-badge-pos">Badge placement</label>
                    <select id="carousel-badge-pos" class="select input" data-carousel-field="badgePosition">
                        <option value="inline"${cfg.badgePosition === 'inline' ? ' selected' : ''}>Inline with text</option>
                        <option value="top-left"${cfg.badgePosition === 'top-left' ? ' selected' : ''}>Floating Top-Left</option>
                        <option value="top-right"${cfg.badgePosition === 'top-right' ? ' selected' : ''}>Floating Top-Right</option>
                        <option value="bottom-left"${cfg.badgePosition === 'bottom-left' ? ' selected' : ''}>Floating Bottom-Left</option>
                        <option value="bottom-right"${cfg.badgePosition === 'bottom-right' ? ' selected' : ''}>Floating Bottom-Right</option>
                    </select>
                </div>` : ''}
                ${showDotsPos ? `
                <div class="control-field">
                    <label for="carousel-dots-pos">Dots position</label>
                    <select id="carousel-dots-pos" class="select input" data-carousel-field="dotsPosition">
                        <option value="bottom-center"${cfg.dotsPosition === 'bottom-center' ? ' selected' : ''}>Bottom Center</option>
                        <option value="bottom-left"${cfg.dotsPosition === 'bottom-left' ? ' selected' : ''}>Bottom Left</option>
                        <option value="bottom-right"${cfg.dotsPosition === 'bottom-right' ? ' selected' : ''}>Bottom Right</option>
                        <option value="top-center"${cfg.dotsPosition === 'top-center' ? ' selected' : ''}>Top Center</option>
                        <option value="top-right"${cfg.dotsPosition === 'top-right' ? ' selected' : ''}>Top Right</option>
                    </select>
                </div>` : ''}
                ${showProgControls ? `
                <div class="control-field">
                    <label for="carousel-prog-pos">Progress bar position</label>
                    <select id="carousel-prog-pos" class="select input" data-carousel-field="progressPosition">
                        <option value="bottom"${cfg.progressPosition === 'bottom' ? ' selected' : ''}>Bottom edge</option>
                        <option value="top"${cfg.progressPosition === 'top' ? ' selected' : ''}>Top edge</option>
                    </select>
                </div>
                <div class="control-field">
                    <label for="carousel-prog-h">Progress bar height (px)</label>
                    <input id="carousel-prog-h" class="input" type="number" min="2" max="12" value="${cfg.progressHeight}" data-carousel-num="progressHeight">
                </div>` : ''}
            </div>` : ''}
        `;

        const playbackSectionHtml = `
            <div class="builder-card-heading"><div><h3>Playback &amp; rotation</h3><p class="display-muted">Control transition animation, rotation order, and default slide timing.</p></div></div>
            <div class="control-grid" style="margin-bottom:18px;">
                <div class="control-field">
                    <label for="carousel-transition">Transition animation</label>
                    <select id="carousel-transition" class="select input" data-carousel-field="transition">
                        ${TRANSITION_OPTIONS.map(([id, label]) => `<option value="${esc(id)}"${cfg.transition === id ? ' selected' : ''}>${esc(label)}</option>`).join('')}
                    </select>
                </div>
                <div class="control-field">
                    <label for="carousel-order-mode">Rotation method</label>
                    <select id="carousel-order-mode" class="select input" data-carousel-field="orderMode">
                        ${ORDER_OPTIONS.map(([id, label]) => `<option value="${esc(id)}"${cfg.orderMode === id ? ' selected' : ''}>${esc(label)}</option>`).join('')}
                    </select>
                    ${cfg.orderMode === 'weighted' ? '<small>Set per-slide weights in the Slides tab — live odds % update automatically.</small>' : ''}
                </div>
                <div class="control-field">
                    <label for="carousel-interval">Default interval (seconds)</label>
                    <input id="carousel-interval" class="input" type="number" min="2" max="120" value="${cfg.intervalSeconds}" data-carousel-num="intervalSeconds">
                </div>
                <div class="control-field toggle-field" style="align-self:end;"><input id="carousel-autoplay" type="checkbox" data-carousel-check="autoPlay"${cfg.autoPlay ? ' checked' : ''}><label for="carousel-autoplay">Auto-advance slides</label></div>
            </div>
            <div class="builder-card-heading"><div><h3>Visible elements</h3><p class="display-muted">Toggle which elements appear on standard cards and indicators.</p></div></div>
            <div class="control-grid">
                <div class="control-field toggle-field"><input id="carousel-show-title" type="checkbox" data-carousel-check="showTitle"${cfg.showTitle ? ' checked' : ''}><label for="carousel-show-title">Show title</label></div>
                <div class="control-field toggle-field"><input id="carousel-show-sub" type="checkbox" data-carousel-check="showSubtitle"${cfg.showSubtitle ? ' checked' : ''}><label for="carousel-show-sub">Show subtitle</label></div>
                <div class="control-field toggle-field"><input id="carousel-show-badge" type="checkbox" data-carousel-check="showBadge"${cfg.showBadge ? ' checked' : ''}><label for="carousel-show-badge">Show badge</label></div>
                <div class="control-field toggle-field"><input id="carousel-show-img" type="checkbox" data-carousel-check="showImage"${cfg.showImage ? ' checked' : ''}><label for="carousel-show-img">Show image</label></div>
                <div class="control-field toggle-field"><input id="carousel-show-dots" type="checkbox" data-carousel-check="showDots"${cfg.showDots ? ' checked' : ''}><label for="carousel-show-dots">Show dot indicators</label></div>
                <div class="control-field toggle-field"><input id="carousel-show-prog" type="checkbox" data-carousel-check="showProgress"${cfg.showProgress ? ' checked' : ''}><label for="carousel-show-prog">Show progress bar</label></div>
            </div>
        `;

        designRoot.innerHTML = `
            <div class="tabs-nav carousel-design-tabs" role="tablist" aria-label="Carousel design sections">
                <button type="button" class="tab-btn${activeSection === 'slides' ? ' active' : ''}" data-carousel-section="slides" role="tab" aria-selected="${activeSection === 'slides'}">Slides (${esc(slideCountLabel)})</button>
                <button type="button" class="tab-btn${activeSection === 'arrangement' ? ' active' : ''}" data-carousel-section="arrangement" role="tab" aria-selected="${activeSection === 'arrangement'}">Card Arrangement</button>
                <button type="button" class="tab-btn${activeSection === 'playback' ? ' active' : ''}" data-carousel-section="playback" role="tab" aria-selected="${activeSection === 'playback'}">Playback &amp; Visibility</button>
            </div>
            ${activeSection === 'arrangement' ? arrangementSectionHtml : activeSection === 'playback' ? playbackSectionHtml : slidesSectionHtml}
        `;
    }

    function renderAppearance() {
        const cfg = ensureCarousel();
        if (!cfg || !appearanceRoot) return;
        const titleFontBound = isVarToken(cfg.fontFamily);
        const subFontBound = isVarToken(cfg.subtitleFontFamily);
        const isOverlay = cfg.layout === 'overlay';
        const showMediaControls = cfg.showImage || cfg.layout === 'image-only';

        const surfaceTabHtml = `
            <div class="builder-card-heading"><div><h3>Broadcast theme</h3><p class="display-muted">Apply a cohesive broadcast palette, then fine-tune fill, border, or effects below.</p></div></div>
            <div class="counter-theme-grid" role="radiogroup" aria-label="Broadcast theme" style="margin-bottom:18px;">
                ${THEME_SWATCHES.map(([id, label, bg, accent, border]) => `<button type="button" class="counter-theme-swatch${(cfg.theme || 'modern') === id ? ' active' : ''}" data-carousel-theme="${esc(id)}" aria-pressed="${(cfg.theme || 'modern') === id}"><span class="counter-theme-bar" style="background:${esc(bg)};border-color:${esc(border)};"><i style="background:${esc(accent)};border-radius:3px;"></i><i style="background:${esc(accent)};border-radius:3px;opacity:0.45;"></i><i style="background:${esc(accent)};border-radius:3px;opacity:0.25;"></i></span><span>${esc(label)}</span></button>`).join('')}
            </div>
            <div class="builder-card-heading"><div><h3>Card fill &amp; gradient</h3><p class="display-muted">Use Shared Palettes, Linear/Radial gradients, brightness/contrast, or <code>{}</code> variable bindings.</p></div></div>
            ${renderFillPanel(cfg)}
            <div class="builder-card-heading"><div><h3>Surface, border &amp; spacing</h3><p class="display-muted">Control frame depth, accent stripe, blur, and outer spacing.</p></div></div>
            <div class="control-grid">
                ${colorField('carousel-col-borderColor', 'Border color', 'borderColor', cfg.borderColor, '#ffffff24', false)}
                <div class="control-field"><label for="carousel-border-width">Border width (px)</label><input id="carousel-border-width" class="input" type="number" min="0" max="8" step="0.5" value="${cfg.borderWidth}" data-carousel-num="borderWidth"></div>
                <div class="control-field"><label for="carousel-radius">Card radius (px)</label><input id="carousel-radius" class="input" type="number" min="0" max="48" value="${cfg.radius}" data-carousel-num="radius"></div>
                <div class="control-field"><label for="carousel-padding">Card padding (px)</label><input id="carousel-padding" class="input" type="number" min="0" max="48" value="${cfg.padding}" data-carousel-num="padding"></div>
                <div class="control-field">
                    <label for="carousel-accent-bar">Accent stripe</label>
                    <select id="carousel-accent-bar" class="select input" data-carousel-field="accentBar">
                        <option value="none"${cfg.accentBar === 'none' ? ' selected' : ''}>None</option>
                        <option value="left"${cfg.accentBar === 'left' ? ' selected' : ''}>Left edge</option>
                        <option value="top"${cfg.accentBar === 'top' ? ' selected' : ''}>Top edge</option>
                        <option value="bottom"${cfg.accentBar === 'bottom' ? ' selected' : ''}>Bottom edge</option>
                        <option value="right"${cfg.accentBar === 'right' ? ' selected' : ''}>Right edge</option>
                    </select>
                </div>
                <div class="control-field">
                    <label for="carousel-shadow">Card shadow</label>
                    <select id="carousel-shadow" class="select input" data-carousel-field="cardShadow">
                        <option value="none"${cfg.cardShadow === 'none' ? ' selected' : ''}>None</option>
                        <option value="soft"${cfg.cardShadow === 'soft' ? ' selected' : ''}>Soft</option>
                        <option value="crisp"${cfg.cardShadow === 'crisp' ? ' selected' : ''}>Crisp</option>
                        <option value="elevated"${cfg.cardShadow === 'elevated' ? ' selected' : ''}>Elevated</option>
                        <option value="glow"${cfg.cardShadow === 'glow' ? ' selected' : ''}>Accent Glow</option>
                    </select>
                </div>
                <div class="control-field"><label for="carousel-blur">Backdrop blur (px)</label><input id="carousel-blur" class="input" type="number" min="0" max="24" value="${cfg.backdropBlur}" data-carousel-num="backdropBlur"></div>
                ${isOverlay ? `
                    ${colorField('carousel-col-scrimColor', 'Overlay scrim color', 'scrimColor', cfg.scrimColor, '#000000', false)}
                    <div class="control-field"><label for="carousel-scrim-op">Overlay scrim opacity (%)</label><input id="carousel-scrim-op" class="input" type="number" min="0" max="100" value="${cfg.scrimOpacity}" data-carousel-num="scrimOpacity"></div>
                ` : ''}
            </div>
        `;

        const colorsTabHtml = `
            <div class="builder-card-heading"><div><h3>Text &amp; badge colors</h3><p class="display-muted">Colors support 8-digit #RRGGBBAA opacity and variable bindings via <code>{}</code>.</p></div></div>
            <div class="control-grid" style="margin-bottom:18px;">
                ${colorField('carousel-col-titleColor', 'Title color', 'titleColor', cfg.titleColor, '#f8fafc', false)}
                ${colorField('carousel-col-subtitleColor', 'Subtitle color', 'subtitleColor', cfg.subtitleColor, '#cbd5e1', false)}
                ${colorField('carousel-col-badgeBackground', 'Badge background', 'badgeBackground', cfg.badgeBackground, '#6366f1', false)}
                ${colorField('carousel-col-badgeTextColor', 'Badge text', 'badgeTextColor', cfg.badgeTextColor, '#ffffff', false)}
            </div>
            <div class="builder-card-heading"><div><h3>Accents, indicators &amp; media backdrop</h3><p class="display-muted">Only active indicator colors are shown based on your Playback &amp; Visibility settings.</p></div></div>
            <div class="control-grid">
                ${colorField('carousel-col-accentColor', 'Accent / progress fill', 'accentColor', cfg.accentColor, '#818cf8', false)}
                ${cfg.showProgress ? colorField('carousel-col-progressTrackColor', 'Progress track', 'progressTrackColor', cfg.progressTrackColor, '#ffffff1f', false) : ''}
                ${cfg.showDots ? colorField('carousel-col-dotActiveColor', 'Active dot (auto = accent)', 'dotActiveColor', cfg.dotActiveColor, '', true) : ''}
                ${cfg.showDots ? colorField('carousel-col-dotColor', 'Inactive dot color', 'dotColor', cfg.dotColor, '#ffffff55', false) : ''}
                ${showMediaControls ? colorField('carousel-col-imageBackground', 'Image backdrop', 'imageBackground', cfg.imageBackground, '#00000000', false) : ''}
            </div>
        `;

        const typographyTabHtml = `
            <div class="builder-card-heading"><div><h3>Typography &amp; fonts</h3><p class="display-muted">Choose Broadcast or Google Fonts independently for titles and subtitles.</p></div></div>
            <div class="control-grid" style="margin-bottom:20px;">
                <div class="control-field">
                    <label for="carousel-font-select">Title font family</label>
                    <div class="display-font-combo">
                        <select id="carousel-font-select" class="select input" data-carousel-font-select="fontFamily">${fontOptionsHtml(cfg.fontFamily, false)}</select>
                        <div class="display-font-custom-row">
                            <input id="carousel-font" class="input" type="text" maxlength="120" value="${esc(cfg.fontFamily)}" data-carousel-field="fontFamily" placeholder="sans-serif">
                            <button type="button" class="btn btn-sm counter-var-btn${titleFontBound ? ' active' : ''}" data-carousel-pick-font="fontFamily" title="Bind font variable">{}</button>
                        </div>
                    </div>
                </div>
                <div class="control-field">
                    <label for="carousel-subfont-select">Subtitle font family</label>
                    <div class="display-font-combo">
                        <select id="carousel-subfont-select" class="select input" data-carousel-font-select="subtitleFontFamily">${fontOptionsHtml(cfg.subtitleFontFamily, true)}</select>
                        <div class="display-font-custom-row">
                            <input id="carousel-subfont" class="input" type="text" maxlength="120" value="${esc(cfg.subtitleFontFamily)}" data-carousel-field="subtitleFontFamily" placeholder="Same as title">
                            <button type="button" class="btn btn-sm counter-var-btn${subFontBound ? ' active' : ''}" data-carousel-pick-font="subtitleFontFamily" title="Bind font variable">{}</button>
                        </div>
                    </div>
                </div>
                <div class="control-field">
                    <label for="carousel-text-fit">Auto-fit text scaling</label>
                    <select id="carousel-text-fit" class="select input" data-carousel-field="textFit">
                        <option value="fit"${(cfg.textFit || 'fit') === 'fit' ? ' selected' : ''}>Fill box (Scale up &amp; down)</option>
                        <option value="shrink"${cfg.textFit === 'shrink' ? ' selected' : ''}>Shrink to fit (No ellipses)</option>
                        <option value="none"${cfg.textFit === 'none' ? ' selected' : ''}>Fixed pixel sizes</option>
                    </select>
                </div>
                <div class="control-field"><label for="carousel-font-size">Title size (px)</label><input id="carousel-font-size" class="input" type="number" min="10" max="72" value="${cfg.fontSize}" data-carousel-num="fontSize"></div>
                <div class="control-field"><label for="carousel-sub-size">Subtitle size (px)</label><input id="carousel-sub-size" class="input" type="number" min="9" max="48" value="${cfg.subtitleSize}" data-carousel-num="subtitleSize"></div>
                <div class="control-field"><label for="carousel-badge-size">Badge size (px)</label><input id="carousel-badge-size" class="input" type="number" min="8" max="28" value="${cfg.badgeSize}" data-carousel-num="badgeSize"></div>
                <div class="control-field">
                    <label for="carousel-title-weight">Title weight</label>
                    <select id="carousel-title-weight" class="select input" data-carousel-num="titleWeight">
                        ${[400, 500, 600, 700, 750, 800, 900].map(w => `<option value="${w}"${Number(cfg.titleWeight) === w ? ' selected' : ''}>${w}</option>`).join('')}
                    </select>
                </div>
                <div class="control-field">
                    <label for="carousel-sub-weight">Subtitle weight</label>
                    <select id="carousel-sub-weight" class="select input" data-carousel-num="subtitleWeight">
                        ${[300, 400, 500, 600, 700, 800].map(w => `<option value="${w}"${Number(cfg.subtitleWeight) === w ? ' selected' : ''}>${w}</option>`).join('')}
                    </select>
                </div>
                <div class="control-field">
                    <label for="carousel-text-shadow">Text shadow</label>
                    <select id="carousel-text-shadow" class="select input" data-carousel-field="textShadow">
                        <option value="none"${cfg.textShadow === 'none' ? ' selected' : ''}>None</option>
                        <option value="soft"${cfg.textShadow === 'soft' ? ' selected' : ''}>Soft Drop</option>
                        <option value="crisp"${cfg.textShadow === 'crisp' ? ' selected' : ''}>Crisp Broadcast</option>
                        <option value="glow"${cfg.textShadow === 'glow' ? ' selected' : ''}>Accent Glow</option>
                    </select>
                </div>
                <div class="control-field">
                    <label for="carousel-title-transform">Title case</label>
                    <select id="carousel-title-transform" class="select input" data-carousel-field="titleTransform">
                        <option value="none"${cfg.titleTransform === 'none' ? ' selected' : ''}>Normal</option>
                        <option value="uppercase"${cfg.titleTransform === 'uppercase' ? ' selected' : ''}>UPPERCASE</option>
                        <option value="capitalize"${cfg.titleTransform === 'capitalize' ? ' selected' : ''}>Capitalize</option>
                    </select>
                </div>
                <div class="control-field"><label for="carousel-letter-spacing">Title letter spacing (px)</label><input id="carousel-letter-spacing" class="input" type="number" min="-2" max="10" step="0.5" value="${cfg.titleLetterSpacing}" data-carousel-num="titleLetterSpacing"></div>
                <div class="control-field"><label for="carousel-badge-radius">Badge radius (px)</label><input id="carousel-badge-radius" class="input" type="number" min="0" max="999" value="${cfg.badgeRadius}" data-carousel-num="badgeRadius"></div>
                <div class="control-field"><label for="carousel-title-lines">Title max lines (0 = no ellipses)</label><input id="carousel-title-lines" class="input" type="number" min="0" max="6" value="${cfg.titleLines}" data-carousel-num="titleLines"></div>
                <div class="control-field"><label for="carousel-sub-lines">Subtitle max lines (0 = no ellipses)</label><input id="carousel-sub-lines" class="input" type="number" min="0" max="8" value="${cfg.subtitleLines}" data-carousel-num="subtitleLines"></div>
            </div>

            <div class="builder-card-heading"><div><h3>Alignment &amp; media framing</h3><p class="display-muted">Align text horizontally and vertically, and frame images or transparent logos cleanly.</p></div></div>
            <div class="control-grid">
                <div class="control-field">
                    <span class="control-label">Text alignment</span>
                    <div class="tabs-nav" role="group" aria-label="Text alignment">
                        <button type="button" class="tab-btn${cfg.textAlign === 'left' ? ' active' : ''}" data-carousel-set-field="textAlign" data-val="left" title="Align left">${ALIGN_LEFT_SVG}</button>
                        <button type="button" class="tab-btn${cfg.textAlign === 'center' ? ' active' : ''}" data-carousel-set-field="textAlign" data-val="center" title="Align center">${ALIGN_CENTER_SVG}</button>
                        <button type="button" class="tab-btn${cfg.textAlign === 'right' ? ' active' : ''}" data-carousel-set-field="textAlign" data-val="right" title="Align right">${ALIGN_RIGHT_SVG}</button>
                    </div>
                </div>
                <div class="control-field">
                    <span class="control-label">Vertical alignment</span>
                    <div class="tabs-nav" role="group" aria-label="Vertical alignment">
                        <button type="button" class="tab-btn${cfg.verticalAlign === 'top' ? ' active' : ''}" data-carousel-set-field="verticalAlign" data-val="top" title="Align top">${VALIGN_TOP_SVG}</button>
                        <button type="button" class="tab-btn${cfg.verticalAlign === 'center' ? ' active' : ''}" data-carousel-set-field="verticalAlign" data-val="center" title="Align middle">${VALIGN_MID_SVG}</button>
                        <button type="button" class="tab-btn${cfg.verticalAlign === 'bottom' ? ' active' : ''}" data-carousel-set-field="verticalAlign" data-val="bottom" title="Align bottom">${VALIGN_BOT_SVG}</button>
                    </div>
                </div>
                <div class="control-field"><label for="carousel-content-gap">Media / text gap (px)</label><input id="carousel-content-gap" class="input" type="number" min="0" max="40" value="${cfg.contentGap}" data-carousel-num="contentGap"></div>
                <div class="control-field"><label for="carousel-text-gap">Text line gap (px)</label><input id="carousel-text-gap" class="input" type="number" min="0" max="24" value="${cfg.textGap}" data-carousel-num="textGap"></div>
                ${showMediaControls ? `
                <div class="control-field">
                    <label for="carousel-img-fit">Image fit</label>
                    <select id="carousel-img-fit" class="select input" data-carousel-field="imageFit">
                        <option value="cover"${cfg.imageFit === 'cover' ? ' selected' : ''}>Cover (Fill frame)</option>
                        <option value="contain"${cfg.imageFit === 'contain' ? ' selected' : ''}>Contain (Fit whole logo)</option>
                        <option value="scale-down"${cfg.imageFit === 'scale-down' ? ' selected' : ''}>Scale Down (Never upscale)</option>
                    </select>
                </div>
                <div class="control-field">
                    <label for="carousel-img-pos">Image focal position</label>
                    <select id="carousel-img-pos" class="select input" data-carousel-field="imagePosition">
                        <option value="center"${cfg.imagePosition === 'center' ? ' selected' : ''}>Center</option>
                        <option value="top"${cfg.imagePosition === 'top' ? ' selected' : ''}>Top</option>
                        <option value="bottom"${cfg.imagePosition === 'bottom' ? ' selected' : ''}>Bottom</option>
                        <option value="left"${cfg.imagePosition === 'left' ? ' selected' : ''}>Left</option>
                        <option value="right"${cfg.imagePosition === 'right' ? ' selected' : ''}>Right</option>
                        <option value="top left"${cfg.imagePosition === 'top left' ? ' selected' : ''}>Top Left</option>
                        <option value="top right"${cfg.imagePosition === 'top right' ? ' selected' : ''}>Top Right</option>
                        <option value="bottom left"${cfg.imagePosition === 'bottom left' ? ' selected' : ''}>Bottom Left</option>
                        <option value="bottom right"${cfg.imagePosition === 'bottom right' ? ' selected' : ''}>Bottom Right</option>
                    </select>
                </div>
                <div class="control-field"><label for="carousel-img-size">Image area % (15–80)</label><input id="carousel-img-size" class="input" type="number" min="15" max="80" value="${cfg.imageSize}" data-carousel-num="imageSize"></div>
                <div class="control-field"><label for="carousel-img-pad">Image padding (px)</label><input id="carousel-img-pad" class="input" type="number" min="0" max="32" value="${cfg.imagePadding}" data-carousel-num="imagePadding"></div>
                <div class="control-field"><label for="carousel-img-radius">Image radius (px)</label><input id="carousel-img-radius" class="input" type="number" min="0" max="48" value="${cfg.imageRadius}" data-carousel-num="imageRadius"></div>
                ` : ''}
            </div>
        `;

        appearanceRoot.innerHTML = `
            <div class="tabs-nav carousel-design-tabs" role="tablist" aria-label="Carousel appearance sections">
                <button type="button" class="tab-btn${activeAppearanceTab === 'surface' ? ' active' : ''}" data-carousel-app-tab="surface" role="tab" aria-selected="${activeAppearanceTab === 'surface'}">Theme &amp; Surface</button>
                <button type="button" class="tab-btn${activeAppearanceTab === 'colors' ? ' active' : ''}" data-carousel-app-tab="colors" role="tab" aria-selected="${activeAppearanceTab === 'colors'}">Colors</button>
                <button type="button" class="tab-btn${activeAppearanceTab === 'typography' ? ' active' : ''}" data-carousel-app-tab="typography" role="tab" aria-selected="${activeAppearanceTab === 'typography'}">Typography &amp; Framing</button>
            </div>
            ${activeAppearanceTab === 'colors' ? colorsTabHtml : activeAppearanceTab === 'typography' ? typographyTabHtml : surfaceTabHtml}
        `;
    }

    function render() {
        renderDesign();
        renderAppearance();
    }

    function handleClick(event) {
        const cfg = ensureCarousel();
        if (!cfg) return;
        const secBtn = event.target.closest('[data-carousel-section]');
        if (secBtn) {
            activeSection = secBtn.dataset.carouselSection;
            try { localStorage.setItem(TAB_KEY, activeSection); } catch { /* ignore */ }
            renderDesign();
            return;
        }
        const appTabBtn = event.target.closest('[data-carousel-app-tab]');
        if (appTabBtn) {
            activeAppearanceTab = appTabBtn.dataset.carouselAppTab;
            try { localStorage.setItem(APP_TAB_KEY, activeAppearanceTab); } catch { /* ignore */ }
            renderAppearance();
            return;
        }
        const previewBtn = event.target.closest('[data-slide-preview]');
        if (previewBtn && onPreviewSlide) {
            event.stopPropagation();
            onPreviewSlide(Number(previewBtn.dataset.slidePreview) || 0);
            return;
        }
        if (event.target.closest('[data-slides-expand-all]')) {
            cfg.slides.forEach((_, i) => expandedSlides.add(i));
            renderDesign();
            return;
        }
        if (event.target.closest('[data-slides-collapse-all]')) {
            expandedSlides.clear();
            renderDesign();
            return;
        }
        const dupBtn = event.target.closest('[data-slide-dup]');
        if (dupBtn) {
            event.stopPropagation();
            const idx = Number(dupBtn.dataset.slideDup);
            if (cfg.slides.length >= 30 || !Number.isInteger(idx) || !cfg.slides[idx]) return;
            const clone = JSON.parse(JSON.stringify(cfg.slides[idx]));
            clone.title = clone.title ? `${clone.title} (Copy)`.slice(0, 120) : `Slide ${cfg.slides.length + 1}`;
            cfg.slides.splice(idx + 1, 0, clone);
            expandedSlides.add(idx + 1);
            renderDesign();
            onChange();
            return;
        }
        const toggleHead = event.target.closest('[data-slide-toggle]');
        if (toggleHead && !event.target.closest('button, input, select')) {
            const idx = Number(toggleHead.dataset.slideToggle);
            if (Number.isInteger(idx)) {
                if (expandedSlides.has(idx)) expandedSlides.delete(idx);
                else expandedSlides.add(idx);
                renderDesign();
            }
            return;
        }
        const cardModeBtn = event.target.closest('[data-carousel-card-mode]');
        if (cardModeBtn) {
            cfg.cardMode = cardModeBtn.dataset.carouselCardMode;
            const draft = getDraft();
            const selectedSet = (getSets() || []).find(s => s.id === draft.catalogId) || (getSets() || [])[0];
            if (cfg.cardMode === 'blueprint' && (!cfg.fieldLayout || !cfg.fieldLayout.length)) {
                seedBlueprint(cfg, selectedSet);
            }
            renderDesign();
            onChange();
            return;
        }
        const bpAddBtn = event.target.closest('[data-bp-add]');
        if (bpAddBtn) {
            const key = designRoot?.querySelector('#carousel-bp-add-select')?.value;
            if (!key || cfg.fieldLayout.length >= 24) return;
            const draft = getDraft();
            const selectedSet = (getSets() || []).find(s => s.id === draft.catalogId);
            const fDef = selectedSet?.fields?.find(f => f.key === key);
            const style = fDef?.type === 'image' ? 'image'
                : fDef?.type === 'color' ? 'color'
                    : (fDef?.type === 'number' || fDef?.type === 'counter') ? 'stat'
                        : key === '$label' ? 'title' : 'subtitle';
            const zone = style === 'image' ? 'media' : style === 'title' ? 'body-main' : style === 'stat' ? 'top-right' : 'body-bottom';
            cfg.fieldLayout.push({ key, zone, style, label: fDef?.label || '', prefix: '', suffix: '', color: '', background: '', fontSize: 0, fontWeight: 0 });
            selectedBpIdx = cfg.fieldLayout.length - 1;
            renderDesign();
            onChange();
            return;
        }
        const bpSelBtn = event.target.closest('[data-bp-select]');
        if (bpSelBtn) {
            event.stopPropagation();
            selectedBpIdx = Number(bpSelBtn.dataset.bpSelect) || 0;
            renderDesign();
            return;
        }
        const bpRemBtn = event.target.closest('[data-bp-remove]');
        if (bpRemBtn) {
            const idx = Number(bpRemBtn.dataset.bpRemove);
            if (Number.isInteger(idx) && idx >= 0 && idx < cfg.fieldLayout.length) {
                cfg.fieldLayout.splice(idx, 1);
                selectedBpIdx = Math.max(0, Math.min(selectedBpIdx, cfg.fieldLayout.length - 1));
                renderDesign();
                onChange();
            }
            return;
        }
        const bpPickCol = event.target.closest('[data-bp-pick-color]');
        if (bpPickCol && pickColor && cfg.fieldLayout[selectedBpIdx]) {
            const field = bpPickCol.dataset.bpPickColor;
            pickColor({
                allowMember: true,
                onSelect: token => {
                    cfg.fieldLayout[selectedBpIdx][field] = token;
                    renderDesign();
                    onChange();
                }
            });
            return;
        }
        const bpZoneEl = event.target.closest('[data-bp-zone]');
        if (bpZoneEl && cfg.fieldLayout[selectedBpIdx]) {
            cfg.fieldLayout[selectedBpIdx].zone = bpZoneEl.dataset.bpZone;
            renderDesign();
            onChange();
            return;
        }
        const srcBtn = event.target.closest('[data-carousel-source]');
        if (srcBtn) {
            cfg.sourceMode = srcBtn.dataset.carouselSource;
            const draft = getDraft();
            if (cfg.sourceMode === 'set' && !draft.catalogId) draft.catalogId = (getSets() || [])[0]?.id || '';
            renderDesign();
            onChange();
            if (cfg.sourceMode === 'schedule') onScheduleSource?.();
            return;
        }
        const layoutBtn = event.target.closest('[data-carousel-layout]');
        if (layoutBtn) {
            cfg.layout = layoutBtn.dataset.carouselLayout;
            renderDesign();
            renderAppearance();
            onChange();
            return;
        }
        const setFieldBtn = event.target.closest('[data-carousel-set-field]');
        if (setFieldBtn) {
            cfg[setFieldBtn.dataset.carouselSetField] = setFieldBtn.dataset.val;
            renderAppearance();
            onChange();
            return;
        }
        const slidePalLib = event.target.closest('[data-slide-palette-lib]');
        if (slidePalLib && window.StreamPulsePalettes?.openManagerModal) {
            const idx = Number(slidePalLib.dataset.slidePaletteLib);
            if (!Number.isInteger(idx) || !cfg.slides[idx]) return;
            window.StreamPulsePalettes.openManagerModal({
                currentColors: cfg.slides[idx].gradientColors?.length >= 2 ? cfg.slides[idx].gradientColors : [cfg.slides[idx].background || cfg.background || '#0f172a', '#6366f1'],
                currentPaletteId: cfg.slides[idx].gradientPalette || '',
                onSelect: picked => {
                    if (!picked?.colors?.length) return;
                    cfg.slides[idx].gradientColors = picked.colors.slice(0, 8);
                    cfg.slides[idx].gradientPalette = picked.paletteId || '';
                    cfg.slides[idx].background = '';
                    renderDesign();
                    onChange();
                }
            });
            return;
        }
        const slidePalClear = event.target.closest('[data-slide-palette-clear]');
        if (slidePalClear) {
            const idx = Number(slidePalClear.dataset.slidePaletteClear);
            if (!Number.isInteger(idx) || !cfg.slides[idx]) return;
            cfg.slides[idx].gradientColors = [];
            cfg.slides[idx].gradientPalette = '';
            renderDesign();
            onChange();
            return;
        }
        const addBtn = event.target.closest('[data-slide-add]');
        if (addBtn) {
            if (cfg.slides.length >= 30) return;
            cfg.slides.push({ title: `Slide ${cfg.slides.length + 1}`, subtitle: '', badge: '', image: '', weight: 1, duration: 0, accentColor: '', background: '', gradientColors: [], gradientPalette: '' });
            expandedSlides.add(cfg.slides.length - 1);
            renderDesign();
            onChange();
            return;
        }
        const pickImgBtn = event.target.closest('[data-slide-pick-image]');
        if (pickImgBtn && pickAsset) {
            const idx = Number(pickImgBtn.dataset.slidePickImage);
            if (!Number.isInteger(idx) || !cfg.slides[idx]) return;
            pickAsset(url => {
                if (!url) return;
                cfg.slides[idx].image = url;
                renderDesign();
                onChange();
            });
            return;
        }
        const remBtn = event.target.closest('[data-slide-remove]');
        if (remBtn) {
            event.stopPropagation();
            const idx = Number(remBtn.dataset.slideRemove);
            if (Number.isInteger(idx) && idx >= 0 && idx < cfg.slides.length) {
                cfg.slides.splice(idx, 1);
                const nextOpen = new Set();
                expandedSlides.forEach(i => {
                    if (i < idx) nextOpen.add(i);
                    else if (i > idx) nextOpen.add(i - 1);
                });
                expandedSlides.clear();
                nextOpen.forEach(i => expandedSlides.add(i));
                renderDesign();
                onChange();
            }
            return;
        }
        const fillModeBtn = event.target.closest('[data-carousel-fill-mode]');
        if (fillModeBtn) {
            const g = ensureGradient(cfg);
            g.enabled = fillModeBtn.dataset.carouselFillMode === 'gradient';
            if (g.enabled && !g.from) g.from = cfg.background || '#0f172ad9';
            if (g.enabled && !g.to) g.to = '#1e1b4bd9';
            renderAppearance();
            onChange();
            return;
        }
        if (event.target.closest('[data-cgrad-stop-add]')) {
            const g = ensureGradient(cfg);
            const stops = gradStopsOf(g);
            if (stops.length >= 8) return;
            const next = [...stops, '#38bdf8'];
            g.colors = next;
            g.from = next[0];
            g.to = next[next.length - 1];
            g.mid = '';
            g.paletteId = '';
            renderAppearance();
            onChange();
            return;
        }
        if (event.target.closest('[data-cgrad-stop-rev]')) {
            const g = ensureGradient(cfg);
            const rev = gradStopsOf(g).reverse();
            if (rev.length >= 3) {
                g.colors = rev;
                g.from = rev[0];
                g.to = rev[rev.length - 1];
                g.mid = '';
            } else {
                g.colors = [];
                g.from = rev[0] || g.from;
                g.to = rev[1] || g.to;
            }
            g.paletteId = '';
            renderAppearance();
            onChange();
            return;
        }
        const delStopBtn = event.target.closest('[data-cgrad-stop-del]');
        if (delStopBtn) {
            const g = ensureGradient(cfg);
            const idx = Number(delStopBtn.dataset.cgradStopDel);
            const stops = gradStopsOf(g);
            if (stops.length <= 2 || !Number.isInteger(idx)) return;
            stops.splice(idx, 1);
            if (stops.length >= 3) {
                g.colors = stops;
            } else {
                g.colors = [];
                g.from = stops[0];
                g.to = stops[1];
                g.mid = '';
            }
            g.paletteId = '';
            renderAppearance();
            onChange();
            return;
        }
        if (event.target.closest('[data-cgrad-palette-save]')) {
            const g = ensureGradient(cfg);
            const stops = gradStopsOf(g);
            (async () => {
                const name = window.StreamPulse?.prompt
                    ? await window.StreamPulse.prompt('Save Color Palette', 'Save color palette to Shared Library as:', 'Carousel Palette')
                    : null;
                if (!name || !name.trim()) return;
                const created = await window.StreamPulsePalettes?.create?.({ name: name.trim(), colors: stops, angle: g.angle ?? 135 });
                if (created?.id) g.paletteId = created.id;
                renderAppearance();
                onChange();
            })();
            return;
        }
        if (event.target.closest('[data-cgrad-palette-lib]') && window.StreamPulsePalettes?.openManagerModal) {
            const g = ensureGradient(cfg);
            window.StreamPulsePalettes.openManagerModal({
                currentColors: gradStopsOf(g),
                currentPaletteId: g.paletteId || '',
                onSelect: picked => {
                    if (!picked?.colors?.length) return;
                    g.enabled = true;
                    g.paletteId = picked.paletteId || '';
                    if (picked.angle != null) g.angle = Number(picked.angle) || 135;
                    if (picked.colors.length >= 3) {
                        g.colors = picked.colors.slice(0, 8);
                        g.from = g.colors[0];
                        g.to = g.colors[g.colors.length - 1];
                        g.mid = '';
                    } else {
                        g.colors = [];
                        g.from = picked.colors[0];
                        g.to = picked.colors[1] || picked.colors[0];
                        g.mid = '';
                    }
                    renderAppearance();
                    onChange();
                }
            });
            return;
        }
        const themeBtn = event.target.closest('[data-carousel-theme]');
        if (themeBtn) {
            const id = themeBtn.dataset.carouselTheme;
            if (THEME_PRESETS[id]) {
                cfg.theme = id;
                Object.assign(cfg, THEME_PRESETS[id]);
                const g = ensureGradient(cfg);
                if (THEME_PRESETS[id].backgroundEnd) {
                    g.enabled = true;
                    g.type = 'linear';
                    g.angle = 135;
                    g.colors = [];
                    g.paletteId = '';
                    g.from = THEME_PRESETS[id].background;
                    g.to = THEME_PRESETS[id].backgroundEnd;
                    g.mid = '';
                } else {
                    g.enabled = false;
                }
                renderAppearance();
                onChange();
            }
            return;
        }
        const unbindBtn = event.target.closest('[data-carousel-unbind]');
        if (unbindBtn) {
            const field = unbindBtn.dataset.carouselUnbind;
            const meta = COLOR_FIELDS.find(([k]) => k === field);
            if (meta && meta[3]) {
                cfg[field] = '';
            } else {
                const preset = THEME_PRESETS[cfg.theme] || THEME_PRESETS.modern;
                cfg[field] = preset[field] ?? meta?.[2] ?? '#ffffff';
            }
            renderAppearance();
            onChange();
            return;
        }
        const pickBtn = event.target.closest('[data-carousel-pick-color]');
        if (pickBtn && pickColor) {
            const field = pickBtn.dataset.carouselPickColor;
            pickColor({
                allowMember: cfg.sourceMode === 'set',
                onSelect: token => {
                    cfg[field] = token;
                    renderAppearance();
                    onChange();
                }
            });
            return;
        }
        const pickFontBtn = event.target.closest('[data-carousel-pick-font]');
        if (pickFontBtn && pickFont) {
            const field = pickFontBtn.dataset.carouselPickFont || 'fontFamily';
            pickFont({
                onSelect: token => {
                    cfg[field] = token;
                    window.OverlayShared?.loadGoogleFont?.(token);
                    renderAppearance();
                    onChange();
                }
            });
        }
    }

    function handleInput(event) {
        const cfg = ensureCarousel();
        if (!cfg) return;
        const target = event.target;
        if (target.dataset.cgradPalette) {
            const g = ensureGradient(cfg);
            const palId = target.value;
            if (!palId) {
                g.paletteId = '';
                onChange();
                return;
            }
            const pal = window.StreamPulsePalettes?.getById?.(palId);
            if (pal?.colors?.length >= 2) {
                g.paletteId = palId;
                if (pal.angle != null) g.angle = Number(pal.angle) || 135;
                if (pal.colors.length >= 3) {
                    g.colors = pal.colors.slice(0, 8);
                    g.from = g.colors[0];
                    g.to = g.colors[g.colors.length - 1];
                    g.mid = '';
                } else {
                    g.colors = [];
                    g.from = pal.colors[0];
                    g.to = pal.colors[1];
                    g.mid = '';
                }
                renderAppearance();
                onChange();
            }
            return;
        }
        if (target.dataset.cgradStopColor != null) {
            const g = ensureGradient(cfg);
            const idx = Number(target.dataset.cgradStopColor);
            const stops = gradStopsOf(g);
            if (Number.isInteger(idx) && idx >= 0 && idx < stops.length) {
                stops[idx] = target.value;
                g.colors = stops;
                g.from = stops[0];
                g.to = stops[stops.length - 1];
                g.paletteId = '';
                const bar = appearanceRoot?.querySelector('[data-cgrad-preview]');
                if (bar) {
                    bar.style.background = window.StreamPulsePalettes?.buildGradientCss
                        ? window.StreamPulsePalettes.buildGradientCss(stops, { type: 'linear', angle: 90, blendMode: g.blendMode, spread: g.spread, repeat: g.repeat })
                        : `linear-gradient(90deg, ${stops.join(', ')})`;
                }
                onChange();
            }
            return;
        }
        if (target.dataset.cgradMidToggle) {
            const g = ensureGradient(cfg);
            g.mid = target.checked ? (g.mid || '#6366f1') : '';
            g.paletteId = '';
            renderAppearance();
            onChange();
            return;
        }
        if (target.dataset.cgradCheck) {
            const g = ensureGradient(cfg);
            g[target.dataset.cgradCheck] = target.checked;
            renderAppearance();
            onChange();
            return;
        }
        if (target.dataset.cgradColor) {
            const g = ensureGradient(cfg);
            const key = target.dataset.cgradColor;
            const cur = String(g[key] || '');
            const alpha = /^#[a-f0-9]{8}$/i.test(cur) ? cur.slice(7) : '';
            g[key] = `${target.value}${alpha}`;
            g.paletteId = '';
            const txt = target.closest('.display-color-pair')?.querySelector(`[data-cgrad-field="${key}"]`);
            if (txt) txt.value = g[key];
            const bar = appearanceRoot?.querySelector('[data-cgrad-preview]');
            if (bar) {
                const stops = gradStopsOf(g);
                bar.style.background = window.StreamPulsePalettes?.buildGradientCss
                    ? window.StreamPulsePalettes.buildGradientCss(stops, { type: 'linear', angle: 90, blendMode: g.blendMode, spread: g.spread, repeat: g.repeat })
                    : `linear-gradient(90deg, ${stops.join(', ')})`;
            }
            onChange();
            return;
        }
        if (target.dataset.cgradNum) {
            if (target.value === '') return;
            const val = Number(target.value);
            if (Number.isFinite(val)) {
                const g = ensureGradient(cfg);
                g[target.dataset.cgradNum] = val;
                if (['brightness', 'contrast', 'saturate'].includes(target.dataset.cgradNum)) {
                    const bar = appearanceRoot?.querySelector('[data-cgrad-preview]');
                    if (bar) {
                        bar.style.filter = [
                            (g.brightness ?? 100) !== 100 ? `brightness(${g.brightness}%)` : '',
                            (g.contrast ?? 100) !== 100 ? `contrast(${g.contrast}%)` : '',
                            (g.saturate ?? 100) !== 100 ? `saturate(${g.saturate}%)` : ''
                        ].filter(Boolean).join(' ');
                    }
                }
                onChange();
            }
            return;
        }
        if (target.dataset.cgradField) {
            const g = ensureGradient(cfg);
            const key = target.dataset.cgradField;
            g[key] = target.value;
            if (key === 'type') renderAppearance();
            onChange();
            return;
        }
        if (target.dataset.bpColor && cfg.fieldLayout[selectedBpIdx]) {
            const field = target.dataset.bpColor;
            cfg.fieldLayout[selectedBpIdx][field] = target.value;
            const txt = target.closest('.display-color-pair')?.querySelector('input[type="text"]');
            if (txt) txt.value = target.value;
            onChange();
            return;
        }
        if (target.dataset.bpNum && cfg.fieldLayout[selectedBpIdx]) {
            if (target.value === '') return;
            const val = Number(target.value);
            if (Number.isFinite(val)) {
                cfg.fieldLayout[selectedBpIdx][target.dataset.bpNum] = val;
                onChange();
            }
            return;
        }
        if (target.dataset.bpField && cfg.fieldLayout[selectedBpIdx]) {
            const field = target.dataset.bpField;
            cfg.fieldLayout[selectedBpIdx][field] = target.value;
            if (field === 'zone' || field === 'style') renderDesign();
            onChange();
            return;
        }
        if (target.id === 'carousel-visible-cards') {
            const val = Number(target.value);
            if (Number.isFinite(val)) {
                cfg.visibleCards = Math.min(6, Math.max(2, Math.round(val)));
                onChange();
            }
            return;
        }
        if (target.dataset.carouselFontSelect) {
            const field = target.dataset.carouselFontSelect;
            if (target.value !== '__custom__') {
                cfg[field] = target.value;
                window.OverlayShared?.loadGoogleFont?.(target.value);
                const textInput = target.closest('.display-font-combo')?.querySelector('input[type="text"]');
                if (textInput) textInput.value = target.value;
                onChange();
            }
            return;
        }
        if (target.dataset.slidePalette != null) {
            const idx = Number(target.dataset.slidePalette);
            if (!Number.isInteger(idx) || !cfg.slides[idx]) return;
            const palId = target.value;
            if (!palId) {
                cfg.slides[idx].gradientColors = [];
                cfg.slides[idx].gradientPalette = '';
                renderDesign();
                onChange();
                return;
            }
            const pal = window.StreamPulsePalettes?.getById?.(palId);
            if (pal?.colors?.length >= 2) {
                cfg.slides[idx].gradientColors = pal.colors.slice(0, 8);
                cfg.slides[idx].gradientPalette = palId;
                cfg.slides[idx].background = '';
                renderDesign();
                onChange();
            }
            return;
        }
        if (target.dataset.slideColor) {
            const idx = Number(target.dataset.slideIdx);
            const field = target.dataset.slideColor;
            if (Number.isInteger(idx) && cfg.slides[idx]) {
                cfg.slides[idx][field] = target.value;
                if (field === 'background') {
                    cfg.slides[idx].gradientColors = [];
                    cfg.slides[idx].gradientPalette = '';
                }
                const txt = target.closest('.display-color-pair')?.querySelector('input[type="text"]');
                if (txt) txt.value = target.value;
                onChange();
            }
            return;
        }
        if (target.dataset.slideField) {
            const idx = Number(target.dataset.slideIdx);
            const field = target.dataset.slideField;
            if (Number.isInteger(idx) && cfg.slides[idx]) {
                if (field === 'weight') {
                    cfg.slides[idx].weight = Math.min(100, Math.max(1, Math.round(Number(target.value) || 1)));
                    const total = cfg.slides.reduce((acc, s) => acc + Math.max(1, Number(s.weight) || 1), 0) || 1;
                    const totEl = designRoot?.querySelector('[data-weight-total]');
                    if (totEl) totEl.textContent = `Total weight: ${total}`;
                    const barEl = designRoot?.querySelector('[data-weight-bar]');
                    if (barEl) {
                        barEl.innerHTML = cfg.slides.map((s, i) => {
                            const w = Math.max(1, Number(s.weight) || 1);
                            const pct = Math.round((w / total) * 100);
                            return `<span style="flex:${w} 0 0;opacity:${(0.45 + ((i % 4) * 0.17)).toFixed(2)};" title="${esc(s.title || `Slide ${i + 1}`)}: ~${pct}%"></span>`;
                        }).join('');
                    }
                    cfg.slides.forEach((s, i) => {
                        const txt = `~${Math.round((Math.max(1, Number(s.weight) || 1) / total) * 100)}%`;
                        const pill = designRoot?.querySelector(`[data-slide-weight-pct="${i}"]`);
                        if (pill) pill.textContent = txt;
                        const pillIn = designRoot?.querySelector(`[data-slide-weight-pct-in="${i}"]`);
                        if (pillIn) pillIn.textContent = txt;
                    });
                } else if (field === 'duration') {
                    const n = Number(target.value);
                    cfg.slides[idx].duration = Number.isFinite(n) && n > 0 ? Math.min(120, Math.max(2, Math.round(n))) : 0;
                } else {
                    cfg.slides[idx][field] = target.value;
                    if (field === 'title') {
                        const headTitle = designRoot?.querySelector(`[data-slide-head-title="${idx}"]`);
                        if (headTitle) headTitle.textContent = target.value || cfg.slides[idx].badge || `Slide ${idx + 1}`;
                    }
                }
                onChange();
            }
            return;
        }
        if (target.matches('[data-carousel-set]')) {
            getDraft().catalogId = target.value;
            if (cfg.cardMode === 'blueprint') {
                const nextSet = (getSets() || []).find(s => s.id === target.value);
                seedBlueprint(cfg, nextSet);
            }
            renderDesign();
            onChange();
            return;
        }
        if (target.dataset.carouselCheck) {
            const key = target.dataset.carouselCheck;
            cfg[key] = target.checked;
            if (['autoPlay', 'showBadge', 'showDots', 'showProgress', 'showImage'].includes(key)) {
                renderDesign();
                renderAppearance();
            }
            onChange();
            return;
        }
        if (target.dataset.carouselColor) {
            const field = target.dataset.carouselColor;
            const cur = String(cfg[field] || '');
            const alpha = /^#[a-f0-9]{8}$/i.test(cur) ? cur.slice(7) : '';
            cfg[field] = `${target.value}${alpha}`;
            const textInput = target.closest('.display-color-pair')?.querySelector(`[data-carousel-field="${field}"]`);
            if (textInput) textInput.value = cfg[field];
            onChange();
            return;
        }
        if (target.dataset.carouselNum) {
            if (target.value === '') return;
            const val = Number(target.value);
            if (Number.isFinite(val)) {
                cfg[target.dataset.carouselNum] = val;
                onChange();
            }
            return;
        }
        if (target.dataset.carouselField) {
            const field = target.dataset.carouselField;
            cfg[field] = target.value;
            if (field === 'fontFamily' || field === 'subtitleFontFamily') {
                window.OverlayShared?.loadGoogleFont?.(target.value);
            }
            if (field === 'orderMode') {
                renderDesign();
            }
            onChange();
        }
    }

    function clearDragVisuals() {
        if (!designRoot) return;
        designRoot.querySelectorAll('.carousel-slide-row').forEach(row => {
            row.style.opacity = '';
            row.style.borderTop = '';
        });
    }

    function bindDragAndDrop(root) {
        root.addEventListener('dragstart', event => {
            const row = event.target.closest('.carousel-slide-row');
            if (!row || event.target.closest('input, textarea, select, button')) {
                event.preventDefault();
                return;
            }
            dragSlideIndex = Number(row.dataset.slideIndex);
            row.style.opacity = '0.45';
            event.dataTransfer.effectAllowed = 'move';
            try { event.dataTransfer.setData('text/plain', String(dragSlideIndex)); } catch { /* ignore */ }
        });
        root.addEventListener('dragover', event => {
            if (dragSlideIndex === null) return;
            const row = event.target.closest('.carousel-slide-row');
            if (!row) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
            root.querySelectorAll('.carousel-slide-row').forEach(r => { r.style.borderTop = ''; });
            if (Number(row.dataset.slideIndex) !== dragSlideIndex) {
                row.style.borderTop = '2px solid var(--accent)';
            }
        });
        root.addEventListener('dragleave', event => {
            const row = event.target.closest('.carousel-slide-row');
            if (row) row.style.borderTop = '';
        });
        root.addEventListener('drop', event => {
            if (dragSlideIndex === null) return;
            const row = event.target.closest('.carousel-slide-row');
            const cfg = ensureCarousel();
            clearDragVisuals();
            if (!row || !cfg) { dragSlideIndex = null; return; }
            event.preventDefault();
            const targetIndex = Number(row.dataset.slideIndex);
            const fromIndex = dragSlideIndex;
            dragSlideIndex = null;
            if (!Number.isInteger(fromIndex) || !Number.isInteger(targetIndex) || fromIndex === targetIndex) return;
            const [moved] = cfg.slides.splice(fromIndex, 1);
            if (!moved) return;
            cfg.slides.splice(targetIndex, 0, moved);
            const wasOpen = expandedSlides.has(fromIndex);
            const openSlides = new Set([...expandedSlides].map(i => cfg.slides[i === fromIndex ? targetIndex : (i > fromIndex && i <= targetIndex ? i - 1 : i < fromIndex && i >= targetIndex ? i + 1 : i)]).filter(Boolean));
            expandedSlides.clear();
            cfg.slides.forEach((s, idx) => {
                if (openSlides.has(s) || (wasOpen && s === moved)) expandedSlides.add(idx);
            });
            renderDesign();
            onChange();
        });
        root.addEventListener('dragend', () => {
            dragSlideIndex = null;
            clearDragVisuals();
        });
    }

    if (designRoot) {
        designRoot.addEventListener('click', handleClick);
        designRoot.addEventListener('input', handleInput);
        designRoot.addEventListener('change', handleInput);
        bindDragAndDrop(designRoot);
    }
    if (appearanceRoot) {
        appearanceRoot.addEventListener('click', handleClick);
        appearanceRoot.addEventListener('input', handleInput);
        appearanceRoot.addEventListener('change', handleInput);
    }
    window.StreamPulsePalettes?.subscribe?.(() => {
        if (getDraft()?.kind === 'carousel') render();
    });

    return { render, renderDesign, renderAppearance };
}
