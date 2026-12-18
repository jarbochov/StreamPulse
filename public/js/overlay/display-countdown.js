import {
    normalizeDisplayCountdown,
    evaluateCountdownEscalation,
    formatCountdownText
} from '../../../shared/display-countdown.cjs';
import { loadGoogleFont, loadAssetFonts } from './fonts.js';
import { applyBorderEffects } from './styles.js';

let stylesInjected = false;
function ensureCountdownStyles() {
    if (stylesInjected || typeof document === 'undefined') return;
    if (document.getElementById('sp-display-countdown-styles')) { stylesInjected = true; return; }
    const style = document.createElement('style');
    style.id = 'sp-display-countdown-styles';
    style.textContent = `
.sp-display-countdown {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    container-type: size;
    user-select: none;
}
.sp-cd-vignette {
    position: absolute;
    inset: 0;
    pointer-events: none;
    opacity: 0;
    background: radial-gradient(circle at center, transparent 22%, rgba(0, 0, 0, 0.85) 100%);
    transition: opacity 0.18s linear;
    z-index: 0;
}
.sp-cd-stage {
    position: relative;
    z-index: 1;
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    will-change: transform, opacity;
    transform-origin: center center;
}
.sp-cd-card {
    position: relative;
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.12em;
    box-sizing: border-box;
    overflow: visible;
}
.sp-cd-bg-layer {
    position: absolute;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    border-radius: inherit;
    overflow: hidden;
}
.sp-cd-content {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.12em;
}
.sp-cd-title {
    font-size: 0.2em;
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    opacity: 0.86;
    line-height: 1.15;
    white-space: nowrap;
}
.sp-cd-digits {
    display: inline-flex;
    align-items: baseline;
    justify-content: center;
    line-height: 1;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}
.sp-cd-digits[hidden],
.sp-cd-title[hidden],
.sp-cd-zero-sub[hidden],
.sp-cd-progress-track[hidden] {
    display: none !important;
}
.sp-cd-char {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    height: 1.12em;
    line-height: 1.12em;
    perspective: 420px;
}
.sp-cd-char.is-sep {
    overflow: visible;
    padding: 0 0.04em;
    opacity: 0.82;
}
.sp-cd-digits[data-colon="blink"] .sp-cd-char.is-colon {
    animation: sp-cd-colon-blink 1s steps(1, end) infinite;
}
.sp-cd-digits[data-colon="pulse"] .sp-cd-char.is-colon {
    animation: sp-cd-colon-pulse 1s ease-in-out infinite;
}
@keyframes sp-cd-colon-blink {
    0%, 49.9% { opacity: 0.92; }
    50%, 100% { opacity: 0.14; }
}
@keyframes sp-cd-colon-pulse {
    0%, 100% { opacity: 0.95; }
    50% { opacity: 0.2; }
}
.sp-fx-paused .sp-cd-char.is-colon { animation-play-state: paused !important; }
.sp-cd-char.is-tenths {
    font-size: 0.58em;
    opacity: 0.88;
}
.sp-cd-char-cur,
.sp-cd-char-prev {
    display: inline-block;
    will-change: transform, opacity;
}
.sp-cd-char-prev {
    position: absolute;
    inset: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
}
.sp-cd-zero-wrap {
    display: none;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    gap: 0.16em;
    line-height: 1.05;
}
.sp-cd-zero-wrap.is-visible {
    display: inline-flex;
}
.sp-cd-zero-text {
    font-size: 0.62em;
    font-weight: 900;
    letter-spacing: 0.06em;
    white-space: nowrap;
}
.sp-cd-zero-sub {
    font-size: 0.22em;
    font-weight: 600;
    opacity: 0.85;
    letter-spacing: 0.04em;
}
.sp-cd-progress-track {
    width: 100%;
    height: 6px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.16);
    overflow: hidden;
    margin-top: 0.14em;
}
.sp-cd-progress-fill {
    height: 100%;
    width: 0%;
    border-radius: inherit;
    transition: width 0.08s linear;
}
@keyframes sp-cd-slide-down-in {
    from { transform: translate3d(0, -108%, 0); opacity: 0.15; }
    to { transform: translate3d(0, 0, 0); opacity: 1; }
}
@keyframes sp-cd-slide-down-out {
    from { transform: translate3d(0, 0, 0); opacity: 1; }
    to { transform: translate3d(0, 108%, 0); opacity: 0; }
}
@keyframes sp-cd-slide-up-in {
    from { transform: translate3d(0, 108%, 0); opacity: 0.15; }
    to { transform: translate3d(0, 0, 0); opacity: 1; }
}
@keyframes sp-cd-slide-up-out {
    from { transform: translate3d(0, 0, 0); opacity: 1; }
    to { transform: translate3d(0, -108%, 0); opacity: 0; }
}
@keyframes sp-cd-flip-in {
    from { transform: rotateX(-86deg); opacity: 0.15; }
    to { transform: rotateX(0deg); opacity: 1; }
}
@keyframes sp-cd-flip-out {
    from { transform: rotateX(0deg); opacity: 1; }
    to { transform: rotateX(86deg); opacity: 0; }
}
@keyframes sp-cd-pop-in {
    0% { transform: scale(1.32); opacity: 0.3; }
    65% { transform: scale(0.95); opacity: 1; }
    100% { transform: scale(1); opacity: 1; }
}
@keyframes sp-cd-fade-in {
    from { opacity: 0; }
    to { opacity: 1; }
}
@keyframes sp-cd-fade-out {
    from { opacity: 1; }
    to { opacity: 0; }
}
@keyframes sp-cd-motion-pulse {
    0%, 100% { transform: scale(1); }
    50% { transform: scale(1.045); }
}
@keyframes sp-cd-motion-heartbeat {
    0%, 55%, 100% { transform: scale(1); }
    14% { transform: scale(1.075); }
    24% { transform: scale(0.99); }
    34% { transform: scale(1.055); }
}
@keyframes sp-cd-motion-shake {
    0%, 100% { transform: translate3d(0, 0, 0); }
    20% { transform: translate3d(-2.5px, 1.5px, 0); }
    40% { transform: translate3d(2.5px, -1.5px, 0); }
    60% { transform: translate3d(-2px, -1px, 0); }
    80% { transform: translate3d(2px, 1px, 0); }
}
@keyframes sp-cd-zero-pop {
    0% { transform: scale(0.65); opacity: 0; }
    65% { transform: scale(1.08); opacity: 1; }
    100% { transform: scale(1); opacity: 1; }
}
@keyframes sp-cd-zero-flash {
    0%, 100% { opacity: 1; filter: brightness(1); }
    25%, 65% { opacity: 0.72; filter: brightness(1.55); }
}
@keyframes sp-cd-grad-flow {
    0% { background-position: 0% 50%; }
    50% { background-position: 100% 50%; }
    100% { background-position: 0% 50%; }
}
.sp-cd-card[data-motion="pulse"] { animation: sp-cd-motion-pulse 1s ease-in-out infinite; }
.sp-cd-card[data-motion="heartbeat"] { animation: sp-cd-motion-heartbeat 0.9s ease-in-out infinite; }
.sp-cd-card[data-motion="shake"] { animation: sp-cd-motion-shake 0.36s linear infinite; }
.sp-cd-zero-wrap[data-zero-anim="pop"].is-visible { animation: sp-cd-zero-pop 0.48s cubic-bezier(0.22, 1, 0.36, 1) both; }
.sp-cd-zero-wrap[data-zero-anim="pulse"].is-visible { animation: sp-cd-motion-pulse 1.1s ease-in-out infinite; }
.sp-cd-zero-wrap[data-zero-anim="flash"].is-visible { animation: sp-cd-zero-flash 0.8s ease-in-out infinite; }
.sp-fx-paused .sp-cd-card,
.sp-fx-paused .sp-cd-zero-wrap { animation-play-state: paused !important; }
`;
    document.head.appendChild(style);
    stylesInjected = true;
}

// Lightweight Web Audio API synthesizer (lazy, zero dependencies)
let sharedAudioCtx = null;
let audioUnlockInstalled = false;

function getAudioCtx() {
    if (typeof window === 'undefined') return null;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!sharedAudioCtx) {
        try { sharedAudioCtx = new Ctx(); } catch { return null; }
    }
    if (sharedAudioCtx.state === 'suspended') {
        try { sharedAudioCtx.resume().catch(() => {}); } catch { /* autoplay policy */ }
    }
    return sharedAudioCtx;
}

function installAudioUnlock() {
    if (audioUnlockInstalled || typeof window === 'undefined') return;
    audioUnlockInstalled = true;
    const unlock = () => {
        const ctx = getAudioCtx();
        if (ctx && ctx.state === 'running') {
            window.removeEventListener('pointerdown', unlock, true);
            window.removeEventListener('keydown', unlock, true);
        }
    };
    window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
    window.addEventListener('keydown', unlock, { capture: true, passive: true });
}

function scheduleCountdownTone(ctx, kind, volumePct) {
    if (!ctx || ctx.state !== 'running') return;
    const vol = Math.max(0.01, Math.min(1, (Number(volumePct) || 65) / 100)) * 0.35;
    const now = ctx.currentTime;

    const tone = (freq, dur, type = 'sine', startOffset = 0, endFreq = null, gainMul = 1) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now + startOffset);
        if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, now + startOffset + dur);
        gain.gain.setValueAtTime(0.0001, now + startOffset);
        gain.gain.linearRampToValueAtTime(vol * gainMul, now + startOffset + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + startOffset);
        osc.stop(now + startOffset + dur + 0.02);
    };

    if (kind === 'soft-tick') tone(740, 0.055, 'sine', 0, 480, 0.65);
    else if (kind === 'clock-tick') tone(1280, 0.032, 'triangle', 0, 620, 0.75);
    else if (kind === 'woodblock') tone(880, 0.065, 'triangle', 0, 520, 0.9);
    else if (kind === 'beep') tone(960, 0.11, 'sine', 0, null, 0.95);
    else if (kind === 'deep-pulse') tone(165, 0.16, 'sine', 0, 92, 1.1);
    else if (kind === 'chime') {
        tone(523.25, 0.38, 'sine', 0, null, 0.8);
        tone(659.25, 0.42, 'sine', 0.08, null, 0.8);
        tone(783.99, 0.55, 'sine', 0.16, null, 0.95);
    } else if (kind === 'bell') {
        tone(880, 0.75, 'sine', 0, null, 0.9);
        tone(1760, 0.55, 'sine', 0, null, 0.4);
    } else if (kind === 'fanfare') {
        tone(523.25, 0.18, 'triangle', 0, null, 0.85);
        tone(659.25, 0.18, 'triangle', 0.13, null, 0.85);
        tone(783.99, 0.22, 'triangle', 0.26, null, 0.9);
        tone(1046.5, 0.62, 'triangle', 0.4, null, 1.0);
    } else if (kind === 'pulse') {
        tone(220, 0.28, 'sawtooth', 0, 440, 0.6);
        tone(440, 0.42, 'sine', 0.18, 880, 0.85);
    }
}

export function playCountdownTone(kind, volumePct = 65) {
    if (!kind || kind === 'none' || volumePct <= 0) return;
    const ctx = getAudioCtx();
    if (!ctx) return;
    if (ctx.state === 'running') {
        scheduleCountdownTone(ctx, kind, volumePct);
    } else if (ctx.state === 'suspended') {
        ctx.resume().then(() => scheduleCountdownTone(ctx, kind, volumePct)).catch(() => {});
    }
}

function resolveTimerRemaining(timerState, nowMs) {
    if (!timerState) return null;
    if (timerState.kind && timerState.kind !== 'countdown') {
        // Stopwatch fallback: show elapsed
        let elapsedMs = Number(timerState.elapsedMs || timerState.initialMs || 0);
        if (timerState.state === 'running' && timerState.startedAt) {
            elapsedMs = Math.max(0, Number(timerState.accumulatedMs || 0) + (nowMs - Number(timerState.startedAt)));
        }
        return { remainingMs: elapsedMs, totalMs: elapsedMs, running: timerState.state === 'running', completed: false };
    }
    let remainingMs = Number(timerState.remainingMs || 0);
    if (timerState.state === 'running' && timerState.startedAt) {
        const base = Number(timerState.startingRemainingMs ?? remainingMs);
        remainingMs = Math.max(0, base - (nowMs - Number(timerState.startedAt)));
    }
    const totalMs = Math.max(0, Number(timerState.totalMs || timerState.startingRemainingMs || timerState.durationMs || remainingMs));
    const completed = timerState.state === 'completed' || (timerState.state === 'running' && remainingMs <= 0);
    return {
        remainingMs,
        totalMs,
        running: timerState.state === 'running' && remainingMs > 0,
        completed
    };
}

const ANCHOR_VECTORS = {
    'top-left': { x: -1, y: -1 },
    'top-center': { x: 0, y: -1 },
    'top-right': { x: 1, y: -1 },
    'middle-left': { x: -1, y: 0 },
    center: { x: 0, y: 0 },
    'middle-right': { x: 1, y: 0 },
    'bottom-left': { x: -1, y: 1 },
    'bottom-center': { x: 0, y: 1 },
    'bottom-right': { x: 1, y: 1 }
};

function anchorPixelOffsets(startAnchor, endAnchor, progress, easing, layoutW, layoutH, cardW, cardH, scaleRatio) {
    const startVec = ANCHOR_VECTORS[startAnchor] || ANCHOR_VECTORS.center;
    const endVec = endAnchor && ANCHOR_VECTORS[endAnchor] ? ANCHOR_VECTORS[endAnchor] : startVec;
    const t = Math.max(0, Math.min(1, progress));
    const eased = easing === 'ease-in'
        ? t * t
        : easing === 'ease-out'
            ? 1 - (1 - t) * (1 - t)
            : easing === 'ease-in-out'
                ? (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2)
                : t;
    const vx = startVec.x + (endVec.x - startVec.x) * eased;
    const vy = startVec.y + (endVec.y - startVec.y) * eased;
    const marginX = Math.round(layoutW * 0.045);
    const marginY = Math.round(layoutH * 0.055);
    const scaledW = Math.max(40, cardW) * scaleRatio;
    const scaledH = Math.max(40, cardH) * scaleRatio;
    const maxX = Math.max(0, (layoutW - scaledW) / 2 - marginX);
    const maxY = Math.max(0, (layoutH - scaledH) / 2 - marginY);
    return {
        xPx: Math.round(vx * maxX * 10) / 10,
        yPx: Math.round(vy * maxY * 10) / 10
    };
}

function buildBackgroundCss(style, stageBgColor) {
    if (stageBgColor) return stageBgColor;
    if (style.bgMode === 'transparent') return 'transparent';
    if (style.bgMode === 'image' && style.bgImageUrl) {
        return `url("${String(style.bgImageUrl).replace(/"/g, '\\"')}") center / ${style.bgImageFit === 'contain' ? 'contain' : 'cover'} no-repeat`;
    }
    if (style.bgMode === 'gradient') {
        const cols = Array.isArray(style.bgGradientColors) && style.bgGradientColors.length >= 2
            ? style.bgGradientColors
            : ['#0f172ae6', '#1e293be6'];
        if (style.bgGradientType === 'radial') {
            return `radial-gradient(circle at ${style.bgGradientPosition || 'center'}, ${cols.join(', ')})`;
        }
        return `linear-gradient(${Number(style.bgGradientAngle) || 135}deg, ${cols.join(', ')})`;
    }
    return style.bgColor || '#0f172acc';
}

function shadowCss(shadowKind, accentColor, glowIntensity) {
    const glowPx = Math.round((Number(glowIntensity) || 0) * 0.45);
    const glowPart = glowPx > 0 ? `, 0 0 ${glowPx}px ${accentColor || '#38bdf8'}` : '';
    if (shadowKind === 'none') return glowPx > 0 ? `0 0 ${glowPx}px ${accentColor || '#38bdf8'}` : 'none';
    if (shadowKind === 'subtle') return `0 4px 16px rgba(0,0,0,0.28)${glowPart}`;
    if (shadowKind === 'dramatic') return `0 18px 46px rgba(0,0,0,0.58)${glowPart}`;
    if (shadowKind === 'neon') return `0 0 ${Math.max(18, glowPx + 10)}px ${accentColor || '#38bdf8'}, 0 0 ${Math.max(36, glowPx * 2)}px ${accentColor || '#38bdf8'}66`;
    return `0 10px 30px rgba(0,0,0,0.42)${glowPart}`;
}

export function renderDisplayCountdown(host, element, status, definition) {
    ensureCountdownStyles();
    installAudioUnlock();
    const cfg = normalizeDisplayCountdown(definition?.countdown || {});
    const style = cfg.style;
    if (style.fontFamily) loadGoogleFont(style.fontFamily);
    loadAssetFonts();

    const preview = status?.countdownPreview || null;
    const isPreview = Boolean(preview);
    const boundTimerId = element?.display?.timerId || cfg.timerId || '';
    const timersMap = status?.timers || {};
    const liveTimer = boundTimerId ? timersMap[boundTimerId] : null;

    let ctx = host._spCountdownCtx;
    if (!ctx || !host.contains(ctx.root)) {
        host.innerHTML = '';
        const root = document.createElement('div');
        root.className = 'sp-variable-display sp-display-countdown';
        root.innerHTML = `
            <div class="sp-cd-vignette"></div>
            <div class="sp-cd-stage">
                <div class="sp-cd-card">
                    <div class="sp-cd-bg-layer"></div>
                    <div class="sp-cd-content">
                        <div class="sp-cd-title" hidden></div>
                        <div class="sp-cd-digits"></div>
                        <div class="sp-cd-zero-wrap">
                            <div class="sp-cd-zero-text"></div>
                            <div class="sp-cd-zero-sub" hidden></div>
                        </div>
                        <div class="sp-cd-progress-track" hidden><div class="sp-cd-progress-fill"></div></div>
                    </div>
                </div>
            </div>`;
        host.appendChild(root);
        ctx = {
            root,
            vignette: root.querySelector('.sp-cd-vignette'),
            stage: root.querySelector('.sp-cd-stage'),
            card: root.querySelector('.sp-cd-card'),
            bgLayer: root.querySelector('.sp-cd-bg-layer'),
            titleEl: root.querySelector('.sp-cd-title'),
            digitsEl: root.querySelector('.sp-cd-digits'),
            zeroWrap: root.querySelector('.sp-cd-zero-wrap'),
            zeroTextEl: root.querySelector('.sp-cd-zero-text'),
            zeroSubEl: root.querySelector('.sp-cd-zero-sub'),
            progTrack: root.querySelector('.sp-cd-progress-track'),
            progFill: root.querySelector('.sp-cd-progress-fill'),
            prevChars: '',
            lastWholeSec: null,
            zeroReachedAt: 0,
            playedZeroSound: false,
            rafId: 0,
            disposed: false
        };
        host._spCountdownCtx = ctx;
        const prevCleanup = host._spCleanup;
        host._spCleanup = () => {
            ctx.disposed = true;
            if (ctx.rafId) { cancelAnimationFrame(ctx.rafId); ctx.rafId = 0; }
            delete host._spCountdownCtx;
            if (typeof prevCleanup === 'function') prevCleanup();
        };
    }

    ctx.cfg = cfg;
    ctx.liveTimer = liveTimer;
    ctx.preview = preview;
    ctx.isPreview = isPreview;
    ctx.definition = definition;

    function updateDigits(nextText, animType, animMs) {
        if (ctx.prevChars === nextText) return;
        const oldChars = ctx.prevChars;
        const nextChars = String(nextText || '');
        const rebuildSlots = oldChars.length !== nextChars.length || !ctx.digitsEl.children.length;
        const dotIdx = nextChars.indexOf('.');

        if (rebuildSlots) {
            const dur = `${Math.max(100, Math.min(900, animMs || 340))}ms`;
            const shouldAnimateRebuild = Boolean(oldChars) && animType && animType !== 'none';
            const inAnim = !shouldAnimateRebuild ? ''
                : animType === 'slide-down' ? `sp-cd-slide-down-in ${dur} cubic-bezier(0.22,1,0.36,1) both`
                : animType === 'slide-up' ? `sp-cd-slide-up-in ${dur} cubic-bezier(0.22,1,0.36,1) both`
                : animType === 'flip' ? `sp-cd-flip-in ${dur} cubic-bezier(0.22,1,0.36,1) both`
                : animType === 'pop' ? `sp-cd-pop-in ${dur} cubic-bezier(0.22,1,0.36,1) both`
                : `sp-cd-fade-in ${dur} ease both`;
            ctx.digitsEl.innerHTML = '';
            for (let i = 0; i < nextChars.length; i++) {
                const ch = nextChars[i];
                const slot = document.createElement('span');
                const isSep = ch === ':' || ch === '.';
                const isColon = ch === ':';
                const isTenths = dotIdx >= 0 && i > dotIdx;
                slot.className = `sp-cd-char${isSep ? ' is-sep' : ''}${isColon ? ' is-colon' : ''}${isTenths ? ' is-tenths' : ''}`;
                slot.innerHTML = `<span class="sp-cd-char-cur"${inAnim && !isSep ? ` style="animation:${inAnim};"` : ''}>${ch}</span>`;
                ctx.digitsEl.appendChild(slot);
            }
            ctx.prevChars = nextChars;
            return;
        }

        const slots = ctx.digitsEl.children;
        for (let i = 0; i < nextChars.length; i++) {
            const ch = nextChars[i];
            const prevCh = oldChars[i];
            if (ch === prevCh) continue;
            const slot = slots[i];
            if (!slot) continue;
            if (animType === 'none' || ch === ':' || ch === '.') {
                slot.innerHTML = `<span class="sp-cd-char-cur">${ch}</span>`;
                continue;
            }
            const dur = `${Math.max(100, Math.min(900, animMs || 340))}ms`;
            const inAnim = animType === 'slide-down' ? `sp-cd-slide-down-in ${dur} cubic-bezier(0.22,1,0.36,1) both`
                : animType === 'slide-up' ? `sp-cd-slide-up-in ${dur} cubic-bezier(0.22,1,0.36,1) both`
                : animType === 'flip' ? `sp-cd-flip-in ${dur} cubic-bezier(0.22,1,0.36,1) both`
                : animType === 'pop' ? `sp-cd-pop-in ${dur} cubic-bezier(0.22,1,0.36,1) both`
                : `sp-cd-fade-in ${dur} ease both`;
            const outAnim = animType === 'slide-down' ? `sp-cd-slide-down-out ${dur} cubic-bezier(0.22,1,0.36,1) both`
                : animType === 'slide-up' ? `sp-cd-slide-up-out ${dur} cubic-bezier(0.22,1,0.36,1) both`
                : animType === 'flip' ? `sp-cd-flip-out ${dur} cubic-bezier(0.22,1,0.36,1) both`
                : animType === 'pop' ? ''
                : `sp-cd-fade-out ${dur} ease both`;
            slot.innerHTML = (outAnim ? `<span class="sp-cd-char-prev" style="animation:${outAnim};">${prevCh}</span>` : '')
                + `<span class="sp-cd-char-cur" style="animation:${inAnim};">${ch}</span>`;
        }
        ctx.prevChars = nextChars;
    }

    function paintFrame(nowMs) {
        if (ctx.disposed) return;
        const c = ctx.cfg;
        const st = c.style;
        let remainingMs = (c.previewDurationSec || 600) * 1000;
        let totalMs = remainingMs;
        let running = false;
        let completed = false;

        if (ctx.preview && ctx.preview.mode === 'simulate') {
            remainingMs = Math.max(0, Number(ctx.preview.remainingMs || 0));
            totalMs = Math.max(remainingMs, Number(ctx.preview.totalMs || (c.previewDurationSec || 600) * 1000));
            running = Boolean(ctx.preview.playing);
            completed = remainingMs <= 0;
        } else if (ctx.liveTimer) {
            const live = resolveTimerRemaining(ctx.liveTimer, nowMs);
            remainingMs = live.remainingMs;
            totalMs = live.totalMs || (c.previewDurationSec || 600) * 1000;
            running = live.running;
            completed = live.completed;
        } else {
            remainingMs = (c.previewDurationSec || 600) * 1000;
            totalMs = remainingMs;
            running = false;
            completed = false;
        }

        const escState = evaluateCountdownEscalation(c, remainingMs, totalMs);
        const fmt = formatCountdownText(remainingMs, c);

        // Per-stage tick sound (only while actively running, never when scrubbed statically)
        const wholeSec = Math.ceil(remainingMs / 1000);
        if (running && wholeSec > 0 && ctx.lastWholeSec !== null && wholeSec < ctx.lastWholeSec) {
            if (escState.tickSound && escState.tickSound !== 'none') {
                playCountdownTone(escState.tickSound, c.soundVolume);
            }
        }
        ctx.lastWholeSec = wholeSec;

        if (completed) {
            if (!ctx.zeroReachedAt) ctx.zeroReachedAt = nowMs;
            if (!ctx.playedZeroSound && c.zeroSound && c.zeroSound !== 'none' && (running || !ctx.isPreview)) {
                ctx.playedZeroSound = true;
                playCountdownTone(c.zeroSound, c.soundVolume);
            }
        } else {
            ctx.zeroReachedAt = 0;
            ctx.playedZeroSound = false;
        }

        // Auto-hide after zero if configured
        const elapsedZeroSec = completed && ctx.zeroReachedAt ? (nowMs - ctx.zeroReachedAt) / 1000 : 0;
        const hideAfterZero = completed && (
            c.zeroBehavior === 'fade-out'
            || (c.zeroAutoHideSec > 0 && elapsedZeroSec >= c.zeroAutoHideSec)
        );
        ctx.stage.style.opacity = hideAfterZero ? '0' : '1';
        ctx.stage.style.transition = hideAfterZero ? 'opacity 0.6s ease' : '';

        // Vignette
        ctx.vignette.style.opacity = String(Math.max(0, Math.min(1, (escState.vignetteOpacity || 0) / 100)));

        // Responsive base font size; exact scaleRatio is computed after digits/title/padding update
        // using true layout dimensions (clientWidth/clientHeight) so 100% fits the canvas cleanly
        // on 16:9, 9:16, and scaled studio previews alike without clipping.
        const layoutW = ctx.root.clientWidth || Number(element?.width) || 1280;
        const layoutH = ctx.root.clientHeight || Number(element?.height) || 720;
        const refDim = Math.max(120, Math.min(layoutW, layoutH));
        const basePx = Math.max(48, Math.round(refDim * 0.22));

        // Card visual style
        const card = ctx.card;
        const cleanFont = String(st.fontFamily || 'Inter').trim();
        card.style.fontFamily = cleanFont.includes(',') || cleanFont.startsWith("'") || cleanFont.startsWith('"')
            ? cleanFont
            : `"${cleanFont}", ui-sans-serif, system-ui, sans-serif`;
        card.style.fontWeight = st.fontWeight || '900';
        card.style.fontStyle = st.fontStyle === 'italic' ? 'italic' : 'normal';
        card.style.fontSize = `${basePx}px`;
        card.style.letterSpacing = `${st.letterSpacing ?? 0.02}em`;
        card.style.color = escState.textColor;
        const hasBorder = (Number(st.borderWidth) || 0) > 0;
        const hasSurface = st.bgMode !== 'transparent' || hasBorder;
        card.style.padding = !hasSurface ? '0' : `${Math.round((st.padding ?? 28) * 0.55)}px ${Math.round((st.padding ?? 28) * 0.85)}px`;
        card.style.borderRadius = `${st.borderRadius ?? 24}px`;
        const effBorderColor = escState.borderColor || st.borderColor;
        const standardBorder = ['solid', 'dashed', 'dotted', 'double'].includes(st.borderStyle || 'solid');
        card.style.border = hasBorder && standardBorder ? `${st.borderWidth}px ${st.borderStyle || 'solid'} ${effBorderColor}` : 'none';
        card.style.backdropFilter = st.bgMode === 'glass' && st.backdropBlur > 0 ? `blur(${st.backdropBlur}px)` : 'none';
        card.style.webkitBackdropFilter = card.style.backdropFilter;
        card.dataset.motion = completed ? 'none' : (escState.motion || 'none');

        // Apply full StreamPulse border styles (all 31 styles), border glow, and border animations (all 17 animations)
        const borderSig = JSON.stringify([hasBorder ? st.borderWidth : 0, st.borderStyle, effBorderColor, st.borderRadius, hasBorder ? st.borderGlow : null, hasBorder ? st.borderAnimation : null]);
        if (ctx.lastBorderSig !== borderSig) {
            ctx.lastBorderSig = borderSig;
            applyBorderEffects(card, {
                borderWidth: hasBorder ? st.borderWidth : 0,
                borderStyle: st.borderStyle || 'solid',
                borderColor: effBorderColor,
                borderRadius: st.borderRadius ?? 24,
                borderGlow: hasBorder ? st.borderGlow : { enabled: false },
                borderAnimation: hasBorder ? st.borderAnimation : { type: 'none' }
            }, { type: 'box' });
        }
        if (!(hasBorder && st.borderGlow?.enabled)) {
            card.style.boxShadow = !hasSurface ? 'none' : shadowCss(st.shadow, escState.accentColor, escState.glowIntensity);
        }

        // Background layer (allows brightness/contrast/saturation, image opacity, and animated gradient flow without affecting digits)
        const bgCss = buildBackgroundCss(st, escState.bgColor);
        ctx.bgLayer.style.background = bgCss;
        ctx.bgLayer.style.opacity = st.bgMode === 'image' ? String(Math.max(0, Math.min(1, (st.bgImageOpacity ?? 100) / 100))) : '1';
        if (st.bgMode === 'gradient' && st.bgGradientAnimate && !escState.bgColor) {
            ctx.bgLayer.style.backgroundSize = '240% 240%';
            ctx.bgLayer.style.animation = `sp-cd-grad-flow ${Math.max(1, Number(st.bgGradientSpeed) || 8)}s ease infinite`;
        } else {
            ctx.bgLayer.style.backgroundSize = '';
            ctx.bgLayer.style.animation = '';
        }
        const hasFilter = st.bgBrightness !== 100 || st.bgContrast !== 100 || st.bgSaturation !== 100;
        ctx.bgLayer.style.filter = hasFilter
            ? `brightness(${st.bgBrightness}%) contrast(${st.bgContrast}%) saturate(${st.bgSaturation}%)`
            : 'none';

        // Text shadow & stroke
        const textGlowPx = Math.round((escState.glowIntensity || 0) * 0.32);
        const textShadows = [];
        if (st.textShadow) textShadows.push(`0 4px ${st.textShadowBlur ?? 18}px ${st.textShadowColor || 'rgba(0,0,0,0.55)'}`);
        if (textGlowPx > 0) textShadows.push(`0 0 ${textGlowPx}px ${escState.accentColor}`);
        ctx.digitsEl.style.textShadow = textShadows.join(', ') || 'none';
        ctx.zeroTextEl.style.textShadow = ctx.digitsEl.style.textShadow;
        if (st.textStrokeWidth > 0) {
            ctx.digitsEl.style.webkitTextStroke = `${st.textStrokeWidth}px ${st.textStrokeColor || '#000000cc'}`;
            ctx.zeroTextEl.style.webkitTextStroke = ctx.digitsEl.style.webkitTextStroke;
        } else {
            ctx.digitsEl.style.webkitTextStroke = '';
            ctx.zeroTextEl.style.webkitTextStroke = '';
        }

        // Title
        const resolvedTitle = c.title || (c.showTimerTitle ? (ctx.liveTimer?.name || '') : '');
        if (resolvedTitle) {
            ctx.titleEl.textContent = resolvedTitle;
            ctx.titleEl.style.color = escState.accentColor;
            ctx.titleEl.hidden = false;
        } else {
            ctx.titleEl.hidden = true;
        }

        // Zero text vs digits
        const showZeroText = completed && c.zeroBehavior === 'text';
        ctx.digitsEl.hidden = showZeroText;
        ctx.digitsEl.dataset.colon = (!running && !ctx.isPreview) ? 'solid' : (c.colonStyle || 'solid');
        ctx.zeroWrap.classList.toggle('is-visible', showZeroText);
        ctx.zeroWrap.dataset.zeroAnim = c.zeroAnimation || 'pop';
        if (showZeroText) {
            ctx.zeroTextEl.textContent = c.zeroText || 'LIVE NOW!';
            ctx.zeroTextEl.style.color = escState.textColor;
            if (c.zeroSubtext) {
                ctx.zeroSubEl.textContent = c.zeroSubtext;
                ctx.zeroSubEl.hidden = false;
            } else {
                ctx.zeroSubEl.hidden = true;
            }
        } else {
            updateDigits(fmt.text, c.digitAnimation, c.digitAnimMs);
        }

        // Optional progress bar
        ctx.progTrack.hidden = !c.showProgressBar;
        if (c.showProgressBar) {
            ctx.progFill.style.width = `${Math.round(escState.overallProgress * 1000) / 10}%`;
            ctx.progFill.style.background = escState.accentColor;
        }

        // Compute fit-to-canvas scale so sizePercent=100% fills the canvas cleanly (both width & height)
        // without clipping long strings like "10:00" or "LIVE NOW!", while still allowing >100% dramatic takeover.
        // For completion text, cap effective size at 90% so Pop (1.08x) / Pulse (1.045x) animations stay inside bounds.
        const cardW = Math.max(20, card.offsetWidth);
        const cardH = Math.max(20, card.offsetHeight);
        const fitScale = Math.min((layoutW * 0.92) / cardW, (layoutH * 0.88) / cardH);
        const targetPct = showZeroText ? Math.min(escState.sizePercent || 90, 90) : (escState.sizePercent || 25);
        const scaleRatio = Math.max(0.05, Math.min(12, fitScale * (targetPct / 100)));

        // Position stage cleanly in true canvas coordinates (Start Position → End Position)
        const targetEndAnchor = c.endAnchor || (c.glideToCenter ? 'center' : '');
        const { xPx, yPx } = anchorPixelOffsets(
            c.anchor,
            targetEndAnchor,
            escState.overallProgress,
            c.scaleEasing,
            layoutW,
            layoutH,
            cardW,
            cardH,
            scaleRatio
        );
        ctx.stage.style.transform = `translate3d(${xPx}px, ${yPx}px, 0) scale(${scaleRatio.toFixed(4)})`;

        // Only keep rAF alive if live timer is running (or zero auto-hide is counting) and tab is visible
        const needLoop = !document.hidden && (
            (running && !(ctx.preview && ctx.preview.mode === 'simulate'))
            || (completed && c.zeroAutoHideSec > 0 && elapsedZeroSec < c.zeroAutoHideSec)
        );
        if (needLoop) {
            ctx.rafId = requestAnimationFrame(() => paintFrame(Date.now()));
        } else {
            ctx.rafId = 0;
        }
    }

    if (ctx.rafId) { cancelAnimationFrame(ctx.rafId); ctx.rafId = 0; }
    paintFrame(Date.now());
    return true;
}
