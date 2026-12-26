import {
    CAROUSEL_THEME_PRESETS,
    normalizeDisplayCarousel,
    resolveCarouselSlides,
    pickNextCarouselIndex
} from '../../../shared/display-carousel.cjs';
import { loadGoogleFont } from './fonts.js';
import { renderSavedBadge } from './display-badges.js';
import { applyDisplayBorderEffects } from './styles.js';
import { gradientStyle } from './styles.js';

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
    transition: background 260ms ease, box-shadow 260ms ease;
}
.sp-carousel-accent-bar {
    position: absolute;
    z-index: 5;
    pointer-events: none;
}
.sp-carousel-accent-bar.pos-left { left: 0; top: 0; bottom: 0; width: 4px; }
.sp-carousel-accent-bar.pos-right { right: 0; top: 0; bottom: 0; width: 4px; }
.sp-carousel-accent-bar.pos-top { left: 0; right: 0; top: 0; height: 4px; }
.sp-carousel-accent-bar.pos-bottom { left: 0; right: 0; bottom: 0; height: 4px; }
.sp-carousel-bg-layer {
    position: absolute;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    border-radius: inherit;
}
.sp-carousel-stage {
    position: relative;
    z-index: 1;
    flex: 1 1 auto;
    min-height: 0;
    min-width: 0;
    display: flex;
    overflow: hidden;
}
.sp-carousel-slide {
    position: relative;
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

/* Layouts — responsive to any container size */
.sp-carousel-slide.layout-horizontal,
.sp-carousel-slide.layout-auto {
    flex-direction: row;
    align-items: center;
    gap: var(--sp-car-gap, 14px);
}
.sp-carousel-slide.layout-horizontal-reverse {
    flex-direction: row-reverse;
    align-items: center;
    gap: var(--sp-car-gap, 14px);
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
    gap: var(--sp-car-gap, 12px);
}
.sp-carousel-slide.layout-vertical-reverse {
    flex-direction: column-reverse;
    align-items: stretch;
    justify-content: center;
    gap: var(--sp-car-gap, 12px);
}
.sp-carousel-slide.layout-vertical .sp-carousel-media,
.sp-carousel-slide.layout-vertical-reverse .sp-carousel-media {
    width: 100%;
    height: var(--sp-car-media-size, 52%);
    flex: 0 1 var(--sp-car-media-size, 52%);
    min-height: 22%;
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
    gap: var(--sp-car-gap, 12px);
}
.sp-carousel-slide.layout-compact .sp-carousel-media {
    height: clamp(28px, 74cqh, 96px);
    aspect-ratio: 1 / 1;
    flex: none;
    overflow: hidden;
}
.sp-carousel-slide.layout-compact .sp-carousel-body {
    flex-direction: row;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px var(--sp-car-text-gap, 10px);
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
.sp-carousel-slide.layout-multi {
    display: block;
    overflow: hidden;
}
.sp-carousel-slide.layout-grid {
    display: grid;
    gap: var(--sp-car-gap, 12px);
    align-items: stretch;
}
.sp-carousel-multi-viewport {
    width: 100%;
    height: 100%;
    overflow: hidden;
    position: relative;
}
.sp-carousel-multi-track {
    display: flex;
    align-items: stretch;
    gap: var(--sp-car-gap, 12px);
    width: 100%;
    height: 100%;
    will-change: transform;
}
.sp-carousel-multi-track.is-sliding {
    transition: transform 480ms cubic-bezier(0.22, 1, 0.36, 1);
}
.sp-carousel-mini-card {
    position: relative;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: 8px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    background: rgba(255, 255, 255, 0.04);
    min-width: 0;
    min-height: 0;
    transition: opacity 420ms ease, transform 420ms cubic-bezier(0.22, 1, 0.36, 1), border-color 420ms ease, filter 420ms ease;
}
.sp-carousel-mini-card.is-focus {
    opacity: 1;
    filter: none;
    transform: scale(1);
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.32);
}
.sp-carousel-mini-card.is-dim {
    opacity: var(--sp-car-queue-opacity, 0.42);
    filter: var(--sp-car-queue-filter, saturate(0.75));
    transform: scale(0.97);
}
.sp-carousel-mini-card.is-exiting {
    opacity: 0;
    transform: scale(0.93);
}
@keyframes sp-carousel-grid-in {
    from { opacity: 0; transform: translate3d(28px, 0, 0) scale(0.96); }
    to { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
}
@keyframes sp-carousel-grid-enter-dim {
    from { opacity: 0; transform: translate3d(32px, 0, 0) scale(0.93); }
    to { opacity: var(--sp-car-queue-opacity, 0.42); transform: translate3d(0, 0, 0) scale(0.97); }
}
.sp-carousel-slide.layout-grid.is-shifting .sp-carousel-mini-card.is-focus {
    animation: sp-carousel-grid-in 440ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.sp-carousel-slide.layout-grid.is-shifting .sp-carousel-mini-card.is-dim {
    animation: sp-carousel-grid-enter-dim 440ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.sp-carousel-mini-media {
    flex: 0 1 var(--sp-car-media-size, 52%);
    min-height: 0;
    width: 100%;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
}
.sp-carousel-mini-media:only-child {
    flex: 1 1 100%;
    height: 100%;
}
.sp-carousel-mini-media img {
    width: 100%;
    height: 100%;
    max-width: 100%;
    max-height: 100%;
    min-width: 0;
    min-height: 0;
    display: block;
}
.sp-carousel-mini-body {
    flex: 1 1 0;
    min-height: 0;
    width: 100%;
    box-sizing: border-box;
    overflow: hidden;
    padding: var(--sp-car-mini-pad, 12px);
    display: flex;
    flex-direction: column;
    gap: max(6px, var(--sp-car-text-gap, 6px));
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
    .sp-carousel-slide.layout-auto .sp-carousel-body {
        height: auto;
        flex: 1 1 0;
    }
}
@container sp-carousel (max-height: 130px) {
    .sp-carousel-slide.layout-auto {
        flex-direction: row;
        align-items: center;
    }
    .sp-carousel-slide.layout-auto .sp-carousel-media {
        width: auto;
        height: clamp(24px, 78cqh, 92px);
        aspect-ratio: 1 / 1;
        flex: none;
    }
    .sp-carousel-slide.layout-auto .sp-carousel-body {
        height: 100%;
        flex: 1 1 auto;
        flex-direction: row;
        align-items: center;
        flex-wrap: wrap;
        gap: 2px 10px;
    }
    .sp-carousel-dots {
        padding-bottom: 4px;
    }
}
@container sp-carousel (max-width: 420px) {
    .sp-carousel-mini-body {
        padding: 8px 10px;
    }
}

.sp-carousel-media {
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
}
.sp-carousel-media img {
    width: 100%;
    height: 100%;
    max-width: 100%;
    max-height: 100%;
    min-width: 0;
    min-height: 0;
    display: block;
}
.sp-carousel-body {
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
    max-height: 100%;
    height: 100%;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    gap: var(--sp-car-text-gap, 6px);
    box-sizing: border-box;
}
.sp-carousel-slide.layout-vertical .sp-carousel-body,
.sp-carousel-slide.layout-vertical-reverse .sp-carousel-body {
    height: auto;
    flex: 1 1 0;
}
.sp-carousel-slide.layout-compact .sp-carousel-body {
    height: 100%;
}
.sp-carousel-badge {
    display: inline-flex;
    align-items: center;
    padding: 0.28em 0.78em;
    font-weight: inherit;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    line-height: 1.2;
    white-space: nowrap;
}
.sp-carousel-floating-badge {
    position: absolute;
    z-index: 4;
}
.sp-carousel-floating-badge.pos-top-left { top: 10px; left: 10px; }
.sp-carousel-floating-badge.pos-top-right { top: 10px; right: 10px; }
.sp-carousel-floating-badge.pos-bottom-left { bottom: 10px; left: 10px; }
.sp-carousel-floating-badge.pos-bottom-right { bottom: 10px; right: 10px; }
.sp-carousel-title {
    margin: 0;
    line-height: 1.18;
    max-width: 100%;
    overflow-wrap: break-word;
    word-break: normal;
    text-wrap: balance;
}
.sp-carousel-subtitle {
    margin: 0;
    line-height: 1.32;
    opacity: 0.9;
    max-width: 100%;
    overflow-wrap: break-word;
    word-break: normal;
    text-wrap: pretty;
}
.sp-carousel-clamp {
    overflow: hidden;
}
.sp-carousel-dots {
    position: relative;
    z-index: 4;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: clamp(5px, 1.4cqmin, 9px);
    padding: 4px 12px 10px;
    flex: none;
}
.sp-carousel-dots.align-left { justify-content: flex-start; }
.sp-carousel-dots.align-right { justify-content: flex-end; }
.sp-carousel-dots.is-top {
    order: -1;
    padding: 10px 12px 4px;
}
.sp-carousel-dots.is-floating {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 8px;
    padding: 4px 12px;
}
.sp-carousel-dots.is-floating.is-top {
    top: 8px;
    bottom: auto;
}
.sp-carousel-dot {
    width: clamp(6px, 1.5cqmin, 10px);
    height: clamp(6px, 1.5cqmin, 10px);
    padding: 0;
    border: none;
    border-radius: 999px;
    cursor: pointer;
    transition: width 200ms ease, opacity 200ms ease;
}
.sp-carousel-dot.is-active {
    width: clamp(18px, 4.2cqmin, 28px);
}
.sp-carousel-progress-track {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    overflow: hidden;
    z-index: 5;
}
.sp-carousel-progress-track.is-top {
    top: 0;
    bottom: auto;
}
/* Blueprint zone layout */
.sp-carousel-bp {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: clamp(4px, 1.5cqh, 10px);
    min-width: 0;
    min-height: 0;
    box-sizing: border-box;
}
.sp-carousel-bp-edge {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 8px;
    flex: none;
    min-width: 0;
}
.sp-carousel-bp-slot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    min-width: 0;
}
.sp-carousel-bp-slot.is-center { justify-content: center; }
.sp-carousel-bp-slot.is-right { justify-content: flex-end; }
.sp-carousel-bp-core {
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
    display: flex;
    gap: var(--sp-car-gap, 14px);
    position: relative;
}
.sp-carousel-bp-core.dir-row { flex-direction: row; align-items: center; }
.sp-carousel-bp-core.dir-row-rev { flex-direction: row-reverse; align-items: center; }
.sp-carousel-bp-core.dir-col { flex-direction: column; align-items: stretch; justify-content: center; }
.sp-carousel-bp-core.dir-col-rev { flex-direction: column-reverse; align-items: stretch; justify-content: center; }
.sp-carousel-bp-media {
    position: relative;
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    box-sizing: border-box;
}
.sp-carousel-bp-core.dir-row .sp-carousel-bp-media,
.sp-carousel-bp-core.dir-row-rev .sp-carousel-bp-media {
    width: var(--sp-car-media-size, 38%);
    height: 100%;
}
.sp-carousel-bp-core.dir-col .sp-carousel-bp-media,
.sp-carousel-bp-core.dir-col-rev .sp-carousel-bp-media {
    width: 100%;
    height: var(--sp-car-media-size, 48%);
    flex: 0 1 var(--sp-car-media-size, 48%);
}
.sp-carousel-bp-media img {
    width: 100%;
    height: 100%;
    display: block;
}
.sp-carousel-bp-corner {
    position: absolute;
    z-index: 3;
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    max-width: 88%;
}
.sp-carousel-bp-corner.c-tl { top: 6px; left: 6px; }
.sp-carousel-bp-corner.c-tr { top: 6px; right: 6px; justify-content: flex-end; }
.sp-carousel-bp-corner.c-bl { bottom: 6px; left: 6px; }
.sp-carousel-bp-corner.c-br { bottom: 6px; right: 6px; justify-content: flex-end; }
.sp-carousel-bp-body {
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--sp-car-text-gap, 6px);
}
.sp-carousel-bp-band {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    width: 100%;
}
.sp-carousel-bp-stat {
    display: inline-flex;
    align-items: baseline;
    gap: 0.45em;
    padding: 0.26em 0.72em;
    border-radius: 6px;
    background: rgba(255, 255, 255, 0.08);
    border: 1px solid rgba(255, 255, 255, 0.14);
    line-height: 1.25;
}
.sp-carousel-bp-stat-lbl {
    font-size: 0.72em;
    opacity: 0.72;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    font-weight: inherit;
}
.sp-carousel-bp-stat-val {
    font-weight: inherit;
}
.sp-carousel-bp-swatch {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}
.sp-carousel-bp-swatch i {
    width: 14px;
    height: 14px;
    border-radius: 999px;
    border: 1px solid rgba(255, 255, 255, 0.35);
    display: inline-block;
    flex: none;
}
.sp-carousel-bp-inline-img {
    height: 28px;
    width: auto;
    max-width: 72px;
    object-fit: contain;
    border-radius: 4px;
    display: block;
}
.sp-carousel-badge-host {
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
}
@container sp-carousel (max-aspect-ratio: 1 / 1) {
    .sp-carousel-slide.layout-auto .sp-carousel-bp-core.dir-row {
        flex-direction: column;
        align-items: stretch;
    }
    .sp-carousel-slide.layout-auto .sp-carousel-bp-core.dir-row .sp-carousel-bp-media {
        width: 100%;
        height: var(--sp-car-media-size, 46%);
        flex: 0 1 var(--sp-car-media-size, 46%);
    }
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

function resolveFont(raw, status, entry, fallback = 'sans-serif') {
    const resolved = resolveVarToken(raw, status, entry).replace(/[;<>]/g, '');
    return resolved || fallback;
}

function hexToRgba(hex, alpha01) {
    const clean = String(hex || '#000000').replace('#', '');
    if (clean.length < 6) return `rgba(0, 0, 0, ${alpha01})`;
    const r = parseInt(clean.slice(0, 2), 16) || 0;
    const g = parseInt(clean.slice(2, 4), 16) || 0;
    const b = parseInt(clean.slice(4, 6), 16) || 0;
    return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha01)).toFixed(3)})`;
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

function cardShadowCss(mode, accentColor) {
    if (mode === 'soft') return '0 8px 24px rgba(0, 0, 0, 0.28)';
    if (mode === 'crisp') return '0 6px 0 rgba(0, 0, 0, 0.42)';
    if (mode === 'elevated') return '0 14px 36px rgba(0, 0, 0, 0.45), 0 2px 8px rgba(0, 0, 0, 0.24)';
    if (mode === 'glow') return `0 0 24px ${hexToRgba(accentColor, 0.42)}, 0 8px 24px rgba(0, 0, 0, 0.36)`;
    return 'none';
}

function textShadowCss(mode, accentColor) {
    if (mode === 'soft') return '0 2px 8px rgba(0, 0, 0, 0.55)';
    if (mode === 'crisp') return '0 2px 0 rgba(0, 0, 0, 0.85), 0 0 6px rgba(0, 0, 0, 0.65)';
    if (mode === 'glow') return `0 0 12px ${hexToRgba(accentColor, 0.72)}, 0 2px 6px rgba(0, 0, 0, 0.65)`;
    return 'none';
}

function applyLineClamp(el, lines) {
    if (!lines || lines <= 0) return;
    el.classList.add('sp-carousel-clamp');
    el.style.maxHeight = `${lines * 1.32}em`;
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
    const visibleMultiCount = Math.min(cfg.visibleCards || 3, Math.max(1, total));
    let queueIndices = [];
    let exitedSlideIdx = null;
    let slideCleanupTimer = null;

    function buildQueueFrom(startIdx) {
        if (!total) return [];
        const q = [startIdx];
        let prev = startIdx;
        for (let i = 1; i < visibleMultiCount; i++) {
            const next = cfg.orderMode === 'sequential'
                ? (startIdx + i) % total
                : pickNextCarouselIndex(slides, prev, cfg.orderMode, 1);
            q.push(next);
            prev = next;
        }
        return q;
    }
    queueIndices = buildQueueFrom(activeIndex);

    function advanceQueue() {
        if (total <= 1) return;
        if (cfg.layout === 'multi' || cfg.layout === 'grid') {
            exitedSlideIdx = queueIndices[0] ?? activeIndex;
            const shifted = queueIndices.slice(1);
            const tailPrev = shifted.length ? shifted[shifted.length - 1] : exitedSlideIdx;
            const nextTail = cfg.orderMode === 'sequential'
                ? (tailPrev + 1) % total
                : pickNextCarouselIndex(slides, tailPrev, cfg.orderMode, 1);
            shifted.push(nextTail);
            queueIndices = shifted;
            activeIndex = queueIndices[0];
        } else {
            exitedSlideIdx = null;
            activeIndex = pickNextCarouselIndex(slides, activeIndex, cfg.orderMode, 1);
            queueIndices = buildQueueFrom(activeIndex);
        }
    }

    const firstEntry = slides[activeIndex]?.entry || null;
    const fontFamily = resolveFont(cfg.fontFamily, status, firstEntry, 'sans-serif');
    const subFontFamily = cfg.subtitleFontFamily ? resolveFont(cfg.subtitleFontFamily, status, firstEntry, fontFamily) : fontFamily;
    loadGoogleFont(fontFamily);
    if (subFontFamily && subFontFamily !== fontFamily) loadGoogleFont(subFontFamily);

    const bgColor = resolveColor(cfg.background, preset.background, status, firstEntry);
    const bgEndColor = cfg.backgroundEnd ? resolveColor(cfg.backgroundEnd, '', status, firstEntry) : '';
    const accentColor = resolveColor(cfg.accentColor, preset.accentColor, status, firstEntry);
    const titleColor = resolveColor(cfg.titleColor, preset.titleColor, status, firstEntry);
    const subtitleColor = resolveColor(cfg.subtitleColor, preset.subtitleColor, status, firstEntry);
    const badgeBg = resolveColor(cfg.badgeBackground, preset.badgeBackground, status, firstEntry);
    const badgeText = resolveColor(cfg.badgeTextColor, preset.badgeTextColor, status, firstEntry);
    const borderColor = resolveColor(cfg.borderColor, preset.borderColor, status, firstEntry);
    const imageBg = resolveColor(cfg.imageBackground, '#00000000', status, firstEntry);
    const scrimBase = resolveColor(cfg.scrimColor, '#000000', status, firstEntry);
    const dotInactive = resolveColor(cfg.dotColor, '#ffffff55', status, firstEntry);
    const progressTrack = resolveColor(cfg.progressTrackColor, '#ffffff1f', status, firstEntry);

    const root = document.createElement('div');
    root.className = `sp-variable-display sp-display-carousel${isPaused ? ' is-paused' : ''}`;
    root.dataset.displayKind = 'carousel';
    root.dataset.carouselTheme = cfg.theme;
    root.dataset.carouselLayout = cfg.layout;
    root.dataset.carouselTransition = cfg.transition;
    root.style.setProperty('--sp-carousel-interval', `${cfg.intervalSeconds}s`);
    root.style.setProperty('--sp-car-media-size', `${cfg.imageSize}%`);
    root.style.setProperty('--sp-car-gap', `${cfg.contentGap}px`);
    root.style.setProperty('--sp-car-text-gap', `${cfg.textGap}px`);
    root.style.setProperty('--sp-car-mini-pad', `${Math.max(8, Math.round(cfg.padding * 0.75))}px`);
    root.style.setProperty('--sp-car-queue-opacity', (cfg.queueOpacity / 100).toFixed(2));
    const qFilterParts = [];
    if (cfg.queueBlur > 0) qFilterParts.push(`blur(${cfg.queueBlur}px)`);
    if (cfg.queueOpacity < 95) qFilterParts.push('saturate(0.75)');
    root.style.setProperty('--sp-car-queue-filter', qFilterParts.length ? qFilterParts.join(' ') : 'none');
    root.style.fontFamily = fontFamily;

    const card = document.createElement('div');
    card.className = 'sp-carousel-card';

    const bgLayer = document.createElement('div');
    bgLayer.className = 'sp-carousel-bg-layer';
    card.appendChild(bgLayer);

    function resolveGradient(g, slide) {
        const slideStops = Array.isArray(slide?.gradientColors) && slide.gradientColors.length >= 2
            ? slide.gradientColors
            : null;
        if (slideStops) {
            const base = g || {};
            const entry = slide?.entry || firstEntry;
            return {
                ...base,
                enabled: true,
                type: base.type || 'linear',
                angle: base.angle ?? 135,
                position: base.position || 'center',
                blendMode: base.blendMode || 'smooth',
                spread: base.spread ?? 100,
                repeat: Boolean(base.repeat),
                animate: Boolean(base.animate),
                speed: base.speed || 8,
                brightness: base.brightness ?? 100,
                contrast: base.contrast ?? 100,
                saturate: base.saturate ?? 100,
                from: resolveColor(slideStops[0], bgColor, status, entry),
                mid: '',
                to: resolveColor(slideStops[slideStops.length - 1], bgColor, status, entry),
                colors: slideStops.map(c => resolveColor(c, c, status, entry)).filter(Boolean)
            };
        }
        if (!g || !g.enabled) return null;
        const entry = slide?.entry || firstEntry;
        return {
            ...g,
            from: resolveColor(g.from, bgColor, status, entry),
            mid: g.mid ? resolveColor(g.mid, '', status, entry) : '',
            to: resolveColor(g.to, bgEndColor || '#1e1b4bd9', status, entry),
            colors: Array.isArray(g.colors) && g.colors.length >= 2
                ? g.colors.map(c => resolveColor(c, c, status, entry)).filter(Boolean)
                : []
        };
    }

    function applyCardSurface(slide) {
        const effBg = slide?.background ? resolveColor(slide.background, bgColor, status, slide.entry) : bgColor;
        const effAccent = slide?.accentColor ? resolveColor(slide.accentColor, accentColor, status, slide.entry) : accentColor;
        const hasSlideGrad = Array.isArray(slide?.gradientColors) && slide.gradientColors.length >= 2;
        const grad = (hasSlideGrad || !slide?.background) ? resolveGradient(cfg.gradient, slide) : null;
        if (grad) {
            card.style.background = 'transparent';
            const b = grad.brightness ?? 100;
            const c = grad.contrast ?? 100;
            const s = grad.saturate ?? 100;
            const filterParts = [];
            if (b !== 100) filterParts.push(`brightness(${b}%)`);
            if (c !== 100) filterParts.push(`contrast(${c}%)`);
            if (s !== 100) filterParts.push(`saturate(${s}%)`);
            Object.assign(bgLayer.style, {
                display: 'block',
                backgroundSize: '',
                backgroundPosition: '',
                animation: '',
                filter: filterParts.join(' ')
            }, gradientStyle(grad));
        } else {
            bgLayer.style.display = 'none';
            bgLayer.style.background = '';
            bgLayer.style.filter = '';
            bgLayer.style.animation = '';
            card.style.background = (!slide?.background && bgEndColor)
                ? `linear-gradient(${cfg.gradientAngle}deg, ${effBg} 0%, ${bgEndColor} 100%)`
                : effBg;
        }
        card.style.border = cfg.borderWidth > 0 ? `${cfg.borderWidth}px solid ${borderColor}` : 'none';
        card.style.borderRadius = `${cfg.radius}px`;
        const textOnly = cfg.borderWidth === 0 && !grad && !bgEndColor && (effBg === 'transparent' || /^#[a-f0-9]{6}00$/i.test(effBg));
        card.style.boxShadow = textOnly ? '' : cardShadowCss(cfg.cardShadow, effAccent);
        applyDisplayBorderEffects(card, definition.carousel || cfg, { borderWidth: cfg.borderWidth, borderColor, borderRadius: cfg.radius });
        card.style.backdropFilter = !textOnly && cfg.backdropBlur > 0 ? `blur(${cfg.backdropBlur}px)` : '';
        card.style.webkitBackdropFilter = !textOnly && cfg.backdropBlur > 0 ? `blur(${cfg.backdropBlur}px)` : '';
        if (accentBarEl) accentBarEl.style.background = effAccent;
        if (progressBar) progressBar.style.background = effAccent;
        return effAccent;
    }

    let accentBarEl = null;
    if (cfg.accentBar && cfg.accentBar !== 'none') {
        accentBarEl = document.createElement('div');
        accentBarEl.className = `sp-carousel-accent-bar pos-${cfg.accentBar}`;
        accentBarEl.style.background = accentColor;
        card.appendChild(accentBarEl);
    }

    const stage = document.createElement('div');
    stage.className = 'sp-carousel-stage';
    card.appendChild(stage);

    const isOverlayOrImageOnly = cfg.layout === 'overlay' || cfg.layout === 'image-only';
    let dotsWrap = null;
    if (cfg.showDots && total > 1) {
        dotsWrap = document.createElement('div');
        const pos = cfg.dotsPosition || 'bottom-center';
        const isTop = pos.startsWith('top-');
        const alignCls = pos.endsWith('-left') ? ' align-left' : pos.endsWith('-right') ? ' align-right' : '';
        dotsWrap.className = `sp-carousel-dots${isOverlayOrImageOnly ? ' is-floating' : ''}${isTop ? ' is-top' : ''}${alignCls}`;
        card.appendChild(dotsWrap);
    }

    let progressBar = null;
    if (cfg.showProgress && cfg.autoPlay && total > 1) {
        const track = document.createElement('div');
        track.className = `sp-carousel-progress-track${cfg.progressPosition === 'top' ? ' is-top' : ''}`;
        track.style.height = `${cfg.progressHeight}px`;
        track.style.background = progressTrack;
        progressBar = document.createElement('div');
        progressBar.className = 'sp-carousel-progress-bar';
        progressBar.style.background = accentColor;
        track.appendChild(progressBar);
        card.appendChild(track);
    }

    const scaledPx = px => `calc(${px}px * var(--sp-car-scale, 1))`;
    const titleFontSize = scaledPx(cfg.fontSize);
    const subFontSize = scaledPx(cfg.subtitleSize);
    const badgeFontSize = scaledPx(cfg.badgeSize);

    function makeBadgeEl(text, bg, fg, floatingPos) {
        const badge = document.createElement('span');
        badge.className = floatingPos ? `sp-carousel-badge sp-carousel-floating-badge pos-${floatingPos}` : 'sp-carousel-badge';
        badge.textContent = text;
        Object.assign(badge.style, {
            background: bg,
            color: fg,
            fontSize: badgeFontSize,
            borderRadius: `${cfg.badgeRadius}px`
        });
        return badge;
    }

    function makeMediaEl(slide, extraClass = 'sp-carousel-media') {
        const media = document.createElement('div');
        media.className = extraClass;
        media.style.borderRadius = `${cfg.imageRadius}px`;
        if (imageBg && imageBg !== '#00000000') media.style.background = imageBg;
        if (cfg.imagePadding > 0 && cfg.layout !== 'overlay') {
            media.style.padding = `${cfg.imagePadding}px`;
        }
        const img = document.createElement('img');
        img.src = slide.image;
        img.alt = slide.title || '';
        img.referrerPolicy = 'no-referrer';
        img.style.objectFit = cfg.imageFit;
        img.style.objectPosition = cfg.imagePosition;
        if (cfg.imagePadding > 0 && cfg.imageRadius > 0 && cfg.layout !== 'overlay') {
            img.style.borderRadius = `${Math.max(0, cfg.imageRadius - 2)}px`;
        }
        media.appendChild(img);
        return media;
    }

    function buildTextParts(slide, colors, effAccent) {
        const tShadow = textShadowCss(cfg.textShadow, effAccent);
        const parts = {};
        if (cfg.showBadge && slide.badge && cfg.badgePosition === 'inline') {
            parts.badge = makeBadgeEl(slide.badge, colors.badgeBg, colors.badgeText, '');
        }
        if (cfg.showTitle && slide.title) {
            const titleEl = document.createElement('div');
            titleEl.className = 'sp-carousel-title';
            titleEl.textContent = slide.title;
            Object.assign(titleEl.style, {
                color: colors.titleColor,
                fontSize: titleFontSize,
                fontWeight: String(cfg.titleWeight),
                textTransform: cfg.titleTransform,
                letterSpacing: cfg.titleLetterSpacing ? `${cfg.titleLetterSpacing}px` : '',
                textShadow: tShadow
            });
            applyLineClamp(titleEl, cfg.titleLines);
            parts.title = titleEl;
        }
        if (cfg.showSubtitle && slide.subtitle) {
            const subEl = document.createElement('div');
            subEl.className = 'sp-carousel-subtitle';
            subEl.textContent = slide.subtitle;
            Object.assign(subEl.style, {
                color: colors.subtitleColor,
                fontFamily: subFontFamily,
                fontSize: subFontSize,
                fontWeight: String(cfg.subtitleWeight),
                textShadow: tShadow
            });
            applyLineClamp(subEl, cfg.subtitleLines);
            parts.sub = subEl;
        }
        const order = cfg.contentOrder === 'title-sub-badge'
            ? ['title', 'sub', 'badge']
            : cfg.contentOrder === 'title-badge-sub'
                ? ['title', 'badge', 'sub']
                : ['badge', 'title', 'sub'];
        return order.map(k => parts[k]).filter(Boolean);
    }

    function buildBlueprintFieldNode(field, slide, effAccent) {
        const val = field.value;
        if (!val) return null;
        const tShadow = textShadowCss(cfg.textShadow, effAccent);
        const fColor = field.color ? resolveColor(field.color, '', status, slide.entry) : '';
        const fBg = field.background ? resolveColor(field.background, '', status, slide.entry) : '';
        const textVal = `${field.prefix || ''}${val}${field.suffix || ''}`;

        if (field.style === 'image') {
            const img = document.createElement('img');
            img.src = val;
            img.alt = field.label || '';
            img.referrerPolicy = 'no-referrer';
            img.className = 'sp-carousel-bp-inline-img';
            return img;
        }
        if (field.style === 'color') {
            const wrap = document.createElement('span');
            wrap.className = 'sp-carousel-bp-swatch';
            const dot = document.createElement('i');
            dot.style.background = val;
            wrap.appendChild(dot);
            if (field.label) {
                const lbl = document.createElement('span');
                lbl.textContent = field.label;
                lbl.style.color = fColor || subtitleColor;
                lbl.style.fontSize = field.fontSize ? scaledPx(field.fontSize) : badgeFontSize;
                wrap.appendChild(lbl);
            }
            return wrap;
        }
        if (field.style === 'badge') {
            const b = makeBadgeEl(textVal, fBg || badgeBg, fColor || badgeText, '');
            if (field.fontSize) b.style.fontSize = scaledPx(field.fontSize);
            if (field.fontWeight) b.style.fontWeight = String(field.fontWeight);
            return b;
        }
        if (field.style === 'stat') {
            const pill = document.createElement('span');
            pill.className = 'sp-carousel-bp-stat';
            if (fBg) pill.style.background = fBg;
            pill.style.fontSize = field.fontSize ? scaledPx(field.fontSize) : subFontSize;
            if (field.label) {
                const lbl = document.createElement('span');
                lbl.className = 'sp-carousel-bp-stat-lbl';
                lbl.textContent = field.label;
                lbl.style.color = subtitleColor;
                pill.appendChild(lbl);
            }
            const v = document.createElement('span');
            v.className = 'sp-carousel-bp-stat-val';
            v.textContent = textVal;
            v.style.color = fColor || titleColor;
            if (field.fontWeight) v.style.fontWeight = String(field.fontWeight);
            pill.appendChild(v);
            return pill;
        }
        if (field.style === 'title') {
            const h = document.createElement('div');
            h.className = 'sp-carousel-title';
            h.textContent = textVal;
            Object.assign(h.style, {
                color: fColor || titleColor,
                fontSize: field.fontSize ? scaledPx(field.fontSize) : titleFontSize,
                fontWeight: String(field.fontWeight || cfg.titleWeight),
                textTransform: cfg.titleTransform,
                letterSpacing: cfg.titleLetterSpacing ? `${cfg.titleLetterSpacing}px` : '',
                textShadow: tShadow
            });
            applyLineClamp(h, cfg.titleLines);
            return h;
        }
        const p = document.createElement('div');
        p.className = 'sp-carousel-subtitle';
        p.textContent = textVal;
        Object.assign(p.style, {
            color: fColor || subtitleColor,
            fontFamily: subFontFamily,
            fontSize: field.fontSize ? scaledPx(field.fontSize) : subFontSize,
            fontWeight: String(field.fontWeight || cfg.subtitleWeight),
            textShadow: tShadow
        });
        applyLineClamp(p, cfg.subtitleLines);
        return p;
    }

    function buildBlueprintInner(slide, effAccent) {
        const bp = document.createElement('div');
        bp.className = 'sp-carousel-bp';
        const byZone = {};
        (slide.resolvedFields || []).forEach(f => {
            if (!byZone[f.zone]) byZone[f.zone] = [];
            byZone[f.zone].push(f);
        });
        const fillSlot = (zoneKey, cls) => {
            const slot = document.createElement('div');
            slot.className = `sp-carousel-bp-slot${cls ? ` ${cls}` : ''}`;
            (byZone[zoneKey] || []).forEach(f => {
                const node = buildBlueprintFieldNode(f, slide, effAccent);
                if (node) slot.appendChild(node);
            });
            return slot;
        };
        const hasTop = ['top-left', 'top-center', 'top-right'].some(z => (byZone[z] || []).some(f => f.value));
        if (hasTop) {
            const topBar = document.createElement('div');
            topBar.className = 'sp-carousel-bp-edge';
            topBar.append(fillSlot('top-left', ''), fillSlot('top-center', 'is-center'), fillSlot('top-right', 'is-right'));
            bp.appendChild(topBar);
        }

        const core = document.createElement('div');
        const dirCls = cfg.layout === 'horizontal-reverse' ? 'dir-row-rev'
            : cfg.layout === 'vertical' ? 'dir-col'
                : cfg.layout === 'vertical-reverse' ? 'dir-col-rev'
                    : 'dir-row';
        core.className = `sp-carousel-bp-core ${dirCls}`;

        const mediaFields = (byZone.media || []).filter(f => f.value);
        const cornerZones = [['media-tl', 'c-tl'], ['media-tr', 'c-tr'], ['media-bl', 'c-bl'], ['media-br', 'c-br']];
        const hasCorners = cornerZones.some(([z]) => (byZone[z] || []).some(f => f.value));
        if (mediaFields.length || hasCorners) {
            const mediaBox = document.createElement('div');
            mediaBox.className = 'sp-carousel-bp-media';
            mediaBox.style.borderRadius = `${cfg.imageRadius}px`;
            if (imageBg && imageBg !== '#00000000') mediaBox.style.background = imageBg;
            if (cfg.imagePadding > 0) mediaBox.style.padding = `${cfg.imagePadding}px`;
            const hero = mediaFields[0];
            if (hero) {
                const img = document.createElement('img');
                img.src = hero.value;
                img.alt = slide.title || '';
                img.referrerPolicy = 'no-referrer';
                img.style.objectFit = cfg.imageFit;
                img.style.objectPosition = cfg.imagePosition;
                if (cfg.imagePadding > 0 && cfg.imageRadius > 0) img.style.borderRadius = `${Math.max(0, cfg.imageRadius - 2)}px`;
                mediaBox.appendChild(img);
            }
            cornerZones.forEach(([z, cls]) => {
                const items = (byZone[z] || []).filter(f => f.value);
                if (!items.length) return;
                const c = document.createElement('div');
                c.className = `sp-carousel-bp-corner ${cls}`;
                items.forEach(f => {
                    const node = buildBlueprintFieldNode(f, slide, effAccent);
                    if (node) c.appendChild(node);
                });
                mediaBox.appendChild(c);
            });
            core.appendChild(mediaBox);
        }

        const bodyZones = ['body-top', 'body-main', 'body-bottom'];
        const hasBody = bodyZones.some(z => (byZone[z] || []).some(f => f.value));
        if (hasBody) {
            const body = document.createElement('div');
            body.className = 'sp-carousel-bp-body';
            body.style.textAlign = cfg.textAlign;
            body.style.alignItems = alignItemsFor(cfg.textAlign);
            body.style.justifyContent = justifyFor(cfg.verticalAlign);
            bodyZones.forEach(z => {
                const items = (byZone[z] || []).filter(f => f.value);
                if (!items.length) return;
                const band = document.createElement('div');
                band.className = 'sp-carousel-bp-band';
                band.style.alignItems = alignItemsFor(cfg.textAlign);
                items.forEach(f => {
                    const node = buildBlueprintFieldNode(f, slide, effAccent);
                    if (node) band.appendChild(node);
                });
                body.appendChild(band);
            });
            core.appendChild(body);
        }
        bp.appendChild(core);

        const hasBottom = ['bottom-left', 'bottom-center', 'bottom-right'].some(z => (byZone[z] || []).some(f => f.value));
        if (hasBottom) {
            const botBar = document.createElement('div');
            botBar.className = 'sp-carousel-bp-edge';
            botBar.append(fillSlot('bottom-left', ''), fillSlot('bottom-center', 'is-center'), fillSlot('bottom-right', 'is-right'));
            bp.appendChild(botBar);
        }
        return bp;
    }

    function renderBadgeSlideInto(container, slide) {
        const displays = Array.isArray(status.variableDisplays) ? status.variableDisplays : [];
        const badgeDef = displays.find(d => d && d.id === cfg.badgeDisplayId && d.kind === 'badge');
        if (!badgeDef || !slide?.entry || !slide?.set) return false;
        const singleSet = { ...slide.set, id: badgeDef.catalogId || slide.set.id, roster: [slide.entry] };
        const otherSets = (status.variableSets || []).filter(s => s && s.id !== singleSet.id);
        const syntheticStatus = { ...status, variableSets: [...otherSets, singleSet] };
        const badgeHost = document.createElement('div');
        badgeHost.className = 'sp-carousel-badge-host';
        container.appendChild(badgeHost);
        return renderSavedBadge(badgeHost, {
            ...element,
            display: { displayId: badgeDef.id, setId: singleSet.id, rows: 'all' }
        }, syntheticStatus, badgeDef);
    }

    function buildSlideEl(slide, animateIn, effAccent) {
        const el = document.createElement('div');
        el.className = `sp-carousel-slide layout-${cfg.layout}${animateIn ? ' is-entering' : ''}`;
        el.dataset.carouselSlide = String(slide.index);
        if (cfg.layout !== 'overlay') {
            el.style.padding = `${cfg.padding}px`;
        }

        const isBadgeCard = cfg.sourceMode === 'set' && cfg.cardMode === 'badge' && cfg.badgeDisplayId;
        const isBlueprintCard = cfg.sourceMode === 'set' && cfg.cardMode === 'blueprint' && cfg.fieldLayout.length > 0;

        function buildMiniCard(s, isFocus, flexBasis = '') {
            const miniAccent = s.accentColor ? resolveColor(s.accentColor, accentColor, status, s.entry) : accentColor;
            const mini = document.createElement('div');
            mini.className = `sp-carousel-mini-card${isFocus ? ' is-focus' : ' is-dim'}`;
            if (flexBasis) mini.style.flex = flexBasis;
            if (isFocus) mini.style.borderColor = miniAccent;
            if (Array.isArray(s.gradientColors) && s.gradientColors.length >= 2) {
                Object.assign(mini.style, gradientStyle(resolveGradient(cfg.gradient, s)));
            } else if (s.background) {
                mini.style.background = resolveColor(s.background, '', status, s.entry);
            }
            mini.style.borderRadius = `${Math.max(4, Math.round(cfg.radius * 0.7))}px`;
            if (isBadgeCard && renderBadgeSlideInto(mini, s)) return mini;
            if (isBlueprintCard) {
                mini.style.padding = `${Math.max(6, Math.round(cfg.padding * 0.6))}px`;
                mini.appendChild(buildBlueprintInner(s, miniAccent));
                return mini;
            }
            if (cfg.showImage && s.image) {
                const media = makeMediaEl(s, 'sp-carousel-mini-media');
                media.style.borderRadius = '0';
                mini.appendChild(media);
            }
            const miniColors = {
                badgeBg: s.accentColor ? miniAccent : resolveColor(cfg.badgeBackground, badgeBg, status, s.entry),
                badgeText: resolveColor(cfg.badgeTextColor, badgeText, status, s.entry),
                titleColor: resolveColor(cfg.titleColor, titleColor, status, s.entry),
                subtitleColor: resolveColor(cfg.subtitleColor, subtitleColor, status, s.entry)
            };
            if (cfg.showBadge && s.badge && cfg.badgePosition !== 'inline') {
                mini.appendChild(makeBadgeEl(s.badge, miniColors.badgeBg, miniColors.badgeText, cfg.badgePosition));
            }
            const parts = buildTextParts(s, miniColors, miniAccent);
            if (parts.length) {
                const b = document.createElement('div');
                b.className = 'sp-carousel-mini-body';
                b.style.textAlign = cfg.textAlign;
                b.style.alignItems = alignItemsFor(cfg.textAlign);
                b.style.justifyContent = justifyFor(cfg.verticalAlign);
                parts.forEach(node => b.appendChild(node));
                mini.appendChild(b);
            }
            return mini;
        }

        // Multi-card strip — true conveyor slide off-screen left & slide on-screen right
        if (cfg.layout === 'multi') {
            el.classList.remove('is-entering');
            const visible = visibleMultiCount;
            const flexBasis = `0 0 calc((100% - (${visible - 1} * var(--sp-car-gap, 12px))) / ${visible})`;
            const viewport = document.createElement('div');
            viewport.className = 'sp-carousel-multi-viewport';
            const track = document.createElement('div');
            track.className = 'sp-carousel-multi-track';
            const shouldSlide = animateIn && exitedSlideIdx != null && cfg.transition !== 'none'
                && !(typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

            if (shouldSlide && slides[exitedSlideIdx]) {
                const exitingCard = buildMiniCard(slides[exitedSlideIdx], true, flexBasis);
                track.appendChild(exitingCard);
                const incomingCards = queueIndices.map((sIdx, i) => {
                    const cardEl = buildMiniCard(slides[sIdx], false, flexBasis);
                    if (i === queueIndices.length - 1) cardEl.style.opacity = '0';
                    return cardEl;
                });
                incomingCards.forEach(c => track.appendChild(c));
                viewport.appendChild(track);
                el.appendChild(viewport);
                const nextPrimary = incomingCards[0];
                const newTrailing = incomingCards[incomingCards.length - 1];
                const nextFocusAccent = slides[queueIndices[0]]?.accentColor
                    ? resolveColor(slides[queueIndices[0]].accentColor, accentColor, status, slides[queueIndices[0]].entry)
                    : accentColor;
                if (typeof requestAnimationFrame === 'function') {
                    requestAnimationFrame(() => {
                        if (!track.isConnected) return;
                        track.classList.add('is-sliding');
                        track.style.transform = `translate3d(calc(-1 * (100% + var(--sp-car-gap, 12px)) / ${visible}), 0, 0)`;
                        exitingCard.classList.remove('is-focus');
                        exitingCard.classList.add('is-exiting');
                        if (nextPrimary) {
                            nextPrimary.classList.remove('is-dim');
                            nextPrimary.classList.add('is-focus');
                            nextPrimary.style.borderColor = nextFocusAccent;
                        }
                        if (newTrailing && newTrailing !== nextPrimary) {
                            newTrailing.style.opacity = '';
                        }
                    });
                }
                if (slideCleanupTimer) clearTimeout(slideCleanupTimer);
                slideCleanupTimer = setTimeout(() => {
                    slideCleanupTimer = null;
                    if (!track.isConnected) return;
                    track.classList.remove('is-sliding');
                    track.style.transform = '';
                    exitingCard.remove();
                }, 520);
            } else {
                queueIndices.forEach((sIdx, offset) => {
                    track.appendChild(buildMiniCard(slides[sIdx], offset === 0, flexBasis));
                });
                viewport.appendChild(track);
                el.appendChild(viewport);
            }
            return el;
        }

        // Multi-card grid — primary spotlight + dimmer queue with slide-in motion
        if (cfg.layout === 'grid') {
            el.classList.remove('is-entering');
            if (animateIn && cfg.transition !== 'none') el.classList.add('is-shifting');
            const visible = visibleMultiCount;
            const cols = visible <= 2 ? 2 : visible <= 4 ? 2 : 3;
            const rows = Math.ceil(visible / cols);
            el.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
            el.style.gridTemplateRows = `repeat(${rows}, minmax(0, 1fr))`;
            queueIndices.forEach((sIdx, offset) => {
                el.appendChild(buildMiniCard(slides[sIdx], offset === 0));
            });
            return el;
        }

        if (isBadgeCard && renderBadgeSlideInto(el, slide)) {
            return el;
        }
        if (isBlueprintCard) {
            el.appendChild(buildBlueprintInner(slide, effAccent));
            return el;
        }

        const slideColors = {
            badgeBg: slide.accentColor ? resolveColor(slide.accentColor, badgeBg, status, slide.entry) : resolveColor(cfg.badgeBackground, badgeBg, status, slide.entry),
            badgeText: resolveColor(cfg.badgeTextColor, badgeText, status, slide.entry),
            titleColor: resolveColor(cfg.titleColor, titleColor, status, slide.entry),
            subtitleColor: resolveColor(cfg.subtitleColor, subtitleColor, status, slide.entry)
        };

        // Image-only arrangement
        if (cfg.layout === 'image-only') {
            if (slide.image) {
                el.appendChild(makeMediaEl(slide));
            } else {
                const ph = document.createElement('div');
                ph.textContent = slide.title || 'Add slide image';
                Object.assign(ph.style, { color: slideColors.subtitleColor, fontSize: subFontSize, opacity: '0.65', textAlign: 'center' });
                el.appendChild(ph);
            }
            if (cfg.showBadge && slide.badge) {
                const floatPos = cfg.badgePosition === 'inline' ? 'top-left' : cfg.badgePosition;
                el.appendChild(makeBadgeEl(slide.badge, slideColors.badgeBg, slideColors.badgeText, floatPos));
            }
            return el;
        }

        const hasImage = cfg.showImage && Boolean(slide.image);
        if (hasImage) {
            el.appendChild(makeMediaEl(slide));
            if (cfg.layout === 'overlay') {
                const scrim = document.createElement('div');
                scrim.className = 'sp-carousel-scrim';
                const op = cfg.scrimOpacity / 100;
                scrim.style.background = `linear-gradient(180deg, ${hexToRgba(scrimBase, op * 0.16)} 0%, ${hexToRgba(scrimBase, op * 0.56)} 50%, ${hexToRgba(scrimBase, Math.min(1, op * 1.05))} 100%)`;
                el.appendChild(scrim);
            }
        }

        if (cfg.showBadge && slide.badge && cfg.badgePosition !== 'inline') {
            el.appendChild(makeBadgeEl(slide.badge, slideColors.badgeBg, slideColors.badgeText, cfg.badgePosition));
        }

        const parts = buildTextParts(slide, slideColors, effAccent);
        if (parts.length) {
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
            parts.forEach(node => body.appendChild(node));
            el.appendChild(body);
        }

        return el;
    }

    let fitFrame = 0;
    let lastFitKey = '';
    function fitSlideTextNow() {
        fitFrame = 0;
        const slideEl = stage.firstElementChild;
        if (!slideEl || !root.isConnected) return;
        const mode = cfg.textFit || (cfg.autoScale === false ? 'none' : 'fit');
        if (mode === 'none' || cfg.layout === 'image-only' || (cfg.sourceMode === 'set' && cfg.cardMode === 'badge')) {
            slideEl.style.setProperty('--sp-car-scale', '1');
            return;
        }
        const stageW = stage.clientWidth;
        const stageH = stage.clientHeight;
        if (stageW < 24 || stageH < 20) return;
        const key = `${activeIndex}|${stageW}x${stageH}|${mode}`;
        if (lastFitKey === key) return;
        lastFitKey = key;

        const minScale = 0.18;
        const maxScale = mode === 'fit' ? 6.0 : 1.0;

        function solveScale(targetEl, fitsFn) {
            if (mode === 'shrink' && fitsFn(1.0)) {
                targetEl.style.setProperty('--sp-car-scale', '1');
                return;
            }
            let lo = minScale;
            let hi = maxScale;
            if (!fitsFn(lo)) {
                targetEl.style.setProperty('--sp-car-scale', lo.toFixed(3));
                return;
            }
            for (let i = 0; i < 10; i++) {
                const mid = (lo + hi) * 0.5;
                if (fitsFn(mid)) lo = mid;
                else hi = mid;
            }
            const finalScale = mode === 'fit' ? Math.max(minScale, lo * 0.94) : lo;
            targetEl.style.setProperty('--sp-car-scale', finalScale.toFixed(3));
        }

        // Fit each mini-card independently against its own bounds
        if (cfg.layout === 'multi' || cfg.layout === 'grid') {
            const cards = [...slideEl.querySelectorAll('.sp-carousel-mini-card')];
            if (!cards.length) return;
            for (const c of cards) {
                const innerBoxes = [...c.querySelectorAll('.sp-carousel-mini-body, .sp-carousel-bp')];
                if (!innerBoxes.length || c.clientWidth < 20 || c.clientHeight < 20) continue;
                solveScale(c, scale => {
                    c.style.setProperty('--sp-car-scale', scale.toFixed(3));
                    if (c.scrollHeight > c.clientHeight + 1 || c.scrollWidth > c.clientWidth + 1) return false;
                    for (const box of innerBoxes) {
                        if (box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1) return false;
                    }
                    return true;
                });
            }
            return;
        }

        const targets = [...slideEl.querySelectorAll('.sp-carousel-body, .sp-carousel-bp')];
        if (!targets.length) return;

        solveScale(slideEl, scale => {
            slideEl.style.setProperty('--sp-car-scale', scale.toFixed(3));
            if (slideEl.scrollHeight > slideEl.clientHeight + 1 || slideEl.scrollWidth > slideEl.clientWidth + 1) return false;
            for (const box of targets) {
                if (box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1) return false;
            }
            return true;
        });
    }

    function scheduleFitSlide() {
        if (typeof requestAnimationFrame !== 'function') return;
        if (fitFrame) cancelAnimationFrame(fitFrame);
        fitFrame = requestAnimationFrame(fitSlideTextNow);
    }

    function restartProgress() {
        if (!progressBar) return;
        progressBar.style.animation = 'none';
        void progressBar.offsetWidth;
        progressBar.style.animation = '';
    }

    function currentSlideDurationSec() {
        const s = slides[activeIndex];
        return s && Number(s.duration) >= 2 ? Number(s.duration) : cfg.intervalSeconds;
    }

    function paintSlide(animateIn) {
        stage.replaceChildren();
        lastFitKey = '';
        if (!total) {
            applyCardSurface(null);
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
        const currentSlide = slides[activeIndex];
        root.style.setProperty('--sp-carousel-interval', `${currentSlideDurationSec()}s`);
        const effAccent = applyCardSurface(currentSlide);
        stage.appendChild(buildSlideEl(currentSlide, animateIn, effAccent));
        scheduleFitSlide();
        if (dotsWrap) {
            const activeDotCol = cfg.dotActiveColor ? resolveColor(cfg.dotActiveColor, effAccent, status, currentSlide.entry) : effAccent;
            dotsWrap.replaceChildren();
            for (let i = 0; i < total; i++) {
                const dot = document.createElement('button');
                dot.type = 'button';
                dot.className = `sp-carousel-dot${i === activeIndex ? ' is-active' : ''}`;
                dot.dataset.carouselDot = String(i);
                dot.setAttribute('aria-label', `Slide ${i + 1}`);
                dot.style.background = i === activeIndex ? activeDotCol : dotInactive;
                dot.addEventListener('click', event => {
                    event.stopPropagation();
                    if (i === activeIndex) return;
                    exitedSlideIdx = activeIndex;
                    activeIndex = i;
                    queueIndices = buildQueueFrom(activeIndex);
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
            clearTimeout(timer);
            timer = null;
        }
    }
    function startTimer() {
        clearTimer();
        if (!cfg.autoPlay || isPaused || total <= 1) return;
        if (typeof document !== 'undefined' && document.hidden) return;
        const delayMs = currentSlideDurationSec() * 1000;
        timer = setTimeout(() => {
            timer = null;
            if (typeof document !== 'undefined' && (document.hidden || document.documentElement.classList.contains('sp-fx-paused'))) {
                startTimer();
                return;
            }
            advanceQueue();
            paintSlide(true);
            startTimer();
        }, delayMs);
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

    let resizeObserver = null;
    if (typeof ResizeObserver === 'function' && (cfg.textFit || 'shrink') !== 'none') {
        resizeObserver = new ResizeObserver(() => {
            lastFitKey = '';
            scheduleFitSlide();
        });
        resizeObserver.observe(stage);
    }

    root._cycleHandle = {
        stop() {
            clearTimer();
            if (slideCleanupTimer) {
                clearTimeout(slideCleanupTimer);
                slideCleanupTimer = null;
            }
            if (fitFrame && typeof cancelAnimationFrame === 'function') {
                cancelAnimationFrame(fitFrame);
                fitFrame = 0;
            }
            if (resizeObserver) {
                resizeObserver.disconnect();
                resizeObserver = null;
            }
            if (typeof document !== 'undefined') {
                document.removeEventListener('visibilitychange', onVisibility);
            }
        }
    };

    if (typeof document !== 'undefined' && document.fonts?.ready) {
        document.fonts.ready.then(() => {
            if (root.isConnected) {
                lastFitKey = '';
                scheduleFitSlide();
            }
        });
    }

    paintSlide(false);
    startTimer();

    root.appendChild(card);
    host.appendChild(root);
    return true;
}
