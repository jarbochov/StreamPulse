'use strict';

const BADGE_TRANSITION_MODES = ['none', 'fade', 'pop', 'slide-up', 'slide-down', 'slide-left', 'slide-right', 'flip'];
const BADGE_EXIT_MODES = ['match', ...BADGE_TRANSITION_MODES];
const BADGE_TRANSITION_EASINGS = ['ease-out', 'spring', 'smooth', 'linear'];

const MIRROR_MODE = {
    none: 'none',
    fade: 'fade',
    pop: 'pop',
    'slide-up': 'slide-down',
    'slide-down': 'slide-up',
    'slide-left': 'slide-right',
    'slide-right': 'slide-left',
    flip: 'flip'
};

function clampNum(value, fallback, min, max) {
    const n = Number(value);
    if (!Number.isFinite(n) || value === '' || value === null || value === undefined) return fallback;
    return Math.min(max, Math.max(min, n));
}

function defaultBadgeTransition(overrides = {}) {
    return {
        enabled: false,
        enter: 'pop',
        exit: 'match',
        durationMs: 360,
        exitDurationMs: 280,
        staggerMs: 45,
        easing: 'ease-out',
        reflow: true,
        animateOnLoad: false,
        ...overrides
    };
}

function normalizeBadgeTransition(input = {}, overrides = {}) {
    const def = defaultBadgeTransition(overrides);
    const src = input && typeof input === 'object' ? input : {};
    return {
        enabled: src.enabled === true,
        enter: BADGE_TRANSITION_MODES.includes(src.enter) ? src.enter : def.enter,
        exit: BADGE_EXIT_MODES.includes(src.exit) ? src.exit : def.exit,
        durationMs: Math.round(clampNum(src.durationMs, def.durationMs, 100, 3000)),
        exitDurationMs: Math.round(clampNum(src.exitDurationMs, def.exitDurationMs, 100, 3000)),
        staggerMs: Math.round(clampNum(src.staggerMs, def.staggerMs, 0, 400)),
        easing: BADGE_TRANSITION_EASINGS.includes(src.easing) ? src.easing : def.easing,
        reflow: src.reflow !== false,
        animateOnLoad: src.animateOnLoad === true
    };
}

function resolveBadgeExitMode(cfg) {
    if (!cfg || !cfg.exit || cfg.exit === 'match') {
        return MIRROR_MODE[cfg?.enter || 'pop'] || 'fade';
    }
    return BADGE_TRANSITION_MODES.includes(cfg.exit) ? cfg.exit : 'fade';
}

function badgeTransitionCssEasing(name) {
    if (name === 'linear') return 'linear';
    if (name === 'smooth') return 'cubic-bezier(0.4, 0, 0.2, 1)';
    if (name === 'spring') return 'cubic-bezier(0.34, 1.45, 0.64, 1)';
    return 'cubic-bezier(0.22, 1, 0.36, 1)';
}

module.exports = {
    BADGE_TRANSITION_MODES,
    BADGE_EXIT_MODES,
    BADGE_TRANSITION_EASINGS,
    defaultBadgeTransition,
    normalizeBadgeTransition,
    resolveBadgeExitMode,
    badgeTransitionCssEasing
};
