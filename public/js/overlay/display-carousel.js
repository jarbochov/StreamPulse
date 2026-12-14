import {
    normalizeDisplayCarousel,
    resolveCarouselSlides
} from '../../../shared/display-carousel.cjs';
import { resolveColorToken } from './variables.js';
import { loadGoogleFont } from './fonts.js';

function ensureCarouselStyles() {
    if (typeof document === 'undefined' || document.getElementById('sp-carousel-display-styles')) return;
    const style = document.createElement('style');
    style.id = 'sp-carousel-display-styles';
    style.textContent = `
@keyframes sp-carousel-fade-in {
    from { opacity: 0; }
    to { opacity: 1; }
}
@keyframes sp-carousel-slide-in {
    from { opacity: 0; transform: translate3d(24px, 0, 0); }
    to { opacity: 1; transform: translate3d(0, 0, 0); }
}
@keyframes sp-carousel-zoom-in {
    from { opacity: 0; transform: scale(0.94); }
    to { opacity: 1; transform: scale(1); }
}
@keyframes sp-carousel-progress {
    from { transform: scaleX(0); }
    to { transform: scaleX(1); }
}
.sp-display-carousel {
    width: 100%;
    height: 100%;
    box-sizing: border-box;
    display: flex;
    align-items: stretch;
    justify-content: center;
    overflow: hidden;
}
.sp-carousel-shell {
    position: relative;
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    box-sizing: border-box;
}
.sp-display-carousel[data-carousel-theme="modern"] .sp-carousel-shell {
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14), 0 10px 28px rgba(0, 0, 0, 0.32);
}
.sp-display-carousel[data-carousel-theme="esports"] .sp-carousel-shell {
    box-shadow: 0 10px 26px rgba(0, 0, 0, 0.45);
}
.sp-display-carousel[data-carousel-theme="sports"] .sp-carousel-shell {
    background-image: linear-gradient(180deg, rgba(255, 255, 255, 0.08) 0%, rgba(255, 255, 255, 0) 48%, rgba(0, 0, 0, 0.22) 100%);
    box-shadow: 0 8px 22px rgba(0, 0, 0, 0.38);
}
.sp-display-carousel[data-carousel-theme="arcade"] .sp-carousel-shell {
    box-shadow: 0 0 16px color-mix(in srgb, var(--sp-cr-accent, #e879f9) 35%, transparent);
}
.sp-display-carousel[data-carousel-theme="minimal"] .sp-carousel-shell {
    background: transparent !important;
    border: none !important;
    box-shadow: none !important;
}
.sp-display-carousel[data-carousel-theme="minimal"] .sp-carousel-title,
.sp-display-carousel[data-carousel-theme="minimal"] .sp-carousel-subtitle {
    text-shadow: 0 2px 8px rgba(0, 0, 0, 0.88);
}
.sp-display-carousel[data-carousel-theme="cozy"] .sp-carousel-shell {
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.1), 0 10px 28px rgba(15, 6, 24, 0.42);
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
    min-width: 0;
    min-height: 0;
    display: flex;
    box-sizing: border-box;
    will-change: opacity, transform;
}
.sp-display-carousel[data-carousel-transition="fade"] .sp-carousel-slide.is-entering {
    animation: sp-carousel-fade-in 380ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.sp-display-carousel[data-carousel-transition="slide"] .sp-carousel-slide.is-entering {
    animation: sp-carousel-slide-in 400ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.sp-display-carousel[data-carousel-transition="zoom"] .sp-carousel-slide.is-entering {
    animation: sp-carousel-zoom-in 380ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.sp-carousel-slide.layout-horizontal {
    flex-direction: row;
    align-items: center;
    gap: 16px;
}
.sp-carousel-slide.layout-horizontal .sp-carousel-media {
    width: 34%;
    max-width: 220px;
    height: 100%;
    max-height: 180px;
    flex: none;
    border-radius: 8px;
    overflow: hidden;
}
.sp-carousel-slide.layout-vertical {
    flex-direction: column;
    align-items: stretch;
    justify-content: center;
    gap: 12px;
}
.sp-carousel-slide.layout-vertical .sp-carousel-media {
    width: 100%;
    flex: 1 1 52%;
    min-height: 72px;
    border-radius: 8px;
    overflow: hidden;
}
.sp-carousel-slide.layout-overlay {
    position: relative;
    flex-direction: column;
    justify-content: flex-end;
    padding: 0 !important;
}
.sp-carousel-slide.layout-overlay .sp-carousel-media {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    z-index: 0;
}
.sp-carousel-slide.layout-overlay .sp-carousel-scrim {
    position: absolute;
    inset: 0;
    z-index: 1;
    background: linear-gradient(180deg, rgba(0, 0, 0, 0.08) 0%, rgba(0, 0, 0, 0.48) 52%, rgba(0, 0, 0, 0.86) 100%);
    pointer-events: none;
}
.sp-carousel-slide.layout-overlay .sp-carousel-body {
    position: relative;
    z-index: 2;
}
.sp-carousel-slide.layout-compact {
    flex-direction: row;
    align-items: center;
    gap: 12px;
}
.sp-carousel-slide.layout-compact .sp-carousel-media {
    width: 44px;
    height: 44px;
    flex: none;
    border-radius: 6px;
    overflow: hidden;
}
.sp-carousel-slide.layout-compact .sp-carousel-body {
    flex-direction: row;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px 12px;
}
.sp-carousel-media img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
}
.sp-carousel-body {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 6px;
}
.sp-carousel-badge {
    display: inline-flex;
    align-items: center;
    align-self: flex-start;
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
    line-height: 1.38;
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
    padding: 0 12px 10px;
    flex: none;
}
.sp-carousel-dot {
    width: 7px;
    height: 7px;
    padding: 0;
    border: none;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.3);
    cursor: pointer;
    transition: width 220ms ease, background-color 220ms ease, opacity 220ms ease;
}
.sp-carousel-dot.is-active {
    width: 20px;
    background: var(--sp-cr-accent, #818cf8);
}
.sp-carousel-progress-track {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 3px;
    z-index: 4;
    background: rgba(255, 255, 255, 0.12);
    overflow: hidden;
    pointer-events: none;
}
.sp-carousel-progress-fill {
    width: 100%;
    height: 100%;
    background: var(--sp-cr-accent, #818cf8);
    transform-origin: left center;
    will-change: transform;
    animation: sp-carousel-progress var(--sp-cr-dur, 8s) linear forwards;
}
.sp-display-carousel.is-paused .sp-carousel-progress-fill,
.sp-display-carousel.is-hidden .sp-carousel-progress-fill,
html.sp-fx-paused .sp-carousel-progress-fill {
    animation-play-state: paused !important;
}
@media (prefers-reduced-motion: reduce) {
    .sp-carousel-slide.is-entering,
    .sp-carousel-progress-fill {
        animation: none !important;
    }
}`;
    document.head.appendChild(style);
}

function resolveColor(raw, fallback, status) {
    if (!raw) return fallback;
    const str = String(raw).trim();
    if (!str.includes('{{') && !str.startsWith('@')) return str;
    return resolveColorToken(str, status, {}) || fallback;
}

export function renderDisplayCarousel(host, element, status = {}, definition) {
    ensureCarouselStyles();
    const cfg = normalizeDisplayCarousel(definition?.carousel);
    const binding = element?.display || {};
    const { slides } = resolveCarouselSlides(definition, binding, status);
    if (!slides.length) return false;

    const controlState = (definition?.id && status.carouselState && typeof status.carouselState === 'object')
        ? status.carouselState[definition.id]
        : null;
    const isPaused = Boolean(controlState?.paused);
    const initialRawIndex = Number.isInteger(Number(controlState?.index)) ? Number(controlState.index) : 0;
    let currentIndex = ((initialRawIndex % slides.length) + slides.length) % slides.length;

    const bg = resolveColor(cfg.background, '#0f172ad9', status);
    const accentColor = resolveColor(cfg.accentColor, '#818cf8', status);
    const titleColor = resolveColor(cfg.titleColor, '#f8fafc', status);
    const subtitleColor = resolveColor(cfg.subtitleColor, '#cbd5e1', status);
    const badgeBg = resolveColor(cfg.badgeBackground, '#6366f1', status);
    const badgeText = resolveColor(cfg.badgeTextColor, '#ffffff', status);
    const borderColor = resolveColor(cfg.borderColor, '#ffffff24', status);

    const fontRaw = String(cfg.fontFamily || 'sans-serif').trim();
    const fontFamily = (fontRaw.includes('{{') || fontRaw.startsWith('@'))
        ? (resolveColorToken(fontRaw, status, {}) || 'sans-serif')
        : fontRaw;
    if (typeof loadGoogleFont === 'function' && fontFamily && !/^(sans-serif|serif|monospace|system-ui|inherit)$/i.test(fontFamily)) {
        loadGoogleFont(fontFamily);
    }

    const root = document.createElement('div');
    root.className = 'sp-variable-display sp-display-carousel';
    if (isPaused) root.classList.add('is-paused');
    if (typeof document !== 'undefined' && document.hidden) root.classList.add('is-hidden');
    root.dataset.carouselTheme = cfg.theme;
    root.dataset.carouselLayout = cfg.layout;
    root.dataset.carouselTransition = cfg.transition;
    root.style.setProperty('--sp-cr-accent', accentColor);
    root.style.setProperty('--sp-cr-dur', `${cfg.intervalSeconds}s`);
    root.style.fontFamily = fontFamily;

    const shell = document.createElement('div');
    shell.className = 'sp-carousel-shell';
    Object.assign(shell.style, {
        background: bg,
        border: cfg.borderWidth > 0 ? `${cfg.borderWidth}px solid ${borderColor}` : 'none',
        borderRadius: `${cfg.radius}px`
    });

    const stage = document.createElement('div');
    stage.className = 'sp-carousel-stage';

    const buildSlideNode = (slide, animate) => {
        const node = document.createElement('div');
        node.className = `sp-carousel-slide layout-${cfg.layout}`;
        if (animate && cfg.transition !== 'none') node.classList.add('is-entering');
        node.dataset.slideIndex = String(slide.index);
        if (cfg.layout !== 'overlay') {
            node.style.padding = `${cfg.padding}px`;
        }

        if (cfg.showImage && slide.image) {
            const media = document.createElement('div');
            media.className = 'sp-carousel-media';
            const img = document.createElement('img');
            img.src = slide.image;
            img.alt = '';
            img.referrerPolicy = 'no-referrer';
            media.appendChild(img);
            node.appendChild(media);
        }

        if (cfg.layout === 'overlay') {
            const scrim = document.createElement('div');
            scrim.className = 'sp-carousel-scrim';
            if (!cfg.showImage || !slide.image) {
                scrim.style.background = `linear-gradient(135deg, color-mix(in srgb, ${accentColor} 22%, transparent), rgba(0, 0, 0, 0.38))`;
            }
            node.appendChild(scrim);
        }

        const body = document.createElement('div');
        body.className = 'sp-carousel-body';
        if (cfg.layout === 'overlay') {
            body.style.padding = `${cfg.padding}px`;
        }

        if (cfg.showBadge && slide.badge) {
            const badge = document.createElement('span');
            badge.className = 'sp-carousel-badge';
            badge.textContent = slide.badge;
            Object.assign(badge.style, {
                background: badgeBg,
                color: badgeText,
                fontSize: `${Math.max(10, Math.round(cfg.fontSize * 0.62))}px`
            });
            body.appendChild(badge);
        }

        if (slide.title) {
            const title = document.createElement('div');
            title.className = 'sp-carousel-title';
            title.textContent = slide.title;
            Object.assign(title.style, {
                color: titleColor,
                fontSize: `${cfg.fontSize}px`
            });
            body.appendChild(title);
        }

        if (slide.subtitle) {
            const subtitle = document.createElement('div');
            subtitle.className = 'sp-carousel-subtitle';
            subtitle.textContent = slide.subtitle;
            Object.assign(subtitle.style, {
                color: subtitleColor,
                fontSize: `${Math.max(11, Math.round(cfg.fontSize * 0.78))}px`
            });
            body.appendChild(subtitle);
        }

        node.appendChild(body);
        return node;
    };

    stage.appendChild(buildSlideNode(slides[currentIndex], false));
    shell.appendChild(stage);

    const dotButtons = [];
    if (cfg.showDots && slides.length > 1) {
        const dotsWrap = document.createElement('div');
        dotsWrap.className = 'sp-carousel-dots';
        dotsWrap.setAttribute('role', 'tablist');
        dotsWrap.setAttribute('aria-label', 'Carousel slides');
        if (cfg.layout === 'overlay') {
            Object.assign(dotsWrap.style, {
                position: 'absolute',
                left: '0',
                right: '0',
                bottom: cfg.showProgress ? '6px' : '4px',
                padding: '0 12px 4px'
            });
        }
        slides.forEach((slide, idx) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `sp-carousel-dot${idx === currentIndex ? ' is-active' : ''}`;
            btn.setAttribute('role', 'tab');
            btn.setAttribute('aria-selected', idx === currentIndex ? 'true' : 'false');
            btn.setAttribute('aria-label', `Slide ${idx + 1}`);
            btn.dataset.carouselDot = String(idx);
            dotsWrap.appendChild(btn);
            dotButtons.push(btn);
        });
        shell.appendChild(dotsWrap);
    }

    let progressFill = null;
    const shouldAutoPlay = cfg.autoPlay && !isPaused && slides.length > 1;
    if (cfg.showProgress && shouldAutoPlay) {
        const track = document.createElement('div');
        track.className = 'sp-carousel-progress-track';
        progressFill = document.createElement('div');
        progressFill.className = 'sp-carousel-progress-fill';
        track.appendChild(progressFill);
        shell.appendChild(track);
    }

    const restartProgressBar = () => {
        if (!progressFill || !progressFill.parentNode) return;
        const fresh = document.createElement('div');
        fresh.className = 'sp-carousel-progress-fill';
        progressFill.parentNode.replaceChild(fresh, progressFill);
        progressFill = fresh;
    };

    let timerId = null;

    const goToSlide = (nextIdx, animate = true) => {
        const normalized = ((nextIdx % slides.length) + slides.length) % slides.length;
        if (normalized === currentIndex) return;
        currentIndex = normalized;
        stage.replaceChildren(buildSlideNode(slides[currentIndex], animate));
        for (let i = 0; i < dotButtons.length; i++) {
            const active = i === currentIndex;
            dotButtons[i].classList.toggle('is-active', active);
            dotButtons[i].setAttribute('aria-selected', active ? 'true' : 'false');
        }
        restartProgressBar();
    };

    const startTimer = () => {
        if (timerId !== null) {
            clearInterval(timerId);
            timerId = null;
        }
        if (!shouldAutoPlay) return;
        timerId = setInterval(() => {
            if (typeof document !== 'undefined' && document.hidden) return;
            if (document.documentElement?.classList?.contains('sp-fx-paused')) return;
            goToSlide(currentIndex + 1, true);
        }, cfg.intervalSeconds * 1000);
    };

    if (dotButtons.length) {
        shell.addEventListener('click', event => {
            const dot = event.target.closest('[data-carousel-dot]');
            if (!dot) return;
            const targetIdx = Number(dot.dataset.carouselDot);
            if (!Number.isInteger(targetIdx)) return;
            goToSlide(targetIdx, true);
            startTimer();
        });
    }

    const onVisibilityChange = () => {
        if (typeof document === 'undefined') return;
        root.classList.toggle('is-hidden', Boolean(document.hidden));
    };

    if (shouldAutoPlay) {
        startTimer();
        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', onVisibilityChange);
        }
    }

    const cleanup = () => {
        if (timerId !== null) {
            clearInterval(timerId);
            timerId = null;
        }
        if (typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', onVisibilityChange);
        }
    };

    // Lifecycle hook consumed by cleanupNode() in ./lifecycle.js
    root._cycleHandle = { stop: cleanup };

    root.appendChild(shell);
    host.appendChild(root);
    return true;
}
