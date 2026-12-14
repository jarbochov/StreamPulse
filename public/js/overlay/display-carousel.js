import {
    CAROUSEL_THEME_PRESETS,
    normalizeDisplayCarousel,
    resolveCarouselSlides,
    pickNextCarouselIndex
} from '../../../shared/display-carousel.cjs';
import { loadGoogleFont } from './fonts.js';

let carouselStyleInjected = false;
function ensureCarouselStyles() {
    if (carouselStyleInjected || typeof document === 'undefined') return;
    carouselStyleInjected = true;
    const style = document.createElement('style');
    style.id = 'sp-display-carousel-styles';
    style.textContent = `
@keyframes sp-carousel-fade-in {
    from { opacity: 0; }
    to { opacity: 1; }
}
@keyframes sp-carousel-slide-in {
    from { opacity: 0; transform: translate3d(28px, 0, 0); }
    to { opacity: 1; transform: translate3d(0, 0, 0); }
}
@keyframes sp-carousel-slide-right-in {
    from { opacity: 0; transform: translate3d(-28px, 0, 0); }
    to { opacity: 1; transform: translate3d(0, 0, 0); }
}
@keyframes sp-carousel-slide-up-in {
    from { opacity: 0; transform: translate3d(0, 24px, 0); }
    to { opacity: 1; transform: translate3d(0, 0, 0); }
}
@keyframes sp-carousel-slide-down-in {
    from { opacity: 0; transform: translate3d(0, -24px, 0); }
    to { opacity: 1; transform: translate3d(0, 0, 0); }
}
@keyframes sp-carousel-zoom-in {
    from { opacity: 0; transform: scale(0.92); }
    to { opacity: 1; transform: scale(1); }
}
@keyframes sp-carousel-zoom-out-in {
    from { opacity: 0; transform: scale(1.08); }
    to { opacity: 1; transform: scale(1); }
}
@keyframes sp-carousel-flip-in {
    from { opacity: 0; transform: perspective(700px) rotateX(-16deg) scale(0.96); }
    to { opacity: 1; transform: perspective(700px) rotateX(0deg) scale(1); }
}
@keyframes sp-carousel-blur-in {
    from { opacity: 0; filter: blur(8px); transform: scale(0.98); }
    to { opacity: 1; filter: blur(0); transform: scale(1); }
}
@keyframes sp-carousel-progress {
    from { transform: scaleX(0); }
    to { transform: scaleX(1); }
}
.sp-display-carousel {
    position: relative;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    box-sizing: border-box;
    container-type: size;
    container-name: sp-carousel;
}
.sp-carousel-card {
    position: relative;
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    box-sizing: border-box;
}
.sp-carousel-stage {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
    min-width: 0;
    display: flex;
    overflow: hidden;
}
.sp-carousel-slide {
    width: 100%;
    height: 100%;
    display: flex;
    box-sizing: border-box;
    min-width: 0;
    min-height: 0;
    will-change: transform, opacity;
}
.sp-display-carousel[data-carousel-transition="fade"] .sp-carousel-slide.is-entering {
    animation: sp-carousel-fade-in 380ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.sp-display-carousel[data-carousel-transition="slide"] .sp-carousel-slide.is-entering {
    animation: sp-carousel-slide-in 400ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.sp-display-carousel[data-carousel-transition="slide-right"] .sp-carousel-slide.is-entering {
    animation: sp-carousel-slide-right-in 400ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.sp-display-carousel[data-carousel-transition="slide-up"] .sp-carousel-slide.is-entering {
    animation: sp-carousel-slide-up-in 380ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.sp-display-carousel[data-carousel-transition="slide-down"] .sp-carousel-slide.is-entering {
    animation: sp-carousel-slide-down-in 380ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.sp-display-carousel[data-carousel-transition="zoom"] .sp-carousel-slide.is-entering {
    animation: sp-carousel-zoom-in 380ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.sp-display-carousel[data-carousel-transition="zoom-out"] .sp-carousel-slide.is-entering {
    animation: sp-carousel-zoom-out-in 380ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.sp-display-carousel[data-carousel-transition="flip"] .sp-carousel-slide.is-entering {
    animation: sp-carousel-flip-in 440ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.sp-display-carousel[data-carousel-transition="blur"] .sp-carousel-slide.is-entering {
    animation: sp-carousel-blur-in 420ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

/* Layouts — responsive to any container size via container units */
.sp-carousel-slide.layout-horizontal,
.sp-carousel-slide.layout-auto {
    flex-direction: row;
    align-items: center;
    gap: clamp(8px, 3cqi, 22px);
}
.sp-carousel-slide.layout-horizontal-reverse {
    flex-direction: row-reverse;
    align-items: center;
    gap: clamp(8px, 3cqi, 22px);
}
.sp-carousel-slide.layout-horizontal .sp-carousel-media,
.sp-carousel-slide.layout-horizontal-reverse .sp-carousel-media,
.sp-carousel-slide.layout-auto .sp-carousel-media {
    width: var(--sp-car-media-size, 38%);
    height: 100%;
    flex: none;
    overflow: hidden;
}
.sp-carousel-slide.layout-vertical {
    flex-direction: column;
    align-items: stretch;
    justify-content: center;
    gap: clamp(6px, 2.5cqh, 16px);
}
.sp-carousel-slide.layout-vertical-reverse {
    flex-direction: column-reverse;
    align-items: stretch;
    justify-content: center;
    gap: clamp(6px, 2.5cqh, 16px);
}
.sp-carousel-slide.layout-vertical .sp-carousel-media,
.sp-carousel-slide.layout-vertical-reverse .sp-carousel-media {
    width: 100%;
    height: var(--sp-car-media-size, 52%);
    flex: 0 1 var(--sp-car-media-size, 52%);
    min-height: 24%;
    overflow: hidden;
}
.sp-carousel-slide.layout-overlay {
    position: relative;
    flex-direction: column;
    padding: 0 !important;
}
.sp-carousel-slide.layout-overlay .sp-carousel-media {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    border-radius: 0 !important;
    z-index: 0;
}
.sp-carousel-slide.layout-overlay .sp-carousel-scrim {
    position: absolute;
    inset: 0;
    z-index: 1;
    background: linear-gradient(180deg, rgba(0, 0, 0, 0.12) 0%, rgba(0, 0, 0, 0.45) 48%, rgba(0, 0, 0, 0.86) 100%);
    pointer-events: none;
}
.sp-carousel-slide.layout-overlay .sp-carousel-body {
    position: relative;
    z-index: 2;
    width: 100%;
    height: 100%;
}
.sp-carousel-slide.layout-compact {
    flex-direction: row;
    align-items: center;
    gap: clamp(8px, 2cqi, 16px);
}
.sp-carousel-slide.layout-compact .sp-carousel-media {
    height: clamp(28px, 72cqh, 96px);
    aspect-ratio: 1 / 1;
    flex: none;
    overflow: hidden;
}
.sp-carousel-slide.layout-compact .sp-carousel-body {
    flex-direction: row;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 12px;
}
.sp-carousel-slide.layout-image-only {
    position: relative;
    align-items: center;
    justify-content: center;
}
.sp-carousel-slide.layout-image-only .sp-carousel-media {
    width: 100%;
    height: 100%;
    overflow: hidden;
}
.sp-carousel-slide.layout-image-only .sp-carousel-floating-badge {
    position: absolute;
    top: 10px;
    left: 10px;
    z-index: 3;
}
.sp-carousel-slide.layout-multi {
    display: grid;
    gap: clamp(6px, 2cqi, 14px);
    align-items: stretch;
}
.sp-carousel-mini-card {
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: 8px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    background: rgba(255, 255, 255, 0.04);
    min-width: 0;
    min-height: 0;
    transition: opacity 240ms ease, transform 240ms ease, border-color 240ms ease;
}
.sp-carousel-mini-card.is-focus {
    opacity: 1;
    transform: translateY(-2px);
}
.sp-carousel-mini-card.is-dim {
    opacity: 0.68;
}
.sp-carousel-mini-media {
    flex: 1 1 55%;
    min-height: 0;
    overflow: hidden;
}
.sp-carousel-mini-media img {
    width: 100%;
    height: 100%;
    display: block;
}
.sp-carousel-mini-body {
    padding: clamp(6px, 2cqmin, 12px);
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
}

/* Auto-responsive container queries */
@container sp-carousel (max-aspect-ratio: 1 / 1) {
    .sp-carousel-slide.layout-auto {
        flex-direction: column;
        align-items: stretch;
        justify-content: center;
    }
    .sp-carousel-slide.layout-auto .sp-carousel-media {
        width: 100%;
        height: var(--sp-car-media-size, 48%);
        flex: 0 1 var(--sp-car-media-size, 48%);
    }
}
@container sp-carousel (max-height: 130px) {
    .sp-carousel-slide.layout-auto {
        flex-direction: row;
        align-items: center;
    }
    .sp-carousel-slide.layout-auto .sp-carousel-media {
        width: auto;
        height: clamp(28px, 74cqh, 88px);
        aspect-ratio: 1 / 1;
    }
    .sp-carousel-slide.layout-auto .sp-carousel-body {
        flex-direction: row;
        align-items: center;
        flex-wrap: wrap;
        gap: 4px 10px;
    }
}

.sp-carousel-media {
    display: flex;
    align-items: center;
    justify-content: center;
}
.sp-carousel-media img {
    width: 100%;
    height: 100%;
    display: block;
}
.sp-carousel-body {
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: clamp(3px, 1.5cqh, 8px);
}
.sp-carousel-badge {
    display: inline-flex;
    align-items: center;
    padding: 3px 9px;
    border-radius: 999px;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    line-height: 1.25;
    white-space: nowrap;
}
.sp-carousel-title {
    margin: 0;
    font-weight: 750;
    line-height: 1.2;
    overflow: hidden;
    text-overflow: ellipsis;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
}
.sp-carousel-subtitle {
    margin: 0;
    font-weight: 500;
    line-height: 1.35;
    opacity: 0.88;
    overflow: hidden;
    text-overflow: ellipsis;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
}
.sp-carousel-slide.layout-compact .sp-carousel-title,
.sp-carousel-slide.layout-compact .sp-carousel-subtitle {
    -webkit-line-clamp: 1;
}
.sp-carousel-dots {
    position: relative;
    z-index: 3;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 0 12px 9px;
    flex: none;
}
.sp-carousel-dots.is-floating {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 6px;
    padding: 4px 10px;
}
.sp-carousel-dot {
    width: 7px;
    height: 7px;
    padding: 0;
    border: none;
    border-radius: 999px;
    cursor: pointer;
    opacity: 0.35;
    transition: width 200ms ease, opacity 200ms ease;
}
.sp-carousel-dot.is-active {
    width: 20px;
    opacity: 1;
}
.sp-carousel-progress-track {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 3px;
    background: rgba(255, 255, 255, 0.12);
    overflow: hidden;
    z-index: 4;
}
.sp-carousel-progress-bar {
    width: 100%;
    height: 100%;
    transform-origin: left center;
    animation: sp-carousel-progress var(--sp-carousel-interval, 8s) linear forwards;
}
html.sp-fx-paused .sp-carousel-progress-bar,
.sp-display-carousel.is-paused .sp-carousel-progress-bar {
    animation-play-state: paused !important;
}
@media (prefers-reduced-motion: reduce) {
    .sp-display-carousel .sp-carousel-slide.is-entering { animation: none !important; }
    .sp-carousel-progress-bar { animation: none !important; transform: scaleX(1); }
}
`;
    document.head.appendChild(style);
}

function resolveVarToken(raw, status, entry) {
    const str = String(raw || '').trim();
    if (!str) return '';
    if (str.startsWith('@') && entry?.values) {
        const key = str.slice(1);
        const val = entry.values[key] ?? entry[key];
        if (typeof val === 'string' && /^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/i.test(val.trim())) return val.trim();
    }
    const m = str.match(/^\{\{([a-z0-9_.:-]+)\}\}$/i);
    if (m) {
        const name = m[1];
        const vars = status?.customVars || {};
        if (Array.isArray(vars)) {
            const found = vars.find(v => v && (v.name === name || v.key === name));
            if (found?.value != null) return String(found.value).trim();
        } else {
            const direct = vars[name];
            if (typeof direct === 'string') return direct.trim();
            if (direct?.value != null) return String(direct.value).trim();
        }
    }
    return str;
}

function resolveColor(raw, fallback, status, entry) {
    const resolved = resolveVarToken(raw, status, entry);
    if (/^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/i.test(resolved)) return resolved;
    return fallback;
}

function resolveFont(raw, status, entry) {
    const resolved = resolveVarToken(raw, status, entry).replace(/[;<>]/g, '');
    return resolved || 'sans-serif';
}

function alignItemsFor(textAlign) {
    if (textAlign === 'center') return 'center';
    if (textAlign === 'right') return 'flex-end';
    return 'flex-start';
}

function justifyFor(verticalAlign) {
    if (verticalAlign === 'top') return 'flex-start';
    if (verticalAlign === 'bottom') return 'flex-end';
    return 'center';
}

export function renderDisplayCarousel(host, element, status = {}, definition = {}) {
    ensureCarouselStyles();
    const cfg = normalizeDisplayCarousel(definition.carousel || {});
    const preset = CAROUSEL_THEME_PRESETS[cfg.theme] || CAROUSEL_THEME_PRESETS.modern;
    const binding = element?.display || {};
    const { slides } = resolveCarouselSlides(definition, binding, status);

    const control = status?.carouselState?.[definition.id] || {};
    const isPaused = Boolean(control.paused);
    const total = slides.length;
    let activeIndex = total > 0 ? ((Math.floor(Number(control.index) || 0) % total) + total) % total : 0;

    const firstEntry = slides[activeIndex]?.entry || null;
    const fontFamily = resolveFont(cfg.fontFamily, status, firstEntry);
    loadGoogleFont(fontFamily);

    const bgColor = resolveColor(cfg.background, preset.background, status, firstEntry);
    const accentColor = resolveColor(cfg.accentColor, preset.accentColor, status, firstEntry);
    const titleColor = resolveColor(cfg.titleColor, preset.titleColor, status, firstEntry);
    const subtitleColor = resolveColor(cfg.subtitleColor, preset.subtitleColor, status, firstEntry);
    const badgeBg = resolveColor(cfg.badgeBackground, preset.badgeBackground, status, firstEntry);
    const badgeText = resolveColor(cfg.badgeTextColor, preset.badgeTextColor, status, firstEntry);
    const borderColor = resolveColor(cfg.borderColor, preset.borderColor, status, firstEntry);

    const root = document.createElement('div');
    root.className = `sp-variable-display sp-display-carousel${isPaused ? ' is-paused' : ''}`;
    root.dataset.displayKind = 'carousel';
    root.dataset.carouselTheme = cfg.theme;
    root.dataset.carouselLayout = cfg.layout;
    root.dataset.carouselTransition = cfg.transition;
    root.style.setProperty('--sp-carousel-interval', `${cfg.intervalSeconds}s`);
    root.style.setProperty('--sp-car-media-size', `${cfg.imageSize}%`);
    root.style.fontFamily = fontFamily;

    const card = document.createElement('div');
    card.className = 'sp-carousel-card';
    Object.assign(card.style, {
        background: bgColor,
        border: cfg.borderWidth > 0 ? `${cfg.borderWidth}px solid ${borderColor}` : 'none',
        borderRadius: `${cfg.radius}px`
    });

    const stage = document.createElement('div');
    stage.className = 'sp-carousel-stage';
    card.appendChild(stage);

    const isOverlayOrImageOnly = cfg.layout === 'overlay' || cfg.layout === 'image-only';
    let dotsWrap = null;
    if (cfg.showDots && total > 1) {
        dotsWrap = document.createElement('div');
        dotsWrap.className = `sp-carousel-dots${isOverlayOrImageOnly ? ' is-floating' : ''}`;
        card.appendChild(dotsWrap);
    }

    let progressBar = null;
    if (cfg.showProgress && cfg.autoPlay && total > 1) {
        const track = document.createElement('div');
        track.className = 'sp-carousel-progress-track';
        progressBar = document.createElement('div');
        progressBar.className = 'sp-carousel-progress-bar';
        progressBar.style.background = accentColor;
        track.appendChild(progressBar);
        card.appendChild(track);
    }

    const titleFluid = `clamp(${Math.max(11, Math.round(cfg.fontSize * 0.65))}px, ${+(cfg.fontSize * 0.22).toFixed(2)}cqmin, ${cfg.fontSize}px)`;
    const subFluid = `clamp(${Math.max(10, Math.round(cfg.fontSize * 0.55))}px, ${+(cfg.fontSize * 0.16).toFixed(2)}cqmin, ${Math.max(11, Math.round(cfg.fontSize * 0.72))}px)`;
    const badgeFluid = `clamp(9px, ${+(cfg.fontSize * 0.12).toFixed(2)}cqmin, ${Math.max(10, Math.round(cfg.fontSize * 0.58))}px)`;

    function buildSlideEl(slide, animateIn) {
        const el = document.createElement('div');
        el.className = `sp-carousel-slide layout-${cfg.layout}${animateIn ? ' is-entering' : ''}`;
        el.dataset.carouselSlide = String(slide.index);
        if (cfg.layout !== 'overlay') {
            el.style.padding = `${cfg.padding}px`;
        }

        const slideBadgeBg = resolveColor(cfg.badgeBackground, badgeBg, status, slide.entry);
        const slideBadgeText = resolveColor(cfg.badgeTextColor, badgeText, status, slide.entry);
        const slideTitleColor = resolveColor(cfg.titleColor, titleColor, status, slide.entry);
        const slideSubColor = resolveColor(cfg.subtitleColor, subtitleColor, status, slide.entry);

        // Multi-card strip arrangement (shows 2..4 cards at once, spotlighting activeIndex)
        if (cfg.layout === 'multi') {
            const visible = Math.min(cfg.visibleCards || 3, Math.max(1, total));
            el.style.gridTemplateColumns = `repeat(${visible}, minmax(0, 1fr))`;
            for (let offset = 0; offset < visible; offset++) {
                const sIdx = (activeIndex + offset) % total;
                const s = slides[sIdx];
                const mini = document.createElement('div');
                mini.className = `sp-carousel-mini-card${offset === 0 ? ' is-focus' : ' is-dim'}`;
                if (offset === 0) mini.style.borderColor = accentColor;
                mini.style.borderRadius = `${Math.max(4, Math.round(cfg.radius * 0.7))}px`;
                if (cfg.showImage && s.image) {
                    const media = document.createElement('div');
                    media.className = 'sp-carousel-mini-media';
                    const img = document.createElement('img');
                    img.src = s.image;
                    img.alt = s.title || '';
                    img.referrerPolicy = 'no-referrer';
                    img.style.objectFit = cfg.imageFit;
                    media.appendChild(img);
                    mini.appendChild(media);
                }
                if (cfg.showBadge || cfg.showTitle || cfg.showSubtitle) {
                    const b = document.createElement('div');
                    b.className = 'sp-carousel-mini-body';
                    b.style.textAlign = cfg.textAlign;
                    b.style.alignItems = alignItemsFor(cfg.textAlign);
                    if (cfg.showBadge && s.badge) {
                        const badge = document.createElement('span');
                        badge.className = 'sp-carousel-badge';
                        badge.textContent = s.badge;
                        Object.assign(badge.style, { background: slideBadgeBg, color: slideBadgeText, fontSize: badgeFluid });
                        b.appendChild(badge);
                    }
                    if (cfg.showTitle && s.title) {
                        const h = document.createElement('div');
                        h.className = 'sp-carousel-title';
                        h.textContent = s.title;
                        Object.assign(h.style, { color: slideTitleColor, fontSize: titleFluid });
                        b.appendChild(h);
                    }
                    if (cfg.showSubtitle && s.subtitle) {
                        const p = document.createElement('div');
                        p.className = 'sp-carousel-subtitle';
                        p.textContent = s.subtitle;
                        Object.assign(p.style, { color: slideSubColor, fontSize: subFluid });
                        b.appendChild(p);
                    }
                    mini.appendChild(b);
                }
                el.appendChild(mini);
            }
            return el;
        }

        // Image-only arrangement
        if (cfg.layout === 'image-only') {
            if (slide.image) {
                const media = document.createElement('div');
                media.className = 'sp-carousel-media';
                media.style.borderRadius = `${cfg.imageRadius}px`;
                const img = document.createElement('img');
                img.src = slide.image;
                img.alt = slide.title || '';
                img.referrerPolicy = 'no-referrer';
                img.style.objectFit = cfg.imageFit;
                media.appendChild(img);
                el.appendChild(media);
            } else {
                const ph = document.createElement('div');
                ph.textContent = slide.title || 'Add slide image';
                Object.assign(ph.style, { color: slideSubColor, fontSize: subFluid, opacity: '0.65', textAlign: 'center' });
                el.appendChild(ph);
            }
            if (cfg.showBadge && slide.badge) {
                const badge = document.createElement('span');
                badge.className = 'sp-carousel-badge sp-carousel-floating-badge';
                badge.textContent = slide.badge;
                Object.assign(badge.style, { background: slideBadgeBg, color: slideBadgeText, fontSize: badgeFluid });
                el.appendChild(badge);
            }
            return el;
        }

        const hasImage = cfg.showImage && Boolean(slide.image);
        if (hasImage) {
            const media = document.createElement('div');
            media.className = 'sp-carousel-media';
            media.style.borderRadius = `${cfg.imageRadius}px`;
            const img = document.createElement('img');
            img.src = slide.image;
            img.alt = slide.title || '';
            img.referrerPolicy = 'no-referrer';
            img.style.objectFit = cfg.imageFit;
            media.appendChild(img);
            el.appendChild(media);
            if (cfg.layout === 'overlay') {
                const scrim = document.createElement('div');
                scrim.className = 'sp-carousel-scrim';
                el.appendChild(scrim);
            }
        }

        const hasText = (cfg.showBadge && slide.badge) || (cfg.showTitle && slide.title) || (cfg.showSubtitle && slide.subtitle);
        if (hasText) {
            const body = document.createElement('div');
            body.className = 'sp-carousel-body';
            body.style.textAlign = cfg.textAlign;
            if (cfg.layout !== 'compact') {
                body.style.alignItems = alignItemsFor(cfg.textAlign);
                body.style.justifyContent = justifyFor(cfg.verticalAlign);
            } else {
                body.style.justifyContent = alignItemsFor(cfg.textAlign);
            }
            if (cfg.layout === 'overlay') {
                body.style.padding = `${cfg.padding}px`;
            }

            if (cfg.showBadge && slide.badge) {
                const badge = document.createElement('span');
                badge.className = 'sp-carousel-badge';
                badge.textContent = slide.badge;
                Object.assign(badge.style, {
                    background: slideBadgeBg,
                    color: slideBadgeText,
                    fontSize: badgeFluid
                });
                body.appendChild(badge);
            }
            if (cfg.showTitle && slide.title) {
                const titleEl = document.createElement('div');
                titleEl.className = 'sp-carousel-title';
                titleEl.textContent = slide.title;
                Object.assign(titleEl.style, {
                    color: slideTitleColor,
                    fontSize: titleFluid
                });
                body.appendChild(titleEl);
            }
            if (cfg.showSubtitle && slide.subtitle) {
                const subEl = document.createElement('div');
                subEl.className = 'sp-carousel-subtitle';
                subEl.textContent = slide.subtitle;
                Object.assign(subEl.style, {
                    color: slideSubColor,
                    fontSize: subFluid
                });
                body.appendChild(subEl);
            }
            el.appendChild(body);
        }

        return el;
    }

    function restartProgress() {
        if (!progressBar) return;
        progressBar.style.animation = 'none';
        void progressBar.offsetWidth;
        progressBar.style.animation = '';
    }

    function paintSlide(animateIn) {
        stage.replaceChildren();
        if (!total) {
            const empty = document.createElement('div');
            empty.textContent = 'No carousel slides available';
            Object.assign(empty.style, {
                margin: 'auto',
                padding: `${cfg.padding}px`,
                color: subtitleColor,
                fontSize: `${Math.max(12, Math.round(cfg.fontSize * 0.78))}px`,
                opacity: '0.72'
            });
            stage.appendChild(empty);
            return;
        }
        stage.appendChild(buildSlideEl(slides[activeIndex], animateIn));
        if (dotsWrap) {
            dotsWrap.replaceChildren();
            for (let i = 0; i < total; i++) {
                const dot = document.createElement('button');
                dot.type = 'button';
                dot.className = `sp-carousel-dot${i === activeIndex ? ' is-active' : ''}`;
                dot.dataset.carouselDot = String(i);
                dot.setAttribute('aria-label', `Slide ${i + 1}`);
                dot.style.background = i === activeIndex ? accentColor : titleColor;
                dot.addEventListener('click', event => {
                    event.stopPropagation();
                    if (i === activeIndex) return;
                    activeIndex = i;
                    paintSlide(true);
                    resetTimer();
                });
                dotsWrap.appendChild(dot);
            }
        }
        if (animateIn) restartProgress();
    }

    let timer = null;
    function clearTimer() {
        if (timer !== null) {
            clearInterval(timer);
            timer = null;
        }
    }
    function startTimer() {
        clearTimer();
        if (!cfg.autoPlay || isPaused || total <= 1) return;
        if (typeof document !== 'undefined' && document.hidden) return;
        timer = setInterval(() => {
            if (typeof document !== 'undefined' && (document.hidden || document.documentElement.classList.contains('sp-fx-paused'))) {
                return;
            }
            activeIndex = pickNextCarouselIndex(slides, activeIndex, cfg.orderMode, 1);
            paintSlide(true);
        }, cfg.intervalSeconds * 1000);
    }
    function resetTimer() {
        clearTimer();
        startTimer();
    }

    const onVisibility = () => {
        if (typeof document === 'undefined') return;
        if (document.hidden) clearTimer();
        else {
            startTimer();
            restartProgress();
        }
    };

    if (typeof document !== 'undefined' && cfg.autoPlay && !isPaused && total > 1) {
        document.addEventListener('visibilitychange', onVisibility);
    }

    root._cycleHandle = {
        stop() {
            clearTimer();
            if (typeof document !== 'undefined') {
                document.removeEventListener('visibilitychange', onVisibility);
            }
        }
    };

    paintSlide(false);
    startTimer();

    root.appendChild(card);
    host.appendChild(root);
    return true;
}
