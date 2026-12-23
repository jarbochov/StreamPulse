import {
    normalizeBadgeTransition,
    resolveBadgeExitMode,
    badgeTransitionCssEasing
} from '../../../shared/badge-transitions.cjs';

function isSuppressed() {
    if (typeof document === 'undefined') return true;
    if (document.hidden) return true;
    if (document.documentElement?.classList?.contains('sp-fx-paused')) return true;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return true;
    return false;
}

function measureScale(host) {
    const hostRect = host.getBoundingClientRect();
    const scaleX = host.offsetWidth > 0 && hostRect.width > 0 ? hostRect.width / host.offsetWidth : 1;
    const scaleY = host.offsetHeight > 0 && hostRect.height > 0 ? hostRect.height / host.offsetHeight : 1;
    return { hostRect, scaleX, scaleY };
}

function measureCardInHost(card, hostRect, scaleX, scaleY) {
    const r = card.getBoundingClientRect();
    return {
        left: (r.left - hostRect.left) / scaleX,
        top: (r.top - hostRect.top) / scaleY,
        width: r.width / scaleX,
        height: r.height / scaleY
    };
}

function enterKeyframes(mode) {
    switch (mode) {
        case 'fade':
            return [{ opacity: 0 }, { opacity: 1 }];
        case 'pop':
            return [
                { opacity: 0, transform: 'scale3d(0.72, 0.72, 1)' },
                { opacity: 1, transform: 'scale3d(1, 1, 1)' }
            ];
        case 'slide-up':
            return [
                { opacity: 0, transform: 'translate3d(0, 26px, 0)' },
                { opacity: 1, transform: 'translate3d(0, 0, 0)' }
            ];
        case 'slide-down':
            return [
                { opacity: 0, transform: 'translate3d(0, -26px, 0)' },
                { opacity: 1, transform: 'translate3d(0, 0, 0)' }
            ];
        case 'slide-left':
            return [
                { opacity: 0, transform: 'translate3d(32px, 0, 0)' },
                { opacity: 1, transform: 'translate3d(0, 0, 0)' }
            ];
        case 'slide-right':
            return [
                { opacity: 0, transform: 'translate3d(-32px, 0, 0)' },
                { opacity: 1, transform: 'translate3d(0, 0, 0)' }
            ];
        case 'flip':
            return [
                { opacity: 0, transform: 'perspective(520px) rotateX(-72deg) scale3d(0.92, 0.92, 1)' },
                { opacity: 1, transform: 'perspective(520px) rotateX(0deg) scale3d(1, 1, 1)' }
            ];
        default:
            return null;
    }
}

function exitKeyframes(mode) {
    switch (mode) {
        case 'fade':
            return [{ opacity: 1 }, { opacity: 0 }];
        case 'pop':
            return [
                { opacity: 1, transform: 'scale3d(1, 1, 1)' },
                { opacity: 0, transform: 'scale3d(0.72, 0.72, 1)' }
            ];
        case 'slide-up':
            return [
                { opacity: 1, transform: 'translate3d(0, 0, 0)' },
                { opacity: 0, transform: 'translate3d(0, -26px, 0)' }
            ];
        case 'slide-down':
            return [
                { opacity: 1, transform: 'translate3d(0, 0, 0)' },
                { opacity: 0, transform: 'translate3d(0, 26px, 0)' }
            ];
        case 'slide-left':
            return [
                { opacity: 1, transform: 'translate3d(0, 0, 0)' },
                { opacity: 0, transform: 'translate3d(-32px, 0, 0)' }
            ];
        case 'slide-right':
            return [
                { opacity: 1, transform: 'translate3d(0, 0, 0)' },
                { opacity: 0, transform: 'translate3d(32px, 0, 0)' }
            ];
        case 'flip':
            return [
                { opacity: 1, transform: 'perspective(520px) rotateX(0deg) scale3d(1, 1, 1)' },
                { opacity: 0, transform: 'perspective(520px) rotateX(72deg) scale3d(0.92, 0.92, 1)' }
            ];
        default:
            return null;
    }
}

function runAnim(el, keyframes, opts, state) {
    if (!el || !keyframes || typeof el.animate !== 'function') return null;
    try {
        const anim = el.animate(keyframes, opts);
        state.animations.add(anim);
        const drop = () => state.animations.delete(anim);
        anim.addEventListener?.('finish', drop, { once: true });
        anim.addEventListener?.('cancel', drop, { once: true });
        return anim;
    } catch {
        return null;
    }
}

export function cleanupBadgeTransitions(host) {
    if (!host) return;
    host._badgePrevSnapshot = null;
    const state = host._badgeTransState;
    if (state) {
        for (const anim of state.animations) {
            try { anim.cancel(); } catch {}
        }
        state.animations.clear();
        for (const t of state.timers) clearTimeout(t);
        state.timers.clear();
        if (state.exitLayer) {
            state.exitLayer.remove();
            state.exitLayer = null;
        }
        host._badgeTransState = null;
    }
    if (typeof host.querySelectorAll === 'function') {
        host.querySelectorAll(':scope > .sp-badge-exit-layer').forEach(n => n.remove());
    }
}

/**
 * Snapshots currently mounted badge items in `host` BEFORE `host.replaceChildren()`
 * so enter, exit, and FLIP reflow transitions know every item's exact previous rect & DOM visual.
 * Zero-cost no-op when transitions are disabled or animations are suppressed.
 */
export function captureBadgeSnapshot(host, rawTransitionCfg) {
    if (!host) return;
    const cfg = normalizeBadgeTransition(rawTransitionCfg);
    if (!cfg.enabled || isSuppressed()) {
        host._badgePrevSnapshot = null;
        return;
    }
    const existingItems = host.querySelectorAll?.('.sp-saved-badge .sp-image-group-item[data-group-entry-id]');
    const map = new Map();
    if (existingItems && existingItems.length) {
        const { hostRect, scaleX, scaleY } = measureScale(host);
        for (const card of existingItems) {
            const id = card.dataset.groupEntryId;
            if (!id || map.has(id)) continue;
            const rect = measureCardInHost(card, hostRect, scaleX, scaleY);
            const clone = card.cloneNode(true);
            clone.classList.add('sp-badge-exit-ghost');
            clone.style.animation = 'none';
            clone.style.transition = 'none';
            clone.style.pointerEvents = 'none';
            // Strip any live border canvases/observers on static ghost clone
            clone.querySelectorAll('.sp-border-layer').forEach(b => { b.style.animation = 'none'; });
            map.set(id, { id, rect, clone });
        }
    }
    host._badgePrevSnapshot = {
        items: map,
        hadMounted: Boolean(host.querySelector?.('.sp-saved-badge'))
    };
}

/**
 * Applies GPU-composited Enter, Exit, and FLIP Reflow transitions to a rendered Display Badge.
 * Returns `{ hasExiting }` so callers know whether an exit overlay is actively animating out.
 */
export function applyBadgeTransitions(host, badgeNode, rawTransitionCfg) {
    if (!host) return { hasExiting: false };
    const prevSnap = host._badgePrevSnapshot || null;
    host._badgePrevSnapshot = null;

    cleanupBadgeTransitions(host);

    const cfg = normalizeBadgeTransition(rawTransitionCfg);
    if (!cfg.enabled || isSuppressed()) {
        return { hasExiting: false };
    }

    const state = { animations: new Set(), timers: new Set(), exitLayer: null };
    host._badgeTransState = state;

    const easing = badgeTransitionCssEasing(cfg.easing);
    const enterKf = enterKeyframes(cfg.enter);
    const exitMode = resolveBadgeExitMode(cfg);
    const exitKf = exitKeyframes(exitMode);

    const nextCards = badgeNode
        ? [...badgeNode.querySelectorAll('.sp-image-group-item[data-group-entry-id]')]
        : [];
    const { hostRect, scaleX, scaleY } = measureScale(host);
    const nextIds = new Set();

    // Case 1: Initial mount (no previous badge mounted in this host)
    if (!prevSnap || !prevSnap.hadMounted) {
        if (cfg.animateOnLoad && enterKf && nextCards.length) {
            nextCards.forEach((card, idx) => {
                runAnim(card, enterKf, {
                    duration: cfg.durationMs,
                    delay: idx * cfg.staggerMs,
                    easing,
                    fill: 'backwards'
                }, state);
            });
        }
        return { hasExiting: false };
    }

    // Case 2: Live update diff (Enter + FLIP Reflow + Exit)
    const prevMap = prevSnap.items;
    let enterIndex = 0;
    for (const card of nextCards) {
        const id = card.dataset.groupEntryId;
        if (!id) continue;
        nextIds.add(id);
        const prev = prevMap.get(id);
        if (!prev) {
            // Entering badge
            if (enterKf) {
                runAnim(card, enterKf, {
                    duration: cfg.durationMs,
                    delay: enterIndex * cfg.staggerMs,
                    easing,
                    fill: 'backwards'
                }, state);
                enterIndex++;
            }
        } else if (cfg.reflow) {
            // Staying badge — smooth GPU FLIP position + scale glide if its box moved or resized (e.g. Fit & Fill column changes)
            const nextRect = measureCardInHost(card, hostRect, scaleX, scaleY);
            const dx = prev.rect.left - nextRect.left;
            const dy = prev.rect.top - nextRect.top;
            const sx = nextRect.width > 1 && prev.rect.width > 1 ? prev.rect.width / nextRect.width : 1;
            const sy = nextRect.height > 1 && prev.rect.height > 1 ? prev.rect.height / nextRect.height : 1;
            const moved = Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5;
            const resized = Math.abs(sx - 1) > 0.02 || Math.abs(sy - 1) > 0.02;
            if (moved || resized) {
                const prevOrigin = card.style.transformOrigin;
                if (resized) card.style.transformOrigin = '0 0';
                const fromTransform = resized
                    ? `translate3d(${dx}px, ${dy}px, 0) scale3d(${sx.toFixed(4)}, ${sy.toFixed(4)}, 1)`
                    : `translate3d(${dx}px, ${dy}px, 0)`;
                const anim = runAnim(card, [
                    { transform: fromTransform },
                    { transform: 'translate3d(0, 0, 0) scale3d(1, 1, 1)' }
                ], {
                    duration: cfg.durationMs,
                    easing,
                    fill: 'none'
                }, state);
                if (resized && anim) {
                    const restoreOrigin = () => { card.style.transformOrigin = prevOrigin; };
                    anim.addEventListener?.('finish', restoreOrigin, { once: true });
                    anim.addEventListener?.('cancel', restoreOrigin, { once: true });
                } else if (resized) {
                    card.style.transformOrigin = prevOrigin;
                }
            }
        }
    }

    // Exiting badges — mount ghost clones at exact old coordinates & animate out
    const exiting = [];
    for (const [id, prev] of prevMap.entries()) {
        if (!nextIds.has(id)) exiting.push(prev);
    }

    if (exiting.length && exitKf) {
        if (getComputedStyle(host).position === 'static') {
            host.style.position = 'relative';
        }
        const layer = document.createElement('div');
        layer.className = 'sp-badge-exit-layer';
        layer.setAttribute('aria-hidden', 'true');
        Object.assign(layer.style, {
            position: 'absolute',
            inset: '0',
            pointerEvents: 'none',
            overflow: 'visible',
            zIndex: '20'
        });
        host.appendChild(layer);
        state.exitLayer = layer;

        let remaining = exiting.length;
        const finishOne = (clone) => {
            clone.style.willChange = '';
            if (clone.parentNode) clone.remove();
            remaining--;
            if (remaining <= 0 && layer.parentNode) {
                layer.remove();
                if (state.exitLayer === layer) state.exitLayer = null;
            }
        };

        exiting.forEach((item, idx) => {
            const { clone, rect } = item;
            Object.assign(clone.style, {
                position: 'absolute',
                left: `${rect.left}px`,
                top: `${rect.top}px`,
                width: `${rect.width}px`,
                height: `${rect.height}px`,
                margin: '0',
                boxSizing: 'border-box',
                willChange: 'transform, opacity'
            });
            layer.appendChild(clone);
            const delay = idx * cfg.staggerMs;
            const anim = runAnim(clone, exitKf, {
                duration: cfg.exitDurationMs,
                delay,
                easing,
                fill: 'forwards'
            }, state);
            if (anim) {
                anim.addEventListener?.('finish', () => finishOne(clone), { once: true });
            }
            // Guaranteed cleanup fallback if tab pauses or WAAPI is unavailable
            const timer = setTimeout(() => {
                state.timers.delete(timer);
                finishOne(clone);
            }, cfg.exitDurationMs + delay + 90);
            state.timers.add(timer);
        });
        return { hasExiting: true };
    }

    return { hasExiting: false };
}
