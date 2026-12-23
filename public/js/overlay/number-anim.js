import {
    normalizeNumberAnim,
    parseFormattedNumber,
    formatAnimatedNumber,
    evaluateNumberEasing,
    resolveNumberDurationMs
} from '../../../shared/number-anim.cjs';

let stylesInjected = false;

function ensureNumberAnimStyles() {
    if (stylesInjected || typeof document === 'undefined') return;
    if (document.getElementById('sp-number-anim-styles')) {
        stylesInjected = true;
        return;
    }
    const style = document.createElement('style');
    style.id = 'sp-number-anim-styles';
    style.textContent = `
.sp-num-anim {
    display: inline-flex;
    align-items: baseline;
    justify-content: inherit;
    font-variant-numeric: tabular-nums;
    white-space: pre;
    max-width: 100%;
    transition: color 220ms ease, text-shadow 260ms ease, transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
    will-change: transform;
}
.sp-num-prefix,
.sp-num-suffix {
    display: inline;
    white-space: pre;
}
.sp-num-digits {
    display: inline-flex;
    align-items: baseline;
    font-variant-numeric: tabular-nums;
}
.sp-num-slot {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    height: 1.16em;
    line-height: 1.16em;
    perspective: 420px;
}
.sp-num-slot.is-sep {
    overflow: visible;
}
.sp-num-cur,
.sp-num-prev {
    display: inline-block;
    will-change: transform, opacity;
}
.sp-num-prev {
    position: absolute;
    inset: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
}
.sp-num-anim.is-flash {
    color: var(--sp-num-flash-color, currentColor) !important;
    text-shadow: 0 0 14px color-mix(in srgb, var(--sp-num-flash-color, #22c55e) 72%, transparent);
}
.sp-num-anim.is-pulse {
    animation: sp-num-scale-pulse 420ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
@keyframes sp-num-scale-pulse {
    0% { transform: scale(1); }
    32% { transform: scale(1.09); }
    100% { transform: scale(1); }
}
@keyframes sp-num-roll-up-in {
    from { transform: translate3d(0, 108%, 0); opacity: 0.15; }
    to { transform: translate3d(0, 0, 0); opacity: 1; }
}
@keyframes sp-num-roll-up-out {
    from { transform: translate3d(0, 0, 0); opacity: 1; }
    to { transform: translate3d(0, -108%, 0); opacity: 0; }
}
@keyframes sp-num-roll-down-in {
    from { transform: translate3d(0, -108%, 0); opacity: 0.15; }
    to { transform: translate3d(0, 0, 0); opacity: 1; }
}
@keyframes sp-num-roll-down-out {
    from { transform: translate3d(0, 0, 0); opacity: 1; }
    to { transform: translate3d(0, 108%, 0); opacity: 0; }
}
@keyframes sp-num-flip-up-in {
    from { transform: rotateX(88deg); opacity: 0.12; }
    to { transform: rotateX(0deg); opacity: 1; }
}
@keyframes sp-num-flip-up-out {
    from { transform: rotateX(0deg); opacity: 1; }
    to { transform: rotateX(-88deg); opacity: 0; }
}
@keyframes sp-num-flip-down-in {
    from { transform: rotateX(-88deg); opacity: 0.12; }
    to { transform: rotateX(0deg); opacity: 1; }
}
@keyframes sp-num-flip-down-out {
    from { transform: rotateX(0deg); opacity: 1; }
    to { transform: rotateX(88deg); opacity: 0; }
}
@keyframes sp-num-pop-in {
    0% { transform: scale(1.38); opacity: 0.25; }
    62% { transform: scale(0.93); opacity: 1; }
    100% { transform: scale(1); opacity: 1; }
}
@keyframes sp-num-fade-in {
    from { opacity: 0; }
    to { opacity: 1; }
}
@keyframes sp-num-fade-out {
    from { opacity: 1; }
    to { opacity: 0; }
}
html.sp-fx-paused .sp-num-anim,
html.sp-fx-paused .sp-num-cur,
html.sp-fx-paused .sp-num-prev {
    animation: none !important;
    transition: none !important;
}
@media (prefers-reduced-motion: reduce) {
    .sp-num-anim,
    .sp-num-cur,
    .sp-num-prev {
        animation: none !important;
        transition: none !important;
    }
}`;
    document.head.appendChild(style);
    stylesInjected = true;
}

function isAnimationSuppressed() {
    if (typeof document === 'undefined') return true;
    if (document.hidden) return true;
    if (document.documentElement?.classList?.contains('sp-fx-paused')) return true;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return true;
    return false;
}

function resolveDirection(cfgDir, fromVal, toVal) {
    if (cfgDir === 'up' || cfgDir === 'down') return cfgDir;
    return toVal >= fromVal ? 'up' : 'down';
}

function cancelStateTimers(state) {
    if (!state) return;
    if (state.rafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(state.rafId);
        state.rafId = 0;
    }
    if (state.flashTimer) {
        clearTimeout(state.flashTimer);
        state.flashTimer = 0;
    }
    if (state.pulseTimer) {
        clearTimeout(state.pulseTimer);
        state.pulseTimer = 0;
    }
    if (state.prevCleanupTimer) {
        clearTimeout(state.prevCleanupTimer);
        state.prevCleanupTimer = 0;
    }
}

export function cleanupNumberAnimation(host) {
    if (!host) return;
    const state = host._numAnimState;
    if (state) {
        cancelStateTimers(state);
        if (state.historyMap && state.historyKey) {
            state.historyMap.set(state.historyKey, {
                text: state.lastTargetText,
                value: state.currentValue,
                renderedNumberText: state.lastRenderedDigits
            });
        }
        host._numAnimState = null;
    }
    if (host._numAnimWrap) {
        host._numAnimWrap.remove();
        host._numAnimWrap = null;
    }
    if (typeof host.querySelectorAll === 'function') {
        host.querySelectorAll('[data-sp-num-anim="1"]').forEach(child => {
            if (child !== host && child._numAnimState) cleanupNumberAnimation(child);
        });
    }
}

function ensureDomStructure(host) {
    let wrap = host._numAnimWrap;
    if (!wrap || wrap.parentNode !== host) {
        // Remove any previous plain text nodes/children cleanly while preserving overlay border layers
        for (const child of [...host.childNodes]) {
            if (child.nodeType === 1 && (
                child.classList.contains('sp-border-layer')
                || child.classList.contains('sp-fx-canvas')
                || child.classList.contains('sp-ht-wrap')
            )) continue;
            child.remove();
        }
        host._textNode = null;
        wrap = document.createElement('span');
        wrap.className = 'sp-num-anim';
        const prefixEl = document.createElement('span');
        prefixEl.className = 'sp-num-prefix';
        const digitsEl = document.createElement('span');
        digitsEl.className = 'sp-num-digits';
        const suffixEl = document.createElement('span');
        suffixEl.className = 'sp-num-suffix';
        wrap.append(prefixEl, digitsEl, suffixEl);
        wrap._prefixEl = prefixEl;
        wrap._digitsEl = digitsEl;
        wrap._suffixEl = suffixEl;
        host.insertBefore(wrap, host.firstChild);
        host._numAnimWrap = wrap;
    }
    return wrap;
}

function triggerFlash(wrap, state, cfg, isUp) {
    if (state.flashTimer) {
        clearTimeout(state.flashTimer);
        state.flashTimer = 0;
    }
    if (state.pulseTimer) {
        clearTimeout(state.pulseTimer);
        state.pulseTimer = 0;
    }
    wrap.classList.remove('is-flash', 'is-pulse');
    if (!cfg.flashOnChange && !cfg.scalePulse) return;

    // Force single reflow only when re-triggering CSS keyframe
    if (cfg.scalePulse) void wrap.offsetWidth;

    if (cfg.flashOnChange) {
        const flashColor = isUp ? cfg.flashColor : cfg.flashDownColor;
        if (flashColor && flashColor !== 'transparent') {
            wrap.style.setProperty('--sp-num-flash-color', flashColor);
            wrap.classList.add('is-flash');
            const holdMs = Math.max(380, Math.min(1800, Math.round((cfg.durationMs || 900) * 0.85)));
            state.flashTimer = setTimeout(() => {
                state.flashTimer = 0;
                wrap.classList.remove('is-flash');
            }, holdMs);
        }
    }
    if (cfg.scalePulse) {
        wrap.classList.add('is-pulse');
        state.pulseTimer = setTimeout(() => {
            state.pulseTimer = 0;
            wrap.classList.remove('is-pulse');
        }, 450);
    }
}

function renderStaticText(wrap, formatted) {
    if (wrap._prefixEl.textContent !== formatted.prefix) wrap._prefixEl.textContent = formatted.prefix;
    if (wrap._suffixEl.textContent !== formatted.suffix) wrap._suffixEl.textContent = formatted.suffix;
    const digitsEl = wrap._digitsEl;
    if (digitsEl._isSlotMode) {
        digitsEl.replaceChildren();
        digitsEl._isSlotMode = false;
    }
    if (digitsEl.textContent !== formatted.numberText) digitsEl.textContent = formatted.numberText;
}

function isDigitChar(ch) {
    return ch >= '0' && ch <= '9';
}

function renderSlotDigits(wrap, nextDigits, prevDigits, mode, dir, slotDurMs, animateAll = false, state = null) {
    const digitsEl = wrap._digitsEl;
    const nextStr = String(nextDigits || '');
    const prevStr = String(prevDigits || '');
    const sameLen = digitsEl._isSlotMode && digitsEl.children.length === nextStr.length && prevStr.length === nextStr.length;
    const durNum = Math.max(100, Math.min(15000, Math.round(slotDurMs || 380)));
    const dur = `${durNum}ms`;
    const maxStagger = Math.min(180, Math.round(durNum * 0.35));
    const ease = 'cubic-bezier(0.22, 1, 0.36, 1)';
    let maxFinishMs = 0;

    const animsFor = (delayMs) => {
        const delay = delayMs > 0 ? ` ${delayMs}ms` : '';
        if (mode === 'odometer') {
            const k = dir === 'down' ? 'down' : 'up';
            return {
                inAnim: `sp-num-roll-${k}-in ${dur} ${ease}${delay} both`,
                outAnim: `sp-num-roll-${k}-out ${dur} ${ease}${delay} both`
            };
        }
        if (mode === 'flip') {
            const k = dir === 'down' ? 'down' : 'up';
            return {
                inAnim: `sp-num-flip-${k}-in ${dur} ${ease}${delay} both`,
                outAnim: `sp-num-flip-${k}-out ${dur} ${ease}${delay} both`
            };
        }
        if (mode === 'fade') {
            return {
                inAnim: `sp-num-fade-in ${dur} ease${delay} both`,
                outAnim: `sp-num-fade-out ${dur} ease${delay} both`
            };
        }
        // pop
        return {
            inAnim: `sp-num-pop-in ${dur} ${ease}${delay} both`,
            outAnim: ''
        };
    };

    const schedulePrevCleanup = () => {
        if (!maxFinishMs) return;
        const cleanAllPrev = () => {
            if (state) state.prevCleanupTimer = 0;
            digitsEl.querySelectorAll('.sp-num-prev').forEach(n => n.remove());
        };
        if (state) {
            if (state.prevCleanupTimer) clearTimeout(state.prevCleanupTimer);
            state.prevCleanupTimer = setTimeout(cleanAllPrev, maxFinishMs + 60);
        } else {
            setTimeout(cleanAllPrev, maxFinishMs + 60);
        }
    };

    if (!sameLen) {
        digitsEl.replaceChildren();
        digitsEl._isSlotMode = true;
        // Align old string from the right so when $99 -> $100, unchanged digits stay aligned
        const offset = nextStr.length - prevStr.length;
        let changedCount = 0;
        for (let i = 0; i < nextStr.length; i++) {
            const ch = nextStr[i];
            const prevCh = i - offset >= 0 && i - offset < prevStr.length ? prevStr[i - offset] : '';
            const digit = isDigitChar(ch);
            const slot = document.createElement('span');
            slot.className = `sp-num-slot${digit ? '' : ' is-sep'}`;
            const changed = digit && (animateAll || (prevStr !== '' && ch !== prevCh));
            if (changed) {
                const stagger = Math.min(maxStagger, (nextStr.length - 1 - i) * 24);
                const { inAnim, outAnim } = animsFor(stagger);
                if (outAnim && prevCh) {
                    const prevSpan = document.createElement('span');
                    prevSpan.className = 'sp-num-prev';
                    prevSpan.setAttribute('aria-hidden', 'true');
                    prevSpan.textContent = prevCh;
                    prevSpan.style.animation = outAnim;
                    prevSpan.addEventListener('animationend', () => prevSpan.remove(), { once: true });
                    slot.appendChild(prevSpan);
                    maxFinishMs = Math.max(maxFinishMs, durNum + stagger);
                }
                const curSpan = document.createElement('span');
                curSpan.className = 'sp-num-cur';
                curSpan.textContent = ch;
                curSpan.style.animation = inAnim;
                slot.appendChild(curSpan);
                changedCount++;
            } else {
                const curSpan = document.createElement('span');
                curSpan.className = 'sp-num-cur';
                curSpan.textContent = ch;
                slot.appendChild(curSpan);
            }
            digitsEl.appendChild(slot);
        }
        schedulePrevCleanup();
        return changedCount;
    }

    const slots = digitsEl.children;
    let changedCount = 0;
    for (let i = 0; i < nextStr.length; i++) {
        const ch = nextStr[i];
        const prevCh = prevStr[i];
        if (!animateAll && ch === prevCh) continue;
        const slot = slots[i];
        if (!slot) continue;
        const digit = isDigitChar(ch);
        slot.className = `sp-num-slot${digit ? '' : ' is-sep'}`;
        slot.replaceChildren();
        if (!digit) {
            const curSpan = document.createElement('span');
            curSpan.className = 'sp-num-cur';
            curSpan.textContent = ch;
            slot.appendChild(curSpan);
            continue;
        }
        const stagger = Math.min(maxStagger, (nextStr.length - 1 - i) * 24);
        const { inAnim, outAnim } = animsFor(stagger);
        if (outAnim && prevCh) {
            const prevSpan = document.createElement('span');
            prevSpan.className = 'sp-num-prev';
            prevSpan.setAttribute('aria-hidden', 'true');
            prevSpan.textContent = prevCh;
            prevSpan.style.animation = outAnim;
            prevSpan.addEventListener('animationend', () => prevSpan.remove(), { once: true });
            slot.appendChild(prevSpan);
            maxFinishMs = Math.max(maxFinishMs, durNum + stagger);
        }
        const curSpan = document.createElement('span');
        curSpan.className = 'sp-num-cur';
        curSpan.textContent = ch;
        curSpan.style.animation = inAnim;
        slot.appendChild(curSpan);
        changedCount++;
    }
    schedulePrevCleanup();
    return changedCount;
}

/**
 * Animates a numeric value inside `host` using the shared number animation engine.
 *
 * Options:
 * - historyMap: optional persistent Map stored on an outer display host (survives Display Library DOM rebuilds)
 * - key: logical slot key inside historyMap
 * - forceFromValue: optional explicit start number (used by inspector "Test +$25" preview buttons)
 */
export function applyNumberAnimation(host, rawText, rawCfg, options = {}) {
    if (!host) return false;
    ensureNumberAnimStyles();

    const cfg = normalizeNumberAnim(rawCfg);
    const text = String(rawText ?? '');
    const parsed = parseFormattedNumber(text);

    host.dataset.spNumAnim = '1';
    host._rawText = text;

    // Non-numeric text: render cleanly without crashing or stripping content
    if (!parsed.hasNumber) {
        cancelStateTimers(host._numAnimState);
        const wrap = ensureDomStructure(host);
        renderStaticText(wrap, { prefix: '', numberText: text, suffix: '' });
        return false;
    }

    const historyMap = options.historyMap instanceof Map ? options.historyMap : null;
    const historyKey = options.key ? String(options.key) : '';
    const prevHistory = historyMap && historyKey ? historyMap.get(historyKey) : null;

    let state = host._numAnimState;
    const isFirstMount = !state && !prevHistory;
    if (!state) {
        state = {
            rafId: 0,
            flashTimer: 0,
            pulseTimer: 0,
            currentValue: prevHistory && Number.isFinite(prevHistory.value) ? prevHistory.value : parsed.value,
            targetValue: parsed.value,
            lastTargetText: prevHistory ? prevHistory.text : '',
            lastRenderedDigits: prevHistory ? prevHistory.renderedNumberText : '',
            historyMap,
            historyKey
        };
        host._numAnimState = state;
    } else {
        state.historyMap = historyMap;
        state.historyKey = historyKey;
    }

    const wrap = ensureDomStructure(host);
    const targetValue = parsed.value;
    const targetFormatted = formatAnimatedNumber(targetValue, parsed, cfg);

    // If an explicit forceFromValue is passed (e.g. Live Test button), start from there
    const hasExplicitFrom = options.forceFromValue !== undefined && Number.isFinite(Number(options.forceFromValue));
    let fromValue = hasExplicitFrom ? Number(options.forceFromValue) : state.currentValue;

    // If text/value did not change and we already rendered this exact formatted string, do zero work
    const configSig = `${cfg.mode}|${cfg.decimals}|${cfg.thousandsSep}|${cfg.direction}`;
    if (!hasExplicitFrom && !isFirstMount && state.targetValue === targetValue && state.lastTargetText === targetFormatted.full && state.lastConfigSig === configSig) {
        if (historyMap && historyKey) {
            historyMap.set(historyKey, { text: targetFormatted.full, value: state.currentValue, renderedNumberText: state.lastRenderedDigits });
        }
        return true;
    }
    state.lastConfigSig = configSig;

    // Initial load behavior: show immediately unless animateOnLoad is enabled (or explicit test trigger)
    if (isFirstMount && !hasExplicitFrom) {
        if (!cfg.animateOnLoad || targetValue === 0 || isAnimationSuppressed()) {
            cancelStateTimers(state);
            state.currentValue = targetValue;
            state.targetValue = targetValue;
            state.lastTargetText = targetFormatted.full;
            state.lastRenderedDigits = targetFormatted.numberText;
            if (cfg.mode === 'odometer' || cfg.mode === 'flip' || cfg.mode === 'pop' || cfg.mode === 'fade') {
                wrap._prefixEl.textContent = targetFormatted.prefix;
                wrap._suffixEl.textContent = targetFormatted.suffix;
                renderSlotDigits(wrap, targetFormatted.numberText, '', cfg.mode, 'up', 0, false, state);
            } else {
                renderStaticText(wrap, targetFormatted);
            }
            if (historyMap && historyKey) {
                historyMap.set(historyKey, { text: targetFormatted.full, value: targetValue, renderedNumberText: targetFormatted.numberText });
            }
            return true;
        }
        fromValue = 0;
    }

    // If suppressed (hidden tab, sp-fx-paused, prefers-reduced-motion) or value unchanged: snap cleanly
    if (isAnimationSuppressed() || (!hasExplicitFrom && fromValue === targetValue)) {
        cancelStateTimers(state);
        state.currentValue = targetValue;
        state.targetValue = targetValue;
        state.lastTargetText = targetFormatted.full;
        state.lastRenderedDigits = targetFormatted.numberText;
        if (cfg.mode === 'odometer' || cfg.mode === 'flip' || cfg.mode === 'pop' || cfg.mode === 'fade') {
            wrap._prefixEl.textContent = targetFormatted.prefix;
            wrap._suffixEl.textContent = targetFormatted.suffix;
            renderSlotDigits(wrap, targetFormatted.numberText, '', cfg.mode, 'up', 0, false, state);
        } else {
            renderStaticText(wrap, targetFormatted);
        }
        if (historyMap && historyKey) {
            historyMap.set(historyKey, { text: targetFormatted.full, value: targetValue, renderedNumberText: targetFormatted.numberText });
        }
        return true;
    }

    cancelStateTimers(state);
    state.targetValue = targetValue;
    state.lastTargetText = targetFormatted.full;

    const isUp = targetValue >= fromValue;
    const dir = resolveDirection(cfg.direction, fromValue, targetValue);
    const totalDurationMs = resolveNumberDurationMs(cfg, fromValue, targetValue);

    const persistHistory = () => {
        if (historyMap && historyKey) {
            historyMap.set(historyKey, {
                text: targetFormatted.full,
                value: state.currentValue,
                renderedNumberText: state.lastRenderedDigits
            });
        }
    };

    // Trigger flash + scale pulse on live value change
    triggerFlash(wrap, state, cfg, isUp);

    // ------------------------------------------------------------
    // MODE 1: Smooth Count-Up (RAF eased numeric tick)
    // ------------------------------------------------------------
    if (cfg.mode === 'count') {
        const startTime = performance.now();
        const step = (now) => {
            if (!host.isConnected || isAnimationSuppressed()) {
                state.rafId = 0;
                state.currentValue = targetValue;
                state.lastRenderedDigits = targetFormatted.numberText;
                renderStaticText(wrap, targetFormatted);
                persistHistory();
                return;
            }
            const rawT = Math.min(1, (now - startTime) / totalDurationMs);
            const eased = evaluateNumberEasing(cfg.easing, rawT);
            const val = rawT >= 1 ? targetValue : fromValue + (targetValue - fromValue) * eased;
            state.currentValue = val;
            const formatted = rawT >= 1 ? targetFormatted : formatAnimatedNumber(val, parsed, cfg);
            state.lastRenderedDigits = formatted.numberText;
            renderStaticText(wrap, formatted);
            persistHistory();
            if (rawT < 1) {
                state.rafId = requestAnimationFrame(step);
            } else {
                state.rafId = 0;
            }
        };
        state.rafId = requestAnimationFrame(step);
        return true;
    }

    // ------------------------------------------------------------
    // MODE 2: Scramble / Slot-Spin Settle (Marathon Milestone Style)
    // ------------------------------------------------------------
    if (cfg.mode === 'scramble') {
        const startTime = performance.now();
        const targetDigits = targetFormatted.numberText;
        const digitIndices = [];
        for (let i = 0; i < targetDigits.length; i++) {
            if (isDigitChar(targetDigits[i])) digitIndices.push(i);
        }
        let lastFrameAt = 0;
        const frameIntervalMs = 34; // ~30fps crisp mechanical spin without excessive DOM churn
        const step = (now) => {
            if (!host.isConnected || isAnimationSuppressed()) {
                state.rafId = 0;
                state.currentValue = targetValue;
                state.lastRenderedDigits = targetDigits;
                renderStaticText(wrap, targetFormatted);
                persistHistory();
                return;
            }
            const rawT = Math.min(1, (now - startTime) / totalDurationMs);
            if (rawT >= 1) {
                state.rafId = 0;
                state.currentValue = targetValue;
                state.lastRenderedDigits = targetDigits;
                wrap._prefixEl.textContent = targetFormatted.prefix;
                wrap._suffixEl.textContent = targetFormatted.suffix;
                renderSlotDigits(wrap, targetDigits, '', 'pop', dir, 260, true);
                persistHistory();
                return;
            }
            if (now - lastFrameAt >= frameIntervalMs) {
                lastFrameAt = now;
                const lockedCount = Math.floor(evaluateNumberEasing(cfg.easing, rawT) * digitIndices.length);
                const chars = targetDigits.split('');
                for (let d = lockedCount; d < digitIndices.length; d++) {
                    const idx = digitIndices[d];
                    chars[idx] = String(Math.floor(Math.random() * 10));
                }
                const frameStr = chars.join('');
                state.currentValue = fromValue + (targetValue - fromValue) * rawT;
                state.lastRenderedDigits = frameStr;
                renderStaticText(wrap, {
                    prefix: targetFormatted.prefix,
                    numberText: frameStr,
                    suffix: targetFormatted.suffix
                });
                persistHistory();
            }
            state.rafId = requestAnimationFrame(step);
        };
        state.rafId = requestAnimationFrame(step);
        return true;
    }

    // ------------------------------------------------------------
    // MODES 3, 4, 5, 6: Odometer / 3D Split-Flap Flip / Pop / Fade
    // ------------------------------------------------------------
    // Honor the full totalDurationMs cleanly across both single-step bumps and multi-step count-up rolls.
    const fromFormatted = formatAnimatedNumber(fromValue, parsed, cfg);
    const prevDigitsSeed = state.lastRenderedDigits || fromFormatted.numberText;
    wrap._prefixEl.textContent = targetFormatted.prefix;
    wrap._suffixEl.textContent = targetFormatted.suffix;

    const delta = Math.abs(targetValue - fromValue);
    const effectiveDecimals = cfg.decimals && cfg.decimals !== 'auto'
        ? Math.max(0, Math.min(3, Number(cfg.decimals) || 0))
        : (parsed?.decimals ?? 0);
    const maxMeaningfulSteps = effectiveDecimals > 0 ? 32 : Math.max(1, Math.min(32, Math.round(delta)));
    const targetStepCadenceMs = 175;
    const desiredSteps = delta <= 1 || totalDurationMs <= 360
        ? 1
        : Math.min(maxMeaningfulSteps, Math.max(2, Math.round(totalDurationMs / targetStepCadenceMs)));

    if (desiredSteps <= 1) {
        if (!wrap._digitsEl._isSlotMode) {
            renderSlotDigits(wrap, prevDigitsSeed, '', cfg.mode, dir, 0, false, state);
        }
        const runSingleRoll = () => {
            state.rafId = 0;
            renderSlotDigits(wrap, targetFormatted.numberText, prevDigitsSeed, cfg.mode, dir, totalDurationMs, false, state);
            state.currentValue = targetValue;
            state.lastRenderedDigits = targetFormatted.numberText;
            persistHistory();
        };
        if (!host.isConnected && typeof requestAnimationFrame === 'function') {
            state.rafId = requestAnimationFrame(runSingleRoll);
        } else {
            runSingleRoll();
        }
        return true;
    }

    // Multi-step progressive slot roll spread evenly across the full totalDurationMs.
    // Reserve the final roll's duration so the last digit settles right as totalDurationMs completes.
    if (!wrap._digitsEl._isSlotMode) {
        renderSlotDigits(wrap, prevDigitsSeed, '', cfg.mode, dir, 0, false, state);
    }
    const startTime = performance.now();
    const stepInterval = totalDurationMs / desiredSteps;
    const finalRollMs = Math.max(140, Math.min(Math.round(totalDurationMs * 0.42), Math.round(stepInterval * 1.25)));
    const scheduleSpanMs = Math.max(1, totalDurationMs - finalRollMs);
    let lastStepIndex = 0;
    let currentDigits = prevDigitsSeed;

    const tick = (now) => {
        if (!host.isConnected || isAnimationSuppressed()) {
            state.rafId = 0;
            state.currentValue = targetValue;
            state.lastRenderedDigits = targetFormatted.numberText;
            renderSlotDigits(wrap, targetFormatted.numberText, '', cfg.mode, dir, 0, false, state);
            persistHistory();
            return;
        }
        const elapsed = Math.max(0, now - startTime);
        const rawProgress = Math.min(1, elapsed / scheduleSpanMs);
        // Step 1 kicks off near t=0 after first frame so motion starts immediately, and step desiredSteps lands at scheduleSpanMs.
        const stepIdx = rawProgress >= 1
            ? desiredSteps
            : Math.min(desiredSteps - 1, Math.max(1, Math.ceil(rawProgress * desiredSteps)));
        if (stepIdx !== lastStepIndex) {
            lastStepIndex = stepIdx;
            const rawT = stepIdx / desiredSteps;
            const eased = evaluateNumberEasing(cfg.easing, rawT);
            const val = stepIdx >= desiredSteps ? targetValue : fromValue + (targetValue - fromValue) * eased;
            const formatted = stepIdx >= desiredSteps ? targetFormatted : formatAnimatedNumber(val, parsed, cfg);
            if (formatted.numberText !== currentDigits) {
                wrap._prefixEl.textContent = formatted.prefix;
                wrap._suffixEl.textContent = formatted.suffix;
                const slotMs = stepIdx >= desiredSteps
                    ? finalRollMs
                    : Math.max(110, Math.round((scheduleSpanMs / desiredSteps) * 0.96));
                renderSlotDigits(wrap, formatted.numberText, currentDigits, cfg.mode, dir, slotMs, false, state);
                currentDigits = formatted.numberText;
            }
            state.currentValue = val;
            state.lastRenderedDigits = currentDigits;
            persistHistory();
        }
        if (stepIdx < desiredSteps) {
            state.rafId = requestAnimationFrame(tick);
        } else {
            state.rafId = 0;
        }
    };
    state.rafId = requestAnimationFrame(tick);
    return true;
}
